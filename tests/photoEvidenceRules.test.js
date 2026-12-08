import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceTarget,validatePhotoCapacity,MAX_PHOTO_BYTES,MAX_LOCAL_BYTES} from '../src/lib/photoEvidenceRules.js';
const item={campaign_id:'c',location_id:'l',id:'i',material_code:'001',unit:'EA'};
test('identifica cuenta, campaña, ubicación y registro sin perder ceros',()=>{
 const a=evidenceTarget({id:'u'},item);
 assert.equal(a.material_code,'001');
 assert.notEqual(a.target_key,evidenceTarget({id:'v'},item).target_key);
 assert.notEqual(a.target_key,evidenceTarget({id:'u'},{...item,location_id:'otro'}).target_key);
 assert.throws(()=>evidenceTarget({},item));
});
test('limita tamaño y cantidad de fotos sin sobrescribir',()=>{
 assert.doesNotThrow(()=>validatePhotoCapacity(2,0,MAX_PHOTO_BYTES));
 assert.throws(()=>validatePhotoCapacity(3,0,1));
 assert.throws(()=>validatePhotoCapacity(0,0,MAX_PHOTO_BYTES+1));
 assert.throws(()=>validatePhotoCapacity(0,MAX_LOCAL_BYTES,1));
});
