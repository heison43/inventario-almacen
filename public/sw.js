// Cache Storage se limita a recursos públicos de la propia aplicación.
// La información operativa se guarda explícitamente en IndexedDB.
const CACHE_NAME = 'inventario-almacen-v26-shell';
const APP_SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.ico', '/icon-192.png', '/icon-512.png', '/app-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL);
    const html = await (await cache.match('/index.html')).text();
    const assets = [...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map((match) => match[1]);
    await cache.addAll([...new Set(assets)]);
  })());
  // Sin skipWaiting: no sustituir el worker mientras hay pestañas activas.
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('inventario-almacen-') && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const navigation = request.mode === 'navigate';
  if (!navigation && !APP_SHELL.includes(url.pathname) && !url.pathname.startsWith('/assets/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (!navigation) {
      const cached = await cache.match(request);
      if (cached) return cached;
    }
    try {
      const response = await fetch(request);
      if (response.ok && !navigation) await cache.put(request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(navigation ? '/index.html' : request);
      if (cached) return cached;
      throw error;
    }
  })());
});
