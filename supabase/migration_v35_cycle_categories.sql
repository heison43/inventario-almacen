-- Remove ABC for new exercises without reclassifying historical records.
begin;
alter policy inventory_cycle_create on public.inventory_periods with check (
 (select auth.uid()) is not null and (select public.current_user_role())='admin'
 and kind='cyclic' and status='active' and created_by=(select auth.uid())
 and category in ('high_value','high_rotation','random','category','zone','custom')
);
notify pgrst,'reload schema';
commit;
