import {samePendingRow,locationIsClosed} from './countIntegrity.js';
import {getStatusFromDifference} from './utils.js';

export function verifyRemoteResolution({current,expected,remote,location,campaign,systemQty,reason}){
 if(!samePendingRow(current,expected)||!current._sync_conflict)throw Error('El conflicto local cambió. Actualiza la comparación.');
 if(!campaign||campaign.status!=='activa'||campaign.id!==current.campaign_id||!location||location.campaign_id!==campaign.id||location.id!==current.location_id||locationIsClosed(location))throw Error('La campaña debe estar activa y la ubicación abierta para revisar el conflicto.');
 if(!String(reason||'').trim()||String(reason).trim().length>500)throw Error('Registra el motivo de la decisión (máximo 500 caracteres).');
 let observed;
 try{observed=JSON.parse(current._sync_conflict).remote;}catch{throw Error('No hay revisión remota verificable.');}
 if(!observed?.updated_at||!remote?.updated_at||remote.updated_at!==observed.updated_at)throw Error('La versión del servidor cambió o no está disponible. Sincroniza para actualizar el conflicto.');
 for(const key of ['id','campaign_id','location_id','warehouse','zone','location','material_code','unit']){
  if(String(current[key]??'').trim()!==String(remote[key]??'').trim())throw Error('La identidad del registro remoto no coincide.');
 }
 if(String(location.location||'').trim()!==String(current.location||'').trim())throw Error('La ubicación del conteo no coincide.');
 const qty=remote.physical_qty,affected=remote.condition_qty??0;
 if(qty==null||qty===''||!Number.isFinite(Number(qty))||Number(qty)<0||!Number.isFinite(Number(affected))||Number(affected)<0||Number(affected)>Number(qty)||!Number.isFinite(systemQty)||remote.status!==getStatusFromDifference(qty,systemQty))throw Error('El conteo remoto no es válido respecto de la base local.');
 for(const key of ['physical_qty','condition_qty','material_condition','comment','counted_by','counted_at']){
  const a=observed[key]??null,b=remote[key]??null;
  if(a!==b)throw Error('El contenido remoto cambió. Actualiza la comparación.');
 }
 return true;
}
