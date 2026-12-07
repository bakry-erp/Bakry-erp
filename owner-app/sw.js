/* Bakry License Manager — isolated scope and cache. No ERP-origin assets are requested or cached. */
const CACHE_NAME = 'bakry-license-manager-pwa-v1-2-0-r3';
const CORE = [
  './', './index.html', './local.html', './manifest-cloud.webmanifest?v=1.2.0-r3', './manifest.webmanifest?v=1.2.0-r3', './sw.js',
  './assets/css/cairo.css?v=1.2.0-r3', './assets/css/all.min.css?v=1.2.0-r3', './assets/css/owner.css?v=1.2.0-r3', './assets/css/owner-local.css?v=1.2.0-r3',
  './assets/css/fonts/cairo_1.woff2', './assets/css/fonts/cairo_2.woff2', './assets/css/fonts/cairo_3.woff2', './assets/css/fonts/cairo_4.woff2',
  './assets/webfonts/fa-regular-400.woff2', './assets/webfonts/fa-solid-900.woff2',
  './assets/icons/owner-icon-192.png?v=1.2.0-r3', './assets/icons/owner-icon-512.png?v=1.2.0-r3', './assets/icons/owner-icon-512-maskable.png?v=1.2.0-r3', './assets/icons/owner-apple-touch-icon.png?v=1.2.0-r3',
  './assets/js/owner/owner-release.js?v=1.2.0-r3', './assets/js/core/api-config.js?v=1.2.0-r3', './assets/js/owner/shared.js?v=1.2.0-r3', './assets/js/owner/api-client.js?v=1.2.0-r3',
  './assets/js/owner/auth-controller.js?v=1.2.0-r3', './assets/js/owner/subscriptions-controller.js?v=1.2.0-r3', './assets/js/owner/bootstrap.js?v=1.2.0-r3',
  './assets/js/owner/pwa-install.js?v=1.2.0-r3', './assets/js/owner/owner-pwa-registration.js?v=1.2.0-r3', './assets/js/owner/local-license-registry.js?v=1.2.0-r3', './assets/js/owner.js?v=1.2.0-r3'
];
const scopePath = new URL(self.registration.scope).pathname;
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => (key.startsWith('bakry-license-manager-pwa-') || key.startsWith('bakry-owner-pwa-')) && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scopePath)) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
    return response;
  }).catch(async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const localPage = url.pathname.endsWith('/local.html');
      const localShell = await caches.match(localPage ? './local.html' : './index.html');
      return localShell || new Response('تعذر فتح تطبيق إدارة التراخيص دون اتصال.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    return new Response('تعذر تحميل مورد إدارة التراخيص دون اتصال.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }));
});
