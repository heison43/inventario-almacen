-- Propuesta para entorno de pruebas. No aplicada a producción.
-- Reutiliza los permisos y políticas existentes de campaigns.
begin;
alter table public.campaigns add column if not exists blind_count boolean not null default false;
commit;
