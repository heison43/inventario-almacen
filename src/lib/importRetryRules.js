// Solo confirma datos equivalentes; nunca autoriza reemplazar registros remotos.
export function importRowDifferences(expected,actual){
 if(!actual||actual.id!==expected.id)return ['id'];
 const numeric=new Set(['system_qty','unit_price','total_value','raw_lines']);
 return Object.keys(expected).filter(key=>{
  if(key==='updated_at')return false;
  const a=expected[key],b=actual[key];
  if(a==null||b==null)return !(a==null&&b==null);
  if(numeric.has(key))return !(Number.isFinite(Number(a))&&Number.isFinite(Number(b))&&Number(a)===Number(b));
  if(['created_at','cut_date','finished_at'].includes(key))return !(Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b));
  return a!==b;
 });
}
export function equivalentImportRow(expected,actual){return importRowDifferences(expected,actual).length===0;}
export function isInitialImportLocation(row){
 return row.status==='pendiente'&&!row.assigned_to&&!row.assigned_group&&!row.finished_at;
}
export function validateImportRelations({campaign,locations,snapshotItems}){
 if(!campaign||campaign.status!=='activa'||!locations?.length||!snapshotItems?.length)throw Error('La campaña pendiente no tiene una base inicial completa.');
 const ids=new Set(locations.map(row=>row.id));
 if(ids.size!==locations.length||locations.some(row=>row.campaign_id!==campaign.id))throw Error('La campaña pendiente tiene ubicaciones inconsistentes.');
 if(snapshotItems.some(row=>row.campaign_id!==campaign.id||!ids.has(row.location_id))||new Set(snapshotItems.map(row=>row.location_id)).size!==ids.size||new Set(snapshotItems.map(row=>row.id)).size!==snapshotItems.length)throw Error('La base pendiente contiene relaciones incompletas.');
 return true;
}
export function validateInitialImportBundle(bundle){
 validateImportRelations(bundle);
 if(bundle.locations.some(row=>!isInitialImportLocation(row)))throw Error('La campaña pendiente ya tiene asignaciones o estados modificados. Requiere revisión administrativa.');
 return true;
}
// Solo para una importación YA completa en servidor. Una asignación local
// distinta de la inicial no se confirma como enviada. Cualquier otro estado
// remoto distinto del local requiere revisión, sin reescribirlo.
export function classifyRecoveredLocation(local,remote){
 if(equivalentImportRow(local,remote))return 'confirmed';
 const initial={...local,assigned_to:null,assigned_group:null,status:'pendiente',finished_at:null};
 if(equivalentImportRow(initial,remote))return 'pending_assignment';
 throw Error('Ubicación '+local.id+': conflicto con servidor ('+importRowDifferences(local,remote).join(', ')+'). No se sobrescribió el registro.');
}

// Los IDs de snapshot son JSON serializado (comillas y comas).
// Nunca pasarlos al filtro PostgREST IN; leer por ubicación y comparar
// los identificadores originales de forma exacta, sin normalizarlos.
export async function readImportRowsByIdentity(table,rows,{readByIds,readByLocations}){
 if(!rows.length)return new Map();
 const expected=new Set(rows.map(row=>row.id));
 let remote;
 if(table==='inventory_snapshot'){
  const locations=[...new Set(rows.map(row=>row.location_id))];
  if(locations.some(id=>typeof id!=='string'||!id))throw Error('Base de inventario sin ubicación válida.');
  remote=await readByLocations(locations);
 }else remote=await readByIds([...expected]);
 return new Map(remote.filter(row=>expected.has(row.id)).map(row=>[row.id,row]));
}
