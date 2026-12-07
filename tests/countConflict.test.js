import test from 'node:test';
import assert from 'node:assert/strict';
import { decideCountWrite } from '../src/lib/countConflict.js';
test('un cambio concurrente no reemplaza el conteo de otro dispositivo',()=>{
  const remote={id:'a',physical_qty:10,updated_at:'r1'};
  const local={...remote,physical_qty:12,_base_updated_at:'r1'};
  assert.equal(decideCountWrite(local,remote),'update');
  assert.equal(decideCountWrite(local,{...remote,physical_qty:15,updated_at:'r2'}),'conflict');
  assert.equal(decideCountWrite({...local,_base_updated_at:null},remote),'conflict');
  assert.equal(decideCountWrite(local,null),'conflict');
  assert.equal(decideCountWrite({...local,_base_updated_at:null},null),'insert');
});
test('reintento de contenido ya recibido y cero explícito',()=>{
  const local={id:'a',physical_qty:0,counted_at:'2026-01-01T00:00:00.000Z'};
  assert.equal(decideCountWrite(local,{...local,physical_qty:'0',counted_at:'2026-01-01T00:00:00+00:00',updated_at:'r2'}),'confirmed');
  assert.equal(decideCountWrite(local,{...local,physical_qty:null}),'conflict');
});
