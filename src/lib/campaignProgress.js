// Indicadores de la copia local; nunca certifican el desbloqueo de WMS.
export function summarizeCampaign(campaign,locations,snapshot,counts,found,pendingLocations){
 const countById=new Map(counts.map(row=>[row.id,row]));
 const byLocation=new Map(locations.map(row=>[row.id,{...row,expected:0,counted:0,confirmed:0,found:0,foundUnconfirmed:0,snapshotUnconfirmed:0,missingBase:true}]));
 const groupIds=new Set();
 for(const row of snapshot){
  const loc=byLocation.get(row.location_id);
  if(!loc||row.campaign_id!==campaign.id||loc.location!==row.location)continue;
  const id=[row.campaign_id,row.location_id,row.warehouse,row.zone,row.location,row.material_code,row.unit||''].map(v=>String(v??'').trim()).join('::');
  if(row.sync_status!=='synced')loc.snapshotUnconfirmed++;
  if(groupIds.has(id))continue;
  groupIds.add(id);
  loc.missingBase=false;loc.expected++;
  const c=countById.get(id);
  if(c&&c.physical_qty!==null&&c.physical_qty!==undefined&&c.physical_qty!==''&&Number.isFinite(Number(c.physical_qty))&&Number(c.physical_qty)>=0){
   loc.counted++;if(c.sync_status==='synced')loc.confirmed++;
  }
 }
 for(const row of found){const loc=byLocation.get(row.location_id);if(loc&&row.campaign_id===campaign.id&&row.location===loc.location){loc.found++;if(row.sync_status!=='synced'||row.physical_qty==null||row.physical_qty===''||!Number.isFinite(Number(row.physical_qty))||Number(row.physical_qty)<0)loc.foundUnconfirmed++;}}
 const rows=[...byLocation.values()].map(row=>{
  const pending=pendingLocations.get(row.id)||0;
  const closed=['finalizada','cerrada'].includes(row.status);
  const discovered=row.created_from_physical||String(row.id).startsWith('loc_found_');
  const baseAvailable=!row.missingBase||(discovered&&row.found>0);
  return {...row,pending,closed,baseAvailable,reviewReady:closed&&baseAvailable&&row.expected===row.confirmed&&pending===0&&row.sync_status==='synced'&&campaign.sync_status==='synced'&&row.snapshotUnconfirmed===0&&row.foundUnconfirmed===0};
 });
 const groups=new Map();
 for(const row of rows){
  const group=row.assigned_group||'Sin grupo';
  const aggregate=groups.get(group)||{group,locations:0,open:0,closed:0,expected:0,counted:0,confirmed:0,pending:0};
  aggregate.locations++;aggregate.open+=Number(!row.closed);aggregate.closed+=Number(row.closed);aggregate.expected+=row.expected;aggregate.counted+=row.counted;aggregate.confirmed+=row.confirmed;aggregate.pending+=row.pending;groups.set(group,aggregate);
 }
 return {campaign,rows,groups:[...groups.values()],expected:rows.reduce((n,r)=>n+r.expected,0),counted:rows.reduce((n,r)=>n+r.counted,0),confirmed:rows.reduce((n,r)=>n+r.confirmed,0),found:rows.reduce((n,r)=>n+r.found,0),closed:rows.filter(r=>r.closed).length,reviewReady:rows.filter(r=>r.reviewReady).length,missingBase:rows.filter(r=>!r.baseAvailable).length};
}
