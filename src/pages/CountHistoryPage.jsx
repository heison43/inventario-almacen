import {countTeamDescription,parseCountTeam} from '../lib/countTeamRules.js';
import {useEffect,useRef,useState} from 'react';
import {supabase} from '../lib/supabaseClient.js';
import {listCampaigns} from '../lib/db.js';
import {periodLookupEnabled,listInventoryPeriods,listReportCampaigns} from '../lib/periodLookup.js';
const labels={INSERT:'Registro inicial',UPDATE:'Modificación',DELETE:'Eliminación',KEEP_REMOTE:'Conservar servidor',REPLACE_REMOTE:'Reemplazo confirmado'};
const qty=v=>v?.physical_qty==null?'—':String(v.physical_qty);
export default function CountHistoryPage({user}){
 const [periods,setPeriods]=useState([]),[period,setPeriod]=useState('');
 const [filters,setFilters]=useState({code:'',campaign:'',location:'',group:'',action:'changes'});
 const [applied,setApplied]=useState({code:'',campaign:'',location:'',group:'',action:'changes'});
 const [campaigns,setCampaigns]=useState([]),[rows,setRows]=useState([]),[offset,setOffset]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef(0);
 async function load(next=0,scope=filters){
  const generation=++request.current;setBusy(true);setError('');setRows([]);
  try{
   let query=supabase.from('inventory_count_history').select('*').order('recorded_at',{ascending:false}).order('id',{ascending:false}).range(next,next+49);
   if(scope.action==='changes')query=query.neq('action','INSERT');
   else if(scope.action!=='all')query=query.eq('action',scope.action);
   if(scope.code.trim())query=query.eq('material_code',scope.code.trim());
   if(scope.campaign)query=query.eq('campaign_id',scope.campaign);
   if(scope.location?.trim())query=query.eq('location',scope.location.trim().toUpperCase());
   if(scope.group)query=query.eq('assigned_group',scope.group);
   const {data,error}=await query;if(error)throw Error(error.message);
   if(request.current===generation){setRows(data||[]);setOffset(next);setApplied({...scope});}
  }catch(err){if(request.current===generation)setError(err.message);}
  finally{if(request.current===generation)setBusy(false);}
 }
 useEffect(()=>{let active=true;(periodLookupEnabled?listReportCampaigns(user):listCampaigns()).then(r=>{if(active)setCampaigns(r);}).catch(()=>{});if(periodLookupEnabled)listInventoryPeriods(user).then(r=>{if(active)setPeriods(r);}).catch(e=>{if(active)setError(e.message);});load();return()=>{active=false;request.current++;};},[user?.id]);
 const names=new Map(campaigns.map(c=>[c.id,c.name]));
 const periodNames=new Map(periods.map(p=>[p.id,p.name]));
 const campaignPeriods=new Map(campaigns.map(c=>[c.id,periodNames.get(c.inventory_period)||c.inventory_period]));
 const availableCampaigns=period?campaigns.filter(c=>c.inventory_period===period):campaigns;
 return <section className="panel-card wide-card"><h2>Historial de conteos</h2><p>Se muestran modificaciones y decisiones por defecto. Selecciona Todos los eventos para incluir los registros iniciales. Auditoría desde su activación. El grupo corresponde a la asignación de la ubicación al confirmar; las cuentas compartidas no identifican a una persona.</p>
 <form className="form-grid three-cols" onSubmit={e=>{e.preventDefault();if(period&&!filters.campaign){setError('Selecciona una campaña del inventario para consultar su auditoría.');return;}load();}}>
  <label>Código exacto<input value={filters.code} onChange={e=>setFilters(f=>({...f,code:e.target.value}))}/></label>
  {periodLookupEnabled&&<label>Inventario<select value={period} onChange={e=>{request.current++;setBusy(false);setPeriod(e.target.value);setFilters(f=>({...f,campaign:''}));setRows([]);setError('');setOffset(0);}}><option value="">Todos los inventarios</option>{periods.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
  <label>Campaña<select value={filters.campaign} onChange={e=>setFilters(f=>({...f,campaign:e.target.value}))}><option value="">Todas</option>{availableCampaigns.map(c=><option key={c.id} value={c.id}>{c.name}{periodLookupEnabled?' · '+(campaignPeriods.get(c.id)||'Sin período'):''}</option>)}</select></label>
  <label>Ubicación exacta<input value={filters.location} placeholder="Ej. 2H01H04040105" onChange={e=>setFilters(f=>({...f,location:e.target.value}))}/></label>
  <label>Grupo<select value={filters.group} onChange={e=>setFilters(f=>({...f,group:e.target.value}))}><option value="">Todos</option>{Array.from({length:20},(_,i)=><option key={i} value={'grupo'+(i+1)}>Grupo {i+1}</option>)}</select></label>
  <label>Tipo de evento<select value={filters.action} onChange={e=>setFilters(f=>({...f,action:e.target.value}))}><option value="changes">Modificaciones y decisiones</option><option value="all">Todos los eventos</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
  <button className="primary-button" disabled={busy}>Consultar / actualizar</button>
 </form>
 {error&&<p role="alert">{error}</p>}{busy&&<p>Consultando historial…</p>}
 {!busy&&!error&&!rows.length&&<p>No hay eventos para estos filtros.</p>}
 <div className="count-history-grid">{rows.map(r=><article key={r.id} className="count-history-card"><div className="counter-card-head"><strong>{r.material_code} · {r.unit||'—'}</strong><span>{labels[r.action]||r.action}</span></div><small>{names.get(r.campaign_id)||r.campaign_id} · {r.location}{periodLookupEnabled?' · '+(campaignPeriods.get(r.campaign_id)||'Período no identificado'):''}</small><div className="count-conflict-values"><div><small>Antes</small><strong>{qty(r.before_value)}</strong></div><div><small>Después</small><strong>{qty(r.after_value)}</strong></div></div>{r.proposed_value&&<p>Propuesto: {qty(r.proposed_value)}</p>}<small>Grupo anterior: {r.previous_group||'No registrado'} · Grupo al confirmar: {r.assigned_group||'Sin dato'}</small>{parseCountTeam((r.after_value||r.before_value)?.count_team)&&<p>Equipo registrado: {countTeamDescription(r.after_value||r.before_value)}</p>}<small>{r.actor_email||'Proceso sin cuenta'} · {new Date(r.recorded_at).toLocaleString('es-CO')}</small><details><summary>Detalle de cambios</summary><p>Origen anterior: {r.before_value?.last_writer_device?.slice(0,8)||'No identificado'} · Origen nuevo: {r.after_value?.last_writer_device?.slice(0,8)||'No identificado'}</p><p>Estado: {r.before_value?.material_condition||'—'} → {r.after_value?.material_condition||'—'}</p><p>Afectadas: {r.before_value?.condition_qty??'—'} → {r.after_value?.condition_qty??'—'}</p><p>Observación anterior: {r.before_value?.comment||'—'}</p><p>Observación nueva: {r.after_value?.comment||'—'}</p>{r.proposed_value&&<p>Observación propuesta: {r.proposed_value.comment||'—'}</p>}</details></article>)}</div>
 <div className="pagination-controls"><button type="button" className="secondary-button" disabled={busy||offset===0} onClick={()=>load(Math.max(0,offset-50),applied)}>Anterior</button><span>Página {Math.floor(offset/50)+1}</span><button type="button" className="secondary-button" disabled={busy||rows.length!==50} onClick={()=>load(offset+50,applied)}>Siguiente</button></div>
 </section>;
}
