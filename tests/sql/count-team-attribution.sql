begin;
insert into auth.users(id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into public.profiles(id,full_name,email,role,active) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Team admin','team-admin@example.invalid','admin',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Team counter','team-counter@example.invalid','contador',true),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Inactive counter','team-inactive@example.invalid','contador',false);
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('team-test','Team test','cyclic','custom',current_date,'active');
insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('team-c','Team test','H','Z','team-test');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key,assigned_to,assigned_group) values
 ('team-l','team-c','H','Z','L1','team-key','team-counter@example.invalid','grupo1'),
 ('team-other','team-c','H','Z','L2','team-key2','other@example.invalid','grupo2');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,material_name,unit,batch,system_qty,unit_price,total_value) values('team-s','team-c','team-l','H','Z','L1','TEST','Fixture','EA','S/L',2,1,2);
insert into public.inventory_personnel(id,full_name) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Ana fixture'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Luis fixture');
insert into public.inventory_team_assignments(work_date,shift,person_id,group_code) values ((clock_timestamp() at time zone 'America/Bogota')::date,'dia','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','grupo1');
set local role authenticated;
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claim.email','team-counter@example.invalid',true);
do $test$ declare s jsonb; t text; observed timestamptz:=clock_timestamp(); d date:=(clock_timestamp() at time zone 'America/Bogota')::date;
begin
 s:=public.inventory_capture_count_team('team-l',d,'dia');
 if s->'members' is distinct from '["Ana fixture"]'::jsonb then raise exception 'Wrong roster';end if;
 t:=(s||jsonb_build_object('observed_at',observed,'bound_at',observed))::text;
 insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status,counted_by,counted_at,count_team) values('team-c::team-l::H::Z::L1::TEST::EA','team-c','team-l','H','Z','L1','TEST','EA',2,'ok','team-counter@example.invalid',observed,t);
 insert into public.found_items(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,count_team) values('team-f','team-c','team-l','H','Z','L1','NEW','EA',1,t);
 begin perform public.inventory_capture_count_team('team-other',d,'dia');raise exception 'Unauthorized roster read';exception when insufficient_privilege then null;end;
 begin update public.group_counts set count_team=jsonb_set(t::jsonb,'{members}','["Inventado"]'::jsonb)::text where id='team-c::team-l::H::Z::L1::TEST::EA';raise exception 'Forged roster accepted';exception when check_violation then null;end;
end $test$;
reset role;
-- Roster change and rename must not affect an existing count.
update public.inventory_team_assignments set group_code=null where person_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
insert into public.inventory_team_assignments(work_date,shift,person_id,group_code) values ((clock_timestamp() at time zone 'America/Bogota')::date,'dia','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','grupo1');
update public.inventory_personnel set full_name='Ana renombrada' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
do $test$ declare s jsonb; begin
 s:=public.inventory_capture_count_team('team-l',(clock_timestamp() at time zone 'America/Bogota')::date,'dia');
 if s->'members' is distinct from '["Luis fixture"]'::jsonb then raise exception 'Roster not updated';end if;
 if (select count_team::jsonb->'members' from public.group_counts where id='team-c::team-l::H::Z::L1::TEST::EA') is distinct from '["Ana fixture"]'::jsonb then raise exception 'Old count roster changed';end if;
 if (select count_team::jsonb->'members' from public.found_items where id='team-f') is distinct from '["Ana fixture"]'::jsonb then raise exception 'Found roster changed';end if;
 -- A conflict replacement retains the proposed team, not the current server roster.
 declare g public.group_counts%rowtype; n public.group_counts%rowtype; proposed text; observed timestamptz:=clock_timestamp();
 begin
  select * into g from public.group_counts where id='team-c::team-l::H::Z::L1::TEST::EA';
  proposed:=(s||jsonb_build_object('observed_at',observed,'bound_at',observed))::text;
  n:=public.inventory_resolve_count(g.id,g.updated_at,'replace_remote','grupo1',jsonb_build_object('physical_qty',1,'condition_qty',0,'material_condition','buen_estado','comment','Fixture conflict','device_id',null,'count_team',proposed));
  if n.count_team::jsonb->'members' is distinct from '["Luis fixture"]'::jsonb or (n.count_team::jsonb->>'observed_at')::timestamptz is distinct from observed then raise exception 'Conflict lost team provenance';end if;
 end;
 update public.group_counts set counted_at=clock_timestamp()+interval '1 second' where id='team-c::team-l::H::Z::L1::TEST::EA';
 if (select count_team from public.group_counts where id='team-c::team-l::H::Z::L1::TEST::EA') is not null then raise exception 'Legacy writer inherited roster';end if;
end $test$;
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select set_config('request.jwt.claim.email','team-inactive@example.invalid',true);
do $test$ begin
 begin perform public.inventory_capture_count_team('team-l',(clock_timestamp() at time zone 'America/Bogota')::date,'dia');raise exception 'Inactive user read roster';exception when insufficient_privilege then null;end;
end $test$;
reset role;
rollback;
