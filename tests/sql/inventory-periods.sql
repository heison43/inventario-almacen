begin;
do $test$
begin
 if (select inventory_period from public.campaigns where id='period-legacy') is distinct from '2026' then raise exception 'Legacy period not classified';end if;
 if (select status from public.campaigns where id='period-legacy') is distinct from 'activa' then raise exception 'Legacy status altered';end if;
 if (select inventory_period from public.review_batches where id='period-legacy-r') is distinct from '2026' then raise exception 'Legacy review not classified';end if;
 if (select count(*) from public.inventory_periods where status='active')<>1 then raise exception 'Expected one active period';end if;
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
 insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('period-pilot','Pilot','H','Z','pre2027');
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
 insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('period-pilot-2','Pilot 2','H','Z','pre2027');
 update public.inventory_periods set status='archived' where id='pre2027';
 update public.inventory_periods set status='active' where id='2027';
 begin
  update public.campaigns set name='changed' where id='period-pilot-2';raise exception 'Former pilot still writable';
 exception when check_violation then null;end;
 insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('period-official','Official','H','Z','2027');
 if has_table_privilege('authenticated','public.inventory_periods','UPDATE') or has_table_privilege('anon','public.inventory_periods','SELECT') then raise exception 'Period configuration privileges unsafe';end if;
end $test$;
rollback;
