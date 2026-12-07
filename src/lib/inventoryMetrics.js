// Métricas por registro de conteo (campaña, ubicación, código y UM), no suma de unidades incompatibles.
export function summarizeInventory(rows){
 const empty=()=>({expected:0,counted:0,confirmed:0,exact:0,shortages:0,surpluses:0,pending:0,invalid:0,found:0,foundConfirmed:0,physicalIssues:0,observations:0});
 const total=empty(),warehouses=new Map(),conditions=new Map();
 const numeric=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v));
 for(const row of rows){
  const warehouse=row.warehouse||'Sin almacén';
  if(!warehouses.has(warehouse))warehouses.set(warehouse,empty());
  const target=warehouses.get(warehouse);
  const inc=key=>{total[key]++;target[key]++;};
  const found=row.status==='encontrado';
  const valid=numeric(row.physical_qty)&&Number(row.physical_qty)>=0;
  if(found){inc('found');if(valid&&row.sync_status==='synced')inc('foundConfirmed');if(!valid)inc('invalid');}
  else{
   inc('expected');
   if(row.physical_qty==null||String(row.physical_qty).trim()==='')inc('pending');
   else if(!valid||!numeric(row.system_qty))inc('invalid');
   else{
    inc('counted');if(row.sync_status==='synced')inc('confirmed');
    const difference=Number((Number(row.physical_qty)-Number(row.system_qty)).toFixed(9));
    inc(difference===0?'exact':difference<0?'shortages':'surpluses');
   }
  }
  if(!valid)continue;
  const condition=row.material_condition||'buen_estado';
  if(condition!=='buen_estado'||(numeric(row.condition_qty)&&Number(row.condition_qty)>0)){
   inc('physicalIssues');
   const key=condition==='buen_estado'?'sin_clasificar':condition;
   conditions.set(key,(conditions.get(key)||0)+1);
  }
  if(String(row.comment||'').trim())inc('observations');
 }
 const finish=x=>({...x,accuracy:x.counted?100*x.exact/x.counted:null,coverage:x.expected?100*x.counted/x.expected:null});
 return {total:finish(total),warehouses:[...warehouses].map(([warehouse,metrics])=>({warehouse,...finish(metrics)})).sort((a,b)=>a.warehouse.localeCompare(b.warehouse)),conditions:[...conditions].map(([condition,count])=>({condition,count})).sort((a,b)=>b.count-a.count||a.condition.localeCompare(b.condition))};
}
