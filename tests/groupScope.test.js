import test from 'node:test';
import assert from 'node:assert/strict';
import {validCountingGroup,canCountLocation,assertCountAssignment} from '../src/lib/groupScope.js';
const user={role:'contador',email:'general@empresa.com'};
const loc={assigned_group:'grupo1',assigned_to:'GENERAL@empresa.com'};
test('separación operativa de grupos con cuenta compartida',()=>{
 assert.equal(canCountLocation(loc,user,'grupo1'),true);
 assert.equal(canCountLocation(loc,user,'grupo2'),false);
 assert.equal(canCountLocation(loc,user,'todos'),false);
 assert.equal(canCountLocation({...loc,assigned_group:null},user,'grupo1'),false);
 assert.equal(canCountLocation({...loc,assigned_to:'otro@empresa.com'},user,'grupo1'),false);
 assert.equal(canCountLocation({...loc,assigned_to:null},user,'grupo1'),true);
 assert.equal(canCountLocation(loc,{role:'admin'},'todos'),true);
 assert.throws(()=>assertCountAssignment({...loc,assigned_group:'grupo2'},{user,group:'grupo1'}));
 assert.equal(validCountingGroup('grupo20'),true);
 assert.equal(validCountingGroup('grupo21'),false);
});
