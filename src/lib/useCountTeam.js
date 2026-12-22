import {useEffect,useState} from 'react';
import {countTeamEnabled,readCurrentTeams,refreshCurrentTeams} from './currentTeamCache.js';
import {captureCurrentTeamValue} from './countTeamRules.js';
export {countTeamEnabled};
const initial=(key,busy)=>({key,busy,snapshot:null,shift:null,downloadedAt:null,message:''});
export function useCountTeam(user,location,closed){
 const group=location?.assigned_group||'',id=location?.id||'';
 const enabled=countTeamEnabled&&!!user?.id&&/^grupo([1-9]|1[0-9]|20)$/.test(group)&&!closed;
 const key=enabled?JSON.stringify([user.id,group,id]):'';
 const [state,setState]=useState(()=>initial('',false));
 const current=state.key===key?state:initial(key,enabled);
 useEffect(()=>{
  let disposed=false,version=0;
  if(!key){setState(initial('',false));return;}
  async function load(){
   const token=++version;
   setState(s=>s.key===key?{...s,busy:true}:initial(key,true));
   let bundle=null,offline=!navigator.onLine,warning='';
   try{
    if(offline)bundle=await readCurrentTeams(user);
    else bundle=await refreshCurrentTeams(user);
   }catch(error){
    offline=!navigator.onLine;
    if(offline)bundle=await readCurrentTeams(user);
    else warning='No se pudo verificar el equipo: '+error.message;
   }
   if(disposed||token!==version)return;
   const row=bundle?.rows.find(r=>r.group_code===group);
   const snapshot=row?.snapshot||null;
   setState({key,busy:false,snapshot,shift:row?.shift||null,downloadedAt:bundle?.downloadedAt||null,
    message:warning||(snapshot?(offline?'Sin conexión: último equipo sincronizado.':'Equipo asignado por administración.'):(offline?'Sin equipo disponible en este dispositivo.':'No hay integrantes vigentes para este grupo.'))});
  }
  load();
  const sync=()=>load();
  window.addEventListener('inventario-sync-completed',sync);
  window.addEventListener('online',sync);
  return()=>{disposed=true;version++;window.removeEventListener('inventario-sync-completed',sync);window.removeEventListener('online',sync);};
 },[key]);
 return {enabled,...current,ready:enabled&&!current.busy,capture:now=>{
  if(!enabled)return null;
  if(current.busy)throw Error('Espera a que se cargue automáticamente el equipo de conteo.');
  return captureCurrentTeamValue(current.snapshot,group,now);
 }};
}
