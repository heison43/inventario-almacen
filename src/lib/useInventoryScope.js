import {useEffect,useRef,useState} from 'react';
import {listInventoryPeriods,periodLookupEnabled} from './periodLookup.js';
import {activeInventoryPeriods} from './inventoryPeriodRules.js';

const project=import.meta.env.VITE_SUPABASE_URL||'';
function cacheKey(user){return 'inventory-periods-v1:'+project+':'+user.id+':'+user.role;}
function readCache(user){
 try{const value=JSON.parse(localStorage.getItem(cacheKey(user))||'null');return Array.isArray(value?.periods)?value.periods:[];}catch{return [];}
}
export function useInventoryScope(user){
 const identity=user?.id?cacheKey(user):'';
 const [state,setState]=useState({identity:'',periods:[],ready:false,offline:false,error:''});
 const [selected,setSelected]=useState({identity:'',id:''});
 const request=useRef(0);
 useEffect(()=>{
  if(!periodLookupEnabled||!user?.id)return;
  let alive=true;
  async function refresh(){
   const token=++request.current;
   const offline=navigator.onLine===false;
   try{
    const periods=offline?readCache(user):await listInventoryPeriods(user);
    if(!alive||token!==request.current)return;
    if(!offline)try{localStorage.setItem(cacheKey(user),JSON.stringify({periods,verifiedAt:new Date().toISOString()}));}catch{}
    setState({identity,periods,ready:!offline||periods.length>0,offline,error:offline&&!periods.length?'Conéctate para verificar los inventarios antes de contar.':''});
    setSelected(old=>{
     if(old.identity===identity&&activeInventoryPeriods(periods).some(p=>p.id===old.id))return old;
     const active=activeInventoryPeriods(periods);
     return {identity,id:active.length===1?active[0].id:''};
    });
   }catch(error){
    if(alive&&token===request.current)setState({identity,periods:[],ready:false,offline:false,error:'No se verificaron los inventarios: '+error.message});
   }
  }
  refresh();
  window.addEventListener('inventario-sync-completed',refresh);
  window.addEventListener('inventario-periods-changed',refresh);
  window.addEventListener('online',refresh);
  window.addEventListener('offline',refresh);
  return()=>{alive=false;request.current++;window.removeEventListener('inventario-sync-completed',refresh);window.removeEventListener('inventario-periods-changed',refresh);window.removeEventListener('online',refresh);window.removeEventListener('offline',refresh);};
 },[identity]);
 const verified=state.identity===identity&&state.ready;
 const periods=verified?state.periods:[];
 const active=activeInventoryPeriods(periods);
 const id=selected.identity===identity&&active.some(p=>p.id===selected.id)?selected.id:'';
 return {enabled:periodLookupEnabled,periods,active,id,ready:verified,offline:verified&&state.offline,error:state.identity===identity?state.error:'',select(id){setSelected({identity,id:active.some(p=>p.id===id)?id:''});}};
}
