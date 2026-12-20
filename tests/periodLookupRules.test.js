import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeByPeriodAndUnit} from '../src/lib/periodLookupRules.js';
const periods=[{id:'2026',name:'2026'},{id:'pre2027',name:'Preinventario'},{id:'2027',name:'2027'}];
test('periods, different units, zero and uncounted are kept separate',()=>{
 const rows=[{inventory_period:'2026',unit:'EA',system_qty:10,physical_qty:8},{inventory_period:'2026',unit:'EA',system_qty:5,physical_qty:null},{inventory_period:'2026',unit:'KG',system_qty:20,physical_qty:0},{inventory_period:'pre2027',unit:'EA',system_qty:14,physical_qty:14},{inventory_period:'2027',unit:'EA',system_qty:5,physical_qty:null}];
 const x=summarizeByPeriodAndUnit(rows,periods);
 assert.equal(x.length,4);
 const old=x.find(r=>r.period==='2026'&&r.unit==='EA');
 assert.equal(old.system,15);assert.equal(old.countedSystem,10);assert.equal(old.physical,8);assert.equal(old.difference,-2);assert.equal(old.pending,1);
 assert.equal(x.find(r=>r.unit==='KG').physical,0);
 assert.equal(x.find(r=>r.period==='2027').physical,null);
 assert.equal(x.find(r=>r.period==='2027').difference,null);
 assert.throws(()=>summarizeByPeriodAndUnit([{inventory_period:null}],periods),/sin período/);
});
