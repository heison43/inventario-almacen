import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyRemoteResolution} from '../src/lib/conflictResolutionRules.js';
const remote={id:'g',campaign_id:'c',location_id:'l',warehouse:'H',zone:'Z',location:'L',material_code:'001',unit:'EA',physical_qty:7,condition_qty:0,status:'faltante',comment:'',updated_at:'2027-01-01T00:00:00Z'};
const current={...remote,physical_qty:8,sync_status:'pending',_sync_conflict:JSON.stringify({remote})};
const args={current,expected:{...current},remote,location:{id:'l',campaign_id:'c',location:'L',status:'en_conteo'},campaign:{id:'c',status:'activa'},systemQty:10,reason:'Verificado en reconteo'};
test('solo acepta versión remota observada y base compatible',()=>{
 assert.equal(verifyRemoteResolution(args),true);
 assert.throws(()=>verifyRemoteResolution({...args,remote:{...remote,updated_at:'2027-01-02T00:00:00Z'}}));
 assert.throws(()=>verifyRemoteResolution({...args,remote:{...remote,physical_qty:9}}));
 assert.throws(()=>verifyRemoteResolution({...args,current:{...current,physical_qty:6}}));
 assert.throws(()=>verifyRemoteResolution({...args,location:{...args.location,status:'finalizada'}}));
 assert.throws(()=>verifyRemoteResolution({...args,reason:''}));
 assert.throws(()=>verifyRemoteResolution({...args,systemQty:7}));
});
