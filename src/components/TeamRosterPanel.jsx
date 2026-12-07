import {useEffect,useRef,useState} from 'react';
import {supabase,isSupabaseConfigured} from '../lib/supabaseClient.js';
import {makeTeamAssignments} from '../lib/teamRosterRules.js';

const GROUPS=Array.from({length:20},(_,i)=>'grupo'+(i+1));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export default function TeamRosterPanel(){
 const [open,setOpen]=useState(false);
 const [date,setDate]=useState(today);
 const [shift,setShift]=useState('dia');
 const [people,setPeople]=useState([]);
 const [assignments,setAssignments]=useState([]);
 const [name,setName]=useState('');
 const [staffRef,setStaffRef]=useState('');
 const [group,setGroup]=useState('grupo1');
 const [selected,setSelected]=useState([]);
 const [busy,setBusy]=useState(false);
 const [ready,setReady]=useState(false);
 const [message,setMessage]=useState('');
 const version=useRef(0);
 async function refresh(){
  const request=++version.current;
  setBusy(true);setReady(false);setSelected([]);setMessage('');
  try{
   if(!isSupabaseConfigured||!navigator.onLine)throw Error('Conecta el equipo al entorno de pruebas para gestionar personal.');
   const [p,a]=await Promise.all([
    supabase.from('inventory_personnel').select('id,full_name,staff_ref,active').order('full_name').limit(1000),
    supabase.from('inventory_team_assignments').select('person_id,group_code,updated_at').eq('work_date',date).eq('shift',shift).limit(1000)
   ]);
   if(p.error||a.error)throw Error((p.error||a.error).message);
   if(p.data.length===1000||a.data.length===1000)throw Error('Se alcanzó el límite de consulta. Solicita revisión técnica.');
   if(request!==version.current)return;
   setPeople(p.data);setAssignments(a.data);setReady(true);
  }catch(error){if(request===version.current)setMessage('No se pudo consultar personal: '+error.message);}
  finally{if(request===version.current)setBusy(false);}
 }
 useEffect(()=>{if(open)refresh();return()=>{version.current++;};},[open,date,shift]);
 async function addPerson(event){
  event.preventDefault();if(busy||!ready)return;
  const full_name=name.trim();const staff_ref=staffRef.trim()||null;
  if(full_name.length<2)return;
  if(people.some(p=>p.full_name.toLowerCase()===full_name.toLowerCase())&&!staff_ref){setMessage('Ya existe un nombre igual. Usa una referencia interna para distinguir personas.');return;}
  setBusy(true);
  try{
   const {error}=await supabase.from('inventory_personnel').insert({full_name,staff_ref});
   if(error)throw Error(error.message);
   setName('');setStaffRef('');await refresh();setMessage('Integrante registrado.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 async function setActive(person){
  if(busy||!ready)return;
  if(person.active&&assignments.some(a=>a.person_id===person.id&&a.group_code)){setMessage('Retira primero al integrante de su grupo en el turno consultado.');return;}
  if(!window.confirm((person.active?'Desactivar':'Activar')+' a '+person.full_name+'?'))return;
  setBusy(true);
  try{
   const {data,error}=await supabase.from('inventory_personnel').update({active:!person.active}).eq('id',person.id).select('id').single();
   if(error||!data)throw Error(error?.message||'No se confirmó el cambio.');
   await refresh();setMessage('Estado del integrante actualizado.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 async function assign(){
  if(busy||!ready||!selected.length)return;
  const target=group==='none'?null:group;
  const changes=selected.filter(id=>assignments.find(a=>a.person_id===id)?.group_code!==target);
  if(!changes.length){setMessage('No hay cambios de grupo.');return;}
  if(!window.confirm('Actualizar '+changes.length+' integrantes para '+date+' · '+shift+' · '+(target||'Sin grupo')+'? Se reemplazará su grupo de este turno, si existe.'))return;
  setBusy(true);
  try{
   const payload=makeTeamAssignments(date,shift,target,changes);
   const {data,error}=await supabase.from('inventory_team_assignments').upsert(payload,{onConflict:'work_date,shift,person_id'}).select('person_id');
   if(error||data?.length!==payload.length)throw Error(error?.message||'No se confirmaron todas las asignaciones.');
   await refresh();setMessage('Asignación guardada para el turno.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 const byPerson=new Map(assignments.map(a=>[a.person_id,a]));
 return <details className="assignment-panel" open={open} onToggle={e=>{if(!busy)setOpen(e.currentTarget.open);}}>
  <summary>Personal operativo y equipos (opcional)</summary>
  <p>Registro administrativo por fecha y turno, independiente de las cuentas de acceso. Los grupos existentes se conservan. No modifica campañas ni conteos.</p>
  <div className="form-grid three-cols">
   <label>Fecha del turno<input type="date" value={date} disabled={busy} onChange={e=>setDate(e.target.value)}/></label>
   <label>Turno<select value={shift} disabled={busy} onChange={e=>setShift(e.target.value)}><option value="dia">Día</option><option value="noche">Noche</option></select></label>
   <button type="button" className="secondary-button" disabled={busy||!date} onClick={refresh}>Actualizar personal</button>
  </div>
  {message&&<p role="status">{message}</p>}
  {busy&&<p>Consultando o guardando…</p>}
  {ready&&<>
   <form className="form-grid three-cols" onSubmit={addPerson}>
    <label>Nombre<input value={name} maxLength={160} required disabled={busy} onChange={e=>setName(e.target.value)}/></label>
    <label>Referencia interna (opcional)<input value={staffRef} maxLength={60} disabled={busy} onChange={e=>setStaffRef(e.target.value)}/></label>
    <button type="submit" className="secondary-button" disabled={busy}>Agregar integrante</button>
   </form>
   <div className="form-grid three-cols">
    <label>Asignar seleccionados a<select disabled={busy} value={group} onChange={e=>setGroup(e.target.value)}>{GROUPS.map(g=><option key={g}>{g}</option>)}<option value="none">Sin grupo</option></select></label>
    <button type="button" className="primary-button" disabled={busy||!selected.length} onClick={assign}>Guardar asignación ({selected.length})</button>
   </div>
   <div className="table-wrap"><table><thead><tr><th>Seleccionar</th><th>Integrante</th><th>Grupo del turno</th><th>Estado</th></tr></thead><tbody>
    {people.map(p=><tr key={p.id}>
     <td><input type="checkbox" aria-label={'Seleccionar '+p.full_name} disabled={busy||(!p.active&&group!=='none')} checked={selected.includes(p.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/></td>
     <td>{p.full_name}{p.staff_ref?' · '+p.staff_ref:''}</td><td>{byPerson.get(p.id)?.group_code||'Sin grupo'}</td>
     <td><button type="button" className="secondary-button" disabled={busy} onClick={()=>setActive(p)}>{p.active?'Activo — desactivar':'Inactivo — activar'}</button></td>
    </tr>)}
   </tbody></table></div>
   <p>Los registros de fechas anteriores se consultan cambiando la fecha. Una persona solo tiene un grupo por fecha y turno.</p>
  </>}
 </details>;
}
