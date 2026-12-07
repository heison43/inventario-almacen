import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeCampaign} from '../src/lib/campaignProgress.js';
const campaign={id:'c',sync_status:'synced'};
const location={id:'l',location:'L',status:'finalizada',sync_status:'synced',assigned_group:'grupo1'};
const row={campaign_id:'c',location_id:'l',warehouse:'H',zone:'Z',location:'L',material_code:'0001234567',unit:'EA',sync_status:'synced'};
const count={id:'c::l::H::Z::L::0001234567::EA',physical_qty:0,sync_status:'synced'};
test('consolida lotes, conserva cero y distingue confirmación local',()=>{
 const result=summarizeCampaign(campaign,[location],[row,{...row,batch:'2'}],[count],[],new Map());
 assert.equal(result.expected,1);assert.equal(result.counted,1);assert.equal(result.confirmed,1);assert.equal(result.reviewReady,1);
 assert.equal(summarizeCampaign(campaign,[location],[row],[{...count,sync_status:'pending'}],[],new Map()).reviewReady,0);
 assert.equal(summarizeCampaign(campaign,[location],[],[],[],new Map()).missingBase,1);
 assert.equal(summarizeCampaign(campaign,[location],[row],[count],[],new Map([['l',1]])).reviewReady,0);
});

test('no propone revisión con campaña, base o encontrados sin confirmar',()=>{
 assert.equal(summarizeCampaign({...campaign,sync_status:'pending'},[location],[row],[count],[],new Map()).reviewReady,0);
 assert.equal(summarizeCampaign(campaign,[location],[{...row,sync_status:'pending'}],[count],[],new Map()).reviewReady,0);
 assert.equal(summarizeCampaign(campaign,[location],[row],[count],[{...row,physical_qty:1,sync_status:'pending'}],new Map()).reviewReady,0);
});
