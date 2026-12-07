import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMaterialQr, matchMaterialQr } from '../src/lib/materialQr.js';

test('etiqueta WMS: conserva ceros, ubicación, lote y campos auxiliares', () => {
  assert.deepEqual(parseMaterialQr('0001234567,2H01H0101,DEMO-001,H001,123'), {
    materialCode:'0001234567', location:'2H01H0101', batch:'DEMO-001', warehouseHint:'H001', extraId:'123'
  });
  assert.equal(parseMaterialQr(' 0001234567 ').materialCode,'0001234567');
  for (const input of ['https://example.com','123,ABC','1234567890,,L1','1234567890,LOC,']) assert.throws(() => parseMaterialQr(input));
});
test('diferencias de ubicación y lote no modifican el conteo', () => {
  const label = parseMaterialQr('0001234567,2H01H0101,DEMO-001');
  const rows = [{material_code:'0001234567',lots:[{batch:'DEMO-002'}]},{material_code:'1001234567'}];
  const result = matchMaterialQr(label,'2H01H0201',rows);
  assert.equal(result.matches.length,1);
  assert.equal(result.locationMismatch,true);
  assert.equal(result.batchMismatch,true);
  assert.equal(rows[0].lots[0].batch,'DEMO-002');
});
