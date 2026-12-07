// Interpretación de etiquetas QR WMS. El cuarto y quinto campo no se usan para contabilizar.
export function parseMaterialQr(raw) {
  const text = String(raw ?? '').trim();
  if (!text || text.length > 512) throw new Error('Código vacío o demasiado largo.');
  const fields = text.split(',').map(part => part.trim());
  if (fields.length !== 1 && (fields.length < 3 || fields.length > 5)) throw new Error('Formato de etiqueta no reconocido.');
  const [materialCode, location = '', batch = '', warehouseHint = '', extraId = ''] = fields;
  if (!/^\d{10}$/.test(materialCode)) throw new Error('No se encontró un código de material de 10 dígitos.');
  if (fields.length > 1 && (!location || !/^[A-Z0-9-]+$/i.test(location) || !batch)) throw new Error('Etiqueta sin ubicación o lote válido.');
  return { materialCode, location: location.toUpperCase(), batch, warehouseHint, extraId };
}

export function matchMaterialQr(label, currentLocation, rows) {
  const matches = rows.filter(row => String(row.material_code).trim() === label.materialCode);
  const locationMismatch = Boolean(label.location && label.location !== String(currentLocation ?? '').trim().toUpperCase());
  const batchMismatch = Boolean(label.batch && matches.length && !matches.some(row => (row.lots || []).some(lot => String(lot.batch).trim().toUpperCase() === label.batch.toUpperCase())));
  return { matches, locationMismatch, batchMismatch };
}
