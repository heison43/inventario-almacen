import test from 'node:test';
import assert from 'node:assert/strict';
import {operationalDatabaseName,assertSameCacheBinding} from '../src/lib/accountCacheRules.js';
const p={id:'12345678-1234-1234-1234-123456789abc',role:'contador',active:true};
const project='https://example.supabase.co';
test('separa proyecto, cuenta y rol, sin depender del correo',()=>{
 const name=operationalDatabaseName(p,project);
 assert.equal(name,operationalDatabaseName({...p,email:'otro@empresa.com'},project+'/'));
 assert.notEqual(name,operationalDatabaseName({...p,role:'admin'},project));
 assert.notEqual(name,operationalDatabaseName({...p,id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'},project));
 assert.notEqual(name,operationalDatabaseName(p,'https://other.supabase.co'));
 assert.throws(()=>operationalDatabaseName({...p,active:false},project));
 assert.throws(()=>operationalDatabaseName({...p,id:''},project));
 assert.throws(()=>operationalDatabaseName(p,'http://example.supabase.co'));
});
test('no cambia de base durante la misma instancia',()=>{
 assert.equal(assertSameCacheBinding(null,'a'),'a');
 assert.equal(assertSameCacheBinding('a','a'),'a');
 assert.throws(()=>assertSameCacheBinding('a','b'));
});
