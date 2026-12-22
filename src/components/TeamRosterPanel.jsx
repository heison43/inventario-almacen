import {useEffect,useRef,useState} from 'react';
import {supabase,isSupabaseConfigured} from '../lib/supabaseClient.js';
import {makeTeamRemoval} from '../lib/teamRosterRules.js';
const GROUPS=Array.from({length:20},(_,i)=>'grupo'+(i+1));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const stamp=v=>new Date(v).toLocaleString('es-CO',{timeZone:'America/Bogota'});
export default function TeamRosterPanel(){
 const [open,setOpen]=useState(false),[people,setPeople]=useState([]),[teams,setTeams]=useState([]);
 const [group,setGroup]=useState('grupo1'),[shift,setShift]=useState('dia'),[selected,setSelected]=useState([]);
 const [name,setName]=useState(''),[staffRef,setStaffRef]=useState('');
 const [busy,setBusy]=useState(false),[ready,setReady]=useState(false),[message,setMessage]=useState('');
 const [historyDate,setHistoryDate]=useState(today),[historyShift,setHistoryShift]=useState('dia'),[history,setHistory]=useState(null);
 const version=useRef(0);
 function loadSelection(rows,g){const t=rows.find(r=>r.group_code===g);setShift(t?.shift||'dia');setSelected(t?.person_ids||[]);}
 async function refresh(){
  const request=++version.current;setBusy(true);setReady(false);
  try{
   if(!isSupabaseConfigured||!navigator.onLine)throw Error('Conecta el equipo a internet para gestionar personal.');
   const [p,t]=await Promise.all([supabase.from('inventory_personnel').select('id,full_name,staff_ref,active').order('full_name').limit(1000),supabase.rpc('inventory_list_current_count_teams')]);
   if(p.error||t.error)throw Error((p.error||t.error).message);
   if(p.data.length===1000||!Array.isArray(t.data))throw Error('Consulta incompleta.');
   if(request!==version.current)return;
   setPeople(p.data);setTeams(t.data);loadSelection(t.data,group);setReady(true);return true;
  }catch(error){if(request===version.current)setMessage(error.message);}
  finally{if(request===version.current)setBusy(false);}
 }
 useEffect(()=>{if(open)refresh();return()=>{version.current++;};},[open]);
 const current=teams.find(t=>t.group_code===group);
 const byPerson=new Map(teams.flatMap(t=>t.person_ids.map(id=>[id,t])));
 async function save(){
  if(busy||!ready)return;
  const transfers=selected.filter(id=>byPerson.has(id)&&byPerson.get(id).group_code!==group).length;
  if(!window.confirm('Guardar '+group+' · turno '+(shift==='dia'?'día':'noche')+' · '+selected.length+' integrantes. Se reemplaza la configuración vigente de este grupo.'+(transfers?' '+transfers+' integrantes pasarán de otros grupos a este grupo.':'')+' Los conteos anteriores no cambiarán.'))return;
  setBusy(true);setMessage('');
  try{
   const {error}=await supabase.rpc('inventory_set_current_count_team',{p_group:group,p_shift:shift,p_people:selected,p_expected:current?.updated_at||null});
   if(error)throw Error(error.message);
   await refresh();setMessage('Equipo vigente guardado. Los contadores deben sincronizar para descargarlo.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 async function addPerson(event){
  event.preventDefault();if(busy||!ready)return;
  const full_name=name.trim(),staff_ref=staffRef.trim()||null;
  if(full_name.length<2)return;
  if(people.some(p=>p.full_name.toLowerCase()===full_name.toLowerCase())&&!staff_ref){setMessage('Ya existe un nombre igual. Usa una referencia interna para distinguir personas.');return;}
  setBusy(true);
  try{const {error}=await supabase.from('inventory_personnel').insert({full_name,staff_ref});if(error)throw Error(error.message);setName('');setStaffRef('');await refresh();setMessage('Integrante registrado.');}
  catch(error){setMessage(error.message);setBusy(false);}
 }
 async function setActive(person){
  if(busy||!ready)return;
  if(person.active&&byPerson.has(person.id)){setMessage('Primero pulsa Retirar del grupo. Después puedes desactivar al integrante.');return;}
  if(!window.confirm((person.active?'Desactivar':'Activar')+' a '+person.full_name+'?'))return;
  setBusy(true);
  try{const {data,error}=await supabase.from('inventory_personnel').update({active:!person.active}).eq('id',person.id).select('id').single();if(error||!data)throw Error(error?.message||'No se confirmó el cambio.');await refresh();setMessage('Estado del integrante actualizado.');}
  catch(error){setMessage(error.message);setBusy(false);}
 }
 async function removeFromTeam(person){
  if(busy||!ready)return;
  const team=byPerson.get(person.id);
  if(!team)return;
  const saved=current?.person_ids||[];
  const dirty=shift!==(current?.shift||'dia')||selected.length!==saved.length||selected.some(id=>!saved.includes(id));
  if(!window.confirm('¿Retirar a '+person.full_name+' de '+team.group_code+'? La persona seguirá activa, sin grupo asignado. Se conservarán el turno, los demás integrantes y los conteos anteriores.'+(dirty?' Los cambios no guardados del formulario se descartarán.':'')))return;
  setBusy(true);setMessage('');
  try{
   const {error}=await supabase.rpc('inventory_set_current_count_team',makeTeamRemoval(team,person.id));
   if(error)throw Error(error.message);
   const refreshed=await refresh();
   if(refreshed)setMessage('Integrante retirado del grupo. Sigue activo y puede asignarse nuevamente. Los contadores deben sincronizar para recibir el cambio.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 async function loadHistory(){
  setHistory(null);setBusy(true);
  try{
   const {data,error}=await supabase.from('inventory_team_assignments').select('person_id,group_code').eq('work_date',historyDate).eq('shift',historyShift).limit(1000);
   if(error||data.length===1000)throw Error(error?.message||'Consulta incompleta.');
   setHistory(data);
  }catch(error){setMessage(error.message);}
  finally{setBusy(false);}
 }
 return <details className="assignment-panel" open={open} onToggle={e=>{if(!busy)setOpen(e.currentTarget.open);}}>
  <summary>Personal operativo y equipos (opcional)</summary>
  <p>El administrador define los integrantes y el turno vigente. Se mantienen hasta que se modifiquen. Los contadores descargan la configuración al sincronizar; no confirman fecha ni turno. Cada conteo conserva su fecha real y equipo registrado.</p>
  <button type="button" className="secondary-button" disabled={busy} onClick={refresh}>Actualizar personal y equipos</button>
  {message&&<p role="status">{message}</p>}
  {busy&&<p>Consultando o guardando…</p>}
  {ready&&<>
   <form className="form-grid three-cols" onSubmit={addPerson}>
    <label>Nombre<input value={name} maxLength={160} required disabled={busy} onChange={e=>setName(e.target.value)}/></label>
    <label>Referencia interna (opcional)<input value={staffRef} maxLength={60} disabled={busy} onChange={e=>setStaffRef(e.target.value)}/></label>
    <button type="submit" className="secondary-button" disabled={busy}>Agregar integrante</button>
   </form>
   <h3>Equipos vigentes</h3>
   {teams.length?<div className="table-wrap"><table><thead><tr><th>Grupo</th><th>Turno</th><th>Integrantes</th><th>Última actualización</th></tr></thead><tbody>
    {teams.map(t=><tr key={t.group_code}><td><button className="secondary-button" type="button" disabled={busy} onClick={()=>{setGroup(t.group_code);loadSelection(teams,t.group_code);}}>{t.group_code}</button></td><td>{t.shift==='dia'?'Día':'Noche'}</td><td>{t.snapshot?.members.join('; ')||'Sin integrantes'}</td><td>{stamp(t.updated_at)}</td></tr>)}
   </tbody></table></div>:<p>No hay equipos vigentes configurados. Las asignaciones anteriores por fecha se conservan en el historial; configura cada grupo una vez.</p>}
   <div className="form-grid three-cols">
    <label>Grupo a configurar<select disabled={busy} value={group} onChange={e=>{setGroup(e.target.value);loadSelection(teams,e.target.value);}}>{GROUPS.map(g=><option key={g}>{g}</option>)}</select></label>
    <label>Turno vigente<select disabled={busy} value={shift} onChange={e=>setShift(e.target.value)}><option value="dia">Día</option><option value="noche">Noche</option></select></label>
    <button type="button" className="primary-button" disabled={busy} onClick={save}>Guardar equipo ({selected.length})</button>
   </div>
   <p>Marca la lista completa de integrantes del grupo seleccionado. Para retirar a una sola persona, usa el botón Retirar del grupo. Si marcas personas de otro grupo, se trasladarán al grupo actual al guardar. Una lista vacía deja el grupo sin integrantes. Los cambios se conservan hasta una nueva asignación.</p>
   <div className="table-wrap"><table><thead><tr><th>Seleccionar</th><th>Integrante</th><th>Grupo vigente</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
    {people.map(p=><tr key={p.id}>
     <td><input type="checkbox" aria-label={'Seleccionar '+p.full_name} disabled={busy||!p.active} checked={selected.includes(p.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/></td>
     <td>{p.full_name}{p.staff_ref?' · '+p.staff_ref:''}</td><td>{byPerson.get(p.id)?.group_code||'Sin grupo'}</td>
     <td><button type="button" className="secondary-button" disabled={busy} onClick={()=>setActive(p)}>{p.active?'Activo — desactivar':'Inactivo — activar'}</button></td>
     <td>{byPerson.has(p.id)?<button type="button" className="secondary-button" disabled={busy} onClick={()=>removeFromTeam(p)}>Retirar del grupo</button>:<span>Sin grupo</span>}</td>
    </tr>)}
   </tbody></table></div>
   <details className="assignment-panel"><summary>Asignaciones anteriores por fecha y turno (solo lectura)</summary>
    <div className="form-grid three-cols"><label>Fecha<input type="date" value={historyDate} disabled={busy} onChange={e=>{setHistoryDate(e.target.value);setHistory(null);}}/></label><label>Turno<select value={historyShift} disabled={busy} onChange={e=>{setHistoryShift(e.target.value);setHistory(null);}}><option value="dia">Día</option><option value="noche">Noche</option></select></label><button type="button" className="secondary-button" disabled={busy||!historyDate} onClick={loadHistory}>Consultar historial anterior</button></div>
    {history&&<div className="table-wrap"><table><thead><tr><th>Integrante</th><th>Grupo</th></tr></thead><tbody>{history.map(a=><tr key={a.person_id}><td>{people.find(p=>p.id===a.person_id)?.full_name||a.person_id}</td><td>{a.group_code||'Sin grupo'}</td></tr>)}</tbody></table>{!history.length&&<p>Sin asignaciones para la fecha y turno.</p>}</div>}
   </details>
  </>}
 </details>;
}
