import {supabase,isSupabaseConfigured} from './supabaseClient.js';
import {readMaterialCatalogLocal,replaceMaterialCatalogLocal} from './db.js';
import {parseInventoryFile,autoDetectMapping} from './importInventory.js';
import {buildMaterialCatalog} from './materialCatalogRules.js';
const columns='material_code,unit,material_name,material_name_cn,unit_price,updated_at';
export async function uploadMaterialCatalog(file){
 if(!isSupabaseConfigured||!navigator.onLine)throw Error('Conéctate a internet para cargar el catálogo.');
 const parsed=await parseInventoryFile(file);
 const rows=buildMaterialCatalog(parsed.rows,autoDetectMapping(parsed.columns));
 if(!window.confirm('Se incorporarán o actualizarán '+rows.length+' referencias del catálogo compartido. No se modificarán cantidades ni campañas. ¿Continuar?'))return 0;
 let confirmed=0;
 for(let i=0;i<rows.length;i+=500){
  const {error}=await supabase.from('inventory_material_catalog').upsert(rows.slice(i,i+500).map(row=>({...row,updated_at:new Date().toISOString()})),{onConflict:'material_code,unit'});
  if(error)throw Error('Referencias confirmadas: '+confirmed+'. '+error.message+' Puedes volver a cargar el mismo archivo.');
  confirmed+=Math.min(500,rows.length-i);
 }
 return confirmed;
}
export async function downloadMaterialCatalog(){
 if(!isSupabaseConfigured||!navigator.onLine)throw Error('Conéctate a internet para descargar el catálogo.');
 const rows=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await supabase.from('inventory_material_catalog').select(columns).order('material_code').order('unit').range(offset,offset+499);
  if(error)throw Error(error.message);
  rows.push(...(data||[]));if((data||[]).length<500)break;
 }
 await replaceMaterialCatalogLocal(rows);return rows.length;
}
export async function lookupMasterCatalog(code,{online=true}={}){
 if(online&&isSupabaseConfigured&&navigator.onLine){
  try{const {data,error}=await supabase.from('inventory_material_catalog').select(columns).eq('material_code',code).order('unit').limit(100).abortSignal(AbortSignal.timeout(6000));if(!error)return {rows:data||[],partial:false};}catch{}
 }
 return {rows:await readMaterialCatalogLocal(code),partial:online&&isSupabaseConfigured&&navigator.onLine};
}
