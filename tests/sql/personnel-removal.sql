begin;
insert into auth.users(id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.profiles(id,full_name,email,role,active) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Removal admin','remove-admin@example.invalid','admin',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Removal counter','remove-counter@example.invalid','contador',true);
insert into public.inventory_personnel(id,full_name,staff_ref) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Ana fixture','fixture-ref'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Luis fixture',null);
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claim.email','remove-admin@example.invalid',true);
insert into public.inventory_team_assignments(work_date,shift,person_id,group_code) values(current_date,'dia','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','grupo1');
select public.inventory_set_current_count_team('grupo1','dia',array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid],null);
do $test$ declare rev timestamptz;
begin
 begin perform public.inventory_delete_person('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');raise exception 'Assigned person removed' using errcode='P0002';exception when raise_exception then null;end;
 select (x->>'updated_at')::timestamptz into rev from jsonb_array_elements(public.inventory_list_current_count_teams()) x where x->>'group_code'='grupo1';
 perform public.inventory_set_current_count_team('grupo1','dia',array['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid],rev);
end $test$;
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claim.email','remove-counter@example.invalid',true);
do $test$ begin
 begin perform public.inventory_delete_person('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');raise exception 'Counter removed person';exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claim.email','remove-admin@example.invalid',true);
select public.inventory_delete_person('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
do $test$ declare rev timestamptz;
begin
 if not exists(select 1 from public.inventory_personnel where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and deleted_at is not null and not active and full_name='Ana fixture') then raise exception 'Logical deletion failed';end if;
 if not exists(select 1 from public.inventory_team_assignments where person_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then raise exception 'Historical assignment lost';end if;
 if (select x->'snapshot'->'members' from jsonb_array_elements(public.inventory_list_current_count_teams()) x where x->>'group_code'='grupo1') is distinct from '["Luis fixture"]'::jsonb then raise exception 'Remaining member changed';end if;
 begin update public.inventory_personnel set active=true,deleted_at=null where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';raise exception 'Deleted person reactivated' using errcode='P0002';exception when raise_exception then null;end;
 select (x->>'updated_at')::timestamptz into rev from jsonb_array_elements(public.inventory_list_current_count_teams()) x where x->>'group_code'='grupo1';
 begin perform public.inventory_set_current_count_team('grupo1','dia',array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid],rev);raise exception 'Deleted person reassigned' using errcode='P0002';exception when raise_exception then null;end;
end $test$;
insert into public.inventory_personnel(full_name,staff_ref) values('Ana corrected fixture','fixture-ref');
reset role;
do $test$ begin
 if not exists(select 1 from inventory_private.count_team_snapshots where group_code='grupo1' and members='["Ana fixture","Luis fixture"]'::jsonb) then raise exception 'Historical snapshot lost';end if;
 if has_function_privilege('anon','public.inventory_delete_person(uuid)','EXECUTE') then raise exception 'Anonymous delete privilege';end if;
end $test$;
rollback;
