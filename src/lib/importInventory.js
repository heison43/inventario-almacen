import * as XLSX from 'xlsx';
import { buildSnapshotKey, deriveZoneFromLocation, normalizeText, toNumber, uid } from './utils.js';
import { saveCampaignBundleLocal } from './db.js';
import { parseInventoryQuantity, snapshotIdentity } from './importIntegrity.js';

export const REQUIRED_FIELDS = [
  { key: 'material_code', label: 'Codigo de material', required: true, visible: true, help: 'Columna real de la plantilla: Codigo de material.' },
  { key: 'material_name', label: 'Descripción del Articulo', required: true, visible: true, help: 'Columna real de la plantilla: Descripción del Articulo.' },
  { key: 'material_name_cn', label: 'Descripcion en Chino', required: false, visible: true, help: 'Columna real de la plantilla: Descripcion en Chino.' },
  { key: 'unit', label: 'UM', required: false, visible: true, help: 'Columna real de la plantilla: UM.' },
  { key: 'system_qty', label: 'Suma de Inventario total', required: true, visible: true, help: 'Columna real de la plantilla: Suma de Inventario total.' },
  { key: 'location', label: 'Ubicación', required: true, visible: true, help: 'Columna real de la plantilla: Ubicación. De aquí se calcula la zona: 2H01H0203 → 2H01H02.' },
  { key: 'department', label: 'Departamento Solicitante', required: false, visible: true, help: 'Columna real de la plantilla: Departamento Solicitante.' },
  { key: 'warehouse', label: 'Almacen', required: false, visible: true, help: 'Columna real de la plantilla: Almacen. Si no se selecciona, usa el almacén por defecto.' },
  { key: 'batch', label: 'Lote (opcional)', required: false, visible: true, help: 'Conserva el lote para consultar el detalle durante el conteo. Si se deja vacío o no se incluye, el sistema usará S/L.' },
  { key: 'purchase_order', label: 'Orden compra / doc. SAP', required: false, visible: false },
  { key: 'unit_price', label: 'Precio unitario', required: false, visible: false },
  { key: 'total_value', label: 'Valor total', required: false, visible: false }
];

// Plantilla sin materiales de ejemplo; sus encabezados salen del mismo
// catálogo de campos que utiliza el importador.
export function buildInventoryTemplateWorkbook(){
 const headers=REQUIRED_FIELDS.filter(field=>field.visible).map(field=>field.label);
 const sheet=XLSX.utils.aoa_to_sheet([headers]);
 sheet['!cols']=[23,42,34,12,24,25,33,20,24].map(wch=>({wch}));
 // Reserve formatted text cells for identifier columns. Empty stub cells
 // must not be interpreted as inventory records by the importer.
 for(let r=2;r<=1001;r++){
  for(const col of ['A','D','F','G','H','I'])sheet[col+r]={t:'s',v:'',z:'@'};
 }
 sheet['!ref']='A1:I1001';
 const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,sheet,'Inventario');
 return wb;
}

export function downloadInventoryTemplate(){
 XLSX.writeFile(buildInventoryTemplateWorkbook(),'plantilla_inventario.xlsx',{compression:true});
}

const aliases = {
  warehouse: [
    'almacen',
    'almacén',
    'almacen de logica erp',
    'almacén de lógica erp',
    'nombre de almacen',
    'nombre de almacén',
    'almacen',
    'almacén',
    'bodega',
    'deposito'
  ],
  location: [
    'ubicacion',
    'ubicación',
    'codigo de la ubicacion de almacen',
    'código de la ubicación de almacén',
    'codigo ubicacion almacen',
    'ubicacion de almacen',
    'ubicación de almacén',
    'ubicacion',
    'ubicación'
  ],
  material_code: [
    'codigo de material',
    'código de material',
    'codigo material',
    'código material',
    'material',
    'sku'
  ],
  material_name: [
    'descripcion del articulo',
    'descripción del artículo',
    'descripcion del artículo',
    'descripción del articulo',
    'nombre de material',
    'nombre material',
    'descripcion',
    'descripción',
    'texto breve material',
    'texto breve de material',
    'denominacion'
  ],
  material_name_cn: [
    'descripcion en chino',
    'descripción en chino',
    'descripcion chino',
    'descripción chino',
    'chino',
    'descripcion china',
    'descripción china'
  ],
  unit: [
    'unidad de embalaje',
    'unidad de medida',
    'unidad medida',
    'unidad',
    'um',
    'umb',
    'und'
  ],
  batch: [
    'lote (opcional)',
    'no. de lote',
    'nro lote',
    'numero de lote',
    'número de lote',
    'lote',
    'batch'
  ],
  system_qty: [
    'suma de inventario total',
    'inventario total',
    'cantidad de unidad de contabilidad',
    'cantidad sistema',
    'cantidad',
    'stock libre',
    'stock',
    'libre utilizacion',
    'libre utilización',
    'existencia'
  ],
  department: [
    'departamento solicitante',
    'solicitante',
    'solicitado por',
    'usuario solicitante',
    'nombre solicitante',
    'departamento de solicitud',
    'departamento solicitante',
    'area solicitante',
    'área solicitante',
    'departamento'
  ],
  purchase_order: [
    'no. de doc. cliente (sap)',
    'no. de pedido de compra de referencia',
    'orden de compra',
    'orden compra',
    'oc',
    'pedido de compra'
  ],
  unit_price: [
    'precio unitario de costos sin incluir impuestos',
    'precio uni. sin impuestos de recepcion',
    'precio uni. sin impuestos de recepción',
    'precio unitario sin impuestos compartido',
    'precio unitario',
    'valor unitario',
    'precio und'
  ],
  total_value: [
    'monto total sin incluir impuestos',
    'importe total incluido el impuesto',
    'monto total',
    'valor total',
    'importe',
    'valor inventario'
  ]
};

export async function parseInventoryFile(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  // Ignore fully empty formatted rows, not partial or invalid material records.
  const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' }).filter(row=>Object.values(row).some(value=>value!==''&&value!=null));
  const columns = rows.length ? Object.keys(rows[0]) : [];
  return { rows, columns, sheetName: workbook.SheetNames[0] };
}

export function autoDetectMapping(columns) {
  const normalizedColumns = columns.map((column) => ({ original: column, normalized: normalizeText(column) }));
  const mapping = {};

  for (const field of REQUIRED_FIELDS) {
    const candidates = aliases[field.key] || [];
    let found = null;

    // Primero busca coincidencias exactas para evitar confundir columnas como
    // “Código de la ubicación de almacén” con “Almacén”.
    for (const alias of candidates) {
      const normalizedAlias = normalizeText(alias);
      found = normalizedColumns.find((column) => column.normalized === normalizedAlias);
      if (found) break;
    }

    // Si no encuentra exacto, permite coincidencia parcial solo con alias largos.
    if (!found) {
      for (const alias of candidates) {
        const normalizedAlias = normalizeText(alias);
        if (normalizedAlias.length < 8) continue;
        found = normalizedColumns.find((column) => column.normalized.includes(normalizedAlias));
        if (found) break;
      }
    }

    mapping[field.key] = found?.original || '';
  }

  return mapping;
}

function value(row, columnName) {
  if (!columnName) return '';
  return row[columnName] ?? '';
}

export async function createCampaignFromRows({
  campaignName,
  defaultWarehouse,
  defaultZone,
  rows,
  mapping,
  createdBy,
  filterByDefaultZone = true,
  cutDate = null,
  blindCount = false,
  inventoryPeriod = null,
  requireInventoryPeriod = false
}) {
  if(requireInventoryPeriod&&(!inventoryPeriod||typeof inventoryPeriod!=='string'||!inventoryPeriod.trim()))throw Error('Selecciona un inventario activo antes de importar.');
  const campaignId = uid('camp');
  const now = new Date().toISOString();
  // El usuario puede digitar una zona real (2H01H02) o una ubicación completa
  // (2H01H0203). En ambos casos normalizamos la zona operativa.
  const campaignZone = deriveZoneFromLocation(defaultZone || '', defaultZone || '');
  const campaign = {
    id: campaignId,
    name: campaignName,
    warehouse: defaultWarehouse,
    zone: campaignZone,
    status: 'activa',
    ...(inventoryPeriod?{inventory_period:inventoryPeriod}:{}),
    cut_date: cutDate || now,
    ...(blindCount === true ? {blind_count:true} : {}),
    created_by: createdBy?.email || createdBy?.name || 'local',
    created_at: now,
    updated_at: now
  };

  const locationMap = new Map();
  const snapshotMap = new Map();

  let excludedRows = 0;
  let includedRows = 0;
  for (const [index,row] of rows.entries()) {
    const rowNumber=index+1;
    const location = String(value(row, mapping.location) || '').trim().toUpperCase();
    const warehouse = String(value(row, mapping.warehouse) || defaultWarehouse || '').trim();
    const zone = deriveZoneFromLocation(location, defaultZone || campaignZone);
    const selectedZone = deriveZoneFromLocation(defaultZone || campaignZone || '', campaignZone);
    if (!location) throw new Error('Registro '+rowNumber+': ubicación vacía. Corrige el archivo antes de importar.');
    if (filterByDefaultZone && selectedZone && zone !== selectedZone) { excludedRows++; continue; }
    const materialCode = String(value(row, mapping.material_code) || '').trim();
    const materialName = String(value(row, mapping.material_name) || '').trim();
    const materialNameCn = String(value(row, mapping.material_name_cn) || '').trim();
    const batch = String(value(row, mapping.batch) || 'S/L').trim() || 'S/L';
    const unit = String(value(row, mapping.unit) || '').trim();
    if (!materialCode) throw new Error('Registro '+rowNumber+': código de material vacío.');
    let systemQty;
    try { systemQty = parseInventoryQuantity(value(row,mapping.system_qty)); }
    catch(error) { throw new Error('Registro '+rowNumber+' ('+materialCode+'): '+error.message); }
    includedRows++;

    const locationKey = [campaignId, warehouse, zone, location].join('::');
    if (!locationMap.has(locationKey)) {
      locationMap.set(locationKey, {
        id: uid('loc'),
        campaign_id: campaignId,
        warehouse,
        zone,
        location,
        location_key: locationKey,
        assigned_to: null,
        assigned_group: null,
        status: 'pendiente',
        created_at: now,
        updated_at: now
      });
    }

    const locationRecord = locationMap.get(locationKey);
    const keyPayload = {
      campaign_id: campaignId,
      warehouse,
      zone,
      location,
      material_code: materialCode,
      batch
    };
    const snapshotKey = snapshotIdentity(buildSnapshotKey(keyPayload),unit);
    const previous = snapshotMap.get(snapshotKey);

    if (previous) {
      previous.system_qty += systemQty;
      previous.total_value += toNumber(value(row, mapping.total_value));
      previous.raw_lines += 1;
      if (!previous.material_name_cn && materialNameCn) previous.material_name_cn = materialNameCn;
    } else {
      snapshotMap.set(snapshotKey, {
        id: snapshotKey,
        campaign_id: campaignId,
        location_id: locationRecord.id,
        warehouse,
        zone,
        location,
        material_code: materialCode,
        material_name: materialName,
        material_name_cn: materialNameCn,
        unit,
        batch,
        system_qty: systemQty,
        department: String(value(row, mapping.department) || '').trim(),
        purchase_order: String(value(row, mapping.purchase_order) || '').trim(),
        unit_price: toNumber(value(row, mapping.unit_price)),
        total_value: toNumber(value(row, mapping.total_value)),
        raw_lines: 1,
        created_at: now
      });
    }
  }

  const locations = Array.from(locationMap.values()).sort((a, b) => a.location.localeCompare(b.location));
  const snapshotItems = Array.from(snapshotMap.values()).sort((a, b) =>
    `${a.location}-${a.material_code}-${a.batch}`.localeCompare(`${b.location}-${b.material_code}-${b.batch}`)
  );

  if (!locations.length || !snapshotItems.length) {
    throw new Error('No se encontraron ubicaciones para la zona indicada. Revisa la zona a contar o desactiva el filtro por zona si el archivo contiene varias zonas.');
  }

  const zones = Array.from(new Set(locations.map((location) => location.zone).filter(Boolean))).sort();
  campaign.zone = zones.length === 1 ? zones[0] : (campaignZone || 'varias');

  const bundle = await saveCampaignBundleLocal({ campaign, locations, snapshotItems });
  return { ...bundle, zones, includedRows, excludedRows };
}
