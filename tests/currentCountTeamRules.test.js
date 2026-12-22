import test from 'node:test';
import assert from 'node:assert/strict';
import {captureCurrentTeamValue,parseCountTeam,countTeamLabel,countTeamDescription} from '../src/lib/countTeamRules.js';
const s={snapshot_id:'version-1',group_code:'grupo1',work_date:'2027-01-10',shift:'dia',members:['Ana','Luis']};
test('administrator roster remains valid for a week and records actual Bogota date',()=>{
 const first=captureCurrentTeamValue(s,'grupo1',new Date('2027-01-10T14:00:00Z'));
 const later=captureCurrentTeamValue(s,'grupo1',new Date('2027-01-17T03:59:00Z'));
 assert.equal(parseCountTeam(later).work_date,'2027-01-10');
 assert.equal(parseCountTeam(later).observed_at,'2027-01-17T03:59:00.000Z');
 assert.match(countTeamDescription({count_team:later}),/2027-01-16 · turno día/);
 assert.equal(countTeamLabel({count_team:first}),'grupo1 — Ana; Luis');
 const changed=captureCurrentTeamValue({...s,snapshot_id:'version-2',shift:'noche',members:['Marta']},'grupo1',new Date('2027-01-17T07:00:00Z'));
 assert.match(countTeamDescription({count_team:changed}),/Marta · 2027-01-17 · turno noche/);
 assert.equal(countTeamLabel({count_team:later}),'grupo1 — Ana; Luis');
});
test('missing or different group never invents names',()=>{
 assert.equal(captureCurrentTeamValue(null,'grupo1'),null);
 assert.equal(captureCurrentTeamValue(s,'grupo2'),null);
 assert.equal(captureCurrentTeamValue({...s,members:[]},'grupo1'),null);
});
