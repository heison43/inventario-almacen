import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldHideSystemQuantities,visibleCountStatus} from '../src/lib/blindCount.js';
test('campañas anteriores conservan el modo tradicional y administradores conservan acceso',()=>{
 assert.equal(shouldHideSystemQuantities({}, {role:'contador'}),false);
 assert.equal(shouldHideSystemQuantities({blind_count:true},{role:'contador'}),true);
 assert.equal(shouldHideSystemQuantities({blind_count:true},{role:'admin'}),false);
});
test('cero es contado; estado visible no revela diferencia',()=>{
 assert.equal(visibleCountStatus({count:{physical_qty:0,status:'faltante'}}),'contado');
 assert.equal(visibleCountStatus({count:{physical_qty:5,status:'sobrante'}}),'contado');
 assert.equal(visibleCountStatus({count:null}),'pendiente');
 assert.equal(visibleCountStatus({is_found:true}),'encontrado');
});
