export function parseInventoryQuantity(value){
 if(typeof value==='number'&&Number.isFinite(value))return value;
 if(typeof value!=='string'||!value.trim())throw Error('Cantidad de sistema vacía o inválida');
 const text=value.trim();
 let normalized=text;
 if(/^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(text))normalized=text.replace(/\./g,'').replace(',','.');
 else if(/^[+-]?\d+(?:[.,]\d+)?$/.test(text))normalized=text.replace(',','.');
 else throw Error('Cantidad de sistema inválida o formato ambiguo');
 const result=Number(normalized);
 if(!Number.isFinite(result))throw Error('Cantidad de sistema inválida');
 return result;
}

export function snapshotIdentity(baseKey,unit){return JSON.stringify([baseKey,String(unit??'').trim()]);}
