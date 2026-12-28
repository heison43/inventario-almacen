import {useEffect,useRef,useState} from 'react';
import {listEvidence,saveEvidence,downloadEvidenceFile,deleteLocalEvidence} from '../lib/photoEvidence.js';
import {MAX_PHOTOS_PER_ITEM} from '../lib/photoEvidenceRules.js';

function Preview({row,onDelete,canDelete}){
 const dialog=useRef(null);
 const [url,setUrl]=useState('');
 useEffect(()=>{const value=URL.createObjectURL(row.blob);setUrl(value);return()=>URL.revokeObjectURL(value);},[row.blob]);
 return <div style={{display:'inline-block',maxWidth:150,margin:6}}>
  {url&&<img src={url} alt={'Evidencia de '+row.material_code} style={{width:'100%',height:110,objectFit:'contain'}}/>}
  <small>{new Date(row.created_at).toLocaleString('es-CO')}</small>
  <div className="button-row"><button type="button" className="secondary-button" onClick={()=>dialog.current.showModal()}>Ver foto</button><button type="button" className="secondary-button" onClick={()=>downloadEvidenceFile(row.blob,'evidencia-'+row.id+'.jpg')}>Descargar foto</button>{canDelete&&<button type="button" className="danger-button" onClick={()=>onDelete(row)}>Eliminar foto</button>}</div>
  <dialog ref={dialog} className="inventory-photo-dialog" aria-label="Vista completa de la evidencia"><img src={url} alt={'Evidencia de '+row.material_code} style={{display:'block',width:'100%',maxHeight:'75vh',objectFit:'contain'}}/><button type="button" className="secondary-button" onClick={()=>dialog.current.close()}>Cerrar foto</button></dialog>
 </div>;
}
export default function PhotoEvidencePanel({user,item,closed,disabled=false}){
 const [open,setOpen]=useState(false);
 const [rows,setRows]=useState([]);
 const [loading,setLoading]=useState(false);
 const [saving,setSaving]=useState(false);
 const [message,setMessage]=useState('');
 const lock=useRef(false);
 useEffect(()=>{
  if(!open)return;
  let alive=true;setLoading(true);setMessage('');
  listEvidence(user,item).then(value=>{if(alive)setRows(value);}).catch(error=>{if(alive)setMessage(error.message);}).finally(()=>{if(alive)setLoading(false);});
  return()=>{alive=false;};
 },[open,user.id,item.id,item.location_id,item.campaign_id]);
 useEffect(()=>{if(!open)return;let alive=true;const refresh=()=>listEvidence(user,item).then(value=>{if(alive)setRows(value);}).catch(()=>{});window.addEventListener('inventario-sync-completed',refresh);return()=>{alive=false;window.removeEventListener('inventario-sync-completed',refresh);};},[open,user.id,item.id,item.location_id,item.campaign_id]);
 async function capture(event){
  const file=event.target.files?.[0];event.target.value='';
  if(!file||closed||disabled||lock.current)return;
  lock.current=true;setSaving(true);setMessage('');
  try{
   const row=await saveEvidence(user,item,file);
   setRows(old=>[...old.filter(r=>r.id!==row.id),row]);
   setMessage('Fotografía guardada en este dispositivo. No se ha enviado a la nube.');
  }catch(error){setMessage('No se guardó la fotografía: '+error.message);}
  finally{lock.current=false;setSaving(false);}
 }
 async function removePhoto(row){
  if(closed||disabled||lock.current||!window.confirm('¿Eliminar esta fotografía local? No se modificarán las cantidades.'))return;
  lock.current=true;setSaving(true);setMessage('');
  try{await deleteLocalEvidence(user,item,row.id);setRows(old=>old.filter(r=>r.id!==row.id));setMessage('Fotografía eliminada de este dispositivo.');}
  catch(error){setMessage(error.message);}
  finally{lock.current=false;setSaving(false);}
 }
 return <details className="found-form" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>Evidencias fotográficas (opcional)</summary>
  {open&&<>
   <p>Material {item.material_code} · {item.location}. Las fotografías se guardan localmente y no modifican el conteo ni sus resultados.</p>
   {!closed&&<label>Tomar o seleccionar fotografía
    <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={disabled||loading||saving||rows.length>=MAX_PHOTOS_PER_ITEM} onChange={capture}/>
   </label>}
   {saving&&<p role="status">Comprimiendo y guardando fotografía…</p>}
   {message&&<p role="status">{message}</p>}
   <p>{loading?'Consultando evidencias…':rows.length+' de '+MAX_PHOTOS_PER_ITEM+' fotografías locales'} · Copias en este dispositivo.</p>
   {rows.map(row=><Preview key={row.id} row={row} canDelete={!closed&&!disabled&&!saving&&row.local_delete_safe===true&&!row.remote_confirmation} onDelete={removePhoto}/>)}
   {rows.some(row=>row.local_delete_safe!==true||row.remote_confirmation)&&<small>Las fotos enviadas, restauradas o con un envío iniciado se conservan para proteger la evidencia.</small>}
   <small>Respalda las fotos en el Centro de sincronización. No se incluyen en el respaldo JSON de conteos. Si el envío privado está habilitado, usa el Centro de sincronización para enviarlas.</small>
  </>}
 </details>;
}
