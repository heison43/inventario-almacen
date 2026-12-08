import {locationIsClosed} from './countIntegrity.js';
const clean=value=>String(value??'').trim();
export function planCounterLocationWrite(sent,remote,user){
 if(!remote||!remote.updated_at)throw Error('Ubicación remota no disponible. Conserva los cambios pendientes.');
 for(const key of ['id','campaign_id','warehouse','zone','location','assigned_group']){
  if(clean(sent[key])!==clean(remote[key]))throw Error('La asignación o identidad de la ubicación cambió. Revisa con el supervisor; no se sobrescribió.');
 }
 const email=value=>clean(value).toLowerCase();
 if(!email(user?.email)||email(sent.assigned_to)!==email(remote.assigned_to)||(email(remote.assigned_to)&&email(remote.assigned_to)!==email(user.email))||!/^grupo([1-9]|1[0-9]|20)$/.test(clean(remote.assigned_group)))throw Error('La ubicación ya no corresponde a la cuenta o grupo asignado.');
 if(locationIsClosed(remote)){
  if(locationIsClosed(sent)&&sent.status===remote.status&&Number.isFinite(Date.parse(sent.finished_at))&&Date.parse(sent.finished_at)===Date.parse(remote.finished_at))return {confirmed:true};
  throw Error('La ubicación ya fue finalizada en el servidor. Revisa con el supervisor.');
 }
 if(sent.status==='pendiente'&&remote.status==='pendiente'&&String(sent.id).startsWith('loc_found_'))return {confirmed:true};
 if(!['en_conteo','finalizada'].includes(sent.status))throw Error('Estado de conteo no permitido para el contador.');
 if(locationIsClosed(sent)&&!Number.isFinite(Date.parse(sent.finished_at)))throw Error('Fecha de finalización inválida.');
 const nextTime=new Date(Math.max(Date.now(),Date.parse(remote.updated_at)+1)).toISOString();
 return {confirmed:false,patch:{status:sent.status,finished_at:locationIsClosed(sent)?sent.finished_at:null,updated_at:nextTime}};
}
