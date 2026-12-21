-- Read-only preflight. Run in the existing production project before cutover.
-- No row data is returned, only counts and ordered fingerprints.
-- Compare immediately before and after additive schema changes, before new writes.
-- Excluded fields are new metadata, not original inventory values.
begin transaction isolation level repeatable read read only;
select 'campaigns' as table_name,count(*) as records,md5(coalesce(string_agg(md5((to_jsonb(t)-array['inventory_period','blind_count'])::text),'' order by id collate "C"),'')) as fingerprint from public.campaigns t
union all select 'campaign_locations',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by id collate "C"),'')) from public.campaign_locations t
union all select 'inventory_snapshot',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by id collate "C"),'')) from public.inventory_snapshot t
union all select 'group_counts',count(*),md5(coalesce(string_agg(md5((to_jsonb(t)-array['last_writer_device','count_team'])::text),'' order by id collate "C"),'')) from public.group_counts t
union all select 'found_items',count(*),md5(coalesce(string_agg(md5((to_jsonb(t)-array['reference_unit_price','count_team'])::text),'' order by id collate "C"),'')) from public.found_items t
union all select 'review_batches',count(*),md5(coalesce(string_agg(md5((to_jsonb(t)-array['inventory_period'])::text),'' order by id collate "C"),'')) from public.review_batches t
union all select 'review_items',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by id collate "C"),'')) from public.review_items t
union all select 'review_recounts',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by id collate "C"),'')) from public.review_recounts t
union all select 'review_recount_lines',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by id collate "C"),'')) from public.review_recount_lines t
union all select 'review_wms_stock',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by id collate "C"),'')) from public.review_wms_stock t
order by table_name;
select status,count(*) as locations from public.campaign_locations group by status order by status;
commit;
