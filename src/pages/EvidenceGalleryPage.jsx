import {useEffect,useRef,useState} from 'react';
import {Camera} from 'lucide-react';
import {listCampaigns} from '../lib/db.js';
import {listRemoteEvidence} from '../lib/photoRemote.js';
import {periodLookupEnabled,listInventoryPeriods,listReportCampaigns} from '../lib/periodLookup.js';
import EvidenceViewer from '../components/EvidenceViewer.jsx';

export default function EvidenceGalleryPage({user}){
 const [campaigns,setCampaigns]=useState([]);
 const [periods,setPeriods]=useState([]),[periodId,setPeriodId]=useState('');
 const [filters,setFilters]=useState({code:'',campaignId:'',location:''});
 const [applied,setApplied]=useState({code:'',campaignId:'',location:''});
 const [rows,setRows]=useState([]),[offset,setOffset]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState(null);
 const version=useRef(0);
 async function load(next=0,scope=filters){
  if(periodLookupEnabled&&(!periodId||!scope.campaignId||!campaigns.some(c=>c.id===scope.campaignId&&c.inventory_period===periodId))){setError('Selecciona el inventario y la campaña para consultar fotografías.');return;}
  const request=++version.current;setBusy(true);setError('');setSelected(null);setRows([]);
  try{const result=await listRemoteEvidence(user,{...scope,offset:next});if(version.current!==request)return;setRows(result);setOffset(next);setApplied({...scope});}
  catch(err){if(version.current===request)setError(err.message);}
  finally{if(version.current===request)setBusy(false);}
 }
 useEffect(()=>{let active=true;(periodLookupEnabled?listReportCampaigns(user):listCampaigns()).then(r=>{if(active)setCampaigns(r);}).catch(()=>{});if(periodLookupEnabled)listInventoryPeriods(user).then(r=>{if(active)setPeriods(r);}).catch(e=>{if(active)setError(e.message);});else load(0,filters);return()=>{active=false;version.current++;};},[user.id]);
 const campaignNames=new Map(campaigns.map(c=>[c.id,c.name]));
 return <section className="panel-card wide-card">
  <div className="section-title"><div><h2>Evidencias fotográficas</h2><p>Fotografías sincronizadas por todos los dispositivos. Visualización privada, sin descargar archivos para revisarlos.</p></div></div>
  <form className="form-grid three-cols" onSubmit={e=>{e.preventDefault();load(0,filters);}}>
   {periodLookupEnabled&&<label>Inventario<select value={periodId} disabled={busy} onChange={e=>{version.current++;setPeriodId(e.target.value);setFilters(f=>({...f,campaignId:''}));setRows([]);setSelected(null);setOffset(0);setError('');}}><option value="">Seleccionar inventario</option>{periods.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
   <label>Campaña<select value={filters.campaignId} onChange={e=>setFilters(f=>({...f,campaignId:e.target.value}))}><option value="">{periodLookupEnabled?'Seleccionar campaña':'Todas'}</option>{campaigns.filter(c=>!periodLookupEnabled||c.inventory_period===periodId).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   <label>Código exacto<input value={filters.code} onChange={e=>setFilters(f=>({...f,code:e.target.value}))}/></label>
   <label>Ubicación exacta<input value={filters.location} onChange={e=>setFilters(f=>({...f,location:e.target.value}))}/></label>
   <button type="submit" className="primary-button" disabled={busy||(periodLookupEnabled&&(!periodId||!filters.campaignId))}>Consultar / actualizar</button>
  </form>
  {error&&<p role="alert">{error}</p>}{busy&&<p role="status">Consultando evidencias…</p>}
  {!busy&&!error&&!rows.length&&<p>No hay evidencias para los filtros consultados. Verifica que los contadores hayan sincronizado las fotografías.</p>}
  {selected&&<div className="evidence-review"><div className="section-title"><h3>{campaignNames.get(selected.campaign_id)||selected.campaign_id}</h3><button type="button" className="secondary-button" onClick={()=>setSelected(null)}>Cerrar foto</button></div><EvidenceViewer user={user} rows={[selected]}/></div>}
  <div className="evidence-grid">{rows.map(row=><article key={row.id} className="evidence-card"><Camera size={24}/><strong>{row.material_code} · {row.unit}</strong><span>{row.material_name}</span><small>{campaignNames.get(row.campaign_id)||row.campaign_id} · {row.location}</small><small>{new Date(row.captured_at).toLocaleString('es-CO')}</small><button type="button" className="secondary-button" onClick={()=>setSelected(row)}>Ver fotografía</button></article>)}</div>
  <div className="pagination-controls"><button type="button" className="secondary-button" disabled={busy||offset===0} onClick={()=>load(Math.max(0,offset-50),applied)}>Anterior</button><span>{rows.length} registros · página {Math.floor(offset/50)+1}</span><button type="button" className="secondary-button" disabled={busy||rows.length!==50} onClick={()=>load(offset+50,applied)}>Siguiente</button></div>
 </section>;
}
