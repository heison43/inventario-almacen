import test from 'node:test';
import assert from 'node:assert/strict';
import { samePendingRow, parsePhysicalQuantity } from '../src/lib/countIntegrity.js';

test('confirmar únicamente la copia pendiente enviada', () => {
  const sent = { id: 'x', sync_status: 'pending', updated_at: 't', physical_qty: 1 };
  assert.equal(samePendingRow({ ...sent }, sent), true);
  assert.equal(samePendingRow({ ...sent, physical_qty: 2 }, sent), false);
  assert.equal(samePendingRow({ ...sent, updated_at: 't2' }, sent), false);
  assert.equal(samePendingRow({ ...sent, sync_status: 'synced' }, sent), false);
  assert.equal(samePendingRow(null, sent), false);
});
test('cantidades físicas decimales, cero y pendiente', () => {
  assert.equal(parsePhysicalQuantity('12.5'), 12.5);
  assert.equal(parsePhysicalQuantity('12,5'), 12.5);
  assert.equal(parsePhysicalQuantity('0'), 0);
  assert.equal(parsePhysicalQuantity(''), null);
  for (const invalid of ['-1', 'abc', 'Infinity', '1.2.3']) assert.throws(() => parsePhysicalQuantity(invalid));
});
