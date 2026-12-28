import {openDB} from 'idb';
import {MAX_SOURCE_BYTES,MAX_PHOTO_BYTES,evidenceTarget,validatePhotoCapacity,inspectPhotoBackup} from './photoEvidenceRules.js';

const STORE='photos';
const db=()=>openDB('inventario-almacen-evidencias-v1',1,{upgrade(database){
 const store=database.createObjectStore(STORE,{keyPath:'id'});
 store.createIndex('owner','owner');
 store.createIndex('target_key','target_key');
}});
function asJpeg(canvas,quality){return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('No se pudo comprimir la imagen.')),'image/jpeg',quality));}
async function decode(file){
 if(typeof createImageBitmap==='function'){
  try{return await createImageBitmap(file);}catch{}
 }
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Formato de imagen no compatible.'));img.src=url;});
  return img;
 }finally{URL.revokeObjectURL(url);}
}
export async function compressEvidence(file){
 if(!file||!/^image\/(jpeg|png|webp)$/i.test(file.type)||file.size<=0||file.size>MAX_SOURCE_BYTES)throw Error('Selecciona una foto JPEG, PNG o WebP de hasta 25 MB.');
 const bitmap=await decode(file);
 try{
  if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>100000000)throw Error('Dimensiones de imagen no compatibles.');
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('No se pudo preparar la imagen.');
  for(const max of [1600,1280,960,640]){
   const scale=Math.min(1,max/Math.max(bitmap.width,bitmap.height));
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   for(const quality of [.82,.65,.48]){
    const blob=await asJpeg(canvas,quality);
    if(blob.size<=MAX_PHOTO_BYTES)return blob;
   }
  }
  throw Error('No se pudo reducir la imagen al tamaño permitido.');
 }finally{bitmap.close?.();}
}
export async function listEvidence(user,item){
 const target=evidenceTarget(user,item);
 const database=await db();
 try{return (await database.getAllFromIndex(STORE,'target_key',target.target_key)).sort((a,b)=>a.created_at.localeCompare(b.created_at));}
 finally{database.close();}
}
export async function saveEvidence(user,item,file){
 const target=evidenceTarget(user,item);
 const blob=await compressEvidence(file);
 const database=await db();
 try{
  const tx=database.transaction(STORE,'readwrite');
  const store=tx.store;
  const [existing,owned]=await Promise.all([store.index('target_key').count(target.target_key),store.index('owner').getAll(target.owner)]);
  try{validatePhotoCapacity(existing,owned.reduce((n,r)=>n+r.blob.size,0),blob.size);}
  catch(error){await tx.done;throw error;}
  const row={...target,id:crypto.randomUUID(),created_at:new Date().toISOString(),blob,local_delete_safe:true};
  await store.add(row);await tx.done;return row;
 }finally{database.close();}
}
export async function listOwnerEvidence(user){
 const owner=String(user?.id||'').trim();
 if(!owner)throw Error('Cuenta no identificada.');
 const database=await db();
 try{return await database.getAllFromIndex(STORE,'owner',owner);}finally{database.close();}
}
export function downloadEvidenceFile(blob,filename){
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const dataUrl=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('No se pudo leer una foto.'));reader.readAsDataURL(blob);});
export async function exportEvidence(user){
 const rows=await listOwnerEvidence(user);
 if(!rows.length)throw Error('No hay fotografías locales de esta cuenta.');
 const photos=[];
 for(const {blob,...metadata} of rows)photos.push({...metadata,mime:'image/jpeg',image:await dataUrl(blob)});
 const payload={format:'inventario-almacen-photo-backup',version:1,exportedAt:new Date().toISOString(),photos};
 downloadEvidenceFile(new Blob([JSON.stringify(payload)],{type:'application/json'}),'evidencias-inventario-'+new Date().toISOString().slice(0,10)+'.json');
 return rows.length;
}

export async function restoreEvidence(backup,user){
 const inspection=inspectPhotoBackup(backup,user);
 // Verificar todas las imágenes antes de abrir la transacción de escritura.
 const prepared=[];
 for(const {encoded,size,...metadata} of inspection.rows){
  const raw=atob(encoded);
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  if(bytes.length!==size||bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw Error('El respaldo contiene una imagen JPEG inválida.');
  const blob=new Blob([bytes],{type:'image/jpeg'});
  const bitmap=await decode(blob);
  try{if(!bitmap.width||!bitmap.height||Math.max(bitmap.width,bitmap.height)>1600)throw Error('Dimensiones de evidencia inválidas.');}
  finally{bitmap.close?.();}
  prepared.push({...metadata,blob});
 }
 const database=await db();
 try{
  const tx=database.transaction(STORE,'readwrite');
  const store=tx.store;
  const owned=await store.index('owner').getAll(String(user.id).trim());
  let total=owned.reduce((n,r)=>n+r.blob.size,0);
  const groups=new Map();
  for(const row of owned)groups.set(row.target_key,(groups.get(row.target_key)||0)+1);
  const report={added:0,existing:0,capacity:0};
  try{
   for(const row of prepared){
    if(await store.get(row.id)){report.existing++;continue;}
    const count=groups.get(row.target_key)||0;
    try{validatePhotoCapacity(count,total,row.blob.size);}catch{report.capacity++;continue;}
    await store.add(row);
    groups.set(row.target_key,count+1);total+=row.blob.size;report.added++;
   }
   await tx.done;return report;
  }catch(error){try{tx.abort();}catch{}try{await tx.done;}catch{}throw error;}
 }finally{database.close();}
}

export async function confirmEvidenceUpload(user,id,sha256,project){
 const database=await db();
 try{
  const tx=database.transaction(STORE,'readwrite');
  const row=await tx.store.get(id);
  if(row?.owner===user.id)await tx.store.put({...row,remote_confirmation:{sha256,project,confirmed_at:new Date().toISOString()}});
  await tx.done;
 }finally{database.close();}
}

// Use the same cross-tab lock as remote upload. Legacy/restored images are
// deliberately protected because a previous upload may have been attempted.
export async function deleteLocalEvidence(user,item,id){
 const target=evidenceTarget(user,item);
 if(!navigator.locks)throw Error('Este navegador no admite el bloqueo seguro para eliminar fotografías.');
 return navigator.locks.request('inventario-almacen-sync',{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Hay una sincronización en curso. Intenta nuevamente cuando termine.');
  const database=await db();
  try{
   const tx=database.transaction(STORE,'readwrite');
   const row=await tx.store.get(id);
   if(!row||row.owner!==target.owner||row.target_key!==target.target_key||row.local_delete_safe!==true||row.remote_confirmation){await tx.done;throw Error('Solo se pueden eliminar fotos locales nuevas que no hayan iniciado el envío.');}
   await tx.store.delete(id);await tx.done;
  }finally{database.close();}
 });
}
export async function markEvidenceUploadStarted(user,id){
 const database=await db();
 try{const tx=database.transaction(STORE,'readwrite');const row=await tx.store.get(id);if(!row||row.owner!==user.id){await tx.done;throw Error('La foto ya no está disponible en este dispositivo.');}await tx.store.put({...row,local_delete_safe:false});await tx.done;}finally{database.close();}
}
