-- Propuesta SQL para entorno de pruebas exclusivamente.
-- No ejecutar en producción sin validar políticas, permisos y flujo de equipos.
begin;
create table if not exists public.inventory_personnel (
 id uuid primary key default gen_random_uuid(),
 full_name text not null check (char_length(btrim(full_name)) between 2 and 160),
 staff_ref text check (staff_ref is null or char_length(staff_ref) <= 60),
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create unique index if not exists inventory_personnel_ref_unique on public.inventory_personnel (lower(btrim(staff_ref))) where staff_ref is not null and btrim(staff_ref) <> '';
create table if not exists public.inventory_team_assignments (
 work_date date not null,
 shift text not null check (shift in ('dia','noche')),
 person_id uuid not null references public.inventory_personnel(id) on delete restrict,
 group_code text check (group_code is null or group_code ~ '^grupo([1-9]|1[0-9]|20)$'),
 updated_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default now(),
 primary key(work_date,shift,person_id)
);
create index if not exists inventory_team_assignment_group_idx on public.inventory_team_assignments(work_date,shift,group_code);
alter table public.inventory_personnel enable row level security;
alter table public.inventory_team_assignments enable row level security;
revoke all on public.inventory_personnel, public.inventory_team_assignments from public, anon, authenticated;
grant select,insert,update on public.inventory_personnel, public.inventory_team_assignments to authenticated;
drop policy if exists inventory_personnel_admin on public.inventory_personnel;
create policy inventory_personnel_admin on public.inventory_personnel for all to authenticated
 using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists inventory_team_assignments_admin on public.inventory_team_assignments;
create policy inventory_team_assignments_admin on public.inventory_team_assignments for all to authenticated
 using ((select public.is_admin())) with check ((select public.is_admin()));
create or replace function public.inventory_stamp_team_assignment()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 new.updated_by := auth.uid();
 new.updated_at := now();
 if new.group_code is not null and not exists (
  select 1 from public.inventory_personnel p where p.id=new.person_id and p.active
 ) then raise exception 'El integrante no está activo.'; end if;
 return new;
end;
$$;
revoke all on function public.inventory_stamp_team_assignment() from public,anon,authenticated;
drop trigger if exists inventory_stamp_team_assignment on public.inventory_team_assignments;
create trigger inventory_stamp_team_assignment before insert or update on public.inventory_team_assignments
 for each row execute function public.inventory_stamp_team_assignment();
commit;
