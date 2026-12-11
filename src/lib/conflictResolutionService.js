import {getCurrentProfile} from './authService.js';
import {supabase,isSupabaseConfigured,createSupervisorReviewClient} from './supabaseClient.js';
import {readConflictForResolution,acceptRemoteCountLocally} from './db.js';
import {locationIsClosed} from './countIntegrity.js';

async function verifyOperator(user){
 const profile=await getCurrentProfile();
 if(!profile||!profile.active||profile.id!==user.id||profile.role!==user.role)throw Error('La sesión operativa cambió. No se modificó el conflicto.');
 return profile;
}
export async function resolveObservedRemoteConflict(user,row,reason,authorization=null){
 if(!isSupabaseConfigured||!navigator.onLine||!['admin','contador'].includes(user?.role))throw Error('Se requiere conexión y una sesión operativa válida.');
 const locks=globalThis.navigator?.locks;
 if(!locks)throw Error('Este navegador no admite el bloqueo de sincronización requerido. Utiliza un navegador compatible.');
 return locks.request('inventario-almacen-sync',{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Existe otra sincronización en curso. Intenta nuevamente cuando termine.');
  const operator=await verifyOperator(user);
  const expected=await readConflictForResolution(row.id,row.localRevision,row.conflictSignature);
  let reviewClient;
  try{
   let profile=operator,client=supabase;
   if(operator.role!=='admin'){
    if(!authorization?.email?.trim()||!authorization?.password)throw Error('El supervisor debe autorizar presencialmente esta decisión.');
    reviewClient=createSupervisorReviewClient();
    const signed=await reviewClient.auth.signInWithPassword({email:authorization.email.trim(),password:authorization.password});
    authorization.password='';
    if(signed.error||!signed.data?.user?.id)throw Error('No se pudo autenticar al supervisor.');
    const verified=await reviewClient.auth.getUser();
    if(verified.error||verified.data?.user?.id!==signed.data.user.id)throw Error('No se pudo verificar la identidad del supervisor.');
    const check=await reviewClient.from('profiles').select('id,email,role,active').eq('id',verified.data.user.id).maybeSingle();
    if(check.error||!check.data||check.data.role!=='admin'||!check.data.active)throw Error('Se requiere un supervisor con perfil administrativo activo.');
    profile={...check.data,email:check.data.email||verified.data.user.email};
    client=reviewClient;
   }else{
    const verified=await supabase.auth.getUser();
    if(verified.error||verified.data?.user?.id!==operator.id)throw Error('No se pudo verificar la sesión administrativa.');
   }
   const [remoteResult,locationResult,campaignResult]=await Promise.all([
    client.from('group_counts').select('*').eq('id',row.id).maybeSingle(),
    client.from('campaign_locations').select('id,campaign_id,status').eq('id',expected.location_id).maybeSingle(),
    client.from('campaigns').select('id,status').eq('id',expected.campaign_id).maybeSingle()
   ]);
   if(remoteResult.error||locationResult.error||campaignResult.error)throw Error('No se pudo verificar la versión del servidor.');
   if(!remoteResult.data||!locationResult.data||locationIsClosed(locationResult.data)||campaignResult.data?.status!=='activa'||locationResult.data.campaign_id!==expected.campaign_id)throw Error('La campaña o ubicación no está abierta en el servidor. No se cambió la copia local.');
   await verifyOperator(user);
   const visible=await supabase.from('group_counts').select('id,updated_at').eq('id',row.id).maybeSingle();
   if(visible.error||visible.data?.updated_at!==remoteResult.data.updated_at)throw Error('El conteo remoto cambió o ya no está disponible para la cuenta operativa.');
   return await acceptRemoteCountLocally(expected,remoteResult.data,profile,reason);
  }finally{
   if(authorization)authorization.password='';
   if(reviewClient){try{await reviewClient.auth.signOut({scope:'local'});}catch{}}
  }
 });
}
