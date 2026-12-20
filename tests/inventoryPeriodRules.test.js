import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCycleDraft,activeInventoryPeriods,requireActiveInventoryPeriod,campaignsForPeriod,campaignInActivePeriod} from '../src/lib/inventoryPeriodRules.js';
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

test('operational scope never interprets empty selection as all, and never mixes exercises',()=>{
 const rows=[{id:'a',inventory_period:'C1'},{id:'b',inventory_period:'C2'},{id:'historical',inventory_period:'2026'},{id:'legacy'}];
 const periods=[{id:'C1',kind:'cyclic',status:'active'},{id:'C2',kind:'cyclic',status:'active'},{id:'2026',kind:'general',status:'archived'}];
 assert.deepEqual(campaignsForPeriod(rows,'C1'),[rows[0]]);assert.deepEqual(campaignsForPeriod(rows,''),[]);assert.equal(campaignsForPeriod(rows,undefined).length,4);
 assert.equal(campaignInActivePeriod(rows[0],'C1',periods),true);
 for(const row of rows.slice(1))assert.equal(campaignInActivePeriod(row,'C1',periods),false);
 assert.equal(campaignInActivePeriod(rows[2],'2026',periods),false);
});