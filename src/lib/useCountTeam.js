import {useEffect,useRef,useState} from 'react';
import {openDB} from 'idb';
import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {getCurrentProfile} from './authService.js';
import {bogotaDate,validTeamShift,validTeamSnapshot,restoreTeamChoice,teamChoiceReady,captureTeamForWrite} from './countTeamRules.js';
const env=import.meta.env||{};
export const countTeamEnabled=env.VITE_ENABLE_TEAM_ROSTER==='true'&&isSupabaseConfigured;
let database;
const sessionChoices=new Map();
function db(){if(!database)database=openDB('inventario-equipos-cache-v1',1,{upgrade(d){d.createObjectStore('teams');}}).catch(e=>{database=null;throw e;});return database;}
const initial=(key,busy=false)=>({key,date:bogotaDate(),shift:'',snapshot:null,withoutTeam:false,message:'',busy,editing:false});
async function persist(key,choice){
 sessionChoices.set(key,choice);
 try{await (await db()).put('teams',choice,key);}catch{}
}
export function useCountTeam(user,location,closed){
 const group=location?.assigned_group||'',id=location?.id||'';
 const enabled=countTeamEnabled&&!!user?.id&&/^grupo([1-9]|1[0-9]|20)$/.test(group)&&!closed;
 const cacheKey=enabled?JSON.stringify([env.VITE_SUPABASE_URL,user.id,group]):'';
 const key=enabled?JSON.stringify([cacheKey,id]):'';
 const [state,setState]=useState(()=>initial('',false));
 const generation=useRef(0);
 const current=state.key===key?state:initial(key,enabled);
 const ready=enabled&&teamChoiceReady(current,group)&&!current.busy;
 async function fetchTeam(date,shift,cached=null,withoutTeam=false){
  const token=++generation.current;
  if(!key||!validTeamShift(date,shift)){setState({...initial(key),date,shift,editing:true,message:'Selecciona la fecha y el turno vigentes.'});return;}
  const previous=restoreTeamChoice({date,shift,snapshot:cached,withoutTeam},group);
  setState({...initial(key,true),date,shift,message:'Verificando integrantes…'});
  try{
   if(!navigator.onLine)throw Error('Sin conexión');
   const profile=await getCurrentProfile();
   if(!profile?.active||profile.id!==user.id||profile.role!==user.role)throw Error('La cuenta cambió.');
   const {data,error}=await supabase.rpc('inventory_capture_count_team',{p_location:id,p_work_date:date,p_shift:shift});
   if(error)throw Error(error.message);
   if(data!==null&&(!validTeamSnapshot(data)||data.group_code!==group||data.work_date!==date||data.shift!==shift))throw Error('La asignación cambió. Actualiza la ubicación.');
   if(token!==generation.current)return;
   const choice={date,shift,snapshot:data||null,withoutTeam:!data&&previous?.withoutTeam===true};
   await persist(cacheKey,choice);
   if(token!==generation.current)return;
   setState({...initial(key),...choice,message:data?'Equipo verificado.':choice.withoutTeam?'Conteo sin integrantes por decisión expresa.':'No hay integrantes registrados para este grupo y turno.'});
  }catch(error){
   if(token!==generation.current)return;
   const offline=!navigator.onLine;
   const choice={date,shift,snapshot:offline?previous?.snapshot||null:null,withoutTeam:offline&&previous?.withoutTeam===true};
   setState({...initial(key),...choice,message:choice.snapshot?'Sin conexión: equipo previamente verificado.':choice.withoutTeam?'Sin conexión: conteo sin integrantes.':'Equipo sin verificar: '+error.message});
  }
 }
 useEffect(()=>{
  const token=++generation.current;
  setState(initial(key,enabled));
  if(!key)return;
  (async()=>{
   let saved=sessionChoices.get(cacheKey);
   if(!saved)try{saved=await (await db()).get('teams',cacheKey);}catch{}
   if(token!==generation.current)return;
   const choice=restoreTeamChoice(saved,group);
   if(!choice){setState(initial(key));return;}
   await fetchTeam(choice.date,choice.shift,choice.snapshot,choice.withoutTeam);
  })();
  return()=>{generation.current++;};
 },[key]);
 async function skip(){
  if(!enabled||current.busy||!validTeamShift(current.date,current.shift))return;
  const token=++generation.current;
  const choice={date:current.date,shift:current.shift,snapshot:null,withoutTeam:true};
  setState({...initial(key,true),...choice,message:'Guardando selección…'});
  await persist(cacheKey,choice);
  if(token!==generation.current)return;
  setState({...initial(key),...choice,message:'Conteo sin integrantes por decisión expresa.'});
 }
 return {enabled,...current,ready,choose:(date,shift)=>fetchTeam(date,shift,current.date===date&&current.shift===shift?current.snapshot:null),refresh:()=>fetchTeam(current.date,current.shift,current.snapshot,current.withoutTeam),edit:()=>setState(s=>s.key===key?{...s,editing:!s.editing}:s),skip,capture:now=>captureTeamForWrite({enabled,choice:current,group,busy:current.busy},now)};
}
