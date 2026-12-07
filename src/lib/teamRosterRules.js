export function makeTeamAssignments(date,shift,group,personIds){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Fecha inválida.');
 if(!['dia','noche'].includes(shift))throw Error('Turno inválido.');
 if(group!==null&&!/^grupo([1-9]|1[0-9]|20)$/.test(group))throw Error('Grupo inválido.');
 const ids=[...new Set(personIds)];
 if(!ids.length||ids.some(id=>typeof id!=='string'||!id.trim()))throw Error('Selecciona integrantes.');
 return ids.map(person_id=>({work_date:date,shift,group_code:group,person_id}));
}
