import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {sdkSessionIdentity,makeOfflineGrant,evaluateOfflineGrant} from './offlineAccessRules.js';

const env=import.meta.env||{};
export const offlineReopenEnabled=isSupabaseConfigured&&env.VITE_ENABLE_ACCOUNT_CACHE==='true'&&env.VITE_ENABLE_OFFLINE_REOPEN==='true';
const KEY='inventario-almacen-offline-grant-v1:'+String(env.VITE_SUPABASE_URL||'').replace(/\/$/,'');

export function clearOfflineGrant(){
 try{localStorage.removeItem(KEY);}catch{}
}

export async function rememberVerifiedOfflineAccess(profile){
 if(!offlineReopenEnabled)return null;
 clearOfflineGrant();
 if(!navigator.onLine||!profile)return null;
 try{
  const before=await supabase.auth.getSession();
  const identity=sdkSessionIdentity(before.data?.session);
  if(before.error||!identity||identity.userId!==profile.id)return null;
  // Consulta de identidad al servidor antes de emitir la autorización local.
  const verified=await supabase.auth.getUser();
  if(verified.error||verified.data?.user?.id!==profile.id)return null;
  const after=await supabase.auth.getSession();
  const latest=sdkSessionIdentity(after.data?.session);
  if(after.error||!latest||latest.userId!==identity.userId||latest.sessionId!==identity.sessionId)return null;
  const grant=makeOfflineGrant(profile,latest,Date.now());
  if(grant)localStorage.setItem(KEY,JSON.stringify(grant));
  return latest;
 }catch{return null;}
}

export async function restoreOfflineAccess(){
 if(!offlineReopenEnabled||navigator.onLine!==false)return null;
 try{
  const grant=JSON.parse(localStorage.getItem(KEY)||'null');
  if(!grant)return null;
  const result=await supabase.auth.getSession();
  if(result.error)return null;
  const identity=sdkSessionIdentity(result.data?.session);
  const profile=evaluateOfflineGrant({grant,identity,now:Date.now(),offline:navigator.onLine===false,enabled:offlineReopenEnabled});
  return profile?{profile,identity}:null;
 }catch{return null;}
}
