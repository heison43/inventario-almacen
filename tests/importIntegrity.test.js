import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInventoryQuantity,snapshotIdentity} from '../src/lib/importIntegrity.js';
test('cantidades reales no se convierten silenciosamente en cero ni se multiplican',()=>{
 assert.equal(parseInventoryQuantity(12.5),12.5);
 assert.equal(parseInventoryQuantity('12.5'),12.5);
 assert.equal(parseInventoryQuantity('12,5'),12.5);
 assert.equal(parseInventoryQuantity('1.234,56'),1234.56);
 assert.equal(parseInventoryQuantity(0),0);
 for(const value of ['',null,'xyz','1.2.3',Infinity])assert.throws(()=>parseInventoryQuantity(value));
});
test('unidades diferentes no se consolidan juntas',()=>{
 assert.notEqual(snapshotIdentity('a','EA'),snapshotIdentity('a','M'));
 assert.equal(snapshotIdentity('a',' EA '),snapshotIdentity('a','EA'));
});
