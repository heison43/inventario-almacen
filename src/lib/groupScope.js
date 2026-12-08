export function validCountingGroup(group){
 return /^grupo([1-9]|1[0-9]|20)$/.test(String(group||''));
}
export function canCountLocation(location,user,group){
 if(!location||!user)return false;
 if(user.role==='admin')return true;
 if(user.role!=='contador'||!validCountingGroup(group)||location.assigned_group!==group)return false;
 const assigned=String(location.assigned_to||'').trim().toLowerCase();
 const email=String(user.email||'').trim().toLowerCase();
 return Boolean(email)&&(!assigned||assigned===email);
}
export function assertCountAssignment(location,scope){
 if(scope&&!canCountLocation(location,scope.user,scope.group))throw Error('La ubicación no está asignada a tu grupo o cuenta. Actualiza el tablero y consulta al supervisor.');
}
