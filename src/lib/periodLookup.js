import * as XLSX from 'xlsx';
import {historyScope,historicalTables,readHistoryPages,runHistoryTasks,indexHistoricalBundle,assertNotAborted} from './historicalReadRules.js';
import {readHistoryCache,storeHistoryCache,clearHistoryCache} from './historicalCache.js';
import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {getCurrentProfile} from './authService.js';
import {buildMaterialLookupFromRows,buildReconciliationWorkbook} from './reconciliation.js';
import {summarizeByPeriodAndUnit} from './periodLookupRules.js';
import {validateCycleDraft,validateGeneralDraft,visibleLookupCampaigns,makeActiveWriteScope,scopeHistoricalRows} from './inventoryPeriodRules.js';
import {validatePeriodTransition,assertLocalCloseReady} from './periodLifecycleRules.js';
import {getPendingInventorySummary,listGroupConflicts,listCampaigns,listReviewBatches} from './db.js';
import {listOwnerEvidence} from './photoEvidence.js';
import {photoWasConfirmed} from './photoRemoteRules.js';

export const periodLookupEnabled=import.meta.env.VITE_ENABLE_INVENTORY_PERIODS==='true'&&isSupabaseConfigured;
const pageSize=500;
async function allRows(table,filter){
 const rows=[];
 for(let start=0;;start+=pageSize){
  const {data,error}=await filter(supabase.from(table).select('*')).order('id',{ascending:true}).range(start,start+pageSize-1);
  if(error)throw Error(table+': '+error.message);
  rows.push(...(data||[]));
  if((data||[]).length<pageSize)return rows;
 }
}
async function rowsByIds(table,ids){
 const rows=[];
 for(let i=0;i<ids.length;i+=50)rows.push(...await allRows(table,q=>q.in('id',ids.slice(i,i+50))));
 return rows;
}
async function verifiedUser(user){
 const p=await getCurrentProfile();
 if(!p?.active||p.id!==user?.id||p.role!==user?.role)throw Error('No se confirmó la cuenta activa.');
}
export async function listInventoryPeriods(user){
 await verifiedUser(user);
 return allRows('inventory_periods',q=>q.neq('status','cancelled'));
}
export async function createCyclicInventory(user,draft){
 await verifiedUser(user);
 if(user.role!=='admin')throw Error('Solo un administrador puede crear inventarios cíclicos.');
 const payload=validateCycleDraft(draft);
 const {data,error}=await supabase.from('inventory_periods').insert(payload).select('*').single();
 if(error)throw Error(error.message);
 if(!data?.id||data.kind!=='cyclic'||data.status!=='active')throw Error('No se confirmó la creación del inventario. Actualiza el listado antes de reintentar.');
 return data;
}

export async function queryInventoryPeriods(user,materialCode,selected='all'){
 await verifiedUser(user);
 const code=String(materialCode||'').trim();
 if(!code||code.length>100)throw Error('Ingresa un código válido.');
 const periods=await listInventoryPeriods(user);
 if(selected!=='all'&&!periods.some(p=>p.id===selected))throw Error('El período no está disponible.');
 // Query exact code using the authenticated client and existing RLS; no full
 // historical download, no pending writes, no privileged RPC.
 const [snapshots,groupCounts,foundItems]=await Promise.all(['inventory_snapshot','group_counts','found_items'].map(table=>allRows(table,q=>q.eq('material_code',code))));
 const all=[...snapshots,...groupCounts,...foundItems];
 const campaigns=await rowsByIds('campaigns',[...new Set(all.map(r=>r.campaign_id).filter(Boolean))]);
 const known=new Set(periods.map(p=>p.id));
 const visibleCampaigns=visibleLookupCampaigns(campaigns,periods,user.role);
 const allowed=new Set(visibleCampaigns.filter(c=>known.has(c.inventory_period)&&(selected==='all'||c.inventory_period===selected)).map(c=>c.id));
 const scope=rows=>rows.filter(r=>allowed.has(r.campaign_id));
 const locations=await rowsByIds('campaign_locations',[...new Set(scope(all).map(r=>r.location_id).filter(Boolean))]);
 const visibleLocations=new Set(locations.map(l=>l.id));
 const visible=rows=>scope(rows).filter(r=>r.location_id?visibleLocations.has(r.location_id):user.role==='admin');
 const result=buildMaterialLookupFromRows({snapshots:visible(snapshots),groupCounts:visible(groupCounts),foundItems:visible(foundItems),locations,campaigns});
 await verifiedUser(user);
 return {rows:result.rows,periods,summary:summarizeByPeriodAndUnit(result.rows,periods),blindExcluded:campaigns.length-visibleCampaigns.length};
}
export function exportPeriodLookup(result,code){
 const workbook=buildReconciliationWorkbook(result.rows);
 const base=XLSX.utils.sheet_to_json(workbook.Sheets.Conciliacion,{header:1,defval:''});
 const data=[['Período',...(base[0]||[])],...base.slice(1).map((row,i)=>[result.rows[i].inventory_period,...row])];
 const originalCols=workbook.Sheets.Conciliacion['!cols'];
 workbook.Sheets.Conciliacion=XLSX.utils.aoa_to_sheet(data);
 if(originalCols)workbook.Sheets.Conciliacion['!cols']=[{wch:18},...originalCols];
 const summary=result.summary.map(x=>({Periodo:x.period,UM:x.unit,Registros:x.rows,Pendientes:x.pending,SistemaTotal:x.system??'',SistemaContado:x.countedSystem??'',FisicoContado:x.physical??'',DiferenciaContada:x.difference??'',Solapamientos:x.overlaps,Nota:x.overlaps?'Totales no calculados: ubicación repetida entre campañas':'Sin solapamientos detectados'}));
 XLSX.utils.book_append_sheet(workbook,XLSX.utils.json_to_sheet(summary),'Por periodo y UM');
 XLSX.writeFile(workbook,'consulta-periodos-'+String(code).replace(/[^a-zA-Z0-9_-]/g,'_')+'.xlsx');
}

export async function checkPeriodCloseReadiness(user,periodId){
 await verifiedUser(user);
 if(user.role!=='admin'||!periodId)throw Error('Selecciona un inventario con cuenta administrativa.');
 const {data,error}=await supabase.rpc('inventory_period_close_readiness',{p_period:periodId});
 if(error)throw Error(error.message);
 if(data?.period!==periodId||typeof data.server_ready!=='boolean')throw Error('Diagnóstico no verificable.');
 return data;
}

export async function transitionInventoryPeriod(user,periodId,action,input){
 await verifiedUser(user);
 if(user.role!=='admin'||!periodId)throw Error('Se requiere administrador.');
 const draft=validatePeriodTransition(action,input);
 if(action==='archive'){
  const project=String(import.meta.env.VITE_SUPABASE_URL||'').replace(/\/$/,'');
  const [pending,conflicts,photos]=await Promise.all([getPendingInventorySummary(),listGroupConflicts(),listOwnerEvidence(user)]);
  assertLocalCloseReady({pending:pending.total,conflicts:conflicts.length,photos:photos.filter(p=>!photoWasConfirmed(p,project)).length});
 }
 const {data,error}=await supabase.rpc('inventory_transition_period',{p_period:periodId,p_action:action,p_reason:draft.reason,p_cut_date:draft.cut_date,p_devices_checked:draft.devices_checked,p_attestation:draft.attestation});
 if(error)throw Error(error.message+'. Si se interrumpió la conexión, actualiza los inventarios antes de reintentar.');
 if(data?.period?.id!==periodId||data.period.status!==(action==='activate'?'active':'archived')||!data.audit_id)throw Error('No se confirmó la transición; actualiza antes de reintentar.');
 return data;
}
export async function listPeriodHistory(user){
 await verifiedUser(user);
 if(user.role!=='admin')throw Error('Se requiere administrador.');
 return allRows('inventory_period_history',q=>q);
}

export async function verifyBackupRecoveryScope(user,backup){
 await verifiedUser(user);
 if(user.role!=='admin')throw Error('Se requiere administrador.');
 const [periods,local,remote]=await Promise.all([listInventoryPeriods(user),listCampaigns(),allRows('campaigns',q=>q)]);
 const scope=makeActiveWriteScope(periods,local,remote);
 if(backup.projectUrl!==String(import.meta.env.VITE_SUPABASE_URL||'').replace(/\/$/,''))throw Error('El respaldo no identifica este proyecto. Conserva el archivo y solicita revisión administrativa.');
 return scope;
}

export async function createGeneralInventory(user,draft){
 await verifiedUser(user);
 if(user.role!=='admin')throw Error('Solo un administrador puede crear inventarios generales.');
 const values=validateGeneralDraft(draft);
 const {data,error}=await supabase.rpc('inventory_create_general',{p_name:values.name,p_cut_date:values.cut_date,p_notes:values.notes});
 if(error)throw Error(error.message);
 const row=Array.isArray(data)?data[0]:data;
 if(!row?.id||row.kind!=='general'||row.status!=='planned')throw Error('No se confirmó la creación. Actualiza el listado antes de reintentar.');
 return row;
}

export async function listDeletableInventoryPeriods(user){
 await verifiedUser(user);
 if(user.role!=='admin')return [];
 const {data,error}=await supabase.rpc('inventory_deletable_periods');
 if(error)throw Error(error.message);
 if(!Array.isArray(data)||data.some(id=>typeof id!=='string'))throw Error('No se pudo verificar cuáles inventarios están vacíos.');
 return data;
}
export async function cancelEmptyInventory(user,periodId,reason){
 await verifiedUser(user);
 if(user.role!=='admin'||!periodId)throw Error('Se requiere administrador.');
 reason=String(reason||'').trim();
 if(reason.length<10||reason.length>500)throw Error('Indica un motivo de 10 a 500 caracteres.');
 const project=String(import.meta.env.VITE_SUPABASE_URL||'').replace(/\/$/,'');
 const [pending,conflicts,photos,campaigns,reviews]=await Promise.all([getPendingInventorySummary(),listGroupConflicts(),listOwnerEvidence(user),listCampaigns(),listReviewBatches()]);
 assertLocalCloseReady({pending:pending.total,conflicts:conflicts.length,photos:photos.filter(p=>!photoWasConfirmed(p,project)).length});
 if([...campaigns,...reviews].some(c=>c.inventory_period===periodId))throw Error('Hay campañas o revisiones en la copia local. No se eliminará el inventario.');
 const {data,error}=await supabase.rpc('inventory_cancel_empty_period',{p_period:periodId,p_reason:reason});
 if(error)throw Error(error.message+'. Actualiza el listado antes de reintentar.');
 if(data?.period?.id!==periodId||data.period.status!=='cancelled'||!data.audit_id)throw Error('No se confirmó la eliminación. Actualiza el listado antes de reintentar.');
 return data;
}

export async function listReportCampaigns(user){
 await verifiedUser(user);
 if(user.role!=='admin')throw Error('Se requiere administrador.');
 return allRows('campaigns',q=>q);
}
async function verifyArchived(user,periodId){
 await verifiedUser(user);
 if(user.role!=='admin')throw Error('Selecciona un inventario histórico con una cuenta administrativa.');
 const {data,error}=await supabase.from('inventory_periods').select('id,status').eq('id',periodId).maybeSingle();
 if(error)throw Error(error.message);
 if(data?.id!==periodId||data.status!=='archived')throw Error('El inventario histórico no está disponible.');
}
export async function listHistoricalCampaigns(user,periodId){
 await verifyArchived(user,periodId);
 return allRows('campaigns',q=>q.eq('inventory_period',periodId));
}
// Historical cache is independent of the operational database. Always verify live authorization before reading it.
export async function invalidateHistoricalCache(user,periodId){
 await verifyArchived(user,periodId);
 return clearHistoryCache(historyScope(import.meta.env.VITE_SUPABASE_URL,user,periodId));
}
export async function readHistoricalBundle(user,periodId,requestedIds=null,{signal,onProgress,force=false}={}){
 const campaigns=(await listHistoricalCampaigns(user,periodId)).filter(c=>requestedIds===null||requestedIds.includes(c.id));
 const ids=campaigns.map(c=>c.id);
 if(requestedIds!==null&&new Set(requestedIds).size!==ids.length)throw Error('Hay campañas que no pertenecen al inventario histórico.');
 const scope=historyScope(import.meta.env.VITE_SUPABASE_URL,user,periodId);
 assertNotAborted(signal);
 const cached=force?new Map():await readHistoryCache(scope,ids);
 const missing=campaigns.filter(c=>!cached.has(c.id));
 let completed=cached.size,cacheSaved=true;
 onProgress?.({completed,total:ids.length,cached:cached.size});
 const originalCached=cached.size;
 // Each batch is complete before publication to cache; interrupted pages never become a valid campaign.
 const tasks=[];
 for(let i=0;i<missing.length;i+=10){
  const chunk=missing.slice(i,i+10),chunkIds=chunk.map(c=>c.id);
  tasks.push(async()=>{
   const output={campaigns:chunk.map(c=>({...c,sync_status:'synced'}))};
   // Limit concurrent HTTP queries globally to three batch workers.
   for(const [key,table] of Object.entries(historicalTables)){
    const rows=await readHistoryPages((cursor,size)=>{
     let q=supabase.from(table).select('*').in('campaign_id',chunkIds).order('id',{ascending:true}).limit(size);
     if(cursor!==null)q=q.gt('id',cursor);
     if(signal)q=q.abortSignal(signal);
     return q;
    },{signal});
    output[key]=scopeHistoricalRows(rows,chunkIds);
   }
   assertNotAborted(signal);
   await verifyArchived(user,periodId);
   assertNotAborted(signal);
   const entries=[...indexHistoricalBundle(output).values()];
   if(!await storeHistoryCache(scope,entries,signal))cacheSaved=false;
   for(const row of entries)cached.set(row.campaign.id,row);
   completed+=entries.length;
   if(!signal?.aborted)onProgress?.({completed,total:ids.length,cached:originalCached});
  });
 }
 await runHistoryTasks(tasks,3,signal);
 await verifyArchived(user,periodId);assertNotAborted(signal);
 const output={campaigns:campaigns.map(c=>({...c,sync_status:'synced'})),locations:[],snapshots:[],groupCounts:[],foundItems:[],cacheInfo:{cached:originalCached,downloaded:missing.length,persisted:cacheSaved}};
 for(const id of ids){const row=cached.get(id);if(!row)throw Error('Descarga histórica incompleta.');for(const k of Object.keys(historicalTables))output[k].push(...row[k]);}
 return output;
}
export async function listHistoricalReviewBatches(user,periodId){
 await verifyArchived(user,periodId);
 return allRows('review_batches',q=>q.eq('inventory_period',periodId));
}
export async function readHistoricalReview(user,periodId,batchId){
 const batch=(await listHistoricalReviewBatches(user,periodId)).find(b=>b.id===batchId);
 if(!batch)throw Error('Grupo de revisión histórico no disponible.');
 const [items,wmsRows,recounts,recountLines]=await Promise.all(['review_items','review_wms_stock','review_recounts','review_recount_lines'].map(t=>allRows(t,q=>q.eq('batch_id',batchId))));
 await verifyArchived(user,periodId);
 return {batch,items,wmsRows,recounts,recountLines};
}
