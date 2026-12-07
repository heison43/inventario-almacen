import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectBackup, compareBackupCounts } from '../src/lib/backupInspection.js';
const stores=Object.fromEntries(['campaigns','locations','snapshot','counts','group_counts','found_items','deleted_records','review_batches','review_items','review_wms_stock','review_recounts','review_recount_lines'].map(k=>[k,[]]));
const row={id:'a',material_code:'0001234567',location:'LOC',physical_qty:0,sync_status:'pending'};
const backup={format:'inventario-almacen-operational-backup',version:1,stores:{...stores,group_counts:[row]}};
test('inspección no modifica el respaldo y detecta duplicados',()=>{
  assert.equal(inspectBackup(backup).totalPending,1);
  assert.throws(()=>inspectBackup({...backup,stores:{...stores,group_counts:[row,row]}}));
  assert.throws(()=>inspectBackup({...backup,version:2}));
});
test('separa conteos ausentes, equivalentes y diferentes',()=>{
  assert.equal(compareBackupCounts(backup,[]).missing,1);
  assert.equal(compareBackupCounts(backup,[row]).equivalent,1);
  assert.equal(compareBackupCounts(backup,[{...row,physical_qty:5}]).different,1);
});
