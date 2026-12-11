-- Append-only audit of committed physical counts and explicit conflict decisions.
create table public.inventory_count_history(
 id uuid primary key default gen_random_uuid(),
 source_table text not null,
 count_id text not null,
 campaign_id text not null,
 location_id text,
 location text not null,
 material_code text not null,
 unit text,
 action text not null check(action in ('INSERT','UPDATE','DELETE','KEEP_REMOTE','REPLACE_REMOTE')),
 actor_id uuid,
 actor_email text,
 assigned_group text,
 previous_group text,
 before_value jsonb,
 after_value jsonb,
 proposed_value jsonb,
 recorded_at timestamptz not null default clock_timestamp()
);
create index inventory_count_history_code on public.inventory_count_history(material_code,recorded_at desc);
create index inventory_count_history_campaign on public.inventory_count_history(campaign_id,recorded_at desc);
create index inventory_count_history_identity on public.inventory_count_history(source_table,count_id,recorded_at desc);
alter table public.inventory_count_history enable row level security;
revoke all on public.inventory_count_history from public,anon,authenticated;
grant select on public.inventory_count_history to authenticated;
create policy inventory_count_history_admin_read on public.inventory_count_history for select to authenticated using(public.is_admin());

-- A revision changes on every committed UPDATE, even from a client with
-- an incorrect clock. The existing closure and assignment guard remains.
create function public.inventory_count_revision() returns trigger
language plpgsql set search_path='' as $$
begin
 new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 millisecond');
 return new;
end;
$$;
revoke execute on function public.inventory_count_revision() from public,anon,authenticated;
create trigger inventory_count_revision before update on public.group_counts for each row execute function public.inventory_count_revision();

create function public.inventory_audit_count() returns trigger
language plpgsql security definer set search_path='' as $$
declare a jsonb; b jsonb; r jsonb; grp text; prev_grp text;
begin
 if tg_op<>'INSERT' then a:=to_jsonb(old); end if;
 if tg_op<>'DELETE' then b:=to_jsonb(new); end if;
 if tg_op='UPDATE' and (a-array['updated_at','created_at'])=(b-array['updated_at','created_at']) then return new; end if;
 r:=coalesce(b,a);
 select assigned_group into grp from public.campaign_locations where id=r->>'location_id';
 select assigned_group into prev_grp from public.inventory_count_history
  where source_table=tg_table_name and count_id=r->>'id' and action in ('INSERT','UPDATE')
  order by recorded_at desc,id desc limit 1;
 insert into public.inventory_count_history(source_table,count_id,campaign_id,location_id,location,material_code,unit,action,actor_id,actor_email,assigned_group,previous_group,before_value,after_value)
 values(tg_table_name,r->>'id',r->>'campaign_id',r->>'location_id',r->>'location',r->>'material_code',r->>'unit',tg_op,auth.uid(),auth.email(),grp,prev_grp,a,b);
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;
revoke execute on function public.inventory_audit_count() from public,anon,authenticated;
create trigger inventory_audit_group after insert or update or delete on public.group_counts for each row execute function public.inventory_audit_count();
create trigger inventory_audit_found after insert or update or delete on public.found_items for each row execute function public.inventory_audit_count();

-- Only this constrained RPC records a user decision; no direct audit writes.
-- Locks the exact row and its assignment, validates revision and identity.
create function public.inventory_resolve_count(p_id text,p_revision timestamptz,p_choice text,p_group text,p_proposed jsonb)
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
 if jsonb_typeof(p_proposed) is distinct from 'object' or (p_proposed-array['physical_qty','condition_qty','material_condition','comment'])<>'{}'::jsonb then raise exception 'Conteo propuesto inválido'; end if;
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
   counted_by=auth.email(),counted_at=clock_timestamp()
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
