begin;
insert into auth.users values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.profiles(id,full_name,email,role,active) values ('11111111-1111-4111-8111-111111111111','Contador','counter@example.invalid','contador',true),('22222222-2222-4222-8222-222222222222','Admin','admin@example.invalid','admin',true);
insert into public.campaigns(id,name,warehouse,zone) values('audit-c','Prueba','H','Z');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key,assigned_to,assigned_group,status) values('audit-l','audit-c','H','Z','L1','audit-c-L1','counter@example.invalid','grupo1','en_conteo');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,batch,system_qty) values('audit-s','audit-c','audit-l','H','Z','L1','001','EA','B',10);
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claim.email','counter@example.invalid',true);
insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status,condition_qty,last_writer_device) values('audit-c::audit-l::H::Z::L1::001::EA','audit-c','audit-l','H','Z','L1','001','EA',10,'ok',0,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
do $$ declare g public.group_counts%rowtype; old_revision timestamptz; begin
 select * into g from public.group_counts where campaign_id='audit-c'; old_revision:=g.updated_at;
 select * into g from public.inventory_resolve_count(g.id,g.updated_at,'keep_remote','grupo1','{"physical_qty":5}');
 if g.physical_qty<>10 then raise exception 'TEST keep'; end if;
 select * into g from public.inventory_resolve_count(g.id,g.updated_at,'replace_remote','grupo1','{"physical_qty":5,"device_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}');
 if g.last_writer_device is distinct from 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid or g.physical_qty<>5 or g.status<>'faltante' or g.updated_at=old_revision then raise exception 'TEST replace'; end if;
 begin
 perform public.inventory_resolve_count(g.id,old_revision,'replace_remote','grupo1','{"physical_qty":900}');
 raise exception 'TEST stale accepted'; exception when raise_exception then if sqlerrm not like 'La versión%' then raise; end if; end;
 begin
 perform public.inventory_resolve_count(g.id,g.updated_at,'replace_remote','grupo2','{"physical_qty":900}');
 raise exception 'TEST group accepted'; exception when raise_exception then if sqlerrm not like 'La asignación%' then raise; end if; end;
 if exists(select 1 from public.inventory_count_history) then raise exception 'TEST counter audit visible'; end if;
 begin
 delete from public.inventory_count_history;
 raise exception 'TEST delete permission'; exception when insufficient_privilege then null; end;
end $$;
update public.group_counts set physical_qty=6,status='faltante' where campaign_id='audit-c';
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.jwt.claim.email','admin@example.invalid',true);
do $$ begin
 if (select count(*) from public.inventory_count_history where campaign_id='audit-c')<>5 then raise exception 'TEST audit count'; end if;
 if not exists(select 1 from public.inventory_count_history where action='REPLACE_REMOTE' and before_value->>'last_writer_device'='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and after_value->>'last_writer_device'='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then raise exception 'TEST device audit missing'; end if;
 if not exists(select 1 from public.inventory_count_history where action='UPDATE' and before_value->>'physical_qty'='5' and after_value->>'physical_qty'='6' and assigned_group='grupo1') then raise exception 'TEST ordinary correction missing'; end if;
end $$;
reset role;
rollback;
