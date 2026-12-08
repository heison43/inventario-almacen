// Solo confirma datos equivalentes; nunca autoriza reemplazar registros remotos.
export function equivalentImportRow(expected,actual){
 if(!actual||actual.id!==expected.id)return false;
 const numeric=new Set(['system_qty','unit_price','total_value','raw_lines']);
 return Object.keys(expected).every(key=>{
  if(key==='updated_at')return true;
  const a=expected[key],b=actual[key];
  if(a==null||b==null)return a==null&&b==null;
  if(numeric.has(key))return Number.isFinite(Number(a))&&Number.isFinite(Number(b))&&Number(a)===Number(b);
  if(['created_at','cut_date','finished_at'].includes(key))return Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
  return a===b;
 });
}
export function validateInitialImportBundle({campaign,locations,snapshotItems}){
 if(!campaign||campaign.status!=='activa'||!locations?.length||!snapshotItems?.length)throw Error('La campaña pendiente no tiene una base inicial completa.');
 const ids=new Set(locations.map(row=>row.id));
 if(ids.size!==locations.length||locations.some(row=>row.campaign_id!==campaign.id||row.status!=='pendiente'||row.assigned_to||row.assigned_group||row.finished_at))throw Error('La campaña pendiente ya tiene asignaciones o estados modificados. Requiere revisión administrativa.');
 if(snapshotItems.some(row=>row.campaign_id!==campaign.id||!ids.has(row.location_id))||new Set(snapshotItems.map(row=>row.location_id)).size!==ids.size)throw Error('La base pendiente contiene relaciones incompletas.');
 return true;
}
