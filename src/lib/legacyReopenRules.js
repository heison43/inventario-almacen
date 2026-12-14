// A legacy offline reopen is only a pending state, not an authorization.
const norm=value=>value==null||value===''?null:String(value);
const identity=['id','campaign_id','warehouse','zone','location','location_key','assigned_group','assigned_to'];
export function sameLocationAssignment(local,remote){
 return Boolean(local&&remote&&identity.every(key=>norm(local[key])===norm(remote[key])));
}
export function isLegacyReopen(local,remote){
 return local?.sync_status==='pending'&&local.status==='en_conteo'&&!local.finished_at&&
 ['finalizada','cerrada'].includes(remote?.status)&&Boolean(remote.finished_at)&&sameLocationAssignment(local,remote);
}
export function mayConfirmLegacyReopen(local,remote){
 return local?.sync_status==='pending'&&local.status==='en_conteo'&&!local.finished_at&&
 remote?.status==='en_conteo'&&!remote.finished_at&&sameLocationAssignment(local,remote);
}
