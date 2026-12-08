import {useEffect,useState} from 'react';
import {listOwnerEvidence,exportEvidence} from '../lib/photoEvidence.js';

export default function PhotoEvidenceBackup({user}){
 const [summary,setSummary]=useState(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 async function refresh(){
  try{const rows=await listOwnerEvidence(user);setSummary({count:rows.length,bytes:rows.reduce((n,row)=>n+row.blob.size,0)});}
  catch(error){setMessage('No se pudo consultar las evidencias: '+error.message);}
 }
 useEffect(()=>{if(user?.id)refresh();},[user?.id]);
 async function backup(){
  if(busy||!window.confirm('El respaldo contiene fotografías e información interna. Guárdalo en un lugar autorizado. ¿Continuar?'))return;
  setBusy(true);
  try{const count=await exportEvidence(user);setMessage('Respaldo de '+count+' fotografías generado. Verifica la descarga.');await refresh();}
  catch(error){setMessage(error.message);}
  finally{setBusy(false);}
 }
 if(!summary?.count&&!message&&import.meta.env.VITE_ENABLE_PHOTO_EVIDENCE!=='true')return null;
 return <div className="info-box">
  <strong>Fotografías locales</strong>
  <p>{summary?.count??0} evidencias · {((summary?.bytes??0)/1048576).toFixed(2)} MB. No se incluyen en los pendientes de sincronización.</p>
  <button type="button" className="secondary-button" onClick={backup} disabled={busy||!summary?.count}>{busy?'Generando respaldo…':'Respaldar fotografías (JSON)'}</button>
  {message&&<p role="status">{message}</p>}
  <small>Respaldo separado de los conteos; aún no dispone de restauración automática ni envío a la nube. Conserva el archivo.</small>
 </div>;
}
