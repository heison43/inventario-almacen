-- Datos ficticios. Prueba el esquema versionado con funciones Auth simuladas.
-- No sustituye pruebas de PostgREST ni políticas desplegadas de Supabase.
begin;
grant select,insert,update,delete on all tables in schema public to authenticated;
insert into auth.users values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333');
insert into public.profiles(id,full_name,email,role,active) values
 ('11111111-1111-4111-8111-111111111111','Contador prueba','counter@example.invalid','contador',true),
 ('22222222-2222-4222-8222-222222222222','Supervisor prueba','admin@example.invalid','admin',true),
 ('33333333-3333-4333-8333-333333333333','Inactivo prueba','inactive@example.invalid','contador',false);
insert into public.campaigns(id,name,warehouse,zone) values ('c','Campaña ficticia','H','Z');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key,assigned_to,assigned_group,status) values
 ('l','c','H','Z','L1','c-L1','counter@example.invalid','grupo1','en_conteo'),
 ('loc_found_c_L2','c','H','Z','L2','c-L2','counter@example.invalid','grupo1','en_conteo');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,batch,system_qty) values
 ('s','c','l','H','Z','L1','001','EA','B1',5),
 ('s2','c','l','H','Z','L1','001','EA','B2',2);

set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claim.email','counter@example.invalid',true);
do $$
begin
 begin
   update public.campaign_locations set status='finalizada',finished_at=now() where id='l';
   raise exception 'TEST: se permitió cerrar con pendientes';
 exception when raise_exception then
   if sqlerrm not like 'Hay materiales pendientes%' then raise; end if;
 end;
 begin
   update public.campaign_locations set assigned_group='grupo2' where id='l';
   raise exception 'TEST: se permitió cambiar grupo';
 exception when raise_exception then
   if sqlerrm not like 'El contador no puede cambiar asignaciones%' then raise; end if;
 end;
 begin
   update public.campaign_locations set status='finalizada',finished_at=now() where id='loc_found_c_L2';
   raise exception 'TEST: se cerró una ubicación encontrada vacía';
 exception when raise_exception then
   if sqlerrm not like 'Ubicación sin base%' then raise; end if;
 end;
end $$;

insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status,condition_qty)
 values ('c::l::H::Z::L1::001::EA','c','l','H','Z','L1','001','EA',0,'faltante',0);
insert into public.found_items(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty)
 values ('f','c','loc_found_c_L2','H','Z','L2','009','EA',1);
update public.campaign_locations set status='finalizada',finished_at=now() where id in ('l','loc_found_c_L2');
do $$
begin
 if (select count(*) from public.campaign_locations where status='finalizada')<>2 then raise exception 'TEST: no se cerraron ubicaciones válidas'; end if;
 begin
   update public.group_counts set physical_qty=2 where id='c::l::H::Z::L1::001::EA';
   raise exception 'TEST: se editó un conteo cerrado';
 exception when raise_exception then
   if sqlerrm not like 'Ubicación finalizada%' then raise; end if;
 end;
 begin
   delete from public.found_items where id='f';
   raise exception 'TEST: se borró un encontrado cerrado';
 exception when raise_exception then
   if sqlerrm not like 'Ubicación finalizada%' then raise; end if;
 end;
 begin
   update public.campaign_locations set status='en_conteo',finished_at=null where id='l';
   raise exception 'TEST: el contador reabrió';
 exception when raise_exception then
   if sqlerrm not like 'Reapertura exclusiva%' then raise; end if;
 end;
end $$;

select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.jwt.claim.email','admin@example.invalid',true);
update public.campaign_locations set status='en_conteo',finished_at=null where id='l';
do $$
begin
 if not exists(select 1 from public.campaign_locations where id='l' and status='en_conteo') then raise exception 'TEST: reapertura administrativa falló'; end if;
 begin
   update public.group_counts set condition_qty=3,physical_qty=2 where id='c::l::H::Z::L1::001::EA';
   raise exception 'TEST: se aceptaron cantidades afectadas inválidas';
 exception when raise_exception then
   if sqlerrm not like 'Cantidad afectada inválida%' then raise; end if;
 end;
end $$;
update public.group_counts set physical_qty=7,status='ok' where id='c::l::H::Z::L1::001::EA';
update public.campaign_locations set status='finalizada',finished_at=now() where id='l';
do $$ begin
 if not exists(select 1 from public.group_counts where id='c::l::H::Z::L1::001::EA' and physical_qty=7) then raise exception 'TEST: actualización tras reapertura falló'; end if;
end $$;
reset role;
rollback;
