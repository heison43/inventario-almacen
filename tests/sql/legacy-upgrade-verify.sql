do $verify$
begin
 if (select inventory_period from public.campaigns where id='upgrade-legacy-c') is distinct from '2026' then raise exception 'No se clasificó campaña histórica';end if;
 if (select inventory_period from public.review_batches where id='upgrade-legacy-rb') is distinct from '2026' then raise exception 'No se clasificó revisión histórica';end if;
 if exists(select 1 from public.campaigns where inventory_period<>'2026') then raise exception 'El ejercicio nuevo no está vacío';end if;
 begin
  update public.group_counts set physical_qty=3 where campaign_id='upgrade-legacy-c';raise exception 'Conteo histórico editable';
 exception when check_violation then null;end;
 if (select physical_qty from public.group_counts where campaign_id='upgrade-legacy-c') is distinct from 0::numeric then raise exception 'Conteo cero no conservado';end if;
end $verify$;
