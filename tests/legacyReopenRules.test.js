import test from 'node:test';
import assert from 'node:assert/strict';
import {isLegacyReopen,mayConfirmLegacyReopen} from '../src/lib/legacyReopenRules.js';
const local={id:'l',campaign_id:'c',warehouse:'H',zone:'Z',location:'L',location_key:'c-L',assigned_group:'grupo1',assigned_to:'counter@example.invalid',sync_status:'pending',status:'en_conteo',finished_at:null};
const remote={...local,status:'finalizada',finished_at:'2026-12-14T20:00:00Z'};
test('identifica reapertura anterior sin confundir otras ubicaciones',()=>{
 assert.equal(isLegacyReopen(local,remote),true);
 assert.equal(isLegacyReopen({...local,assigned_group:'grupo2'},remote),false);
 assert.equal(isLegacyReopen({...local,status:'finalizada'},remote),false);
 assert.equal(isLegacyReopen(local,{...remote,status:'en_conteo'}),false);
 assert.equal(isLegacyReopen(local,null),false);
});
test('confirma únicamente reapertura coincidente y abierta en servidor',()=>{
 assert.equal(mayConfirmLegacyReopen(local,{...remote,status:'en_conteo',finished_at:null}),true);
 assert.equal(mayConfirmLegacyReopen(local,remote),false);
 assert.equal(mayConfirmLegacyReopen(local,{...remote,status:'en_conteo',finished_at:null,assigned_to:'other@example.invalid'}),false);
});
