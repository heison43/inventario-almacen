import {useEffect,useState} from 'react';
import {listOwnerEvidence,exportEvidence,restoreEvidence,downloadEvidenceFile} from '../lib/photoEvidence.js';
import {inspectPhotoBackup,MAX_PHOTO_BACKUP_BYTES} from '../lib/photoEvidenceRules.js';
import {photoRemoteEnabled,photoProject,syncPhotoEvidence,listRemoteEvidence,readRemoteEvidence} from '../lib/photoRemote.js';
import EvidenceViewer from './EvidenceViewer.jsx';
import {photoWasConfirmed} from '../lib/photoRemoteRules.js';

export default function PhotoEvidenceBackup({user,offlineResumed=false,syncBusy=false,network=false}){
 const [summary,setSummary]=useState(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [inspection,setInspection]=useState(null);
 const [gallery,setGallery]=useState(null);
 const [remoteRows,setRemoteRows]=useState(null);
 const [remoteCode,setRemoteCode]=useState('');
 const [remoteOffset,setRemoteOffset]=useState(0);
 const [remoteFilter,setRemoteFilter]=useState('');
 const [failures,setFailures]=useState([]);
 const [remotePreview,setRemotePreview]=useState(null);
 const remoteAllowed=photoRemoteEnabled&&!offlineResumed&&network&&!syncBusy;
 async function refresh(){
  try{const rows=await listOwnerEvidence(user);setSummary({count:rows.length,bytes:rows.reduce((n,row)=>n+row.blob.size,0),confirmed:rows.filter(row=>photoWasConfirmed(row,photoProject)).length});}
  catch(error){setMessage('No se pudo consultar las evidencias: '+error.message);}
 }
 useEffect(()=>{if(user?.id)refresh();const update=()=>refresh();window.addEventListener('inventario-sync-completed',update);return()=>window.removeEventListener('inventario-sync-completed',update);},[user?.id]);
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
 async function sendPhotos(){
  if(busy||!remoteAllowed)return;
  setBusy(true);setFailures([]);
  try{
   const result=await syncPhotoEvidence(user);
   setFailures(result.failed);setGallery(null);
   setMessage('Fotografías verificadas en este envío: '+result.confirmed+'. Confirmadas anteriormente: '+result.already+'. Pendientes por revisar: '+result.failed.length+'. Las copias locales se conservan.');
   await refresh();
  }catch(error){setMessage('No se completó el envío: '+error.message);}
  finally{setBusy(false);}
 }
 async function queryRemote(offset=0,code=remoteCode){
  if(busy||!remoteAllowed||user.role!=='admin')return;
  setBusy(true);setRemoteRows(null);setRemotePreview(null);
  try{const rows=await listRemoteEvidence(user,{offset,code});setRemoteRows(rows);setRemoteOffset(offset);setRemoteFilter(code);}
  catch(error){setMessage('No se pudo consultar: '+error.message);}
  finally{setBusy(false);}
 }
 async function downloadRemote(row){
  if(busy||!remoteAllowed||user.role!=='admin')return;
  setBusy(true);
  try{const blob=await readRemoteEvidence(user,row);downloadEvidenceFile(blob,'evidencia-'+row.id+'.jpg');}
  catch(error){setMessage('La imagen no pudo verificarse o descargarse: '+error.message);}
  finally{setBusy(false);}
 }
 if(!summary?.count&&!message&&!photoRemoteEnabled&&import.meta.env.VITE_ENABLE_PHOTO_EVIDENCE!=='true')return null;
 return <div className="info-box">
  <strong>Fotografías locales — solo este dispositivo</strong>
  <p>{summary?.count??0} evidencias · {((summary?.bytes??0)/1048576).toFixed(2)} MiB. {photoRemoteEnabled?`${summary?.confirmed??0} confirmadas anteriormente · ${(summary?.count??0)-(summary?.confirmed??0)} por enviar.`:'No se incluyen en los pendientes de sincronización.'}</p>
  {photoRemoteEnabled&&<><p>El envío de fotografías es independiente del cierre y la sincronización de conteos.</p><button type="button" className="secondary-button" onClick={sendPhotos} disabled={busy||!remoteAllowed||!summary||summary.count===summary.confirmed}>Sincronizar fotografías</button>{failures.length>0&&<details><summary>{failures.length} fotografías pendientes de revisión</summary>{failures.slice(0,30).map(row=><p key={row.id}>{row.code}: {row.message}</p>)}</details>}</>}
  <button type="button" className="secondary-button" onClick={backup} disabled={busy||!summary?.count}>{busy?'Generando respaldo…':'Respaldar fotografías (JSON)'}</button>
  <button type="button" className="secondary-button" onClick={browse} disabled={busy||!summary?.count}>{gallery?'Ocultar listado':'Consultar fotos locales'}</button>
  {gallery&&<div className="responsive-table"><table><thead><tr><th>Código</th><th>Ubicación</th><th>Fecha</th><th>Descarga</th></tr></thead><tbody>{gallery.slice(0,100).map(row=><tr key={row.id}><td>{row.material_code}</td><td>{row.location}</td><td>{new Date(row.created_at).toLocaleString('es-CO')}</td><td><button type="button" className="secondary-button" onClick={()=>downloadEvidenceFile(row.blob,'evidencia-'+row.id+'.jpg')}>JPEG</button></td></tr>)}</tbody></table>{gallery.length>100&&<p>Primeras 100 fotografías. El respaldo JSON contiene todas.</p>}</div>}
  <label>Inspeccionar respaldo de fotografías<input type="file" accept=".json,application/json" disabled={busy} onChange={inspect}/></label>
  {inspection&&<div><p>{inspection.count} fotografías · {(inspection.bytes/1048576).toFixed(2)} MiB.</p><button type="button" className="secondary-button" disabled={busy||!inspection.count} onClick={restore}>Recuperar fotografías ausentes</button></div>}
  {message&&<p role="status">{message}</p>}
  <small>Respaldo separado de los conteos. Recuperar no envía automáticamente ni reemplaza fotos.</small>
  {photoRemoteEnabled&&user.role==='admin'&&<details><summary>Consultar evidencias remotas (administración)</summary>
    <p>Consulta de todos los dispositivos por código. Para visualizar las fotos y filtrar por campaña, usa también el módulo Evidencias fotográficas. Un registro puede estar pendiente de carga del archivo.</p>
    <label>Código exacto (opcional)<input value={remoteCode} onChange={e=>setRemoteCode(e.target.value)} disabled={busy||!remoteAllowed}/></label>
    <button type="button" className="secondary-button" onClick={()=>queryRemote()} disabled={busy||!remoteAllowed}>Consultar</button>
    {remoteRows&&<><div className="table-wrap"><table><thead><tr><th>Código</th><th>Ubicación</th><th>Campaña</th><th>Captura</th><th>Archivo</th></tr></thead><tbody>{remoteRows.map(row=><tr key={row.id}><td>{row.material_code}</td><td>{row.location}</td><td>{row.campaign_id}</td><td>{new Date(row.captured_at).toLocaleString('es-CO')}</td><td><button type="button" className="secondary-button" disabled={busy||!remoteAllowed} onClick={()=>setRemotePreview(row)}>Ver foto</button> <button type="button" className="secondary-button" disabled={busy||!remoteAllowed} onClick={()=>downloadRemote(row)}>Descargar JPEG</button></td></tr>)}</tbody></table></div><p>{remoteRows.length} registros en esta página.</p><button type="button" className="secondary-button" disabled={busy||!remoteAllowed||!remoteOffset} onClick={()=>queryRemote(Math.max(0,remoteOffset-50),remoteFilter)}>Anterior</button><button type="button" className="secondary-button" disabled={busy||!remoteAllowed||remoteRows.length!==50} onClick={()=>queryRemote(remoteOffset+50,remoteFilter)}>Siguiente</button></>}
    {remotePreview&&<div><button type="button" className="secondary-button" onClick={()=>setRemotePreview(null)}>Cerrar foto</button><EvidenceViewer user={user} rows={[remotePreview]}/></div>}
  </details>}
 </div>;
}
