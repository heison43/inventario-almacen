-- Datos ficticios, transacción reversible. No ejecutar sobre datos operativos.
begin;
grant select,insert,update,delete on public.campaigns,public.campaign_locations,public.inventory_snapshot,public.group_counts,public.found_items to authenticated;
insert into auth.users values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.profiles(id,full_name,email,role,active) values
 ('11111111-1111-4111-8111-111111111111','Contador prueba','counter@example.invalid','contador',true),
 ('22222222-2222-4222-8222-222222222222','Supervisor prueba','admin@example.invalid','admin',true);
insert into public.campaigns(id,name,warehouse,zone) values ('audit-c','Campaña ficticia','H','Z');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key,assigned_to,assigned_group,status,finished_at)
values ('audit-l','audit-c','H','Z','L1','audit-c-L1','counter@example.invalid','grupo1','finalizada','2026-12-14 10:00:00+00');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,batch,system_qty)
values ('audit-s','audit-c','audit-l','H','Z','L1','001','EA','B1',5);
insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status,condition_qty)
values ('audit-c::audit-l::H::Z::L1::001::EA','audit-c','audit-l','H','Z','L1','001','EA',5,'ok',0);
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claim.email','counter@example.invalid',true);
do $$ begin
 begin
  perform public.inventory_reopen_location('audit-l','2026-12-14 10:00:00+00','Error de digitación');
  raise exception 'TEST: contador reabrió';
 exception when raise_exception then if sqlerrm not like 'Reapertura exclusiva%' then raise; end if; end;
 if exists(select 1 from public.inventory_reopen_history) then raise exception 'TEST: contador accedió al historial'; end if;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.jwt.claim.email','admin@example.invalid',true);
do $$ begin
 begin
  update public.campaign_locations set status='en_conteo',finished_at=null where id='audit-l';
  raise exception 'TEST: reapertura directa permitida';
 exception when raise_exception then if sqlerrm not like 'Reapertura requiere%' then raise; end if; end;
 begin
  perform public.inventory_reopen_location('audit-l','2026-12-14 10:00:00+00','   ');
  raise exception 'TEST: motivo vacío permitido';
 exception when raise_exception then if sqlerrm not like 'Registra un motivo%' then raise; end if; end;
 begin
  perform public.inventory_reopen_location('audit-l','2026-12-13 10:00:00+00','Error de digitación');
  raise exception 'TEST: cierre desactualizado permitido';
 exception when raise_exception then if sqlerrm not like 'El cierre cambió%' then raise; end if; end;
 if exists(select 1 from public.inventory_reopen_history where location_id='audit-l') then raise exception 'TEST: intento fallido dejó historial'; end if;
 perform public.inventory_reopen_location('audit-l','2026-12-14 10:00:00+00','Error de digitación');
 if not exists(select 1 from public.campaign_locations where id='audit-l' and status='en_conteo' and finished_at is null and assigned_group='grupo1') then raise exception 'TEST: transición inválida'; end if;
 if not exists(select 1 from public.inventory_reopen_history where location_id='audit-l' and reason='Error de digitación' and actor_id=auth.uid() and actor_name='Supervisor prueba' and previous_status='finalizada' and new_status='en_conteo' and reopened_at is not null) then raise exception 'TEST: auditoría incompleta'; end if;
 if not exists(select 1 from public.group_counts where location_id='audit-l' and physical_qty=5) then raise exception 'TEST: conteo alterado'; end if;
 begin
  delete from public.inventory_reopen_history where location_id='audit-l';
  raise exception 'TEST: historial eliminable';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claim.email','counter@example.invalid',true);
update public.group_counts set physical_qty=6 where location_id='audit-l';
update public.campaign_locations set status='finalizada',finished_at='2026-12-14 11:00:00+00' where id='audit-l';
do $$ begin
 if exists(select 1 from public.inventory_reopen_history where location_id='audit-l') then raise exception 'TEST: contador puede consultar auditoría'; end if;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.jwt.claim.email','admin@example.invalid',true);
select public.inventory_reopen_location('audit-l','2026-12-14 11:00:00+00','Revisión de material encontrado');
do $$ begin
 if (select count(*) from public.inventory_reopen_history where location_id='audit-l')<>2 then raise exception 'TEST: no se conservaron ambas reaperturas'; end if;
 if not exists(select 1 from public.group_counts where location_id='audit-l' and physical_qty=6) then raise exception 'TEST: no se conservó corrección'; end if;
end $$;
reset role;
rollback;
