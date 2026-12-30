// Guarda la app para abrirla sin conexión. La música vive en IndexedDB, no aquí.
const CACHE = 'vault-app-v4';

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const res = await fetch('./', { cache: 'no-cache' });
      await cache.put('./', res);
      await cache.addAll(await (await fetch('./assets.json', { cache: 'no-cache' })).json());
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // El marco de Deezer es otra página: no debe ocupar el lugar de la app guardada.
  if (url.pathname.endsWith('/deezer.html')) return;
  if (e.request.mode === 'navigate') {
    // Nunca se guarda una URL con respuesta de inicio de sesión.
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          if (r.ok && !url.search) {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put('./', copy));
          }
          return r;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }
  const hashed = url.pathname.includes('/assets/');
  e.respondWith(
    caches.match(e.request).then((hit) => {
      if (hit && hashed) return hit;
      return fetch(e.request)
        .then((r) => {
          if (r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return r;
        })
        .catch(() => hit || Response.error());
    }),
  );
});
