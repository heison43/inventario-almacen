import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {buildInventoryAnalysisWorkbook} from '../src/lib/analysisExport.js';
test('exporta hipótesis separadas de los conteos, sin duplicar totales de casos',()=>{
 const common={campaign_id:'c',campaign_name:'Zona H02',warehouse:'H',material_code:'001',unit:'EA',sync_status:'synced'};
 const rows=[{...common,location:'L1',system_qty:10,physical_qty:7,difference:-3,status:'faltante'},{...common,location:'L2',system_qty:10,physical_qty:13,difference:3,status:'sobrante'}];
 const before=JSON.stringify(rows);
 const workbook=buildInventoryAnalysisWorkbook(rows,[{id:'c',name:'Zona H02'}],'2027-01-01T00:00:00Z');
 const restored=XLSX.read(XLSX.write(workbook,{type:'buffer',bookType:'xlsx'}),{type:'buffer'});
 assert.deepEqual(restored.SheetNames,['Indicadores','Novedades físicas','Cruces posibles','Detalle de cruces','Campañas','Alcance']);
 const cases=XLSX.utils.sheet_to_json(restored.Sheets['Cruces posibles']);
 assert.equal(cases.length,1);assert.equal(cases[0].Código,'001');assert.equal(cases[0]['Compensación potencial'],3);assert.equal(cases[0]['Saldo neto'],0);
 assert.equal(XLSX.utils.sheet_to_json(restored.Sheets['Detalle de cruces']).length,2);
 assert.equal(XLSX.utils.sheet_to_json(restored.Sheets.Indicadores)[0]['Exactitud (%)'],0);
 assert.equal(JSON.stringify(rows),before);
});
test('conserva hojas sin resultados',()=>{
 const wb=buildInventoryAnalysisWorkbook([],[]);
 assert.equal(XLSX.utils.sheet_to_json(wb.Sheets['Cruces posibles']).length,0);
 assert.equal(XLSX.utils.sheet_to_json(wb.Sheets.Indicadores)[0]['Exactitud (%)'],'Sin conteos');
});

test('el análisis conserva equipos distintos del mismo grupo sin cambiar indicadores',()=>{const base={campaign_id:'c',campaign_name:'Zona',warehouse:'H',unit:'EA',system_qty:1,physical_qty:1,difference:0,status:'ok',sync_status:'synced'};const team={snapshot_id:'v1',group_code:'grupo1',work_date:'2027-01-10',shift:'dia',members:['Ana'],observed_at:'2027-01-10T12:00:00Z',bound_at:'2027-01-10T12:00:00Z'};const rows=[{...base,material_code:'1',location:'L1',count_team:JSON.stringify(team)},{...base,material_code:'2',location:'L2',count_team:JSON.stringify({...team,snapshot_id:'v2',members:['Luis']})}];const wb=buildInventoryAnalysisWorkbook(rows);const teams=XLSX.utils.sheet_to_json(wb.Sheets['Equipos de conteo']);assert.deepEqual(teams.map(r=>r.GrupoConteo),['grupo1 — Ana','grupo1 — Luis']);assert.deepEqual(teams.map(r=>r.Registros),[1,1]);});
