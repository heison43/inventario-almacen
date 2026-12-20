begin;
grant select on public.campaigns,public.campaign_locations,public.inventory_snapshot,public.group_counts,public.found_items,public.review_batches,public.review_items,public.review_recounts to authenticated;
insert into auth.users values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
insert into public.profiles(id,full_name,email,role,active) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Admin cierre','readiness@example.invalid','admin',true);
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('ready-cycle','Readiness fixture','cyclic','custom',current_date,'active');
insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('ready-c','Readiness','H','Z','ready-cycle');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key) values('ready-l','ready-c','H','Z','L','ready-l-key');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,system_qty) values('ready-s','ready-c','ready-l','H','Z','L','001','EA',0);
set local role authenticated;
select set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true);
select set_config('request.jwt.claim.email','readiness@example.invalid',true);
do $test$ declare j jsonb;begin
 j:=public.inventory_period_close_readiness('ready-cycle');
 if j->>'server_ready'<>'false' or j->>'open_locations'<>'1' or j->>'missing_counts'<>'1' then raise exception 'Readiness omitted pending records: %',j;end if;
 if public.inventory_period_close_readiness('2026')->>'server_ready'<>'false' then raise exception 'Archived period ready';end if;
end $test$;
reset role;
insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status) values('ready-c::ready-l::H::Z::L::001::EA','ready-c','ready-l','H','Z','L','001','EA',0,'ok');
update public.campaign_locations set status='finalizada',finished_at=now() where id='ready-l';
set local role authenticated;
do $test$ declare j jsonb;begin
 j:=public.inventory_period_close_readiness('ready-cycle');
 if j->>'server_ready'<>'true' then raise exception 'Zero count not recognized: %',j;end if;
 if (select status from public.inventory_periods where id='ready-cycle')<>'active' then raise exception 'Diagnostic changed status';end if;
end $test$;
reset role;
rollback;
