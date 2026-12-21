export const historicalTables={locations:'campaign_locations',snapshots:'inventory_snapshot',groupCounts:'group_counts',foundItems:'found_items'};
export function historyScope(project,user,period){if(!project||!user?.id||user.role!=='admin'||!period)throw Error('Identidad histórica no verificada.');return JSON.stringify([project,user.id,user.role,period]);}
export function historyKey(scope,id){return JSON.stringify([scope,id]);}
export function assertNotAborted(signal){if(signal?.aborted)throw new DOMException('Consulta cancelada','AbortError');}
export function indexHistoricalBundle(bundle){
 const map=new Map(bundle.campaigns.map(c=>[c.id,{campaign:c,locations:[],snapshots:[],groupCounts:[],foundItems:[]}]));
 for(const key of Object.keys(historicalTables))for(const r of bundle[key]){const target=map.get(r.campaign_id);if(!target)throw Error('Registro fuera del inventario seleccionado.');target[key].push(r);}
 return map;
}
export async function readHistoryPages(fetchPage,{signal,initialSize=1000}={}){
 let size=initialSize,cursor=null,retries=0;const output=[],seen=new Set();
 for(;;){
  assertNotAborted(signal);
  const {data,error}=await fetchPage(cursor,size);
  assertNotAborted(signal);
  if(error){
   if((error.code==='57014'||/statement timeout|canceling statement/i.test(error.message||''))&&size>125){size=Math.max(125,Math.floor(size/2));continue;}
   if(retries++<2&&(/fetch|network|timeout/i.test(error.message||'')||error.code==='57014')){await new Promise(r=>setTimeout(r,300*retries));continue;}
   throw Error(error.message||'No se pudo completar la descarga histórica.');
  }
  retries=0;
  if(!Array.isArray(data))throw Error('Respuesta histórica inválida.');
  if(!data.length)return output;
  for(const row of data){if(typeof row.id!=='string'||seen.has(row.id))throw Error('Paginación histórica inconsistente.');seen.add(row.id);output.push(row);}
  cursor=data[data.length-1].id;
  // Continue until an empty page, even if API row limit is below requested size.
 }
}
export async function runHistoryTasks(tasks,limit=3,signal){
 let next=0,failure;const results=new Array(tasks.length);
 await Promise.all(Array.from({length:Math.min(limit,tasks.length)},async()=>{while(!failure){try{assertNotAborted(signal);const i=next++;if(i>=tasks.length)return;results[i]=await tasks[i]();}catch(e){failure=e;return;}}}));
 if(failure)throw failure;
 return results;
}
