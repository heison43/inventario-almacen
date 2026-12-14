import {useState} from 'react';
import {downloadMaterialCatalog,uploadMaterialCatalog} from '../lib/materialCatalog.js';
export default function MaterialCatalogPanel({admin=false}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function run(action){if(busy)return;setBusy(true);setMessage('');try{const n=await action();setMessage(n===0?'Sin referencias nuevas o disponibles.':n+' referencias procesadas correctamente.');}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 return <details className="assignment-panel"><summary>Catálogo de materiales para códigos nuevos</summary>
 <p>Consulta por código exacto. El catálogo no contiene existencias ni asigna ubicaciones.</p>
 {admin&&<label>Actualizar catálogo maestro (Excel/CSV)<small>Columnas: código de material, descripción, UM; opcionales: descripción en chino y precio unitario de referencia. Una referencia por código y UM.</small><input type="file" accept=".xlsx,.xls,.csv" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)run(()=>uploadMaterialCatalog(file));}}/></label>}
 <button type="button" className="secondary-button" disabled={busy} onClick={()=>run(downloadMaterialCatalog)}>{busy?'Procesando…':'Descargar catálogo para trabajar sin conexión'}</button>
 <small>La descarga es independiente de la sincronización de conteos. Actualízala antes de salir a campo.</small>
 {message&&<p role="status">{message}</p>}</details>;
}
