import { findSnapshotByMaterialCode } from './db.js';
import { readReport } from './referenceInventory.js';

// El catálogo local es orientativo. Nunca copia cantidades, ubicación o lote.
import { materialSuggestions } from './materialSuggestionRules.js';

export async function lookupMaterialSuggestions(code,user){
 const exact=String(code??'').trim();
 const scope=String(user?.id||user?.email||user?.name||'local').toLowerCase().trim();
 const results=await Promise.allSettled([findSnapshotByMaterialCode(exact),readReport('wms',scope),readReport('sap',scope)]);
 const value=i=>results[i].status==='fulfilled'?results[i].value:null;
 return { suggestions:materialSuggestions(exact,[
  {label:'Campañas descargadas',rows:value(0)||[]},
  {label:'Archivo WMS local',rows:value(1)?.records||[]},
  {label:'Archivo SAP local',rows:value(2)?.records||[]}
 ]),partial:results.some(r=>r.status==='rejected') };
}
