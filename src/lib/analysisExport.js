import {parseCountTeam,countTeamLabel} from './countTeamRules.js';
import * as XLSX from 'xlsx';
import { summarizeInventory } from './inventoryMetrics.js';
import { findLocationDifferences } from './locationDifferences.js';

export function buildInventoryAnalysisWorkbook(rows, campaigns=[], generatedAt=new Date().toISOString()) {
  const metrics=summarizeInventory(rows);
  const candidates=findLocationDifferences(rows);
  const workbook=XLSX.utils.book_new();
  const metricRow=(name,m)=>({Almacén:name,'Registros esperados':m.expected,'Contados válidos':m.counted,'Confirmados en copia local':m.confirmed,Exactos:m.exact,'Exactitud (%)':m.accuracy===null?'Sin conteos':Number(m.accuracy.toFixed(2)),'Cobertura (%)':m.coverage===null?'Sin base':Number(m.coverage.toFixed(2)),Faltantes:m.shortages,Sobrantes:m.surpluses,Pendientes:m.pending,Inválidos:m.invalid,Encontrados:m.found,'Encontrados confirmados':m.foundConfirmed,'Novedades físicas':m.physicalIssues,Observaciones:m.observations});
  const append=(name,data,header)=>XLSX.utils.book_append_sheet(workbook,XLSX.utils.json_to_sheet(data,header?{header}:{}),name);
  append('Indicadores',[metricRow('TOTAL DE REGISTROS',metrics.total),...metrics.warehouses.map(m=>metricRow(m.warehouse,m))]);
  append('Novedades físicas',metrics.conditions.map(item=>({'Estado físico':item.condition,Registros:item.count})),['Estado físico','Registros']);
  append('Cruces posibles',candidates.map((item,index)=>({'Caso':index+1,'Campaña ID':item.campaign_id,Campaña:item.campaign_name||item.campaign_id,Almacén:item.warehouse,Código:item.material_code,Descripción:item.material_name||'',UM:item.unit,Faltante:item.missing,Sobrante:item.excess,'Compensación potencial':item.potential,'Saldo neto':item.net,'Conteos pendientes observados':item.incomplete?'Sí':'No','Clasificación':item.balanced?'Posible compensación completa':'Posible compensación parcial o datos incompletos'})),['Caso','Campaña ID','Campaña','Almacén','Código','Descripción','UM','Faltante','Sobrante','Compensación potencial','Saldo neto','Conteos pendientes observados','Clasificación']);
  append('Detalle de cruces',candidates.flatMap((item,index)=>[...item.shortages,...item.surpluses].map(r=>({'Caso':index+1,'Campaña ID':item.campaign_id,Código:item.material_code,UM:item.unit,Ubicación:r.location,'Diferencia observada':r.net}))),['Caso','Campaña ID','Código','UM','Ubicación','Diferencia observada']);
  append('Campañas',campaigns.map(c=>({'Campaña ID':c.id,Campaña:c.name,Almacén:c.warehouse,Zona:c.zone,'Corte registrado':c.cut_date||c.created_at||'','Registros disponibles':rows.filter(r=>r.campaign_id===c.id).length})),['Campaña ID','Campaña','Almacén','Zona','Corte registrado','Registros disponibles']);
  const teams=new Map();
  for(const row of rows){const t=parseCountTeam(row.count_team);if(!t)continue;const k=JSON.stringify([row.campaign_id,t.snapshot_id]);if(!teams.has(k))teams.set(k,{Campaña:row.campaign_name||row.campaign_id,GrupoConteo:countTeamLabel(row),FechaTurno:t.work_date,Turno:t.shift==='dia'?'Día':'Noche',Registros:0});teams.get(k).Registros++;}
  if(teams.size)append('Equipos de conteo',[...teams.values()]);
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['Alcance'],['Todas las campañas seleccionadas, sin filtros de la tabla.'],['Exactitud: registros esperados exactos / registros esperados contados válidos.'],['Cobertura: registros esperados contados válidos / registros esperados disponibles.'],['Encontrados separados. No se suman unidades de medida diferentes.'],['Cruces hipotéticos para revisión; no crean ajustes ni traslados.'],['No se cruzan campañas, almacenes ni UM diferentes.'],['La copia local no certifica completitud global ni sincronización de otros dispositivos.'],['Generado: '+generatedAt]]),'Alcance');
  return workbook;
}

export function exportInventoryAnalysisXlsx(rows,campaigns,fileName='analisis-inventario.xlsx'){
  XLSX.writeFile(buildInventoryAnalysisWorkbook(rows,campaigns),fileName);
}
