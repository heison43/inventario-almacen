import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {buildInventoryTemplateWorkbook,autoDetectMapping,parseInventoryFile,createCampaignFromRows,REQUIRED_FIELDS} from '../src/lib/importInventory.js';

const rows=[
 ['3010013647','Manguera','软管','M',50,'2H01I0201','','Higabra','261212-004'],
 ['3010013647','Manguera','软管','M',300,'2H01I0201','','Higabra','261212-005'],
 ['3010013647','Manguera','软管','M',300,'2H01I0201','','Higabra','261212-005'],
 ['3010013647','Manguera','软管','M',750,'2H01I0204','','Higabra','261217-015']
];
async function parseWorkbook(wb){
 const bytes=XLSX.write(wb,{type:'array',bookType:'xlsx'});
 return parseInventoryFile({arrayBuffer:async()=>bytes});
}
async function importRows(parsed){
 const mapping=autoDetectMapping(parsed.columns);
 return createCampaignFromRows({campaignName:'Fixture lote opcional',defaultWarehouse:'Higabra',defaultZone:'2H01I02',rows:parsed.rows,mapping});
}
test('plantilla nueva mantiene ocho encabezados originales, lote opcional como noveno y celdas texto',async()=>{
 const wb=buildInventoryTemplateWorkbook();
 const s=wb.Sheets.Inventario;
 assert.equal(s['!ref'],'A1:I1001');
 assert.deepEqual(XLSX.utils.sheet_to_json(s,{header:1})[0],['Codigo de material','Descripción del Articulo','Descripcion en Chino','UM','Suma de Inventario total','Ubicación','Departamento Solicitante','Almacen','Lote (opcional)']);
 assert.equal(s.I2.z,'@');
 assert.equal(REQUIRED_FIELDS.find(f=>f.key==='batch').required,false);
 assert.equal((await parseWorkbook(wb)).rows.length,0);
 assert.equal(autoDetectMapping(['Lote (opcional)']).batch,'Lote (opcional)');
 assert.equal(autoDetectMapping(['No. de lote']).batch,'No. de lote');
 assert.equal(autoDetectMapping(['Lote']).batch,'Lote');
});
test('importación real de plantilla con lotes conserva 1400 m y agrupa por lote',async()=>{
 const wb=buildInventoryTemplateWorkbook();
 XLSX.utils.sheet_add_aoa(wb.Sheets.Inventario,rows,{origin:'A2'});
 const parsed=await parseWorkbook(wb);
 assert.equal(parsed.rows.length,4);
 const result=await importRows(parsed);
 assert.deepEqual(result.snapshotItems.map(r=>[r.location,r.batch,r.system_qty,r.raw_lines]),[
 ['2H01I0201','261212-004',50,1],['2H01I0201','261212-005',600,2],['2H01I0204','261217-015',750,1]
 ]);
 assert.equal(result.snapshotItems.reduce((s,r)=>s+r.system_qty,0),1400);
});
test('plantilla sin lote, vacía o anterior mantiene cantidades por ubicación',async()=>{
 for(const legacy of [false,true]){
  const wb=buildInventoryTemplateWorkbook();
  const s=wb.Sheets.Inventario;
  const headers=XLSX.utils.sheet_to_json(s,{header:1})[0];
  if(legacy)wb.Sheets.Inventario=XLSX.utils.aoa_to_sheet([headers.slice(0,8),...rows.map(r=>r.slice(0,8))]);
  else XLSX.utils.sheet_add_aoa(s,rows.map(r=>[...r.slice(0,8),'']),{origin:'A2'});
  const result=await importRows(await parseWorkbook(wb));
  assert.deepEqual(result.snapshotItems.map(r=>[r.location,r.batch,r.system_qty]),[['2H01I0201','S/L',650],['2H01I0204','S/L',750]]);
 }
});
