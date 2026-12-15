begin;
grant select,insert,update,delete on public.campaigns,public.campaign_locations,public.inventory_snapshot to authenticated;
insert into auth.users values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.profiles(id,full_name,email,role,active) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Admin manifiesto','manifest@example.invalid','admin',true);
insert into public.campaigns(id,name,warehouse,zone) values ('c','Manifest fixture','H','Z');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key) values ('l','c','H','Z','L','manifest-l'),('l-empty','c','H','Z','L2','manifest-empty');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,material_name,material_name_cn,unit,batch,system_qty,department,purchase_order,unit_price,total_value,raw_lines)
values ('s1','c','l','H','Z','L','001','Disco','','EA','B',5,'','',1.2500,6.25,1);
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claim.email','manifest@example.invalid',true);
do $test$
declare m jsonb; changed jsonb; expected text;
begin
 expected:=encode(sha256(convert_to('["s1","c","l","H","Z","L","001","Disco","","EA","B","5","","","1.25","6.25","1"]','UTF8')),'hex');
 m:=public.inventory_snapshot_manifest(array['l','l-empty']);
 if m->'l'->>'digest' is distinct from expected or m->'l'->>'count' is distinct from '1' or m->'l-empty'->>'count' is distinct from '0' then raise exception 'TEST: manifiesto incorrecto %',m; end if;
 update public.inventory_snapshot set system_qty=7 where id='s1';
 changed:=public.inventory_snapshot_manifest(array['l']);
 if changed->'l'->>'digest'=expected then raise exception 'TEST: cambio no detectado';end if;
end $test$;
reset role;
do $test$ begin
 if has_function_privilege('anon','public.inventory_snapshot_manifest(text[])','EXECUTE') then raise exception 'TEST: ejecución anónima';end if;
end $test$;
rollback;
