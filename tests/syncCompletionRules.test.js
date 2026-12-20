import test from 'node:test';
import assert from 'node:assert/strict';
import {syncFullyConfirmed} from '../src/lib/syncCompletionRules.js';
test('only full confirmation advances last successful synchronization',()=>{
 const good={pushed:{ok:true,allConfirmed:true},pulled:{ok:true},pending:0,conflicts:0,photosConfirmed:true,sessionValid:true};
 assert.equal(syncFullyConfirmed(good),true);
 for(const patch of [{pushed:{ok:true,allConfirmed:false}},{pulled:null},{pulled:{ok:false}},{pending:1},{conflicts:1},{photosConfirmed:false},{sessionValid:false},{photosConfirmed:undefined}])assert.equal(syncFullyConfirmed({...good,...patch}),false);
});
