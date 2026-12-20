import {useEffect,useRef,useState} from 'react';
import {listInventoryPeriods,createCyclicInventory,checkPeriodCloseReadiness} from '../lib/periodLookup.js';
import {getPendingInventorySummary} from '../lib/db.js';
import {CYCLE_CATEGORIES,validateCycleDraft} from '../lib/inventoryPeriodRules.js';

const initial={name:'',category:'',cut_date:'',notes:''};
const states={planned:'Programado',active:'Activo',archived:'Histórico'};
const labels=Object.fromEntries(CYCLE_CATEGORIES.map(c=>[c.value,c.label]));
export default function InventoryPeriodsPanel({user,onChange}){
 const [periods,setPeriods]=useState([]),[draft,setDraft]=useState(initial),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[loaded,setLoaded]=useState(false);
 const lock=useRef(false),generation=useRef(0);
 const [readiness,setReadiness]=useState(null);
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
  <div className="responsive-table horizontal-scroll-area"><table><thead><tr><th>Identificador</th><th>Inventario</th><th>Tipo</th><th>Clasificación</th><th>Fecha de corte</th><th>Estado</th><th>Preparación de cierre</th></tr></thead><tbody>
   {periods.map(p=><tr key={p.id}><td>{p.id}</td><td>{p.name}</td><td>{p.kind==='general'?'General':'Cíclico'}</td><td>{labels[p.category]||'—'}</td><td>{p.cut_date||'Por definir'}</td><td>{states[p.status]||p.status}</td><td>{p.status==='active'&&user.role==='admin'&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>diagnose(p.id)}>Verificar</button>}</td></tr>)}
  </tbody></table></div>
  {readiness&&<div className="info-box"><h3>Diagnóstico de {readiness.server.period}</h3><p>{readiness.server.server_ready?'Sin bloqueos detectados en los registros del servidor.':'Se detectaron condiciones que requieren revisión.'}</p><ul>{[['Ubicaciones abiertas',readiness.server.open_locations],['Ubicaciones sin materiales',readiness.server.empty_locations],['Conteos faltantes',readiness.server.missing_counts],['Cantidades inválidas',readiness.server.invalid_counts],['Grupos duplicados',readiness.server.duplicate_groups],['Archivos fotográficos faltantes',readiness.server.missing_photo_objects],['Revisiones pendientes',readiness.server.pending_reviews],['Pendientes locales de todos los inventarios',readiness.local]].map(([label,value])=><li key={label}>{label}: {value}</li>)}</ul><p>Este diagnóstico no cierra el inventario ni certifica los pendientes de otros equipos, los conflictos locales o las fotos aún no enviadas. Verifica cada dispositivo y respalda antes del cierre.</p></div>}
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
