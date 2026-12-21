import {countTeamGroup,countTeamLabel,parseCountTeam} from './countTeamRules.js';
import * as XLSX from 'xlsx';
import { evidenceExportStatus } from './photoRemoteRules.js';
import {
  buildGroupCountId,
  findFoundItemsByMaterialCode,
  findGroupCountsByMaterialCode,
  findSnapshotByMaterialCode,
  getCampaignsByIds,
  getLocationsByIds,
  listFoundItemsByCampaign,
  listGroupCountsByCampaign,
  listLocations,
  listSnapshotByCampaign
} from './db.js';
import { formatNumber, getStatusFromDifference } from './utils.js';

function buildGroupedSnapshot(snapshots) {
  const map = new Map();

  for (const item of snapshots) {
    const key = buildGroupCountId({
      campaign_id: item.campaign_id,
      location_id: item.location_id,
      warehouse: item.warehouse,
      zone: item.zone,
      location: item.location,
      material_code: item.material_code,
      unit: item.unit
    });

    if (!map.has(key)) {
      map.set(key, {
        id: key,
        campaign_id: item.campaign_id,
        location_id: item.location_id,
        warehouse: item.warehouse,
        zone: item.zone,
        location: item.location,
        material_code: item.material_code,
        material_name: item.material_name,
        material_name_cn: item.material_name_cn || '',
        unit: item.unit,
        batch: '',
        lot_detail: [],
        system_qty: 0,
        raw_lines: 0,
        department: item.department,
        purchase_order: item.purchase_order,
        unit_price: Number(item.unit_price || 0),
        total_value: 0
      });
    }

    const group = map.get(key);
    group.system_qty += Number(item.system_qty || 0);
    group.raw_lines += Number(item.raw_lines || 1);
    group.total_value += Number(item.total_value || 0);
    group.lot_detail.push(`${item.batch || 'S/L'}: ${formatNumber(item.system_qty)}`);
  }

  return Array.from(map.values()).map((group) => ({
    ...group,
    batch: group.lot_detail.join(' | ')
  }));
}



export async function buildMaterialLookup(materialCode,periodId) {
  const code = String(materialCode || '').trim();
  if (!code) {
    return {
      rows: [],
      summary: { matches: 0, locations: 0, system_qty: 0, physical_qty: 0, difference: 0, found: 0 }
    };
  }

  const [snapshots, groupCounts, foundItems] = await Promise.all([
    findSnapshotByMaterialCode(code),
    findGroupCountsByMaterialCode(code),
    findFoundItemsByMaterialCode(code)
  ]);

  const locationIds = new Set();
  const campaignIds = new Set();
  [...snapshots, ...groupCounts, ...foundItems].forEach((row) => {
    if (row?.location_id) locationIds.add(row.location_id);
    if (row?.campaign_id) campaignIds.add(row.campaign_id);
  });

  const [locations, campaigns] = await Promise.all([
    getLocationsByIds(Array.from(locationIds)),
    getCampaignsByIds(Array.from(campaignIds))
  ]);

  const allowed=new Set(campaigns.filter(c=>periodId===undefined||Boolean(periodId)&&c.inventory_period===periodId).map(c=>c.id));
  const scope=rows=>periodId===undefined?rows:rows.filter(r=>allowed.has(r.campaign_id));
  return buildMaterialLookupFromRows({snapshots:scope(snapshots),groupCounts:scope(groupCounts),foundItems:scope(foundItems),locations,campaigns});
}

// Read-only reconciliation reused for historical queries without modifying IndexedDB.
export function buildMaterialLookupFromRows({snapshots,groupCounts,foundItems,locations,campaigns}) {
  const countMap = new Map(groupCounts.map((count) => [count.id, count]));
  const locationMap = new Map(locations.map((location) => [location.id, location]));
  const campaignMap = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  const groupedSnapshot = buildGroupedSnapshot(snapshots);

  const rows = groupedSnapshot.map((item) => {
    const count = countMap.get(item.id);
    const physicalQty = count?.physical_qty;
    const difference = physicalQty === null || physicalQty === undefined || physicalQty === ''
      ? null
      : Number(physicalQty) - Number(item.system_qty ?? 0);
    const location = locationMap.get(item.location_id);
    const campaign = campaignMap.get(item.campaign_id);

    return {
      campaign_id: item.campaign_id,
      evidence_item_id:item.id,location_id:item.location_id,is_found:false,
      campaign_name: campaign?.name || item.campaign_id,
      inventory_period: campaign?.inventory_period || null,
      warehouse: item.warehouse,
      zone: item.zone,
      location: item.location,
      material_code: item.material_code,
      material_name: item.material_name,
      material_name_cn: item.material_name_cn || '',
      unit: item.unit,
      batch: item.batch,
      system_qty: item.system_qty,
      physical_qty: physicalQty,
      difference,
      status: getStatusFromDifference(physicalQty, item.system_qty),
      counted_by: count?.counted_by || '',
      counted_at: count?.counted_at || '',
      assigned_group: countTeamGroup(count,location?.assigned_group),
      count_team: count?.count_team??null,
      material_condition: count?.material_condition || 'buen_estado',
      condition_qty: count?.condition_qty ?? 0,
      comment: count?.comment || '',
      raw_lines: item.raw_lines,
      department: item.department,
      purchase_order: item.purchase_order,
      unit_price: Number(item.unit_price || 0),
      total_value: item.total_value,
      difference_value: difference === null ? null : difference * Number(item.unit_price || 0)
    };
  });

  for (const found of foundItems) {
    const location = locationMap.get(found.location_id);
    const campaign = campaignMap.get(found.campaign_id);
    rows.push({
      campaign_id: found.campaign_id,
      evidence_item_id:found.id,location_id:found.location_id,is_found:true,
      campaign_name: campaign?.name || found.campaign_id,
      inventory_period: campaign?.inventory_period || null,
      warehouse: found.warehouse,
      zone: found.zone,
      location: found.location,
      material_code: found.material_code,
      material_name: found.material_name,
      material_name_cn: found.material_name_cn || '',
      unit: found.unit,
      batch: found.batch || 'S/L',
      system_qty: 0,
      physical_qty: found.physical_qty,
      difference: Number(found.physical_qty || 0),
      status: 'encontrado',
      counted_by: found.registered_by || '',
      counted_at: parseCountTeam(found.count_team)?.observed_at || found.created_at || '',
      assigned_group: countTeamGroup(found,location?.assigned_group),
      count_team: found.count_team??null,
      material_condition: found.material_condition || 'buen_estado',
      condition_qty: found.condition_qty ?? 0,
      comment: found.comment || '',
      raw_lines: 0,
      department: '',
      purchase_order: '',
      reference_unit_price:found.reference_unit_price??null,
      unit_price: 0,
      total_value: 0,
      difference_value: 0
    });
  }

  rows.sort((a, b) => {
    const campaignCompare = String(a.campaign_name || '').localeCompare(String(b.campaign_name || ''));
    if (campaignCompare !== 0) return campaignCompare;
    return String(a.location || '').localeCompare(String(b.location || ''));
  });

  const summary = rows.reduce((acc, row) => {
    acc.matches += 1;
    acc.system_qty += Number(row.system_qty || 0);
    acc.physical_qty += Number(row.physical_qty || 0);
    acc.difference += Number(row.difference || 0);
    if (row.status === 'encontrado') acc.found += 1;
    acc.locationSet.add(`${row.campaign_id}::${row.location}`);
    return acc;
  }, {
    matches: 0,
    locations: 0,
    system_qty: 0,
    physical_qty: 0,
    difference: 0,
    found: 0,
    locationSet: new Set()
  });

  summary.locations = summary.locationSet.size;
  delete summary.locationSet;

  return { rows, summary };
}

export async function buildReconciliation(campaignId) {
  const [snapshots, groupCounts, foundItems, locations] = await Promise.all([
    listSnapshotByCampaign(campaignId),
    listGroupCountsByCampaign(campaignId),
    listFoundItemsByCampaign(campaignId),
    listLocations(campaignId)
  ]);
  return buildReconciliationFromRows({snapshots,groupCounts,foundItems,locations});
}

export function buildReconciliationFromRows({snapshots,groupCounts,foundItems,locations}) {
  const countMap = new Map(groupCounts.map((count) => [count.id, count]));
  const locationMap = new Map(locations.map((location) => [location.id, location]));
  const groupedSnapshot = buildGroupedSnapshot(snapshots);

  const rows = groupedSnapshot.map((item) => {
    const count = countMap.get(item.id);
    const physicalQty = count?.physical_qty;
    const difference = physicalQty === null || physicalQty === undefined || physicalQty === ''
      ? null
      : Number(physicalQty) - Number(item.system_qty ?? 0);
    const status = getStatusFromDifference(physicalQty, item.system_qty);
    const averageUnitPrice = Number(item.system_qty || 0) === 0 ? Number(item.unit_price || 0) : Number(item.total_value || 0) / Number(item.system_qty || 1);
    return {
      evidence_item_id:item.id, location_id:item.location_id, is_found:false,
      warehouse: item.warehouse,
      zone: item.zone,
      location: item.location,
      material_code: item.material_code,
      material_name: item.material_name,
      material_name_cn: item.material_name_cn || '',
      unit: item.unit,
      batch: item.batch,
      system_qty: item.system_qty,
      physical_qty: physicalQty,
      sync_status: count?.sync_status || null,
      difference,
      status,
      counted_by: count?.counted_by || '',
      counted_at: count?.counted_at || '',
      assigned_group: countTeamGroup(count,locationMap.get(item.location_id)?.assigned_group),
      count_team:count?.count_team??null,
      material_condition: count?.material_condition || 'buen_estado',
      condition_qty: count?.condition_qty ?? 0,
      comment: count?.comment || '',
      raw_lines: item.raw_lines,
      department: item.department,
      purchase_order: item.purchase_order,
      unit_price: averageUnitPrice,
      total_value: item.total_value,
      difference_value: difference === null ? null : difference * averageUnitPrice
    };
  });

  for (const found of foundItems) {
    rows.push({
      evidence_item_id:found.id, location_id:found.location_id, is_found:true,
      warehouse: found.warehouse,
      zone: found.zone,
      location: found.location,
      material_code: found.material_code,
      material_name: found.material_name,
      material_name_cn: found.material_name_cn || '',
      unit: found.unit,
      batch: found.batch || 'S/L',
      system_qty: 0,
      physical_qty: found.physical_qty,
      sync_status: found.sync_status || null,
      difference: found.physical_qty,
      status: 'encontrado',
      counted_by: found.registered_by || '',
      counted_at: parseCountTeam(found.count_team)?.observed_at || found.created_at || '',
      assigned_group: countTeamGroup(found,locationMap.get(found.location_id)?.assigned_group),
      count_team:found.count_team??null,
      material_condition: found.material_condition || 'buen_estado',
      condition_qty: found.condition_qty ?? 0,
      comment: found.comment || '',
      raw_lines: 0,
      department: '',
      purchase_order: '',
      reference_unit_price:found.reference_unit_price??null,
      unit_price: 0,
      total_value: 0,
      difference_value: 0
    });
  }

  const summary = rows.reduce(
    (acc, row) => {
      acc.total += 1;
      acc[row.status] = (acc[row.status] || 0) + 1;
      if (row.status !== 'ok' && row.status !== 'pendiente') acc.withDifferences += 1;
      return acc;
    },
    { total: 0, ok: 0, faltante: 0, sobrante: 0, pendiente: 0, encontrado: 0, withDifferences: 0 }
  );

  return { rows, summary };
}

function splitDateTime(value) {
  if (!value) return { fecha: '', hora: '' };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { fecha: '', hora: '' };
  return {
    fecha: date.toLocaleDateString('es-CO'),
    hora: date.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  };
}

export function buildReconciliationWorkbook(rows, evidenceIndex = null) {
  const labels = {
    buen_estado: 'Buen estado',
    mal_estado: 'Mal estado',
    vencido: 'Vencido',
    averiado: 'Averiado',
    oxidado: 'Oxidado',
    sin_identificar: 'Sin identificar',
    otro: 'Otro'
  };

  const exportRows = rows.map((row) => {
    const { fecha, hora } = splitDateTime(row.counted_at);
    return {
      Campaña: row.campaign_name || '',
      'Codigo de material': row.material_code,
      'Descripción del Articulo': row.material_name,
      'Descripcion en Chino': row.material_name_cn || '',
      UM: row.unit,
      'Suma de Inventario total': row.system_qty ?? '',
      'Ubicación': row.location,
      'Departamento Solicitante': row.department || '',
      Almacen: row.warehouse,
      CantidadFisica: row.physical_qty ?? '',
      Diferencia: row.difference ?? '',
      Estado: row.status,
      UsuarioConteo: row.counted_by || '',
      GrupoConteo: countTeamLabel(row),
      FechaConteo: fecha,
      HoraConteo: hora,
      EstadoFisico: labels[row.material_condition] || labels.buen_estado,
      CantidadEstadoFisico: row.condition_qty ?? '',
      Comentario: row.comment || '',
      'Precio unitario de referencia (nuevo)':row.reference_unit_price??'',
      'Evidencia fotográfica': evidenceExportStatus(row,evidenceIndex)
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(exportRows);
  // Do not emit empty column definitions: XLSX can serialize them with zero width.
  // Keep the original default widths for every column except GrupoConteo.
  if(rows.some(r=>parseCountTeam(r.count_team))){worksheet['!cols']=[];worksheet['!cols'][13]={wch:65};}
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Conciliacion');
  return workbook;
}

export function exportReconciliationXlsx(rows, fileName = 'conciliacion-inventario.xlsx', evidenceIndex = null) {
  XLSX.writeFile(buildReconciliationWorkbook(rows,evidenceIndex),fileName);
}

export function exportLocalBackup(rows, fileName = 'respaldo-conteo-local.xlsx') {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'RespaldoLocal');
  XLSX.writeFile(workbook, fileName);
}

export { formatNumber };
