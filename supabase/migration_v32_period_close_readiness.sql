-- Read-only diagnostic, not a close operation. The server cannot see unsent
-- data on other devices. No status change or automatic archival.
begin;
create function public.inventory_period_close_readiness(p_period text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 v_status text; n_campaigns bigint; n_locations bigint; n_open bigint;
 n_missing bigint; n_empty bigint; n_invalid bigint; n_photos bigint; n_review bigint; n_duplicates bigint;
begin
 if auth.uid() is null or public.current_user_role() is distinct from 'admin' then raise exception 'Diagnóstico exclusivo de administrador';end if;
 select status into v_status from public.inventory_periods where id=p_period;
 if not found then raise exception 'Inventario no disponible';end if;
 select count(*) into n_campaigns from public.campaigns where inventory_period=p_period;
 select count(*),count(*) filter(where l.status not in ('finalizada','cerrada') or l.finished_at is null) into n_locations,n_open
 from public.campaign_locations l join public.campaigns c on c.id=l.campaign_id where c.inventory_period=p_period;
 select count(*) into n_empty from public.campaign_locations l join public.campaigns c on c.id=l.campaign_id
 where c.inventory_period=p_period and not exists(select 1 from public.inventory_snapshot s where s.location_id=l.id) and not exists(select 1 from public.found_items f where f.location_id=l.id);
 select count(*) into n_missing from (
  select distinct s.campaign_id,s.location_id,s.material_code,coalesce(s.unit,'') as unit from public.inventory_snapshot s join public.campaigns c on c.id=s.campaign_id where c.inventory_period=p_period
 ) expected where not exists(select 1 from public.group_counts g where g.campaign_id=expected.campaign_id and g.location_id=expected.location_id and g.material_code=expected.material_code and coalesce(g.unit,'')=expected.unit and g.physical_qty is not null);
 select count(*) into n_invalid from (
  select g.physical_qty,g.condition_qty from public.group_counts g join public.campaigns c on c.id=g.campaign_id where c.inventory_period=p_period
  union all select f.physical_qty,f.condition_qty from public.found_items f join public.campaigns c on c.id=f.campaign_id where c.inventory_period=p_period
 ) qty where physical_qty is null or physical_qty<0 or physical_qty::text in ('NaN','Infinity','-Infinity') or coalesce(condition_qty,0)<0 or coalesce(condition_qty,0)>physical_qty or condition_qty::text in ('NaN','Infinity','-Infinity');
 select count(*) into n_duplicates from (
  select g.campaign_id,g.location_id,g.material_code,coalesce(g.unit,'') from public.group_counts g join public.campaigns c on c.id=g.campaign_id where c.inventory_period=p_period group by 1,2,3,4 having count(*)>1
 ) d;
 select count(*) into n_photos from public.inventory_photo_evidence e join public.campaigns c on c.id=e.campaign_id
 where c.inventory_period=p_period and not exists(select 1 from storage.objects o where o.bucket_id='inventory-evidence-private' and o.name=e.object_path);
 select count(*) into n_review from public.review_items i join public.review_batches b on b.id=i.batch_id
 where b.inventory_period=p_period and not exists(select 1 from public.review_recounts r where r.item_id=i.id and r.result<>'pendiente');
 return jsonb_build_object('period',p_period,'status',v_status,'campaigns',n_campaigns,'locations',n_locations,'open_locations',n_open,'empty_locations',n_empty,'missing_counts',n_missing,'invalid_counts',n_invalid,'duplicate_groups',n_duplicates,'missing_photo_objects',n_photos,'pending_reviews',n_review,
  'server_ready',v_status='active' and n_campaigns>0 and n_locations>0 and n_open+n_empty+n_missing+n_invalid+n_duplicates+n_photos+n_review=0,
  'checked_at',statement_timestamp());
end $$;
revoke all on function public.inventory_period_close_readiness(text) from public,anon,authenticated;
grant execute on function public.inventory_period_close_readiness(text) to authenticated;
notify pgrst,'reload schema';
commit;
