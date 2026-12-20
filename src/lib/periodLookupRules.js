// Do not combine successive inventory observations or incompatible units.
export function summarizeByPeriodAndUnit(rows,periods){
 const labels=new Map(periods.map(p=>[p.id,p.name]));
 const groups=new Map();
 const keysByGroup=new Map();
 const overlapsByGroup=new Map();
 for(const row of rows){
  if(!labels.has(row.inventory_period))throw Error('Registro sin período verificado.');
  const unit=String(row.unit||'Sin UM');
  const key=JSON.stringify([row.inventory_period,unit]);
  if(!groups.has(key))groups.set(key,{period:row.inventory_period,name:labels.get(row.inventory_period),unit,rows:0,pending:0,system:0,countedSystem:0,physical:0,difference:0,counted:0});
  const x=groups.get(key);
  if(!keysByGroup.has(key)){keysByGroup.set(key,new Map());overlapsByGroup.set(key,new Set());}
  const physicalKey=JSON.stringify([row.warehouse||'',row.zone||'',row.location||'',row.material_code||'',unit]);
  const seen=keysByGroup.get(key);
  if(seen.has(physicalKey)&&seen.get(physicalKey)!==row.campaign_id)overlapsByGroup.get(key).add(physicalKey);
  else seen.set(physicalKey,row.campaign_id);
  const sys=Number(row.system_qty??0);
  if(!Number.isFinite(sys))throw Error('Cantidad de sistema inválida.');
  x.rows++;x.system+=sys;
  if(row.physical_qty==null||row.physical_qty===''){x.pending++;continue;}
  const qty=Number(row.physical_qty);
  if(!Number.isFinite(qty))throw Error('Cantidad física inválida.');
  x.counted++;x.countedSystem+=sys;x.physical+=qty;x.difference+=qty-sys;
 }
 return Array.from(groups,([key,x])=>{
  const overlaps=overlapsByGroup.get(key).size;
  return {...x,overlaps,system:overlaps?null:x.system,countedSystem:overlaps?null:x.countedSystem,physical:!overlaps&&x.counted?x.physical:null,difference:!overlaps&&x.counted?x.difference:null};
 }).sort((a,b)=>a.period.localeCompare(b.period)||a.unit.localeCompare(b.unit));
}
