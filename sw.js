const CACHE_NAME = 'bakry-erp-local-v39';
const CORE = ['./','./index.html','./css/style.css','./css/mobile.css','./css/bakry-responsive.css','./css/bakry-light-cards.css','./css/bakry-mobile-polish.css','./css/bakry-v3-refinements.css','./css/bakry-requested-fixes.css','./css/bakry-live-search.css','./css/bakry-search-refinements.css','./css/bakry-stability.css?v=1.6.0','./css/pwa-mobile.css?v=9.3.9','./css/bakry-v940-ui.css?v=9.4.0','./css/cairo.css','./css/all.min.css','./js/app.js?v=9.4.0','./js/platform/browser-engine.js?v=9.3.9','./js/platform/pwa-engine.js?v=9.3.9','./js/platform/responsive-engine.js?v=9.3.9','./js/platform/platform-manager.js?v=9.3.9','./js/ui-preferences.js?v=9.3.9','./js/live-search.js','./js/db.js?v=7.2.0','./js/cloud-sync.js?v=1.4.5','./js/login-diagnostics.js?v=1.0.0','./js/backup-import-compat.js?v=1.1.0','./js/xlsx.full.min.js','./js/excel-import-worker.js','./js/excel-export-worker.js','./js/modules/calculator.js?v=9.3.8','./js/modules/security.js?v=9.3.8','./js/modules/duplicate-checker.js?v=9.3.8','./js/modules/auth.js?v=9.3.8','./js/modules/dashboard.js?v=9.3.8','./js/modules/customers.js?v=9.3.8','./js/modules/guarantors.js?v=9.3.8','./js/modules/suppliers.js?v=9.3.8','./js/modules/products.js?v=9.3.8','./js/modules/sales.js?v=9.3.8','./js/modules/installments.js?v=9.3.8','./js/modules/accounting.js?v=9.3.8','./js/modules/defaults.js?v=9.3.8','./js/modules/traffic.js?v=9.3.8','./js/modules/reports.js?v=9.3.8','./js/modules/settings.js?v=9.4.0','./js/modules/audit.js?v=9.3.8','./js/modules/auth-login-controller.js?v=9.3.8','./icons/icon-192.png?v=9.3.8','./icons/icon-512.png?v=9.3.8','./icons/icon-512-maskable.png?v=9.3.8','./icons/apple-touch-icon.png?v=9.3.8','./icons/favicon-32.png?v=9.3.8','./icons/favicon-48.png?v=9.3.8','./manifest.webmanifest','./owner.html','./css/owner.css','./js/owner.js'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('bakry-erp-local-v') && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  const url = new URL(event.request.url);
  const isDocument = event.request.mode === 'navigate' || /\.html?$/i.test(url.pathname) || url.pathname.endsWith('/');
  const isMainAppDocument = url.pathname.endsWith('/index.html') || url.pathname.endsWith('/');
  const isAppFile = isDocument || /\/(js|css)\//.test(url.pathname);
  if (isAppFile) {
    // Network-first keeps both index.html and owner.html aligned with the deployed frontend.
    event.respondWith(fetch(event.request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return response;
    }).catch(async () => {
      const hit = await caches.match(event.request);
      if (hit) return hit;
      if (isMainAppDocument) {
        const appShell = await caches.match('./index.html');
        if (appShell) return appShell;
      }
      return new Response('Bakry ERP غير متصل ولا توجد نسخة محفوظة من هذا الملف.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }));
  } else {
    event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return response;
    })));
  }
});
