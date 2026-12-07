export function materialSuggestions(code,sources){
 const exact=String(code??'').trim();
 if(!exact)return [];
 const unique=new Map();
 for(const source of sources){
  for(const row of source.rows||[]){
   if(String(row.material_code??row.code??'').trim()!==exact)continue;
   const name=String(row.material_name??row.description??'').trim();
   const chinese=String(row.material_name_cn??'').trim();
   const unit=String(row.unit??'').trim();
   if(!name&&!chinese&&!unit)continue;
   const key=JSON.stringify([name,chinese,unit]);
   if(!unique.has(key))unique.set(key,{name,chinese,unit,source:source.label});
  }
 }
 return [...unique.values()];
}
