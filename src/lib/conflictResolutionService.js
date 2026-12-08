import {getCurrentProfile} from './authService.js';
import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {readConflictForResolution,acceptRemoteCountLocally} from './db.js';

export async function resolveObservedRemoteConflict(user,row,reason){
 if(!isSupabaseConfigured||!navigator.onLine||user?.role!=='admin')throw Error('Se requiere conexión y una sesión administrativa.');
 const locks=globalThis.navigator?.locks;
 if(!locks)throw Error('Este navegador no admite el bloqueo de sincronización requerido. Utiliza un navegador compatible.');
 return locks.request('inventario-almacen-sync',{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Existe otra sincronización en curso. Intenta nuevamente cuando termine.');
  const profile=await getCurrentProfile();
  if(!profile||profile.role!=='admin'||profile.id!==user.id)throw Error('No se pudo validar la cuenta administrativa.');
  const expected=await readConflictForResolution(row.id,row.localRevision,row.conflictSignature);
  const {data:remote,error}=await supabase.from('group_counts').select('*').eq('id',row.id).maybeSingle();
  if(error)throw Error(error.message);
  if(!remote)throw Error('El servidor no devuelve el conteo. No se cambió la copia local.');
  return acceptRemoteCountLocally(expected,remote,profile,reason);
 });
}
