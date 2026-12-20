begin;
grant select,insert,update,delete on public.review_batches,public.review_items,public.review_wms_stock to authenticated;
insert into auth.users values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
insert into public.profiles(id,full_name,email,role,active) values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Admin WMS','atomic-wms@example.invalid','admin',true);
insert into public.inventory_periods(id,name,kind,category,cut_date,status) values('atomic-wms-cycle','Atomic WMS fixture','cyclic','custom',current_date,'active');
insert into public.review_batches(id,name,inventory_period,updated_at) values('atomic-wms-b','WMS fixture','atomic-wms-cycle','2026-12-19T10:00:00Z');
insert into public.review_items(id,batch_id,material_code) values('atomic-wms-i','atomic-wms-b','001');
insert into public.review_wms_stock(id,batch_id,material_code,location,current_qty) values('atomic-wms-old','atomic-wms-b','001','L',5);
set local role authenticated;
select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
select set_config('request.jwt.claim.email','atomic-wms@example.invalid',true);
do $test$
declare r jsonb; rev timestamptz:='2026-12-19T10:00:00Z'; j jsonb;
begin
 r:='[{"id":"atomic-wms-new","batch_id":"atomic-wms-b","material_code":"001","location":"L2","batch":"S/L","current_qty":9,"raw_lines":1}]';
 begin
  perform public.inventory_replace_review_wms('atomic-wms-b',rev,'bad.xlsx',jsonb_build_array((r->0)||'{"material_code":"wrong"}'));raise exception 'Invalid material accepted';
 exception when raise_exception then if sqlerrm='Invalid material accepted' then raise;end if;end;
 if (select current_qty from public.review_wms_stock where id='atomic-wms-old') is distinct from 5::numeric then raise exception 'Invalid replacement changed original';end if;
 j:=public.inventory_replace_review_wms('atomic-wms-b',rev,'new.xlsx',r);
 if jsonb_array_length(j->'rows')<>1 or (j->'rows'->0->>'current_qty')::numeric<>9 then raise exception 'Replacement failed';end if;
 begin
  perform public.inventory_replace_review_wms('atomic-wms-b',rev,'stale.xlsx','[]');raise exception 'Stale revision accepted';
 exception when serialization_failure then null;end;
 if (select current_qty from public.review_wms_stock where id='atomic-wms-new') is distinct from 9::numeric then raise exception 'Stale replacement changed data';end if;
 if exists(select 1 from public.review_wms_stock where id='atomic-wms-old') then raise exception 'Old row retained';end if;
end $test$;
reset role;
rollback;
