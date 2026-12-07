import test from 'node:test';
import assert from 'node:assert/strict';
import {findLocationDifferences} from '../src/lib/locationDifferences.js';
const base={campaign_id:'c',warehouse:'H',material_code:'001',unit:'EA',status:'faltante'};
const a={...base,location:'L1',difference:-10},b={...base,location:'L2',difference:10,status:'encontrado'};
test('detecta compensación posible dentro de la misma campaña y UM',()=>{
 assert.equal(findLocationDifferences([a,b])[0].balanced,true);
 assert.equal(findLocationDifferences([a,{...b,difference:4}])[0].net,-6);
 assert.equal(findLocationDifferences([a,b,{...base,location:'L3',difference:null,status:'pendiente'}])[0].balanced,false);
});
test('no cruza diferentes cortes, almacenes, unidades ni la misma ubicación',()=>{
 for(const patch of [{campaign_id:'d'},{warehouse:'P'},{unit:'M'},{location:'L1'}])assert.equal(findLocationDifferences([a,{...b,...patch}]).length,0);
});
