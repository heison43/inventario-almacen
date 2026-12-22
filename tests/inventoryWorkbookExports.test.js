import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {buildInventoryTemplateWorkbook,parseInventoryFile,autoDetectMapping,REQUIRED_FIELDS} from '../src/lib/importInventory.js';
import {buildReconciliationWorkbook} from '../src/lib/reconciliation.js';
import {indexEvidence} from '../src/lib/photoRemoteRules.js';
const fileFromWorkbook=wb=>{
 const bytes=XLSX.write(wb,{type:'array',bookType:'xlsx'});
 return {arrayBuffer:async()=>bytes};
};
test('plantilla Excel reutilizable sin registros de ejemplo y con encabezados oficiales',async()=>{
 const wb=buildInventoryTemplateWorkbook();
 const roundTrip=XLSX.read(XLSX.write(wb,{type:'array',bookType:'xlsx'}),{type:'array',cellNF:true});
 const sheet=roundTrip.Sheets.Inventario;
 const headers=REQUIRED_FIELDS.filter(f=>f.visible).map(f=>f.label);
 assert.equal(headers.length,9);
 assert.deepEqual(XLSX.utils.sheet_to_json(sheet,{header:1,range:'A1:I1'})[0],headers);
 assert.equal(sheet.A2.z,'@');
 assert.equal(sheet.I2.z,'@');
 assert.equal(headers[8],'Lote (opcional)');
 assert.equal((await parseInventoryFile(fileFromWorkbook(wb))).rows.length,0);
 XLSX.utils.sheet_add_aoa(wb.Sheets.Inventario,[['000012','Material de prueba','','EA',0,'2H01H0203','','Higabra']],{origin:'A2'});
 const parsed=await parseInventoryFile(fileFromWorkbook(wb));
 assert.equal(parsed.rows.length,1);
 assert.equal(parsed.rows[0]['Codigo de material'],'000012');
 assert.equal(parsed.rows[0]['Suma de Inventario total'],0);
 const mapping=autoDetectMapping(parsed.columns);
 for(const field of REQUIRED_FIELDS.filter(f=>f.visible))assert.equal(mapping[field.key],field.label);
 // Incomplete input is still passed to normal import validation.
 XLSX.utils.sheet_add_aoa(wb.Sheets.Inventario,[['000013']],{origin:'A3'});
 assert.equal((await parseInventoryFile(fileFromWorkbook(wb))).rows.length,2);
});
test('conciliación exporta evidencia exacta para todos los registros, incluidos encontrados y fuera de página',()=>{
 const rows=Array.from({length:55},(_,i)=>({campaign_id:'c',campaign_name:'Campaña',location_id:'l'+i,evidence_item_id:'i'+i,material_code:'0001',unit:'EA',warehouse:'H',location:'L'+i,is_found:i===54,physical_qty:i===0?0:null,system_qty:5,difference:i===0?-5:null,status:i===0?'faltante':'pendiente'}));
 const photos=[{...rows[0],item_id:'i0',id:'p0'},{...rows[54],item_id:'i54',id:'p54'},{...rows[1],item_id:'i1',id:'wrong',unit:'KG'}];
 const wb=buildReconciliationWorkbook(rows,indexEvidence(rows,photos));
 const sheet=wb.Sheets.Conciliacion;
 const values=XLSX.utils.sheet_to_json(sheet,{defval:''});
 assert.equal(values.length,55);
 assert.equal(Object.keys(values[0]).length,21);
 assert.equal(Object.keys(values[0]).at(-1),'Evidencia fotográfica');
 assert.equal(values[0]['Evidencia fotográfica'],'Sí');
 assert.equal(values[1]['Evidencia fotográfica'],'No');
 assert.equal(values[54]['Evidencia fotográfica'],'Sí');
 assert.equal(values[0].CantidadFisica,0);
 assert.equal(values[1].CantidadFisica,'');
 assert.equal(values[0].Diferencia,-5);
 assert.equal(values[1].Diferencia,'');
 const unavailable=XLSX.utils.sheet_to_json(buildReconciliationWorkbook(rows).Sheets.Conciliacion);
 assert.ok(unavailable.every(row=>row['Evidencia fotográfica']==='No verificada'));
 const missing=XLSX.utils.sheet_to_json(buildReconciliationWorkbook(rows,new Map()).Sheets.Conciliacion);
 assert.ok(missing.every(row=>row['Evidencia fotográfica']==='No verificada'));
});

test('GrupoConteo incluye equipo histórico de cada conteo sin nuevas columnas ni atribución retrospectiva',()=>{
 const snapshot={snapshot_id:'fixture',group_code:'grupo1',work_date:'2027-01-10',shift:'dia',members:['Ana','Luis'],observed_at:'2027-01-10T15:00:00Z',bound_at:'2027-01-10T15:00:00Z'};
 const wb=buildReconciliationWorkbook([{material_code:'001',assigned_group:'grupo1',count_team:JSON.stringify(snapshot)},{material_code:'002',assigned_group:'grupo1',count_team:JSON.stringify({...snapshot,snapshot_id:'fixture2',members:['Marta']})},{material_code:'003',assigned_group:'grupo11'}]);
 const rows=XLSX.utils.sheet_to_json(XLSX.read(XLSX.write(wb,{type:'array',bookType:'xlsx'}),{type:'array'}).Sheets.Conciliacion,{defval:''});
 assert.deepEqual(rows.map(r=>r.GrupoConteo),['grupo1 — Ana; Luis','grupo1 — Marta','grupo11']);
 assert.equal(Object.keys(rows[0]).length,21);
});

test('Excel con integrantes conserva visibles las 21 columnas y todos los valores originales',()=>{
 const snapshot={snapshot_id:'fixture',group_code:'grupo1',work_date:'2027-01-10',shift:'dia',members:['Ana','Luis'],observed_at:'2027-01-10T15:00:00Z',bound_at:'2027-01-10T15:00:00Z'};
 const row={campaign_id:'c',campaign_name:'Zona',location_id:'l',material_code:'001',material_name:'Material',material_name_cn:'材料',unit:'EA',system_qty:5,location:'L01',department:'Planta',warehouse:'H001',physical_qty:4,difference:-1,status:'faltante',counted_by:'contador',assigned_group:'grupo1',counted_at:snapshot.bound_at,material_condition:'buen_estado',condition_qty:0,comment:'Observación',reference_unit_price:7};
 const roundtrip=rows=>XLSX.read(XLSX.write(buildReconciliationWorkbook(rows),{type:'array',bookType:'xlsx'}),{type:'array',cellStyles:true}).Sheets.Conciliacion;
 const original=roundtrip([row]),updated=roundtrip([{...row,count_team:JSON.stringify(snapshot)}]);
 const oldValues=XLSX.utils.sheet_to_json(original,{header:1,defval:''});
 const newValues=XLSX.utils.sheet_to_json(updated,{header:1,defval:''});
 assert.equal(updated['!ref'],'A1:U2');
 assert.equal(newValues[0].length,21);
 assert.deepEqual(newValues[0],oldValues[0]);
 assert.equal(newValues[1][13],'grupo1 — Ana; Luis');
 assert.deepEqual(newValues[1].map((v,i)=>i===13?oldValues[1][i]:v),oldValues[1]);
 const columns=updated['!cols']||[];
 for(let i=0;i<21;i++){
  const col=columns[i];
  if(col){assert.notEqual(col.hidden,true,'Columna oculta '+i);for(const prop of ['width','wch','wpx'])if(col[prop]!=null)assert.ok(col[prop]>0,'Ancho inválido '+i+' '+prop);}
 }
 assert.ok(columns[13]?.width>0||columns[13]?.wch>0,'GrupoConteo debe tener ancho legible');
 // The period report inserts one column before the original sheet.
 const shifted=XLSX.utils.aoa_to_sheet(newValues.map((r,i)=>[i?'2027':'Periodo',...r]));
 shifted['!cols']=[{wch:18},...(buildReconciliationWorkbook([{...row,count_team:JSON.stringify(snapshot)}]).Sheets.Conciliacion['!cols']||[])];
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,shifted,'Conciliacion');
 const period=XLSX.read(XLSX.write(wb,{type:'array',bookType:'xlsx'}),{type:'array',cellStyles:true}).Sheets.Conciliacion;
 assert.equal(period['!ref'],'A1:V2');
 for(const col of period['!cols']||[])if(col){assert.notEqual(col.hidden,true);if(col.width!=null)assert.ok(col.width>0);}
});
