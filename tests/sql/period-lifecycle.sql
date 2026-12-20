begin;
insert into auth.users values ('ffffffff-ffff-4fff-8fff-ffffffffffff'),('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.profiles(id,full_name,email,role,active) values ('ffffffff-ffff-4fff-8fff-ffffffffffff','Admin lifecycle','lifecycle-admin@example.invalid','admin',true),('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Counter lifecycle','lifecycle-counter@example.invalid','contador',true);
insert into public.inventory_periods(id,name,kind,category,status) values('life-cycle','Lifecycle fixture','cyclic','custom','planned');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claim.email','lifecycle-counter@example.invalid',true);
do $test$ begin
 begin
  perform public.inventory_transition_period('life-cycle','activate','Fecha real confirmada',current_date);raise exception 'Counter activation allowed';
 exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claim.sub','ffffffff-ffff-4fff-8fff-ffffffffffff',true);
select set_config('request.jwt.claim.email','lifecycle-admin@example.invalid',true);
do $test$ declare j jsonb;begin
 j:=public.inventory_transition_period('life-cycle','activate','Fecha real confirmada',current_date);
 if j->'period'->>'status'<>'active' then raise exception 'Activation failed';end if;
 begin
  perform public.inventory_transition_period('life-cycle','archive','Conciliación confirmada',null,1,'{"work_stopped":true,"devices_verified":true,"backups_verified":true}');raise exception 'Empty period closed';
 exception when raise_exception then if sqlerrm='Empty period closed' then raise;end if;end;
end $test$;
reset role;
insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('life-c','Lifecycle','H','Z','life-cycle');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key) values('life-l','life-c','H','Z','L','life-key');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,system_qty) values('life-s','life-c','life-l','H','Z','L','001','EA',0);
insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status) values('life-c::life-l::H::Z::L::001::EA','life-c','life-l','H','Z','L','001','EA',0,'ok');
update public.campaign_locations set status='finalizada',finished_at=now() where id='life-l';
set local role authenticated;
do $test$ declare j jsonb;begin
 begin
  perform public.inventory_transition_period('life-cycle','archive','Conciliación confirmada',null,1,'{}');raise exception 'Missing attestation accepted';
 exception when raise_exception then if sqlerrm='Missing attestation accepted' then raise;end if;end;
 j:=public.inventory_transition_period('life-cycle','archive','Conciliación confirmada',null,1,'{"work_stopped":true,"devices_verified":true,"backups_verified":true}');
 if j->'period'->>'status'<>'archived' then raise exception 'Archive failed';end if;
 if (select count(*) from public.inventory_period_history where period_id='life-cycle')<>2 then raise exception 'Audit missing';end if;
 if has_table_privilege('authenticated','public.inventory_period_history','UPDATE') or has_table_privilege('authenticated','public.inventory_period_history','DELETE') then raise exception 'Audit mutable';end if;
end $test$;
reset role;
do $test$ begin
 begin
  update public.group_counts set physical_qty=2 where campaign_id='life-c';raise exception 'Archived count editable';
 exception when check_violation then null;end;
end $test$;
rollback;
