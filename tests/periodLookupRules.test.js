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

test('una ubicación repetida en varias campañas no se suma como existencias independientes',()=>{
 const base={inventory_period:'2026',material_code:'001',warehouse:'H',zone:'Z',location:'L',unit:'EA',system_qty:10,physical_qty:10};
 const rows=[{...base,campaign_id:'a'},{...base,campaign_id:'b',physical_qty:9},{...base,campaign_id:'c',inventory_period:'2027'}];
 const result=summarizeByPeriodAndUnit(rows,periods);
 assert.equal(result[0].overlaps,1);assert.equal(result[0].system,null);assert.equal(result[0].physical,null);assert.equal(result[0].difference,null);
 assert.equal(result[1].overlaps,0);assert.equal(result[1].physical,10);
});
