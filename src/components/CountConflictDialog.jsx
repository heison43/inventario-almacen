import {useState,useRef,useEffect} from 'react';
import {AlertTriangle} from 'lucide-react';
import {resolveCountConflict} from '../lib/conflictResolutionService.js';
export default function CountConflictDialog({user,row,onClose,onResolved,onRefresh}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const dialog=useRef(null);
 useEffect(()=>{const node=dialog.current;if(node&&!node.open)node.showModal();return()=>{if(node?.open)node.close();};},[]);
 async function decide(choice){
  if(busy)return;setBusy(true);setError('');
  try{await resolveCountConflict(user,row,choice);await onResolved();}
  catch(err){setError(err.message);try{await onRefresh();}catch{}}
  finally{setBusy(false);}
 }
 const qty=value=>value==null?'Sin contar':String(value);
 return <dialog ref={dialog} className="count-conflict-dialog" aria-labelledby="count-conflict-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
  <h2 id="count-conflict-title"><AlertTriangle size={22}/> El material ya tiene un conteo</h2>
  <strong>{row.material_code}</strong><p>{row.material_name} · {row.location}</p>
  <p>Este material tiene un conteo previo. Comprueba la cantidad y las novedades antes de confirmar el reemplazo.</p>
  <div className="count-conflict-values">
   {[['Servidor',row.remote],['Tu conteo',row]].map(([label,value])=><div key={label}><small>{label}</small><strong>{qty(value?.physical_qty)}</strong><span>{value?.material_condition||'Sin estado'}</span><small>Afectadas: {qty(value?.condition_qty??0)}</small><small>{value?.comment||'Sin observación'}</small></div>)}
  </div>
  <p>La decisión queda registrada en el historial. Si el servidor cambia nuevamente, se solicitará otra revisión.</p>
  {error&&<p role="alert" className="info-box">{error}</p>}
  <button type="button" className="primary-button" disabled={busy||!row.remote?.updated_at} onClick={()=>decide('replace_remote')}>{busy?'Verificando…':'Reemplazar por '+qty(row.physical_qty)}</button>
  <button type="button" className="secondary-button" disabled={busy||!row.remote?.updated_at} onClick={()=>decide('keep_remote')}>Conservar {qty(row.remote?.physical_qty)} (servidor)</button>
  <button type="button" className="text-button" disabled={busy} onClick={onClose} autoFocus>Decidir más tarde</button>
 </dialog>;
}
