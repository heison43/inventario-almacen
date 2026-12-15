import {MAX_PHOTO_BYTES} from './photoEvidenceRules.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function photoMetadata(row,owner,hash){
 if(!uuid.test(owner)||row.owner!==owner||!uuid.test(row.id)||!row.campaign_id||!row.location_id||!row.item_id||!row.material_code||!Number.isFinite(Date.parse(row.created_at))||!row.blob||row.blob.type!=='image/jpeg'||row.blob.size<=0||row.blob.size>MAX_PHOTO_BYTES||!(/^[0-9a-f]{64}$/).test(hash))throw Error('Evidencia inválida o de otra cuenta.');
 return {id:row.id,owner_id:owner,campaign_id:row.campaign_id,location_id:row.location_id,item_id:row.item_id,material_code:row.material_code,material_name:row.material_name||'',unit:row.unit||'',location:row.location,warehouse:row.warehouse,is_found:row.is_found===true,captured_at:new Date(row.created_at).toISOString(),object_path:owner+'/'+row.id+'.jpg',byte_size:row.blob.size,sha256:hash};
}
export function matchesPhotoMetadata(expected,actual){
 return Boolean(actual)&&Object.keys(expected).every(key=>key==='captured_at'?Date.parse(expected[key])===Date.parse(actual[key]):expected[key]===actual[key]);
}
export function photoWasConfirmed(row,project){
 return row.remote_confirmation?.project===project&&/^[0-9a-f]{64}$/.test(row.remote_confirmation?.sha256||'');
}

export function evidenceLinkKey(row){
 const item=String(row.item_id??row.evidence_item_id??'');
 if(!item||!row.campaign_id||!row.location_id||!row.material_code)return null;
 return JSON.stringify([row.campaign_id,row.location_id,item,String(row.material_code),String(row.unit??''),Boolean(row.is_found)]);
}
export function indexEvidence(rows,photos){
 const result=new Map();
 for(const row of rows){const key=evidenceLinkKey(row);if(key)result.set(key,[]);}
 for(const photo of photos){const key=evidenceLinkKey(photo);if(result.has(key))result.get(key).push(photo);}
 return result;
}

// Absence is only meaningful after a successful lookup of this exact row.
export function evidenceExportStatus(row,index){
 const key=evidenceLinkKey(row);
 if(!key||!index?.has(key))return 'No verificada';
 return index.get(key).length?'Sí':'No';
}
