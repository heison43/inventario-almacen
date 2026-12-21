import { useEffect,useMemo,useState } from 'react';
import { listCampaigns,listLocations,listSnapshotByCampaign,listGroupCountsByCampaign,listFoundItemsByCampaign,getPendingInventorySummary } from '../lib/db.js';
import {indexHistoricalBundle} from '../lib/historicalReadRules.js';
import {readHistoricalBundle} from '../lib/periodLookup.js';
import { summarizeCampaign } from '../lib/campaignProgress.js';

export default function InventoryControlPage({onOpenReconciliation,periodId,user,historical=false}){
 const [reports,setReports]=useState([]);
 const [loading,setLoading]=useState(false);
 const [message,setMessage]=useState('');
 const [updated,setUpdated]=useState(null);
 const [warehouse,setWarehouse]=useState('todos');
 const [selected,setSelected]=useState('todos');
 async function refresh(force=false){
  setLoading(true);setMessage('');
  try{
   if(historical){const b=await readHistoricalBundle(user,periodId,null,{force:force===true});const rows=[...indexHistoricalBundle(b).values()].map(r=>summarizeCampaign(r.campaign,r.locations,r.snapshots,r.groupCounts,r.foundItems,new Map()));setReports(rows);setUpdated(new Date());return;}
   const [campaigns,pending]=await Promise.all([listCampaigns({periodId}),getPendingInventorySummary()]);
   const active=campaigns.filter(c=>c.status==='activa');
   const pendingByLocation=new Map(pending.locations.map(row=>[row.id,row.pending]));
   const output=[];
   for(const campaign of active){
    const [locations,snapshot,counts,found]=await Promise.all([listLocations(campaign.id),listSnapshotByCampaign(campaign.id),listGroupCountsByCampaign(campaign.id),listFoundItemsByCampaign(campaign.id)]);
    output.push(summarizeCampaign(campaign,locations,snapshot,counts,found,pendingByLocation));
   }
   setReports(output);setUpdated(new Date());
  }catch(error){setMessage('No se pudo actualizar el tablero: '+error.message);}
  finally{setLoading(false);}
 }
 useEffect(()=>{refresh();const listener=()=>{if(!historical)refresh();};window.addEventListener('inventario-sync-completed',listener);return()=>window.removeEventListener('inventario-sync-completed',listener);},[]);
 const warehouses=[...new Set(reports.map(r=>r.campaign.warehouse))].sort();
 const visible=useMemo(()=>reports.filter(r=>(warehouse==='todos'||r.campaign.warehouse===warehouse)&&(selected==='todos'||r.campaign.id===selected)),[reports,warehouse,selected]);
 const total=visible.reduce((a,r)=>({expected:a.expected+r.expected,counted:a.counted+r.counted,confirmed:a.confirmed+r.confirmed,locations:a.locations+r.rows.length,closed:a.closed+r.closed,found:a.found+r.found,missingBase:a.missingBase+r.missingBase}),{expected:0,counted:0,confirmed:0,locations:0,closed:0,found:0,missingBase:0});
 const groups=new Map();
 for(const report of visible)for(const g of report.groups){
  const a=groups.get(g.group)||{group:g.group,open:0,closed:0,expected:0,counted:0,confirmed:0,pending:0};
  for(const key of ['open','closed','expected','counted','confirmed','pending'])a[key]+=g[key];groups.set(g.group,a);
 }
 const percent=(a,b)=>b?Math.round(a/b*100):0;
 return <section className="panel-card wide-card">
  <div className="section-title"><div><h2>Centro de control de inventario</h2><p>{historical?'Indicadores históricos de las campañas registradas en el servidor. Solo lectura.':'Campañas activas de la copia local. Actualiza los datos mediante la sincronización general.'}</p></div><button type="button" className="secondary-button" onClick={()=>refresh(true)} disabled={loading}>{loading?'Calculando…':'Actualizar indicadores'}</button></div>
  {message&&<div className="info-box" role="alert">{message}</div>}
  <div className="form-grid three-cols">
   <label>Almacén<select value={warehouse} onChange={e=>{setWarehouse(e.target.value);setSelected('todos');}}><option value="todos">Todos</option>{warehouses.map(w=><option key={w}>{w}</option>)}</select></label>
   <label>Campaña<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="todos">Todas</option>{reports.filter(r=>warehouse==='todos'||r.campaign.warehouse===warehouse).map(r=><option key={r.campaign.id} value={r.campaign.id}>{r.campaign.name}</option>)}</select></label>
  </div>
  <p>{updated?'Indicadores calculados: '+updated.toLocaleString('es-CO'):'Sin cálculo'} · No es la hora de sincronización del servidor.</p>
  <div className="stats-grid">
   {[['Campañas',visible.length],['Códigos esperados (base disponible)',total.expected],[historical?'Contados en histórico':'Contados localmente',total.counted],[historical?'Confirmados en servidor':'Confirmados en copia local',total.confirmed],['Ubicaciones finalizadas',total.closed+' / '+total.locations],['Encontrados',total.found],['Sin base disponible',total.missingBase]].map(([label,value])=><div className="stat-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}
  </div>
  <p>Avance confirmado sobre base disponible: {percent(total.confirmed,total.expected)}%</p><progress style={{width:'100%'}} max={100} value={percent(total.confirmed,total.expected)}/>
  {total.missingBase>0&&<p role="alert">Hay ubicaciones sin base disponible; el total esperado puede estar incompleto.</p>}
  <h3>Avance por grupo</h3>
  <p>{historical?'Asignaciones conservadas para trazabilidad. No representan equipos disponibles.':'Las asignaciones abiertas orientan al supervisor sobre qué equipos pueden recibir nuevas zonas. No representan disponibilidad física verificada.'}</p>
  <div className="table-wrap"><table><thead><tr><th>Grupo</th><th>Abiertas</th><th>Finalizadas</th><th>Contados</th><th>Confirmados</th><th>Pendientes de envío locales</th></tr></thead><tbody>
   {[...groups.values()].sort((a,b)=>a.group.localeCompare(b.group,undefined,{numeric:true})).map(g=><tr key={g.group}><td>{g.group}</td><td>{g.open}</td><td>{g.closed}</td><td>{g.counted} / {g.expected}</td><td>{g.confirmed} / {g.expected}</td><td>{g.pending}</td></tr>)}
  </tbody></table></div>
  <h3>Campañas por zona</h3>
  {visible.map(r=><details key={r.campaign.id} className="assignment-panel">
   <summary>{r.campaign.name} · {r.campaign.warehouse} · {r.campaign.zone} · {r.closed}/{r.rows.length} finalizadas</summary>
   <p>Fecha de corte registrada: {new Date(r.campaign.cut_date||r.campaign.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}</p>
   <p>Confirmados: {r.confirmed}/{r.expected} · Candidatas a revisión de cierre: {r.reviewReady}/{r.rows.length}</p>
   <button type="button" className="secondary-button" onClick={()=>onOpenReconciliation(r.campaign.id,historical?periodId:undefined)}>Ver conciliación</button>
   <div className="table-wrap"><table><thead><tr><th>Ubicación</th><th>Grupo</th><th>Conteo</th><th>Confirmados</th><th>Estado observado</th></tr></thead><tbody>{r.rows.map(row=><tr key={row.id}><td>{row.location}</td><td>{row.assigned_group||'Sin grupo'}</td><td>{row.counted}/{row.expected}</td><td>{row.confirmed}/{row.expected}</td><td>{!row.baseAvailable?'Sin base':row.reviewReady?'Candidata a revisión':row.closed?'Finalizada, revisar sincronización':row.status}</td></tr>)}</tbody></table></div>
  </details>)}
  {!visible.length&&!loading&&<p>No hay campañas con estos filtros.</p>}
  <div className="info-box">{historical?'Información conservada al archivar; los pendientes históricos no son instrucciones de trabajo.':'Este tablero refleja los datos disponibles en este dispositivo. No garantiza que los demás equipos hayan sincronizado sus registros. Verifica la sincronización de cada equipo.'}</div>
 </section>;
}
