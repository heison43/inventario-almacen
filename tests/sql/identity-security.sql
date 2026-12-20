begin;
insert into auth.users(id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),('cccccccc-cccc-4ccc-8ccc-cccccccccccc'),('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
insert into public.profiles(id,full_name,email,role,active) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Active admin','active-admin@example.invalid','admin',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Inactive admin','inactive-admin@example.invalid','admin',false);
insert into public.authorized_users(full_name,email,role,active,claimed_by) values
 ('Inactive admin','inactive-admin@example.invalid','admin',true,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
 ('New counter','new-counter@example.invalid','contador',true,null),
 ('Claimed invitation','claimed@example.invalid','admin',true,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('Existing admin','active-admin@example.invalid','contador',true,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('security-cycle','Security fixture','cyclic','custom',current_date,'active');
insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('security-c','Security fixture','H','Z','security-cycle');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key) values('security-l','security-c','H','Z','L','security-key');
set local role authenticated;
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claim.email','inactive-admin@example.invalid',true);
do $test$ begin
 if public.is_admin() or public.is_admin_user() or public.is_active_inventory_user() or public.is_counter_or_admin_for_location('security-l') then raise exception 'Inactive profile has operational access';end if;
 if exists(select 1 from public.campaigns) or exists(select 1 from public.campaign_locations) then raise exception 'Inactive user sees operational records';end if;
 begin perform public.claim_profile_from_invitation();raise exception 'Inactive profile reactivated';
 exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
select set_config('request.jwt.claim.email','active-admin@example.invalid',true);
do $test$ begin
 if public.is_admin_user() or public.is_active_inventory_user() or exists(select 1 from public.campaigns) then raise exception 'Email alone authorized another UUID';end if;
 begin perform public.claim_profile_from_invitation();raise exception 'Another account claimed used invitation';
 exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select set_config('request.jwt.claim.email','new-counter@example.invalid',true);
do $test$ declare p public.profiles;begin
 p:=public.claim_profile_from_invitation();
 if p.role<>'contador' or not p.active or p.id is distinct from auth.uid() then raise exception 'First invitation claim failed';end if;
 if not public.is_active_inventory_user() or not public.is_counter_or_admin_for_location('security-l') then raise exception 'Counter access lost';end if;
 if public.is_admin_user() then raise exception 'Counter granted admin';end if;
end $test$;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claim.email','active-admin@example.invalid',true);
do $test$ declare p public.profiles;begin
 p:=public.claim_profile_from_invitation();
 if p.role<>'admin' or not public.is_admin_user() then raise exception 'Claim changed existing admin role';end if;
end $test$;
reset role;
do $test$ begin
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute')) then raise exception 'Privileged exposed function remains';end if;
 if (select active from public.profiles where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then raise exception 'Inactive profile modified';end if;
end $test$;
rollback;
