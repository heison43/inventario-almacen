import {openDB} from 'idb';
import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {validTeamSnapshot} from './countTeamRules.js';
const env=import.meta.env||{};
export const countTeamEnabled=env.VITE_ENABLE_TEAM_ROSTER==='true'&&isSupabaseConfigured;
const keyFor=user=>JSON.stringify([env.VITE_SUPABASE_URL,user.id]);
const memory=new Map(),inFlight=new Map();
let database;
function db(){if(!database)database=openDB('inventario-equipos-vigentes-v1',1,{upgrade(d){d.createObjectStore('teams');}}).catch(e=>{database=null;throw e;});return database;}
export async function readCurrentTeams(user){
 if(!user?.id)return null;
 const key=keyFor(user);
 if(memory.has(key))return memory.get(key);
 try{const value=await (await db()).get('teams',key);if(value?.rows&&Array.isArray(value.rows)){if(!memory.has(key))memory.set(key,value);return memory.get(key);}}catch{}
 return null;
}
export async function refreshCurrentTeams(user){
 if(!countTeamEnabled||!user?.id)return null;
 const key=keyFor(user);
 if(inFlight.has(key))return inFlight.get(key);
 const task=(async()=>{
  if(!navigator.onLine)throw Error('Sin conexión');
  const {data:session,error:sessionError}=await supabase.auth.getSession();
  if(sessionError||session?.session?.user?.id!==user.id)throw Error('No se confirmó la cuenta del dispositivo.');
  const {data,error}=await supabase.rpc('inventory_list_current_count_teams');
  if(error)throw Error(error.message);
  if(!Array.isArray(data)||data.length>20||new Set(data.map(r=>r.group_code)).size!==data.length||data.some(r=>!/^grupo([1-9]|1[0-9]|20)$/.test(r.group_code)||!['dia','noche'].includes(r.shift)||!Number.isFinite(Date.parse(r.updated_at))||(r.snapshot!==null&&(!validTeamSnapshot(r.snapshot)||r.snapshot.group_code!==r.group_code||r.snapshot.shift!==r.shift))))throw Error('Configuración de equipos no válida.');
  const {data:after}=await supabase.auth.getSession();
  if(after?.session?.user?.id!==user.id)throw Error('La cuenta cambió durante la consulta.');
  const value={rows:data.map(({group_code,shift,updated_at,snapshot})=>({group_code,shift,updated_at,snapshot})),downloadedAt:new Date().toISOString()};
  // Commit complete replacement, including cleared groups; no merge with stale cache.
  await (await db()).put('teams',value,key);
  memory.set(key,value);
  return value;
 })();
 inFlight.set(key,task);
 try{return await task;}finally{if(inFlight.get(key)===task)inFlight.delete(key);}
}
