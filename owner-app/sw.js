/* Bakry License Manager — isolated PWA worker. Scope: /Bakry-erp/owner-app/ only. */
const CACHE_NAME = 'bakry-owner-pwa-v9388-r3';
const CORE = [
  './', './index.html', './manifest.webmanifest',
  '../css/cairo.css', '../css/all.min.css', '../css/owner.css?v=9.3.88-r3', '../css/app-release.css?v=9.3.88-r3', '../css/owner-local.css?v=9.3.88-r3',
  '../js/core/app-release.js?v=9.3.88-r3', '../js/core/api-config.js?v=9.3.35',
  '../js/owner/shared.js?v=9.3.22', '../js/owner/api-client.js?v=9.3.22', '../js/owner/auth-controller.js?v=9.3.22',
  '../js/owner/subscriptions-controller.js?v=9.3.22', '../js/owner/bootstrap.js?v=9.3.22', '../js/owner.js?v=9.3.22',
  '../js/owner/pwa-install.js?v=9.3.88-r3', '../js/owner/local-license-registry.js?v=9.3.88-r3',
  '../js/owner/owner-pwa-registration.js?v=9.3.88-r3',
  '../icons/owner-icon-192.png?v=9.3.88-r3', '../icons/owner-icon-512.png?v=9.3.88-r3',
  '../icons/owner-icon-512-maskable.png?v=9.3.88-r3', '../icons/owner-apple-touch-icon.png?v=9.3.88-r3'
];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('bakry-owner-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  const url = new URL(event.request.url);
  const path = new URL(self.registration.scope).pathname;
  const isOwnerScope = url.pathname.startsWith(path);
  const isStaticAsset = /\.(?:html?|js|css|webmanifest|png|svg|woff2?)$/i.test(url.pathname);
  if (!isOwnerScope && !isStaticAsset) return;
  if (event.request.mode === 'navigate' || isStaticAsset) {
    event.respondWith(fetch(event.request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(event.request, response.clone()));
      return response;
    }).catch(async () => {
      const hit = await caches.match(event.request);
      if (hit) return hit;
      if (event.request.mode === 'navigate') return caches.match('./index.html');
      return new Response('تعذر تحميل مورد Bakry License Manager دون اتصال.', { status:503, headers:{'Content-Type':'text/plain; charset=utf-8'} });
    }));
  }
});
