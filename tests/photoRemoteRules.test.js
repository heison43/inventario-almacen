import test from 'node:test';
import assert from 'node:assert/strict';
import {photoMetadata,matchesPhotoMetadata,photoWasConfirmed} from '../src/lib/photoRemoteRules.js';
const owner='12345678-1234-1234-1234-123456789abc';
const row={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',owner,campaign_id:'c',location_id:'l',item_id:'i',material_code:'001',location:'L1',warehouse:'H',created_at:'2027-01-01T00:00:00Z',blob:new Blob(['test'],{type:'image/jpeg'})};
const sha='a'.repeat(64);
test('ruta privada determinista y metadatos inmutables',()=>{
 const m=photoMetadata(row,owner,sha);
 assert.equal(m.object_path,owner+'/'+row.id+'.jpg');
 assert.equal(m.material_code,'001');
 assert.equal(matchesPhotoMetadata(m,{...m,captured_at:'2027-01-01T00:00:00+00:00'}),true);
 assert.equal(matchesPhotoMetadata(m,{...m,sha256:'b'.repeat(64)}),false);
 assert.equal(matchesPhotoMetadata(m,{...m,location_id:'otro'}),false);
 assert.throws(()=>photoMetadata({...row,owner:'other'},owner,sha));
 assert.equal(photoWasConfirmed({...row,remote_confirmation:{project:'p',sha256:sha}},'p'),true);
 assert.equal(photoWasConfirmed({...row,remote_confirmation:{project:'p',sha256:sha}},'q'),false);
});

import {evidenceLinkKey,indexEvidence} from '../src/lib/photoRemoteRules.js';
test('evidencias coinciden por identidad exacta, no solo por código',()=>{
 const row={campaign_id:'c',location_id:'l',evidence_item_id:'i',material_code:'001',unit:'EA',is_found:false};
 const photo={...row,item_id:'i',id:'p'};
 const wrong=[{...photo,id:'a',unit:'KG'},{...photo,id:'b',campaign_id:'c2'},{...photo,id:'d',location_id:'l2'},{...photo,id:'e',is_found:true},{...photo,id:'f',material_code:'002'},{...photo,id:'g',item_id:'other'}];
 assert.deepEqual(indexEvidence([row],[photo,...wrong]).get(evidenceLinkKey(row)),[photo]);
});
