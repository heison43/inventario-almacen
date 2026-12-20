-- Preparación de ciclos: conservar íntegramente los datos existentes.
-- Aplicar únicamente después de respaldo verificable y corte coordinado.
begin;
create sequence public.inventory_cycle_seq start with 2;
create table public.inventory_periods (
 id text primary key default ('CICLICO-'||extract(year from timezone('America/Bogota',now()))::integer::text||'-'||nextval('public.inventory_cycle_seq')::text),
 name text not null check(char_length(btrim(name)) between 3 and 160),
 kind text not null default 'cyclic' check(kind in ('general','cyclic')),
 category text check(category in ('high_value','high_rotation','abc','random','category','zone','custom')),
 notes text not null default '' check(char_length(notes)<=1000),
 cut_date date,
 status text not null default 'active' check(status in ('archived','active','planned')),
 created_at timestamptz not null default now(),
 created_by uuid default auth.uid(),
 check ((kind='cyclic' and category is not null and cut_date is not null) or (kind='general' and category is null))
);
-- Several cyclic inventories may run concurrently. At most one general inventory is active.
create unique index inventory_one_active_general on public.inventory_periods(kind) where status='active' and kind='general';
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values
 ('2026','Inventario general 2026','general',null,null,'archived'),
 ('CICLICO-2026-001','Inventario cíclico 001 — Preparación inventario general','cyclic','custom',nullif('2026-12-19','')::date,'active'),
 ('2027','Inventario general 2027','general',null,null,'planned');
alter table public.inventory_periods enable row level security;
revoke all on public.inventory_periods from public,anon,authenticated;
grant select on public.inventory_periods to authenticated;
-- Only administrators may create a new cycle; server assigns immutable identity and type.
revoke all on sequence public.inventory_cycle_seq from public,anon,authenticated;
grant usage on sequence public.inventory_cycle_seq to authenticated;
grant insert(name,category,notes,cut_date) on public.inventory_periods to authenticated;
create policy inventory_cycle_create on public.inventory_periods for insert to authenticated
 with check ((select auth.uid()) is not null and (select public.current_user_role())='admin' and kind='cyclic' and status='active' and created_by=(select auth.uid()));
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
 if TG_OP='UPDATE' then
  if (to_jsonb(old)->>'id') is distinct from (to_jsonb(new)->>'id') or
     (to_jsonb(old)->>'campaign_id') is distinct from (to_jsonb(new)->>'campaign_id') or
     (to_jsonb(old)->>'batch_id') is distinct from (to_jsonb(new)->>'batch_id') then
    raise exception 'No se puede trasladar un registro a otro inventario' using errcode='23514';
  end if;
 end if;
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
-- Existing SELECT policies continue controlling historical reads.
-- Evidence files are immutable, even if a broader policy is introduced elsewhere.
create policy inventory_period_evidence_insert on storage.objects as restrictive for insert to authenticated,anon
with check (bucket_id<>'inventory-evidence-private' or exists(
 select 1 from public.inventory_photo_evidence e join public.campaigns c on c.id=e.campaign_id
 join public.inventory_periods p on p.id=c.inventory_period
 where e.object_path=storage.objects.name and e.owner_id=(select auth.uid()) and p.status='active'
));
create policy inventory_period_evidence_update on storage.objects as restrictive for update to authenticated,anon
using (bucket_id<>'inventory-evidence-private') with check (bucket_id<>'inventory-evidence-private');
create policy inventory_period_evidence_delete on storage.objects as restrictive for delete to authenticated,anon
using (bucket_id<>'inventory-evidence-private');
-- Operational query scoping and local caches need their own tested cutover changes.
notify pgrst,'reload schema';
commit;
