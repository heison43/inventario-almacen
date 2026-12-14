import {useEffect,useState} from 'react';
import {supabase} from '../lib/supabaseClient.js';

const PAGE=25;
const formatDate=value=>value?new Date(value).toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'medium',timeStyle:'medium'}):'—';

export default function ReopenHistoryPanel({campaignId,revision=0}){
 const [open,setOpen]=useState(false);
 const [page,setPage]=useState(0);
 const [rows,setRows]=useState([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [more,setMore]=useState(false);
 const [reload,setReload]=useState(0);
 useEffect(()=>{
   if(!open)return;
   let active=true;
   setBusy(true);setError('');setRows([]);setMore(false);
   async function load(){
    try{
     if(!supabase||!navigator.onLine)throw Error('Conéctate para consultar el historial del servidor.');
     const {data,error}=await supabase.from('inventory_reopen_history').select('id,location,warehouse,assigned_group,actor_name,actor_email,reason,reopened_at,previous_finished_at').eq('campaign_id',campaignId).order('reopened_at',{ascending:false}).order('id',{ascending:false}).range(page*PAGE,page*PAGE+PAGE);
     if(error)throw error;
     if(active){setRows((data||[]).slice(0,PAGE));setMore((data||[]).length>PAGE);}
    }catch(err){if(active)setError(err.message||'No se pudo consultar el historial.');}
    finally{if(active)setBusy(false);}
   }
   load();
   return()=>{active=false;};
 },[campaignId,open,page,revision,reload]);
 return <details className="assignment-panel" onToggle={e=>{const next=e.currentTarget.open;setOpen(next);if(!next)setPage(0);}}>
  <summary>Historial de reaperturas</summary>
  {open && <div className="bulk-assignment-card">
   <p className="muted-text">Autorizaciones registradas en el servidor. Fecha y hora de Colombia. Las reaperturas anteriores a esta función no están registradas.</p>
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>{setPage(0);setReload(x=>x+1);}}>Actualizar historial</button>
   {busy&&<p role="status">Consultando historial...</p>}
   {error&&<div role="alert" className="info-box">{error}</div>}
   {!busy&&!error&&!rows.length&&<p>No hay reaperturas registradas en esta página.</p>}
   {!busy&&!error&&rows.length>0&&<div className="table-wrap"><table><thead><tr><th>Fecha y hora</th><th>Ubicación / almacén</th><th>Grupo</th><th>Administrador</th><th>Motivo</th><th>Cierre anterior</th></tr></thead><tbody>
    {rows.map(row=><tr key={row.id}><td>{formatDate(row.reopened_at)}</td><td>{row.location} · {row.warehouse}</td><td>{row.assigned_group||'—'}</td><td>{row.actor_name||row.actor_email}{row.actor_name&&<><br/><small>{row.actor_email}</small></>}</td><td style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{row.reason}</td><td>{formatDate(row.previous_finished_at)}</td></tr>)}
   </tbody></table></div>}
   {!error&&<div className="button-row"><button type="button" className="secondary-button" disabled={busy||page===0} onClick={()=>setPage(x=>x-1)}>Anterior</button><span>Página {page+1}</span><button type="button" className="secondary-button" disabled={busy||!more} onClick={()=>setPage(x=>x+1)}>Siguiente</button></div>}
  </div>}
 </details>;
}
