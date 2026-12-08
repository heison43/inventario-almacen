-- Simulador mínimo de objetos Storage solo para PostgreSQL desechable.
-- No simula la API de objetos, archivos, autenticación JWT ni bucket real.
create schema storage;
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null,name text not null,unique(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated,anon;
grant select,insert,update,delete on storage.objects to authenticated;
