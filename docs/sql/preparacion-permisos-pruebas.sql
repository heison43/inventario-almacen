-- Proyecto nuevo, vacío y exclusivamente de pruebas.
-- Los permisos de la API complementan las políticas RLS; no las sustituyen.
begin;
revoke all on public.profiles, public.authorized_users, public.campaigns,
 public.campaign_locations, public.inventory_snapshot, public.group_counts,
 public.found_items, public.review_batches, public.review_items,
 public.review_wms_stock, public.review_recounts, public.review_recount_lines
 from anon;
grant select,insert,update,delete on public.profiles, public.authorized_users,
 public.campaigns, public.campaign_locations, public.inventory_snapshot,
 public.group_counts, public.found_items, public.review_batches, public.review_items,
 public.review_wms_stock, public.review_recounts, public.review_recount_lines
 to authenticated;
revoke all on public.v_reconciliation from anon;
grant select on public.v_reconciliation to authenticated;
commit;
