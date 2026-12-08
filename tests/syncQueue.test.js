import test from 'node:test';
import assert from 'node:assert/strict';
import {selectCurrentLocationWrites} from '../src/lib/countIntegrity.js';
test('difiere cierres con registros aún pendientes y estados modificados durante el envío',()=>{
 const closed={id:'a',status:'finalizada',sync_status:'pending',updated_at:'1'};
 const open={id:'b',status:'en_conteo',sync_status:'pending',updated_at:'1'};
 assert.deepEqual(selectCurrentLocationWrites([closed,open],[closed,open],new Set(['a'])),[open]);
 assert.deepEqual(selectCurrentLocationWrites([closed],[{...closed,status:'en_conteo',updated_at:'2'}],new Set()),[]);
 assert.deepEqual(selectCurrentLocationWrites([closed],[closed],new Set()),[closed]);
 assert.deepEqual(selectCurrentLocationWrites([closed],[],new Set()),[]);
});
