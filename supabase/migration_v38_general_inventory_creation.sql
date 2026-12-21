-- Creation of further general inventories; no changes to count data.
begin;
-- Remove only the original unused preconfigured cyclic inventory.
-- If it was activated or used, keep its identity and audit trail.
delete from public.inventory_periods p
where p.id='CICLICO-2026-001' and p.status='planned'
 and not exists(select 1 from public.campaigns c where c.inventory_period=p.id)
 and not exists(select 1 from public.review_batches b where b.inventory_period=p.id)
 and not exists(select 1 from public.inventory_period_history h where h.period_id=p.id);
-- Descriptive name only; preserve all dates, identity, state and associations.
update public.inventory_periods set name='Inventario general enero 2027'
where id='2027' and name='Inventario general 2027';

create function inventory_private.create_general_inventory(p_name text,p_cut_date date,p_notes text default '')
returns public.inventory_periods language plpgsql security definer set search_path='' as $$
declare p public.inventory_periods%rowtype; actor uuid:=auth.uid(); v_name text:=btrim(coalesce(p_name,''));
begin
 if actor is null or not exists(select 1 from public.profiles u where u.id=actor and u.active and u.role='admin') then
  raise exception 'Solo administrador activo' using errcode='42501';
 end if;
 if char_length(v_name) not between 3 and 160 or p_cut_date is null or not isfinite(p_cut_date) or char_length(coalesce(p_notes,''))>1000 then
  raise exception 'Nombre, fecha de corte u observaciones inválidos';
 end if;
 insert into public.inventory_periods(id,name,kind,category,notes,cut_date,status,created_by)
 values('GENERAL-'||to_char(p_cut_date,'YYYY-MM')||'-'||nextval('public.inventory_cycle_seq')::text,v_name,'general',null,coalesce(p_notes,''),p_cut_date,'planned',actor)
 returning * into p;
 return p;
end $$;
revoke all on function inventory_private.create_general_inventory(text,date,text) from public,anon,authenticated;
grant execute on function inventory_private.create_general_inventory(text,date,text) to authenticated;
create function public.inventory_create_general(p_name text,p_cut_date date,p_notes text default '')
returns public.inventory_periods language sql security invoker set search_path='' as $$
 select inventory_private.create_general_inventory(p_name,p_cut_date,p_notes);
$$;
revoke all on function public.inventory_create_general(text,date,text) from public,anon,authenticated;
grant execute on function public.inventory_create_general(text,date,text) to authenticated;
notify pgrst,'reload schema';
commit;
