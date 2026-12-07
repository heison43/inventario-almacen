// Orientación para reconteo, no ajustes de existencias. Compara únicamente dentro del mismo corte.
export function findLocationDifferences(rows){
 const groups=new Map();
 for(const row of rows){
  const {campaign_id,warehouse,material_code,unit,location}=row;
  if(!campaign_id||!warehouse||!material_code||!String(unit??'').trim()||!location)continue;
  const key=JSON.stringify([campaign_id,warehouse,material_code,unit]);
  if(!groups.has(key))groups.set(key,{key,campaign_id,campaign_name:row.campaign_name,warehouse,material_code,material_name:row.material_name,unit,locations:new Map(),incomplete:false});
  const g=groups.get(key);
  if(!g.locations.has(location))g.locations.set(location,{location,net:0});
  if(row.difference==null||row.difference===''||row.status==='pendiente'||!Number.isFinite(Number(row.difference))){g.incomplete=true;continue;}
  const loc=g.locations.get(location);loc.net+=Number(row.difference);
 }
 const output=[];
 for(const g of groups.values()){
  const values=[...g.locations.values()].map(r=>({...r,net:Number(r.net.toFixed(9))}));
  const shortages=values.filter(r=>r.net<0);
  const surpluses=values.filter(r=>r.net>0);
  if(!shortages.length||!surpluses.length)continue;
  const missing=Number(shortages.reduce((n,r)=>n-r.net,0).toFixed(9));
  const excess=Number(surpluses.reduce((n,r)=>n+r.net,0).toFixed(9));
  const {locations,...details}=g;
  output.push({...details,shortages,surpluses,missing,excess,potential:Math.min(missing,excess),net:Number((excess-missing).toFixed(9)),balanced:Math.abs(excess-missing)<1e-9&&!g.incomplete});
 }
 return output.sort((a,b)=>Number(b.balanced)-Number(a.balanced)||a.material_code.localeCompare(b.material_code)||a.warehouse.localeCompare(b.warehouse));
}
