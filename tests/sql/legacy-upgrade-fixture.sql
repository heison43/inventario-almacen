-- Exclusively for disposable PostgreSQL in CI. Representative old-schema rows.
begin;
insert into public.campaigns(id,name,warehouse,zone,cut_date,created_at,updated_at)
values('upgrade-legacy-c','Inventario histórico','H','Z','2026-06-01T12:00:00Z','2026-06-01T12:00:00Z','2026-06-01T12:00:00Z');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key,assigned_group,status)
values('upgrade-legacy-l','upgrade-legacy-c','H','Z','L','upgrade-legacy-key','grupo1','en_conteo');
insert into public.inventory_snapshot(id,campaign_id,location_id,warehouse,zone,location,material_code,material_name,unit,batch,system_qty,unit_price,total_value)
values('upgrade-legacy-s','upgrade-legacy-c','upgrade-legacy-l','H','Z','L','000001','Fixture','KG','LOTE-A',12.5,3.2,40);
insert into public.group_counts(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,status,comment)
values('upgrade-legacy-c::upgrade-legacy-l::H::Z::L::000001::KG','upgrade-legacy-c','upgrade-legacy-l','H','Z','L','000001','KG',0,'faltante','Conteo físico cero');
insert into public.found_items(id,campaign_id,location_id,warehouse,zone,location,material_code,unit,physical_qty,comment)
values('upgrade-legacy-f','upgrade-legacy-c','upgrade-legacy-l','H','Z','L','000002','EA',2,'Encontrado histórico');
insert into public.review_batches(id,name,wms_file_name) values('upgrade-legacy-rb','Revisión anterior','historico.xlsx');
insert into public.review_items(id,batch_id,material_code,expected_difference) values('upgrade-legacy-ri','upgrade-legacy-rb','000001',-12.5);
insert into public.review_wms_stock(id,batch_id,material_code,location,current_qty) values('upgrade-legacy-w','upgrade-legacy-rb','000001','L',12.5);
insert into public.review_recounts(id,batch_id,item_id,material_code,recount_qty,verified_location) values('upgrade-legacy-r','upgrade-legacy-rb','upgrade-legacy-ri','000001',0,'L');
insert into public.review_recount_lines(id,batch_id,item_id,recount_id,material_code,location,qty) values('upgrade-legacy-rl','upgrade-legacy-rb','upgrade-legacy-ri','upgrade-legacy-r','000001','L',0);
commit;
