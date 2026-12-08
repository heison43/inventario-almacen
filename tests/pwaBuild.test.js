import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {finalizePwa,SHELL_FILES} from '../scripts/finalize-pwa.mjs';
test('huella por compilación e inclusión de recursos cargados bajo demanda',async()=>{
 const root=await mkdtemp(join(tmpdir(),'inventory-pwa-'));
 try{
  const template=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');
  await mkdir(join(root,'assets','nested'),{recursive:true});
  for(const name of SHELL_FILES)await writeFile(join(root,name),'fixture '+name);
  await writeFile(join(root,'assets','main.js'),'main');
  await writeFile(join(root,'assets','nested','lazy.js'),'lazy');
  await writeFile(join(root,'sw.js'),template);
  const a=await finalizePwa(root);
  assert.ok(a.files.includes('assets/nested/lazy.js'));
  assert.ok((await readFile(join(root,'sw.js'),'utf8')).includes('"/assets/nested/lazy.js"'));
  await writeFile(join(root,'sw.js'),template);
  assert.equal((await finalizePwa(root)).version,a.version);
  await writeFile(join(root,'sw.js'),template);
  await writeFile(join(root,'assets','nested','lazy.js'),'updated');
  assert.notEqual((await finalizePwa(root)).version,a.version);
 }finally{await rm(root,{recursive:true,force:true});}
});
