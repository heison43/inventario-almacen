begin;
insert into auth.users(id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into public.profiles(id,full_name,email,role,active) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','History admin','history-admin@example.invalid','admin',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','History counter','history-counter@example.invalid','contador',true),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Inactive counter','history-inactive@example.invalid','contador',false);
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('rls-perf','Policy performance','cyclic','custom',current_date,'active');
insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('rls-perf-c','Policy performance','H','Z','rls-perf');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key,assigned_to) values
 ('rls-perf-l1','rls-perf-c','H','Z','L1','rls-perf-key1','history-counter@example.invalid'),
 ('rls-perf-l2','rls-perf-c','H','Z','L2','rls-perf-key2','other@example.invalid'),
 ('rls-perf-l3','rls-perf-c','H','Z','L3','rls-perf-key3',null);
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,material_name,unit,batch,system_qty,unit_price,total_value)
select 'rls-perf-s'||n,'rls-perf-c','rls-perf-l'||n,'H','Z','L'||n,'TEST','Fixture','EA','S/L',2,1,2 from generate_series(1,3)n;
insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status)
select 'rls-perf-c::rls-perf-l'||n||'::H::Z::L'||n||'::TEST::EA','rls-perf-c','rls-perf-l'||n,'H','Z','L'||n,'TEST','EA',2,'ok' from generate_series(1,3)n;
insert into public.found_items(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty)
select 'rls-perf-f'||n,'rls-perf-c','rls-perf-l'||n,'H','Z','L'||n,'TEST-NEW','EA',1 from generate_series(1,3)n;
set local role authenticated;
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claim.email','history-counter@example.invalid',true);
do $test$ begin
 if (select array_agg(location order by location) from public.inventory_snapshot where campaign_id='rls-perf-c') is distinct from array['L1','L3']::text[] then raise exception 'Counter snapshot scope changed';end if;
 if (select array_agg(location order by location) from public.group_counts where campaign_id='rls-perf-c') is distinct from array['L1','L3']::text[] then raise exception 'Counter count scope changed';end if;
 if (select array_agg(location order by location) from public.found_items where campaign_id='rls-perf-c') is distinct from array['L1','L3']::text[] then raise exception 'Counter found scope changed';end if;
end $test$;
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select set_config('request.jwt.claim.email','history-inactive@example.invalid',true);
do $test$ begin
 if exists(select 1 from public.inventory_snapshot where campaign_id='rls-perf-c') or exists(select 1 from public.group_counts where campaign_id='rls-perf-c') or exists(select 1 from public.found_items where campaign_id='rls-perf-c') then raise exception 'Inactive user read inventory';end if;
end $test$;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claim.email','history-admin@example.invalid',true);
do $test$ begin
 if (select count(*) from public.inventory_snapshot where campaign_id='rls-perf-c')<>3 or (select count(*) from public.group_counts where campaign_id='rls-perf-c')<>3 or (select count(*) from public.found_items where campaign_id='rls-perf-c')<>3 then raise exception 'Admin rows missing';end if;
end $test$;
reset role;
rollback;
