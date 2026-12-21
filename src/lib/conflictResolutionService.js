import {getCurrentProfile} from './authService.js';
import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {readConflictForResolution,confirmResolvedCountLocally,getLocationsByIds,rememberGroupConflict} from './db.js';
import {assertCountAssignment} from './groupScope.js';
import {countDeviceId} from './countDevice.js';
export async function resolveCountConflict(user,row,choice){
 if(!isSupabaseConfigured||!navigator.onLine||!['admin','contador'].includes(user?.role))throw Error('Conéctate a internet para resolver el conflicto.');
 if(!['keep_remote','replace_remote'].includes(choice))throw Error('Decisión no válida.');
 const locks=globalThis.navigator?.locks;
 if(!locks)throw Error('Este navegador no admite el bloqueo de sincronización requerido.');
 return locks.request('inventario-almacen-sync',{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Hay otra sincronización en curso. Intenta nuevamente.');
  const profile=await getCurrentProfile();
  if(!profile?.active||profile.id!==user.id||profile.role!==user.role)throw Error('La sesión cambió.');
  const expected=await readConflictForResolution(row.id,row.localRevision,row.conflictSignature);
  const observed=JSON.parse(expected._sync_conflict).remote;
  if(!observed?.updated_at)throw Error('No existe una versión remota verificable. Sincroniza de nuevo.');
  const [location]=await getLocationsByIds([expected.location_id]);
  assertCountAssignment(location,{user:profile,group:location?.assigned_group});
  const candidate={physical_qty:expected.physical_qty,condition_qty:expected.condition_qty??0,material_condition:expected.material_condition||'buen_estado',comment:expected.comment||'',device_id:countDeviceId(),...(expected.count_team?{count_team:expected.count_team}:{})};
  const {data,error}=await supabase.rpc('inventory_resolve_count',{p_id:expected.id,p_revision:observed.updated_at,p_choice:choice,p_group:location?.assigned_group??null,p_proposed:candidate});
  if(error){
   const latest=await supabase.from('group_counts').select('*').eq('id',expected.id).maybeSingle();
   if(!latest.error&&latest.data)await rememberGroupConflict(expected,latest.data,'La versión o autorización cambió. Revisa nuevamente.');
   throw Error(error.message);
  }
  const remote=Array.isArray(data)?data[0]:data;
  const verified=await getCurrentProfile();
  if(!verified?.active||verified.id!==user.id||verified.role!==user.role)throw Error('La decisión fue enviada, pero cambió la sesión. Revisa al volver a ingresar.');
  await confirmResolvedCountLocally(expected,remote,profile,choice);
  return remote;
 });
}
