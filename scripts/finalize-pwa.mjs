import {createHash} from 'node:crypto';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const SHELL_FILES=['index.html','manifest.webmanifest','favicon.ico','icon-192.png','icon-512.png','app-icon.png','favicon-32.png','favicon-16.png','apple-touch-icon.png'];
async function listAssets(root,prefix='assets'){
 const entries=await readdir(join(root,prefix),{withFileTypes:true});
 const all=[];
 for(const entry of entries){
  const path=prefix+'/'+entry.name;
  if(entry.isDirectory())all.push(...await listAssets(root,path));
  else if(entry.isFile())all.push(path);
 }
 return all;
}
export async function finalizePwa(dist){
 const files=[...new Set([...SHELL_FILES,...await listAssets(dist)])].sort();
 const template=await readFile(join(dist,'sw.js'),'utf8');
 const versionMarker="const CACHE_NAME = 'inventario-almacen-build-unconfigured';";
 const filesMarker='const BUILD_FILES = [];';
 if(!template.includes(versionMarker)||!template.includes(filesMarker))throw Error('Plantilla del service worker no reconocida.');
 const hash=createHash('sha256').update(template);
 for(const path of files){
  const bytes=await readFile(join(dist,path));
  hash.update(path+'\0'+bytes.length+'\0');hash.update(bytes);
 }
 const version='inventario-almacen-build-'+hash.digest('hex').slice(0,20);
 const worker=template.replace(versionMarker,'const CACHE_NAME = '+JSON.stringify(version)+';').replace(filesMarker,'const BUILD_FILES = '+JSON.stringify(files.map(path=>'/'+path))+';');
 await writeFile(join(dist,'sw.js'),worker);
 return {version,files};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await finalizePwa(resolve('dist'));
 console.log('PWA:',result.version,'·',result.files.length,'recursos');
}
