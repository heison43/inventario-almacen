-- Smoke test de pilotos sobre datos ficticios; transacción revertida.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333'),('44444444-4444-4444-8444-444444444444');
insert into public.profiles(id,full_name,email,role,active) values
 ('11111111-1111-4111-8111-111111111111','Contador prueba','counter@example.invalid','contador',true),
 ('22222222-2222-4222-8222-222222222222','Admin prueba','admin@example.invalid','admin',true),
 ('33333333-3333-4333-8333-333333333333','Otro contador','other@example.invalid','contador',true),
 ('44444444-4444-4444-8444-444444444444','Inactivo','inactive@example.invalid','contador',false);
insert into public.campaigns(id,name,warehouse,zone,blind_count) values ('c-pilot','Piloto','H','Z',true);
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key,assigned_to,assigned_group,status) values ('l-pilot','c-pilot','H','Z','L1','pilot-L1','counter@example.invalid','grupo1','en_conteo');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,batch,system_qty) values
 ('s1-pilot','c-pilot','l-pilot','H','Z','L1','001','EA','B1',5),
 ('s2-pilot','c-pilot','l-pilot','H','Z','L1','001','EA','B2',2),
 ('s3-pilot','c-pilot','l-pilot','H','Z','L1','001','KG','B1',3);
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claim.email','counter@example.invalid',true);
insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status) values
 ('c-pilot::l-pilot::H::Z::L1::001::EA','c-pilot','l-pilot','H','Z','L1','001','EA',7,'ok'),
 ('c-pilot::l-pilot::H::Z::L1::001::KG','c-pilot','l-pilot','H','Z','L1','001','KG',2,'faltante');
do $$ begin
 if (select count(*) from public.v_reconciliation where campaign_id='c-pilot')<>2 then raise exception 'TEST: unidades mezcladas'; end if;
 if not exists(select 1 from public.v_reconciliation where campaign_id='c-pilot' and unit='EA' and system_qty=7 and difference=0) then raise exception 'TEST: unidades EA incorrectas'; end if;
 if not exists(select 1 from public.v_reconciliation where campaign_id='c-pilot' and unit='KG' and system_qty=3 and difference=-1) then raise exception 'TEST: unidades KG incorrectas'; end if;
end $$;
insert into public.inventory_photo_evidence(id,owner_id,campaign_id,location_id,item_id,material_code,location,warehouse,is_found,captured_at,object_path,byte_size,sha256) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','c-pilot','l-pilot','c-pilot::l-pilot::H::Z::L1::001::EA','001','L1','H',false,now(),'11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',123,repeat('a',64));
insert into storage.objects(bucket_id,name) values ('inventory-evidence-private','11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg');
do $$ begin
 if (select count(*) from storage.objects where bucket_id='inventory-evidence-private')<>1 then raise exception 'TEST: propietario no puede leer'; end if;
 begin
 insert into storage.objects(bucket_id,name) values ('inventory-evidence-private','11111111-1111-4111-8111-111111111111/otro.jpg');
 raise exception 'TEST: objeto sin metadatos permitido';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select set_config('request.jwt.claim.email','other@example.invalid',true);
do $$ begin
 if exists(select 1 from public.inventory_photo_evidence) or exists(select 1 from storage.objects) then raise exception 'TEST: acceso a evidencia ajena'; end if;
end $$;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
select set_config('request.jwt.claim.email','inactive@example.invalid',true);
do $$ begin
 if exists(select 1 from public.inventory_photo_evidence) or exists(select 1 from storage.objects) then raise exception 'TEST: acceso de perfil inactivo'; end if;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.jwt.claim.email','admin@example.invalid',true);
do $$ begin
 if (select count(*) from public.inventory_photo_evidence)<>1 or (select count(*) from storage.objects)<>1 then raise exception 'TEST: supervisor no puede consultar'; end if;
end $$;
insert into public.inventory_personnel(id,full_name) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Integrante prueba');
insert into public.inventory_team_assignments(work_date,shift,person_id,group_code) values ('2027-01-01','dia','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','grupo1');
do $$ begin
 if not exists(select 1 from public.inventory_team_assignments where updated_by='22222222-2222-4222-8222-222222222222') then raise exception 'TEST: asignación sin auditoría'; end if;
end $$;
reset role;
rollback;
