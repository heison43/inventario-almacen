begin;
grant select,insert,update,delete on public.review_batches,public.review_items,public.review_recounts,public.review_recount_lines to authenticated;
insert into auth.users values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
insert into public.profiles(id,full_name,email,role,active) values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Admin revisión','review-atomic@example.invalid','admin',true);
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('atomic-cycle','Atomic fixture','cyclic','custom',current_date,'active');
insert into public.review_batches(id,name,inventory_period) values('atomic-batch','Atomic review','atomic-cycle');
insert into public.review_items(id,batch_id,material_code) values('atomic-item','atomic-batch','001');
set local role authenticated;
select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
select set_config('request.jwt.claim.email','review-atomic@example.invalid',true);
do $test$
declare r jsonb; l jsonb; r2 jsonb; l2 jsonb; rev timestamptz;
begin
 r:='{"id":"atomic-r","batch_id":"atomic-batch","item_id":"atomic-item","material_code":"001","recount_qty":5,"verified_location":"L","result":"pendiente","created_at":"2026-12-19T10:00:00Z","updated_at":"2026-12-19T10:00:00Z"}';
 l:='[{"id":"atomic-line","batch_id":"atomic-batch","item_id":"atomic-item","recount_id":"atomic-r","material_code":"001","location":"L","qty":5,"created_at":"2026-12-19T10:00:00Z","updated_at":"2026-12-19T10:00:00Z"}]';
 rev:=public.inventory_save_review_recount(r,l,null);
 if rev is distinct from public.inventory_save_review_recount(r,l,null) then raise exception 'Retry mismatch';end if;
 r2:=r||'{"recount_qty":9,"updated_at":"2026-12-19T10:01:00Z"}';
 l2:=jsonb_build_array((l->0)||'{"qty":9,"updated_at":"2026-12-19T10:01:00Z"}');
 begin
  perform public.inventory_save_review_recount(r2,l2,null);raise exception 'Stale revision accepted';
 exception when serialization_failure then null;end;
 begin
  perform public.inventory_save_review_recount(r2,l,rev);raise exception 'Invalid total accepted';
 exception when raise_exception then if sqlerrm='Invalid total accepted' then raise;end if;end;
 if (select qty from public.review_recount_lines where id='atomic-line')<>5 or (select recount_qty from public.review_recounts where id='atomic-r')<>5 then raise exception 'Invalid attempt changed original';end if;
 perform public.inventory_save_review_recount(r2,l2,rev);
 if (select qty from public.review_recount_lines where id='atomic-line')<>9 or (select recount_qty from public.review_recounts where id='atomic-r')<>9 then raise exception 'Atomic update failed';end if;
end $test$;
reset role;
rollback;
