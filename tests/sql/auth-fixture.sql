-- SOLO PostgreSQL desechable en CI. No ejecutar en Supabase.
create role authenticated nologin;
create role anon nologin;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.email() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.email',true),'') $$;
grant usage on schema auth,public to authenticated,anon;
grant execute on function auth.uid(),auth.email() to authenticated,anon;
