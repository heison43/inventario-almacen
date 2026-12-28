import {useEffect,useRef,useState} from 'react';
import {supabase,isSupabaseConfigured} from '../lib/supabaseClient.js';
import {parsePersonnelFile} from '../lib/personnelImport.js';
import {makeTeamRemoval,makeTeamAddition,makeTeamShiftChange} from '../lib/teamRosterRules.js';
const GROUPS=Array.from({length:20},(_,i)=>'grupo'+(i+1));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const stamp=v=>new Date(v).toLocaleString('es-CO',{timeZone:'America/Bogota'});
export default function TeamRosterPanel(){
 const [open,setOpen]=useState(false),[people,setPeople]=useState([]),[teams,setTeams]=useState([]);
 const [group,setGroup]=useState('grupo1'),[shift,setShift]=useState('dia'),[selected,setSelected]=useState([]);
 const [search,setSearch]=useState(''),[showCatalog,setShowCatalog]=useState(false),[preview,setPreview]=useState(null);
 const [busy,setBusy]=useState(false),[ready,setReady]=useState(false),[message,setMessage]=useState('');
 const [historyDate,setHistoryDate]=useState(today),[historyShift,setHistoryShift]=useState('dia'),[history,setHistory]=useState(null);
 const version=useRef(0);
 function loadShift(rows,g){const t=rows.find(r=>r.group_code===g);setShift(t?.shift||'dia');}
 async function refresh(){
  const request=++version.current;setBusy(true);setReady(false);
  try{
   if(!isSupabaseConfigured||!navigator.onLine)throw Error('Conecta el equipo a internet para gestionar personal.');
   const [p,t]=await Promise.all([supabase.from('inventory_personnel').select('id,full_name,staff_ref,job_title,active').is('deleted_at',null).order('full_name').limit(1000),supabase.rpc('inventory_list_current_count_teams')]);
   if(p.error||t.error)throw Error((p.error||t.error).message);
   if(p.data.length===1000||!Array.isArray(t.data))throw Error('Consulta incompleta.');
   if(request!==version.current)return;
   setPeople(p.data);setTeams(t.data);loadShift(t.data,group);setSelected([]);setReady(true);return true;
  }catch(error){if(request===version.current)setMessage(error.message);}
  finally{if(request===version.current)setBusy(false);}
 }
 useEffect(()=>{if(open)refresh();return()=>{version.current++;};},[open]);
 const current=teams.find(t=>t.group_code===group);
 const byPerson=new Map(teams.flatMap(t=>t.person_ids.map(id=>[id,t])));
 const additions=selected.filter(id=>!current?.person_ids.includes(id));
 const term=search.trim().toLocaleLowerCase('es');
 const matches=p=>!term||[p.full_name,p.job_title,p.staff_ref].some(v=>String(v||'').toLocaleLowerCase('es').includes(term));
 const options=people.filter(p=>p.active&&matches(p)&&!selected.includes(p.id)&&!current?.person_ids.includes(p.id));
 const visiblePeople=people.filter(p=>byPerson.has(p.id)||(showCatalog&&matches(p)));
 async function save(){
  if(busy||!ready||!additions.length)return;
  const transfers=additions.filter(id=>byPerson.has(id)&&byPerson.get(id).group_code!==group).length;
  const effectiveShift=current?.shift||shift;
  if(!window.confirm('Asignar '+additions.length+' integrantes a '+group+' · turno '+(effectiveShift==='dia'?'día':'noche')+'. Se conservan los '+(current?.person_ids.length||0)+' integrantes actuales.'+(transfers?' '+transfers+' personas pasarán de otros grupos al grupo de destino.':'')+' Los conteos anteriores no cambiarán.'))return;
  setBusy(true);setMessage('');
  try{
   const {error}=await supabase.rpc('inventory_set_current_count_team',makeTeamAddition(current,group,effectiveShift,additions));
   if(error)throw Error(error.message);
   if(await refresh())setMessage('Integrantes asignados sin reemplazar a los existentes. Los contadores deben sincronizar para descargar el cambio.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 async function changeShift(){
  if(busy||!ready||!current)return;
  const next=current.shift==='dia'?'noche':'dia';
  if(!window.confirm('¿Cambiar TODO '+current.group_code+' ('+current.person_ids.length+' integrantes) a turno '+(next==='dia'?'día':'noche')+'? Se mantienen todos sus integrantes y los conteos anteriores.'+(selected.length?' Se descartará la selección pendiente.':'')))return;
  setBusy(true);setMessage('');
  try{
   const {error}=await supabase.rpc('inventory_set_current_count_team',makeTeamShiftChange(current,next));
   if(error)throw Error(error.message);
   if(await refresh())setMessage('Turno del grupo actualizado. Los contadores deben sincronizar.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 async function readRosterFile(event){
  const file=event.target.files?.[0];event.target.value='';
  if(!file||busy||!ready)return;
  setBusy(true);setPreview(null);setMessage('');
  try{setPreview(await parsePersonnelFile(file));}
  catch(error){setMessage(error.message);}
  finally{setBusy(false);}
 }
 async function importRoster(){
  if(busy||!ready||!preview?.length)return;
  if(!window.confirm('Importar '+preview.length+' personas del Excel. No se reemplazan equipos ni nombres existentes.'))return;
  setBusy(true);setMessage('');
  try{
   const {data,error}=await supabase.rpc('inventory_import_personnel',{p_rows:preview});
   if(error)throw Error(error.message);
   setPreview(null);
   if(await refresh())setMessage('Personal importado: '+data.added+' nuevos, '+data.completed+' cargos completados, '+data.skipped+' existentes sin cambios.');
  }catch(error){setMessage(error.message);setBusy(false);}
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
  const dirty=selected.length>0;
  if(!window.confirm('¿Retirar a '+person.full_name+' de '+team.group_code+'? La persona seguirá activa, sin grupo asignado. Se conservarán el turno, los demás integrantes y los conteos anteriores.'+(dirty?' Los cambios no guardados del formulario se descartarán.':'')))return;
  setBusy(true);setMessage('');
  try{
   const {error}=await supabase.rpc('inventory_set_current_count_team',makeTeamRemoval(team,person.id));
   if(error)throw Error(error.message);
   const refreshed=await refresh();
   if(refreshed)setMessage('Integrante retirado del grupo. Sigue activo y puede asignarse nuevamente. Los contadores deben sincronizar para recibir el cambio.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 async function removePerson(person){
  if(busy||!ready||byPerson.has(person.id))return;
  if(!window.confirm('¿Eliminar a '+person.full_name+' del listado de personal operativo? No podrá reactivarse desde el listado. Los conteos y las asignaciones históricas conservan su identidad. No se elimina ninguna cuenta de acceso.'+(selected.length?' Se descartará la selección pendiente.':'')))return;
  setBusy(true);setMessage('');
  try{
   const {error}=await supabase.rpc('inventory_delete_person',{p_person:person.id});
   if(error)throw Error(error.message);
   if(await refresh())setMessage('Integrante eliminado del listado operativo. Los registros históricos se conservan.');
  }catch(error){setMessage(error.message);setBusy(false);}
 }
 async function loadHistory(){
  setHistory(null);setBusy(true);
  try{
   const {data,error}=await supabase.from('inventory_team_assignments').select('person_id,group_code,inventory_personnel(full_name)').eq('work_date',historyDate).eq('shift',historyShift).limit(1000);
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
   <div className="panel-card">
    <h3>Catálogo de personal del almacén ({people.length})</h3>
    <p>Importa un Excel con las columnas NOMBRE y CARGO. Los registros nuevos se agregan sin reemplazar a los anteriores; los nombres existentes se conservan.</p>
    <label className="upload-box"><strong>Cargar listado de personal Excel</strong><input type="file" accept=".xlsx,.xls" disabled={busy} onChange={readRosterFile}/></label>
    {preview&&<div className="info-box"><strong>{preview.length} personas listas para importar</strong><div className="table-wrap" style={{maxHeight:240,overflow:'auto'}}><table><thead><tr><th>Nombre</th><th>Cargo</th></tr></thead><tbody>{preview.map((p,i)=><tr key={i}><td>{p.full_name}</td><td>{p.job_title}</td></tr>)}</tbody></table></div><div className="button-row"><button type="button" className="primary-button" disabled={busy} onClick={importRoster}>Confirmar importación</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setPreview(null)}>Cancelar</button></div></div>}
   </div>

   <h3>Equipos vigentes</h3>
   {teams.length?<div className="table-wrap"><table><thead><tr><th>Grupo</th><th>Turno</th><th>Integrantes</th><th>Última actualización</th></tr></thead><tbody>
    {teams.map(t=><tr key={t.group_code}><td><button className="secondary-button" type="button" disabled={busy} onClick={()=>{setGroup(t.group_code);loadShift(teams,t.group_code);}}>{t.group_code}</button></td><td>{t.shift==='dia'?'Día':'Noche'}</td><td>{t.snapshot?.members.join('; ')||'Sin integrantes'}</td><td>{stamp(t.updated_at)}</td></tr>)}
   </tbody></table></div>:<p>No hay equipos vigentes configurados. Las asignaciones anteriores por fecha se conservan en el historial; configura cada grupo una vez.</p>}
   <label>Buscar persona por nombre o cargo<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar en el listado de personal" disabled={busy}/></label>
   <label>Seleccionar personal<select value="" disabled={busy||!options.length} onChange={e=>{if(e.target.value)setSelected(ids=>[...new Set([...ids,e.target.value])]);}}><option value="">{options.length?'Seleccionar integrante…':'No hay personas disponibles'}</option>{options.map(p=><option key={p.id} value={p.id}>{p.full_name} · {p.job_title||'Cargo sin registrar'}{byPerson.has(p.id)?' · '+byPerson.get(p.id).group_code:''}</option>)}</select></label>
   {selected.length>0&&<div className="info-box"><strong>Seleccionados ({selected.length})</strong>{selected.map(id=>{const p=people.find(x=>x.id===id);return <div key={id} className="button-row" style={{alignItems:'center',marginTop:5}}><span>{p?.full_name||id}</span><button type="button" className="secondary-button" disabled={busy} onClick={()=>setSelected(ids=>ids.filter(x=>x!==id))}>Quitar de selección</button></div>;})}</div>}
   <div className="form-grid three-cols">
    <label>Grupo a configurar<select disabled={busy} value={group} onChange={e=>{setGroup(e.target.value);loadShift(teams,e.target.value);}}>{GROUPS.map(g=><option key={g}>{g}</option>)}</select></label>
    <label>Turno del grupo<select disabled={busy||!!current} value={current?.shift||shift} onChange={e=>setShift(e.target.value)}><option value="dia">Día</option><option value="noche">Noche</option></select></label>
    <button type="button" className="primary-button" disabled={busy||!additions.length} onClick={save}>Asignar integrantes ({additions.length})</button>
   </div>
   {current&&<div className="button-row"><button type="button" className="secondary-button" disabled={busy} onClick={changeShift}>Cambiar turno de todo el grupo</button><small>El turno vigente se conserva al asignar integrantes.</small></div>}
   <p>Selecciona únicamente las personas que quieres agregar o trasladar. Los integrantes actuales del grupo de destino se conservan. Para retirar a alguien, usa Retirar del grupo. Solo los integrantes sin grupo pueden eliminarse del listado; el historial se conserva. Para cambiar el turno de una sola persona, asígnala a un grupo del turno correspondiente.</p>
   <div className="button-row" style={{alignItems:'center'}}><h3>{showCatalog?'Catálogo completo':'Personal asignado a equipos'}</h3><button type="button" className="secondary-button" aria-expanded={showCatalog} onClick={()=>setShowCatalog(v=>!v)}>{showCatalog?'Ver solo asignados':'Administrar catálogo completo'}</button></div>
   <div className="table-wrap"><table><thead><tr><th>Seleccionar</th><th>Integrante</th><th>Cargo</th><th>Grupo vigente</th><th>Turno</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
    {visiblePeople.map(p=><tr key={p.id}>
     <td><input type="checkbox" aria-label={'Seleccionar '+p.full_name} disabled={busy||!p.active} checked={selected.includes(p.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/></td>
     <td>{p.full_name}{p.staff_ref?' · '+p.staff_ref:''}</td><td>{p.job_title||'—'}</td><td>{byPerson.get(p.id)?.group_code||'Sin grupo'}</td><td>{byPerson.has(p.id)?(byPerson.get(p.id).shift==='dia'?'Día':'Noche'):'—'}</td>
     <td><button type="button" className="secondary-button" disabled={busy} onClick={()=>setActive(p)}>{p.active?'Activo — desactivar':'Inactivo — activar'}</button></td>
     <td><div className="button-row">{byPerson.has(p.id)?<button type="button" className="secondary-button" disabled={busy} onClick={()=>removeFromTeam(p)}>Retirar del grupo</button>:<button type="button" className="danger-button" disabled={busy} onClick={()=>removePerson(p)}>Eliminar integrante</button>}</div></td>
    </tr>)}
   </tbody></table>{!visiblePeople.length&&<p>No hay personas en este listado.</p>}</div>
   <details className="assignment-panel"><summary>Asignaciones anteriores por fecha y turno (solo lectura)</summary>
    <div className="form-grid three-cols"><label>Fecha<input type="date" value={historyDate} disabled={busy} onChange={e=>{setHistoryDate(e.target.value);setHistory(null);}}/></label><label>Turno<select value={historyShift} disabled={busy} onChange={e=>{setHistoryShift(e.target.value);setHistory(null);}}><option value="dia">Día</option><option value="noche">Noche</option></select></label><button type="button" className="secondary-button" disabled={busy||!historyDate} onClick={loadHistory}>Consultar historial anterior</button></div>
    {history&&<div className="table-wrap"><table><thead><tr><th>Integrante</th><th>Grupo</th></tr></thead><tbody>{history.map(a=><tr key={a.person_id}><td>{a.inventory_personnel?.full_name||people.find(p=>p.id===a.person_id)?.full_name||a.person_id}</td><td>{a.group_code||'Sin grupo'}</td></tr>)}</tbody></table>{!history.length&&<p>Sin asignaciones para la fecha y turno.</p>}</div>}
   </details>
  </>}
 </details>;
}
