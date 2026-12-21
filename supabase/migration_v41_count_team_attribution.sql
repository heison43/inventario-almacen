-- V41: frozen roster attribution for new counts only. No backfill, no change to quantities.
begin;
create table inventory_private.count_team_snapshots(
 id uuid primary key default gen_random_uuid(),
 group_code text not null check(group_code ~ '^grupo([1-9]|1[0-9]|20)$'),
 work_date date not null,
 shift text not null check(shift in ('dia','noche')),
 members jsonb not null check(jsonb_typeof(members)='array'),
 issued_at timestamptz not null default clock_timestamp()
);
create index count_team_snapshots_scope on inventory_private.count_team_snapshots(group_code,work_date,shift);
alter table inventory_private.count_team_snapshots enable row level security;
revoke all on inventory_private.count_team_snapshots from public,anon,authenticated;
alter table public.group_counts add column count_team text;
alter table public.found_items add column count_team text;

create function inventory_private.capture_count_team(p_location text,p_work_date date,p_shift text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare grp text; names jsonb; snap inventory_private.count_team_snapshots%rowtype; today date:=(clock_timestamp() at time zone 'America/Bogota')::date;
begin
 if auth.uid() is null or not inventory_private.is_counter_or_admin_for_location(p_location) then raise exception 'Ubicación no autorizada' using errcode='42501';end if;
 if p_shift is null or p_shift not in ('dia','noche') or p_work_date is null or not (p_work_date=today or (p_shift='noche' and p_work_date=today-1)) then raise exception 'Selecciona la fecha y el turno vigentes';end if;
 select l.assigned_group into grp from public.campaign_locations l join public.campaigns c on c.id=l.campaign_id join public.inventory_periods p on p.id=c.inventory_period where l.id=p_location and l.status not in ('finalizada','cerrada') and c.status='activa' and p.status='active';
 if grp is null or grp !~ '^grupo([1-9]|1[0-9]|20)$' then return null;end if;
 select coalesce(jsonb_agg(btrim(p.full_name) order by p.full_name,p.id),'[]'::jsonb) into names from public.inventory_team_assignments a join public.inventory_personnel p on p.id=a.person_id where a.work_date=p_work_date and a.shift=p_shift and a.group_code=grp;
 if jsonb_array_length(names)=0 then return null;end if;
 if jsonb_array_length(names)>1000 then raise exception 'Demasiados integrantes en el grupo';end if;
 select * into snap from inventory_private.count_team_snapshots where group_code=grp and work_date=p_work_date and shift=p_shift and members=names order by issued_at,id limit 1;
 if not found then insert into inventory_private.count_team_snapshots(group_code,work_date,shift,members) values(grp,p_work_date,p_shift,names) returning * into snap;end if;
 return jsonb_build_object('snapshot_id',snap.id,'group_code',snap.group_code,'work_date',snap.work_date,'shift',snap.shift,'members',snap.members);
end $$;
revoke all on function inventory_private.capture_count_team(text,date,text) from public,anon,authenticated;
grant execute on function inventory_private.capture_count_team(text,date,text) to authenticated;
create function public.inventory_capture_count_team(p_location text,p_work_date date,p_shift text) returns jsonb language sql volatile security invoker set search_path='' as $$ select inventory_private.capture_count_team(p_location,p_work_date,p_shift); $$;
revoke all on function public.inventory_capture_count_team(text,date,text) from public,anon,authenticated;
grant execute on function public.inventory_capture_count_team(text,date,text) to authenticated;

-- A legacy client that rewrites a physical count cannot inherit a stale roster.
-- A supplied snapshot is compared to the immutable server copy; delayed sync
-- deliberately does not resolve names from the current group assignment.
create function inventory_private.validate_count_team() returns trigger
language plpgsql security definer set search_path='' as $$
declare team jsonb; expected jsonb; observed timestamptz; bound timestamptz;
begin
 if new.physical_qty is null then new.count_team:=null;return new;end if;
 if tg_op='UPDATE' and new.count_team is not distinct from old.count_team then
  if new.physical_qty is distinct from old.physical_qty then new.count_team:=null;
  elsif tg_table_name='group_counts' then
   if new.counted_at is distinct from old.counted_at then new.count_team:=null;end if;
  end if;
 end if;
 if new.count_team is null then return new;end if;
 if length(new.count_team)>250000 then raise exception 'Referencia de equipo demasiado extensa' using errcode='23514';end if;
 team:=new.count_team::jsonb;
 if jsonb_typeof(team) is distinct from 'object' then raise exception 'Referencia de equipo inválida' using errcode='23514';end if;
 select jsonb_build_object('snapshot_id',s.id,'group_code',s.group_code,'work_date',s.work_date,'shift',s.shift,'members',s.members) into expected from inventory_private.count_team_snapshots s where s.id::text=team->>'snapshot_id';
 observed:=(team->>'observed_at')::timestamptz;bound:=(team->>'bound_at')::timestamptz;
 if expected is null or (team-array['observed_at','bound_at']) is distinct from expected or observed is null or bound is null or not isfinite(observed) or not isfinite(bound) then raise exception 'Referencia de equipo no verificada' using errcode='23514';end if;
 if tg_table_name='group_counts' then
  if bound is distinct from new.counted_at then raise exception 'Fecha de referencia del equipo no coincide' using errcode='23514';end if;
 end if;
 return new;
end $$;
revoke all on function inventory_private.validate_count_team() from public,anon,authenticated;
create trigger b_inventory_count_team before insert or update on public.group_counts for each row execute function inventory_private.validate_count_team();
create trigger b_inventory_count_team before insert or update on public.found_items for each row execute function inventory_private.validate_count_team();
create or replace function inventory_private.inventory_resolve_count(p_id text,p_revision timestamptz,p_choice text,p_group text,p_proposed jsonb)
returns public.group_counts language plpgsql security definer set search_path='' as $$
declare g public.group_counts%rowtype; n public.group_counts%rowtype; l public.campaign_locations%rowtype;
 actor text; q numeric; affected numeric; system_qty numeric; condition text; note text; prev_grp text; resolved_at timestamptz;
begin
 actor:=public.current_user_role();
 if auth.uid() is null or actor is null or actor not in ('admin','contador') then raise exception 'Perfil activo requerido'; end if;
 if p_choice is null or p_choice not in ('keep_remote','replace_remote') then raise exception 'Decisión inválida'; end if;
 select * into g from public.group_counts where id=p_id for update;
 if not found then raise exception 'Conteo remoto no disponible'; end if;
 perform inventory_private.require_writable_period((select c.inventory_period from public.campaigns c where c.id=g.campaign_id));
 select * into l from public.campaign_locations where id=g.location_id for update;
 if not found or l.campaign_id<>g.campaign_id or l.status in ('finalizada','cerrada') then raise exception 'Ubicación cerrada o no disponible'; end if;
 if not exists(select 1 from public.campaigns c where c.id=l.campaign_id and c.status='activa') then raise exception 'Campaña no activa'; end if;
 if actor='contador' and (l.assigned_group is null or l.assigned_group !~ '^grupo([1-9]|1[0-9]|20)$' or p_group is distinct from l.assigned_group or (l.assigned_to is not null and lower(l.assigned_to) is distinct from lower(auth.email()))) then raise exception 'La asignación cambió. Actualiza y consulta al supervisor'; end if;
 if g.updated_at is distinct from p_revision then raise exception 'La versión del servidor cambió. Sincroniza y revisa nuevamente'; end if;
 if jsonb_typeof(p_proposed) is distinct from 'object' or (p_proposed-array['physical_qty','condition_qty','material_condition','comment','device_id','count_team'])<>'{}'::jsonb then raise exception 'Conteo propuesto inválido'; end if;
 q:=(p_proposed->>'physical_qty')::numeric; affected:=coalesce((p_proposed->>'condition_qty')::numeric,0);
 condition:=coalesce(p_proposed->>'material_condition','buen_estado'); note:=coalesce(p_proposed->>'comment','');
 if q is null or q::text in ('NaN','Infinity','-Infinity') or q<0 or affected::text in ('NaN','Infinity','-Infinity') or affected<0 or affected>q or length(condition)>100 or length(note)>20000 then raise exception 'Cantidad o novedad inválida'; end if;
 select sum(s.system_qty) into system_qty from public.inventory_snapshot s where s.location_id=l.id and s.campaign_id=l.campaign_id
  and g.id=concat_ws('::',btrim(s.campaign_id),btrim(s.location_id),btrim(s.warehouse),btrim(s.zone),btrim(s.location),btrim(s.material_code),btrim(coalesce(s.unit,'')))
  and btrim(s.material_code)=btrim(g.material_code) and btrim(coalesce(s.unit,''))=btrim(coalesce(g.unit,''));
 if system_qty is null then raise exception 'No hay base compatible'; end if;
 select assigned_group into prev_grp from public.inventory_count_history where source_table='group_counts' and count_id=g.id and action in ('INSERT','UPDATE') order by recorded_at desc,id desc limit 1;
 n:=g;
 if p_choice='replace_remote' then
  resolved_at:=clock_timestamp();
  update public.group_counts set physical_qty=q,condition_qty=affected,material_condition=condition,comment=note,
   status=case when q=system_qty then 'ok' when q<system_qty then 'faltante' else 'sobrante' end,
   counted_by=auth.email(),counted_at=resolved_at,last_writer_device=(p_proposed->>'device_id')::uuid,
   count_team=case when p_proposed->>'count_team' is null then null else jsonb_set((p_proposed->>'count_team')::jsonb,'{bound_at}',to_jsonb(resolved_at))::text end
  where id=g.id returning * into n;
 end if;
 insert into public.inventory_count_history(source_table,count_id,campaign_id,location_id,location,material_code,unit,action,actor_id,actor_email,assigned_group,previous_group,before_value,after_value,proposed_value)
 values('group_counts',g.id,g.campaign_id,g.location_id,g.location,g.material_code,g.unit,upper(p_choice),auth.uid(),auth.email(),l.assigned_group,prev_grp,to_jsonb(g),to_jsonb(n),p_proposed);
 return n;
end;
$$;

notify pgrst,'reload schema';
commit;
