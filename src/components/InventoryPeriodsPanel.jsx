import {useEffect,useRef,useState} from 'react';
import {listInventoryPeriods,createCyclicInventory,checkPeriodCloseReadiness,transitionInventoryPeriod,listPeriodHistory} from '../lib/periodLookup.js';
import {getPendingInventorySummary} from '../lib/db.js';
import {CYCLE_CATEGORIES,validateCycleDraft} from '../lib/inventoryPeriodRules.js';

const initial={name:'',category:'',cut_date:'',notes:''};
const states={planned:'Programado',active:'Activo',archived:'Histórico'};
const labels={...Object.fromEntries(CYCLE_CATEGORIES.map(c=>[c.value,c.label])),abc:'Clasificación ABC (histórica)'};
export default function InventoryPeriodsPanel({user,onChange}){
 const [periods,setPeriods]=useState([]),[draft,setDraft]=useState(initial),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[loaded,setLoaded]=useState(false);
 const lock=useRef(false),generation=useRef(0);
 const [readiness,setReadiness]=useState(null);
 const [transition,setTransition]=useState(null),[transitionDraft,setTransitionDraft]=useState({}),[history,setHistory]=useState([]);
 function startTransition(period,action){setTransition({period,action});setTransitionDraft({reason:'',cut_date:'',devices_checked:'',work_stopped:false,devices_verified:false,backups_verified:false});setMessage('');}
 async function performTransition(e){
  e.preventDefault();if(lock.current||!transition)return;
  const {period,action}=transition;
  if(!window.confirm(action==='archive'?'¿Archivar definitivamente '+period.id+'? Se bloquearán nuevas escrituras.':'¿Activar '+period.id+' con la fecha de corte indicada?'))return;
  lock.current=true;setBusy(true);setMessage('');const token=++generation.current;
  try{const data=await transitionInventoryPeriod(user,period.id,action,transitionDraft);if(token!==generation.current)return;setPeriods(old=>old.map(p=>p.id===period.id?data.period:p));setTransition(null);setReadiness(null);setMessage('Transición confirmada. Auditoría '+data.audit_id+'.');onChange?.();window.dispatchEvent(new Event('inventario-periods-changed'));}
  catch(error){if(token===generation.current){setMessage(error.message);setLoaded(false);setTransition(null);}}
  finally{lock.current=false;if(token===generation.current)setBusy(false);}
 }
 async function readHistory(){try{setHistory(await listPeriodHistory(user));}catch(e){setMessage(e.message);}}
 const transitionField=(k,v)=>setTransitionDraft(old=>({...old,[k]:v}));
 async function diagnose(id){
  if(lock.current)return;
  lock.current=true;setBusy(true);setReadiness(null);setMessage('');
  const token=++generation.current;
  try{const [server,local]=await Promise.all([checkPeriodCloseReadiness(user,id),getPendingInventorySummary()]);if(token===generation.current)setReadiness({server,local:local.total});}
  catch(e){if(token===generation.current)setMessage('Diagnóstico no disponible: '+e.message);}
  finally{lock.current=false;if(token===generation.current)setBusy(false);}
 }
 async function refresh(){
  if(lock.current)return;
  lock.current=true;setBusy(true);setLoaded(false);setMessage('');
  const token=++generation.current;
  try{const rows=await listInventoryPeriods(user);if(token===generation.current){setPeriods(rows);setLoaded(true);}}
  catch(e){if(token===generation.current)setMessage('No se pudieron verificar los inventarios: '+e.message);}
  finally{lock.current=false;if(token===generation.current)setBusy(false);}
 }
 useEffect(()=>{refresh();return()=>{generation.current++;lock.current=false;};},[user.id,user.role]);
 async function create(event){
  event.preventDefault();
  if(lock.current||!loaded||user.role!=='admin')return;
  let values;try{values=validateCycleDraft(draft);}catch(e){setMessage(e.message);return;}
  if(!window.confirm('¿Crear un inventario cíclico independiente con fecha de corte '+values.cut_date+'? No se trasladarán conteos de otros inventarios.'))return;
  lock.current=true;setBusy(true);setMessage('');const token=++generation.current;
  try{
   const row=await createCyclicInventory(user,values);
   if(token!==generation.current)return;
   setDraft(initial);setPeriods(previous=>[...previous.filter(p=>p.id!==row.id),row]);
   setMessage('Inventario creado: '+row.id+'. Selecciónalo en el formulario de campañas.');
   onChange?.();window.dispatchEvent(new Event('inventario-periods-changed'));
  }catch(e){
   if(token===generation.current){setLoaded(false);setMessage('No se confirmó la creación: '+e.message+'. Actualiza el listado antes de repetir.');}
  }finally{lock.current=false;if(token===generation.current)setBusy(false);}
 }
 const field=(key,value)=>setDraft(old=>({...old,[key]:value}));
 return <section className="panel-card wide-card">
  <div className="section-title"><div><h2>Inventarios generales y cíclicos</h2><p>Cada ejercicio tiene un identificador propio. Los conteos históricos no se mezclan con los nuevos.</p></div><button type="button" className="secondary-button" disabled={busy} onClick={()=>{refresh();onChange?.();}}>Actualizar inventarios</button></div>
  <div className="info-box">La fecha de corte identifica el ejercicio. La base de cada campaña conserva su propia fecha y hora de corte. El cierre y la activación de períodos programados requieren un procedimiento coordinado.</div>
  {message&&<div role="status" className="info-box">{message}</div>}
  <div className="period-card-grid" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,290px),1fr))",gap:"12px"}}>
   {periods.map(p=><article key={p.id} className="panel-card" style={{minWidth:0,overflowWrap:'anywhere',padding:'14px'}}><small>{p.id} · {p.kind==='general'?'General':'Cíclico'}</small><h3 style={{margin:'6px 0'}}>{p.name}</h3><p>{states[p.status]||p.status} · {p.cut_date||'Fecha por definir'}</p>{p.category&&<p>{labels[p.category]||p.category}</p>}<div className="button-row">{p.status==='active'&&user.role==='admin'&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>diagnose(p.id)}>Verificar</button>}{p.status==='planned'&&user.role==='admin'&&<button type="button" className="secondary-button" disabled={busy||!loaded} onClick={()=>startTransition(p,'activate')}>Activar</button>}</div></article>)}
  </div>
  {readiness&&<div className="info-box"><h3>Diagnóstico de {readiness.server.period}</h3><p>{readiness.server.server_ready?'Sin bloqueos detectados en los registros del servidor.':'Se detectaron condiciones que requieren revisión.'}</p><ul>{[['Ubicaciones abiertas',readiness.server.open_locations],['Ubicaciones sin materiales',readiness.server.empty_locations],['Conteos faltantes',readiness.server.missing_counts],['Cantidades inválidas',readiness.server.invalid_counts],['Grupos duplicados',readiness.server.duplicate_groups],['Archivos fotográficos faltantes',readiness.server.missing_photo_objects],['Revisiones pendientes',readiness.server.pending_reviews],['Pendientes locales de todos los inventarios',readiness.local]].map(([label,value])=><li key={label}>{label}: {value}</li>)}</ul><p>Este diagnóstico no cierra el inventario ni certifica los pendientes de otros equipos, los conflictos locales o las fotos aún no enviadas. Verifica cada dispositivo y respalda antes del cierre.</p>{readiness.server.server_ready&&readiness.local===0&&<button type="button" className="secondary-button" disabled={busy||!loaded} onClick={()=>startTransition(periods.find(p=>p.id===readiness.server.period),'archive')}>Preparar cierre definitivo</button>}</div>}
  {transition&&<form onSubmit={performTransition} className="info-box">
   <h3>{transition.action==='archive'?'Cierre definitivo':'Activar inventario'} · {transition.period.id}</h3>
   <label>Motivo<textarea required minLength={10} maxLength={500} value={transitionDraft.reason} onChange={e=>transitionField('reason',e.target.value)}/></label>
   {transition.action==='activate'?<label>Fecha de corte<input required type="date" value={transitionDraft.cut_date} onChange={e=>transitionField('cut_date',e.target.value)}/></label>:<>
    <p>El servidor no puede detectar trabajo sin enviar en otros dispositivos. El administrador debe comprobarlos físicamente.</p>
    <label>Equipos verificados<input required type="number" min={1} max={10000} step={1} value={transitionDraft.devices_checked} onChange={e=>transitionField('devices_checked',e.target.value)}/></label>
    <label><input required type="checkbox" checked={transitionDraft.work_stopped} onChange={e=>transitionField('work_stopped',e.target.checked)}/> Se detuvo el conteo en todos los equipos.</label>
    <label><input required type="checkbox" checked={transitionDraft.devices_verified} onChange={e=>transitionField('devices_verified',e.target.checked)}/> Todos los equipos sincronizados, sin pendientes, conflictos ni fotos sin enviar.</label>
    <label><input required type="checkbox" checked={transitionDraft.backups_verified} onChange={e=>transitionField('backups_verified',e.target.checked)}/> Respaldos recuperables y conciliación final verificados.</label>
   </>}
   <button type="submit" className="primary-button" disabled={busy||!loaded}>Confirmar {transition.action==='archive'?'cierre':'activación'}</button>
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>setTransition(null)}>Cancelar</button>
  </form>}
  {user.role==='admin'&&<><button type="button" className="secondary-button" onClick={readHistory}>Consultar auditoría de inventarios</button>{history.length>0&&<div className="table-wrap"><table><thead><tr><th>Inventario</th><th>Acción</th><th>Fecha</th><th>Responsable (ID)</th><th>Motivo</th><th>Equipos verificados</th></tr></thead><tbody>{history.map(h=><tr key={h.id}><td>{h.period_id}</td><td>{h.action==='archive'?'Cierre':'Activación'}</td><td>{new Date(h.occurred_at).toLocaleString('es-CO')}</td><td>{h.actor_id}</td><td>{h.reason}</td><td>{h.devices_checked??'—'}</td></tr>)}</tbody></table></div>}</>}
  {user.role==='admin'&&<form onSubmit={create}>
   <h3>Crear inventario cíclico</h3>
   <div className="form-grid three-cols">
    <label>Nombre<input required maxLength={160} value={draft.name} onChange={e=>field('name',e.target.value)} disabled={busy||!loaded}/></label>
    <label>Clasificación<select required value={draft.category} onChange={e=>field('category',e.target.value)} disabled={busy||!loaded}><option value="">Seleccionar</option>{CYCLE_CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
    <label>Fecha de corte<input required type="date" value={draft.cut_date} onChange={e=>field('cut_date',e.target.value)} disabled={busy||!loaded}/></label>
   </div>
   <label>Observaciones<textarea maxLength={1000} rows={3} value={draft.notes} onChange={e=>field('notes',e.target.value)} disabled={busy||!loaded}/></label>
   <button type="submit" className="primary-button" disabled={busy||!loaded}>Crear inventario cíclico</button>
  </form>}
 </section>;
}
