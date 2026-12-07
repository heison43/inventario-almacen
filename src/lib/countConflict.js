// Concurrencia optimista para conteos agrupados. No comparar relojes del dispositivo.
export function sameCountPayload(local, remote) {
  if (!remote) return false;
  const fields = ['id','campaign_id','location_id','warehouse','zone','location','material_code','material_name','material_name_cn','unit','physical_qty','status','counted_by','counted_at','material_condition','condition_qty','comment'];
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
