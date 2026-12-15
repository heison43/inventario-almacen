// Canonical snapshot content; matches array_to_json(text[]) in PostgreSQL.
const fields=['id','campaign_id','location_id','warehouse','zone','location','material_code','material_name','material_name_cn','unit','batch','system_qty','department','purchase_order','unit_price','total_value','raw_lines'];
const numeric=new Set(['system_qty','unit_price','total_value','raw_lines']);
function decimal(value){
 const match=String(value).match(/^([+-]?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
 if(!match)throw Error('Valor numérico no compatible con la verificación de base.');
 const [,sign,whole,fraction='',power='0']=match;
 const exponent=Number(power);
 if(!Number.isSafeInteger(exponent)||Math.abs(exponent)>1000)throw Error('Valor numérico fuera de rango.');
 const digits=whole+fraction;
 const point=whole.length+exponent;
 let a=point<=0?'0':digits.slice(0,point).padEnd(point,'0');
 let b=point<=0?'0'.repeat(-point)+digits:digits.slice(point);
 a=a.replace(/^0+(?=\d)/,'');b=b.replace(/0+$/,'');
 return (sign==='-'&&(a!=='0'||b)?'-':'')+a+(b?'.'+b:'');
}
const encoder=new TextEncoder();
function compareBytes(a,b){
 const x=encoder.encode(a),y=encoder.encode(b);
 for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];
 return x.length-y.length;
}
export function canonicalSnapshotRow(row){
 return JSON.stringify(fields.map(key=>row[key]==null?null:numeric.has(key)?decimal(row[key]):String(row[key])));
}
export async function snapshotDigest(rows,cryptoApi=globalThis.crypto){
 if(!cryptoApi?.subtle)throw Error('Verificación criptográfica no disponible.');
 const content=[...rows].sort((a,b)=>compareBytes(a.id,b.id)).map(canonicalSnapshotRow).join('\n');
 const digest=await cryptoApi.subtle.digest('SHA-256',encoder.encode(content));
 return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
export function groupSnapshot(rows){
 const map=new Map();
 for(const row of rows){
  if(!map.has(row.location_id))map.set(row.location_id,[]);
  map.get(row.location_id).push(row);
 }
 return map;
}
export function validManifestEntry(entry){
 return Number.isSafeInteger(entry?.count)&&entry.count>=0&&/^[0-9a-f]{64}$/.test(entry?.digest||'');
}
export async function planSnapshotDownload(ids,localRows,manifest,{full=false,cryptoApi=globalThis.crypto}={}){
 const local=groupSnapshot(localRows);
 const changed=[];
 for(const id of ids){
  const expected=manifest[id];
  if(!validManifestEntry(expected))throw Error('Manifiesto incompleto para ubicación '+id);
  const rows=local.get(id)||[];
  if(full||rows.some(r=>r.sync_status!=='synced')||rows.length!==expected.count||await snapshotDigest(rows,cryptoApi)!==expected.digest)changed.push(id);
 }
 return changed;
}
export async function verifySnapshotDownload(ids,rows,manifest,cryptoApi=globalThis.crypto){
 const byId=groupSnapshot(rows),scope=new Set(ids);
 for(const id of ids)if(!byId.has(id))byId.set(id,[]);
 for(const id of byId.keys())if(!scope.has(id))throw Error('Base recibida fuera de alcance.');
 for(const id of ids){
  const expected=manifest[id],received=byId.get(id)||[];
  if(!validManifestEntry(expected)||received.length!==expected.count||new Set(received.map(r=>r.id)).size!==received.length||await snapshotDigest(received,cryptoApi)!==expected.digest)
    throw Error('La base cambió durante la descarga o está incompleta. Reintenta la sincronización.');
 }
 return byId;
}
