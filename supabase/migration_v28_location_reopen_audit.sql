-- Reaperturas administrativas auditadas, sin cambios en los conteos.
create schema if not exists inventory_private;
revoke all on schema inventory_private from public, anon, authenticated;

create table public.inventory_reopen_history (
 id bigint generated always as identity primary key,
 campaign_id text not null,
 campaign_name text not null,
 location_id text not null,
 warehouse text not null,
 zone text not null,
 location text not null,
 assigned_group text,
 assigned_to text,
 previous_status text not null,
 previous_finished_at timestamptz,
 new_status text not null check (new_status = 'en_conteo'),
 actor_id uuid not null,
 actor_name text not null,
 actor_email text not null,
 reason text not null check (char_length(btrim(reason)) between 5 and 500),
 reopened_at timestamptz not null default clock_timestamp()
);
create index inventory_reopen_history_campaign_idx on public.inventory_reopen_history(campaign_id, reopened_at desc, id desc);
create index inventory_reopen_history_location_idx on public.inventory_reopen_history(location_id, reopened_at desc, id desc);
alter table public.inventory_reopen_history enable row level security;
revoke all on public.inventory_reopen_history from public, anon, authenticated;
grant select on public.inventory_reopen_history to authenticated;
create policy inventory_reopen_history_admin_read on public.inventory_reopen_history
 for select to authenticated using ((select auth.uid()) is not null and (select public.current_user_role()) = 'admin');

-- El trigger privado escribe la auditoría en la misma transacción de reapertura.
-- No se permite una transición directa sin el motivo y el contexto de la RPC.
create function inventory_private.audit_location_reopen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 v_reason text := btrim(coalesce(current_setting('inventory.reopen_reason', true), ''));
 v_name text;
 v_email text;
 v_campaign text;
begin
 if auth.uid() is null or public.current_user_role() is distinct from 'admin' then
   raise exception 'Reapertura exclusiva de administrador';
 end if;
 if current_setting('inventory.reopen_location', true) is distinct from old.id
    or char_length(v_reason) not between 5 and 500
    or new.status is distinct from 'en_conteo' or new.finished_at is not null then
   raise exception 'Reapertura requiere autorización con motivo desde Campañas';
 end if;
 select p.full_name, p.email into v_name, v_email from public.profiles p
 where p.id=auth.uid() and p.active and p.role::text='admin';
 if not found then raise exception 'Administrador activo requerido'; end if;
 select c.name into v_campaign from public.campaigns c where c.id=old.campaign_id and c.status='activa';
 if not found then raise exception 'Campaña no activa'; end if;
 insert into public.inventory_reopen_history
 (campaign_id,campaign_name,location_id,warehouse,zone,location,assigned_group,assigned_to,
 previous_status,previous_finished_at,new_status,actor_id,actor_name,actor_email,reason,reopened_at)
 values (old.campaign_id,v_campaign,old.id,old.warehouse,old.zone,old.location,old.assigned_group,old.assigned_to,
 old.status,old.finished_at,new.status,auth.uid(),coalesce(v_name,''),coalesce(v_email,''),v_reason,clock_timestamp());
 return new;
end;
$$;
revoke all on function inventory_private.audit_location_reopen() from public, anon, authenticated;
create trigger inventory_audit_location_reopen
 after update on public.campaign_locations for each row
 when (old.status in ('finalizada','cerrada') and new.status not in ('finalizada','cerrada'))
 execute function inventory_private.audit_location_reopen();

-- RPC invoker: conserva RLS y la protección de cierre existentes.
create function public.inventory_reopen_location(p_location_id text,p_expected_finished_at timestamptz,p_reason text)
returns public.campaign_locations
language plpgsql security invoker set search_path = '' as $$
declare
 v_row public.campaign_locations%rowtype;
 v_reason text := btrim(coalesce(p_reason,''));
begin
 if auth.uid() is null or public.current_user_role() is distinct from 'admin' then
   raise exception 'Reapertura exclusiva de administrador';
 end if;
 if char_length(v_reason) not between 5 and 500 then
   raise exception 'Registra un motivo de reapertura de 5 a 500 caracteres';
 end if;
 if p_expected_finished_at is null then raise exception 'Sincroniza para confirmar el cierre antes de reabrir'; end if;
 select * into v_row from public.campaign_locations where id=p_location_id for update;
 if not found or v_row.status not in ('finalizada','cerrada') or v_row.finished_at is distinct from p_expected_finished_at then
   raise exception 'El cierre cambió en el servidor. Sincroniza y revisa la ubicación';
 end if;
 perform set_config('inventory.reopen_location',p_location_id,true);
 perform set_config('inventory.reopen_reason',v_reason,true);
 update public.campaign_locations set status='en_conteo',finished_at=null,updated_at=greatest(clock_timestamp(),v_row.updated_at + interval '1 millisecond')
 where id=p_location_id returning * into v_row;
 if not found then raise exception 'Reapertura no confirmada'; end if;
 perform set_config('inventory.reopen_location','',true);
 perform set_config('inventory.reopen_reason','',true);
 return v_row;
end;
$$;
revoke all on function public.inventory_reopen_location(text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.inventory_reopen_location(text,timestamptz,text) to authenticated;
notify pgrst, 'reload schema';
