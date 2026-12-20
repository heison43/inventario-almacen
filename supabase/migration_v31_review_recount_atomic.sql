-- Transactional recount and detail. Invoker, existing RLS and V30 guards apply.
begin;
create function public.inventory_save_review_recount(p_record jsonb,p_lines jsonb,p_expected_updated_at timestamptz)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare r public.review_recounts%rowtype;
 old_r public.review_recounts%rowtype;
 line_count integer;
 line_sum numeric;
 stored_lines jsonb;
 proposed_lines jsonb;
begin
 if auth.uid() is null or coalesce(public.current_user_role(),'') not in ('admin','contador') then raise exception 'Usuario activo requerido';end if;
 if jsonb_typeof(p_record) is distinct from 'object' or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)>1000 then raise exception 'Reconteo inválido';end if;
 select * into r from jsonb_populate_record(null::public.review_recounts,p_record);
 if r.id is null or r.item_id is null or r.batch_id is null or r.updated_at is null or r.created_at is null then raise exception 'Reconteo incompleto';end if;
 if not exists(select 1 from public.review_items i join public.review_batches b on b.id=i.batch_id join public.inventory_periods p on p.id=b.inventory_period where i.id=r.item_id and i.batch_id=r.batch_id and i.material_code=r.material_code and p.status='active') then raise exception 'Revisión fuera del inventario activo';end if;
 if exists(select 1 from jsonb_populate_recordset(null::public.review_recount_lines,p_lines) l where l.id is null or l.item_id is distinct from r.item_id or l.batch_id is distinct from r.batch_id or l.recount_id is distinct from r.id or l.material_code is distinct from r.material_code or nullif(btrim(l.location),'') is null or l.qty is null or l.qty<0 or l.qty::text in ('NaN','Infinity','-Infinity') or l.created_at is null or l.updated_at is null) then raise exception 'Detalle de reconteo inválido';end if;
 select count(*),sum(l.qty),coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) into line_count,line_sum,proposed_lines from jsonb_populate_recordset(null::public.review_recount_lines,p_lines) l;
 if line_count<>(select count(distinct l.id) from jsonb_populate_recordset(null::public.review_recount_lines,p_lines) l) or r.recount_qty is distinct from line_sum then raise exception 'Total de reconteo no coincide con sus líneas';end if;
 select * into old_r from public.review_recounts where item_id=r.item_id for update;
 if found then
   select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) into stored_lines from public.review_recount_lines l where l.item_id=r.item_id;
   if to_jsonb(old_r)=to_jsonb(r) and stored_lines=proposed_lines then return old_r.updated_at;end if;
   if old_r.id is distinct from r.id or old_r.batch_id is distinct from r.batch_id or old_r.updated_at is distinct from p_expected_updated_at or r.updated_at<=old_r.updated_at then raise exception 'Conflicto de revisión: conserva el respaldo, actualiza y revisa antes de reintentar' using errcode='40001';end if;
   update public.review_recounts set recount_qty=r.recount_qty,verified_location=r.verified_location,result=r.result,responsible=r.responsible,comment=r.comment,reviewed_at=r.reviewed_at,created_by=r.created_by,created_at=r.created_at,updated_at=r.updated_at where id=r.id;
   if not found then raise exception 'No se confirmó la actualización';end if;
 else
   if p_expected_updated_at is not null then raise exception 'Revisión anterior no disponible' using errcode='40001';end if;
   insert into public.review_recounts select (r).* on conflict do nothing;
   if not found then raise exception 'Otra revisión fue guardada simultáneamente' using errcode='40001';end if;
 end if;
 delete from public.review_recount_lines where item_id=r.item_id;
 if exists(select 1 from public.review_recount_lines where item_id=r.item_id) then raise exception 'No se confirmó la sustitución de las líneas';end if;
 insert into public.review_recount_lines select * from jsonb_populate_recordset(null::public.review_recount_lines,p_lines);
 return r.updated_at;
end $$;
revoke all on function public.inventory_save_review_recount(jsonb,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.inventory_save_review_recount(jsonb,jsonb,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
