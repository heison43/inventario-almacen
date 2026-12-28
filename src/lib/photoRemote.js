import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {getCurrentProfile} from './authService.js';
import {listOwnerEvidence,confirmEvidenceUpload,markEvidenceUploadStarted} from './photoEvidence.js';
import {photoMetadata,matchesPhotoMetadata,photoWasConfirmed,indexEvidence} from './photoRemoteRules.js';

const env=import.meta.env||{};
export const photoRemoteEnabled=isSupabaseConfigured&&env.VITE_ENABLE_PHOTO_REMOTE==='true';
export const photoProject=String(env.VITE_SUPABASE_URL||'').replace(/\/$/,'');
const BUCKET='inventory-evidence-private';
const TABLE='inventory_photo_evidence';
async function digest(blob){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');}
async function requireProfile(user,admin=false){
 if(!photoRemoteEnabled||!navigator.onLine)throw Error('La sincronización privada de fotos no está disponible.');
 const p=await getCurrentProfile();
 if(!p||p.id!==user.id||p.role!==user.role||(admin&&p.role!=='admin'))throw Error('La cuenta no pudo verificarse.');
 return p;
}
async function fetchMetadata(id){
 const {data,error}=await supabase.from(TABLE).select('*').eq('id',id).maybeSingle();
 if(error)throw Error(error.message);
 return data;
}
async function downloadVerified(row){
 const {data,error}=await supabase.storage.from(BUCKET).download(row.object_path);
 if(error||!data)throw Error(error?.message||'Archivo remoto no disponible.');
 if(data.size!==row.byte_size||await digest(data)!==row.sha256)throw Error('El archivo remoto no coincide con la evidencia original.');
 return new Blob([data],{type:'image/jpeg'});
}
export async function syncPhotoEvidence(user){
 const locks=navigator.locks;
 if(!locks)throw Error('El navegador no admite el bloqueo de sincronización requerido.');
 return locks.request('inventario-almacen-sync',{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Hay otra sincronización en curso.');
  const profile=await requireProfile(user);
  const rows=await listOwnerEvidence(profile);
  const report={confirmed:0,failed:[],already:0};
  for(const row of rows){
   if(photoWasConfirmed(row,photoProject)){report.already++;continue;}
   try{
    await requireProfile(profile);
    const expected=photoMetadata(row,profile.id,await digest(row.blob));
    await markEvidenceUploadStarted(profile,row.id);
    let remote=await fetchMetadata(row.id);
    if(!remote){
     if(env.VITE_ENABLE_INVENTORY_PERIODS==='true'){
      const {data,error}=await supabase.from('campaigns').select('id,inventory_period,inventory_periods!inner(status)').eq('id',row.campaign_id).maybeSingle();
      if(error||data?.inventory_periods?.status!=='active')throw Error('Evidencia de un inventario no activo o sin identificar. Se conserva localmente.');
     }
     const {error}=await supabase.from(TABLE).upsert(expected,{onConflict:'id',ignoreDuplicates:true});
     if(error)throw Error(error.message);
     remote=await fetchMetadata(row.id);
    }
    if(!matchesPhotoMetadata(expected,remote))throw Error('Metadatos remotos distintos; no se reemplazaron.');
    // Nunca sobrescribir. Si un intento anterior ya subió el objeto, verificar sus bytes.
    // An already uploaded historical object can be acknowledged without trying to write it again.
    let verified=false;
    if(env.VITE_ENABLE_INVENTORY_PERIODS==='true'){try{await downloadVerified(expected);verified=true;}catch{}}
    if(!verified){
     const upload=await supabase.storage.from(BUCKET).upload(expected.object_path,row.blob,{contentType:'image/jpeg',upsert:false});
     try{await downloadVerified(expected);}
     catch(error){throw Error(upload.error?.message||error.message);}
    }
    await requireProfile(profile);
    await confirmEvidenceUpload(profile,row.id,expected.sha256,photoProject);
    report.confirmed++;
   }catch(error){report.failed.push({id:row.id,code:row.material_code,message:error.message});}
  }
  return report;
 });
}
export async function listRemoteEvidence(user,{code='',campaignId='',location='',offset=0}={}){
 await requireProfile(user,true);
 let query=supabase.from(TABLE).select('*').order('captured_at',{ascending:false}).order('id').range(offset,offset+49);
 if(code.trim())query=query.eq('material_code',code.trim());
 if(campaignId)query=query.eq('campaign_id',campaignId);
 if(location.trim())query=query.eq('location',location.trim());
 const {data,error}=await query;
 if(error)throw Error(error.message);
 return data||[];
}
export async function readRemoteEvidence(user,row){
 await requireProfile(user,true);
 const actual=await fetchMetadata(row.id);
 if(!actual||actual.object_path!==row.object_path||actual.sha256!==row.sha256)throw Error('La evidencia cambió o no está disponible.');
 const blob=await downloadVerified(actual);
 await requireProfile(user,true);
 return blob;
}

export async function listEvidenceForReconciliation(user,rows){
 await requireProfile(user,true);
 const ids=[...new Set(rows.map(r=>r.location_id).filter(Boolean))],photos=[];
 for(let i=0;i<ids.length;i+=40){
  for(let offset=0;;offset+=500){
   const {data,error}=await supabase.from(TABLE).select('*').in('location_id',ids.slice(i,i+40)).order('id').range(offset,offset+499);
   if(error)throw Error(error.message);
   photos.push(...(data||[]));
   if(!data||data.length<500)break;
  }
 }
 await requireProfile(user,true);
 return indexEvidence(rows,photos);
}
