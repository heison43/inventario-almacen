-- V43: logical removal of operational personnel, not authentication users.
begin;
alter table public.inventory_personnel add column deleted_at timestamptz;
alter table public.inventory_personnel add constraint inventory_personnel_deleted_inactive check(deleted_at is null or not active);
-- A retired entry must not reserve the reference needed to correct a typo or re-register.
drop index public.inventory_personnel_ref_unique;
create unique index inventory_personnel_ref_unique on public.inventory_personnel(lower(btrim(staff_ref))) where staff_ref is not null and btrim(staff_ref)<>'' and deleted_at is null;

create function inventory_private.guard_deleted_inventory_person() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.deleted_at is not null then
  if new is distinct from old then raise exception 'El integrante fue eliminado y no se puede reactivar.'; end if;
  return new;
 end if;
 if new.deleted_at is not null then
  perform pg_advisory_xact_lock(424242,42);
  if exists(select 1 from inventory_private.current_count_teams where old.id=any(person_ids)) then
   raise exception 'Retira primero al integrante del equipo vigente.';
  end if;
  if new.active or new.full_name is distinct from old.full_name or new.staff_ref is distinct from old.staff_ref or new.id is distinct from old.id then
   raise exception 'Eliminación incompatible con otros cambios.';
  end if;
 end if;
 return new;
end $$;
revoke all on function inventory_private.guard_deleted_inventory_person() from public,anon,authenticated;
create trigger guard_deleted_inventory_person before update on public.inventory_personnel for each row execute function inventory_private.guard_deleted_inventory_person();

create function inventory_private.delete_inventory_person(p_person uuid) returns void
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if auth.uid() is null or not inventory_private.is_admin() then raise exception 'Solo administración' using errcode='42501';end if;
 perform pg_advisory_xact_lock(424242,42);
 if exists(select 1 from inventory_private.current_count_teams where p_person=any(person_ids)) then
  raise exception 'Retira primero al integrante del equipo vigente.';
 end if;
 update public.inventory_personnel set active=false,deleted_at=clock_timestamp() where id=p_person and deleted_at is null;
 get diagnostics n=row_count;
 if n<>1 then raise exception 'Integrante no disponible. Actualiza el personal.';end if;
end $$;
revoke all on function inventory_private.delete_inventory_person(uuid) from public,anon,authenticated;
grant execute on function inventory_private.delete_inventory_person(uuid) to authenticated;
create function public.inventory_delete_person(p_person uuid) returns void
language sql volatile security invoker set search_path='' as $$ select inventory_private.delete_inventory_person(p_person); $$;
revoke all on function public.inventory_delete_person(uuid) from public,anon,authenticated;
grant execute on function public.inventory_delete_person(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
