import { parsePhysicalQuantity } from './countIntegrity.js';

export function validateQuickCount(draft) {
  const physical = parsePhysicalQuantity(draft.physical_qty);
  const affected = parsePhysicalQuantity(draft.condition_qty) ?? 0;
  if (physical === null) throw new Error('Ingresa la cantidad física. Escribe 0 si no encontraste material.');
  if (affected > physical) throw new Error('La cantidad afectada no puede superar la cantidad física.');
  if (affected > 0 && draft.material_condition === 'buen_estado') throw new Error('Selecciona el estado físico de las unidades afectadas.');
  return {
    physical_qty: physical,
    condition_qty: affected,
    material_condition: draft.material_condition || 'buen_estado',
    comment: String(draft.comment ?? '').trim()
  };
}

export function nextQuickCountId(rows, currentId) {
  const index = rows.findIndex(row => row.id === currentId);
  const ordered = [...rows.slice(index+1), ...rows.slice(0,Math.max(0,index))];
  return ordered.find(row => row.count?.physical_qty == null || row.count.physical_qty === '')?.id
    || ordered[0]?.id || currentId;
}
