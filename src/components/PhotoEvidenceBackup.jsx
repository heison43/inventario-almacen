import {useEffect,useState} from 'react';
import {listOwnerEvidence,exportEvidence,restoreEvidence,downloadEvidenceFile} from '../lib/photoEvidence.js';
import {inspectPhotoBackup,MAX_PHOTO_BACKUP_BYTES} from '../lib/photoEvidenceRules.js';

export default function PhotoEvidenceBackup({user}){
 const [summary,setSummary]=useState(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [inspection,setInspection]=useState(null);
 const [gallery,setGallery]=useState(null);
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
 async function inspect(event){
  const file=event.target.files?.[0];event.target.value='';
  if(!file||busy)return;
  setBusy(true);setInspection(null);
  try{
   if(file.size>MAX_PHOTO_BACKUP_BYTES)throw Error('El archivo supera el límite de 48 MiB.');
   const data=JSON.parse(await file.text());
   const result=inspectPhotoBackup(data,user);
   setInspection({data,count:result.rows.length,bytes:result.total});
   setMessage('Estructura verificada para esta cuenta. Las imágenes se validarán antes de recuperar.');
  }catch(error){setMessage('No se pudo inspeccionar: '+error.message);}
  finally{setBusy(false);}
 }
 async function restore(){
  if(!inspection||busy||!window.confirm('Recuperar fotos ausentes para esta misma cuenta. No se reemplazan fotos, no se modifican conteos y no se envía a la nube. ¿Continuar?'))return;
  setBusy(true);
  try{
   const report=await restoreEvidence(inspection.data,user);
   setMessage('Recuperación: '+report.added+' añadidas, '+report.existing+' identificadores existentes sin modificar, '+report.capacity+' omitidas por límite de espacio o cantidad.');
   setInspection(null);setGallery(null);await refresh();
  }catch(error){setMessage('No se pudo recuperar: '+error.message);}
  finally{setBusy(false);}
 }
 async function browse(){
  if(gallery){setGallery(null);return;}
  try{setGallery((await listOwnerEvidence(user)).sort((a,b)=>b.created_at.localeCompare(a.created_at)));}
  catch(error){setMessage(error.message);}
 }
 if(!summary?.count&&!message&&import.meta.env.VITE_ENABLE_PHOTO_EVIDENCE!=='true')return null;
 return <div className="info-box">
  <strong>Fotografías locales</strong>
  <p>{summary?.count??0} evidencias · {((summary?.bytes??0)/1048576).toFixed(2)} MB. No se incluyen en los pendientes de sincronización.</p>
  <button type="button" className="secondary-button" onClick={backup} disabled={busy||!summary?.count}>{busy?'Generando respaldo…':'Respaldar fotografías (JSON)'}</button>
  <button type="button" className="secondary-button" onClick={browse} disabled={busy||!summary?.count}>{gallery?'Ocultar listado':'Consultar fotos locales'}</button>
  {gallery&&<div className="responsive-table"><table><thead><tr><th>Código</th><th>Ubicación</th><th>Fecha</th><th>Descarga</th></tr></thead><tbody>{gallery.slice(0,100).map(row=><tr key={row.id}><td>{row.material_code}</td><td>{row.location}</td><td>{new Date(row.created_at).toLocaleString('es-CO')}</td><td><button type="button" className="secondary-button" onClick={()=>downloadEvidenceFile(row.blob,'evidencia-'+row.id+'.jpg')}>JPEG</button></td></tr>)}</tbody></table>{gallery.length>100&&<p>Primeras 100 fotografías. El respaldo JSON contiene todas.</p>}</div>}
  <label>Inspeccionar respaldo de fotografías<input type="file" accept=".json,application/json" disabled={busy} onChange={inspect}/></label>
  {inspection&&<div><p>{inspection.count} fotografías · {(inspection.bytes/1048576).toFixed(2)} MiB.</p><button type="button" className="secondary-button" disabled={busy||!inspection.count} onClick={restore}>Recuperar fotografías ausentes</button></div>}
  {message&&<p role="status">{message}</p>}
  <small>Respaldo separado de los conteos. Recuperación local para la misma cuenta, sin reemplazar existentes ni enviar a la nube.</small>
 </div>;
}
