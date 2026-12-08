-- PROPUESTA: ejecutar solo en un proyecto separado de pruebas.
-- Revisar RLS, privilegios y helpers existentes primero. No es una migración aplicada.
-- Protege escrituras autenticadas directas; no reemplaza backups, CAS de cada
-- registro ni el procedimiento WMS. Los procesos privilegiados mantienen sus permisos.
begin;
create or replace function public.inventory_guard_count_write()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
 l public.campaign_locations%rowtype;
 loc_id text;
 actor text;
begin
 if current_user not in ('authenticated','anon') then
   if tg_op='DELETE' then return old; else return new; end if;
 end if;
 -- Las operaciones FK anidadas de borrado administrativo se conservan.
 -- No se permite cambiar ubicación/identidad en una escritura directa.
 if tg_op='DELETE' and pg_trigger_depth()>1 then return old; end if;
 if tg_op='UPDATE' and pg_trigger_depth()>1 and tg_table_name='found_items' and new.location_id is null then return new; end if;
 actor:=public.current_user_role();
 if actor is null or actor not in ('admin','contador') then raise exception 'Perfil activo requerido'; end if;
 if tg_op='DELETE' then loc_id:=old.location_id; else loc_id:=new.location_id; end if;
 if tg_op='UPDATE' then
   if row(new.id,new.campaign_id,new.location_id,new.warehouse,new.zone,new.location,new.material_code,new.unit)
     is distinct from row(old.id,old.campaign_id,old.location_id,old.warehouse,old.zone,old.location,old.material_code,old.unit)
   then raise exception 'No se permite cambiar la identidad de un conteo'; end if;
 end if;
 -- El cierre de campaign_locations toma el mismo bloqueo de fila.
 select * into l from public.campaign_locations where id=loc_id for update;
 if not found then raise exception 'Ubicación no disponible'; end if;
 if not exists(select 1 from public.campaigns c where c.id=l.campaign_id and c.status='activa') then raise exception 'Campaña no activa'; end if;
 if actor='contador' and (l.assigned_group is null or l.assigned_group !~ '^grupo([1-9]|1[0-9]|20)$' or (l.assigned_to is not null and lower(l.assigned_to) is distinct from lower(auth.email()))) then raise exception 'Ubicación no asignada a la cuenta'; end if;
 if l.status in ('finalizada','cerrada') then raise exception 'Ubicación finalizada. Requiere reapertura administrativa'; end if;
 if tg_op='DELETE' then return old; end if;
 if row(new.campaign_id,new.warehouse,new.zone,new.location) is distinct from row(l.campaign_id,l.warehouse,l.zone,l.location) then raise exception 'Identidad incompatible con ubicación'; end if;
 if new.physical_qty is not null and (new.physical_qty::text in ('NaN','Infinity','-Infinity') or new.physical_qty<0) then raise exception 'Cantidad física inválida'; end if;
 if new.condition_qty is not null and (new.condition_qty::text in ('NaN','Infinity','-Infinity') or new.condition_qty<0 or new.condition_qty>coalesce(new.physical_qty,0)) then raise exception 'Cantidad afectada inválida'; end if;
 if tg_table_name='group_counts' and not exists (
   select 1 from public.inventory_snapshot s where s.location_id=l.id and s.campaign_id=l.campaign_id
    and new.id=concat_ws('::',btrim(s.campaign_id),btrim(s.location_id),btrim(s.warehouse),btrim(s.zone),btrim(s.location),btrim(s.material_code),btrim(coalesce(s.unit,'')))
    and btrim(s.material_code)=btrim(new.material_code) and btrim(coalesce(s.unit,''))=btrim(coalesce(new.unit,''))
 ) then raise exception 'Conteo sin base de inventario compatible'; end if;
 return new;
end;
$$;

create or replace function public.inventory_guard_location_update()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare actor text;
begin
 if current_user not in ('authenticated','anon') then return new; end if;
 actor:=public.current_user_role();
 if actor is null or actor not in ('admin','contador') then raise exception 'Perfil activo requerido'; end if;
 if row(new.id,new.campaign_id,new.warehouse,new.zone,new.location,new.location_key)
    is distinct from row(old.id,old.campaign_id,old.warehouse,old.zone,old.location,old.location_key)
 then raise exception 'No se permite modificar la identidad de una ubicación'; end if;
 if actor='contador' then
   if old.assigned_group is null or old.assigned_group !~ '^grupo([1-9]|1[0-9]|20)$' or (old.assigned_to is not null and lower(old.assigned_to) is distinct from lower(auth.email())) then raise exception 'Ubicación no asignada'; end if;
   if (to_jsonb(new)-array['status','finished_at','updated_at']) is distinct from (to_jsonb(old)-array['status','finished_at','updated_at']) then raise exception 'El contador no puede cambiar asignaciones'; end if;
   if old.status in ('finalizada','cerrada') and (new.status is distinct from old.status or new.finished_at is distinct from old.finished_at) then raise exception 'Reapertura exclusiva de administrador'; end if;
   if new.status is distinct from old.status and new.status not in ('en_conteo','finalizada') then raise exception 'Transición no permitida'; end if;
 end if;
 if new.status in ('finalizada','cerrada') and old.status not in ('finalizada','cerrada') then
   if new.finished_at is null then raise exception 'Falta fecha de cierre'; end if;
   if not exists(select 1 from public.campaigns c where c.id=new.campaign_id and c.status='activa') then raise exception 'Campaña no activa'; end if;
   if not exists(select 1 from public.inventory_snapshot s where s.location_id=new.id) then
     if left(new.id,10)<>'loc_found_' or not exists(select 1 from public.found_items f where f.location_id=new.id) then raise exception 'Ubicación sin base o materiales encontrados'; end if;
   end if;
   if exists(
     select 1 from public.inventory_snapshot s
     where s.location_id=new.id and not exists(
       select 1 from public.group_counts g
       where g.location_id=new.id and g.campaign_id=new.campaign_id and g.physical_qty is not null
       and g.id=concat_ws('::',btrim(s.campaign_id),btrim(s.location_id),btrim(s.warehouse),btrim(s.zone),btrim(s.location),btrim(s.material_code),btrim(coalesce(s.unit,'')))
     )
   ) then raise exception 'Hay materiales pendientes de conteo en servidor'; end if;
   if exists(
     select 1 from (
       select physical_qty,condition_qty from public.group_counts where location_id=new.id
       union all
       select physical_qty,condition_qty from public.found_items where location_id=new.id
     ) q where physical_qty is null or physical_qty<0 or physical_qty::text in ('NaN','Infinity','-Infinity')
       or coalesce(condition_qty,0)<0 or condition_qty>physical_qty or condition_qty::text in ('NaN','Infinity','-Infinity')
   ) then raise exception 'Cantidades de cierre inválidas'; end if;
 end if;
 return new;
end;
$$;
revoke execute on function public.inventory_guard_count_write() from public,anon,authenticated;
revoke execute on function public.inventory_guard_location_update() from public,anon,authenticated;
drop trigger if exists inventory_guard_group_write on public.group_counts;
create trigger inventory_guard_group_write before insert or update or delete on public.group_counts for each row execute function public.inventory_guard_count_write();
drop trigger if exists inventory_guard_found_write on public.found_items;
create trigger inventory_guard_found_write before insert or update or delete on public.found_items for each row execute function public.inventory_guard_count_write();
drop trigger if exists inventory_guard_location_update on public.campaign_locations;
create trigger inventory_guard_location_update before update on public.campaign_locations for each row execute function public.inventory_guard_location_update();
commit;

-- Reversión de prueba (solo con sesiones detenidas):
-- drop trigger inventory_guard_group_write on public.group_counts;
-- drop trigger inventory_guard_found_write on public.found_items;
-- drop trigger inventory_guard_location_update on public.campaign_locations;
-- drop function public.inventory_guard_count_write();
-- drop function public.inventory_guard_location_update();
