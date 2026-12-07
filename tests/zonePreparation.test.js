import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCutDate} from '../src/lib/zonePreparation.js';
const now=Date.parse('2026-12-07T15:00Z');
test('fecha del archivo opcional y expresada en hora Colombia',()=>{
 assert.equal(parseCutDate('',now),null);
 assert.equal(parseCutDate(null,now),null);
 assert.equal(parseCutDate('2026-12-07T07:30',now),'2026-12-07T12:30:00.000Z');
 for(const value of ['2026-02-30T07:30','2027-01-01T00:00','texto']) assert.throws(()=>parseCutDate(value,now));
});
