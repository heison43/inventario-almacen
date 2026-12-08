export const MAX_PHOTO_BYTES=700*1024;
export const MAX_SOURCE_BYTES=25*1024*1024;
export const MAX_LOCAL_BYTES=30*1024*1024;
export const MAX_PHOTOS_PER_ITEM=3;

export function evidenceTarget(user,item){
 const owner=String(user?.id||'').trim();
 const campaign=String(item?.campaign_id||'').trim();
 const location=String(item?.location_id||'').trim();
 const id=String(item?.id||'').trim();
 if(!owner||!campaign||!location||!id||!item.material_code)throw Error('No se pudo identificar el material o la cuenta.');
 return {owner,campaign_id:campaign,location_id:location,item_id:id,target_key:JSON.stringify([owner,campaign,location,id]),material_code:String(item.material_code),material_name:String(item.material_name||''),unit:String(item.unit||''),location:String(item.location||''),warehouse:String(item.warehouse||''),is_found:Boolean(item.is_found)};
}

export function validatePhotoCapacity(existing,ownerBytes,newBytes){
 if(!Number.isFinite(newBytes)||newBytes<=0||newBytes>MAX_PHOTO_BYTES)throw Error('La imagen comprimida supera el tamaño permitido.');
 if(existing>=MAX_PHOTOS_PER_ITEM)throw Error('Máximo tres fotografías por registro.');
 if(ownerBytes+newBytes>MAX_LOCAL_BYTES)throw Error('Se alcanzó el límite local de fotografías. Descarga el respaldo y solicita revisión antes de agregar más.');
}

export const MAX_PHOTO_BACKUP_BYTES=48*1024*1024;
export function inspectPhotoBackup(backup,user){
 const owner=String(user?.id||'').trim();
 if(!owner||backup?.format!=='inventario-almacen-photo-backup'||backup.version!==1||!Array.isArray(backup.photos)||backup.photos.length>10000)throw Error('Formato de respaldo fotográfico no válido.');
 const ids=new Set();const groups=new Map();let total=0;
 const text=(v,max=512)=>typeof v==='string'&&v.trim()&&v.length<=max;
 const rows=backup.photos.map(row=>{
  if(!row||row.owner!==owner||!text(row.id,80)||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id))||ids.has(row.id))throw Error('El respaldo contiene identificadores duplicados o pertenece a otra cuenta.');
  if(!text(row.campaign_id)||!text(row.location_id)||!text(row.item_id,4096)||!text(row.material_code,160)||!text(row.location,160)||!Number.isFinite(Date.parse(row.created_at))||row.mime!=='image/jpeg')throw Error('Metadatos de evidencia no válidos.');
  if(typeof row.image!=='string'||!row.image.startsWith('data:image/jpeg;base64,')||row.image.length>Math.ceil(MAX_PHOTO_BYTES/3)*4+23)throw Error('Imagen fuera del formato o tamaño permitido.');
  const encoded=row.image.slice(23);
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length%4!==0)throw Error('Imagen codificada no válida.');
  const size=encoded.length/4*3-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0);
  const target=evidenceTarget({id:owner},{id:row.item_id,campaign_id:row.campaign_id,location_id:row.location_id,material_code:row.material_code,material_name:String(row.material_name||'').slice(0,2048),unit:String(row.unit||'').slice(0,160),location:row.location,warehouse:String(row.warehouse||'').slice(0,160),is_found:row.is_found===true});
  const count=groups.get(target.target_key)||0;
  validatePhotoCapacity(count,total,size);
  total+=size;groups.set(target.target_key,count+1);ids.add(row.id);
  return {...target,id:row.id,created_at:new Date(row.created_at).toISOString(),encoded,size};
 });
 return {rows,total};
}
