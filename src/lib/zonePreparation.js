export function parseCutDate(value,now=Date.now()) {
  if (typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Ingresa la fecha y hora de descarga del inventario WMS.');
  const parsed=new Date(value+'-05:00');
  if (!Number.isFinite(parsed.getTime()) || new Date(parsed.getTime()-5*3600000).toISOString().slice(0,16)!==value) throw new Error('Fecha de corte inválida.');
  if(parsed.getTime()>now)throw new Error('La fecha de corte no puede estar en el futuro.');
  return parsed.toISOString();
}

export function validateZonePreparation({cutDate,blocked,transitClear,zoneOnly},now=Date.now()){
  if(!blocked||!transitClear)throw new Error('Confirma bloqueo de WMS y ausencia de movimientos en transición.');
  if(!zoneOnly)throw new Error('Para inventario general, importa una zona por campaña.');
  return parseCutDate(cutDate,now);
}
