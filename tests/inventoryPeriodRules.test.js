import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCycleDraft,activeInventoryPeriods,requireActiveInventoryPeriod} from '../src/lib/inventoryPeriodRules.js';
test('valid cycle draft uses only accepted input fields; identity and state belong to server',()=>{
 const value=validateCycleDraft({name:'  Alto valor  ',category:'high_value',cut_date:'2026-12-21',notes:'  Piloto  ',id:'2026',kind:'general',status:'archived'});
 assert.deepEqual(value,{name:'Alto valor',category:'high_value',cut_date:'2026-12-21',notes:'Piloto'});
 for(const x of ['','2026-02-30','2026-13-01'])assert.throws(()=>validateCycleDraft({...value,cut_date:x}),/fecha/);
 assert.throws(()=>validateCycleDraft({...value,category:'invalid'}),/clasificación/);
});
test('multiple active cycles are independently selectable; planned and archived are not writable',()=>{
 const periods=[{id:'2026',kind:'general',status:'archived'},{id:'2027',kind:'general',status:'active'},{id:'C1',kind:'cyclic',status:'active'},{id:'C2',kind:'cyclic',status:'active'},{id:'C3',kind:'cyclic',status:'planned'}];
 assert.deepEqual(activeInventoryPeriods(periods).map(p=>p.id),['2027','C1','C2']);
 assert.equal(requireActiveInventoryPeriod(periods,'C2').id,'C2');
 for(const id of ['2026','C3','missing',''])assert.throws(()=>requireActiveInventoryPeriod(periods,id),/activo y verificado/);
});
