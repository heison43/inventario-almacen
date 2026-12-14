import { findSnapshotByMaterialCode } from './db.js';
import { readReport } from './referenceInventory.js';

// El catálogo local es orientativo. Nunca copia cantidades, ubicación o lote.
import { materialSuggestions } from './materialSuggestionRules.js';
import {lookupMasterCatalog} from './materialCatalog.js';
import {catalogSuggestions} from './materialCatalogRules.js';

export async function lookupMaterialSuggestions(code,user,{online=true}={}){
 const exact=String(code??'').trim();
 let master;try{master=await lookupMasterCatalog(exact,{online});}catch{master={rows:[],partial:true};}
 if(master.rows.length)return {suggestions:catalogSuggestions(master.rows),partial:master.partial};
 const scope=String(user?.id||user?.email||user?.name||'local').toLowerCase().trim();
 const results=await Promise.allSettled([findSnapshotByMaterialCode(exact),readReport('wms',scope),readReport('sap',scope)]);
 const value=i=>results[i].status==='fulfilled'?results[i].value:null;
 return { suggestions:materialSuggestions(exact,[
  {label:'Campañas descargadas',rows:value(0)||[]},
  {label:'Archivo WMS local',rows:value(1)?.records||[]},
  {label:'Archivo SAP local',rows:value(2)?.records||[]}
 ]),partial:master.partial||results.some(r=>r.status==='rejected') };
}
