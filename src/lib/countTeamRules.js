const groupPattern=/^grupo([1-9]|1[0-9]|20)$/;
export function bogotaDate(time=new Date()){return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(time);}
export function validTeamShift(date,shift,time=new Date()){
 const today=bogotaDate(time),previous=bogotaDate(new Date(time.valueOf()-86400000));
 return ['dia','noche'].includes(shift)&&(date===today||(shift==='noche'&&date===previous));
}
export function validTeamSnapshot(s){return !!(s&&typeof s.snapshot_id==='string'&&groupPattern.test(s.group_code)&&/^\d{4}-\d{2}-\d{2}$/.test(s.work_date)&&['dia','noche'].includes(s.shift)&&Array.isArray(s.members)&&s.members.length>0&&s.members.length<=1000&&s.members.every(n=>typeof n==='string'&&n.trim()&&n.length<=160));}
export function parseCountTeam(value){try{const s=typeof value==='string'?JSON.parse(value):null;return validTeamSnapshot(s)&&Number.isFinite(Date.parse(s.observed_at))&&Number.isFinite(Date.parse(s.bound_at))?s:null;}catch{return null;}}
export function captureTeamValue(snapshot,group,now=new Date()){
 if(!validTeamSnapshot(snapshot)||snapshot.group_code!==group||!validTeamShift(snapshot.work_date,snapshot.shift,now))return null;
 const iso=now.toISOString();return JSON.stringify({...snapshot,observed_at:iso,bound_at:iso});
}
export function rebindCountTeam(value,now){const t=parseCountTeam(value);return t?JSON.stringify({...t,bound_at:typeof now==='string'?now:now.toISOString()}):null;}
export function countTeamGroup(row,fallback=''){return parseCountTeam(row?.count_team)?.group_code||fallback||'';}
export function countTeamLabel(row){
 const team=parseCountTeam(row?.count_team);
 if(!team)return row?.assigned_group||'';
 return team.group_code+' — '+team.members.join('; ');
}
export function countTeamDescription(row){const t=parseCountTeam(row?.count_team);return t?countTeamLabel(row)+' · '+bogotaDate(new Date(t.observed_at))+' · turno '+(t.shift==='dia'?'día':'noche'):(row?.assigned_group||'Sin grupo');}

 // The persisted choice is scoped by project, account and group, not location.
 export function restoreTeamChoice(saved,group,now=new Date()){
  if(!saved||!validTeamShift(saved.date,saved.shift,now))return null;
  const snapshot=validTeamSnapshot(saved.snapshot)&&saved.snapshot.group_code===group&&saved.snapshot.work_date===saved.date&&saved.snapshot.shift===saved.shift?saved.snapshot:null;
  return {date:saved.date,shift:saved.shift,snapshot,withoutTeam:!snapshot&&saved.withoutTeam===true};
 }
 export function teamChoiceReady(choice,group,now=new Date()){
  const valid=restoreTeamChoice(choice,group,now);
  return !!valid&&(!!valid.snapshot||valid.withoutTeam);
 }
 export function captureTeamForWrite({enabled,choice,group,busy=false},now=new Date()){
  if(!enabled)return null;
  if(busy||!teamChoiceReady(choice,group,now))throw Error('Confirma el equipo de conteo o elige continuar sin integrantes antes de registrar cantidades.');
  const value=captureTeamValue(choice.snapshot,group,now);
  if(!value&&!choice.withoutTeam)throw Error('El equipo ya no corresponde al turno vigente. Actualízalo.');
  return value;
 }

// V42: the administrator's immutable team version remains valid across days.
// observed_at and bound_at are the actual time of each physical count.
export function captureCurrentTeamValue(snapshot,group,now=new Date()){
 if(!validTeamSnapshot(snapshot)||snapshot.group_code!==group)return null;
 const iso=now.toISOString();return JSON.stringify({...snapshot,observed_at:iso,bound_at:iso});
}
