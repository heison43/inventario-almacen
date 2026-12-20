-- Atomic replacement of the WMS reference of a review. Never changes physical counts.
begin;
create function public.inventory_read_review_wms(p_batch_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('batch',to_jsonb(b),'rows',coalesce(
  (select jsonb_agg(to_jsonb(w) order by w.id) from public.review_wms_stock w where w.batch_id=b.id),'[]'::jsonb))
 from public.review_batches b where b.id=p_batch_id and auth.uid() is not null and public.current_user_role() in ('admin','contador');
$$;
create function public.inventory_replace_review_wms(p_batch_id text,p_expected_updated_at timestamptz,p_filename text,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare b public.review_batches%rowtype; v_now timestamptz;
begin
 if auth.uid() is null or public.current_user_role() is distinct from 'admin' then raise exception 'Solo administrador activo';end if;
 if p_expected_updated_at is null or nullif(btrim(p_filename),'') is null or char_length(p_filename)>255 or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>20000 then raise exception 'Archivo o revisión inválidos';end if;
 select * into b from public.review_batches where id=p_batch_id for update;
 if not found then raise exception 'Grupo de revisión no disponible';end if;
 if b.updated_at is distinct from p_expected_updated_at then raise exception 'La base WMS cambió; actualiza antes de reemplazarla' using errcode='40001';end if;
 if not exists(select 1 from public.inventory_periods p where p.id=b.inventory_period and p.status='active') then raise exception 'Inventario no activo';end if;
 if exists(select 1 from jsonb_populate_recordset(null::public.review_wms_stock,p_rows) w where w.id is null or w.batch_id is distinct from b.id or nullif(btrim(w.location),'') is null or w.current_qty is null or w.current_qty::text in ('NaN','Infinity','-Infinity') or w.raw_lines is null or w.raw_lines<1 or w.batch is null or not exists(select 1 from public.review_items i where i.batch_id=b.id and i.material_code=w.material_code)) then raise exception 'Detalle WMS inválido o fuera de la revisión';end if;
 if jsonb_array_length(p_rows)<>(select count(distinct w.id) from jsonb_populate_recordset(null::public.review_wms_stock,p_rows) w) then raise exception 'Identificadores WMS duplicados';end if;
 v_now:=greatest(clock_timestamp(),b.updated_at+interval '1 microsecond');
 -- This update acquires the period guard lock before deleting any row.
 update public.review_batches set wms_file_name=p_filename,wms_cut_at=v_now,updated_at=v_now where id=b.id;
 if not found then raise exception 'No se confirmó el encabezado';end if;
 delete from public.review_wms_stock where batch_id=b.id;
 if exists(select 1 from public.review_wms_stock where batch_id=b.id) then raise exception 'No se confirmó la sustitución';end if;
 insert into public.review_wms_stock(id,batch_id,material_code,material_name,unit,current_qty,location,batch,warehouse,raw_lines,created_at,updated_at)
 select w.id,w.batch_id,w.material_code,w.material_name,w.unit,w.current_qty,w.location,w.batch,w.warehouse,w.raw_lines,v_now,v_now from jsonb_populate_recordset(null::public.review_wms_stock,p_rows) w;
 return public.inventory_read_review_wms(b.id);
end $$;
revoke all on function public.inventory_read_review_wms(text),public.inventory_replace_review_wms(text,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.inventory_read_review_wms(text),public.inventory_replace_review_wms(text,timestamptz,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
