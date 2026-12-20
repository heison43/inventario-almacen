-- Least privilege for old helpers, and private implementation of lifecycle RPC.
-- Does not modify operational rows.
begin;
revoke execute on function public.claim_profile_from_invitation(),public.current_user_role(),public.is_active_inventory_user(),public.is_admin(),public.is_admin_user(),public.is_counter_or_admin_for_location(text) from public,anon;
grant execute on function public.claim_profile_from_invitation(),public.current_user_role(),public.is_active_inventory_user(),public.is_admin(),public.is_admin_user(),public.is_counter_or_admin_for_location(text) to authenticated;
-- Preserve the exact checked implementation and public API contract.
alter function public.inventory_transition_period(text,text,text,date,integer,jsonb) set schema inventory_private;
grant usage on schema inventory_private to authenticated;
revoke all on function inventory_private.inventory_transition_period(text,text,text,date,integer,jsonb) from public,anon,authenticated;
grant execute on function inventory_private.inventory_transition_period(text,text,text,date,integer,jsonb) to authenticated;
create function public.inventory_transition_period(p_period text,p_action text,p_reason text,p_cut_date date default null,p_devices_checked integer default null,p_attestation jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select inventory_private.inventory_transition_period(p_period,p_action,p_reason,p_cut_date,p_devices_checked,p_attestation);
$$;
revoke all on function public.inventory_transition_period(text,text,text,date,integer,jsonb) from public,anon,authenticated;
grant execute on function public.inventory_transition_period(text,text,text,date,integer,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
