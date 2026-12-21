import test from 'node:test';
import assert from 'node:assert/strict';
import {captureTeamValue,parseCountTeam,countTeamLabel,rebindCountTeam,validTeamShift,restoreTeamChoice,teamChoiceReady,captureTeamForWrite} from '../src/lib/countTeamRules.js';
import {sameCountPayload} from '../src/lib/countConflict.js';
import {samePendingRow} from '../src/lib/countIntegrity.js';
const now=new Date('2027-01-11T04:00:00Z'),s={snapshot_id:'v1',group_code:'grupo1',work_date:'2027-01-10',shift:'noche',members:['Ana','Luis']};
test('frozen roster does not change when later members change',()=>{
 const original=captureTeamValue(s,'grupo1',now);
 assert.equal(countTeamLabel({count_team:original,assigned_group:'grupo2'}),'grupo1 — Ana; Luis');
 s.members=['Marta'];
 assert.equal(countTeamLabel({count_team:original}),'grupo1 — Ana; Luis');
 const revised=rebindCountTeam(original,'2027-01-11T06:00:00Z');
 assert.equal(parseCountTeam(revised).observed_at,now.toISOString());
 assert.equal(countTeamLabel({count_team:revised}),'grupo1 — Ana; Luis');
 assert.equal(countTeamLabel({assigned_group:'grupo11'}),'grupo11');
 assert.equal(captureTeamValue(s,'grupo2',now),null);
 assert.equal(validTeamShift('2027-01-08','noche',now),false);
 assert.equal(validTeamShift('2027-01-10','noche',new Date('2027-01-11T07:00:00Z')),true);
});
test('roster string survives IndexedDB cloning and participates in sync equality',()=>{
 const row={id:'c',sync_status:'pending',count_team:captureTeamValue({...s,members:['Ana']},'grupo1',now)};
 assert.equal(samePendingRow(row,structuredClone(row)),true);
 assert.equal(sameCountPayload(row,structuredClone(row)),true);
 assert.equal(sameCountPayload(row,{...row,count_team:null}),false);
});

test('restores shift across locations, but not across groups or expired shifts',()=>{
 const snapshot={...s,members:['Ana','Luis']};
 const choice={date:snapshot.work_date,shift:snapshot.shift,snapshot};
 const restored=restoreTeamChoice(choice,'grupo1',now);
 assert.equal(teamChoiceReady(restored,'grupo1',now),true);
 assert.equal(teamChoiceReady(choice,'grupo2',now),false);
 assert.equal(teamChoiceReady(choice,'grupo1',new Date('2027-01-13T12:00:00Z')),false);
 assert.equal(countTeamLabel({count_team:captureTeamForWrite({enabled:true,choice:restored,group:'grupo1'},now)}),'grupo1 — Ana; Luis');
});
test('pending verification cannot silently write a count without a roster; explicit skip can',()=>{
 const snapshot={...s,members:['Ana']};
 const choice={date:snapshot.work_date,shift:snapshot.shift,snapshot};
 assert.throws(()=>captureTeamForWrite({enabled:true,choice,group:'grupo1',busy:true},now),/Confirma/);
 assert.throws(()=>captureTeamForWrite({enabled:true,choice:{...choice,snapshot:null},group:'grupo1'},now),/Confirma/);
 assert.equal(captureTeamForWrite({enabled:true,choice:{...choice,snapshot:null,withoutTeam:true},group:'grupo1'},now),null);
 assert.equal(captureTeamForWrite({enabled:false,choice:null,group:''},now),null);
});
