-- Preserve original function OIDs for dependent RLS policies, with private
-- implementations and invoker-only public wrappers for API compatibility.
begin;
alter function public.current_user_role() set schema inventory_private;
alter function public.is_admin() set schema inventory_private;
alter function public.is_admin_user() set schema inventory_private;
alter function public.is_active_inventory_user() set schema inventory_private;
alter function public.is_counter_or_admin_for_location(text) set schema inventory_private;
alter function public.claim_profile_from_invitation() set schema inventory_private;
alter function public.inventory_resolve_count(text,timestamptz,text,text,jsonb) set schema inventory_private;
create or replace function inventory_private.current_user_role() returns text
language sql stable security definer set search_path='' as $$
 select role::text from public.profiles where id=auth.uid() and active=true limit 1;
$$;
create or replace function inventory_private.is_admin() returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce(inventory_private.current_user_role()='admin',false);
$$;
create or replace function inventory_private.is_admin_user() returns boolean
language sql stable security invoker set search_path='' as $$
 select inventory_private.is_admin();
$$;
create or replace function inventory_private.is_active_inventory_user() returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce(inventory_private.current_user_role() in ('admin','contador'),false);
$$;
create or replace function inventory_private.is_counter_or_admin_for_location(location_id_arg text) returns boolean
language sql stable security definer set search_path='' as $$
 select inventory_private.is_active_inventory_user() and exists(
 select 1 from public.campaign_locations l where l.id=location_id_arg
 and (inventory_private.is_admin() or l.assigned_to is null or lower(l.assigned_to)=lower(auth.email())));
$$;
create or replace function inventory_private.claim_profile_from_invitation() returns public.profiles
language plpgsql security definer set search_path='' as $$
declare invitation public.authorized_users%rowtype; result_profile public.profiles%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or nullif(auth.email(),'') is null then raise exception 'Usuario no autenticado' using errcode='42501';end if;
 select * into result_profile from public.profiles where id=actor;
 if found then
  if not result_profile.active then raise exception 'Usuario inactivo: solicita autorización al administrador' using errcode='42501';end if;
  return result_profile;
 end if;
 if (select count(*) from public.authorized_users where lower(email)=lower(auth.email()) and active)<>1 then raise exception 'Invitación no disponible o ambigua' using errcode='42501';end if;
 select * into invitation from public.authorized_users where lower(email)=lower(auth.email()) and active for update;
 if not found or (invitation.claimed_by is not null and invitation.claimed_by<>actor) then raise exception 'Invitación no disponible para esta cuenta' using errcode='42501';end if;
 insert into public.profiles(id,full_name,email,role,active)
 values(actor,invitation.full_name,auth.email(),invitation.role,true)
 on conflict(id) do nothing;
 select * into result_profile from public.profiles where id=actor;
 if not found or not result_profile.active then raise exception 'Perfil no disponible' using errcode='42501';end if;
 update public.authorized_users set claimed_by=actor,claimed_at=coalesce(claimed_at,now()),updated_at=now() where id=invitation.id;
 return result_profile;
end $$;
create or replace function inventory_private.inventory_resolve_count(p_id text,p_revision timestamptz,p_choice text,p_group text,p_proposed jsonb)
returns public.group_counts language plpgsql security definer set search_path='' as $$
declare g public.group_counts%rowtype; n public.group_counts%rowtype; l public.campaign_locations%rowtype;
 actor text; q numeric; affected numeric; system_qty numeric; condition text; note text; prev_grp text;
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
 if jsonb_typeof(p_proposed) is distinct from 'object' or (p_proposed-array['physical_qty','condition_qty','material_condition','comment','device_id'])<>'{}'::jsonb then raise exception 'Conteo propuesto inválido'; end if;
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
  update public.group_counts set physical_qty=q,condition_qty=affected,material_condition=condition,comment=note,
   status=case when q=system_qty then 'ok' when q<system_qty then 'faltante' else 'sobrante' end,
   counted_by=auth.email(),counted_at=clock_timestamp(),last_writer_device=(p_proposed->>'device_id')::uuid
  where id=g.id returning * into n;
 end if;
 insert into public.inventory_count_history(source_table,count_id,campaign_id,location_id,location,material_code,unit,action,actor_id,actor_email,assigned_group,previous_group,before_value,after_value,proposed_value)
 values('group_counts',g.id,g.campaign_id,g.location_id,g.location,g.material_code,g.unit,upper(p_choice),auth.uid(),auth.email(),l.assigned_group,prev_grp,to_jsonb(g),to_jsonb(n),p_proposed);
 return n;
end;
$$;

revoke all on function inventory_private.current_user_role() from public,anon,authenticated;
grant execute on function inventory_private.current_user_role() to authenticated;
create function public.current_user_role() returns text language sql stable security invoker set search_path='' as $$ select inventory_private.current_user_role(); $$;
revoke all on function public.current_user_role() from public,anon,authenticated;
grant execute on function public.current_user_role() to authenticated;
revoke all on function inventory_private.is_admin() from public,anon,authenticated;
grant execute on function inventory_private.is_admin() to authenticated;
create function public.is_admin() returns boolean language sql stable security invoker set search_path='' as $$ select inventory_private.is_admin(); $$;
revoke all on function public.is_admin() from public,anon,authenticated;
grant execute on function public.is_admin() to authenticated;
revoke all on function inventory_private.is_admin_user() from public,anon,authenticated;
grant execute on function inventory_private.is_admin_user() to authenticated;
create function public.is_admin_user() returns boolean language sql stable security invoker set search_path='' as $$ select inventory_private.is_admin_user(); $$;
revoke all on function public.is_admin_user() from public,anon,authenticated;
grant execute on function public.is_admin_user() to authenticated;
revoke all on function inventory_private.is_active_inventory_user() from public,anon,authenticated;
grant execute on function inventory_private.is_active_inventory_user() to authenticated;
create function public.is_active_inventory_user() returns boolean language sql stable security invoker set search_path='' as $$ select inventory_private.is_active_inventory_user(); $$;
revoke all on function public.is_active_inventory_user() from public,anon,authenticated;
grant execute on function public.is_active_inventory_user() to authenticated;
revoke all on function inventory_private.is_counter_or_admin_for_location(text) from public,anon,authenticated;
grant execute on function inventory_private.is_counter_or_admin_for_location(text) to authenticated;
create function public.is_counter_or_admin_for_location(location_id_arg text) returns boolean language sql stable security invoker set search_path='' as $$ select inventory_private.is_counter_or_admin_for_location(location_id_arg); $$;
revoke all on function public.is_counter_or_admin_for_location(text) from public,anon,authenticated;
grant execute on function public.is_counter_or_admin_for_location(text) to authenticated;
revoke all on function inventory_private.claim_profile_from_invitation() from public,anon,authenticated;
grant execute on function inventory_private.claim_profile_from_invitation() to authenticated;
create function public.claim_profile_from_invitation() returns public.profiles language sql volatile security invoker set search_path='' as $$ select inventory_private.claim_profile_from_invitation(); $$;
revoke all on function public.claim_profile_from_invitation() from public,anon,authenticated;
grant execute on function public.claim_profile_from_invitation() to authenticated;
revoke all on function inventory_private.inventory_resolve_count(text,timestamptz,text,text,jsonb) from public,anon,authenticated;
grant execute on function inventory_private.inventory_resolve_count(text,timestamptz,text,text,jsonb) to authenticated;
create function public.inventory_resolve_count(p_id text,p_revision timestamptz,p_choice text,p_group text,p_proposed jsonb) returns public.group_counts language sql volatile security invoker set search_path='' as $$ select inventory_private.inventory_resolve_count(p_id,p_revision,p_choice,p_group,p_proposed); $$;
revoke all on function public.inventory_resolve_count(text,timestamptz,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.inventory_resolve_count(text,timestamptz,text,text,jsonb) to authenticated;
-- A restrictive active-profile check complements permissive legacy policies.
-- Own profile remains readable so inactive users receive the correct message.
do $guards$ declare t text;begin
 foreach t in array array['campaigns','campaign_locations','inventory_snapshot','group_counts','found_items','review_batches','review_items','review_wms_stock','review_recounts','review_recount_lines','inventory_material_catalog','inventory_personnel','inventory_team_assignments','inventory_photo_evidence','inventory_count_history','inventory_reopen_history','inventory_periods','inventory_period_history'] loop
  execute format('create policy active_profile_required on public.%I as restrictive for all to authenticated using ((select inventory_private.is_active_inventory_user())) with check ((select inventory_private.is_active_inventory_user()))',t);
 end loop;
end $guards$;
notify pgrst,'reload schema';
commit;
