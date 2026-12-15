-- Manifest of the immutable inventory base, one checksum per visible location.
-- SECURITY INVOKER preserves the existing SELECT policies. No operational rows are changed.
create or replace function public.inventory_snapshot_manifest(p_location_ids text[])
returns jsonb language sql stable security invoker set search_path = '' as $manifest$
  select coalesce(jsonb_object_agg(m.location_id,jsonb_build_object('count',m.row_count,'digest',m.digest)),'{}'::jsonb)
  from (
    select l.id as location_id,count(s.id)::integer as row_count,
      encode(sha256(convert_to(coalesce(string_agg(
        array_to_json(array[s.id,s.campaign_id,s.location_id,s.warehouse,s.zone,s.location,
          s.material_code,s.material_name,s.material_name_cn,s.unit,s.batch,
          trim_scale(s.system_qty)::text,s.department,s.purchase_order,
          trim_scale(s.unit_price)::text,trim_scale(s.total_value)::text,s.raw_lines::text])::text,
          E'\n' order by s.id collate "C") filter (where s.id is not null),''),'UTF8')),'hex') as digest
    from public.campaign_locations l
    left join public.inventory_snapshot s on s.location_id=l.id
    where auth.uid() is not null and l.id=any(p_location_ids)
    group by l.id
  ) m;
$manifest$;
revoke all on function public.inventory_snapshot_manifest(text[]) from public, anon, authenticated;
grant execute on function public.inventory_snapshot_manifest(text[]) to authenticated;
notify pgrst, 'reload schema';
