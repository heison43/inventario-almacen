begin;
insert into auth.users(id) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
insert into public.profiles(id,full_name,email,role,active) values
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Admin v44','v44-admin@example.invalid','admin',true),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Counter v44','v44-counter@example.invalid','contador',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true);
select set_config('request.jwt.claim.email','v44-admin@example.invalid',true);
do $test$ declare a public.inventory_periods;b public.inventory_periods;r jsonb;pid uuid;
begin
 a:=public.inventory_create_general('General A v44','2027-01-10','');
 b:=public.inventory_create_general('General B v44','2027-07-10','');
 perform public.inventory_transition_period(a.id,'activate','Inicio','2027-01-10');
 perform public.inventory_transition_period(b.id,'activate','OK','2027-07-10');
 if (select count(*) from public.inventory_periods where id in (a.id,b.id) and status='active')<>2 then raise exception 'Multiple active periods not allowed';end if;
 if (select count(*) from public.inventory_period_history where period_id in (a.id,b.id) and action='activate' and reason in ('Inicio','OK'))<>2 then raise exception 'Short reasons not saved';end if;
 r:=public.inventory_import_personnel('[{"full_name":"V44 Ana","job_title":"Almacenista"},{"full_name":"V44 Luis","job_title":"Auxiliar"}]'::jsonb);
 if (r->>'added')::int<>2 then raise exception 'Initial import failed';end if;
 select id into pid from public.inventory_personnel where full_name='V44 Ana';
 perform public.inventory_set_current_count_team('grupo1','dia',array[pid],null);
 r:=public.inventory_import_personnel('[{"full_name":"v44   ana","job_title":"Otro"},{"full_name":"V44 Marta","job_title":"Supervisora"}]'::jsonb);
 if (r->>'added')::int<>1 or (r->>'skipped')::int<>1 then raise exception 'Additive import failed';end if;
 if not exists(select 1 from public.inventory_personnel where id=pid and full_name='V44 Ana' and job_title='Almacenista') then raise exception 'Existing personnel overwritten';end if;
 if (select x->'snapshot'->'members' from jsonb_array_elements(public.inventory_list_current_count_teams()) x where x->>'group_code'='grupo1') is distinct from '["V44 Ana"]'::jsonb then raise exception 'Roster overwritten';end if;
end $test$;
select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
select set_config('request.jwt.claim.email','v44-counter@example.invalid',true);
do $test$ begin
 begin perform public.inventory_import_personnel('[{"full_name":"No autorizado","job_title":"X"}]'::jsonb);raise exception 'Counter imported personnel';exception when insufficient_privilege then null;end;
end $test$;
reset role;
do $test$ begin if has_function_privilege('anon','public.inventory_import_personnel(jsonb)','execute') then raise exception 'Anonymous import permission';end if;end $test$;
rollback;
