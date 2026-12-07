import test from 'node:test';
import assert from 'node:assert/strict';
import {materialSuggestions} from '../src/lib/materialSuggestionRules.js';
test('coincidencia exacta, deduplicación y alternativas por UM',()=>{
 const rows=[{material_code:'001',material_name:'Disco',unit:'EA',system_qty:100},{material_code:'001',material_name:'Disco',unit:'EA'},{material_code:'1',material_name:'Otro'}];
 const result=materialSuggestions('001',[{label:'Campañas',rows},{label:'WMS',rows:[{code:'001',description:'Disco',unit:'ST',lot:'L'}]}]);
 assert.equal(result.length,2);assert.equal(result[0].unit,'EA');assert.equal(result[1].unit,'ST');assert.equal('system_qty' in result[0],false);assert.equal('lot' in result[1],false);
});
