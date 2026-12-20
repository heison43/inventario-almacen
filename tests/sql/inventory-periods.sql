begin;
do $test$
begin
 if (select inventory_period from public.campaigns where id='period-legacy') is distinct from '2026' then raise exception 'Legacy period not classified';end if;
 if (select status from public.campaigns where id='period-legacy') is distinct from 'activa' then raise exception 'Legacy status altered';end if;
 if (select inventory_period from public.review_batches where id='period-legacy-r') is distinct from '2026' then raise exception 'Legacy review not classified';end if;
 if (select count(*) from public.inventory_periods where status='active')<>0 then raise exception 'No exercise should be active before coordinated cutover';end if;
 update public.inventory_periods set status='active',cut_date=current_date where id='CICLICO-2026-001';
 begin
  update public.campaigns set name='altered' where id='period-legacy';raise exception 'Legacy edit not blocked';
 exception when check_violation then null;end;
 begin
  delete from public.campaigns where id='period-legacy';raise exception 'Legacy deletion not blocked';
 exception when check_violation then null;end;
 begin
  update public.campaign_locations set assigned_group='grupo2' where id='period-legacy-l';raise exception 'Legacy reassignment not blocked';
 exception when check_violation then null;end;
 begin
  insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code)
   values('period-bad-s','period-legacy','period-legacy-l','H','Z','L','001');raise exception 'Legacy snapshot write not blocked';
 exception when check_violation then null;end;
 begin
  insert into public.review_items(id,batch_id,material_code) values('period-bad-r','period-legacy-r','001');raise exception 'Legacy review write not blocked';
 exception when check_violation then null;end;
 begin
  insert into public.campaigns(id,name,warehouse,zone) values('period-old-client','Old client','H','Z');raise exception 'Old client insert not blocked';
 exception when check_violation then null;end;
 begin
  insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('period-planned','Future','H','Z','2027');raise exception 'Planned period insert not blocked';
 exception when check_violation then null;end;
 insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('period-pilot','Pilot','H','Z','CICLICO-2026-001');
 insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key) values('period-pilot-l','period-pilot','H','Z','L2','period-pilot-key');
 insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code) values('period-pilot-s','period-pilot','period-pilot-l','H','Z','L2','001');
 begin
  insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code)
   values('period-cross','period-pilot','period-legacy-l','H','Z','L','001');raise exception 'Cross-period reference not blocked';
 exception when check_violation then null;end;
 begin
  update public.campaigns set inventory_period='2026' where id='period-pilot';raise exception 'Changing period not blocked';
 exception when check_violation then null;end;
 delete from public.campaigns where id='period-pilot';
 if exists(select 1 from public.inventory_snapshot where id='period-pilot-s') then raise exception 'Active cascade did not work';end if;
 insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('period-pilot-2','Pilot 2','H','Z','CICLICO-2026-001');
 insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('cycle-independent','Independent cycle','cyclic','random',current_date,'active');
 insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('period-cycle-2','Cycle 2','H','Z','cycle-independent');
 begin
  update public.campaign_locations set campaign_id='period-cycle-2' where id='period-legacy-l';raise exception 'Cross-period move not blocked';
 exception when check_violation then null;end;
 update public.inventory_periods set status='active' where id='2027';
 if (select count(*) from public.inventory_periods where status='active')<>3 then raise exception 'Parallel general and cyclic inventories failed';end if;
 update public.inventory_periods set status='archived' where id='CICLICO-2026-001';
 begin
  update public.campaigns set name='changed' where id='period-pilot-2';raise exception 'Former pilot still writable';
 exception when check_violation then null;end;
 insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('period-official','Official','H','Z','2027');
 if has_table_privilege('authenticated','public.inventory_periods','UPDATE') or has_table_privilege('anon','public.inventory_periods','SELECT') then raise exception 'Period configuration privileges unsafe';end if;
end $test$;
insert into auth.users values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into public.profiles(id,full_name,email,role,active) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Admin fixture','cycle-admin@example.invalid','admin',true),('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Counter fixture','cycle-counter@example.invalid','contador',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claim.email','cycle-admin@example.invalid',true);
do $test$ declare v_id text;begin
 insert into public.inventory_periods(name,category,cut_date) values('Cycle admin fixture','high_value',current_date) returning id into v_id;
 if v_id not like 'CICLICO-%' then raise exception 'Server identity missing';end if;
 begin
  insert into public.inventory_periods(id,name,category,cut_date) values('manual-id','Bad fixture','random',current_date);raise exception 'Client can override cycle identity';
 exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select set_config('request.jwt.claim.email','cycle-counter@example.invalid',true);
do $test$ begin
 begin
  insert into public.inventory_periods(name,category,cut_date) values('Unauthorized cycle','random',current_date);raise exception 'Counter can create cycle';
 exception when insufficient_privilege then null;end;
end $test$;
reset role;
rollback;
