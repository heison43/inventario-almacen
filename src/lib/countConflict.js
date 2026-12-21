// Concurrencia optimista para conteos agrupados. No comparar relojes del dispositivo.
export function sameCountPayload(local, remote) {
  if (!remote) return false;
  const fields = ['id','campaign_id','location_id','warehouse','zone','location','material_code','material_name','material_name_cn','unit','physical_qty','status','counted_by','counted_at','material_condition','condition_qty','comment','count_team'];
  return fields.every(key => {
    const a=local[key]??null,b=remote[key]??null;
    if (key==='physical_qty'||key==='condition_qty') return a===null||b===null ? a===b : Number(a)===Number(b);
    if (key==='counted_at') return a===null||b===null ? a===b : Date.parse(a)===Date.parse(b);
    return a===b;
  });
}

export function decideCountWrite(local, remote) {
  if (sameCountPayload(local,remote)) return 'confirmed';
  if (!remote) return local._base_updated_at ? 'conflict' : 'insert';
  if (local._base_updated_at && local._base_updated_at===remote.updated_at) return 'update';
  return 'conflict';
}

export function sameCountValues(local,remote){
 if(!remote)return false;
 for(const k of ['physical_qty','condition_qty']){
  const a=local[k]??(k==='condition_qty'?0:null),b=remote[k]??(k==='condition_qty'?0:null);
  if(a==null||b==null){if(a!==b)return false;}else if(Number(a)!==Number(b))return false;
 }
 return (local.material_condition||'buen_estado')===(remote.material_condition||'buen_estado')&&(local.comment||'')===(remote.comment||'');
}
// A fresh revision is sufficient for concurrency, not for operational
// confirmation of changes to counts entered on another device.
export function decideDeviceCountWrite(local,remote,deviceId){
 const decision=decideCountWrite(local,remote);
 if(decision==='update'&&remote.physical_qty!=null&&!sameCountValues(local,remote)&&(!deviceId||remote.last_writer_device!==deviceId))return 'conflict';
 return decision;
}
