begin;
do $test$
declare f text;
begin
 foreach f in array array['public.claim_profile_from_invitation()','public.current_user_role()','public.is_active_inventory_user()','public.is_admin()','public.is_admin_user()','public.is_counter_or_admin_for_location(text)','public.inventory_transition_period(text,text,text,date,integer,jsonb)','inventory_private.inventory_transition_period(text,text,text,date,integer,jsonb)'] loop
  if has_function_privilege('anon',f,'execute') then raise exception 'Anonymous execute remains: %',f;end if;
  if not has_function_privilege('authenticated',f,'execute') then raise exception 'Authenticated operation lost: %',f;end if;
 end loop;
 if (select prosecdef from pg_proc where oid='public.inventory_transition_period(text,text,text,date,integer,jsonb)'::regprocedure) then raise exception 'Exposed lifecycle function still privileged';end if;
 if has_function_privilege('authenticated','inventory_private.require_writable_period(text)','execute') then raise exception 'Internal guard exposed';end if;
end $test$;
insert into auth.users values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
insert into public.profiles(id,full_name,email,role,active) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Inactive admin','inactive-release@example.invalid','admin',false);
set local role authenticated;
select set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true);
select set_config('request.jwt.claim.email','inactive-release@example.invalid',true);
do $test$ begin
 begin
  perform public.inventory_transition_period('2027','activate','Fecha real confirmada',current_date);raise exception 'Inactive administrator allowed';
 exception when insufficient_privilege then null;end;
end $test$;
reset role;
rollback;
