import test from 'node:test';
import assert from 'node:assert/strict';
import {equivalentImportRow,validateInitialImportBundle} from '../src/lib/importRetryRules.js';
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
