-- Optimize RLS evaluation without changing the set of visible rows.
-- No operational data, triggers, role grants or period lifecycle changes.
begin;
alter policy locations_select_assigned_or_admin on public.campaign_locations
 using ((select inventory_private.is_admin()) or assigned_to is null or lower(assigned_to)=lower((select auth.email())));
alter policy locations_admin_write_v8 on public.campaign_locations
 using ((select inventory_private.is_admin()) or (select inventory_private.is_admin_user()))
 with check ((select inventory_private.is_admin()) or (select inventory_private.is_admin_user()));
alter policy snapshot_admin_write on public.inventory_snapshot
 using ((select inventory_private.is_admin())) with check ((select inventory_private.is_admin()));
alter policy snapshot_select_assigned_or_admin on public.inventory_snapshot
 using ((select inventory_private.is_active_inventory_user()) and location_id in (select l.id from public.campaign_locations l));
-- Keep the original write predicate exactly; only replace the SELECT path.
drop policy group_counts_write_assigned_or_admin on public.group_counts;
create policy group_counts_write_insert_v40 on public.group_counts for insert to authenticated with check (inventory_private.is_counter_or_admin_for_location(location_id));
create policy group_counts_write_update_v40 on public.group_counts for update to authenticated using (inventory_private.is_counter_or_admin_for_location(location_id)) with check (inventory_private.is_counter_or_admin_for_location(location_id));
create policy group_counts_write_delete_v40 on public.group_counts for delete to authenticated using (inventory_private.is_counter_or_admin_for_location(location_id));
alter policy group_counts_select_assigned_or_admin on public.group_counts using ((select inventory_private.is_active_inventory_user()) and location_id in (select l.id from public.campaign_locations l));
drop policy found_items_write_assigned_or_admin on public.found_items;
create policy found_items_write_insert_v40 on public.found_items for insert to authenticated with check (location_id is null or inventory_private.is_counter_or_admin_for_location(location_id));
create policy found_items_write_update_v40 on public.found_items for update to authenticated using (location_id is null or inventory_private.is_counter_or_admin_for_location(location_id)) with check (location_id is null or inventory_private.is_counter_or_admin_for_location(location_id));
create policy found_items_write_delete_v40 on public.found_items for delete to authenticated using (location_id is null or inventory_private.is_counter_or_admin_for_location(location_id));
alter policy found_items_select_assigned_or_admin on public.found_items using ((select inventory_private.is_active_inventory_user()) and (location_id is null or location_id in (select l.id from public.campaign_locations l)));
commit;
