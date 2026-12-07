const CACHE_NAME = 'bakry-erp-local-v9393-r31';
const CORE = ['./', './index.html', './css/style.css', './css/mobile.css', './css/bakry-responsive.css', './css/bakry-light-cards.css', './css/bakry-mobile-polish.css', './css/bakry-v3-refinements.css', './css/bakry-requested-fixes.css', './css/bakry-live-search.css', './css/bakry-search-refinements.css', './css/bakry-stability.css?v=9.3.78', './css/bakry-v943-enhancements.css?v=9.3.45', './js/modules/audit.js?v=9.3.69', './js/platform/local-session-coordinator.js?v=9.3.46', './js/modules/six-month-audit.js?v=9.3.47', './js/modules/outgoing-register.js?v=9.3.49', './css/outgoing-register.css?v=9.3.49', './js/core/app-permissions.js?v=9.3.88', './js/core/app-navigation.js?v=9.3.48', './js/modules/auth-login-controller.js?v=9.3.88', './js/modules/auth.js?v=9.3.88', './js/modules/settings.js?v=9.3.88', './js/modules/local-license.js?v=9.3.89', './js/modules/inventory-audit-pdf.js?v=9.3.47', './js/modules/inventory-audit.js?v=9.3.47', './js/modules/installments.js?v=9.3.47', './js/modules/sales.js?v=9.3.93', './js/modules/products.js?v=9.3.69', './js/modules/suppliers.js?v=9.3.88', './js/modules/guarantors.js?v=9.3.88', './js/modules/customers.js?v=9.3.69', './js/data/moto-db-core.js?v=9.3.54', './css/bakry-v947-performance.css?v=9.3.47', './css/pwa-mobile.css?v=9.3.22', './css/cairo.css', './css/all.min.css', './js/app.js?v=9.3.22', './js/platform/browser-engine.js?v=9.3.22', './js/platform/pwa-engine.js?v=9.3.22', './js/platform/responsive-engine.js?v=9.3.22', './js/platform/platform-manager.js?v=9.3.22', './js/ui-preferences.js?v=9.3.26', './js/live-search.js?v=9.3.46', './js/db.js?v=8.0.0', './js/data/sqlite-platform-capabilities.js?v=9.3.62', './js/data/sqlite-browser-vfs-adapter.js?v=9.3.91', './js/data/sqlite-runtime-bridge.js?v=9.3.91', './js/data/sqlite-license-repository.js?v=9.3.89', './database/sqlite/license-schema-v1.sql?v=9.3.89-ef97cfb4fa75', './js/data/sqlite-domain-schema-catalog.js?v=9.3.91', './js/data/sqlite-repository-contracts.js?v=9.3.88', './js/data/sqlite-module-registry.js?v=9.3.91', './js/data/sqlite-business-module-catalog.js?v=9.3.91', './js/data/sqlite-repository-runtime.js?v=9.3.88', './js/data/sqlite-page-data-router.js?v=9.3.88', './js/data/sqlite-page-repository-bindings.js?v=9.3.91', './js/data/sqlite-extension-registration.js?v=9.3.93', './js/data/moto-db-storage-adapter.js?v=9.3.62', './js/data/sqlite-db.dedicated-worker.js?v=9.3.91', './js/data/sqlite-storage-engine.js?v=9.3.91', './database/sqlite/schema-v1.sql?v=9.3.88', './database/sqlite/schema-v2.sql?v=2-4d3809109b61', './database/sqlite/schema-v3.sql?v=3-7c119680d954', './database/sqlite/schema-v4.sql?v=4-5b113f4e5534', './database/sqlite/schema-migrations.json?v=9.3.91', './js/cloud-sync.js?v=9.3.55', './js/sync/sync-merge-engine.js?v=9.3.42', './js/sync/sync-diagnostics.js?v=9.3.55', './js/sync/sync-diagnostics-ui.js?v=9.3.42', './js/backup/local-backup-engine.js?v=9.3.45', './js/backup/local-backup-coordinator.js?v=9.3.45', './js/backup/backup-directory-manager.js?v=9.3.50', './js/backup/local-backup-hash-worker.js?v=9.3.45', './js/data/moto-db-backups.js?v=9.3.54', './js/platform/auth-session-coordinator.js?v=9.3.46', './js/login-diagnostics.js?v=1.2.0', './js/backup-import-compat.js?v=1.2.0', './js/xlsx.full.min.js', './js/excel-import-worker.js', './js/excel-export-worker.js?v=9.3.88', './js/modules/calculator.js?v=9.3.26', './js/modules/security.js?v=9.3.8', './js/modules/duplicate-checker.js?v=9.3.22', './js/modules/dashboard.js?v=9.3.8', './js/modules/accounting.js?v=9.3.47', './js/modules/defaults.js?v=9.3.47', './js/modules/traffic.js?v=9.3.47', './js/modules/reports.js?v=9.3.26', './js/modules/device-management.js?v=9.3.31', './icons/icon-192.png?v=9.3.93-r31', './icons/icon-512.png?v=9.3.93-r31', './icons/icon-512-maskable.png?v=9.3.93-r31', './icons/apple-touch-icon.png?v=9.3.93-r31', './icons/favicon-32.png?v=9.3.8', './icons/favicon-48.png?v=9.3.8', './manifest.webmanifest?v=9.3.93-r31', './owner.html?v=9.3.89-r5', './js/backup/backup-import-coordinator.js?v=9.3.88', './js/platform/error-capture.js', './js/platform/auth-state-bootstrap.js?v=9.3.73', './js/platform/credential-isolation.js?v=9.3.15', './js/platform/initial-route-bootstrap.js', './css/index-layout-extracted.css?v=9.3.15', './js/platform/apply-initial-route.js', './js/core/api-config.js?v=9.3.35', './js/data/moto-db-sync.js?v=9.3.55', './js/data/moto-db-records.js?v=9.3.88', './js/data/global-data-consistency.js?v=9.3.88', './js/data/moto-db-ready.js?v=9.3.22', './js/ui/dialogs.js?v=9.3.26', './js/ui/date-fields.js?v=9.3.22', './js/platform/global-error-handler.js?v=9.3.22', './js/core/app-state.js?v=9.3.26', './js/core/tenant-storage.js?v=9.3.26', './js/core/local-preferences.js?v=9.3.46', './js/core/branch-identity.js?v=9.3.45', './js/core/installment-engine.js?v=9.3.22', './js/core/app-activity.js?v=9.3.45', './js/core/app-data.js?v=9.3.45', './js/core/app-search.js?v=9.3.22', './js/core/app-notifications.js?v=9.3.22', './js/core/app-ui.js?v=9.3.22', './js/core/app-startup.js?v=9.3.22', './js/ui/brand-and-interactions.js?v=9.3.26', './js/ui/context-menu.js?v=9.3.44', './js/platform/service-worker-registration.js?v=9.3.93-r31', './sqlite-test.html', './css/sqlite-diagnostics.css?v=9.3.88', './js/data/sqlite-diagnostics-page.js?v=9.3.89', './js/data/sqlite-tab-coordination.js?v=9.3.62', './js/data/sqlite-pwa-surface-diagnostics.js?v=9.3.88', './js/data/sqlite-desktop-surface-diagnostics.js?v=9.3.91', './js/data/sqlite-stage3g-probe-records.js?v=9.3.63', './js/data/sqlite-migration-planner.js?v=9.3.64', './js/data/smart-processing-engine.js?v=9.3.68', './js/data/sqlite-stage5b-smart-shadow-verification.js?v=9.3.78', './js/data/sqlite-stage5c-legacy-audit.js?v=9.3.78', './js/data/sqlite-clean-engine.js?v=9.3.88', './js/data/sqlite-page-integration-diagnostics.js?v=9.3.91', './js/data/sqlite-stage-b5-core-tests.js?v=9.3.90', './js/data/sqlite-stage-b52-stability-tests.js?v=9.3.90', './js/data/sqlite-stage-b52-stability-probe.js?v=9.3.91', './css/app-release.css?v=9.3.93', './css/local-licensing.css?v=9.3.88', './js/core/app-release.js?v=9.3.93', './js/platform/auth-state-bootstrap.js?v=9.3.73', './css/pwa-install.css?v=9.3.93-r31', './js/platform/pwa-install.js?v=9.3.93-r31'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('bakry-erp-local-v') && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  const url = new URL(event.request.url);
  const managerPath = new URL('./owner-app/', self.registration.scope).pathname;
  if (url.pathname.startsWith(managerPath)) return;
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
      if (url.pathname.endsWith('/owner.html')) {
        const ownerShell = await caches.match('./owner.html') || await caches.match('./owner.html?v=9.3.89-r5');
        if (ownerShell) return ownerShell;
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
