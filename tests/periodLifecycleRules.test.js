import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePeriodTransition,assertLocalCloseReady} from '../src/lib/periodLifecycleRules.js';
test('closing requires explicit attestation and zero local work',()=>{
 const draft={reason:'Conciliación final verificada',devices_checked:'3',work_stopped:true,devices_verified:true,backups_verified:true};
 assert.equal(validatePeriodTransition('archive',draft).devices_checked,3);
 for(const key of ['work_stopped','devices_verified','backups_verified'])assert.throws(()=>validatePeriodTransition('archive',{...draft,[key]:false}));
 assert.throws(()=>validatePeriodTransition('archive',{...draft,devices_checked:0}));
 assert.doesNotThrow(()=>assertLocalCloseReady({pending:0,conflicts:0,photos:0}));
 for(const key of ['pending','conflicts','photos'])assert.throws(()=>assertLocalCloseReady({...{pending:0,conflicts:0,photos:0},[key]:1}));
 assert.throws(()=>assertLocalCloseReady({pending:undefined,conflicts:0,photos:0}));
});
test('activation requires a real cut date',()=>{
 assert.throws(()=>validatePeriodTransition('activate',{reason:'Preparación confirmada',cut_date:'2026-02-30'}));
 assert.equal(validatePeriodTransition('activate',{reason:'Preparación confirmada',cut_date:'2027-01-05'}).cut_date,'2027-01-05');
});
