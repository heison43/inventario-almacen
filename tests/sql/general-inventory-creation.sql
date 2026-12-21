begin;
insert into auth.users(id) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
insert into public.profiles(id,full_name,email,role,active) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Admin general','general-admin@example.invalid','admin',true),('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Counter general','general-counter@example.invalid','contador',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
select set_config('request.jwt.claim.email','general-counter@example.invalid',true);
do $test$ begin
 begin perform public.inventory_create_general('No autorizado','2027-01-10','');raise exception 'Counter created general';
 exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true);
select set_config('request.jwt.claim.email','general-admin@example.invalid',true);
do $test$ declare a public.inventory_periods; b public.inventory_periods; begin
 a:=public.inventory_create_general('General enero 2027','2027-01-10','Primer ejercicio');
 b:=public.inventory_create_general('General julio 2027','2027-07-10','Segundo ejercicio');
 if a.id=b.id or a.kind<>'general' or b.kind<>'general' or a.status<>'planned' or b.status<>'planned' or a.category is not null or a.created_by is distinct from auth.uid() then raise exception 'Invalid general creation';end if;
 if a.id not like 'GENERAL-2027-01-%' or b.id not like 'GENERAL-2027-07-%' then raise exception 'Identity not unique by exercise';end if;
 perform public.inventory_transition_period(a.id,'activate','Fecha real confirmada','2027-01-10');
 begin perform public.inventory_transition_period(b.id,'activate','Fecha real confirmada','2027-07-10');raise exception 'Two general inventories active';
 exception when unique_violation then null;end;
 if (select status from public.inventory_periods where id=b.id)<>'planned' then raise exception 'Failed activation changed planned exercise';end if;
 if exists(select 1 from public.campaigns where inventory_period in (a.id,b.id)) then raise exception 'New inventory contains old campaigns';end if;
 if exists(select 1 from public.inventory_periods where id='CICLICO-2026-001' and status='planned') then raise exception 'Unused default cycle retained';end if;
 if (select name from public.inventory_periods where id='2027') is distinct from 'Inventario general enero 2027' then raise exception 'January label missing';end if;
end $test$;
reset role;
rollback;
