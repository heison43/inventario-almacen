import {useEffect,useRef,useState} from 'react';
import {openDB} from 'idb';
import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {getCurrentProfile} from './authService.js';
import {bogotaDate,validTeamShift,validTeamSnapshot,captureTeamValue} from './countTeamRules.js';
const env=import.meta.env||{};
export const countTeamEnabled=env.VITE_ENABLE_TEAM_ROSTER==='true'&&isSupabaseConfigured;
let database;
function db(){if(!database)database=openDB('inventario-equipos-cache-v1',1,{upgrade(d){d.createObjectStore('teams');}}).catch(e=>{database=null;throw e;});return database;}
export function useCountTeam(user,location,closed){
 const group=location?.assigned_group||'',id=location?.id||'';
 const enabled=countTeamEnabled&&!!user?.id&&/^grupo([1-9]|1[0-9]|20)$/.test(group)&&!closed;
 const cacheKey=enabled?JSON.stringify([env.VITE_SUPABASE_URL,user.id,group]):'';
 const key=enabled?JSON.stringify([cacheKey,id]):'';
 const [state,setState]=useState({key:'',date:bogotaDate(),shift:'',snapshot:null,message:'',busy:false});
 const generation=useRef(0);
 const current=state.key===key?state:{key,date:bogotaDate(),shift:'',snapshot:null,message:'',busy:false};
 async function fetchTeam(date,shift,cached=null){
  const token=++generation.current;
  if(!key||!validTeamShift(date,shift)){setState({key,date,shift,snapshot:null,message:'Selecciona la fecha y el turno vigentes.',busy:false});return;}
  const fallback=validTeamSnapshot(cached)&&cached.group_code===group&&cached.work_date===date&&cached.shift===shift?cached:null;
  setState({key,date,shift,snapshot:null,busy:true,message:'Verificando integrantes…'});
  try{
   if(!navigator.onLine)throw Error('Sin conexión');
   const profile=await getCurrentProfile();
   if(!profile?.active||profile.id!==user.id||profile.role!==user.role)throw Error('La cuenta cambió.');
   const {data,error}=await supabase.rpc('inventory_capture_count_team',{p_location:id,p_work_date:date,p_shift:shift});
   if(error)throw Error(error.message);
   if(data!==null&&(!validTeamSnapshot(data)||data.group_code!==group||data.work_date!==date||data.shift!==shift))throw Error('La asignación cambió. Actualiza la ubicación.');
   if(token!==generation.current)return;
   setState({key,date,shift,snapshot:data||null,busy:false,message:data?'Equipo registrado para los próximos conteos.':'No hay integrantes registrados para este grupo y turno. El conteo sigue disponible.'});
   try{await (await db()).put('teams',{date,shift,snapshot:data||null},cacheKey);}catch{}
  }catch(error){
   if(token!==generation.current)return;
   // Only reuse a previously verified roster if actually offline, never after a server authorization error.
   const offline=!navigator.onLine;
   setState({key,date,shift,snapshot:offline?fallback:null,busy:false,message:offline&&fallback?'Sin conexión: se usa el equipo descargado. Verifica que siga siendo el mismo.':'Equipo sin verificar: '+error.message+'. Puedes contar sin asignar integrantes.'});
  }
 }
 useEffect(()=>{
  const token=++generation.current;
  setState({key,date:bogotaDate(),shift:'',snapshot:null,busy:false,message:''});
  if(!key)return;
  (async()=>{
   let saved;try{saved=await (await db()).get('teams',cacheKey);}catch{}
   if(token!==generation.current||!saved||!validTeamShift(saved.date,saved.shift))return;
   await fetchTeam(saved.date,saved.shift,saved.snapshot);
  })();
  return()=>{generation.current++;};
 },[key,id]);
 return {enabled,...current,choose:(date,shift)=>fetchTeam(date,shift,current.snapshot),refresh:()=>fetchTeam(current.date,current.shift,current.snapshot),capture:now=>captureTeamValue(current.snapshot,group,now)};
}
