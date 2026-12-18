const CACHE_NAME = 'aegisflow-shell-v3';
const APP_SHELL = [
  '/', '/login.html', '/home.html', '/admin.html', '/branding.html', '/checkout.html', '/shift.html',
  '/assistant.html', '/print.html', '/receipt.html', '/sales.html', '/staff.html',
  '/manifest.webmanifest', '/css/style.css', '/css/assistant.css',
  '/js/admin.js', '/js/api.js', '/js/assistant.js', '/js/brand.js', '/js/branding.js',
  '/js/checkout.js', '/js/format.js', '/js/home.js', '/js/layout.js', '/js/login.js', '/js/shift.js',
  '/js/print.js', '/js/pwa.js', '/js/receipt.js', '/js/sales.js', '/js/staff.js',
  '/assets/icons/aegisflow-192.png', '/assets/icons/aegisflow-512.png',
  '/assets/images/aegisflow%20(2).jpeg'
];
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(APP_SHELL.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok) await cache.put(url, response);
      } catch {}
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('aegisflow-shell-') && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) (await caches.open(CACHE_NAME)).put(request, response.clone());
        return response;
      } catch {
        return (await caches.match(request)) || (await caches.match('/login.html')) || Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) {
      event.waitUntil(fetch(request).then(async (response) => {
        if (response.ok) (await caches.open(CACHE_NAME)).put(request, response);
      }).catch(() => {}));
      return cached;
    }
    try {
      const response = await fetch(request);
      if (response.ok) (await caches.open(CACHE_NAME)).put(request, response.clone());
      return response;
    } catch {
      return Response.error();
    }
  })());
});
