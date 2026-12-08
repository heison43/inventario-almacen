import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_OFFLINE_REOPEN_AGE_MS,makeOfflineGrant,evaluateOfflineGrant,sdkSessionIdentity,sessionChanged} from '../src/lib/offlineAccessRules.js';
const now=1700000000000;
const profile={id:'12345678-1234-1234-1234-123456789abc',role:'contador',active:true,email:'counter@example.com',name:'Contador'};
const identity={userId:profile.id,sessionId:'87654321-4321-4321-4321-cba987654321',expiresAt:now+3600000};
const grant=makeOfflineGrant(profile,identity,now);
const input={grant,identity,now:now+1,offline:true,enabled:true};
test('solo permite reapertura del contador activo, misma sesión y autorización reciente',()=>{
 assert.deepEqual(evaluateOfflineGrant(input),profile);
 for(const changes of [{offline:false},{enabled:false},{identity:null},{identity:{...identity,sessionId:'otro'}},{identity:{...identity,userId:'otro'}},{identity:{...identity,expiresAt:now}},{now:now-1},{now:now+MAX_OFFLINE_REOPEN_AGE_MS+1,identity:{...identity,expiresAt:now+MAX_OFFLINE_REOPEN_AGE_MS+1000}},{grant:{...grant,profile:{...profile,role:'admin'}}},{grant:{...grant,profile:{...profile,active:false}}}]){
  assert.equal(evaluateOfflineGrant({...input,...changes}),null);
 }
 assert.equal(makeOfflineGrant({...profile,role:'admin'},identity,now),null);
 assert.equal(JSON.stringify(grant).includes('access_token'),false);
});
test('identificador SDK y rechazo de cambio de sesión',()=>{
 const payload=Buffer.from(JSON.stringify({session_id:identity.sessionId,sub:profile.id,exp:identity.expiresAt/1000})).toString('base64url');
 const session={access_token:'a.'+payload+'.b',expires_at:identity.expiresAt/1000,user:{id:profile.id}};
 assert.deepEqual(sdkSessionIdentity(session),identity);
 assert.equal(sdkSessionIdentity({...session,user:{id:'otro'}}),null);
 assert.equal(sdkSessionIdentity({...session,access_token:'invalid'}),null);
 assert.equal(sessionChanged(identity,'TOKEN_REFRESHED',{...identity,expiresAt:now+100000}),false);
 assert.equal(sessionChanged(identity,'SIGNED_IN',{...identity,sessionId:'otro'}),true);
 assert.equal(sessionChanged(identity,'SIGNED_OUT',null),true);
});
