begin;
insert into auth.users values ('ffffffff-ffff-4fff-8fff-ffffffffffff');
insert into public.profiles(id,full_name,email,role,active) values ('ffffffff-ffff-4fff-8fff-ffffffffffff','Admin categories','categories@example.invalid','admin',true);
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('legacy-abc','Historical ABC','cyclic','abc',current_date,'archived');
set local role authenticated;
select set_config('request.jwt.claim.sub','ffffffff-ffff-4fff-8fff-ffffffffffff',true);
select set_config('request.jwt.claim.email','categories@example.invalid',true);
do $test$ begin
 begin
  insert into public.inventory_periods(name,category,cut_date) values('ABC not allowed','abc',current_date);raise exception 'ABC creation allowed';
 exception when insufficient_privilege then null;end;
 insert into public.inventory_periods(name,category,cut_date) values('Allowed category','high_value',current_date);
 if not exists(select 1 from public.inventory_periods where id='legacy-abc' and category='abc') then raise exception 'Historical category lost';end if;
end $test$;
reset role;
rollback;
