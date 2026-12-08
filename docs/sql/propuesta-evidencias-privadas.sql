-- Propuesta exclusivamente para una base de pruebas. No aplicada.
-- Antes de ejecutar: comprobar helpers y políticas existentes (incluidas las de storage.objects).
-- Crear el bucket privado inventory-evidence-private desde Storage, límite 716800 bytes,
-- tipos MIME permitidos image/jpeg. No utilizar un bucket público ni claves service_role en cliente.
begin;
create table public.inventory_photo_evidence (
 id uuid primary key,
 owner_id uuid not null references auth.users(id),
 campaign_id text not null,
 location_id text not null,
 item_id text not null,
 material_code text not null,
 material_name text not null default '',
 unit text not null default '',
 location text not null,
 warehouse text not null,
 is_found boolean not null,
 captured_at timestamptz not null,
 object_path text not null unique,
 byte_size integer not null check (byte_size between 1 and 716800),
 sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
 received_at timestamptz not null default now(),
 check (object_path=owner_id::text||'/'||id::text||'.jpg')
);
create index on public.inventory_photo_evidence(material_code,captured_at desc);
alter table public.inventory_photo_evidence enable row level security;
revoke all on public.inventory_photo_evidence from anon,authenticated;
grant select,insert on public.inventory_photo_evidence to authenticated;
create policy inventory_photo_read on public.inventory_photo_evidence for select to authenticated
using (public.current_user_role() in ('admin','contador') and (owner_id=(select auth.uid()) or public.is_admin()));
create policy inventory_photo_insert on public.inventory_photo_evidence for insert to authenticated
with check (
 owner_id=(select auth.uid()) and public.current_user_role() in ('admin','contador')
 and exists(select 1 from public.campaign_locations l where l.id=inventory_photo_evidence.location_id and l.campaign_id=inventory_photo_evidence.campaign_id and l.location=inventory_photo_evidence.location and l.warehouse=inventory_photo_evidence.warehouse and (public.is_admin() or lower(l.assigned_to)=lower(auth.email()) or l.assigned_to is null))
);
create policy inventory_photo_object_read on storage.objects for select to authenticated
using (bucket_id='inventory-evidence-private' and exists(select 1 from public.inventory_photo_evidence p where p.object_path=storage.objects.name and (p.owner_id=(select auth.uid()) or public.is_admin()) and public.current_user_role() in ('admin','contador')));
create policy inventory_photo_object_insert on storage.objects for insert to authenticated
with check (bucket_id='inventory-evidence-private' and exists(select 1 from public.inventory_photo_evidence p where p.object_path=storage.objects.name and p.owner_id=(select auth.uid()) and public.current_user_role() in ('admin','contador')));
-- Sin políticas UPDATE/DELETE de este módulo; revisar que ninguna política general previa las permita.
-- Metadatos de captura conservados incluso si el registro de conteo se elimina; no hay FK con cascada.
-- Una fila de metadatos puede preceder al archivo: la descarga verifica tamaño y hash.
commit;
