// Stable per browser/site, not a hardware fingerprint or authentication factor.
const KEY='inventario-almacen-count-device-v1';
const valid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function countDeviceId(){
 try{
  const existing=localStorage.getItem(KEY);
  if(valid(existing))return existing;
  const id=crypto.randomUUID();
  localStorage.setItem(KEY,id);
  const saved=localStorage.getItem(KEY);
  return valid(saved)?saved:null;
 }catch{return null;}
}
