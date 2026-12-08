import test from 'node:test';
import assert from 'node:assert/strict';
import {startAfterSavedCount,summarizeLocationProgress,summarizeCampaignLocations} from '../src/lib/counterProgress.js';
const loc={id:'l',campaign_id:'c',status:'asignada'};
const rows=[{id:'s1',location_id:'l',campaign_id:'c',group:'g1'},{id:'s2',location_id:'l',campaign_id:'c',group:'g1'},{id:'s3',location_id:'l',campaign_id:'c',group:'g2'}];
const count={id:'g1',location_id:'l',campaign_id:'c',physical_qty:0,status:'faltante'};
test('abrir no cambia estado y primer cero explícito inicia conteo',()=>{
 for(const value of [null,undefined,'',' ',NaN,-1,false])assert.equal(startAfterSavedCount(loc,{physical_qty:value},'now'),null);
 assert.deepEqual(startAfterSavedCount(loc,count,'now'),{...loc,status:'en_conteo',sync_status:'pending',updated_at:'now'});
 assert.equal(startAfterSavedCount({...loc,status:'finalizada'},count,'now'),null);
});
test('progreso por código y UM, no por lote; conserva cierres y no muestra diferencias en ciego',()=>{
 const get=(location,counts=[],found=[],blind=false)=>summarizeLocationProgress(location,rows,counts,found,r=>r.group,blind);
 assert.deepEqual(get({...loc,status:'en_conteo'}),{total:2,counted:0,found:0,issues:0,baseAvailable:true,displayStatus:'pendiente'});
 assert.equal(get(loc,[count]).counted,1);
 assert.equal(get(loc,[count]).displayStatus,'en_conteo');
 assert.equal(get(loc,[count],[],true).issues,0);
 assert.equal(get(loc,[count]).issues,1);
 assert.equal(get({...loc,status:'finalizada'}).displayStatus,'finalizada');
 assert.equal(get(loc,[],[{...count,id:'f'}]).found,1);
 assert.equal(get(loc,[{...count,campaign_id:'other'}]).counted,0);
 const unknown=summarizeLocationProgress(loc,[],[],[],r=>r.group);
 assert.equal(unknown.baseAvailable,false);
 assert.equal(summarizeCampaignLocations([{progress:get(loc,[count]),syncState:{synced:false}}]).started,1);
});
