import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openOperationalDatabase,OPERATIONAL_STORES,saveCampaignBundleLocal,updateGroupCount,buildGroupCountId,readLocationCountBundle,finalizeLocationLocally,createOperationalBackup,getPendingInventorySummary,currentLocationWrites,updateLocation,createDiscoveredLocation,saveFoundItem,listCampaigns,readCounterDashboardLocal,readMaterialCatalogLocal,replaceMaterialCatalogLocal} from '../src/lib/db.js';
import {applyVerifiedSnapshotLocations,listSnapshotByLocation,markRecordsSynced} from '../src/lib/db.js';
import {createAccountCacheBinding} from '../src/lib/accountCacheRules.js';

const profile={id:'12345678-1234-1234-1234-123456789abc',email:'general@example.com',role:'contador',active:true};
const other={...profile,id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'};
const projectUrl='https://test.invalid';
function binding(legacyName){return createAccountCacheBinding({projectUrl,legacyName,stores:OPERATIONAL_STORES,openDatabase:openOperationalDatabase});}

test('la base por cuenta conserva su contenido al reabrir y no copia datos a otra cuenta',async()=>{
 const a=binding('legacy-empty');
 const name=await a.bind(profile);
 const db=await openOperationalDatabase(name);
 await db.put('group_counts',{id:'saved',physical_qty:0,sync_status:'pending'});
 db.close();
 const reopened=binding('legacy-empty');
 assert.equal(await reopened.bind(profile),name);
 const db2=await openOperationalDatabase(reopened.name);
 assert.equal((await db2.get('group_counts','saved')).physical_qty,0);
 db2.close();
 await assert.rejects(()=>a.bind(other),/otra sesión/);
 const b=binding('legacy-empty');
 await b.bind(other);
 const isolated=await openOperationalDatabase(b.name);
 assert.equal(await isolated.get('group_counts','saved'),undefined);
 isolated.close();
 const old=await openOperationalDatabase('legacy-empty');
 assert.equal(await old.count('group_counts'),0);old.close();
});

test('no se reasignan ni borran los pendientes de la base anterior',async()=>{
 const legacy=await openOperationalDatabase('legacy-pending');
 await legacy.put('group_counts',{id:'old',physical_qty:8,sync_status:'pending'});
 legacy.close();
 const b=binding('legacy-pending');
 await assert.rejects(()=>b.bind(profile),/trabajo pendiente/);
 assert.equal(b.name,null);
 const check=await openOperationalDatabase('legacy-pending');
 assert.equal((await check.get('group_counts','old')).physical_qty,8);check.close();
});

test('conteo local: cero explícito, cierre, grupo y respaldo',async()=>{
 const campaign={id:'c-offline',status:'activa',name:'Prueba offline'};
 const location={id:'loc-offline',campaign_id:campaign.id,location:'2H01H0201',zone:'2H01H02',warehouse:'Higabra',location_key:'c-offline::2H01H0201',status:'pendiente',assigned_group:'grupo1',assigned_to:profile.email};
 const snapshot={id:'snapshot-offline',campaign_id:campaign.id,location_id:location.id,location:location.location,warehouse:location.warehouse,zone:location.zone,material_code:'001',unit:'EA',system_qty:5,batch:'L1'};
 await saveCampaignBundleLocal({campaign,locations:[location],snapshotItems:[snapshot]});
 const scope={user:profile,group:'grupo1'};
 const group={...snapshot,id:buildGroupCountId(snapshot)};
 await assert.rejects(()=>finalizeLocationLocally(location.id,scope),/pendientes/);
 await assert.rejects(()=>updateGroupCount(group,{physical_qty:5},{user:profile,group:'grupo2'}),/asignada/);
 const count=await updateGroupCount(group,{physical_qty:0,condition_qty:0,counted_by:profile.email},scope);
 assert.equal(count.status,'faltante');
 const saved=await readLocationCountBundle(campaign.id,location.id);
 assert.equal(saved.counts[0].physical_qty,0);
 const closed=await finalizeLocationLocally(location.id,scope);
 assert.equal(closed.status,'finalizada');
 await assert.rejects(()=>updateGroupCount(group,{physical_qty:2},scope),/cerrada/);
 assert.deepEqual(await currentLocationWrites([closed]),[]);
 const backup=await createOperationalBackup();
 assert.equal(backup.stores.group_counts.find(row=>row.id===group.id).physical_qty,0);
 assert.ok((await getPendingInventorySummary()).total>0);
});

test('ubicaciones encontradas separadas por almacén; los materiales heredan su ubicación',async()=>{
 const campaign={id:'c-discovered',status:'activa',name:'Prueba',warehouse:'Higabra',zone:'2H01H07'};
 const args={campaign,location:'2H01H0703',assignedGroup:'grupo1',userEmail:profile.email};
 assert.equal((await createDiscoveredLocation(args)).ok,false);
 const a=await createDiscoveredLocation({...args,warehouse:'Higabra'});
 const b=await createDiscoveredLocation({...args,warehouse:'Platanal'});
 assert.equal(a.ok,true);assert.equal(b.ok,true);assert.notEqual(a.location.id,b.location.id);
 assert.equal((await createDiscoveredLocation({...args,warehouse:'platanal'})).location.id,b.location.id);
 assert.equal((await createDiscoveredLocation({...args,warehouse:'Platanal',location:'2H01H0601'})).ok,false);
 const found=await saveFoundItem({location_id:b.location.id,campaign_id:campaign.id,warehouse:'Higabra',zone:'2H01H07',location:'2H01H0703',material_code:'001',unit:'EA',physical_qty:3},{user:profile,group:'grupo1'});
 assert.equal(found.warehouse,'Platanal');assert.equal(found.system_qty,0);
});

test('catálogo local consulta por código exacto y no forma parte de la cola operativa',async()=>{
 await replaceMaterialCatalogLocal([{material_code:'0001',unit:'EA',material_name:'Disco',unit_price:0},{material_code:'0001',unit:'ST',material_name:'Disco',unit_price:5},{material_code:'1',unit:'EA',material_name:'Otro'}]);
 assert.equal((await readMaterialCatalogLocal('0001')).length,2);
 assert.equal((await readMaterialCatalogLocal('1'))[0].material_name,'Otro');
 assert.equal((await readMaterialCatalogLocal('0001')).find(x=>x.unit==='EA').unit_price,0);
 assert.ok(!OPERATIONAL_STORES.includes('material_catalog'));
});

test('la versión 13 reabre la base del catálogo y conserva los registros pendientes',async()=>{
 const name='catalog-version-13-regression';
 const first=await openOperationalDatabase(name);
 assert.equal(first.version,13);
 await first.put('group_counts',{id:'version13-count',physical_qty:7,sync_status:'pending'});
 await first.put('material_catalog',{material_code:'0001',unit:'EA',material_name:'Disco'});
 first.close();
 const second=await openOperationalDatabase(name);
 assert.equal(second.version,13);
 assert.equal((await second.get('group_counts','version13-count')).physical_qty,7);
 assert.equal((await second.get('material_catalog',['0001','EA'])).material_name,'Disco');
 second.close();
});

test('reconciliación de base verificada elimina solo filas sincronizadas y conserva importaciones pendientes',async()=>{
 const campaign={id:'manifest-cache',name:'Prueba manifiesto',status:'activa',warehouse:'H',zone:'Z',sync_status:'synced'};
 const location={id:'manifest-l',campaign_id:campaign.id,warehouse:'H',zone:'Z',location:'L',location_key:'manifest-cache-L',status:'pendiente',sync_status:'synced'};
 const pendingLocation={...location,id:'manifest-p',location:'P',location_key:'manifest-cache-P'};
 const base={id:'manifest-s',campaign_id:campaign.id,location_id:location.id,warehouse:'H',zone:'Z',location:'L',material_code:'001',unit:'EA',batch:'B',system_qty:5,sync_status:'synced'};
 const pending={...base,id:'manifest-sp',location_id:pendingLocation.id,location:'P',sync_status:'pending'};
 await saveCampaignBundleLocal({campaign,locations:[location,pendingLocation],snapshotItems:[base,pending]});
 await markRecordsSynced('snapshot',[base.id]);
 const report=await applyVerifiedSnapshotLocations(new Map([[location.id,[]],[pendingLocation.id,[]]]));
 assert.equal(report.removed,1);
 assert.equal(report.deferred,1);
 assert.equal((await listSnapshotByLocation(location.id)).length,0);
 assert.equal((await listSnapshotByLocation(pendingLocation.id))[0].system_qty,5);
});

test('la asociación del inventario se conserva en la campaña local y su respaldo',async()=>{
 const campaign={id:'scope-cyclic-local',inventory_period:'CICLICO-2026-X',name:'Ciclo fixture',warehouse:'H',zone:'Z',status:'activa'};
 const location={id:'scope-cyclic-location',campaign_id:campaign.id,warehouse:'H',zone:'Z',location:'L',location_key:'scope-cyclic-key',status:'pendiente'};
 const item={id:'scope-cyclic-snapshot',campaign_id:campaign.id,location_id:location.id,warehouse:'H',zone:'Z',location:'L',material_code:'001',unit:'EA',system_qty:5};
 await saveCampaignBundleLocal({campaign,locations:[location],snapshotItems:[item]});
 const bundle=await readLocationCountBundle(campaign.id,location.id);
 assert.equal(bundle.campaign.inventory_period,campaign.inventory_period);
 const backup=await createOperationalBackup();
 assert.ok(JSON.stringify(backup).includes(campaign.inventory_period));
});

test('panel contador consulta únicamente el ejercicio elegido sin borrar otros pendientes',async()=>{
 const before=await getPendingInventorySummary();
 for(const [suffix,period] of [['a','C1'],['b','C2']]){
  const c={id:'period-scope-'+suffix,inventory_period:period,name:period,warehouse:'H',zone:'Z',status:'activa'};
  const l={id:c.id+'-l',campaign_id:c.id,warehouse:'H',zone:'Z',location:'L',location_key:c.id+'-key',status:'pendiente'};
  const row={id:c.id+'-s',campaign_id:c.id,location_id:l.id,warehouse:'H',zone:'Z',location:'L',material_code:'001',unit:'EA',system_qty:5};
  await saveCampaignBundleLocal({campaign:c,locations:[l],snapshotItems:[row]});
 }
 assert.deepEqual((await readCounterDashboardLocal({periodId:'C1'})).map(c=>c.id),['period-scope-a']);
 assert.deepEqual((await listCampaigns({periodId:'C2'})).map(c=>c.id),['period-scope-b']);
 assert.deepEqual(await readCounterDashboardLocal({periodId:''}),[]);
 assert.equal((await getPendingInventorySummary()).total,before.total+6);
});
test('el reconteo local y su detalle pendiente se conservan incluso al eliminar todas las líneas',async()=>{
 const {saveReviewRecountBundle,readReviewRecountBundle,saveRemoteReviewRecountBundles}=await import('../src/lib/db.js');
 const r={id:'test-atomic-r',batch_id:'test-atomic-b',item_id:'test-atomic-i',material_code:'001',recount_qty:5,updated_at:'2026-12-19T10:00:00Z',created_at:'2026-12-19T10:00:00Z'};
 const l={id:'test-atomic-l',batch_id:r.batch_id,item_id:r.item_id,recount_id:r.id,qty:5,updated_at:r.updated_at,created_at:r.created_at};
 await saveRemoteReviewRecountBundles([r],[l]);
 const old=(await readReviewRecountBundle(r.item_id)).record;
 await saveReviewRecountBundle({...r,recount_qty:null,updated_at:'2026-12-19T10:01:00Z'},[],old);
 await saveRemoteReviewRecountBundles([r],[l]);
 const kept=await readReviewRecountBundle(r.item_id);
 assert.equal(kept.record.sync_status,'pending');assert.equal(kept.record.recount_qty,null);assert.equal(kept.record._base_updated_at,r.updated_at);assert.equal(kept.lines.length,0);
 await assert.rejects(()=>saveReviewRecountBundle(r,[l],old),/cambió/);
});