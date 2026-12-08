import {locationIsClosed} from './countIntegrity.js';
export function hasPhysicalQuantity(row){
 const value=row?.physical_qty;
 return (typeof value==='number'||(typeof value==='string'&&value.trim()!==''))&&Number.isFinite(Number(value))&&Number(value)>=0;
}
export function startAfterSavedCount(location,row,now){
 if(!location||locationIsClosed(location)||location.status==='en_conteo'||!hasPhysicalQuantity(row))return null;
 return {...location,status:'en_conteo',sync_status:'pending',updated_at:now};
}
export function summarizeLocationProgress(location,snapshot,counts,found,groupId,blind=false){
 const belongs=row=>row.campaign_id===location.campaign_id&&row.location_id===location.id;
 const expected=new Set(snapshot.filter(belongs).map(groupId));
 const saved=counts.filter(row=>belongs(row)&&expected.has(row.id)&&hasPhysicalQuantity(row));
 const counted=new Set(saved.map(row=>row.id)).size;
 const foundSaved=found.filter(row=>belongs(row)&&hasPhysicalQuantity(row));
 const discovered=Boolean(location.created_from_physical||String(location.id).startsWith('loc_found_'));
 const baseAvailable=expected.size>0||discovered;
 const issues=new Set();
 for(const row of [...saved,...foundSaved]){
  if((row.material_condition&&row.material_condition!=='buen_estado')||Number(row.condition_qty||0)>0||String(row.comment||'').trim()||(!blind&&['faltante','sobrante'].includes(row.status))||foundSaved.includes(row))issues.add(row.id);
 }
 // Never undo a closure or publish a status just by reading. Legacy empty
 // open locations with downloaded base are shown as pending.
 const displayStatus=locationIsClosed(location)?'finalizada':counted+foundSaved.length>0?'en_conteo':!baseAvailable&&location.status==='en_conteo'?'en_conteo':'pendiente';
 return {total:expected.size,counted,found:foundSaved.length,issues:issues.size,baseAvailable,displayStatus};
}
export function summarizeCampaignLocations(locations){
 return locations.reduce((a,l)=>{
  const p=l.progress||{};a.total++;a[p.displayStatus==='finalizada'?'done':p.displayStatus==='en_conteo'?'started':'pending']++;
  a.expected+=p.total||0;a.counted+=p.counted||0;a.found+=p.found||0;a.issues+=p.issues||0;
  a.unsynced+=Number(!l.syncState?.synced);a.missingBase+=Number(!p.baseAvailable);return a;
 },{total:0,done:0,started:0,pending:0,expected:0,counted:0,found:0,issues:0,unsynced:0,missingBase:0});
}
