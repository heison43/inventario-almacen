import {useEffect,useState} from 'react';
import {readRemoteEvidence} from '../lib/photoRemote.js';
import {downloadEvidenceFile} from '../lib/photoEvidence.js';

function EvidenceImage({user,row}){
 const [image,setImage]=useState(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  let active=true;let url;
  setImage(null);setError('');
  readRemoteEvidence(user,row).then(blob=>{if(!active)return;url=URL.createObjectURL(blob);setImage({url,blob});}).catch(err=>{if(active)setError(err.message);});
  return()=>{active=false;if(url)URL.revokeObjectURL(url);};
 },[user.id,row.id,row.sha256,attempt]);
 return <div className="evidence-image">{error?<><p role="alert">No se pudo visualizar: {error}</p><button className="secondary-button" type="button" onClick={()=>setAttempt(v=>v+1)}>Reintentar</button></>:image?<><img src={image.url} alt={'Evidencia del material '+row.material_code}/><button type="button" className="secondary-button" onClick={()=>downloadEvidenceFile(image.blob,'evidencia-'+row.id+'.jpg')}>Descargar JPEG</button></>:<p role="status">Verificando y cargando imagen privada…</p>}</div>;
}
export default function EvidenceViewer({user,rows}){
 const [selected,setSelected]=useState(null);
 const row=rows.find(r=>r.id===selected)||rows[0];
 if(!row)return <p>No hay evidencias sincronizadas.</p>;
 return <div className="evidence-viewer">
  {rows.length>1&&<div className="button-row">{rows.map((r,i)=><button key={r.id} type="button" className={r.id===row.id?'primary-button':'secondary-button'} onClick={()=>setSelected(r.id)}>Foto {i+1}</button>)}</div>}
  <p><strong>{row.material_code}</strong> · {row.material_name||'Material'} · {row.unit||'Sin UM'}</p><p>{row.location} · {new Date(row.captured_at).toLocaleString('es-CO')}</p>
  <EvidenceImage key={row.id} user={user} row={row}/>
 </div>;
}
