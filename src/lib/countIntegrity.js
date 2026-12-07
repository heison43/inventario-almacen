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
