-- Preparación de ciclos: conservar íntegramente los datos existentes.
-- Aplicar únicamente después de respaldo verificable y corte coordinado.
begin;
create table public.inventory_periods (
 id text primary key,
 name text not null,
 status text not null check(status in ('archived','active','planned'))
);
create unique index inventory_one_active_period on public.inventory_periods(status) where status='active';
insert into public.inventory_periods(id,name,status) values
 ('2026','Inventario general 2026','archived'),
 ('pre2027','Preinventario 2027','active'),
 ('2027','Inventario general 2027','planned');
alter table public.inventory_periods enable row level security;
revoke all on public.inventory_periods from public,anon,authenticated;
grant select on public.inventory_periods to authenticated;
create policy inventory_period_read on public.inventory_periods for select to authenticated
 using ((select auth.uid()) is not null and (select public.current_user_role()) in ('admin','contador'));

-- Fast metadata-only backfill on supported PostgreSQL; do not change existing values.
alter table public.campaigns add column inventory_period text not null default '2026' references public.inventory_periods(id);
alter table public.review_batches add column inventory_period text not null default '2026' references public.inventory_periods(id);
-- An old client must not silently create a campaign in a new period.
alter table public.campaigns alter column inventory_period drop default;
alter table public.review_batches alter column inventory_period drop default;
create index inventory_campaign_period_idx on public.campaigns(inventory_period);
create index inventory_review_period_idx on public.review_batches(inventory_period);

create schema if not exists inventory_private;
revoke all on schema inventory_private from public,anon,authenticated;

create function inventory_private.require_writable_period(p_period text) returns void
language plpgsql security definer set search_path='' as $$
declare v_status text;
begin
 -- Share the row lock with other writers; a period transition must wait for them.
 select status into v_status from public.inventory_periods where id=p_period for share;
 if v_status is distinct from 'active' then
   raise exception 'Período de inventario no habilitado para escritura: %',coalesce(p_period,'sin período') using errcode='23514';
 end if;
end $$;
revoke all on function inventory_private.require_writable_period(text) from public,anon,authenticated;

create function inventory_private.guard_period_parent() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if TG_OP<>'INSERT' then
   perform inventory_private.require_writable_period(old.inventory_period);
 end if;
 if TG_OP<>'DELETE' then
   perform inventory_private.require_writable_period(new.inventory_period);
 end if;
 if TG_OP='UPDATE' and (new.inventory_period is distinct from old.inventory_period or new.id is distinct from old.id) then
   raise exception 'No se puede cambiar la identidad ni el período de una campaña o revisión' using errcode='23514';
 end if;
 if TG_OP='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function inventory_private.guard_period_parent() from public,anon,authenticated;
create trigger a_inventory_period_parent before insert or update or delete on public.campaigns
 for each row execute function inventory_private.guard_period_parent();
create trigger a_inventory_period_parent before insert or update or delete on public.review_batches
 for each row execute function inventory_private.guard_period_parent();

-- Validate every parent reference, not only the caller's supplied period.
create function inventory_private.require_campaign_write(p_row jsonb,p_cascade boolean) returns void
language plpgsql security definer set search_path='' as $$
declare v_period text; v_location_campaign text; v_campaign text:=p_row->>'campaign_id';
begin
 select inventory_period into v_period from public.campaigns where id=v_campaign;
 if not found and p_cascade then return; end if;
 perform inventory_private.require_writable_period(v_period);
 if p_row->>'location_id' is not null then
   select campaign_id into v_location_campaign from public.campaign_locations where id=p_row->>'location_id';
   if not found and p_cascade then return; end if;
   if v_location_campaign is distinct from v_campaign then
     raise exception 'Ubicación no corresponde a la campaña del período' using errcode='23514';
   end if;
 end if;
end $$;
revoke all on function inventory_private.require_campaign_write(jsonb,boolean) from public,anon,authenticated;

create function inventory_private.require_review_write(p_row jsonb,p_cascade boolean) returns void
language plpgsql security definer set search_path='' as $$
declare v_period text; v_parent text; v_item text; v_batch text:=p_row->>'batch_id';
begin
 select inventory_period into v_period from public.review_batches where id=v_batch;
 if not found and p_cascade then return; end if;
 perform inventory_private.require_writable_period(v_period);
 if p_row->>'item_id' is not null then
   select batch_id into v_parent from public.review_items where id=p_row->>'item_id';
   if not found and p_cascade then return; end if;
   if v_parent is distinct from v_batch then raise exception 'Código no corresponde a la revisión' using errcode='23514';end if;
 end if;
 if p_row->>'recount_id' is not null then
   select batch_id,item_id into v_parent,v_item from public.review_recounts where id=p_row->>'recount_id';
   if not found and p_cascade then return; end if;
   if v_parent is distinct from v_batch or v_item is distinct from (p_row->>'item_id') then
     raise exception 'Reconteo no corresponde a la revisión' using errcode='23514';
   end if;
 end if;
end $$;
revoke all on function inventory_private.require_review_write(jsonb,boolean) from public,anon,authenticated;

create function inventory_private.guard_period_child() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_cascade boolean:=TG_OP='DELETE' and pg_trigger_depth()>1;
begin
 if TG_TABLE_NAME like 'review_%' then
   if TG_OP<>'INSERT' then perform inventory_private.require_review_write(to_jsonb(old),v_cascade);end if;
   if TG_OP<>'DELETE' then perform inventory_private.require_review_write(to_jsonb(new),false);end if;
 else
   if TG_OP<>'INSERT' then perform inventory_private.require_campaign_write(to_jsonb(old),v_cascade);end if;
   if TG_OP<>'DELETE' then perform inventory_private.require_campaign_write(to_jsonb(new),false);end if;
 end if;
 if TG_OP='DELETE' then return old;end if;
 return new;
end $$;
revoke all on function inventory_private.guard_period_child() from public,anon,authenticated;

do $guards$
declare t text;
begin
 foreach t in array array['campaign_locations','inventory_snapshot','group_counts','found_items','inventory_photo_evidence','review_items','review_wms_stock','review_recounts','review_recount_lines'] loop
   execute format('create trigger a_inventory_period_child before insert or update or delete on public.%I for each row execute function inventory_private.guard_period_child()',t);
   execute format('revoke truncate on public.%I from public,anon,authenticated',t);
 end loop;
end $guards$;
revoke truncate on public.campaigns,public.review_batches,public.inventory_count_history,public.inventory_reopen_history from public,anon,authenticated;
-- Existing SELECT policies continue controlling historical reads. Operational
-- query scoping, local caches, and Storage need their own tested cutover changes.
notify pgrst,'reload schema';
commit;
