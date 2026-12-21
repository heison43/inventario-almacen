begin;
insert into auth.users(id) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
insert into public.profiles(id,full_name,email,role,active) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Admin cancel','cancel-admin@example.invalid','admin',true),('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Counter cancel','cancel-counter@example.invalid','contador',true);
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values
 ('cancel-empty','Empty cyclic','cyclic','custom',current_date,'active'),
 ('cancel-used','Used cyclic','cyclic','custom',current_date,'active'),
 ('cancel-review','Used review','cyclic','custom',current_date,'active'),
 ('cancel-history','Archived cyclic','cyclic','custom',current_date,'archived'),
 ('cancel-planned','Empty general','general',null,current_date,'planned');
insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('cancel-c','Used','H','Z','cancel-used');
insert into public.review_batches(id,name,inventory_period) values('cancel-r','Used review','cancel-review');
set local role authenticated;
select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
select set_config('request.jwt.claim.email','cancel-counter@example.invalid',true);
do $test$ begin
 begin perform public.inventory_cancel_empty_period('cancel-empty','Creación equivocada');raise exception 'Counter removed inventory';
 exception when insufficient_privilege then null;end;
 begin perform public.inventory_deletable_periods();raise exception 'Counter read eligibility';
 exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true);
select set_config('request.jwt.claim.email','cancel-admin@example.invalid',true);
do $test$ declare j jsonb; ids text[];begin
 ids:=public.inventory_deletable_periods();
 if not ('cancel-empty'=any(ids) and 'cancel-planned'=any(ids)) or 'cancel-used'=any(ids) or 'cancel-review'=any(ids) or 'cancel-history'=any(ids) then raise exception 'Incorrect eligibility: %',ids;end if;
 begin perform public.inventory_cancel_empty_period('cancel-used','Creación equivocada');raise exception 'Used period cancelled';
 exception when check_violation then null;end;
 begin perform public.inventory_cancel_empty_period('cancel-review','Creación equivocada');raise exception 'Review period cancelled';
 exception when check_violation then null;end;
 begin perform public.inventory_cancel_empty_period('cancel-history','Creación equivocada');raise exception 'Archived period cancelled';
 exception when raise_exception then if sqlerrm='Archived period cancelled' then raise;end if;end;
 j:=public.inventory_cancel_empty_period('cancel-empty','Creación equivocada');
 if j->'period'->>'status'<>'cancelled' or j->>'audit_id' is null then raise exception 'Cancellation failed';end if;
 perform public.inventory_cancel_empty_period('cancel-planned','Creación equivocada');
 if (select count(*) from public.inventory_period_history where period_id in ('cancel-empty','cancel-planned') and action='cancel')<>2 then raise exception 'Missing cancellation audit';end if;
end $test$;
reset role;
delete from public.campaigns where id='cancel-c';
delete from public.review_batches where id='cancel-r';
do $test$ begin
 begin insert into public.campaigns(id,name,warehouse,zone,inventory_period) values('cancel-late','Late','H','Z','cancel-empty');raise exception 'Cancelled accepts campaigns';
 exception when check_violation then null;end;
end $test$;
set local role authenticated;
do $test$ begin
 if 'cancel-used'=any(public.inventory_deletable_periods()) or 'cancel-review'=any(public.inventory_deletable_periods()) then raise exception 'Historical usage forgotten';end if;
 begin perform public.inventory_cancel_empty_period('cancel-used','Creación equivocada');raise exception 'Previously used period cancelled';
 exception when check_violation then null;end;
end $test$;
reset role;
rollback;
