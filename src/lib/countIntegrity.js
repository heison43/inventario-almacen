export function samePendingRow(current, sent) {
  if (!current || !sent || current.id !== sent.id || current.sync_status !== 'pending' || sent.sync_status !== 'pending') return false;
  const keys = new Set([...Object.keys(current), ...Object.keys(sent)]);
  return [...keys].every((key) => Object.is(current[key], sent[key]));
}

export function parsePhysicalQuantity(value) {
  if (value === '' || value === null || value === undefined) return null;
  const normalized = typeof value === 'string' ? value.trim().replace(',', '.') : value;
  if (normalized === '' || (typeof normalized === 'string' && !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized))) throw new Error('Cantidad inválida.');
  const result = Number(normalized);
  if (!Number.isFinite(result) || result < 0) throw new Error('La cantidad debe ser un número mayor o igual a cero.');
  return result;
}

export function checkClosure({expectedIds,counts,found,discovered}) {
  if(counts.some(row=>row._sync_conflict))throw new Error('No se puede finalizar: hay conflictos de conteo pendientes de revisión por el supervisor.');
  if (!expectedIds.length && !discovered) throw new Error('No se puede finalizar: falta la base de inventario.');
  if (!expectedIds.length && !found.length) throw new Error('No se puede finalizar una ubicación encontrada sin materiales registrados.');
  const byId = new Map(counts.map(row => [row.id,row]));
  for (const id of new Set(expectedIds)) {
    const qty = byId.get(id)?.physical_qty;
    if (qty === null || qty === undefined || qty === '') throw new Error('Aún hay materiales pendientes de conteo.');
  }
  for (const row of [...counts,...found]) {
    const qty = row.physical_qty;
    const affected = row.condition_qty ?? 0;
    if (qty === null || qty === undefined || qty === '' || !Number.isFinite(Number(qty)) || Number(qty) < 0 || !Number.isFinite(Number(affected)) || Number(affected) < 0 || Number(affected) > Number(qty)) throw new Error('Revisa las cantidades físicas y afectadas antes de finalizar.');
  }
  return true;
}

export function locationIsClosed(location) { return ['finalizada','cerrada'].includes(location?.status); }

// Un cierre enviado no debe corresponder a una revisión local anterior.
export function selectCurrentLocationWrites(sent,current,pendingLocationIds){
 const byId=new Map(current.map(row=>[row.id,row]));
 return sent.filter(row=>samePendingRow(byId.get(row.id),row)&&(!locationIsClosed(row)||!pendingLocationIds.has(row.id)));
}
