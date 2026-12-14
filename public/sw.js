// Solo recursos públicos de la compilación; los datos operativos quedan en IndexedDB.
// El postbuild sustituye estas dos constantes con la huella y el inventario de dist.
const CACHE_NAME = 'inventario-almacen-build-unconfigured';
const BUILD_FILES = [];
const APP_SHELL = ['/', ...BUILD_FILES];

self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    if(!BUILD_FILES.includes('/index.html'))throw Error('Service Worker sin inventario de compilación.');
    const cache=await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL.map(path=>new Request(path,{cache:'reload'})));
  })());
  // No activar una versión nueva sobre pestañas de conteo abiertas.
});

self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith('inventario-almacen-')&&key!==CACHE_NAME).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin)return;
  const navigation=request.mode==='navigate';
  const staticFile=!url.search&&BUILD_FILES.includes(url.pathname);
  if(!navigation&&!staticFile)return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE_NAME);
    if(!navigation){
      const cached=await cache.match(request);
      return cached||fetch(request);
    }
    try{
      const response=await fetch(request,{cache:'no-store'});
      if(![502,503,504].includes(response.status))return response;
      return (await cache.match('/index.html'))||response;
    }catch(error){
      const cached=await cache.match('/index.html');
      if(cached)return cached;
      throw error;
    }
  })());
});
