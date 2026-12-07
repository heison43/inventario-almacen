import test from 'node:test';
import assert from 'node:assert/strict';
import { validateQuickCount,nextQuickCountId } from '../src/lib/quickCount.js';

const base={physical_qty:'12,5',condition_qty:'2',material_condition:'oxidado',comment:'  Revisar  '};
test('conserva decimales y distingue cero de pendiente',()=>{
  assert.equal(validateQuickCount(base).physical_qty,12.5);
  assert.equal(validateQuickCount({...base,physical_qty:'0',condition_qty:'0'}).physical_qty,0);
  assert.throws(()=>validateQuickCount({...base,physical_qty:''}));
  assert.throws(()=>validateQuickCount({...base,physical_qty:'-1'}));
  assert.throws(()=>validateQuickCount({...base,condition_qty:'13'}));
  assert.throws(()=>validateQuickCount({...base,material_condition:'buen_estado'}));
});
test('avanza al próximo código pendiente sin perder el cero contado',()=>{
  const rows=[{id:'a',count:{physical_qty:1}},{id:'b',count:{physical_qty:0}},{id:'c',count:null}];
  assert.equal(nextQuickCountId(rows,'a'),'c');
  assert.equal(nextQuickCountId([rows[0]],'a'),'a');
});
