import test from 'node:test';
import assert from 'node:assert/strict';
import {makeTeamAssignments,makeTeamRemoval,makeTeamAddition,makeTeamShiftChange} from '../src/lib/teamRosterRules.js';
test('asigna una persona una sola vez por fecha y turno',()=>{
 const rows=makeTeamAssignments('2027-01-15','dia','grupo1',['a','a','b']);
 assert.equal(rows.length,2);assert.equal(rows[0].group_code,'grupo1');
 assert.equal(makeTeamAssignments('2027-01-15','noche',null,['a'])[0].group_code,null);
});
test('rechaza datos fuera del formato',()=>{
 for(const args of [['2027-02-30','dia','grupo1',['a']],['2027-01-15','x','grupo1',['a']],['2027-01-15','dia','grupo21',['a']],['2027-01-15','dia','grupo1',[]]])assert.throws(()=>makeTeamAssignments(...args));
});

test('retira solo a la persona seleccionada, conserva turno y versión',()=>{
 const team={group_code:'grupo1',shift:'noche',person_ids:['a','b','c'],updated_at:'2027-01-10T12:00:00Z'};
 assert.deepEqual(makeTeamRemoval(team,'b'),{p_group:'grupo1',p_shift:'noche',p_people:['a','c'],p_expected:team.updated_at});
 assert.deepEqual(team.person_ids,['a','b','c']);
 assert.deepEqual(makeTeamRemoval({...team,person_ids:['a']},'a').p_people,[]);
 assert.throws(()=>makeTeamRemoval(team,'d'));
 assert.throws(()=>makeTeamRemoval(null,'a'));
});

test('agrega al equipo existente sin sustituir miembros ni duplicar',()=>{
 const team={group_code:'grupo2',shift:'noche',person_ids:['melissa','ana'],updated_at:'2027-01-10T12:00:00Z'};
 assert.deepEqual(makeTeamAddition(team,'grupo2','noche',['manuel','melissa','manuel']),{p_group:'grupo2',p_shift:'noche',p_people:['melissa','ana','manuel'],p_expected:team.updated_at});
 assert.deepEqual(team.person_ids,['melissa','ana']);
 assert.throws(()=>makeTeamAddition(team,'grupo2','dia',['manuel']));
 assert.throws(()=>makeTeamAddition(team,'grupo2','noche',[]));
 assert.deepEqual(makeTeamAddition(null,'grupo3','dia',['a','b']),{p_group:'grupo3',p_shift:'dia',p_people:['a','b'],p_expected:null});
});
test('cambia el turno de todo el grupo sin alterar miembros',()=>{
 const team={group_code:'grupo1',shift:'dia',person_ids:['a','b'],updated_at:'2027-01-10T12:00:00Z'};
 assert.deepEqual(makeTeamShiftChange(team,'noche'),{p_group:'grupo1',p_shift:'noche',p_people:['a','b'],p_expected:team.updated_at});
 assert.throws(()=>makeTeamShiftChange(team,'dia'));
});
