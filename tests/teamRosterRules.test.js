import test from 'node:test';
import assert from 'node:assert/strict';
import {makeTeamAssignments} from '../src/lib/teamRosterRules.js';
test('asigna una persona una sola vez por fecha y turno',()=>{
 const rows=makeTeamAssignments('2027-01-15','dia','grupo1',['a','a','b']);
 assert.equal(rows.length,2);assert.equal(rows[0].group_code,'grupo1');
 assert.equal(makeTeamAssignments('2027-01-15','noche',null,['a'])[0].group_code,null);
});
test('rechaza datos fuera del formato',()=>{
 for(const args of [['2027-02-30','dia','grupo1',['a']],['2027-01-15','x','grupo1',['a']],['2027-01-15','dia','grupo21',['a']],['2027-01-15','dia','grupo1',[]]])assert.throws(()=>makeTeamAssignments(...args));
});
