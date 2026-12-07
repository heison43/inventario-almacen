import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeInventory} from '../src/lib/inventoryMetrics.js';
const base={warehouse:'H',system_qty:10,physical_qty:10,sync_status:'synced',status:'ok'};
test('exactitud no incluye pendientes, encontrados ni cantidades inválidas',()=>{
 const r=summarizeInventory([base,{...base,physical_qty:7},{...base,physical_qty:13},{...base,physical_qty:null},{...base,system_qty:0,physical_qty:0},{...base,status:'encontrado',physical_qty:3,sync_status:'pending'},{...base,physical_qty:'x',warehouse:'P'}]);
 assert.equal(r.total.expected,6);assert.equal(r.total.counted,4);assert.equal(r.total.exact,2);assert.equal(r.total.accuracy,50);assert.equal(r.total.pending,1);assert.equal(r.total.invalid,1);assert.equal(r.total.found,1);assert.equal(r.total.foundConfirmed,0);assert.equal(r.total.confirmed,4);assert.equal(r.warehouses[1].accuracy,null);
});
test('novedad física no modifica exactitud y no suma unidades',()=>{
 const r=summarizeInventory([{...base,material_condition:'oxidado',condition_qty:3,comment:'Revisar'},{...base,physical_qty:10,sync_status:'pending'}]);
 assert.equal(r.total.accuracy,100);assert.equal(r.total.physicalIssues,1);assert.equal(r.total.observations,1);assert.equal(r.total.confirmed,1);assert.equal(r.conditions[0].count,1);
});
test('sin datos no se presenta 100 por ciento',()=>assert.equal(summarizeInventory([]).total.accuracy,null));
