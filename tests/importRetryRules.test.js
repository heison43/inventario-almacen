import test from 'node:test';
import assert from 'node:assert/strict';
import {equivalentImportRow,validateInitialImportBundle,validateImportRelations,classifyRecoveredLocation,importRowDifferences,readImportRowsByIdentity} from '../src/lib/importRetryRules.js';
test('confirma equivalencia sin ocultar cambios de cantidad, código o estado',()=>{
 const a={id:'1',material_code:'001',system_qty:3,created_at:'2027-01-01T00:00:00.000Z'};
 assert.equal(equivalentImportRow(a,{...a,system_qty:'3',created_at:'2027-01-01T00:00:00+00:00'}),true);
 assert.equal(equivalentImportRow(a,{...a,system_qty:4}),false);
 assert.equal(equivalentImportRow(a,{...a,material_code:'1'}),false);
 assert.equal(equivalentImportRow({id:'l',status:'pendiente'},{id:'l',status:'finalizada'}),false);
});
test('reintento automático limitado a campaña inicial sin asignaciones',()=>{
 const c={campaign:{id:'c',status:'activa'},locations:[{id:'l',campaign_id:'c',status:'pendiente'}],snapshotItems:[{id:'s',campaign_id:'c',location_id:'l'}]};
 assert.equal(validateInitialImportBundle(c),true);
 assert.throws(()=>validateInitialImportBundle({...c,locations:[{...c.locations[0],assigned_group:'grupo1'}]}));
 assert.throws(()=>validateInitialImportBundle({...c,snapshotItems:[]}));
});

test('recupera la importación completa conservando la asignación local para envío posterior',()=>{
 const base={id:'l',campaign_id:'c',warehouse:'H',zone:'Z',location:'L1',status:'pendiente',assigned_to:null,assigned_group:null,finished_at:null,updated_at:'2027-01-01T00:00:00Z'};
 const assigned={...base,assigned_group:'grupo1',assigned_to:'counter@example.invalid',status:'asignada',updated_at:'2027-01-01T01:00:00Z'};
 const bundle={campaign:{id:'c',status:'activa'},locations:[assigned],snapshotItems:[{id:'s',campaign_id:'c',location_id:'l'}]};
 assert.equal(validateImportRelations(bundle),true);
 assert.equal(classifyRecoveredLocation(assigned,base),'pending_assignment');
 assert.equal(classifyRecoveredLocation(assigned,{...assigned,updated_at:'2027-01-01T01:01:00Z'}),'confirmed');
 assert.throws(()=>classifyRecoveredLocation(assigned,{...base,assigned_group:'grupo2'}));
 assert.throws(()=>classifyRecoveredLocation(assigned,{...base,status:'finalizada'}));
 assert.throws(()=>classifyRecoveredLocation(assigned,{...base,location:'L2'}));
 assert.throws(()=>classifyRecoveredLocation(assigned,null));
 assert.throws(()=>validateImportRelations({...bundle,snapshotItems:[...bundle.snapshotItems,...bundle.snapshotItems]}));
 assert.deepEqual(importRowDifferences({id:'s',system_qty:3},{id:'s',system_qty:4}),['system_qty']);
});

test('snapshot JSON con comillas y comas se consulta por ubicación y se identifica literalmente',async()=>{
 const first={id:JSON.stringify(['camp::Higabra::Z::L1::2010018583::250124-018','EA']),location_id:'loc-1',system_qty:10};
 const second={...first,id:JSON.stringify(['camp::Higabra::Z::L1::2010018583::250124-018','KG']),system_qty:2};
 const missing={...first,id:JSON.stringify(['camp::Higabra::Z::L1::2010018583::otro','EA'])};
 const unrelated={...first,id:'otro'};
 const calls=[];
 const result=await readImportRowsByIdentity('inventory_snapshot',[first,second,missing],{
  readByIds:()=>{throw Error('No usar IN sobre ID JSON');},
  readByLocations:async ids=>{calls.push(ids);return [first,second,unrelated];}
 });
 assert.deepEqual(calls,[['loc-1']]);
 assert.equal(result.size,2);
 assert.equal(equivalentImportRow(first,result.get(first.id)),true);
 assert.equal(equivalentImportRow(second,result.get(second.id)),true);
 assert.deepEqual(importRowDifferences(missing,result.get(missing.id)),['id']);
 assert.equal(result.has(unrelated.id),false);
});
test('campañas y ubicaciones conservan consulta directa por ID',async()=>{
 const row={id:'loc-a'};
 const r=await readImportRowsByIdentity('campaign_locations',[row],{readByIds:async ids=>{assert.deepEqual(ids,['loc-a']);return [row];},readByLocations:()=>{throw Error('no aplica');}});
 assert.deepEqual(r.get(row.id),row);
});
