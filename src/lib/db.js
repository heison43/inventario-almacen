import {rebindCountTeam} from './countTeamRules.js';
import { assertCountAssignment } from './groupScope.js';
import {campaignsForPeriod,backupCampaignMatches} from './inventoryPeriodRules.js';
import {startAfterSavedCount,summarizeLocationProgress} from './counterProgress.js';
import { mayConfirmLegacyReopen } from './legacyReopenRules.js';
import { createAccountCacheBinding } from './accountCacheRules.js';
import { validateQuickCount } from './quickCount.js';
import { inspectBackup } from './backupInspection.js';
import { openDB } from 'idb';
import { deriveZoneFromLocation, uid, getStatusFromDifference } from './utils.js';
import { verifyRemoteResolution } from './conflictResolutionRules.js';
import { samePendingRow, checkClosure, locationIsClosed, selectCurrentLocationWrites } from './countIntegrity.js';

const DB_NAME = 'inventario-almacen-db';
const DB_VERSION = 13;
const env=import.meta.env||{};
export const accountCacheEnabled=env.VITE_ENABLE_ACCOUNT_CACHE==='true'&&Boolean(env.VITE_SUPABASE_URL&&env.VITE_SUPABASE_ANON_KEY);
let accountBinding=null;
let accountAccessBlocked=false;
export function blockOperationalDatabase(){if(accountCacheEnabled)accountAccessBlocked=true;}

export const DEFAULT_LOCAL_USERS = [
  { id: 'usr_admin_demo', name: 'Heison Yepes', email: 'heison@empresa.com', role: 'admin', active: true, sync_status: 'local' },
  { id: 'usr_contador_demo', name: 'Contador Demo', email: 'contador@empresa.com', role: 'contador', active: true, sync_status: 'local' }
];

function ensureIndex(store, indexName, keyPath, options = {}) {
  if (!store.indexNames.contains(indexName)) {
    store.createIndex(indexName, keyPath, options);
  }
}

function getOrCreateStore(db, transaction, name, options) {
  return db.objectStoreNames.contains(name)
    ? transaction.objectStore(name)
    : db.createObjectStore(name, options);
}

function createBaseStores(db, transaction) {
  const catalog=getOrCreateStore(db,transaction,'material_catalog',{keyPath:['material_code','unit']});
  ensureIndex(catalog,'material_code','material_code');
  const campaigns = getOrCreateStore(db, transaction, 'campaigns', { keyPath: 'id' });
  ensureIndex(campaigns, 'status', 'status');
  ensureIndex(campaigns, 'created_at', 'created_at');
  ensureIndex(campaigns, 'sync_status', 'sync_status');

  const locations = getOrCreateStore(db, transaction, 'locations', { keyPath: 'id' });
  ensureIndex(locations, 'campaign_id', 'campaign_id');
  ensureIndex(locations, 'status', 'status');
  ensureIndex(locations, 'location_key', 'location_key', { unique: true });
  ensureIndex(locations, 'sync_status', 'sync_status');

  const snapshot = getOrCreateStore(db, transaction, 'snapshot', { keyPath: 'id' });
  ensureIndex(snapshot, 'campaign_id', 'campaign_id');
  ensureIndex(snapshot, 'location_id', 'location_id');
  ensureIndex(snapshot, 'material_code', 'material_code');
  ensureIndex(snapshot, 'sync_status', 'sync_status');

  // Se conserva para compatibilidad con la versión anterior. El conteo principal es group_counts.
  const counts = getOrCreateStore(db, transaction, 'counts', { keyPath: 'id' });
  ensureIndex(counts, 'campaign_id', 'campaign_id');
  ensureIndex(counts, 'location_id', 'location_id');
  ensureIndex(counts, 'sync_status', 'sync_status');

  const groupCounts = getOrCreateStore(db, transaction, 'group_counts', { keyPath: 'id' });
  ensureIndex(groupCounts, 'campaign_id', 'campaign_id');
  ensureIndex(groupCounts, 'location_id', 'location_id');
  ensureIndex(groupCounts, 'material_code', 'material_code');
  ensureIndex(groupCounts, 'sync_status', 'sync_status');

  const resolutionHistory = getOrCreateStore(db, transaction, 'count_resolution_history', { keyPath: 'id' });
  ensureIndex(resolutionHistory, 'sync_status', 'sync_status');
  ensureIndex(resolutionHistory, 'campaign_id', 'campaign_id');

  const foundItems = getOrCreateStore(db, transaction, 'found_items', { keyPath: 'id' });
  ensureIndex(foundItems, 'campaign_id', 'campaign_id');
  ensureIndex(foundItems, 'location_id', 'location_id');
  ensureIndex(foundItems, 'material_code', 'material_code');
  ensureIndex(foundItems, 'sync_status', 'sync_status');

  const users = getOrCreateStore(db, transaction, 'users', { keyPath: 'id' });
  ensureIndex(users, 'email', 'email', { unique: true });
  ensureIndex(users, 'role', 'role');

  const authorizedUsers = getOrCreateStore(db, transaction, 'authorized_users', { keyPath: 'id' });
  ensureIndex(authorizedUsers, 'email', 'email', { unique: true });
  ensureIndex(authorizedUsers, 'role', 'role');
  ensureIndex(authorizedUsers, 'active', 'active');

  // Cola local para eliminar registros ya sincronizados cuando el usuario trabaja offline.
  const deletedRecords = getOrCreateStore(db, transaction, 'deleted_records', { keyPath: 'id' });
  ensureIndex(deletedRecords, 'table', 'table');
  ensureIndex(deletedRecords, 'sync_status', 'sync_status');

  // Módulo v23: grupos de revisión de diferencias. Se mantiene separado
  // de las campañas de conteo para no afectar el flujo productivo existente.
  const reviewBatches = getOrCreateStore(db, transaction, 'review_batches', { keyPath: 'id' });
  ensureIndex(reviewBatches, 'status', 'status');
  ensureIndex(reviewBatches, 'created_at', 'created_at');
  ensureIndex(reviewBatches, 'sync_status', 'sync_status');

  const reviewItems = getOrCreateStore(db, transaction, 'review_items', { keyPath: 'id' });
  ensureIndex(reviewItems, 'batch_id', 'batch_id');
  ensureIndex(reviewItems, 'material_code', 'material_code');
  ensureIndex(reviewItems, 'review_status', 'review_status');
  ensureIndex(reviewItems, 'sync_status', 'sync_status');

  const reviewWmsStock = getOrCreateStore(db, transaction, 'review_wms_stock', { keyPath: 'id' });
  ensureIndex(reviewWmsStock, 'batch_id', 'batch_id');
  ensureIndex(reviewWmsStock, 'material_code', 'material_code');
  ensureIndex(reviewWmsStock, 'location', 'location');
  ensureIndex(reviewWmsStock, 'sync_status', 'sync_status');

  const reviewRecounts = getOrCreateStore(db, transaction, 'review_recounts', { keyPath: 'id' });
  ensureIndex(reviewRecounts, 'batch_id', 'batch_id');
  ensureIndex(reviewRecounts, 'item_id', 'item_id');
  ensureIndex(reviewRecounts, 'material_code', 'material_code');
  ensureIndex(reviewRecounts, 'sync_status', 'sync_status');

  // v24: detalle del reconteo por varias ubicaciones para un mismo código.
  const reviewRecountLines = getOrCreateStore(db, transaction, 'review_recount_lines', { keyPath: 'id' });
  ensureIndex(reviewRecountLines, 'batch_id', 'batch_id');
  ensureIndex(reviewRecountLines, 'item_id', 'item_id');
  ensureIndex(reviewRecountLines, 'recount_id', 'recount_id');
  ensureIndex(reviewRecountLines, 'material_code', 'material_code');
  ensureIndex(reviewRecountLines, 'sync_status', 'sync_status');
}


export function openOperationalDatabase(name){
  return openDB(name, DB_VERSION, {
    upgrade(db, oldVersion, newVersion, transaction) {
      createBaseStores(db, transaction);
    }
  });
}

// Piloto: conservar intacta la base histórica y no cambiar de identidad
// durante una instancia de la aplicación.
export async function bindOperationalDatabase(profile){
  if(!accountCacheEnabled)return;
  if(accountAccessBlocked)throw Error('La sesión cambió. Vuelve a abrir la aplicación.');
  if(!accountBinding)accountBinding=createAccountCacheBinding({projectUrl:env.VITE_SUPABASE_URL,legacyName:DB_NAME,stores:OPERATIONAL_STORES,openDatabase:openOperationalDatabase});
  return accountBinding.bind(profile);
}

export async function getDB() {
  if(accountAccessBlocked)throw Error('La sesión cambió. Vuelve a abrir la aplicación.');
  if(accountCacheEnabled&&!accountBinding?.name)throw Error('La cuenta aún no tiene una base operativa validada.');
  return openOperationalDatabase(accountCacheEnabled?accountBinding.name:DB_NAME);
}

async function putMany(storeName, rows, { preservePending = false } = {}) {
  if (!rows?.length) return [];
  const db = await getDB();
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);

  await Promise.all(rows.map(async (row) => {
    if (preservePending) {
      const existing = await store.get(row.id);
      if (existing?.sync_status === 'pending') return;
    }
    await store.put(row);
  }));

  await tx.done;
  return rows;
}

export async function markRecordsSynced(storeName, ids) {
  if (!ids?.length) return;
  const db = await getDB();
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  await Promise.all(ids.map(async (id) => {
    const current = await store.get(id);
    if (current) await store.put({ ...current, sync_status: 'synced', updated_at: current.updated_at || new Date().toISOString() });
  }));
  await tx.done;
}

// Confirma únicamente la copia enviada, sin perder ediciones durante la red.
export async function acknowledgeSyncedRows(storeName, sentRows) {
  if (!sentRows?.length) return 0;
  const db = await getDB();
  const tx = db.transaction(storeName, 'readwrite');
  let confirmed = 0;
  for (const sent of sentRows) {
    const current = await tx.store.get(sent.id);
    if (!samePendingRow(current, sent)) continue;
    await tx.store.put({ ...current, sync_status: 'synced' });
    confirmed += 1;
  }
  await tx.done;
  return confirmed;
}

export async function ensureDefaultUsers() {
  const db = await getDB();
  const existing = await db.getAll('users');
  if (existing.length) return existing;
  const tx = db.transaction('users', 'readwrite');
  await Promise.all(DEFAULT_LOCAL_USERS.map((user) => tx.store.put({ ...user, created_at: new Date().toISOString() })));
  await tx.done;
  return DEFAULT_LOCAL_USERS;
}

export async function listAppUsers(role = '', { seedDefaults = true } = {}) {
  const db = await getDB();
  if (seedDefaults) await ensureDefaultUsers();
  const rows = role ? await db.getAllFromIndex('users', 'role', role) : await db.getAll('users');
  return rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export async function replaceAppUsers(users) {
  const db = await getDB();
  const tx = db.transaction('users', 'readwrite');
  await tx.store.clear();
  await Promise.all((users || []).map((user) => tx.store.put({
    id: user.id,
    name: user.name || user.full_name,
    email: user.email,
    role: user.role || 'contador',
    active: user.active ?? true,
    sync_status: user.sync_status || 'synced',
    created_at: user.created_at || new Date().toISOString(),
    updated_at: user.updated_at || new Date().toISOString()
  })));
  await tx.done;
  return users;
}

export async function saveAppUser(user) {
  const db = await getDB();
  const record = {
    id: user.id || uid('usr'),
    name: user.name || user.full_name,
    email: user.email,
    role: user.role || 'contador',
    active: user.active ?? true,
    sync_status: user.sync_status || 'local',
    created_at: user.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  await db.put('users', record);
  return record;
}

export async function saveAppUsers(users) {
  return putMany('users', users.map((user) => ({
    id: user.id,
    name: user.name || user.full_name,
    email: user.email,
    role: user.role || 'contador',
    active: user.active ?? true,
    sync_status: user.sync_status || 'synced',
    created_at: user.created_at || new Date().toISOString(),
    updated_at: user.updated_at || new Date().toISOString()
  })));
}

export async function saveAuthorizedUsers(users) {
  return putMany('authorized_users', (users || []).map((user) => ({
    id: user.id,
    name: user.name || user.full_name,
    full_name: user.full_name || user.name,
    email: user.email,
    role: user.role || 'contador',
    active: user.active ?? true,
    claimed_by: user.claimed_by || null,
    claimed_at: user.claimed_at || null,
    sync_status: user.sync_status || 'synced',
    created_at: user.created_at || new Date().toISOString(),
    updated_at: user.updated_at || new Date().toISOString()
  })));
}

export async function listAuthorizedUsers() {
  const db = await getDB();
  const rows = await db.getAll('authorized_users');
  return rows.sort((a, b) => String(a.email).localeCompare(String(b.email)));
}


export async function saveCampaign(campaign) {
  const db = await getDB();
  const record = {
    ...campaign,
    sync_status: campaign.sync_status || 'pending',
    updated_at: campaign.updated_at || new Date().toISOString()
  };
  await db.put('campaigns', record);
  return record;
}

export async function saveCampaigns(campaigns, options = {}) {
  return putMany('campaigns', campaigns, options);
}

export async function listCampaigns({periodId}={}) {
  const db = await getDB();
  const rows = await db.getAll('campaigns');
  return campaignsForPeriod(rows,periodId).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

export async function getCampaign(id) {
  const db = await getDB();
  return db.get('campaigns', id);
}

export async function saveLocations(locations, options = {}) {
  const rows = locations.map((location) => ({
    ...location,
    sync_status: location.sync_status || 'pending',
    updated_at: location.updated_at || new Date().toISOString()
  }));
  return putMany('locations', rows, options);
}

export async function listLocations(campaignId) {
  const db = await getDB();
  const rows = await db.getAllFromIndex('locations', 'campaign_id', campaignId);
  return rows.sort((a, b) => String(a.location).localeCompare(String(b.location)));
}

export async function getLocation(id) {
  const db = await getDB();
  return db.get('locations', id);
}

export async function updateLocation(id, changes, scope=null) {
  const db = await getDB();
  const tx = db.transaction('locations', 'readwrite');
  const current = await tx.store.get(id);
  if (!current) { await tx.done; return null; }
  assertCountAssignment(current,scope);
  if (locationIsClosed(current) && changes.status && !locationIsClosed({status:changes.status})) { await tx.done; return current; }
  const updated = {
    ...current,
    ...changes,
    sync_status: changes.sync_status || 'pending',
    updated_at: new Date().toISOString()
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function updateLocationsBulk(updates = []) {
  if (!updates.length) return [];
  const db = await getDB();
  const tx = db.transaction('locations', 'readwrite');
  const store = tx.objectStore('locations');
  const now = new Date().toISOString();
  const updatedRows = [];

  for (const update of updates) {
    const id = update?.id;
    if (!id) continue;
    const current = await store.get(id);
    if (!current) continue;
    const changes = { ...(update.changes || {}) };
    if (locationIsClosed(current) && changes.status && !locationIsClosed({status:changes.status})) delete changes.status;
    const updated = {
      ...current,
      ...changes,
      sync_status: changes.sync_status || 'pending',
      updated_at: now
    };
    await store.put(updated);
    updatedRows.push(updated);
  }

  await tx.done;
  return updatedRows;
}


export async function createDiscoveredLocation({ campaign, location, warehouse, assignedGroup = '', userEmail = '' }) {
  const cleanLocation = String(location || '').trim().toUpperCase();
  if (!campaign?.id) return { ok: false, message: 'No se recibió campaña válida.' };
  if (!cleanLocation) return { ok: false, message: 'Debes ingresar la ubicación encontrada.' };

  const requestedWarehouse=String(warehouse||'').trim();
  if(!requestedWarehouse)return {ok:false,message:'Debes seleccionar el almacén lógico de la ubicación encontrada.'};
  const campaignZone = String(campaign.zone || '').trim().toUpperCase();
  const derivedZone = deriveZoneFromLocation(cleanLocation, campaignZone);
  if (campaignZone && derivedZone !== campaignZone) {
    return {
      ok: false,
      message: `La ubicación ${cleanLocation} pertenece a la zona ${derivedZone}, pero la campaña es zona ${campaignZone}.`
    };
  }

  const db=await getDB();
  const tx=db.transaction(['locations'],'readwrite');
  const existingLocations=await tx.store.index('campaign_id').getAll(campaign.id);
  const normalizedWarehouse=existingLocations.find(row=>String(row.warehouse||'').trim().toLowerCase()===requestedWarehouse.toLowerCase())?.warehouse||requestedWarehouse;
  const existing = existingLocations.find(row=>String(row.location||'').trim().toUpperCase()===cleanLocation&&String(row.warehouse||'').trim().toLowerCase()===normalizedWarehouse.toLowerCase()&&row.zone===derivedZone);
  if (existing) {
    await tx.done;
    return { ok: true, existing: true, location: existing, message: `La ubicación ${cleanLocation} ya existe en ${normalizedWarehouse}.` };
  }

  const now = new Date().toISOString();
  const safeLocationId = 'loc_found_'+encodeURIComponent(JSON.stringify([campaign.id,normalizedWarehouse,derivedZone,cleanLocation]));
  const record = {
    id: safeLocationId,
    campaign_id: campaign.id,
    warehouse:normalizedWarehouse,
    zone: derivedZone,
    location: cleanLocation,
    location_key: [campaign.id, normalizedWarehouse, derivedZone, cleanLocation].join('::'),
    assigned_to: String(userEmail || '').trim().toLowerCase() || null,
    assigned_group: assignedGroup && assignedGroup !== 'todos' ? assignedGroup : null,
    status: 'pendiente',
    finished_at: null,
    created_at: now,
    updated_at: now,
    created_from_physical: true,
    sync_status: 'pending'
  };

  await tx.store.add(record);await tx.done;
  return { ok: true, existing: false, location: record, message: `Ubicación encontrada ${cleanLocation} agregada en ${normalizedWarehouse}. Ingresa a la tarjeta y agrega los códigos físicos.` };
}

// Cierre local atómico: valida el estado persistido, no las filas de la pantalla.
export async function finalizeLocationLocally(locationId,scope=null) {
  const db = await getDB();
  const tx = db.transaction(['locations', 'snapshot', 'group_counts', 'found_items'], 'readwrite');
  const store = tx.objectStore('locations');
  const location = await store.get(locationId);
  if (!location) { await tx.done; throw new Error('Ubicación no disponible.'); }
  assertCountAssignment(location,scope);
  if (locationIsClosed(location)) { await tx.done; return location; }
  const [snapshot, counts, found] = await Promise.all(
    ['snapshot','group_counts','found_items'].map(name => tx.objectStore(name).index('location_id').getAll(locationId))
  );
  try {
    if ([...snapshot,...counts,...found].some(row => row.campaign_id !== location.campaign_id || row.location !== location.location)) throw new Error('La base local contiene registros inconsistentes. Actualiza y revisa la ubicación.');
    checkClosure({
      expectedIds: snapshot.map(buildGroupCountId), counts, found,
      discovered: Boolean(location.created_from_physical || String(locationId).startsWith('loc_found_'))
    });
  } catch (error) { await tx.done; throw error; }
  const now = new Date().toISOString();
  const updated = { ...location, status:'finalizada', finished_at:now, updated_at:now, sync_status:'pending' };
  await store.put(updated);
  await tx.done;
  return updated;
}

// Reapertura explícita desde el panel de administración. La autorización definitiva
// y la auditoría de la operación deberán ser aplicadas en el servidor.
export async function reopenLocationLocally(locationId, user) {
  if (user?.role !== 'admin') throw new Error('Solo el administrador puede solicitar reapertura.');
  const db = await getDB();
  const tx = db.transaction('locations', 'readwrite');
  const current = await tx.store.get(locationId);
  if (!locationIsClosed(current)) { await tx.done; throw new Error('La ubicación no está finalizada.'); }
  const updated = { ...current, status: 'en_conteo', finished_at: null, sync_status: 'pending', updated_at: new Date().toISOString() };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function readPendingImportBundles(){
 const db=await getDB();
 const tx=db.transaction(['campaigns','locations','snapshot'],'readonly');
 const [campaigns,snapshots]=await Promise.all([tx.objectStore('campaigns').index('sync_status').getAll('pending'),tx.objectStore('snapshot').index('sync_status').getAll('pending')]);
 const ids=[...new Set([...campaigns.map(row=>row.id),...snapshots.map(row=>row.campaign_id)])];
 const bundles=[];
 for(const id of ids){
  const [campaign,locations,snapshotItems]=await Promise.all([tx.objectStore('campaigns').get(id),tx.objectStore('locations').index('campaign_id').getAll(id),tx.objectStore('snapshot').index('campaign_id').getAll(id)]);
  bundles.push({campaign,locations,snapshotItems});
 }
 await tx.done;
 return bundles;
}

export async function readPendingCountQueue(){
 const db=await getDB();
 const tx=db.transaction(['group_counts','found_items','locations','deleted_records'],'readonly');
 const [groups,found,locations,deletes]=await Promise.all(['group_counts','found_items','locations','deleted_records'].map(name=>tx.objectStore(name).index('sync_status').getAll('pending')));
 await tx.done;
 return {groups,found,locations,deletes};
}

export async function currentLocationWrites(sent){
 const queue=await readPendingCountQueue();
 const pendingIds=new Set([...queue.groups,...queue.found,...queue.deletes].map(row=>row.location_id).filter(Boolean));
 return selectCurrentLocationWrites(sent,queue.locations,pendingIds);
}

// Replace only the exact pending state authorized by the server; preserve every count.
export async function acknowledgeLegacyReopen(sent,remote) {
 const db=await getDB();
 const tx=db.transaction('locations','readwrite');
 const current=await tx.store.get(sent.id);
 if(!samePendingRow(current,sent)||!mayConfirmLegacyReopen(current,remote)){await tx.done;return false;}
 await tx.store.put({...current,...remote,sync_status:'synced'});
 await tx.done;
 return true;
}

export async function listPendingLocations() {
  const db = await getDB();
  return db.getAllFromIndex('locations', 'sync_status', 'pending');
}

// One read of the current account cache; no schema version change.
export async function readSnapshotForManifest(){
 const db=await getDB();
 return db.getAll('snapshot');
}

// Reconcile only locations whose complete remote contents were verified.
// Preserve local pending imports, even if an older remote snapshot disagrees.
export async function applyVerifiedSnapshotLocations(byLocation){
 if(!byLocation.size)return {deferred:0,removed:0};
 const db=await getDB();
 const tx=db.transaction(['snapshot','group_counts','found_items','counts','deleted_records'],'readwrite');
 const store=tx.objectStore('snapshot');
 let deferred=0,removed=0;
 try{
  const pendingDeletes=await tx.objectStore('deleted_records').index('sync_status').getAll('pending');
  const deletedLocations=new Set(pendingDeletes.map(row=>row.location_id));
  for(const [id,rows] of byLocation){
   const [current,groups,found,legacy]=await Promise.all([
    store.index('location_id').getAll(id),
    ...['group_counts','found_items','counts'].map(name=>tx.objectStore(name).index('location_id').getAll(id))
   ]);
   if(current.some(row=>row.sync_status!=='synced')||deletedLocations.has(id)||[...groups,...found,...legacy].some(row=>row.sync_status==='pending')){deferred++;continue;}
   const incoming=new Set(rows.map(row=>row.id));
   for(const row of current)if(!incoming.has(row.id)){await store.delete(row.id);removed++;}
   for(const row of rows)await store.put({...row,sync_status:'synced'});
  }
  await tx.done;
  return {deferred,removed};
 }catch(error){try{tx.abort();}catch{}try{await tx.done;}catch{}throw error;}
}

export async function saveSnapshotItems(items, options = {}) {
  const rows = items.map((item) => ({ ...item, sync_status: item.sync_status || 'pending' }));
  return putMany('snapshot', rows, options);
}



export async function findSnapshotByMaterialCode(materialCode) {
  const db = await getDB();
  const code = String(materialCode || '').trim();
  if (!code) return [];
  return db.getAllFromIndex('snapshot', 'material_code', code);
}

export async function findGroupCountsByMaterialCode(materialCode) {
  const db = await getDB();
  const code = String(materialCode || '').trim();
  if (!code) return [];
  return db.getAllFromIndex('group_counts', 'material_code', code);
}

export async function findFoundItemsByMaterialCode(materialCode) {
  const db = await getDB();
  const code = String(materialCode || '').trim();
  if (!code) return [];
  return db.getAllFromIndex('found_items', 'material_code', code);
}

export async function getLocationsByIds(ids = []) {
  const uniqueIds = Array.from(new Set((ids || []).filter(Boolean)));
  if (!uniqueIds.length) return [];
  const db = await getDB();
  const rows = await Promise.all(uniqueIds.map((id) => db.get('locations', id)));
  return rows.filter(Boolean);
}

export async function getCampaignsByIds(ids = []) {
  const uniqueIds = Array.from(new Set((ids || []).filter(Boolean)));
  if (!uniqueIds.length) return [];
  const db = await getDB();
  const rows = await Promise.all(uniqueIds.map((id) => db.get('campaigns', id)));
  return rows.filter(Boolean);
}

export async function listSnapshotByLocation(locationId) {
  const db = await getDB();
  return db.getAllFromIndex('snapshot', 'location_id', locationId);
}

export async function listSnapshotByCampaign(campaignId) {
  const db = await getDB();
  return db.getAllFromIndex('snapshot', 'campaign_id', campaignId);
}

// Una sola transacción: si se interrumpe la importación, no queda media campaña local.
export async function saveCampaignBundleLocal({ campaign, locations, snapshotItems }) {
  if (!campaign?.id || !locations?.length || !snapshotItems?.length) throw new Error('Campaña incompleta.');
  const locationIds = new Set(locations.map(row => row.id));
  if (locations.some(row => row.campaign_id !== campaign.id) ||
      snapshotItems.some(row => row.campaign_id !== campaign.id || !locationIds.has(row.location_id))) {
    throw new Error('La base contiene relaciones de campaña o ubicación inconsistentes.');
  }
  const db = await getDB();
  const tx = db.transaction(['campaigns', 'locations', 'snapshot', 'counts'], 'readwrite');
  const now = new Date().toISOString();
  const campaignRow = { ...campaign, sync_status: 'pending', updated_at: campaign.updated_at || now };
  const locationRows = locations.map(row => ({ ...row, sync_status: 'pending', updated_at: row.updated_at || now }));
  const snapshots = snapshotItems.map(row => ({ ...row, sync_status: 'pending' }));
  try {
    await tx.objectStore('campaigns').add(campaignRow);
    for (const row of locationRows) await tx.objectStore('locations').add(row);
    for (const row of snapshots) {
      await tx.objectStore('snapshot').add(row);
      await tx.objectStore('counts').add({
        id: row.id, campaign_id: row.campaign_id, location_id: row.location_id,
        warehouse: row.warehouse, zone: row.zone, location: row.location,
        material_code: row.material_code, batch: row.batch, physical_qty: null,
        status: 'pendiente', sync_status: 'local', counted_by: null, counted_at: null, updated_at: now
      });
    }
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch {}
    try { await tx.done; } catch {}
    throw error;
  }
  return { campaign: campaignRow, locations: locationRows, snapshotItems: snapshots };
}

export async function saveInitialCounts(snapshotItems) {
  const db = await getDB();
  const tx = db.transaction('counts', 'readwrite');
  await Promise.all(
    snapshotItems.map((item) => tx.store.put({
      id: item.id,
      campaign_id: item.campaign_id,
      location_id: item.location_id,
      warehouse: item.warehouse,
      zone: item.zone,
      location: item.location,
      material_code: item.material_code,
      batch: item.batch,
      physical_qty: null,
      status: 'pendiente',
      sync_status: 'local',
      counted_by: null,
      counted_at: null,
      updated_at: new Date().toISOString()
    }))
  );
  await tx.done;
}

export async function getCount(id) {
  const db = await getDB();
  return db.get('counts', id);
}

export async function listCountsByLocation(locationId) {
  const db = await getDB();
  return db.getAllFromIndex('counts', 'location_id', locationId);
}

export async function listCountsByCampaign(campaignId) {
  const db = await getDB();
  return db.getAllFromIndex('counts', 'campaign_id', campaignId);
}

export async function updateCount(id, changes) {
  const db = await getDB();
  const current = await db.get('counts', id);
  if (!current) return null;
  const updated = {
    ...current,
    ...changes,
    sync_status: 'pending',
    updated_at: new Date().toISOString()
  };
  await db.put('counts', updated);
  return updated;
}

export function buildGroupCountId({ campaign_id, location_id, warehouse, zone, location, material_code, unit }) {
  return [campaign_id, location_id, warehouse, zone, location, material_code, unit || ''].map((value) => String(value ?? '').trim()).join('::');
}

export async function listGroupCountsByLocation(locationId) {
  const db = await getDB();
  return db.getAllFromIndex('group_counts', 'location_id', locationId);
}

export async function listGroupCountsByCampaign(campaignId) {
  const db = await getDB();
  return db.getAllFromIndex('group_counts', 'campaign_id', campaignId);
}

export async function saveGroupCounts(rows, options = {}) {
  // La revisión de servidor se conserva localmente y nunca forma parte del payload.
  return putMany('group_counts', rows.map(row => row.sync_status === 'synced'
    ? { ...row, _base_updated_at: row.updated_at } : row), options);
}

export async function rememberGroupConflict(sent, remote, reason) {
  const db = await getDB();
  const tx = db.transaction('group_counts','readwrite');
  const current = await tx.store.get(sent.id);
  if (current?.sync_status === 'pending' && current._base_updated_at === sent._base_updated_at) {
    const detail = JSON.stringify({
      reason,
      remote: remote ? { physical_qty:remote.physical_qty, condition_qty:remote.condition_qty, material_condition:remote.material_condition, comment:remote.comment, counted_by:remote.counted_by, counted_at:remote.counted_at, updated_at:remote.updated_at } : null
    });
    await tx.store.put({ ...current, _sync_conflict:detail });
  }
  await tx.done;
}

export async function listGroupConflicts() {
  const pending = await listPendingGroupCounts();
  return pending.filter(row => row._sync_conflict).map(row => {
    let detail;
    try { detail = JSON.parse(row._sync_conflict); } catch { detail = {reason:'Conflicto sin detalle disponible',remote:null}; }
    return { id:row.id, campaign_id:row.campaign_id, location_id:row.location_id, localRevision:row.updated_at, conflictSignature:row._sync_conflict, material_code:row.material_code, material_name:row.material_name, location:row.location, physical_qty:row.physical_qty, condition_qty:row.condition_qty, material_condition:row.material_condition, comment:row.comment, counted_by:row.counted_by, counted_at:row.counted_at, ...detail };
  });
}

export async function readConflictForResolution(id,revision,signature){
 const db=await getDB();
 const row=await db.get('group_counts',id);
 if(!row||row.sync_status!=='pending'||!row._sync_conflict||row.updated_at!==revision||row._sync_conflict!==signature)throw Error('El conflicto cambió. Actualiza la comparación.');
 return row;
}

export async function acceptRemoteCountLocally(expected,remote,user,reason){
 if(user?.role!=='admin'||!user.id||!user.email)throw Error('Se requiere administrador validado.');
 const db=await getDB();
 const tx=db.transaction(['campaigns','locations','snapshot','group_counts','count_resolution_history'],'readwrite');
 try{
  const [current,location,campaign,snapshot]=await Promise.all([
   tx.objectStore('group_counts').get(expected.id),
   tx.objectStore('locations').get(expected.location_id),
   tx.objectStore('campaigns').get(expected.campaign_id),
   tx.objectStore('snapshot').index('location_id').getAll(expected.location_id)
  ]);
  const rows=snapshot.filter(row=>buildGroupCountId(row)===expected.id);
  if(!rows.length||rows.some(row=>!Number.isFinite(Number(row.system_qty))))throw Error('No hay base válida para verificar el conteo.');
  const systemQty=rows.reduce((sum,row)=>sum+Number(row.system_qty),0);
  verifyRemoteResolution({current,expected,remote,location,campaign,systemQty,reason});
  const archive={id:uid('resolution'),campaign_id:current.campaign_id,location_id:current.location_id,material_code:current.material_code,count_id:current.id,decision:'accept_remote_local',reason:String(reason).trim(),resolved_by:user.email,resolved_by_id:user.id,resolved_at:new Date().toISOString(),local_before:current,remote_observed:remote,sync_status:'local'};
  await tx.objectStore('count_resolution_history').add(archive);
  await tx.objectStore('group_counts').put({...remote,_base_updated_at:remote.updated_at,sync_status:'synced'});
  await tx.done;
  return archive;
 }catch(error){try{tx.abort();}catch{}try{await tx.done;}catch{}throw error;}
}

export async function listCountResolutionHistory(){
 const db=await getDB();
 return (await db.getAll('count_resolution_history')).sort((a,b)=>b.resolved_at.localeCompare(a.resolved_at));
}

export async function acknowledgeGroupCount(sent, remote) {
  const db = await getDB();
  const tx = db.transaction('group_counts','readwrite');
  const current = await tx.store.get(sent.id);
  if (current?.sync_status === 'pending' && current._base_updated_at === sent._base_updated_at) {
    if (samePendingRow(current,sent)) {
      const { _sync_conflict, ...clean } = current;
      await tx.store.put({ ...clean, updated_at:remote.updated_at, last_writer_device:remote.last_writer_device??null, _base_updated_at:remote.updated_at, sync_status:'synced' });
    } else {
      // Una edición hecha durante el envío sigue pendiente, pero parte de la nueva revisión.
      const { _sync_conflict, ...clean } = current;
      await tx.store.put({ ...clean, _base_updated_at:remote.updated_at });
    }
  }
  await tx.done;
}

export async function listPendingGroupCounts() {
  const db = await getDB();
  return db.getAllFromIndex('group_counts', 'sync_status', 'pending');
}

export async function updateGroupCount(group, changes, scope=null) {
  const db = await getDB();
  const tx = db.transaction(['locations', 'group_counts'], 'readwrite');
  const store = tx.objectStore('group_counts');
  const location = await tx.objectStore('locations').get(group.location_id);
  assertCountAssignment(location,scope);
  if (!location || locationIsClosed(location)) { await tx.done; throw new Error('La ubicación está cerrada o no disponible.'); }
  const id = group.id || buildGroupCountId(group);
  const current = await store.get(id);
  const now = new Date().toISOString();
  const updated = {
    ...(current || {
      id,
      campaign_id: group.campaign_id,
      location_id: group.location_id,
      warehouse: group.warehouse,
      zone: group.zone,
      location: group.location,
      material_code: group.material_code,
      material_name: group.material_name,
      material_name_cn: group.material_name_cn || '',
      unit: group.unit,
      material_condition: group.material_condition || 'buen_estado',
      condition_qty: group.condition_qty ?? 0,
      comment: group.comment || '',
      created_at: now
    }),
    ...changes,
    id,
    sync_status: 'pending',
    updated_at: now
  };
  updated._base_updated_at = current?.sync_status === 'synced' ? (current._base_updated_at || current.updated_at) : current?._base_updated_at ?? null;
  updated.status = getStatusFromDifference(updated.physical_qty, group.system_qty);
  const started=startAfterSavedCount(location,updated,now);
  await store.put(updated);
  if(started)await tx.objectStore('locations').put(started);
  await tx.done;
  return updated;
}

export async function saveFoundItem(item, scope=null) {
  const db = await getDB();
  const tx = db.transaction(['locations', 'found_items'], 'readwrite');
  const location = await tx.objectStore('locations').get(item.location_id);
  assertCountAssignment(location,scope);
  if (!location || locationIsClosed(location)) { await tx.done; throw new Error('La ubicación está cerrada o no disponible.'); }
  const record = {
    id: item.id || uid('found'),
    ...item,
    campaign_id:location.campaign_id,warehouse:location.warehouse,zone:location.zone,location:location.location,
    system_qty: 0,
    material_condition: item.material_condition || 'buen_estado',
    condition_qty: item.condition_qty ?? 0,
    comment: item.comment || '',
    sync_status: item.sync_status || 'pending',
    created_at: item.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  const started=startAfterSavedCount(location,record,record.updated_at);
  await tx.objectStore('found_items').put(record);
  if(started)await tx.objectStore('locations').put(started);
  await tx.done;
  return record;
}

// Aplica solo los campos editados a la versión persistida y no resucita registros borrados.
export async function patchFoundItem(id, changes, scope=null) {
  const db = await getDB();
  const tx = db.transaction(['locations', 'found_items'], 'readwrite');
  const store = tx.objectStore('found_items');
  const current = await store.get(id);
  if (!current) { await tx.done; throw new Error('Material no disponible. Actualiza la ubicación.'); }
  const location = await tx.objectStore('locations').get(current.location_id);
  assertCountAssignment(location,scope);
  if (!location || locationIsClosed(location)) { await tx.done; throw new Error('La ubicación está cerrada o no disponible.'); }
  const updated = { ...current, ...changes, id, sync_status:'pending', updated_at:new Date().toISOString() };
  const started=startAfterSavedCount(location,updated,updated.updated_at);
  await store.put(updated);
  if(started)await tx.objectStore('locations').put(started);
  await tx.done;
  return updated;
}

export async function saveFoundItems(rows, options = {}) {
  if (!options.preservePending) return putMany('found_items', rows, options);
  const db = await getDB();
  const tx = db.transaction(['found_items', 'deleted_records'], 'readwrite');
  const store = tx.objectStore('found_items');
  const deletes = tx.objectStore('deleted_records');
  for (const row of rows || []) {
    if (await deletes.get(`found_items::${row.id}`)) continue;
    const current = await store.get(row.id);
    if (current?.sync_status === 'pending') continue;
    await store.put(row);
  }
  await tx.done;
  return rows;
}

export async function listPendingFoundItems() {
  const db = await getDB();
  return db.getAllFromIndex('found_items', 'sync_status', 'pending');
}

export async function listFoundItemsByCampaign(campaignId) {
  const db = await getDB();
  return db.getAllFromIndex('found_items', 'campaign_id', campaignId);
}

export async function listFoundItemsByLocation(locationId) {
  const db = await getDB();
  return db.getAllFromIndex('found_items', 'location_id', locationId);
}



export async function pruneSyncedFoundItemsMissingFromRemote(remoteIds, { excludeIds = [], locationIds = null } = {}) {
  const remoteSet = remoteIds instanceof Set ? remoteIds : new Set(remoteIds || []);
  const excludeSet = excludeIds instanceof Set ? excludeIds : new Set(excludeIds || []);
  const locationSet = locationIds ? (locationIds instanceof Set ? locationIds : new Set(locationIds || [])) : null;
  const db = await getDB();
  const tx = db.transaction('found_items', 'readwrite');
  const rows = await tx.store.getAll();
  let deleted = 0;

  await Promise.all(rows.map(async (row) => {
    // Protección crítica: nunca eliminar registros creados/editados localmente
    // que todavía no han sido sincronizados. Solo se limpian registros que
    // ya estaban en estado synced y desaparecieron de Supabase.
    if (locationSet && !locationSet.has(row.location_id)) return;
    if (row?.sync_status === 'synced' && !remoteSet.has(row.id) && !excludeSet.has(row.id)) {
      await tx.store.delete(row.id);
      deleted += 1;
    }
  }));

  await tx.done;
  return deleted;
}


// Lectura consistente de las tablas ligeras, una vez por actualización del tablero.
export async function readLocationCountBundle(campaignId,locationId) {
  const db=await getDB();
  const tx=db.transaction(['campaigns','locations','snapshot','group_counts','found_items'],'readonly');
  const [campaign,location,snapshot,counts,found]=await Promise.all([
    tx.objectStore('campaigns').get(campaignId),
    tx.objectStore('locations').get(locationId),
    tx.objectStore('snapshot').index('location_id').getAll(locationId),
    tx.objectStore('group_counts').index('location_id').getAll(locationId),
    tx.objectStore('found_items').index('location_id').getAll(locationId)
  ]);
  await tx.done;
  if(!campaign||!location||location.campaign_id!==campaign.id)throw new Error('La campaña o ubicación no está disponible en este dispositivo.');
  const belongs=row=>row.campaign_id===campaignId&&row.location_id===locationId&&String(row.location||'').trim()===String(location.location||'').trim();
  if([...snapshot,...counts,...found].some(row=>!belongs(row)))throw new Error('La base local contiene registros inconsistentes. Revisa la sincronización.');
  return {campaign,location,snapshot,counts,found};
}

export async function readCounterDashboardLocal({periodId}={}){
 const db=await getDB();
 const tx=db.transaction(['campaigns','locations','snapshot','group_counts','found_items','deleted_records'],'readonly');
 const [campaigns,locations,pendingDeletes]=await Promise.all([
  tx.objectStore('campaigns').getAll(),tx.objectStore('locations').getAll(),tx.objectStore('deleted_records').index('sync_status').getAll('pending')
 ]);
 const scopedCampaigns=campaignsForPeriod(campaigns,periodId);
 const campaignMap=new Map(scopedCampaigns.map(c=>[c.id,c]));
 const deletesByLocation=new Map();
 for(const row of pendingDeletes)if(row.location_id)deletesByLocation.set(row.location_id,(deletesByLocation.get(row.location_id)||0)+1);
 const byCampaign=new Map();
 // Bounded memory: load one location at a time, never all snapshots at once.
 for(const location of locations){
  const campaign=campaignMap.get(location.campaign_id);if(!campaign)continue;
  const [snapshot,counts,found]=await Promise.all(['snapshot','group_counts','found_items'].map(name=>tx.objectStore(name).index('location_id').getAll(location.id)));
  const pending=(deletesByLocation.get(location.id)||0)+Number(location.sync_status==='pending')+[...counts,...found].filter(r=>r.sync_status==='pending').length;
  const progress=summarizeLocationProgress(location,snapshot,counts,found,buildGroupCountId,campaign.blind_count===true);
  const rows=byCampaign.get(location.campaign_id)||[];
  rows.push({...location,progress,syncState:{pending,synced:pending===0&&location.sync_status==='synced'}});
  byCampaign.set(location.campaign_id,rows);
 }
 await tx.done;
 return scopedCampaigns.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).map(campaign=>({...campaign,locations:(byCampaign.get(campaign.id)||[]).sort((a,b)=>String(a.location).localeCompare(String(b.location)))}));
}

export async function listLocationSyncStates(locationIds = []) {
  const ids = Array.from(new Set((locationIds || []).filter(Boolean)));
  if (!ids.length) return {};

  const idSet = new Set(ids);
  const states = new Map(ids.map((id) => [id, {
    pending: 0,
    synced: true,
    details: { location: 0, counts: 0, found: 0, deleted: 0 }
  }]));

  function addPending(locationId, type) {
    if (!idSet.has(locationId)) return;
    const current = states.get(locationId) || {
      pending: 0,
      synced: true,
      details: { location: 0, counts: 0, found: 0, deleted: 0 }
    };
    current.pending += 1;
    current.synced = false;
    current.details[type] = (current.details[type] || 0) + 1;
    states.set(locationId, current);
  }

  const db = await getDB();
  const tx = db.transaction(['locations', 'group_counts', 'found_items', 'deleted_records'], 'readonly');

  const [pendingLocations, pendingCounts, pendingFound, pendingDeleted] = await Promise.all([
    tx.objectStore('locations').index('sync_status').getAll('pending'),
    tx.objectStore('group_counts').index('sync_status').getAll('pending'),
    tx.objectStore('found_items').index('sync_status').getAll('pending'),
    tx.objectStore('deleted_records').index('sync_status').getAll('pending')
  ]);

  pendingLocations.forEach((row) => addPending(row.location_id || row.id, 'location'));
  pendingCounts.forEach((row) => addPending(row.location_id, 'counts'));
  pendingFound.forEach((row) => addPending(row.location_id, 'found'));
  pendingDeleted.forEach((row) => addPending(row.location_id, 'deleted'));

  await tx.done;
  return Object.fromEntries(states.entries());
}

export async function deleteFoundItem(id, { queueRemote = true, scope=null } = {}) {
  const db = await getDB();
  const tx = db.transaction(['locations', 'found_items', 'deleted_records'], 'readwrite');
  const foundStore = tx.objectStore('found_items');
  const deletedStore = tx.objectStore('deleted_records');
  const current = await foundStore.get(id);
  if (!current) {
    await tx.done;
    return null;
  }

  const location = await tx.objectStore('locations').get(current.location_id);
  assertCountAssignment(location,scope);
  if (!location || locationIsClosed(location)) { await tx.done; throw new Error('La ubicación está cerrada o no disponible.'); }

  // Si el registro ya pudo haber llegado a Supabase, dejamos una marca local
  // para que la siguiente sincronización lo elimine también en la nube.
  if (queueRemote) {
    await deletedStore.put({
      id: `found_items::${id}`,
      table: 'found_items',
      record_id: id,
      campaign_id: current.campaign_id,
      location_id: current.location_id,
      location: current.location,
      material_code: current.material_code,
      sync_status: 'pending',
      created_at: new Date().toISOString()
    });
  }

  await foundStore.delete(id);
  await tx.done;
  return current;
}

export async function listPendingDeletedRecords() {
  const db = await getDB();
  return db.getAllFromIndex('deleted_records', 'sync_status', 'pending');
}

export async function clearDeletedRecords(ids) {
  if (!ids?.length) return;
  const db = await getDB();
  const tx = db.transaction('deleted_records', 'readwrite');
  await Promise.all(ids.map((id) => tx.store.delete(id)));
  await tx.done;
}

// Inventario local: no incluye credenciales, tokens ni tablas de usuarios.
export const OPERATIONAL_STORES = [
  'campaigns', 'locations', 'snapshot', 'counts', 'group_counts', 'found_items',
  'deleted_records', 'review_batches', 'review_items', 'review_wms_stock',
  'review_recounts', 'review_recount_lines', 'count_resolution_history'
];

export async function getPendingInventorySummary() {
  const db = await getDB();
  const tx = db.transaction(OPERATIONAL_STORES, 'readonly');
  const rowsByStore = await Promise.all(OPERATIONAL_STORES.map(
    name => tx.objectStore(name).index('sync_status').getAll('pending')
  ));
  await tx.done;
  const byStore = Object.fromEntries(OPERATIONAL_STORES.map((name, index) => [name, rowsByStore[index].length]));
  const locations = new Map();
  rowsByStore.forEach((rows, index) => {
    const name = OPERATIONAL_STORES[index];
    if (!['locations', 'group_counts', 'found_items', 'deleted_records', 'counts'].includes(name)) return;
    rows.forEach(row => {
      const id = name === 'locations' ? row.id : row.location_id;
      if (!id) return;
      const entry = locations.get(id) || { id, campaignId: row.campaign_id, location: row.location || id, pending: 0 };
      entry.pending += 1;
      locations.set(id, entry);
    });
  });
  return { total: Object.values(byStore).reduce((a,b) => a+b,0), byStore, locations: [...locations.values()].sort((a,b) => String(a.location).localeCompare(String(b.location))) };
}

// Recuperación conservadora: únicamente conteos pendientes ausentes, con base
// ya descargada y ubicación abierta. Nunca reemplaza filas ni reabre ubicaciones.
export async function recoverMissingGroupCounts(backup,user,{writeScope}={}) {
  if(user?.role !== 'admin' || !user.email) throw new Error('Se requiere administrador.');
  inspectBackup(backup);
  const periodMode=env.VITE_ENABLE_INVENTORY_PERIODS==='true';
  if(periodMode&&(!writeScope||backup.projectUrl!==String(env.VITE_SUPABASE_URL||'').replace(/\/$/,'')))throw Error('El respaldo requiere verificación del proyecto y período.');
  const sourceCampaigns=new Map(backup.stores.campaigns.map(c=>[c.id,c]));
  const candidates=backup.stores.group_counts.filter(row=>row.sync_status==='pending');
  if(candidates.length>10000) throw new Error('El respaldo contiene más de 10.000 conteos pendientes. Solicita revisión técnica.');
  const db=await getDB();
  const tx=db.transaction(['campaigns','locations','snapshot','group_counts'],'readwrite');
  const counts=tx.objectStore('group_counts');
  const report={recovered:0,existing:0,unavailable:0,invalid:0};
  const baseByLocation=new Map();
  try {
    for(const source of candidates) {
      if(await counts.get(source.id)) { report.existing++;continue; }
      if(typeof source.location_id!=='string'||typeof source.campaign_id!=='string'){report.invalid++;continue;}
      const loc=await tx.objectStore('locations').get(source.location_id);
      const campaign=await tx.objectStore('campaigns').get(source.campaign_id);
      if(!loc||!campaign||campaign.status!=='activa'||locationIsClosed(loc)||loc.campaign_id!==campaign.id){report.unavailable++;continue;}
      if(periodMode&&!backupCampaignMatches(sourceCampaigns.get(campaign.id),campaign,writeScope)){report.unavailable++;continue;}
      if(!baseByLocation.has(loc.id)){
        const snapshots=await tx.objectStore('snapshot').index('location_id').getAll(loc.id);
        const byId=new Map();
        for(const row of snapshots){
          if(row.campaign_id!==campaign.id||row.location!==loc.location)continue;
          const id=buildGroupCountId(row);
          const current=byId.get(id);
          byId.set(id,{...row,system_qty:Number(current?.system_qty||0)+Number(row.system_qty||0)});
        }
        baseByLocation.set(loc.id,byId);
      }
      const base=baseByLocation.get(loc.id).get(source.id);
      if(!base){report.unavailable++;continue;}
      let patch;
      try {
        if(typeof source.physical_qty!=='number' && typeof source.physical_qty!=='string')throw new Error('Cantidad inválida.');
        if(source.condition_qty!=null && typeof source.condition_qty!=='number' && typeof source.condition_qty!=='string')throw new Error('Afectación inválida.');
        if(!['buen_estado','mal_estado','vencido','averiado','oxidado','sin_identificar','otro'].includes(source.material_condition||'buen_estado'))throw new Error('Estado inválido.');
        patch=validateQuickCount(source);
      } catch {report.invalid++;continue;}
      const now=new Date().toISOString();
      await counts.add({
        id:source.id,campaign_id:base.campaign_id,location_id:base.location_id,warehouse:base.warehouse,zone:base.zone,
        location:base.location,material_code:base.material_code,material_name:base.material_name||'',material_name_cn:base.material_name_cn||'',unit:base.unit||'',
        ...patch,status:getStatusFromDifference(patch.physical_qty,base.system_qty),
        counted_by:user.email,counted_at:now,created_at:now,updated_at:now,sync_status:'pending',
        ...(source.count_team?{count_team:rebindCountTeam(source.count_team,now)}:{}),
        _base_updated_at:null
      });
      report.recovered++;
    }
    await tx.done;
    return report;
  } catch(error){
    try{tx.abort();}catch{}
    try{await tx.done;}catch{}
    throw error;
  }
}

export async function listLocalGroupCountsForInspection() {
  const db = await getDB();
  return db.getAll('group_counts');
}

export async function createOperationalBackup() {
  const db = await getDB();
  const tx = db.transaction(OPERATIONAL_STORES, 'readonly');
  const rows = await Promise.all(OPERATIONAL_STORES.map(name => tx.objectStore(name).getAll()));
  await tx.done;
  return {
    format: 'inventario-almacen-operational-backup',
    version: 1,
    databaseVersion: DB_VERSION,
    projectUrl:String(env.VITE_SUPABASE_URL||'').replace(/\/$/,''),
    exportedAt: new Date().toISOString(),
    stores: Object.fromEntries(OPERATIONAL_STORES.map((name, index) => [name, rows[index]]))
  };
}

export async function getLocalCampaignWork(campaignId) {
  const db = await getDB();
  const tx = db.transaction(['group_counts', 'found_items', 'counts', 'deleted_records'], 'readonly');
  const [groups, found, legacy, deleted] = await Promise.all([
    tx.objectStore('group_counts').index('campaign_id').getAll(campaignId),
    tx.objectStore('found_items').index('campaign_id').getAll(campaignId),
    tx.objectStore('counts').index('campaign_id').getAll(campaignId),
    tx.objectStore('deleted_records').getAll()
  ]);
  await tx.done;
  return groups.length + found.length + legacy.filter(row => row.physical_qty != null || row.sync_status === 'pending').length + deleted.filter(row => row.campaign_id === campaignId).length;
}

export async function clearLocalDatabase() {
  const db = await getDB();
  const stores = ['campaigns', 'locations', 'snapshot', 'counts', 'group_counts', 'found_items', 'deleted_records', 'review_batches', 'review_items', 'review_wms_stock', 'review_recounts', 'review_recount_lines', 'count_resolution_history'];
  const tx = db.transaction(stores, 'readwrite');
  await Promise.all(stores.map((store) => tx.objectStore(store).clear()));
  await tx.done;
}


export async function deleteLocalCampaignCascade(campaignId) {
  if (!campaignId) return { campaigns: 0, locations: 0, snapshot: 0, group_counts: 0, found_items: 0, counts: 0 };
  const db = await getDB();
  const stores = ['campaigns', 'locations', 'snapshot', 'counts', 'group_counts', 'found_items', 'deleted_records'];
  const tx = db.transaction(stores, 'readwrite');

  const locations = await tx.objectStore('locations').index('campaign_id').getAll(campaignId);
  const locationIds = new Set(locations.map((location) => location.id));
  const snapshot = await tx.objectStore('snapshot').index('campaign_id').getAll(campaignId);
  const counts = await tx.objectStore('counts').index('campaign_id').getAll(campaignId);
  const groupCounts = await tx.objectStore('group_counts').index('campaign_id').getAll(campaignId);
  const foundItems = await tx.objectStore('found_items').index('campaign_id').getAll(campaignId);
  const deletedRecords = await tx.objectStore('deleted_records').getAll();

  await tx.objectStore('campaigns').delete(campaignId);
  await Promise.all(locations.map((row) => tx.objectStore('locations').delete(row.id)));
  await Promise.all(snapshot.map((row) => tx.objectStore('snapshot').delete(row.id)));
  await Promise.all(counts.map((row) => tx.objectStore('counts').delete(row.id)));
  await Promise.all(groupCounts.map((row) => tx.objectStore('group_counts').delete(row.id)));
  await Promise.all(foundItems.map((row) => tx.objectStore('found_items').delete(row.id)));

  // Limpia marcas de borrado locales asociadas a códigos nuevos de la campaña eliminada.
  await Promise.all(deletedRecords.map(async (row) => {
    const recordId = row?.record_id || '';
    const belongsToDeletedLocation = row?.location_id && locationIds.has(row.location_id);
    const belongsToDeletedFound = foundItems.some((item) => item.id === recordId);
    if (belongsToDeletedLocation || belongsToDeletedFound) {
      await tx.objectStore('deleted_records').delete(row.id);
    }
  }));

  await tx.done;
  return {
    campaigns: 1,
    locations: locations.length,
    snapshot: snapshot.length,
    counts: counts.length,
    group_counts: groupCounts.length,
    found_items: foundItems.length
  };
}


// ---------------------------------------------------------------------------
// v23 - Revisión de diferencias
// ---------------------------------------------------------------------------

export async function saveReviewBatch(batch) {
  const db = await getDB();
  const now = new Date().toISOString();
  const record = {
    ...batch,
    sync_status: batch.sync_status || 'pending',
    created_at: batch.created_at || now,
    updated_at: now
  };
  await db.put('review_batches', record);
  return record;
}

export async function saveReviewBatches(rows, options = {}) {
  return putMany('review_batches', rows, options);
}

export async function listReviewBatches() {
  const db = await getDB();
  const rows = await db.getAll('review_batches');
  return rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

export async function getReviewBatch(id) {
  const db = await getDB();
  return db.get('review_batches', id);
}

export async function saveReviewItems(rows, options = {}) {
  const now = new Date().toISOString();
  return putMany('review_items', (rows || []).map((row) => ({
    ...row,
    sync_status: row.sync_status || 'pending',
    created_at: row.created_at || now,
    updated_at: row.updated_at || now
  })), options);
}

export async function listReviewItems(batchId) {
  const db = await getDB();
  const rows = await db.getAllFromIndex('review_items', 'batch_id', batchId);
  return rows.sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0) || String(a.material_code).localeCompare(String(b.material_code)));
}

export async function getReviewItem(id) {
  const db = await getDB();
  return db.get('review_items', id);
}

export async function updateReviewItem(id, changes) {
  const db = await getDB();
  const current = await db.get('review_items', id);
  if (!current) return null;
  const updated = {
    ...current,
    ...changes,
    sync_status: 'pending',
    updated_at: new Date().toISOString()
  };
  await db.put('review_items', updated);
  return updated;
}

export async function saveVerifiedReviewWmsBundle(batch,rows){
 const db=await getDB(),tx=db.transaction(['review_batches','review_wms_stock'],'readwrite');
 const headers=tx.objectStore('review_batches'),details=tx.objectStore('review_wms_stock');
 try{
  if(!batch?.id||!Array.isArray(rows)||!Number.isFinite(Date.parse(batch.updated_at))||rows.some(r=>r.batch_id!==batch.id||!r.id)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Base WMS no verificable.');
  const previous=await headers.get(batch.id),existing=await details.index('batch_id').getAll(batch.id);
  if(previous?.sync_status==='pending'||existing.some(r=>r.sync_status==='pending')||(previous&&Date.parse(previous.updated_at)>Date.parse(batch.updated_at))){await tx.done;return false;}
  if(previous?.inventory_period&&previous.inventory_period!==batch.inventory_period)throw Error('Inventario de revisión inconsistente.');
  for(const row of existing)await details.delete(row.id);
  for(const row of rows)await details.put({...row,sync_status:'synced'});
  await headers.put({...batch,sync_status:'synced'});await tx.done;return true;
 }catch(e){try{tx.abort();}catch{}try{await tx.done;}catch{}throw e;}
}

export async function replaceReviewWmsStock(batchId, rows) {
  const db = await getDB();
  const tx = db.transaction('review_wms_stock', 'readwrite');
  const existing = await tx.store.index('batch_id').getAll(batchId);
  await Promise.all(existing.map((row) => tx.store.delete(row.id)));
  const now = new Date().toISOString();
  await Promise.all((rows || []).map((row) => tx.store.put({
    ...row,
    sync_status: row.sync_status || 'pending',
    created_at: row.created_at || now,
    updated_at: row.updated_at || now
  })));
  await tx.done;
  return rows || [];
}

export async function saveReviewWmsStock(rows, options = {}) {
  const now = new Date().toISOString();
  return putMany('review_wms_stock', (rows || []).map((row) => ({
    ...row,
    sync_status: row.sync_status || 'pending',
    created_at: row.created_at || now,
    updated_at: row.updated_at || now
  })), options);
}

export async function listReviewWmsStock(batchId) {
  const db = await getDB();
  const rows = await db.getAllFromIndex('review_wms_stock', 'batch_id', batchId);
  return rows.sort((a, b) => `${a.material_code || ''}::${a.location || ''}::${a.batch || ''}`.localeCompare(`${b.material_code || ''}::${b.location || ''}::${b.batch || ''}`));
}

export async function listReviewWmsStockByMaterial(materialCode) {
  const db = await getDB();
  const code = String(materialCode || '').trim();
  if (!code) return [];
  return db.getAllFromIndex('review_wms_stock', 'material_code', code);
}

// The record and all location lines are committed together; the original
// revision is preserved for an optimistic remote write. No deletion on error.
export async function saveReviewRecountBundle(row,lines,expectedLocal){
 const db=await getDB();
 const tx=db.transaction(['review_recounts','review_recount_lines'],'readwrite');
 const records=tx.objectStore('review_recounts'),details=tx.objectStore('review_recount_lines');
 try{
  const existing=(await records.index('item_id').getAll(row.item_id))[0]||null;
  if((existing?.updated_at??null)!==(expectedLocal?.updated_at??null)|| (existing?.id??null)!==(expectedLocal?.id??null))throw Error('La revisión local cambió. Actualiza antes de guardar.');
  if(existing?.sync_status==='pending'&&!Object.hasOwn(existing,'_base_updated_at'))throw Error('Revisión pendiente anterior sin revisión base verificable.');
  if(lines.some(l=>l.item_id!==row.item_id||l.batch_id!==row.batch_id||l.recount_id!==row.id)||new Set(lines.map(l=>l.id)).size!==lines.length)throw Error('Detalle de revisión inconsistente.');
  const record={...row,_base_updated_at:existing?.sync_status==='pending'?existing._base_updated_at:existing?.updated_at??null,sync_status:'pending'};
  for(const previous of await details.index('item_id').getAll(row.item_id))await details.delete(previous.id);
  await records.put(record);for(const line of lines)await details.put({...line,sync_status:'pending'});
  await tx.done;return record;
 }catch(error){try{tx.abort();}catch{}try{await tx.done;}catch{}throw error;}
}
export async function readReviewRecountBundle(itemId){
 const db=await getDB();
 const tx=db.transaction(['review_recounts','review_recount_lines'],'readonly');
 const [records,lines]=await Promise.all([tx.objectStore('review_recounts').index('item_id').getAll(itemId),tx.objectStore('review_recount_lines').index('item_id').getAll(itemId)]);
 await tx.done;return {record:records[0]||null,lines};
}
export async function acknowledgeReviewRecountBundle(sent,lines){
 const db=await getDB();const tx=db.transaction(['review_recounts','review_recount_lines'],'readwrite');
 const records=tx.objectStore('review_recounts'),details=tx.objectStore('review_recount_lines');
 const current=await records.get(sent.id),currentLines=await details.index('item_id').getAll(sent.item_id);
 if(!samePendingRow(current,sent)||currentLines.length!==lines.length||lines.some(l=>!samePendingRow(currentLines.find(c=>c.id===l.id),l))){await tx.done;return false;}
 await records.put({...current,sync_status:'synced'});for(const line of currentLines)await details.put({...line,sync_status:'synced'});
 await tx.done;return true;
}

export async function saveReviewRecount(row) {
  const db = await getDB();
  const now = new Date().toISOString();
  const record = {
    ...row,
    sync_status: row.sync_status || 'pending',
    created_at: row.created_at || now,
    updated_at: now
  };
  await db.put('review_recounts', record);
  return record;
}

export async function saveReviewRecounts(rows, options = {}) {
  const now = new Date().toISOString();
  return putMany('review_recounts', (rows || []).map((row) => ({
    ...row,
    sync_status: row.sync_status || 'pending',
    created_at: row.created_at || now,
    updated_at: row.updated_at || now
  })), options);
}

export async function listReviewRecounts(batchId) {
  const db = await getDB();
  return db.getAllFromIndex('review_recounts', 'batch_id', batchId);
}

export async function getReviewRecountByItem(itemId) {
  const db = await getDB();
  const rows = await db.getAllFromIndex('review_recounts', 'item_id', itemId);
  return rows.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0] || null;
}

export async function listPendingReviewBatches() {
  const db = await getDB();
  return db.getAllFromIndex('review_batches', 'sync_status', 'pending');
}

export async function listPendingReviewItems() {
  const db = await getDB();
  return db.getAllFromIndex('review_items', 'sync_status', 'pending');
}

export async function listPendingReviewWmsStock() {
  const db = await getDB();
  return db.getAllFromIndex('review_wms_stock', 'sync_status', 'pending');
}

export async function listPendingReviewRecounts() {
  const db = await getDB();
  return db.getAllFromIndex('review_recounts', 'sync_status', 'pending');
}

export async function saveReviewRecountLines(rows, options = {}) {
  const now = new Date().toISOString();
  return putMany('review_recount_lines', (rows || []).map((row) => ({
    ...row,
    sync_status: row.sync_status || 'pending',
    created_at: row.created_at || now,
    updated_at: row.updated_at || now
  })), options);
}

// Never merge remote lines into a pending local recount (including a local
// recount with zero lines after an intentional removal).
export async function saveRemoteReviewRecountBundles(rows,lines){
 const db=await getDB(),tx=db.transaction(['review_recounts','review_recount_lines'],'readwrite');
 const records=tx.objectStore('review_recounts'),details=tx.objectStore('review_recount_lines');
 try{
  const [local,localLines]=await Promise.all([records.getAll(),details.getAll()]);
  const protectedItems=new Set([...local,...localLines].filter(r=>r.sync_status==='pending').map(r=>r.item_id));
  const byItem=new Map(rows.map(r=>[r.item_id,r]));
  for(const line of lines)if(!byItem.has(line.item_id)||byItem.get(line.item_id).id!==line.recount_id||byItem.get(line.item_id).batch_id!==line.batch_id)throw Error('El servidor entregó detalle de revisión incompleto.');
  for(const row of rows){
   if(protectedItems.has(row.item_id))continue;
   const old=local.find(r=>r.item_id===row.item_id);
   if(old&&Date.parse(old.updated_at)>Date.parse(row.updated_at))continue;
   for(const previous of await details.index('item_id').getAll(row.item_id))await details.delete(previous.id);
   if(old&&old.id!==row.id)await records.delete(old.id);
   await records.put({...row,sync_status:'synced'});
   for(const line of lines.filter(l=>l.item_id===row.item_id))await details.put({...line,sync_status:'synced'});
  }
  await tx.done;
 }catch(error){try{tx.abort();}catch{}try{await tx.done;}catch{}throw error;}
}

export async function replaceRemoteReviewRecountLines(rows = []) {
  const db = await getDB();
  const tx = db.transaction('review_recount_lines', 'readwrite');
  const store = tx.objectStore('review_recount_lines');
  const existing = await store.getAll();
  const pendingById = new Map(
    existing.filter((row) => row.sync_status === 'pending').map((row) => [row.id, row])
  );

  await store.clear();
  for (const row of rows || []) {
    if (pendingById.has(row.id)) continue;
    await store.put({
      ...row,
      sync_status: 'synced',
      created_at: row.created_at || new Date().toISOString(),
      updated_at: row.updated_at || new Date().toISOString()
    });
  }
  for (const row of pendingById.values()) await store.put(row);
  await tx.done;
  return rows || [];
}

export async function replaceReviewRecountLines(itemId, rows = []) {
  const db = await getDB();
  const tx = db.transaction('review_recount_lines', 'readwrite');
  const store = tx.objectStore('review_recount_lines');
  const existing = await store.index('item_id').getAll(itemId);
  await Promise.all(existing.map((row) => store.delete(row.id)));
  const now = new Date().toISOString();
  await Promise.all((rows || []).map((row) => store.put({
    ...row,
    sync_status: row.sync_status || 'pending',
    created_at: row.created_at || now,
    updated_at: row.updated_at || now
  })));
  await tx.done;
  return rows || [];
}

export async function listReviewRecountLines(batchId) {
  const db = await getDB();
  const rows = await db.getAllFromIndex('review_recount_lines', 'batch_id', batchId);
  return rows.sort((a, b) =>
    `${a.material_code || ''}::${a.location || ''}::${a.id || ''}`.localeCompare(
      `${b.material_code || ''}::${b.location || ''}::${b.id || ''}`
    )
  );
}

export async function listReviewRecountLinesByItem(itemId) {
  const db = await getDB();
  const rows = await db.getAllFromIndex('review_recount_lines', 'item_id', itemId);
  return rows.sort((a, b) => String(a.location || '').localeCompare(String(b.location || '')));
}

export async function listPendingReviewRecountLines() {
  const db = await getDB();
  return db.getAllFromIndex('review_recount_lines', 'sync_status', 'pending');
}

export async function deleteLocalReviewBatchCascade(batchId) {
  if (!batchId) return { batches: 0, items: 0, wms: 0, recounts: 0, recount_lines: 0 };
  const db = await getDB();
  const stores = ['review_batches', 'review_items', 'review_wms_stock', 'review_recounts', 'review_recount_lines'];
  const tx = db.transaction(stores, 'readwrite');
  const [items, wms, recounts, recountLines] = await Promise.all([
    tx.objectStore('review_items').index('batch_id').getAll(batchId),
    tx.objectStore('review_wms_stock').index('batch_id').getAll(batchId),
    tx.objectStore('review_recounts').index('batch_id').getAll(batchId),
    tx.objectStore('review_recount_lines').index('batch_id').getAll(batchId)
  ]);
  await tx.objectStore('review_batches').delete(batchId);
  await Promise.all(items.map((row) => tx.objectStore('review_items').delete(row.id)));
  await Promise.all(wms.map((row) => tx.objectStore('review_wms_stock').delete(row.id)));
  await Promise.all(recounts.map((row) => tx.objectStore('review_recounts').delete(row.id)));
  await Promise.all(recountLines.map((row) => tx.objectStore('review_recount_lines').delete(row.id)));
  await tx.done;
  return { batches: 1, items: items.length, wms: wms.length, recounts: recounts.length, recount_lines: recountLines.length };
}

export async function confirmResolvedCountLocally(expected,remote,user,choice){
 const db=await getDB();
 const tx=db.transaction(['group_counts','count_resolution_history'],'readwrite');
 try{
  const current=await tx.objectStore('group_counts').get(expected.id);
  if(!samePendingRow(current,expected))throw Error('El registro local cambió durante la decisión. Se conserva pendiente; vuelve a sincronizar.');
  for(const key of ['id','campaign_id','location_id','warehouse','zone','location','material_code','unit']){
   if(String(remote?.[key]??'')!==String(expected[key]??''))throw Error('La respuesta no corresponde al material.');
  }
  if(!remote.updated_at||remote.physical_qty==null)throw Error('Respuesta de conteo no confirmada.');
  const archive={id:uid('resolution'),campaign_id:current.campaign_id,location_id:current.location_id,material_code:current.material_code,count_id:current.id,decision:choice,reason:'Decisión explícita del contador o administrador',resolved_by:user.email,resolved_by_id:user.id,resolved_at:new Date().toISOString(),local_before:current,remote_observed:remote,sync_status:'local'};
  await tx.objectStore('count_resolution_history').add(archive);
  await tx.objectStore('group_counts').put({...remote,_base_updated_at:remote.updated_at,sync_status:'synced'});
  await tx.done;
 }catch(error){try{tx.abort();}catch{}try{await tx.done;}catch{}throw error;}
}

export async function readMaterialCatalogLocal(code){const db=await getDB();return db.getAllFromIndex('material_catalog','material_code',String(code).trim());}
export async function replaceMaterialCatalogLocal(rows){const db=await getDB();const tx=db.transaction('material_catalog','readwrite');await tx.store.clear();for(const row of rows)await tx.store.put(row);await tx.done;}
