begin;
insert into auth.users values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.profiles(id,full_name,email,role,active) values ('11111111-1111-4111-8111-111111111111','Contador','counter@example.invalid','contador',true),('22222222-2222-4222-8222-222222222222','Admin','admin@example.invalid','admin',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.jwt.claim.email','admin@example.invalid',true);
insert into public.inventory_material_catalog(material_code,unit,material_name,unit_price) values('001','EA','Disco',42);
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claim.email','counter@example.invalid',true);
do $$ begin
 if (select unit_price from public.inventory_material_catalog where material_code='001') is distinct from 42::numeric then raise exception 'TEST read failed';end if;
 begin
 insert into public.inventory_material_catalog(material_code,unit,material_name) values('002','EA','Otro');
 raise exception 'TEST counter insert accepted';exception when insufficient_privilege then null;end;
 update public.inventory_material_catalog set material_name='Incorrecto' where material_code='001';
 if found then raise exception 'TEST counter update accepted';end if;
end $$;
reset role;
rollback;
