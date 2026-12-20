-- Read-only identity verification for actual managed Supabase backup/restore.
-- Only totals and fingerprints, no user emails, passwords or tokens in output.
begin transaction isolation level repeatable read read only;
select 'profiles' as table_name,count(*) as records,md5(coalesce(string_agg(md5(to_jsonb(p)::text),'' order by p.id),'')) as fingerprint from public.profiles p
union all select 'authorized_users',count(*),md5(coalesce(string_agg(md5(to_jsonb(a)::text),'' order by a.id),'')) from public.authorized_users a
union all select 'auth.users.identity',count(*),md5(coalesce(string_agg(md5(jsonb_build_array(u.id,u.email,u.email_confirmed_at,u.created_at)::text),'' order by u.id),'')) from auth.users u
order by table_name;
select count(*) as storage_objects from storage.objects;
commit;
