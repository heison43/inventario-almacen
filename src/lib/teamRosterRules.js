export function makeTeamAssignments(date,shift,group,personIds){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Fecha inválida.');
 if(!['dia','noche'].includes(shift))throw Error('Turno inválido.');
 if(group!==null&&!/^grupo([1-9]|1[0-9]|20)$/.test(group))throw Error('Grupo inválido.');
 const ids=[...new Set(personIds)];
 if(!ids.length||ids.some(id=>typeof id!=='string'||!id.trim()))throw Error('Selecciona integrantes.');
 return ids.map(person_id=>({work_date:date,shift,group_code:group,person_id}));
}

// Remove one member from the persisted team, never from an unsaved form draft.
export function makeTeamRemoval(team,personId){
 if(!team||!/^grupo([1-9]|1[0-9]|20)$/.test(team.group_code)||!['dia','noche'].includes(team.shift)||!Number.isFinite(Date.parse(team.updated_at))||!Array.isArray(team.person_ids)||!team.person_ids.includes(personId))throw Error('El integrante no pertenece a un equipo vigente. Actualiza el personal.');
 return {p_group:team.group_code,p_shift:team.shift,p_people:team.person_ids.filter(id=>id!==personId),p_expected:team.updated_at};
}

// Assignment is additive. Existing teams retain their shift and every member.
export function makeTeamAddition(team,group,shift,personIds){
 if(!/^grupo([1-9]|1[0-9]|20)$/.test(group)||!['dia','noche'].includes(shift)||!Array.isArray(personIds)||!personIds.length||personIds.some(id=>typeof id!=='string'||!id.trim()))throw Error('Selecciona integrantes, grupo y turno válidos.');
 if(team&&(team.group_code!==group||team.shift!==shift||!Array.isArray(team.person_ids)||!Number.isFinite(Date.parse(team.updated_at))))throw Error('El grupo o turno cambió. Actualiza el personal.');
 return {p_group:group,p_shift:shift,p_people:[...new Set([...(team?.person_ids||[]),...personIds])],p_expected:team?.updated_at||null};
}
export function makeTeamShiftChange(team,shift){
 if(!team||!/^grupo([1-9]|1[0-9]|20)$/.test(team.group_code)||!['dia','noche'].includes(team.shift)||!['dia','noche'].includes(shift)||shift===team.shift||!Array.isArray(team.person_ids)||!Number.isFinite(Date.parse(team.updated_at)))throw Error('Cambio de turno inválido. Actualiza el personal.');
 return {p_group:team.group_code,p_shift:shift,p_people:[...team.person_ids],p_expected:team.updated_at};
}
