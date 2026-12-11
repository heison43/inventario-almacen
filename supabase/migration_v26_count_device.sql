-- Identificador aleatorio por instalación/navegador, no una identidad personal.
-- Los conteos anteriores conservan NULL; no se atribuye un dispositivo retrospectivamente.
alter table public.group_counts add column last_writer_device uuid;
create or replace function public.inventory_resolve_count(p_id text,p_revision timestamptz,p_choice text,p_group text,p_proposed jsonb)
returns public.group_counts language plpgsql security definer set search_path='' as $$
declare g public.group_counts%rowtype; n public.group_counts%rowtype; l public.campaign_locations%rowtype;
 actor text; q numeric; affected numeric; system_qty numeric; condition text; note text; prev_grp text;
begin
 actor:=public.current_user_role();
 if auth.uid() is null or actor is null or actor not in ('admin','contador') then raise exception 'Perfil activo requerido'; end if;
 if p_choice is null or p_choice not in ('keep_remote','replace_remote') then raise exception 'Decisión inválida'; end if;
 select * into g from public.group_counts where id=p_id for update;
 if not found then raise exception 'Conteo remoto no disponible'; end if;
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
revoke execute on function public.inventory_resolve_count(text,timestamptz,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.inventory_resolve_count(text,timestamptz,text,text,jsonb) to authenticated;
notify pgrst,'reload schema';
