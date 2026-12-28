-- V44: independent active general exercises, short activation reason, staff catalog.
begin;
drop index public.inventory_one_active_general;
alter table public.inventory_period_history drop constraint inventory_period_history_reason_check;
alter table public.inventory_period_history add constraint inventory_period_history_reason_check check(char_length(btrim(reason)) between (case when action='activate' then 1 else 10 end) and 500);
create or replace function inventory_private.inventory_transition_period(p_period text,p_action text,p_reason text,p_cut_date date default null,p_devices_checked integer default null,p_attestation jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.inventory_periods%rowtype; j jsonb; aid bigint; actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from public.profiles u where u.id=actor and u.active and u.role='admin') then raise exception 'Solo administrador activo' using errcode='42501';end if;
 if p_action not in ('activate','archive') or p_action is null or char_length(btrim(coalesce(p_reason,''))) not between (case when p_action='activate' then 1 else 10 end) and 500 then raise exception 'Acción o motivo inválidos';end if;
 select * into p from public.inventory_periods where id=p_period for update;
 if not found then raise exception 'Inventario no disponible';end if;
 if p_action='activate' then
  if p.status<>'planned' or p_cut_date is null then raise exception 'Solo se puede activar un inventario programado con fecha de corte';end if;
  if exists(select 1 from public.campaigns c where c.inventory_period=p.id) or exists(select 1 from public.review_batches b where b.inventory_period=p.id) then raise exception 'El inventario programado contiene registros; requiere revisión';end if;
  update public.inventory_periods set status='active',cut_date=p_cut_date where id=p.id returning * into p;
 else
  if p.status<>'active' then raise exception 'Solo se puede cerrar un inventario activo';end if;
  if p_devices_checked is null or p_devices_checked not between 1 and 10000 or p_attestation->'work_stopped' is distinct from 'true'::jsonb or p_attestation->'devices_verified' is distinct from 'true'::jsonb or p_attestation->'backups_verified' is distinct from 'true'::jsonb then raise exception 'Confirma detención de conteos, revisión de equipos y respaldos';end if;
  -- V30 writers hold a shared period-row lock. Recheck after obtaining the
  -- exclusive lock, not from a stale diagnostic passed by the client.
  j:=public.inventory_period_close_readiness(p.id);
  if (j->>'server_ready') is distinct from 'true' then raise exception 'El inventario aún tiene bloqueos en servidor: %',j;end if;
  update public.inventory_periods set status='archived' where id=p.id returning * into p;
 end if;
 insert into public.inventory_period_history(period_id,action,actor_id,reason,cut_date,devices_checked,attestation,server_diagnostic)
 values(p.id,p_action,actor,btrim(p_reason),p.cut_date,case when p_action='archive' then p_devices_checked end,
 case when p_action='archive' then jsonb_build_object('work_stopped',true,'devices_verified',true,'backups_verified',true) else '{}'::jsonb end,j)
 returning id into aid;
 return jsonb_build_object('period',to_jsonb(p),'audit_id',aid);
end $$;
alter table public.inventory_personnel add column job_title text check(job_title is null or char_length(btrim(job_title)) between 1 and 160);
create function public.inventory_import_personnel(p_rows jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r jsonb; n text; j text; existing uuid; matches integer; added integer:=0; skipped integer:=0; completed integer:=0;
begin
 if auth.uid() is null or not inventory_private.is_admin() then raise exception 'Solo administración' using errcode='42501';end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 1000 then raise exception 'Listado inválido (1 a 1000 filas)';end if;
 perform pg_advisory_xact_lock(424242,42);
 for r in select value from jsonb_array_elements(p_rows) loop
  n:=btrim(coalesce(r->>'full_name',''));j:=btrim(coalesce(r->>'job_title',''));
  if char_length(n) not between 2 and 160 or char_length(j) not between 1 and 160 then raise exception 'Nombre o cargo inválido';end if;
  select count(*) into matches from public.inventory_personnel where deleted_at is null and lower(regexp_replace(btrim(full_name),'[[:space:]]+',' ','g'))=lower(regexp_replace(n,'[[:space:]]+',' ','g'));
  if matches>1 then raise exception 'Hay nombres duplicados en el catálogo: %',n;end if;
  if matches=0 then
   insert into public.inventory_personnel(full_name,job_title) values(n,j);added:=added+1;
  else
   select id into existing from public.inventory_personnel where deleted_at is null and lower(regexp_replace(btrim(full_name),'[[:space:]]+',' ','g'))=lower(regexp_replace(n,'[[:space:]]+',' ','g'));
   update public.inventory_personnel set job_title=j where id=existing and job_title is null;
   if found then completed:=completed+1;else skipped:=skipped+1;end if;
  end if;
 end loop;
 return jsonb_build_object('added',added,'skipped',skipped,'completed',completed);
end $$;
revoke all on function public.inventory_import_personnel(jsonb) from public,anon,authenticated;
grant execute on function public.inventory_import_personnel(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
