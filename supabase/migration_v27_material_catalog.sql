create table public.inventory_material_catalog(
 material_code text not null check(length(btrim(material_code)) between 1 and 100),
 unit text not null check(length(btrim(unit)) between 1 and 30),
 material_name text not null check(length(btrim(material_name)) between 1 and 4000),
 material_name_cn text not null default '',
 unit_price numeric check(unit_price is null or (unit_price>=0 and unit_price::text not in ('NaN','Infinity','-Infinity'))),
 updated_at timestamptz not null default now(),
 primary key(material_code,unit)
);
alter table public.inventory_material_catalog enable row level security;
revoke all on public.inventory_material_catalog from public,anon,authenticated;
grant select,insert,update on public.inventory_material_catalog to authenticated;
create policy catalog_active_read on public.inventory_material_catalog for select to authenticated using((select public.current_user_role()) in ('admin','contador'));
create policy catalog_admin_insert on public.inventory_material_catalog for insert to authenticated with check((select public.current_user_role())='admin');
create policy catalog_admin_update on public.inventory_material_catalog for update to authenticated using((select public.current_user_role())='admin') with check((select public.current_user_role())='admin');
alter table public.found_items add column reference_unit_price numeric check(reference_unit_price is null or (reference_unit_price>=0 and reference_unit_price::text not in ('NaN','Infinity','-Infinity')));
notify pgrst,'reload schema';
