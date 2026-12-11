import test from 'node:test';
import assert from 'node:assert/strict';
import {getNavigationGroups,activeNavigationGroup,navigationView} from '../src/lib/navigationGroups.js';
const ids=groups=>groups.flatMap(g=>g.items.map(item=>item.id));
test('admin has every previously visible module exactly once in the intended group',()=>{
 const groups=getNavigationGroups({role:'admin',onlineMode:true,photos:true});
 assert.deepEqual(groups.map(g=>g.id),['inventory','operations','support']);
 assert.deepEqual(ids(groups),['admin','inventory-control','counter','reconciliation','count-history','photo-gallery','quick-lookup','reference-inventory','picking','difference-review','sync-center','users']);
 assert.equal(new Set(ids(groups)).size,ids(groups).length);
});
test('counter keeps only previously available modules',()=>{
 assert.deepEqual(ids(getNavigationGroups({role:'contador',onlineMode:true,photos:true})),['counter','quick-lookup','reference-inventory','picking','difference-review','sync-center']);
});
test('offline resumed mode exposes only count and sync, with no empty sections',()=>{
 for(const role of ['admin','contador']){
  const groups=getNavigationGroups({role,onlineMode:true,photos:true,offlineResumed:true});
  assert.deepEqual(ids(groups),['counter','sync-center']);
  assert.deepEqual(groups.map(g=>g.id),['inventory','support']);
 }
});
test('remote features keep existing availability flags',()=>{
 const local=ids(getNavigationGroups({role:'admin',onlineMode:false,photos:true}));
 assert.ok(!local.includes('count-history')&&!local.includes('photo-gallery'));
 const remote=ids(getNavigationGroups({role:'admin',onlineMode:true,photos:false}));
 assert.ok(remote.includes('count-history')&&!remote.includes('photo-gallery'));
});
test('active count detail belongs to inventory and navigation opens the relevant group',()=>{
 const groups=getNavigationGroups({role:'admin',onlineMode:true,photos:true});
 assert.equal(navigationView('count'),'counter');
 assert.equal(activeNavigationGroup(groups,'count'),'inventory');
 assert.equal(activeNavigationGroup(groups,'picking'),'operations');
 assert.equal(activeNavigationGroup(groups,'users'),'support');
 assert.equal(activeNavigationGroup(groups,'unknown'),null);
});
