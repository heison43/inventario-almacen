-- Audited lifecycle. Explicit admin attestation, no automatic archiving.
begin;
create table public.inventory_period_history(
 id bigint generated always as identity primary key,
 period_id text not null references public.inventory_periods(id),
 action text not null check(action in ('activate','archive')),
 actor_id uuid not null,
 occurred_at timestamptz not null default now(),
 reason text not null check(char_length(btrim(reason)) between 10 and 500),
 cut_date date,
 devices_checked integer,
 attestation jsonb not null default '{}'::jsonb,
 server_diagnostic jsonb
);
alter table public.inventory_period_history enable row level security;
revoke all on public.inventory_period_history from public,anon,authenticated;
grant select on public.inventory_period_history to authenticated;
create policy inventory_period_history_admin_read on public.inventory_period_history for select to authenticated
 using (auth.uid() is not null and public.current_user_role()='admin');
-- Privileged because direct period updates and audit inserts are deliberately denied.
-- Check an active administrator by exact auth UUID; never trust client role/email.
create function public.inventory_transition_period(p_period text,p_action text,p_reason text,p_cut_date date default null,p_devices_checked integer default null,p_attestation jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.inventory_periods%rowtype; j jsonb; aid bigint; actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from public.profiles u where u.id=actor and u.active and u.role='admin') then raise exception 'Solo administrador activo' using errcode='42501';end if;
 if p_action not in ('activate','archive') or p_action is null or char_length(btrim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'Acción o motivo inválidos';end if;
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
revoke all on function public.inventory_transition_period(text,text,text,date,integer,jsonb) from public,anon,authenticated;
grant execute on function public.inventory_transition_period(text,text,text,date,integer,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
