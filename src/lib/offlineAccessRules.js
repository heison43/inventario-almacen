// Reapertura local de contingencia, no autenticación ni validación criptográfica.
// El JWT permanece bajo control del SDK; solo se usa su identificador de sesión.
export const MAX_OFFLINE_REOPEN_AGE_MS=12*60*60*1000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sdkSessionIdentity(session){
 try{
  const token=session?.access_token;
  if(typeof token!=='string')return null;
  const payload=token.split('.')[1];
  if(!payload||payload.length>16384)return null;
  const claims=JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));
  if(!uuid.test(claims.session_id)||!uuid.test(claims.sub)||claims.sub!==session.user?.id)return null;
  const expiresAt=Math.min(Number(claims.exp),Number(session.expires_at))*1000;
  if(!Number.isFinite(expiresAt))return null;
  return {userId:claims.sub,sessionId:claims.session_id,expiresAt};
 }catch{return null;}
}

export function makeOfflineGrant(profile,identity,now){
 if(!identity||!Number.isFinite(now)||!Number.isFinite(identity.expiresAt)||identity.expiresAt<=now||!uuid.test(identity.sessionId)||!uuid.test(identity.userId))return null;
 if(profile?.role!=='contador'||profile.active!==true||profile.id!==identity.userId||!String(profile.email||'').trim())return null;
 return {version:1,verifiedAt:now,sessionId:identity.sessionId,profile:{id:profile.id,name:String(profile.name||''),email:String(profile.email),role:'contador',active:true}};
}

export function evaluateOfflineGrant({grant,identity,now,offline,enabled}){
 if(!enabled||offline!==true||!identity||grant?.version!==1)return null;
 if(!Number.isFinite(now)||!Number.isFinite(grant.verifiedAt)||now<grant.verifiedAt||now-grant.verifiedAt>MAX_OFFLINE_REOPEN_AGE_MS)return null;
 if(!Number.isFinite(identity.expiresAt)||identity.expiresAt<=now||identity.sessionId!==grant.sessionId)return null;
 if(!makeOfflineGrant(grant.profile,identity,now))return null;
 return {...grant.profile};
}

export function sessionChanged(previous,event,identity){
 if(!previous)return false;
 if(event==='SIGNED_OUT')return true;
 if(!identity)return ['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED','PASSWORD_RECOVERY'].includes(event);
 return identity.userId!==previous.userId||Boolean(previous.sessionId&&identity.sessionId!==previous.sessionId);
}
