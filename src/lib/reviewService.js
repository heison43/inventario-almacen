import {countTeamLabel} from './countTeamRules.js';
import * as XLSX from 'xlsx';
import {
  deleteLocalReviewBatchCascade,
  getReviewBatch,
  listPendingReviewBatches,
  listPendingReviewItems,
  listPendingReviewRecounts,
  listPendingReviewRecountLines,
  listPendingReviewWmsStock,
  listReviewBatches,
  listReviewItems,
  listReviewRecounts,
  listReviewRecountLines,
  listReviewRecountLinesByItem,
  listReviewWmsStock,
  acknowledgeSyncedRows,
  replaceReviewWmsStock,saveVerifiedReviewWmsBundle,
  replaceReviewRecountLines,
  replaceRemoteReviewRecountLines,
  saveReviewBatch,
  saveReviewBatches,
  saveReviewItems,
  saveReviewRecount,
  saveReviewRecountBundle,readReviewRecountBundle,acknowledgeReviewRecountBundle,saveRemoteReviewRecountBundles,
  saveReviewRecounts,
  saveReviewRecountLines,
  saveReviewWmsStock
} from './db.js';
import {readHistoricalBundle,readHistoricalReview} from './periodLookup.js';
import { buildMaterialLookup,buildMaterialLookupFromRows } from './reconciliation.js';
import {makeActiveWriteScope,requireActiveInventoryPeriod} from './inventoryPeriodRules.js';
import {summarizeByPeriodAndUnit} from './periodLookupRules.js';
const periodMode=()=>import.meta.env?.VITE_ENABLE_INVENTORY_PERIODS==='true';
async function verifyReviewPeriod(batch){
 if(!periodMode())return;
 if(!batch?.inventory_period)throw Error('Revisión sin inventario identificado. Conserva sus datos para revisión administrativa.');
 const periods=await selectAll('inventory_periods');requireActiveInventoryPeriod(periods,batch.inventory_period);
 const {data,error}=await supabase.from('review_batches').select('id,inventory_period').eq('id',batch.id).maybeSingle();
 if(error||!data||data.inventory_period!==batch.inventory_period)throw Error('No se confirmó el inventario de la revisión en el servidor.');
}
import { isSupabaseConfigured, supabase } from './supabaseClient.js';
import { normalizeText, toNumber, uid } from './utils.js';

const PAGE_SIZE = 1000;

const CODE_ALIASES = {
  material_code: ['materiales', 'material', 'codigo de material', 'código de material', 'codigo', 'código'],
  material_name: ['descripcion del articulo', 'descripción del artículo', 'descripcion', 'descripción', 'nombre de material'],
  expected_difference: ['cantidad sobrante', 'cantidad faltante', 'diferencia', 'cantidad diferencia', 'cantidad'],
  unit_price: ['precio unitario', 'valor unitario', 'precio'],
  expected_value: ['total sobrante', 'total faltante', 'valor total', 'total diferencia', 'total']
};

const WMS_ALIASES = {
  material_code: ['codigo de material', 'código de material', 'material', 'codigo', 'código'],
  material_name: ['nombre de material', 'descripcion del articulo', 'descripción del artículo', 'descripcion', 'descripción'],
  unit: ['unidad de embalaje', 'unidad de medida', 'um', 'unidad'],
  current_qty: ['cantidad de unidad de contabilidad', 'cantidad actual', 'existencia', 'stock', 'cantidad'],
  location: ['codigo de la ubicacion de almacen', 'código de la ubicación de almacén', 'ubicacion', 'ubicación'],
  batch: ['no. de lote', 'numero de lote', 'número de lote', 'lote'],
  warehouse: ['almacen de logica erp', 'almacén de lógica erp', 'almacen', 'almacén', 'bodega']
};

function cleanCode(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  return String(value).trim().replace(/\.0+$/, '');
}

function safeKey(value) {
  return String(value ?? '').trim().replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 220);
}

function findColumn(columns, aliases) {
  const normalized = columns.map((column) => ({ original: column, normalized: normalizeText(column) }));
  for (const alias of aliases) {
    const exact = normalized.find((column) => column.normalized === normalizeText(alias));
    if (exact) return exact.original;
  }
  for (const alias of aliases) {
    const normalizedAlias = normalizeText(alias);
    if (normalizedAlias.length < 8) continue;
    const partial = normalized.find((column) => column.normalized.includes(normalizedAlias));
    if (partial) return partial.original;
  }
  return '';
}

function detectMapping(columns, aliasesByField) {
  return Object.fromEntries(Object.entries(aliasesByField).map(([field, aliases]) => [field, findColumn(columns, aliases)]));
}

function readField(row, column) {
  return column ? row?.[column] ?? '' : '';
}

export async function parseReviewSpreadsheet(file, type) {
  if (!file) throw new Error('Selecciona un archivo para continuar.');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  const columns = rows.length ? Object.keys(rows[0]) : [];
  const mapping = detectMapping(columns, type === 'codes' ? CODE_ALIASES : WMS_ALIASES);
  return { rows, columns, mapping, sheetName, fileName: file.name };
}

function requireMapping(mapping, fields, label) {
  const missing = fields.filter((field) => !mapping[field]);
  if (missing.length) {
    throw new Error(`${label}: no fue posible identificar las columnas obligatorias: ${missing.join(', ')}.`);
  }
}

export function normalizeReviewCodeRows(parsed, reviewType = 'sobrantes') {
  requireMapping(parsed.mapping, ['material_code', 'material_name', 'expected_difference'], 'Archivo de códigos');
  const byCode = new Map();

  parsed.rows.forEach((row, index) => {
    const code = cleanCode(readField(row, parsed.mapping.material_code));
    if (!code) return;
    const difference = toNumber(readField(row, parsed.mapping.expected_difference));
    const unitPrice = toNumber(readField(row, parsed.mapping.unit_price));
    const explicitValue = toNumber(readField(row, parsed.mapping.expected_value));
    const previous = byCode.get(code);
    const record = previous || {
      material_code: code,
      material_name: String(readField(row, parsed.mapping.material_name) || '').trim(),
      expected_difference: 0,
      unit_price: unitPrice,
      expected_value: 0,
      priority: index + 1,
      review_type: reviewType
    };
    record.expected_difference += difference;
    if (!record.material_name) record.material_name = String(readField(row, parsed.mapping.material_name) || '').trim();
    if (!record.unit_price && unitPrice) record.unit_price = unitPrice;
    record.expected_value += explicitValue || (difference * unitPrice);
    byCode.set(code, record);
  });

  return Array.from(byCode.values()).sort((a, b) => Number(a.priority) - Number(b.priority));
}

export function normalizeWmsRows(parsed, batchId, allowedCodes = null) {
  requireMapping(parsed.mapping, ['material_code', 'current_qty', 'location'], 'Archivo WMS');
  const allowed = allowedCodes ? new Set(Array.from(allowedCodes).map(cleanCode)) : null;
  const grouped = new Map();

  parsed.rows.forEach((row) => {
    const code = cleanCode(readField(row, parsed.mapping.material_code));
    if (!code || (allowed && !allowed.has(code))) return;
    const location = String(readField(row, parsed.mapping.location) || '').trim().toUpperCase();
    if (!location) return;
    const lot = String(readField(row, parsed.mapping.batch) || 'S/L').trim() || 'S/L';
    const warehouse = String(readField(row, parsed.mapping.warehouse) || '').trim();
    const key = [batchId, code, warehouse, location, lot].join('::');
    const previous = grouped.get(key);
    if (previous) {
      previous.current_qty += toNumber(readField(row, parsed.mapping.current_qty));
      previous.raw_lines += 1;
    } else {
      grouped.set(key, {
        id: `rwms_${safeKey(key)}`,
        batch_id: batchId,
        material_code: code,
        material_name: String(readField(row, parsed.mapping.material_name) || '').trim(),
        unit: String(readField(row, parsed.mapping.unit) || '').trim(),
        current_qty: toNumber(readField(row, parsed.mapping.current_qty)),
        location,
        batch: lot,
        warehouse,
        raw_lines: 1
      });
    }
  });

  return Array.from(grouped.values());
}

export async function createReviewBatchFromFiles({
  name,
  reviewType = 'sobrantes',
  responsible = '',
  notes = '',
  wmsCutAt = '',
  codesFile,
  wmsFile,
  user,
  inventoryPeriod
}) {
  if(periodMode()){if(user?.role!=='admin')throw Error('Se requiere administrador.');requireActiveInventoryPeriod(await selectAll('inventory_periods'),inventoryPeriod);}
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Escribe un nombre para el grupo de revisión.');
  if (!codesFile) throw new Error('Selecciona el archivo con los códigos a revisar.');
  if (!wmsFile) throw new Error('Selecciona la descarga actual de WMS.');

  const [codesParsed, wmsParsed] = await Promise.all([
    parseReviewSpreadsheet(codesFile, 'codes'),
    parseReviewSpreadsheet(wmsFile, 'wms')
  ]);
  const normalizedCodes = normalizeReviewCodeRows(codesParsed, reviewType);
  if (!normalizedCodes.length) throw new Error('No se encontraron códigos válidos en el archivo de revisión.');

  const batchId = uid('review');
  const now = new Date().toISOString();
  const batch = {
    id: batchId,
    name: cleanName,
    review_type: reviewType,
    ...(inventoryPeriod?{inventory_period:inventoryPeriod}:{}),
    status: 'activa',
    responsible: String(responsible || user?.name || user?.email || '').trim(),
    notes: String(notes || '').trim(),
    wms_cut_at: wmsCutAt ? new Date(wmsCutAt).toISOString() : now,
    codes_file_name: codesFile.name,
    wms_file_name: wmsFile.name,
    created_by: user?.email || user?.name || 'local',
    created_at: now,
    updated_at: now,
    sync_status: 'pending'
  };

  const items = normalizedCodes.map((row) => ({
    id: `ritem_${safeKey(`${batchId}::${row.material_code}`)}`,
    batch_id: batchId,
    ...row,
    review_status: 'pendiente',
    sync_status: 'pending',
    created_at: now,
    updated_at: now
  }));
  const allowedCodes = new Set(items.map((row) => row.material_code));
  const wmsRows = normalizeWmsRows(wmsParsed, batchId, allowedCodes).map((row) => ({ ...row, sync_status: 'pending', created_at: now, updated_at: now }));

  await saveReviewBatch(batch);
  await saveReviewItems(items);
  await replaceReviewWmsStock(batchId, wmsRows);

  const sync = await syncReviewPendingChanges(user);
  return {
    batch,
    items,
    wmsRows,
    sync,
    stats: {
      codes: items.length,
      wmsRows: wmsRows.length,
      codesWithWms: new Set(wmsRows.map((row) => row.material_code)).size,
      codesWithoutWms: items.filter((item) => !wmsRows.some((row) => row.material_code === item.material_code)).length
    }
  };
}

export async function replaceReviewWmsFromFile({ batchId, wmsFile }) {
  const batch = await getReviewBatch(batchId);
  if (!batch) throw new Error('No se encontró el grupo de revisión.');
  await verifyReviewPeriod(batch);
  const items = await listReviewItems(batchId);
  const parsed = await parseReviewSpreadsheet(wmsFile, 'wms');
  const now = new Date().toISOString();
  const rows = normalizeWmsRows(parsed, batchId, new Set(items.map((item) => item.material_code)))
    .map((row) => ({ ...row, sync_status: 'pending', created_at: now, updated_at: now }));
  if(periodMode()){
    if(batch.sync_status!=='synced'||(await listReviewWmsStock(batchId)).some(r=>r.sync_status!=='synced'))throw Error('Sincroniza primero la revisión existente.');
    const allowed=new Set(items.map(i=>i.material_code));
    for(const row of parsed.rows){
      if(!allowed.has(cleanCode(readField(row,parsed.mapping.material_code))))continue;
      const value=readField(row,parsed.mapping.current_qty);
      const valid=typeof value==='number'?Number.isFinite(value):/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(String(value).trim());
      if(!valid||!String(readField(row,parsed.mapping.location)).trim())throw Error('El archivo contiene cantidades o ubicaciones inválidas para un código de la revisión.');
    }
    if(rows.length>20000)throw Error('La base supera 20.000 líneas agrupadas. No se modificó la revisión.');
    if(!window.confirm('Reemplazar solo la referencia WMS de '+batch.name+' por '+rows.length+' líneas agrupadas, sin modificar los conteos físicos ni los reconteos. ¿Confirmar?'))throw Error('Actualización cancelada.');
    const {data,error}=await supabase.rpc('inventory_replace_review_wms',{p_batch_id:batch.id,p_expected_updated_at:batch.updated_at,p_filename:wmsFile.name,p_rows:rows.map(stripLocal)});
    if(error)throw Error('No se confirmó el reemplazo: '+error.message+'. Conserva el archivo original y actualiza la revisión antes de reintentar.');
    if(data?.batch?.id!==batch.id||data.batch.inventory_period!==batch.inventory_period||!Array.isArray(data.rows)||data.rows.length!==rows.length)throw Error('Respuesta no verificable; actualiza la revisión antes de reintentar.');
    const saved=await saveVerifiedReviewWmsBundle(data.batch,data.rows);
    return {rows:data.rows,sync:{ok:saved,message:saved?'Base WMS confirmada de forma atómica.':'El servidor confirmó la base. La copia local tiene cambios pendientes o más recientes; actualiza sin descartar datos.'}};
  }
  if (isSupabaseConfigured) {
    const { error } = await supabase.from('review_wms_stock').delete().eq('batch_id', batchId);
    if (error) throw new Error(`review_wms_stock: ${error.message}`);
  }
  await replaceReviewWmsStock(batchId, rows);
  await saveReviewBatch({ ...batch, wms_file_name: wmsFile.name, wms_cut_at: now, sync_status: 'pending' });
  const sync = await syncReviewPendingChanges({ role: 'admin' });
  return { rows, sync };
}

function summarizeWmsForCode(rows) {
  const byLocation = new Map();
  for (const row of rows) {
    const key = `${row.warehouse || ''}::${row.location || ''}`;
    const current = byLocation.get(key) || {
      warehouse: row.warehouse || '',
      location: row.location || '',
      qty: 0,
      lots: []
    };
    current.qty += Number(row.current_qty || 0);
    current.lots.push({ batch: row.batch || 'S/L', qty: Number(row.current_qty || 0), raw_lines: row.raw_lines || 1 });
    byLocation.set(key, current);
  }
  return Array.from(byLocation.values()).sort((a, b) => String(a.location).localeCompare(String(b.location)));
}

export async function buildReviewBatchView(batchId,periodId,{historical=false,user}={}) {
  if(historical){
    const [data,bundle]=await Promise.all([readHistoricalReview(user,periodId,batchId),readHistoricalBundle(user,periodId)]);
    const byCode=new Map();
    for(const key of ['snapshots','groupCounts','foundItems'])for(const row of bundle[key]){
      if(!byCode.has(row.material_code))byCode.set(row.material_code,{snapshots:[],groupCounts:[],foundItems:[]});
      byCode.get(row.material_code)[key].push(row);
    }
    const locations=new Map(bundle.locations.map(r=>[r.id,r])),campaigns=new Map(bundle.campaigns.map(r=>[r.id,r]));
    return enrichReviewBatch(data,periodId,code=>{
      const rows=byCode.get(code)||{snapshots:[],groupCounts:[],foundItems:[]};
      const all=[...rows.snapshots,...rows.groupCounts,...rows.foundItems];
      return Promise.resolve(buildMaterialLookupFromRows({...rows,locations:[...new Set(all.map(r=>r.location_id))].map(id=>locations.get(id)).filter(Boolean),campaigns:[...new Set(all.map(r=>r.campaign_id))].map(id=>campaigns.get(id)).filter(Boolean)}));
    });
  }
  const [batch, items, wmsRows, recounts, recountLines] = await Promise.all([
    getReviewBatch(batchId),
    listReviewItems(batchId),
    listReviewWmsStock(batchId),
    listReviewRecounts(batchId),
    listReviewRecountLines(batchId)
  ]);
  if (!batch) return { batch: null, items: [], summary: emptyBatchSummary() };
  if(periodMode()&&(!periodId||batch.inventory_period!==periodId))throw Error('La revisión no corresponde al inventario seleccionado.');

  return enrichReviewBatch({batch,items,wmsRows,recounts,recountLines},periodId,code=>buildMaterialLookup(code,periodMode()?periodId:undefined));
}
async function enrichReviewBatch({batch,items,wmsRows,recounts,recountLines},periodId,lookup){
  const wmsByCode = new Map();
  for (const row of wmsRows) {
    if (!wmsByCode.has(row.material_code)) wmsByCode.set(row.material_code, []);
    wmsByCode.get(row.material_code).push(row);
  }
  const recountByItem = new Map(recounts.map((row) => [row.item_id, row]));
  const recountLinesByItem = new Map();
  for (const row of recountLines) {
    if (!recountLinesByItem.has(row.item_id)) recountLinesByItem.set(row.item_id, []);
    recountLinesByItem.get(row.item_id).push(row);
  }

  const enriched = await Promise.all(items.map(async (item) => {
    const inventory = await lookup(item.material_code);
    if(periodMode()){
      const groups=summarizeByPeriodAndUnit(inventory.rows,[{id:periodId,name:periodId}]);
      const one=groups.length===1?groups[0]:null;
      const complete=one&&!one.pending&&!one.overlaps;
      inventory.summary={...inventory.summary,system_qty:one?.system??null,physical_qty:complete?one.physical:null,difference:complete?one.difference:null};
    }
    const codeWmsRows = wmsByCode.get(item.material_code) || [];
    const wmsLocations = summarizeWmsForCode(codeWmsRows);
    const wmsTotal = wmsLocations.reduce((sum, row) => sum + Number(row.qty || 0), 0);
    const recount = recountByItem.get(item.id) || null;
    let itemRecountLines = recountLinesByItem.get(item.id) || [];

    // Compatibilidad con revisiones guardadas antes de v24: se muestran como una línea.
    if (!itemRecountLines.length && recount && (recount.verified_location || recount.recount_qty !== null)) {
      itemRecountLines = [{
        id: `legacy_${recount.id}`,
        batch_id: recount.batch_id,
        item_id: recount.item_id,
        recount_id: recount.id,
        material_code: recount.material_code,
        location: recount.verified_location || '',
        qty: recount.recount_qty,
        line_comment: '',
        legacy: true
      }];
    }

    const recountQty = itemRecountLines.length
      ? itemRecountLines.reduce((sum, row) => sum + Number(row.qty || 0), 0)
      : recount?.recount_qty;
    const currentDifference = recountQty === null || recountQty === undefined || recountQty === ''
      ? (periodMode()?null:Number(inventory.summary.physical_qty || 0) - wmsTotal)
      : Number(recountQty || 0) - wmsTotal;

    return {
      ...item,
      wms_total: wmsTotal,
      wms_locations: wmsLocations,
      wms_lot_rows: codeWmsRows,
      inventory_rows: inventory.rows,
      inventory_summary: inventory.summary,
      current_difference: currentDifference,
      recount_total: recountQty === null || recountQty === undefined || recountQty === '' ? null : Number(recountQty || 0),
      recount_lines: itemRecountLines,
      recount
    };
  }));

  const summary = enriched.reduce((acc, item) => {
    acc.codes += 1;
    acc.expected_difference += Number(item.expected_difference || 0);
    acc.expected_value += Number(item.expected_value || 0);
    acc.wms_total += Number(item.wms_total || 0);
    acc.inventory_physical += Number(item.inventory_summary?.physical_qty || 0);
    if (item.wms_locations.length) acc.with_wms += 1;
    else acc.without_wms += 1;
    if (item.recount && item.recount.result && item.recount.result !== 'pendiente') acc.reviewed += 1;
    else acc.pending += 1;
    return acc;
  }, emptyBatchSummary());

  return { batch, items: enriched, summary };
}

function emptyBatchSummary() {
  return {
    codes: 0,
    with_wms: 0,
    without_wms: 0,
    reviewed: 0,
    pending: 0,
    expected_difference: 0,
    expected_value: 0,
    wms_total: 0,
    inventory_physical: 0
  };
}

export async function saveItemRecount({ item, batch, values, user }) {
  await verifyReviewPeriod(batch);
  if(item.batch_id!==batch.id)throw Error('El material no corresponde a la revisión.');
  const now = new Date(Math.max(Date.now(),(Date.parse(item.recount?.updated_at)||0)+1)).toISOString();
  const rawLines = Array.isArray(values.lines) ? values.lines : [];
  const normalizedLines = rawLines
    .map((line, index) => ({
      index,
      location: String(line.location || '').trim().toUpperCase(),
      qty: line.qty === '' || line.qty === null || line.qty === undefined ? null : toNumber(line.qty),
      line_comment: String(line.line_comment || '').trim()
    }))
    .filter((line) => line.location || line.qty !== null || line.line_comment);

  for (const line of normalizedLines) {
    if (!line.location) throw new Error('Cada línea del reconteo debe tener una ubicación.');
    if (line.qty === null||!Number.isFinite(line.qty)||line.qty<0) throw new Error(`Ingresa la cantidad recontada para ${line.location}.`);
  }

  const recountId = item.recount?.id||`recount_${safeKey(item.id)}`;
  const recountTotal = normalizedLines.length
    ? normalizedLines.reduce((sum, line) => sum + Number(line.qty || 0), 0)
    : null;
  const verifiedLocations = normalizedLines.map((line) => line.location).join(' | ');

  const draftRecord = {
    id: recountId,
    batch_id: batch.id,
    item_id: item.id,
    material_code: item.material_code,
    recount_qty: recountTotal,
    verified_location: verifiedLocations,
    result: String(values.result || 'pendiente'),
    responsible: String(values.responsible || user?.name || user?.email || '').trim(),
    comment: String(values.comment || '').trim(),
    reviewed_at: now,
    created_by: user?.email || user?.name || 'local',
    sync_status: 'pending',
    created_at: now,
    updated_at: now
  };

  const lineRecords = normalizedLines.map((line, index) => ({
    id: `rline_${safeKey(`${item.id}::${index + 1}::${line.location}`)}`,
    batch_id: batch.id,
    item_id: item.id,
    recount_id: recountId,
    material_code: item.material_code,
    location: line.location,
    qty: line.qty,
    line_comment: line.line_comment,
    created_by: user?.email || user?.name || 'local',
    sync_status: 'pending',
    created_at: now,
    updated_at: now
  }));
  const record=periodMode()?await saveReviewRecountBundle(draftRecord,lineRecords,item.recount):await saveReviewRecount(draftRecord);
  if(!periodMode())await replaceReviewRecountLines(item.id, lineRecords);

  const sync = await syncReviewPendingChanges(user);
  return { record, lines: lineRecords, sync };
}

function stripLocal(row) {
  const { sync_status,_base_updated_at, ...clean } = row || {};
  return clean;
}

function chunkRows(rows, size = 500) {
  const chunks = [];
  for (let i = 0; i < (rows || []).length; i += size) chunks.push(rows.slice(i, i + size));
  return chunks;
}

async function upsertChunks(table, rows) {
  let total = 0;
  for (const chunk of chunkRows(rows)) {
    const { data,error } = await supabase.from(table).upsert(chunk.map(stripLocal), { onConflict: 'id' }).select('id');
    if (error) throw new Error(`${table}: ${error.message}`);
    if(periodMode()&&chunk.some(r=>!(data||[]).some(d=>d.id===r.id)))throw Error(table+': registros no confirmados. Se conservan pendientes.');
    total += chunk.length;
  }
  return total;
}

async function selectAll(table) {
  const all = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase.from(table).select('*').order('id').range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = data || [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all;
}

export async function syncReviewPendingChanges(user = null) {
  if (!isSupabaseConfigured) return { ok: false, message: 'Supabase no está configurado. La revisión quedó guardada localmente.' };
  try {
    const isAdmin = user?.role === 'admin';
    let [allBatches, allItems, allWms, recounts, pendingLines] = await Promise.all([
      isAdmin ? listPendingReviewBatches() : Promise.resolve([]),
      isAdmin ? listPendingReviewItems() : Promise.resolve([]),
      isAdmin ? listPendingReviewWmsStock() : Promise.resolve([]),
      listPendingReviewRecounts(),
      listPendingReviewRecountLines()
    ]);

    let held=0;const heldReasons=[];
    if(periodMode()){
      const [periods,local,remote]=await Promise.all([selectAll('inventory_periods'),listReviewBatches(),selectAll('review_batches')]);
      const scope=makeActiveWriteScope(periods,local,remote);
      const allowed=allBatches.filter(b=>scope.permits(b.id,{newImport:true}));
      held+=allBatches.length-allowed.length;allBatches=allowed;
      // Allow children of a new batch only after its parent is confirmed.
      await upsertChunks('review_batches',allBatches);
      for(const b of allBatches)scope.confirmImport(b);
      const filter=rows=>{const accepted=rows.filter(r=>scope.permits(r.batch_id));held+=rows.length-accepted.length;return accepted;};
      allItems=filter(allItems);allWms=filter(allWms);recounts=filter(recounts);pendingLines=filter(pendingLines);
    }
    const totals = {
      batches: periodMode()?allBatches.length:await upsertChunks('review_batches', allBatches),
      items: await upsertChunks('review_items', allItems),
      wms: await upsertChunks('review_wms_stock', allWms),
      recounts: periodMode()?0:await upsertChunks('review_recounts', recounts),
      recount_lines: 0
    };

    // Cada reconteo reemplaza el detalle remoto de su código. Así se pueden
    // agregar, editar o quitar ubicaciones sin dejar líneas antiguas.
    const affectedItemIds = Array.from(new Set([
      ...recounts.map((row) => row.item_id),
      ...pendingLines.map((row) => row.item_id)
    ].filter(Boolean)));

    for (const itemId of affectedItemIds) {
      if(periodMode()){
        const sent=recounts.find(r=>r.item_id===itemId);
        const {record,lines}=await readReviewRecountBundle(itemId);
        if(!sent||!record||sent.updated_at!==record.updated_at||!Object.hasOwn(record,'_base_updated_at')||lines.some(l=>l.batch_id!==record.batch_id||l.recount_id!==record.id||l.sync_status!=='pending')){held++;continue;}
        const {data,error}=await supabase.rpc('inventory_save_review_recount',{p_record:stripLocal(record),p_lines:lines.map(stripLocal),p_expected_updated_at:record._base_updated_at});
        if(error){held++;heldReasons.push(record.material_code+': '+error.message);continue;}
        if(Date.parse(data)!==Date.parse(record.updated_at)){held++;continue;}
        if(await acknowledgeReviewRecountBundle(record,lines)){totals.recounts++;totals.recount_lines+=lines.length;}else held++;
        continue;
      }
      const { error: deleteError } = await supabase.from('review_recount_lines').delete().eq('item_id', itemId);
      if (deleteError) throw new Error(`review_recount_lines: ${deleteError.message}`);
      const currentLines = await listReviewRecountLinesByItem(itemId);
      if(periodMode()&&currentLines.some(line=>!recounts.some(r=>r.item_id===itemId&&r.batch_id===line.batch_id)&&!pendingLines.some(r=>r.item_id===itemId&&r.batch_id===line.batch_id)))throw Error('Detalle de reconteo con asociación inconsistente.');
      totals.recount_lines += await upsertChunks('review_recount_lines', currentLines);
      await acknowledgeSyncedRows('review_recount_lines', currentLines);
    }

    await Promise.all([
      acknowledgeSyncedRows('review_batches', allBatches),
      acknowledgeSyncedRows('review_items', allItems),
      acknowledgeSyncedRows('review_wms_stock', allWms),
      periodMode()?Promise.resolve():acknowledgeSyncedRows('review_recounts', recounts)
    ]);
    return {
      ok: true,
      message: `${held?'Revisiones protegidas sin enviar: '+held+'. '+heldReasons.slice(0,3).join(' | ')+' ':''}Revisión sincronizada. Grupos: ${totals.batches}, códigos: ${totals.items}, WMS: ${totals.wms}, revisiones: ${totals.recounts}, ubicaciones recontadas: ${totals.recount_lines}.`,
      totals,held
    };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}

export async function pullReviewFromSupabase() {
  if (!isSupabaseConfigured) return { ok: false, message: 'Supabase no está configurado.' };
  try {
    const [batches, items, wms, recounts, recountLines] = await Promise.all([
      selectAll('review_batches'),
      selectAll('review_items'),
      periodMode()?Promise.resolve([]):selectAll('review_wms_stock'),
      selectAll('review_recounts'),
      selectAll('review_recount_lines')
    ]);
    if(periodMode()){
      for(const b of batches){
        const {data,error}=await supabase.rpc('inventory_read_review_wms',{p_batch_id:b.id});
        if(error||data?.batch?.id!==b.id||!Array.isArray(data.rows))throw Error(error?.message||'Base WMS no verificable');
        await saveVerifiedReviewWmsBundle(data.batch,data.rows);
        wms.push(...data.rows);
      }
    }else await saveReviewBatches(batches.map((row) => ({ ...row, sync_status: 'synced' })), { preservePending: true });
    await saveReviewItems(items.map((row) => ({ ...row, sync_status: 'synced' })), { preservePending: true });
    if(!periodMode())await saveReviewWmsStock(wms.map((row) => ({ ...row, sync_status: 'synced' })), { preservePending: true });
    if(periodMode())await saveRemoteReviewRecountBundles(recounts,recountLines);
    else{
      await saveReviewRecounts(recounts.map((row) => ({ ...row, sync_status: 'synced' })), { preservePending: true });
      await replaceRemoteReviewRecountLines(recountLines);
    }
    return { ok: true, message: `Revisiones actualizadas. Grupos: ${batches.length}, códigos: ${items.length}, líneas WMS: ${wms.length}, verificaciones: ${recounts.length}, ubicaciones recontadas: ${recountLines.length}.` };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}

export async function deleteReviewBatchEverywhere(batchId) {
  if (!batchId) return { ok: false, message: 'No se recibió el grupo de revisión.' };
  try {
    if(periodMode())await verifyReviewPeriod(await getReviewBatch(batchId));
    if (isSupabaseConfigured) {
      const { data,error } = await supabase.from('review_batches').delete().eq('id', batchId).select('id').maybeSingle();
      if (error) throw new Error(`review_batches: ${error.message}`);
      if(data?.id!==batchId)throw Error('El servidor no confirmó la eliminación de la revisión. Se conserva la copia local.');
    }
    const local = await deleteLocalReviewBatchCascade(batchId);
    return { ok: true, message: `Grupo eliminado. Códigos: ${local.items}, WMS: ${local.wms}, revisiones: ${local.recounts}.` };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}

export async function exportReviewBatchXlsx(batchId,periodId,options={}) {
  const view = options.view||await buildReviewBatchView(batchId,periodId,options);
  if (!view.batch) throw new Error('No se encontró el grupo para exportar.');

  const summaryRows = view.items.map((item) => ({
    Codigo: item.material_code,
    Descripcion: item.material_name,
    Prioridad: item.priority,
    TipoRevision: item.review_type,
    DiferenciaListado: item.expected_difference,
    PrecioUnitario: item.unit_price,
    ValorDiferencia: item.expected_value,
    WMSActual: item.wms_total,
    UbicacionesWMS: item.wms_locations.map((row) => `${row.location}: ${row.qty}`).join(' | '),
    SistemaInventario: item.inventory_summary?.system_qty ?? '',
    FisicoInventario: item.inventory_summary?.physical_qty ?? '',
    DiferenciaInventario: item.inventory_summary?.difference ?? '',
    UbicacionesConteo: item.inventory_rows.map((row) => `${row.location}: ${row.physical_qty ?? ''}`).join(' | '),
    CantidadReconteo: item.recount_total ?? '',
    DiferenciaActual: item.current_difference,
    Resultado: item.recount?.result || 'pendiente',
    UbicacionesVerificadas: item.recount_lines.map((row) => `${row.location}: ${row.qty ?? ''}`).join(' | '),
    Responsable: item.recount?.responsible || '',
    Comentario: item.recount?.comment || '',
    FechaRevision: item.recount?.reviewed_at || ''
  }));

  const wmsRows = view.items.flatMap((item) => item.wms_lot_rows.map((row) => ({
    Codigo: item.material_code,
    Descripcion: item.material_name,
    Almacen: row.warehouse,
    Ubicacion: row.location,
    Lote: row.batch,
    CantidadWMS: row.current_qty,
    UM: row.unit,
    LineasAgrupadas: row.raw_lines
  })));

  const inventoryRows = view.items.flatMap((item) => item.inventory_rows.map((row) => ({
    Codigo: item.material_code,
    Descripcion: item.material_name,
    Campaña: row.campaign_name,
    Almacen: row.warehouse,
    Zona: row.zone,
    Ubicacion: row.location,
    Grupo: countTeamLabel(row),
    Sistema: row.system_qty,
    Fisico: row.physical_qty ?? '',
    Diferencia: row.difference ?? '',
    Estado: row.status,
    Usuario: row.counted_by,
    Comentario: row.comment
  })));

  const recountRows = view.items.flatMap((item) => item.recount_lines.map((row) => ({
    Codigo: item.material_code,
    Descripcion: item.material_name,
    UbicacionVerificada: row.location,
    CantidadRecontada: row.qty,
    ComentarioLinea: row.line_comment || '',
    Resultado: item.recount?.result || 'pendiente',
    Responsable: item.recount?.responsible || '',
    ComentarioGeneral: item.recount?.comment || '',
    FechaRevision: item.recount?.reviewed_at || ''
  })));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryRows), 'Resumen');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(wmsRows), 'Detalle WMS');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(inventoryRows), 'Historial Inventario');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(recountRows), 'Detalle Reconteo');
  if(periodMode())XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['Inventario',view.batch.inventory_period],['Nota','Referencia de inventario limitada al ejercicio seleccionado. Sin totales físicos para registros incompletos o UM incompatibles.']]),'Alcance');
  XLSX.writeFile(workbook, `${periodId?periodId+'-':''}${safeKey(view.batch.name) || 'revision-diferencias'}.xlsx`);
}

export { listReviewBatches };
