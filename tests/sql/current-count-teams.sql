begin;
insert into auth.users(id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into public.profiles(id,full_name,email,role,active) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Current team admin','team-admin@example.invalid','admin',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Current counter','team-counter@example.invalid','contador',true),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Inactive counter','team-inactive@example.invalid','contador',false);
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('v42-test','Current team test','cyclic','custom',current_date,'active');
insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('v42-c','Team test','H','Z','v42-test');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key,assigned_to,assigned_group) values
 ('v42-l','v42-c','H','Z','L1','v42-key','team-counter@example.invalid','grupo1'),
 ('v42-other','v42-c','H','Z','L2','v42-key2','other@example.invalid','grupo2');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,material_name,unit,batch,system_qty,unit_price,total_value) values('v42-s','v42-c','v42-l','H','Z','L1','TEST','Fixture','EA','S/L',2,1,2);
insert into public.inventory_personnel(id,full_name) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Ana fixture'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Luis fixture');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claim.email','team-admin@example.invalid',true);
select public.inventory_set_current_count_team('grupo1','dia',array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid],null);
select public.inventory_set_current_count_team('grupo2','noche','{}'::uuid[],null);
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claim.email','team-counter@example.invalid',true);
do $test$ declare rows jsonb;s jsonb;t text;observed timestamptz:=clock_timestamp();
begin
 rows:=public.inventory_list_current_count_teams();
 if jsonb_array_length(rows)<>1 or rows->0->>'group_code'<>'grupo1' or rows->0->'person_ids'<>'[]'::jsonb then raise exception 'Incorrect counter roster scope';end if;
 s:=rows->0->'snapshot';
 if s->'members' is distinct from '["Ana fixture","Luis fixture"]'::jsonb then raise exception 'Wrong roster';end if;
 t:=(s||jsonb_build_object('observed_at',observed,'bound_at',observed))::text;
 insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status,counted_by,counted_at,count_team) values('v42-c::v42-l::H::Z::L1::TEST::EA','v42-c','v42-l','H','Z','L1','TEST','EA',2,'ok','team-counter@example.invalid',observed,t);
 begin perform public.inventory_set_current_count_team('grupo1','noche','{}'::uuid[],null);raise exception 'Counter changed roster';exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claim.email','team-admin@example.invalid',true);
do $test$ declare rev timestamptz; rows jsonb; a jsonb; b jsonb;
begin
 select (x->>'updated_at')::timestamptz into rev from jsonb_array_elements(public.inventory_list_current_count_teams()) x where x->>'group_code'='grupo2';
 perform public.inventory_set_current_count_team('grupo2','noche',array['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid],rev);
 rows:=public.inventory_list_current_count_teams();
 select x into a from jsonb_array_elements(rows) x where x->>'group_code'='grupo1';
 select x into b from jsonb_array_elements(rows) x where x->>'group_code'='grupo2';
 if a->'snapshot'->'members' is distinct from '["Ana fixture"]'::jsonb or b->'snapshot'->'members' is distinct from '["Luis fixture"]'::jsonb then raise exception 'Atomic transfer failed';end if;
 if (select count_team::jsonb->'members' from public.group_counts where id='v42-c::v42-l::H::Z::L1::TEST::EA') is distinct from '["Ana fixture","Luis fixture"]'::jsonb then raise exception 'Historical attribution changed';end if;
 begin perform public.inventory_set_current_count_team('grupo2','dia','{}'::uuid[],rev);raise exception 'stale write accepted' using errcode='P0002';exception when raise_exception then null;end;
 perform public.inventory_set_current_count_team('grupo1','noche','{}'::uuid[],(a->>'updated_at')::timestamptz);
 if (select x->'snapshot' from jsonb_array_elements(public.inventory_list_current_count_teams()) x where x->>'group_code'='grupo1') is distinct from 'null'::jsonb then raise exception 'Roster not cleared';end if;
end $test$;
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select set_config('request.jwt.claim.email','team-inactive@example.invalid',true);
do $test$ begin
 begin perform public.inventory_list_current_count_teams();raise exception 'Inactive user read roster';exception when insufficient_privilege then null;end;
end $test$;
reset role;
do $test$ begin
 if has_function_privilege('anon','public.inventory_list_current_count_teams()','EXECUTE') or has_function_privilege('anon','public.inventory_set_current_count_team(text,text,uuid[],timestamptz)','EXECUTE') then raise exception 'Anonymous roster access';end if;
end $test$;
rollback;
