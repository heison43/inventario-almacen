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
