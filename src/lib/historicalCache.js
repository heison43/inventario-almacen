import {openDB} from 'idb';
import {historyKey,historicalTables,assertNotAborted} from './historicalReadRules.js';
let dbPromise;
function database(){if(!dbPromise)dbPromise=openDB('inventario-historico-cache-v1',1,{upgrade(db){const s=db.createObjectStore('campaigns',{keyPath:'key'});s.createIndex('scope','scope');}}).catch(e=>{dbPromise=null;throw e;});return dbPromise;}
function valid(row,scope,id){return row?.scope===scope&&row.key===historyKey(scope,id)&&row.complete===true&&row.campaign?.id===id&&Object.keys(historicalTables).every(k=>Array.isArray(row[k])&&row[k].every(r=>r.campaign_id===id));}
export async function readHistoryCache(scope,ids){try{const db=await database();const tx=db.transaction('campaigns');const rows=await Promise.all(ids.map(id=>tx.store.get(historyKey(scope,id))));await tx.done;return new Map(rows.filter((r,i)=>valid(r,scope,ids[i])).map(r=>[r.campaign.id,r]));}catch{return new Map();}}
export async function storeHistoryCache(scope,entries,signal){try{assertNotAborted(signal);const db=await database();assertNotAborted(signal);const tx=db.transaction('campaigns','readwrite');await Promise.all(entries.map(row=>tx.store.put({...row,scope,key:historyKey(scope,row.campaign.id),complete:true,cachedAt:new Date().toISOString()})));await tx.done;return true;}catch{return false;}}
export async function clearHistoryCache(scope){const db=await database();const tx=db.transaction('campaigns','readwrite');for await(const cursor of tx.store.index('scope').iterate(scope))await cursor.delete();await tx.done;}
