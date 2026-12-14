import {parseInventoryQuantity} from './importIntegrity.js';
export function buildMaterialCatalog(rows,mapping){
 for(const key of ['material_code','material_name','unit'])if(!mapping[key])throw Error('El catálogo necesita código, descripción y UM.');
 const unique=new Map();
 for(const [i,row] of rows.entries()){
  const get=k=>String(row[mapping[k]]??'').trim();
  const code=get('material_code'),unit=get('unit'),name=get('material_name'),cn=get('material_name_cn');
  if(!code||!unit||!name)throw Error('Fila '+(i+1)+': código, descripción y UM son obligatorios.');
  if(code.length>100||unit.length>30||name.length>4000)throw Error('Fila '+(i+1)+': longitud inválida.');
  let price=null;
  if(mapping.unit_price&&get('unit_price')!==''){price=parseInventoryQuantity(row[mapping.unit_price]);if(price<0)throw Error('Fila '+(i+1)+': precio negativo.');}
  const record={material_code:code,unit,material_name:name,material_name_cn:cn,unit_price:price};
  const key=JSON.stringify([code,unit]);
  if(unique.has(key)&&JSON.stringify(unique.get(key))!==JSON.stringify(record))throw Error('Referencias diferentes para '+code+' / '+unit+'. Corrige el catálogo antes de cargarlo.');
  unique.set(key,record);
 }
 if(!unique.size)throw Error('El catálogo está vacío.');
 return [...unique.values()];
}
export function catalogSuggestions(rows){return rows.map(row=>({name:row.material_name,chinese:row.material_name_cn||'',unit:row.unit,price:row.unit_price??null,source:'Catálogo maestro'}));}
