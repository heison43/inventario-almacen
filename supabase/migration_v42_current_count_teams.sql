-- V42: admin-controlled current rosters, immutable V41 snapshots retained.
-- No automatic inference from old date/shift assignments; no writes to counts.
begin;
create table inventory_private.current_count_teams(
 group_code text primary key check(group_code ~ '^grupo([1-9]|1[0-9]|20)$'),
 shift text not null check(shift in ('dia','noche')),
 person_ids uuid[] not null default '{}',
 snapshot_id uuid references inventory_private.count_team_snapshots(id) on delete restrict,
 updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid references auth.users(id) on delete set null
);
alter table inventory_private.current_count_teams enable row level security;
revoke all on inventory_private.current_count_teams from public,anon,authenticated;

-- Only called inside the authorized, serialized administrative operation.
create function inventory_private.store_current_count_team(p_group text,p_shift text,p_people uuid[])
returns void language plpgsql security invoker set search_path='' as $$
declare names jsonb; snap uuid; stamp timestamptz:=clock_timestamp();
begin
 select coalesce(jsonb_agg(btrim(p.full_name) order by p.full_name,p.id),'[]'::jsonb)
 into names from public.inventory_personnel p where p.id=any(p_people) and p.active;
 if jsonb_array_length(names)<>cardinality(p_people) then raise exception 'Hay integrantes inexistentes o inactivos'; end if;
 if cardinality(p_people)>0 then
  insert into inventory_private.count_team_snapshots(group_code,work_date,shift,members)
  values(p_group,(stamp at time zone 'America/Bogota')::date,p_shift,names) returning id into snap;
 end if;
 insert into inventory_private.current_count_teams(group_code,shift,person_ids,snapshot_id,updated_at,updated_by)
 values(p_group,p_shift,p_people,snap,stamp,auth.uid())
 on conflict(group_code) do update set shift=excluded.shift,person_ids=excluded.person_ids,snapshot_id=excluded.snapshot_id,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
end $$;
revoke all on function inventory_private.store_current_count_team(text,text,uuid[]) from public,anon,authenticated;

create function inventory_private.set_current_count_team(p_group text,p_shift text,p_people uuid[],p_expected timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare other inventory_private.current_count_teams%rowtype; revision timestamptz; ids uuid[];
begin
 if auth.uid() is null or not inventory_private.is_admin() then raise exception 'Solo administración' using errcode='42501'; end if;
 if p_group is null or p_group !~ '^grupo([1-9]|1[0-9]|20)$' or p_shift is null or p_shift not in ('dia','noche') or p_people is null or cardinality(p_people)>1000 or array_position(p_people,null) is not null then raise exception 'Configuración inválida'; end if;
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into ids from unnest(p_people) x;
 if cardinality(ids)<>cardinality(p_people) then raise exception 'Integrantes duplicados'; end if;
 perform pg_advisory_xact_lock(424242,42);
 select updated_at into revision from inventory_private.current_count_teams where group_code=p_group;
 if revision is distinct from p_expected then raise exception 'El equipo cambió. Actualiza personal antes de guardar.'; end if;
 if (select count(*) from public.inventory_personnel where id=any(ids) and active)<>cardinality(ids) then raise exception 'Hay integrantes inexistentes o inactivos'; end if;
 -- Transfer selected members from other groups atomically, keeping their remaining members and shift.
 for other in select * from inventory_private.current_count_teams where group_code<>p_group and person_ids&&ids order by group_code loop
  perform inventory_private.store_current_count_team(other.group_code,other.shift,
    array(select x from unnest(other.person_ids) x where not (x=any(ids)) order by x));
 end loop;
 perform inventory_private.store_current_count_team(p_group,p_shift,ids);
end $$;
revoke all on function inventory_private.set_current_count_team(text,text,uuid[],timestamptz) from public,anon,authenticated;
grant execute on function inventory_private.set_current_count_team(text,text,uuid[],timestamptz) to authenticated;
create function public.inventory_set_current_count_team(p_group text,p_shift text,p_people uuid[],p_expected timestamptz)
returns void language sql volatile security invoker set search_path='' as $$ select inventory_private.set_current_count_team(p_group,p_shift,p_people,p_expected); $$;
revoke all on function public.inventory_set_current_count_team(text,text,uuid[],timestamptz) from public,anon,authenticated;
grant execute on function public.inventory_set_current_count_team(text,text,uuid[],timestamptz) to authenticated;

create function inventory_private.list_current_count_teams() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean; result jsonb;
begin
 if auth.uid() is null or coalesce(inventory_private.current_user_role(),'') not in ('admin','contador') then raise exception 'Perfil activo requerido' using errcode='42501'; end if;
 admin:=inventory_private.is_admin();
 select coalesce(jsonb_agg(jsonb_build_object('group_code',t.group_code,'shift',t.shift,'updated_at',t.updated_at,
 'person_ids',case when admin then to_jsonb(t.person_ids) else '[]'::jsonb end,
 'snapshot',case when s.id is null then null else jsonb_build_object('snapshot_id',s.id,'group_code',s.group_code,'work_date',s.work_date,'shift',s.shift,'members',s.members) end)
 order by t.group_code),'[]'::jsonb) into result
 from inventory_private.current_count_teams t left join inventory_private.count_team_snapshots s on s.id=t.snapshot_id
 where admin or exists(select 1 from public.campaign_locations l join public.campaigns c on c.id=l.campaign_id join public.inventory_periods p on p.id=c.inventory_period
 where l.assigned_group=t.group_code and l.status not in ('finalizada','cerrada') and c.status='activa' and p.status='active' and inventory_private.is_counter_or_admin_for_location(l.id));
 return result;
end $$;
revoke all on function inventory_private.list_current_count_teams() from public,anon,authenticated;
grant execute on function inventory_private.list_current_count_teams() to authenticated;
create function public.inventory_list_current_count_teams() returns jsonb language sql stable security invoker set search_path='' as $$ select inventory_private.list_current_count_teams(); $$;
revoke all on function public.inventory_list_current_count_teams() from public,anon,authenticated;
grant execute on function public.inventory_list_current_count_teams() to authenticated;

-- A current member must be removed from their team before deactivation or renaming.
create function inventory_private.guard_current_team_person() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (old.active and not new.active) or new.full_name is distinct from old.full_name then
  perform pg_advisory_xact_lock(424242,42);
  if exists(select 1 from inventory_private.current_count_teams where old.id=any(person_ids)) then raise exception 'Retira primero al integrante del equipo vigente.'; end if;
 end if;
 return new;
end $$;
revoke all on function inventory_private.guard_current_team_person() from public,anon,authenticated;
create trigger guard_current_team_person before update on public.inventory_personnel for each row execute function inventory_private.guard_current_team_person();
notify pgrst,'reload schema';
commit;
