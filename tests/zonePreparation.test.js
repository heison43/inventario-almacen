import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCutDate,validateZonePreparation} from '../src/lib/zonePreparation.js';
const now=Date.parse('2026-12-07T15:00Z');
test('corte WMS se interpreta en hora Colombia y no como hora de importación',()=>{
 assert.equal(parseCutDate('2026-12-07T07:30',now),'2026-12-07T12:30:00.000Z');
 for(const value of ['2026-02-30T07:30','2027-01-01T00:00','']) assert.throws(()=>parseCutDate(value,now));
});
test('preparación requiere confirmaciones y una sola zona',()=>{
 const form={cutDate:'2026-12-07T07:30',blocked:true,transitClear:true,zoneOnly:true};
 assert.doesNotThrow(()=>validateZonePreparation(form,now));
 for(const field of ['blocked','transitClear','zoneOnly'])assert.throws(()=>validateZonePreparation({...form,[field]:false},now));
});
