import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectPhotoBackup} from '../src/lib/photoEvidenceRules.js';
const row={id:'12345678-1234-1234-1234-123456789abc',owner:'u',campaign_id:'c',location_id:'l',item_id:'i',material_code:'001',location:'L1',created_at:'2027-01-01T00:00:00Z',mime:'image/jpeg',image:'data:image/jpeg;base64,/9j/2Q=='};
const backup=photos=>({format:'inventario-almacen-photo-backup',version:1,photos});
test('reconstruye identidad y valida tamaño sin confiar en claves del respaldo',()=>{
 const r=inspectPhotoBackup(backup([{...row,target_key:'otro'}]),{id:'u'});
 assert.equal(r.rows[0].target_key,JSON.stringify(['u','c','l','i']));
 assert.equal(r.rows[0].material_code,'001');assert.equal(r.total,4);
});
test('rechaza otra cuenta, duplicados y formatos inválidos',()=>{
 assert.throws(()=>inspectPhotoBackup(backup([row]),{id:'v'}));
 assert.throws(()=>inspectPhotoBackup(backup([row,row]),{id:'u'}));
 assert.throws(()=>inspectPhotoBackup(backup([{...row,image:'data:image/png;base64,abcd'}]),{id:'u'}));
 assert.throws(()=>inspectPhotoBackup(backup([{...row,image:'data:image/jpeg;base64,abc!'}]),{id:'u'}));
});
