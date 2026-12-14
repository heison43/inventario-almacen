import {useState,useRef} from 'react';
import {listPendingLocations,getLocation,acknowledgeLegacyReopen} from '../lib/db.js';
import {getCurrentProfile} from '../lib/authService.js';
import {supabase} from '../lib/supabaseClient.js';
import {isLegacyReopen} from '../lib/legacyReopenRules.js';
import {samePendingRow} from '../lib/countIntegrity.js';

export default function LegacyReopenRecovery({user,network,syncBusy,onChanged}){
 const [rows,setRows]=useState([]);
 const [reasons,setReasons]=useState({});
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const lock=useRef(false);
 async function verified(){
  if(!network||!supabase||user?.role!=='admin')throw Error('Conéctate con una cuenta administrativa.');
  const profile=await getCurrentProfile();
  if(profile?.id!==user.id||profile?.role!=='admin'||profile.active!==true)throw Error('No se confirmó la sesión administrativa.');
 }
 async function inspect(){
  if(lock.current||syncBusy)return;
  lock.current=true;setBusy(true);setMessage('');setRows([]);
  try{
   await verified();
   const pending=(await listPendingLocations()).filter(row=>row.status==='en_conteo'&&!row.finished_at);
   const result=[];
   for(let i=0;i<pending.length;i+=50){
    const chunk=pending.slice(i,i+50);
    const {data,error}=await supabase.from('campaign_locations').select('*').in('id',chunk.map(row=>row.id));
    if(error)throw error;
    const byId=new Map((data||[]).map(row=>[row.id,row]));
    for(const local of chunk){
     const remote=byId.get(local.id);
     if(isLegacyReopen(local,remote))result.push({local,remote});
    }
   }
   setRows(result);
   setMessage(result.length?result.length+' reapertura(s) local(es) sin autorización. Registra el motivo real de cada una.':'No se encontraron reaperturas antiguas compatibles para recuperar. Revisa el detalle de otros pendientes.');
  }catch(error){setMessage(error.message||'No se pudieron revisar los pendientes.');}
  finally{lock.current=false;setBusy(false);}
 }
 async function authorize(item){
  if(lock.current||syncBusy)return;
  const reason=(reasons[item.local.id]||'').trim();
  if(reason.length<5||reason.length>500)return;
  if(!window.confirm('¿Autorizar la reapertura de '+item.local.location+' con el motivo registrado? No se eliminarán los conteos locales.'))return;
  lock.current=true;setBusy(true);setMessage('');
  let confirmed=false;
  try{
   const run=async()=>{
    await verified();
    const current=await getLocation(item.local.id);
    if(!samePendingRow(current,item.local))throw Error('El registro local cambió. Vuelve a revisar las reaperturas.');
    const {data:remote,error:readError}=await supabase.from('campaign_locations').select('*').eq('id',current.id).maybeSingle();
    if(readError)throw readError;
    if(!isLegacyReopen(current,remote)||remote.finished_at!==item.remote.finished_at)throw Error('El cierre o la asignación cambió. Revisa nuevamente.');
    const {data,error}=await supabase.rpc('inventory_reopen_location',{p_location_id:current.id,p_expected_finished_at:remote.finished_at,p_reason:reason});
    if(error)throw error;
    const updated=Array.isArray(data)?data[0]:data;
    if(updated?.id!==current.id||updated.status!=='en_conteo')throw Error('El servidor no confirmó la reapertura.');
    confirmed=true;
    if(!await acknowledgeLegacyReopen(current,updated))throw Error('La copia local cambió durante la autorización.');
   };
   if(navigator.locks)await navigator.locks.request('inventario-almacen-sync',run);else await run();
   setRows(old=>old.filter(row=>row.local.id!==item.local.id));
   setMessage('Reapertura autorizada y registrada. Conservaste los conteos. Cuando termines, pulsa Sincronizar ahora.');
   await onChanged?.();
  }catch(error){setMessage((confirmed?'El servidor registró la reapertura; revisa la copia local antes de continuar. ':'')+(error.message||'No se completó la autorización.'));}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="found-form"><h3>Recuperar reaperturas pendientes</h3>
  <p>Si una versión anterior dejó una ubicación abierta localmente pero cerrada en el servidor, puedes autorizarla aquí con motivo obligatorio. No elimina materiales ni cantidades.</p>
  <button type="button" className="secondary-button" onClick={inspect} disabled={busy||syncBusy||!network}>Revisar reaperturas pendientes</button>
  {message&&<div className="info-box" role="status">{message}</div>}
  {rows.map(item=><div key={item.local.id} className="bulk-assignment-card">
   <h4>{item.local.location} · {item.local.warehouse}</h4>
   <p>Local: En conteo · Servidor: Finalizada · {item.local.assigned_group||'Sin grupo'}</p>
   <label>Motivo de reapertura (obligatorio)<textarea rows={3} maxLength={500} disabled={busy||syncBusy} value={reasons[item.local.id]||''} onChange={e=>setReasons(old=>({...old,[item.local.id]:e.target.value}))}/></label>
   <button type="button" className="primary-button" disabled={busy||syncBusy||!network||(reasons[item.local.id]||'').trim().length<5} onClick={()=>authorize(item)}>Autorizar reapertura pendiente</button>
  </div>)}
 </section>;
}
