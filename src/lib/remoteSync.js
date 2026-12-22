import {refreshCurrentTeams,countTeamEnabled} from './currentTeamCache.js';
import {
  listPendingDeletedRecords,
  listCampaigns,
  readPendingCountQueue,
  readPendingImportBundles,
  currentLocationWrites,
  acknowledgeSyncedRows,
  acknowledgeGroupCount,
  rememberGroupConflict,
  clearDeletedRecords,
  replaceAppUsers,
  saveAuthorizedUsers,
  saveCampaigns,
  saveFoundItems,
  saveGroupCounts,
  saveLocations,
  pruneSyncedFoundItemsMissingFromRemote,
  saveSnapshotItems,
  readSnapshotForManifest,
  applyVerifiedSnapshotLocations,
  deleteLocalCampaignCascade,
  getLocalCampaignWork,
  getPendingInventorySummary
} from './db.js';
import { isSupabaseConfigured, supabase } from './supabaseClient.js';
import { syncReviewPendingChanges } from './reviewService.js';
import { decideDeviceCountWrite, sameCountPayload } from './countConflict.js';
import {countDeviceId} from './countDevice.js';
import { equivalentImportRow,importRowDifferences,isInitialImportLocation,validateImportRelations,validateInitialImportBundle,classifyRecoveredLocation,readImportRowsByIdentity } from './importRetryRules.js';
import { planSnapshotDownload, verifySnapshotDownload } from './snapshotManifest.js';
import { activeInventoryPeriods,makeActiveWriteScope,partitionPendingQueue } from './inventoryPeriodRules.js';
import { planCounterLocationWrite } from './locationWriteRules.js';

const PAGE_SIZE = 1000;
const IN_FILTER_CHUNK = 120;

function chunkRows(rows, size = 500) {
  const chunks = [];
  for (let index = 0; index < rows.length; index += size) {
    chunks.push(rows.slice(index, index + size));
  }
  return chunks;
}

function unique(values) {
  return Array.from(new Set((values || []).filter(Boolean)));
}

function stripLocalFields(row) {
  const { sync_status, created_from_physical, local_only, sync_error, ...clean } = row || {};
  return clean;
}

async function updateInChunks(table, rows, user) {
  if (!rows?.length) return 0;
  let total = 0;
  for (const row of rows) {
    const { id, sync_status, created_at, ...patch } = row;
    if (!id) continue;
    let request;
    if(table==='campaign_locations'&&user?.role==='contador'){
      const read=await supabase.from(table).select('*').eq('id',id).maybeSingle();
      if(read.error)throw Error(table+': '+read.error.message);
      const plan=planCounterLocationWrite(row,read.data,user);
      if(plan.confirmed){total++;continue;}
      request=supabase.from(table).update(plan.patch).eq('id',id).eq('updated_at',read.data.updated_at)
        .eq('status',read.data.status);
      for(const key of ['assigned_group','assigned_to']){
        request=read.data[key]==null?request.is(key,null):request.eq(key,read.data[key]);
      }
    }else request=supabase.from(table).update(patch).eq('id',id);
    const { data, error } = await request.select('id').maybeSingle();
    if (error) throw new Error(`${table}: ${error.message}`);
    if (data?.id !== id) throw new Error(`${table}: cambio no confirmado para ${id}. Se conserva pendiente.`);
    total += 1;
  }
  return total;
}

async function deleteInChunks(table, ids) {
  if (!ids?.length) return 0;
  let total = 0;
  for (const chunk of chunkRows(ids, 250)) {
    const { error } = await supabase.from(table).delete().in('id', chunk);
    if (error) throw new Error(`${table}: ${error.message}`);
    total += chunk.length;
  }
  return total;
}

async function upsertInChunks(table, rows, options = {}) {
  if (!rows?.length) return 0;
  let total = 0;
  for (const chunk of chunkRows(rows)) {
    const { data, error } = await supabase.from(table).upsert(chunk, options).select('id');
    if (error) throw new Error(`${table}: ${error.message}`);
    const confirmed = new Set((data || []).map(row => row.id));
    if (chunk.some(row => !confirmed.has(row.id))) throw new Error(`${table}: el servidor no confirmó todos los registros. Se conservan pendientes.`);
    total += chunk.length;
  }
  return total;
}

// Envía conteos nuevos sin sustituir registros existentes. Las correcciones
// solo pueden modificar la revisión exacta sobre la que se hizo el conteo.
async function pushGroupCountsSafely(pending, user) {
  const conflicts = [];
  const deviceId=countDeviceId();
  let confirmed = 0;
  for (const chunk of chunkRows(pending, 100)) {
    const payloadById = new Map(chunk.map(sent => {
      const { sync_status, created_at, _base_updated_at, _sync_conflict, ...row } = sent;
      return [sent.id, { ...row, last_writer_device:deviceId, counted_by: row.counted_by || user?.email || '', updated_at: row.updated_at || new Date().toISOString() }];
    }));
    const { data, error } = await supabase.from('group_counts').select('*').in('id', chunk.map(row => row.id));
    if (error) throw new Error('group_counts: ' + error.message);
    const remoteById = new Map((data || []).map(row => [row.id,row]));
    const inserts = [];
    async function confirm(sent, remote) {
      if (!remote?.updated_at) throw new Error('Conteo recibido sin revisión verificable.');
      await acknowledgeGroupCount(sent, remote);
      confirmed += 1;
    }
    async function conflict(sent, remote, reason) {
      conflicts.push(sent);
      await rememberGroupConflict(sent, remote, reason);
    }
    for (const sent of chunk) {
      const payload = payloadById.get(sent.id);
      const remote = remoteById.get(sent.id);
      const decision = decideDeviceCountWrite({ ...payload, _base_updated_at: sent._base_updated_at }, remote,deviceId);
      if (decision === 'confirmed') { await confirm(sent, remote); continue; }
      if (decision === 'insert') { inserts.push(sent); continue; }
      if (decision === 'conflict') { await conflict(sent,remote,'Existe un conteo previo de otro dispositivo, de origen desconocido o con una revisión diferente. Confirma cuál conservar.'); continue; }
      // El nuevo timestamp debe diferir del anterior incluso con reloj desajustado.
      const nextTime = new Date(Math.max(Date.now(), Date.parse(remote.updated_at) + 1)).toISOString();
      const { id, ...patch } = payload;
      const updated = await supabase.from('group_counts').update({ ...patch, updated_at: nextTime })
        .eq('id', id).eq('updated_at', remote.updated_at).select('*').maybeSingle();
      if (updated.error) throw new Error('group_counts: ' + updated.error.message);
      if (!updated.data || !sameCountPayload(payload,updated.data)) {
        const latest = await supabase.from('group_counts').select('*').eq('id',id).maybeSingle();
        if (latest.error) throw new Error('group_counts: ' + latest.error.message);
        await conflict(sent,latest.data,'La revisión cambió durante el envío.');
        continue;
      }
      await confirm(sent, updated.data);
    }
    if (inserts.length) {
      const inserted = await supabase.from('group_counts')
        .upsert(inserts.map(sent => payloadById.get(sent.id)), { onConflict:'id', ignoreDuplicates:true }).select('*');
      if (inserted.error) throw new Error('group_counts: ' + inserted.error.message);
      const returned = new Map((inserted.data || []).map(row => [row.id,row]));
      const missing = inserts.filter(sent => !returned.has(sent.id));
      if (missing.length) {
        const lookup = await supabase.from('group_counts').select('*').in('id',missing.map(sent=>sent.id));
        if (lookup.error) throw new Error('group_counts: ' + lookup.error.message);
        for (const row of lookup.data || []) returned.set(row.id,row);
      }
      for (const sent of inserts) {
        const remote = returned.get(sent.id);
        if (!sameCountPayload(payloadById.get(sent.id),remote)) { await conflict(sent,remote,'Ya existe un conteo distinto o no fue confirmado.'); continue; }
        await confirm(sent, remote);
      }
    }
  }
  return {confirmed,conflicts};
}

async function selectAll(table, columns = '*', applyFilters) {
  let from = 0;
  let allRows = [];

  while (true) {
    let query = supabase.from(table).select(columns).order('id', { ascending: true }).range(from, from + PAGE_SIZE - 1);
    if (applyFilters) query = applyFilters(query);
    const { data, error } = await query;
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = data || [];
    allRows = allRows.concat(rows);
    if (rows.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return allRows;
}

async function selectAllByLocationIds(table, locationIds, columns = '*',field='location_id') {
  const ids = unique(locationIds);
  if (!ids.length) return [];
  const results = [];

  for (const idChunk of chunkRows(ids, IN_FILTER_CHUNK)) {
    const rows = await selectAll(table, columns, (query) => query.in(field, idChunk));
    results.push(...rows);
  }

  return results;
}

function allowedLocationsForUser(locations, user) {
  if (!user?.email || user?.role === 'admin') return locations || [];
  const email = String(user.email || '').trim().toLowerCase();
  return (locations || []).filter((location) => {
    const assigned = String(location.assigned_to || '').trim().toLowerCase();
    return !assigned || assigned === email;
  });
}

async function insertAndVerifyImportRows(table,rows){
 const existing=await readExistingImportRows(table,rows);
 for(const row of rows)if(existing.has(row.id)&&!equivalentImportRow(row,existing.get(row.id)))throw Error(table+': conflicto en '+row.id+' ('+importRowDifferences(row,existing.get(row.id)).join(', ')+'). No se sobrescribió el registro.');
 const missing=rows.filter(row=>!existing.has(row.id));
 for(const chunk of chunkRows(missing,30)){
  const {error}=await supabase.from(table).upsert(chunk,{onConflict:'id',ignoreDuplicates:true});
  if(error)throw Error(table+': '+error.message);
 }
 const confirmed=await readExistingImportRows(table,rows);
 const mismatch=rows.find(row=>!equivalentImportRow(row,confirmed.get(row.id)));
 if(mismatch)throw Error(table+': no se confirmó '+mismatch.id+' ('+importRowDifferences(mismatch,confirmed.get(mismatch.id)).join(', ')+'). Se conserva pendiente.');
}
async function readExistingImportRows(table,rows){
 return readImportRowsByIdentity(table,rows,{
  readByLocations:ids=>selectAllByLocationIds(table,ids),
  readByIds:async ids=>{
   const remote=[];
   for(const chunk of chunkRows(ids,30)){
    const {data,error}=await supabase.from(table).select('*').in('id',chunk);
    if(error)throw Error(table+': '+error.message);
    remote.push(...(data||[]));
   }
   return remote;
  }
 });
}
async function verifyExistingImportRows(table,rows){
 const byId=await readExistingImportRows(table,rows);
 for(const row of rows){
  const differences=importRowDifferences(row,byId.get(row.id));
  if(differences.length)throw Error(table+': base no confirmada para '+row.id+' ('+differences.join(', ')+'). No se modificó el servidor.');
 }
}
async function recoverAssignedImport({campaign,locations,snapshotItems}){
 validateImportRelations({campaign,locations,snapshotItems});
 // No insertar ni modificar registros remotos en esta recuperación.
 await verifyExistingImportRows('campaigns',[stripLocalFields(campaign)]);
 await verifyExistingImportRows('inventory_snapshot',snapshotItems.map(stripLocalFields));
 const remoteLocations=await readExistingImportRows('campaign_locations',locations);
 const confirmedLocations=[];
 for(const row of locations){
  const outcome=classifyRecoveredLocation(stripLocalFields(row),remoteLocations.get(row.id));
  if(outcome==='confirmed')confirmedLocations.push(row);
 }
 // Solo acusar recibo de la copia exacta local, que no haya cambiado durante la red.
 await acknowledgeSyncedRows('campaigns',[campaign]);
 await acknowledgeSyncedRows('snapshot',snapshotItems);
 await acknowledgeSyncedRows('locations',confirmedLocations);
 return locations.length-confirmedLocations.length;
}
export async function pushCampaignBundle({ campaign, locations, snapshotItems }) {
  if (!isSupabaseConfigured) return { ok: false, message: 'Supabase no está configurado.' };

  try {
    // Do not infer or assign a period to a pre-existing pending import.
    if(import.meta.env?.VITE_ENABLE_INVENTORY_PERIODS==='true'&&!campaign?.inventory_period)throw Error('La campaña pendiente no tiene inventario identificado. Conserva el respaldo y solicita revisión; no se reasignará automáticamente.');
    if(locations.some(row=>!isInitialImportLocation(row))){
      const pending=await recoverAssignedImport({campaign,locations,snapshotItems});
      return {ok:true,message:'Base original verificada en Supabase. '+pending+' ubicaciones conservadas para sincronizar sus asignaciones o estados.'};
    }
    validateInitialImportBundle({campaign,locations,snapshotItems});
    await insertAndVerifyImportRows('campaigns',[stripLocalFields(campaign)]);
    await insertAndVerifyImportRows('campaign_locations',locations.map(stripLocalFields));
    await insertAndVerifyImportRows('inventory_snapshot',snapshotItems.map(stripLocalFields));

    await acknowledgeSyncedRows('campaigns', [campaign]);
    await acknowledgeSyncedRows('locations', locations);
    await acknowledgeSyncedRows('snapshot', snapshotItems);

    return {
      ok: true,
      message: `Campaña sincronizada en Supabase: ${locations.length} ubicaciones y ${snapshotItems.length} registros base.`
    };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}

let activeSync = null;

export function syncPendingChanges(user) {
  if (activeSync) return activeSync;
  // Evitar dos envíos simultáneos desde pestañas de la misma instalación.
  const locks = globalThis.navigator?.locks;
  const operation = () => performPendingSync(user);
  activeSync = (locks ? locks.request('inventario-almacen-sync', operation) : operation()).finally(() => { activeSync = null; });
  return activeSync;
}

async function performPendingSync(user) {
  if (!isSupabaseConfigured) return { ok: false, message: 'Supabase no está configurado.' };

  try {
    let imported=0,heldImports=0,heldWrites=0;
    let writeScope=null;
    if(import.meta.env?.VITE_ENABLE_INVENTORY_PERIODS==='true'){
      const [periods,localCampaigns,remoteCampaigns]=await Promise.all([selectAll('inventory_periods'),listCampaigns(),selectAll('campaigns','id,inventory_period')]);
      writeScope=makeActiveWriteScope(periods,localCampaigns,remoteCampaigns);
    }
    if(user?.role==='admin'){
      const bundles=await readPendingImportBundles();
      for(const bundle of bundles){
        if(writeScope&&!writeScope.permits(bundle.campaign?.id,{newImport:true})){heldImports++;continue;}
        const result=await pushCampaignBundle(bundle);
        if(!result.ok)throw Error('Campaña '+(bundle.campaign?.name||'sin identificar')+': '+result.message+' Conserva la campaña original; no vuelvas a importarla.');
        writeScope?.confirmImport(bundle.campaign);
        imported++;
      }
    }
    const originalQueue=await readPendingCountQueue();
    const partition=writeScope?partitionPendingQueue(originalQueue,writeScope):{ready:originalQueue,totalHeld:0};
    heldWrites=partition.totalHeld;
    const {groups:pendingGroups,found:pendingFound,locations:pendingLocations,deletes:pendingDeletes}=partition.ready;

    const foundPayload = pendingFound.map(({ sync_status, ...row }) => ({
      ...row,
      registered_by: row.registered_by || user?.email || '',
      updated_at: row.updated_at || new Date().toISOString()
    }));

    const manualLocations = pendingLocations.filter((row) => row.created_from_physical || String(row.id || '').startsWith('loc_found_'));
    const manualLocationPayload = manualLocations.map(stripLocalFields);

    const foundDeleteIds = pendingDeletes
      .filter((row) => row.table === 'found_items')
      .map((row) => row.record_id)
      .filter(Boolean);

    // Las ubicaciones normales ya se crean durante la importación de la campaña,
    // por eso se actualizan con UPDATE. Las ubicaciones encontradas físicamente
    // sí deben insertarse si no existían en Supabase.
    // Crear ubicaciones encontradas antes de los conteos, pero no publicar su cierre todavía.
    // ignoreDuplicates conserva el estado de las ubicaciones ya creadas en un intento anterior.
    for (const chunk of chunkRows(manualLocationPayload, 250)) {
      const initial = chunk.map(row => ({ ...row, status: row.status==='pendiente'?'pendiente':'en_conteo', finished_at: null }));
      const { error } = await supabase.from('campaign_locations').upsert(initial, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw new Error('campaign_locations: ' + error.message);
    }
    const {confirmed:syncedGroups,conflicts}=await pushGroupCountsSafely(pendingGroups,user);
    const syncedFound = await upsertInChunks('found_items', foundPayload, { onConflict: 'id' });
    const deletedFound = await deleteInChunks('found_items', foundDeleteIds);
    await acknowledgeSyncedRows('found_items', pendingFound);
    await clearDeletedRecords(pendingDeletes.filter((row) => row.table === 'found_items' && row.record_id).map((row) => row.id));
    // Releer la cola antes de publicar estados. Si hubo ediciones durante el
    // envío, conservar esos estados pendientes para la siguiente sincronización.
    const conflictedLocations=new Set(conflicts.map(row=>row.location_id));
    const publishable=(await currentLocationWrites(pendingLocations)).filter(row=>!conflictedLocations.has(row.id));
    const syncedLocations=await updateInChunks('campaign_locations',publishable.map(stripLocalFields),user);
    await acknowledgeSyncedRows('locations',publishable);
    const deferredLocations=pendingLocations.length-publishable.length;

    const reviewSync = await syncReviewPendingChanges(user);
    const pending = await getPendingInventorySummary();

    return {
      ok: reviewSync.ok,
      pending: pending.total,
      conflictCount:conflicts.length,
      allConfirmed: reviewSync.ok && (reviewSync.held??0)===0 && heldImports===0 && heldWrites===0 && deferredLocations===0 && pending.total === 0 && conflicts.length===0,
      message: `${heldImports||heldWrites?'Pendientes protegidos por inventario: '+heldImports+' campañas y '+heldWrites+' registros no enviados; requieren revisión administrativa. No se borraron ni reasignaron. ':''}${conflicts.length ? 'Sincronización parcial: '+conflicts.length+' conflicto(s) conservado(s) en este dispositivo. Revisa '+conflicts.slice(0,5).map(row=>row.material_code+' ('+row.location+')').join(', ')+'. No se publicaron estados de las ubicaciones en conflicto. ' : ''}Envío procesado. Campañas recuperadas: ${imported}. Conteos: ${syncedGroups}, nuevos: ${syncedFound}, eliminados: ${deletedFound}, ubicaciones: ${syncedLocations}; estados diferidos por cambios o pendientes locales: ${deferredLocations}. ${reviewSync.ok ? reviewSync.message : `Revisión pendiente: ${reviewSync.message}`} Pendientes en el dispositivo: ${pending.total}.`
    };
  } catch (error) {
    return { ok: false, message: /Reapertura requiere autorización/.test(error.message)
      ? 'Hay una reapertura pendiente de una versión anterior. Entra al Centro de sincronización y usa Revisar reaperturas pendientes. No borres los datos locales.'
      : error.message };
  }
}


async function countRows(table, applyFilters) {
  let query = supabase.from(table).select('id', { count: 'exact', head: true });
  if (applyFilters) query = applyFilters(query);
  const { count, error } = await query;
  if (error) throw new Error(`${table}: ${error.message}`);
  return count || 0;
}

export async function deleteCampaignEverywhere(campaignId, { allowWithCounts = false } = {}) {
  if (!campaignId) return { ok: false, message: 'No se recibió campaña para eliminar.' };

  try {
    if (!allowWithCounts && await getLocalCampaignWork(campaignId) > 0) {
      return { ok: false, message: 'No se eliminó: esta campaña contiene trabajo registrado en el dispositivo, incluso sin sincronizar.' };
    }
    if (isSupabaseConfigured) {
      const [countedRows, foundRows] = await Promise.all([
        countRows('group_counts', (query) => query.eq('campaign_id', campaignId)),
        countRows('found_items', (query) => query.eq('campaign_id', campaignId))
      ]);

      if (!allowWithCounts && (countedRows > 0 || foundRows > 0)) {
        return {
          ok: false,
          message: `No se eliminó la campaña porque ya tiene conteos o códigos nuevos sincronizados. Conteos: ${countedRows}, nuevos: ${foundRows}.`
        };
      }

      const { data,error } = await supabase.from('campaigns').delete().eq('id', campaignId).select('id').maybeSingle();
      if (error) throw new Error(`campaigns: ${error.message}`);
      if(data?.id!==campaignId)throw Error('El servidor no confirmó la eliminación de la campaña. Se conserva la copia local.');
    }

    const local = await deleteLocalCampaignCascade(campaignId);
    return {
      ok: true,
      message: `Campaña eliminada. Ubicaciones: ${local.locations}, base: ${local.snapshot}, conteos locales: ${local.group_counts}, nuevos locales: ${local.found_items}.`
    };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}

async function saveRemoteBundle({ profiles, authorizedUsers, campaigns, locations, snapshot, groupCounts, foundItems, pendingDeletes, pruneLocationIds = null }) {
  if (profiles) {
    await replaceAppUsers(profiles.map((profile) => ({
      id: profile.id,
      name: profile.full_name,
      email: profile.email,
      role: profile.role,
      active: profile.active,
      created_at: profile.created_at,
      updated_at: profile.updated_at,
      sync_status: 'synced'
    })));
  }

  if (authorizedUsers) {
    await saveAuthorizedUsers(authorizedUsers.map((row) => ({ ...row, sync_status: 'synced' })));
  }

  if (campaigns) await saveCampaigns(campaigns.map((row) => ({ ...row, sync_status: 'synced' })), { preservePending: true });
  if (locations) await saveLocations(locations.map((row) => ({ ...row, sync_status: 'synced' })), { preservePending: true });
  if (snapshot) await saveSnapshotItems(snapshot.map((row) => ({ ...row, sync_status: 'synced' })), { preservePending: true });
  if (groupCounts) await saveGroupCounts(groupCounts.map((row) => ({ ...row, sync_status: 'synced' })), { preservePending: true });

  if (foundItems) {
    const locallyDeletedIds = new Set((pendingDeletes || []).filter((row) => row.table === 'found_items').map((row) => row.record_id));
    await saveFoundItems(
      foundItems
        .filter((row) => !locallyDeletedIds.has(row.id))
        .map((row) => ({ ...row, sync_status: 'synced' })),
      { preservePending: true }
    );

    const remoteFoundIds = new Set(foundItems.map((row) => row.id));
    const scopedLocationIds = pruneLocationIds || (locations ? locations.map((location) => location.id) : foundItems.map((row) => row.location_id));
    const prunedFoundItems = await pruneSyncedFoundItemsMissingFromRemote(remoteFoundIds, {
      excludeIds: locallyDeletedIds,
      locationIds: scopedLocationIds
    });
    return prunedFoundItems;
  }

  return 0;
}

// Serialize downloads from dashboard, startup and manual sync.
let pullTail=Promise.resolve();
function serializePull(task){
 const run=()=>globalThis.navigator?.locks
   ?globalThis.navigator.locks.request('inventario-almacen-pull',task):task();
 const next=pullTail.then(run,run);
 pullTail=next.catch(()=>{});
 return next;
}

async function downloadSnapshotIncrementally(ids,full){
 if(!ids.length)return {downloaded:0,reused:0,deferred:0,removed:0,mode:'incremental'};
 // Keep each RPC below the authenticated role's statement timeout. Limit
 // concurrent calls rather than saturating the shared database connection pool.
 const chunks=chunkRows(ids,120);
 const manifest=Object.create(null);
 let error=null;
 for(const batch of chunkRows(chunks,3)){
  const results=await Promise.allSettled(batch.map(p_location_ids=>supabase.rpc('inventory_snapshot_manifest',{p_location_ids})));
  for(const result of results){
   if(result.status==='rejected'){error=result.reason;break;}
   const response=result.value;
   if(response.error){error=response.error;break;}
   if(!response.data||typeof response.data!=='object'||Array.isArray(response.data))throw Error('El servidor no entregó un manifiesto válido.');
   Object.assign(manifest,response.data);
  }
  if(error)break;
 }
 // Deployment rollback / older server: retain the previous full-download path.
 if(error&&(error.code==='PGRST202'||error.code==='42883')){
  const snapshot=await selectAllByLocationIds('inventory_snapshot',ids);
  await saveSnapshotItems(snapshot.map(row=>({...row,sync_status:'synced'})),{preservePending:true});
  return {downloaded:snapshot.length,reused:0,deferred:0,removed:0,mode:'compatibilidad'};
 }
 if(error)throw Error('Verificación de base: '+error.message);
 const local=full?[]:await readSnapshotForManifest();
 const changed=await planSnapshotDownload(ids,local,manifest,{full});
 const snapshot=await selectAllByLocationIds('inventory_snapshot',changed);
 const verified=await verifySnapshotDownload(changed,snapshot,manifest);
 const applied=await applyVerifiedSnapshotLocations(verified);
 const selected=new Set(changed);
 const reused=ids.reduce((total,id)=>total+(selected.has(id)?0:manifest[id].count),0);
 return {downloaded:snapshot.length,reused,...applied,mode:full?'completa':'incremental'};
}

export function pullFromSupabase(user=null,options={}){
 return serializePull(()=>performPull(user,options));
}

async function performPull(user = null,{full=false}={}) {
  if (!isSupabaseConfigured) return { ok: false, message: 'Supabase no está configurado.' };

  try {
    // Hotfix operación: primero traemos tablas livianas. Después, las tablas pesadas
    // se consultan solo por las ubicaciones visibles/asignadas. Esto evita timeouts
    // en inventory_snapshot y group_counts cuando ya existen muchas campañas.
    const periodMode=import.meta.env?.VITE_ENABLE_INVENTORY_PERIODS==='true';
    const [profiles, authorizedUsers, campaigns, pendingDeletes, periods] = await Promise.all([
      selectAll('profiles', 'id, full_name, email, role, active, created_at, updated_at'),
      selectAll('authorized_users', 'id, full_name, email, role, active, claimed_by, claimed_at, created_at, updated_at'),
      selectAll('campaigns'),
      listPendingDeletedRecords(),
      periodMode?selectAll('inventory_periods'):Promise.resolve([])
    ]);

    const activeIds=new Set(activeInventoryPeriods(periods).map(p=>p.id));
    const activeCampaigns=periodMode?campaigns.filter(c=>activeIds.has(c.inventory_period)):campaigns;
    const locations=periodMode?await selectAllByLocationIds('campaign_locations',activeCampaigns.map(c=>c.id),'*','campaign_id'):await selectAll('campaign_locations');
    const scopedLocations = allowedLocationsForUser(locations, user);
    const scopedLocationIds = scopedLocations.map((location) => location.id);

    // Wait for every branch even if one fails, before releasing the pull lock.
    const result = await Promise.allSettled([
      downloadSnapshotIncrementally(scopedLocationIds,full),
      selectAllByLocationIds('group_counts', scopedLocationIds),
      selectAllByLocationIds('found_items', scopedLocationIds)
    ]);
    const failed=result.find(row=>row.status==='rejected');
    if(failed)throw failed.reason;
    const [base,groupCounts,foundItems]=result.map(row=>row.value);

    const prunedFoundItems = await saveRemoteBundle({
      profiles,
      authorizedUsers,
      campaigns,
      locations,
      groupCounts,
      foundItems,
      pendingDeletes,
      pruneLocationIds: scopedLocationIds
    });

    if(countTeamEnabled&&user?.id)await refreshCurrentTeams(user);
    return {
      ok: base.deferred===0,
      message: `Datos actualizados (${base.mode}). Campañas: ${campaigns.length}, ubicaciones: ${locations.length}, base descargada: ${base.downloaded}, base local verificada: ${base.reused}, conteos remotos: ${groupCounts.length}, nuevos limpiados: ${prunedFoundItems}.${base.deferred?' Base diferida por trabajo local pendiente: '+base.deferred+' ubicaciones.':''}`
    };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}

export function pullLocationFromSupabase(locationId){return serializePull(()=>performLocationPull(locationId));}

async function performLocationPull(locationId) {
  if (!isSupabaseConfigured || !locationId) return { ok: false, message: 'Supabase no está configurado.' };

  try {
    if(import.meta.env?.VITE_ENABLE_INVENTORY_PERIODS==='true'){
      const {data,error}=await supabase.from('campaign_locations').select('id,campaigns!inner(inventory_period,inventory_periods!inner(status))').eq('id',locationId).maybeSingle();
      if(error||data?.campaigns?.inventory_periods?.status!=='active')throw Error('No se confirmó que la ubicación pertenece a un inventario activo.');
    }
    const [snapshot, groupCounts, foundItems, pendingDeletes] = await Promise.all([
      selectAll('inventory_snapshot', '*', (query) => query.eq('location_id', locationId)),
      selectAll('group_counts', '*', (query) => query.eq('location_id', locationId)),
      selectAll('found_items', '*', (query) => query.eq('location_id', locationId)),
      listPendingDeletedRecords()
    ]);

    const prunedFoundItems = await saveRemoteBundle({
      snapshot,
      groupCounts,
      foundItems,
      pendingDeletes,
      pruneLocationIds: [locationId]
    });

    return {
      ok: true,
      message: `Ubicación actualizada. Base: ${snapshot.length}, conteos: ${groupCounts.length}, nuevos limpiados: ${prunedFoundItems}.`
    };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}
