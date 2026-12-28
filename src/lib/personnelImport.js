import * as XLSX from 'xlsx';
const normalize=value=>String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('es');
export function parsePersonnelRows(rows){
 if(!Array.isArray(rows)||!rows.length)throw Error('El archivo está vacío.');
 const header=rows[0].map(normalize);
 const nameIndex=header.indexOf('nombre'),jobIndex=header.indexOf('cargo');
 if(nameIndex<0||jobIndex<0)throw Error('El archivo debe incluir las columnas NOMBRE y CARGO.');
 const result=[],seen=new Map();
 for(let i=1;i<rows.length;i++){
  const row=rows[i],full_name=String(row[nameIndex]??'').trim(),job_title=String(row[jobIndex]??'').trim();
  if(!full_name&&!job_title)continue;
  if(full_name.length<2||full_name.length>160||!job_title||job_title.length>160)throw Error('Nombre o cargo inválido en la fila '+(i+1)+'.');
  const key=normalize(full_name);
  if(seen.has(key)){if(seen.get(key)!==normalize(job_title))throw Error('Nombre repetido con diferentes cargos: '+full_name);continue;}
  seen.set(key,normalize(job_title));result.push({full_name,job_title});
 }
 if(!result.length||result.length>1000)throw Error('El archivo debe contener de 1 a 1000 personas.');
 return result;
}
export async function parsePersonnelFile(file){
 if(!file||file.size>5*1024*1024||! /\.(xlsx|xls)$/i.test(file.name))throw Error('Selecciona un Excel de hasta 5 MB.');
 const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});
 if(!wb.SheetNames.length)throw Error('El archivo no tiene hojas.');
 return parsePersonnelRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:false,defval:''}));
}
