import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePersonnelRows} from '../src/lib/personnelImport.js';
import {validatePeriodTransition} from '../src/lib/periodLifecycleRules.js';
test('personal Excel con columna de numeración y nombres oficiales, sin duplicar',()=>{
 assert.deepEqual(parsePersonnelRows([['','NOMBRE','CARGO'],[1,'ANA  PÉREZ','ALMACENISTA'],[2,'ana pérez','almacenista'],[3,'LUIS','AUXILIAR']]),[{full_name:'ANA  PÉREZ',job_title:'ALMACENISTA'},{full_name:'LUIS',job_title:'AUXILIAR'}]);
 assert.throws(()=>parsePersonnelRows([['NOMBRE','CARGO'],['ANA','X'],['ana','Y']]));
 assert.throws(()=>parsePersonnelRows([['NOMBRE','CARGO'],['ANA','']]));
});
test('activación acepta motivo corto sin relajar cierre',()=>{
 assert.equal(validatePeriodTransition('activate',{reason:'Inicio',cut_date:'2027-01-01'}).reason,'Inicio');
 assert.throws(()=>validatePeriodTransition('activate',{reason:'  ',cut_date:'2027-01-01'}));
 assert.throws(()=>validatePeriodTransition('archive',{reason:'Inicio',devices_checked:1,work_stopped:true,devices_verified:true,backups_verified:true}));
});
