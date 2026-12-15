import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {snapshotDigest,canonicalSnapshotRow,planSnapshotDownload,verifySnapshotDownload} from '../src/lib/snapshotManifest.js';
const row={id:'s1',campaign_id:'c',location_id:'l',warehouse:'H',zone:'Z',location:'L',material_code:'001',material_name:'Disco',material_name_cn:'',unit:'EA',batch:'B',system_qty:5,department:'',purchase_order:'',unit_price:1.25,total_value:6.25,raw_lines:1,sync_status:'synced'};
test('representación compacta estable y numéricos equivalentes',()=>{
 assert.equal(canonicalSnapshotRow(row),'["s1","c","l","H","Z","L","001","Disco","","EA","B","5","","","1.25","6.25","1"]');
 assert.equal(canonicalSnapshotRow({...row,system_qty:'5.000',unit_price:'1.2500'}),canonicalSnapshotRow(row));
 assert.equal(canonicalSnapshotRow({...row,system_qty:1e-7}),canonicalSnapshotRow({...row,system_qty:'0.0000001'}));
});
test('no descarga base completa que ya coincide; detecta cantidades modificadas y faltantes',async()=>{
 const manifest={l:{count:1,digest:await snapshotDigest([row],webcrypto)}};
 assert.deepEqual(await planSnapshotDownload(['l'],[row],manifest,{cryptoApi:webcrypto}),[]);
 assert.deepEqual(await planSnapshotDownload(['l'],[{...row,system_qty:7}],manifest,{cryptoApi:webcrypto}),['l']);
 assert.deepEqual(await planSnapshotDownload(['l'],[],manifest,{cryptoApi:webcrypto}),['l']);
 assert.deepEqual(await planSnapshotDownload(['l'],[row],manifest,{full:true,cryptoApi:webcrypto}),['l']);
 assert.deepEqual(await planSnapshotDownload(['l'],[{...row,sync_status:'pending'}],manifest,{cryptoApi:webcrypto}),['l']);
 assert.equal((await verifySnapshotDownload(['l'],[row],manifest,webcrypto)).get('l').length,1);
 await assert.rejects(()=>verifySnapshotDownload(['l'],[],manifest,webcrypto),/incompleta/);
 await assert.rejects(()=>verifySnapshotDownload(['l'],[{...row,system_qty:8}],manifest,webcrypto),/incompleta/);
 await assert.rejects(()=>planSnapshotDownload(['l'],[row],{},{cryptoApi:webcrypto}),/incompleto/);
});
test('detecta una base retirada y verifica ubicación vacía',async()=>{
 const manifest={l:{count:0,digest:await snapshotDigest([],webcrypto)}};
 assert.deepEqual(await planSnapshotDownload(['l'],[row],manifest,{cryptoApi:webcrypto}),['l']);
 assert.deepEqual((await verifySnapshotDownload(['l'],[],manifest,webcrypto)).get('l')||[],[]);
});
