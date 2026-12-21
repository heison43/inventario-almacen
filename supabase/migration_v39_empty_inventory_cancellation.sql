-- Logical deletion of unused inventories; permanent audit and no cascade.
begin;
alter table public.inventory_periods drop constraint inventory_periods_status_check,
 add constraint inventory_periods_status_check check(status in ('planned','active','archived','cancelled'));
alter table public.inventory_periods drop constraint inventory_periods_check,
 add constraint inventory_periods_check check((kind='cyclic' and category is not null and (status in ('planned','cancelled') or cut_date is not null)) or (kind='general' and category is null));
alter table public.inventory_period_history drop constraint inventory_period_history_action_check,
 add constraint inventory_period_history_action_check check(action in ('activate','archive','cancel'));

-- Monotonic marker: even deleting the last campaign/review does not make
-- a previously used exercise eligible for removal. Existing associations
-- are backfilled, without touching inventory data.
create table inventory_private.inventory_period_usage(
 period_id text primary key references public.inventory_periods(id),
 recorded_at timestamptz not null default now()
);
alter table inventory_private.inventory_period_usage enable row level security;
revoke all on inventory_private.inventory_period_usage from public,anon,authenticated;
insert into inventory_private.inventory_period_usage(period_id)
 select inventory_period from public.campaigns union select inventory_period from public.review_batches
 on conflict do nothing;
create function inventory_private.mark_period_used() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 -- The existing BEFORE parent trigger has already acquired a shared period lock.
 insert into inventory_private.inventory_period_usage(period_id) values(new.inventory_period) on conflict do nothing;
 return new;
end $$;
revoke all on function inventory_private.mark_period_used() from public,anon,authenticated;
create trigger inventory_mark_period_used after insert on public.campaigns for each row execute function inventory_private.mark_period_used();
create trigger inventory_mark_period_used after insert on public.review_batches for each row execute function inventory_private.mark_period_used();

create function inventory_private.deletable_inventory_periods() returns text[]
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles u where u.id=auth.uid() and u.active and u.role='admin') then raise exception 'Solo administrador activo' using errcode='42501';end if;
 return array(select p.id from public.inventory_periods p
 where p.status in ('active','planned')
 and not exists(select 1 from inventory_private.inventory_period_usage u where u.period_id=p.id)
 and not exists(select 1 from public.campaigns c where c.inventory_period=p.id)
 and not exists(select 1 from public.review_batches b where b.inventory_period=p.id)
 order by p.id);
end $$;
create function inventory_private.cancel_empty_inventory(p_period text,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p public.inventory_periods%rowtype; aid bigint; actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from public.profiles u where u.id=actor and u.active and u.role='admin') then raise exception 'Solo administrador activo' using errcode='42501';end if;
 if char_length(btrim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'Indica un motivo de 10 a 500 caracteres';end if;
 select * into p from public.inventory_periods where id=p_period for update;
 if not found or p.status not in ('active','planned') then raise exception 'El inventario no se puede eliminar';end if;
 -- Recheck under the exclusive lock; concurrent campaign/review creation
 -- either commits first and sets the marker or is rejected by V30.
 if exists(select 1 from inventory_private.inventory_period_usage u where u.period_id=p.id)
 or exists(select 1 from public.campaigns c where c.inventory_period=p.id)
 or exists(select 1 from public.review_batches b where b.inventory_period=p.id) then
  raise exception 'No se puede eliminar un inventario que tiene o ha tenido campañas o revisiones' using errcode='23514';
 end if;
 update public.inventory_periods set status='cancelled' where id=p.id returning * into p;
 insert into public.inventory_period_history(period_id,action,actor_id,reason,cut_date)
 values(p.id,'cancel',actor,btrim(p_reason),p.cut_date) returning id into aid;
 return jsonb_build_object('period',to_jsonb(p),'audit_id',aid);
end $$;
revoke all on function inventory_private.deletable_inventory_periods(),inventory_private.cancel_empty_inventory(text,text) from public,anon,authenticated;
grant execute on function inventory_private.deletable_inventory_periods(),inventory_private.cancel_empty_inventory(text,text) to authenticated;
create function public.inventory_deletable_periods() returns text[] language sql stable security invoker set search_path='' as $$ select inventory_private.deletable_inventory_periods(); $$;
create function public.inventory_cancel_empty_period(p_period text,p_reason text) returns jsonb language sql security invoker set search_path='' as $$ select inventory_private.cancel_empty_inventory(p_period,p_reason); $$;
revoke all on function public.inventory_deletable_periods(),public.inventory_cancel_empty_period(text,text) from public,anon,authenticated;
grant execute on function public.inventory_deletable_periods(),public.inventory_cancel_empty_period(text,text) to authenticated;
notify pgrst,'reload schema';
commit;
