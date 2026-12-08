/* Bakry ERP Offline Service Worker — V9.4.2 R4.6.
 * Install is no longer one atomic cache.addAll(): each resource is checked and reported.
 * The new worker activates only when the entire HTML-linked offline shell is cached.
 * Static app resources are cache-first so a network round-trip is not required after install.
 * Owner/License Manager remains outside this worker's nested scope.
 */
const CACHE_NAME = 'bakry-erp-local-v942-r46';
const REPORT_PATH = '__bakry_internal__/precache-report.json';
const CORE = [
  "./sw.js",
  "./release.json",
  "./webfonts/fa-regular-400.woff2",
  "./webfonts/fa-solid-900.woff2",
  "./css/fonts/cairo_1.woff2",
  "./css/fonts/cairo_2.woff2",
  "./css/fonts/cairo_3.woff2",
  "./css/fonts/cairo_4.woff2",
  "./icons/icon-512.png?v=9.4.2-r46",
  "./icons/icon-512-maskable.png?v=9.4.2-r46",
  "./index.html",
  "./",
  "./js/platform/local-runtime-policy.js?v=9.4.2-r46",
  "./js/platform/browser-engine.js?v=9.4.2-r46",
  "./js/platform/pwa-engine.js?v=9.4.2-r46",
  "./js/platform/pwa-install.js?v=9.4.2-r46",
  "./js/platform/responsive-engine.js?v=9.4.2-r46",
  "./js/platform/platform-manager.js?v=9.4.2-r46",
  "./js/ui-preferences.js?v=9.4.2-r46",
  "./js/platform/error-capture.js",
  "./js/platform/auth-state-bootstrap.js?v=9.4.2-r46",
  "./js/platform/credential-isolation.js?v=9.4.2-r46",
  "./js/platform/initial-route-bootstrap.js",
  "./manifest.webmanifest?v=9.4.2-r46",
  "./icons/favicon-32.png?v=9.4.2-r46",
  "./icons/favicon-48.png?v=9.4.2-r46",
  "./icons/icon-192.png?v=9.4.2-r46",
  "./icons/apple-touch-icon.png?v=9.4.2-r46",
  "./css/cairo.css",
  "./css/all.min.css",
  "./css/style.css?v=9.4.2-r46",
  "./css/mobile.css?v=9.4.2-r46",
  "./css/index-layout-extracted.css?v=9.4.2-r46",
  "./css/bakry-responsive.css?v=9.4.2-r46",
  "./css/bakry-light-cards.css?v=9.4.2-r46",
  "./css/bakry-mobile-polish.css?v=9.4.2-r46",
  "./css/bakry-v3-refinements.css?v=9.4.2-r46",
  "./css/bakry-requested-fixes.css?v=9.4.2-r46",
  "./css/bakry-live-search.css?v=9.4.2-r46",
  "./css/bakry-search-refinements.css?v=9.4.2-r46",
  "./css/bakry-stability.css?v=9.4.2-r46",
  "./css/bakry-v943-enhancements.css?v=9.4.2-r46",
  "./css/bakry-v947-performance.css?v=9.4.2-r46",
  "./css/app-release.css?v=9.4.2-r46",
  "./css/release-updater.css?v=9.4.2-r46",
  "./css/pwa-install.css?v=9.4.2-r46",
  "./css/local-licensing.css?v=9.4.2-r46",
  "./css/pwa-mobile.css?v=9.4.2-r46",
  "./css/outgoing-register.css?v=9.4.2-r46",
  "./js/platform/apply-initial-route.js",
  "./js/excel-export-worker.js?v=9.4.2-r46",
  "./js/excel-import-worker.js?v=9.4.2-r46",
  "./js/backup/local-backup-hash-worker.js?v=9.4.2-r46",
  "./js/xlsx.full.min.js",
  "./js/core/api-config.js?v=9.4.2-r46",
  "./js/db.js?v=9.4.2-r46",
  "./js/data/moto-db-storage-adapter.js?v=9.4.2-r46",
  "./js/data/sqlite-platform-capabilities.js?v=9.4.2-r46",
  "./js/data/sqlite-runtime-bridge.js?v=9.4.2-r46",
  "./js/data/sqlite-db.dedicated-worker.js?v=9.4.2-r46",
  "./js/data/sqlite-storage-engine.js?v=9.4.2-r46",
  "./js/data/sqlite-stage3g-probe-records.js?v=9.4.2-r46",
  "./js/data/sqlite-browser-vfs-adapter.js?v=9.4.2-r46",
  "./js/data/sqlite-stage-b52-stability-probe.js?v=9.4.2-r46",
  "./js/data/sqlite-json-import-core.js?v=9.4.2-r46",
  "./js/data/sqlite-json-import-ui.js?v=9.4.2-r46",
  "./database/sqlite/schema-migrations.json?v=9.4.2-r46",
  "./database/sqlite/schema-v1.sql?v=9.4.2-r46",
  "./database/sqlite/schema-v2.sql?v=9.4.2-r46",
  "./database/sqlite/schema-v3.sql?v=9.4.2-r46",
  "./database/sqlite/schema-v4.sql?v=9.4.2-r46",
  "./database/sqlite/schema-v5.sql?v=9.4.2-r46",
  "./database/sqlite/license-schema-v1.sql?v=9.4.2-r46",
  "./vendor/sqlite-wasm/3.55.0/sqlite3.mjs",
  "./vendor/sqlite-wasm/3.55.0/sqlite3.wasm",
  "./vendor/sqlite-wasm/3.55.0/sqlite3-opfs-async-proxy.js",
  "./js/data/sqlite-license-repository.js?v=9.4.2-r46",
  "./js/data/sqlite-domain-schema-catalog.js?v=9.4.2-r46",
  "./js/data/sqlite-repository-contracts.js?v=9.4.2-r46",
  "./js/data/sqlite-module-registry.js?v=9.4.2-r46",
  "./js/data/sqlite-business-module-catalog.js?v=9.4.2-r46",
  "./js/data/sqlite-repository-runtime.js?v=9.4.2-r46",
  "./js/data/moto-db-core.js?v=9.4.2-r46",
  "./js/data/moto-db-sync.js?v=9.4.2-r46",
  "./js/data/moto-db-records.js?v=9.4.2-r46",
  "./js/data/global-data-consistency.js?v=9.4.2-r46",
  "./js/data/moto-db-backups.js?v=9.4.2-r46",
  "./js/data/moto-db-ready.js?v=9.4.2-r46",
  "./js/data/sqlite-page-data-router.js?v=9.4.2-r46",
  "./js/login-diagnostics.js?v=9.4.2-r46",
  "./js/cloud-sync.js?v=9.4.2-r46",
  "./js/sync/sync-merge-engine.js?v=9.4.2-r46",
  "./js/sync/sync-diagnostics.js?v=9.4.2-r46",
  "./js/sync/sync-diagnostics-ui.js?v=9.4.2-r46",
  "./js/backup/backup-import-coordinator.js?v=9.4.2-r46",
  "./js/backup/local-backup-engine.js?v=9.4.2-r46",
  "./js/backup/local-backup-coordinator.js?v=9.4.2-r46",
  "./js/platform/local-capability-store.js?v=9.4.2-r46",
  "./js/backup/backup-directory-manager.js?v=9.4.2-r46",
  "./js/backup/sqlite-backup-engine.js?v=9.4.2-r46",
  "./js/platform/auth-session-coordinator.js?v=9.4.2-r46",
  "./js/backup-import-compat.js?v=9.4.2-r46",
  "./js/ui/dialogs.js?v=9.4.2-r46",
  "./js/ui/date-fields.js?v=9.4.2-r46",
  "./js/platform/global-error-handler.js?v=9.4.2-r46",
  "./js/core/app-state.js?v=9.4.2-r46",
  "./js/modules/local-license.js?v=9.4.2-r46",
  "./js/core/tenant-storage.js?v=9.4.2-r46",
  "./js/core/local-preferences.js?v=9.4.2-r46",
  "./js/core/branch-identity.js?v=9.4.2-r46",
  "./js/core/installment-engine.js?v=9.4.2-r46",
  "./js/app.js?v=9.4.2-r46",
  "./js/core/app-activity.js?v=9.4.2-r46",
  "./js/core/app-navigation.js?v=9.4.2-r46",
  "./js/core/app-data.js?v=9.4.2-r46",
  "./js/core/app-permissions.js?v=9.4.2-r46",
  "./js/core/app-search.js?v=9.4.2-r46",
  "./js/core/app-notifications.js?v=9.4.2-r46",
  "./js/core/app-ui.js?v=9.4.2-r46",
  "./js/modules/calculator.js?v=9.4.2-r46",
  "./js/modules/security.js?v=9.4.2-r46",
  "./js/modules/duplicate-checker.js?v=9.4.2-r46",
  "./js/modules/auth.js?v=9.4.2-r46",
  "./js/modules/dashboard.js?v=9.4.2-r46",
  "./js/modules/customers.js?v=9.4.2-r46",
  "./js/modules/guarantors.js?v=9.4.2-r46",
  "./js/modules/suppliers.js?v=9.4.2-r46",
  "./js/modules/products.js?v=9.4.2-r46",
  "./js/modules/sales.js?v=9.4.2-r46",
  "./js/modules/installments.js?v=9.4.2-r46",
  "./js/modules/accounting.js?v=9.4.2-r46",
  "./js/modules/defaults.js?v=9.4.2-r46",
  "./js/modules/traffic.js?v=9.4.2-r46",
  "./js/modules/reports.js?v=9.4.2-r46",
  "./js/modules/inventory-audit.js?v=9.4.2-r46",
  "./js/modules/inventory-audit-pdf.js?v=9.4.2-r46",
  "./js/modules/settings.js?v=9.4.2-r46",
  "./js/modules/device-management.js?v=9.4.2-r46",
  "./js/modules/audit.js?v=9.4.2-r46",
  "./js/modules/outgoing-register.js?v=9.4.2-r46",
  "./js/modules/six-month-audit.js?v=9.4.2-r46",
  "./js/data/sqlite-page-repository-bindings.js?v=9.4.2-r46",
  "./js/data/sqlite-extension-registration.js?v=9.4.2-r46",
  "./js/modules/auth-login-controller.js?v=9.4.2-r46",
  "./js/platform/local-session-coordinator.js?v=9.4.2-r46",
  "./js/core/app-startup.js?v=9.4.2-r46",
  "./js/live-search.js?v=9.4.2-r46",
  "./js/ui/brand-and-interactions.js?v=9.4.2-r46",
  "./js/ui/context-menu.js?v=9.4.2-r46",
  "./js/core/app-release.js?v=9.4.2-r46",
  "./js/platform/service-worker-registration.js?v=9.4.2-r46",
  "./js/platform/release-updater.js?v=9.4.2-r46",
];
const REQUIRED = new Set([
  "./js/excel-export-worker.js?v=9.4.2-r46",
  "./js/excel-import-worker.js?v=9.4.2-r46",
  "./js/backup/local-backup-hash-worker.js?v=9.4.2-r46",
  "./",
  "./css/all.min.css",
  "./css/app-release.css?v=9.4.2-r46",
  "./css/release-updater.css?v=9.4.2-r46",
  "./css/bakry-light-cards.css?v=9.4.2-r46",
  "./css/bakry-live-search.css?v=9.4.2-r46",
  "./css/bakry-mobile-polish.css?v=9.4.2-r46",
  "./css/bakry-requested-fixes.css?v=9.4.2-r46",
  "./css/bakry-responsive.css?v=9.4.2-r46",
  "./css/bakry-search-refinements.css?v=9.4.2-r46",
  "./css/bakry-stability.css?v=9.4.2-r46",
  "./css/bakry-v3-refinements.css?v=9.4.2-r46",
  "./css/bakry-v943-enhancements.css?v=9.4.2-r46",
  "./css/bakry-v947-performance.css?v=9.4.2-r46",
  "./css/cairo.css",
  "./css/fonts/cairo_1.woff2",
  "./css/fonts/cairo_2.woff2",
  "./css/fonts/cairo_3.woff2",
  "./css/fonts/cairo_4.woff2",
  "./css/index-layout-extracted.css?v=9.4.2-r46",
  "./css/local-licensing.css?v=9.4.2-r46",
  "./css/mobile.css?v=9.4.2-r46",
  "./css/outgoing-register.css?v=9.4.2-r46",
  "./css/pwa-install.css?v=9.4.2-r46",
  "./css/pwa-mobile.css?v=9.4.2-r46",
  "./css/style.css?v=9.4.2-r46",
  "./icons/apple-touch-icon.png?v=9.4.2-r46",
  "./icons/favicon-32.png?v=9.4.2-r46",
  "./icons/favicon-48.png?v=9.4.2-r46",
  "./icons/icon-192.png?v=9.4.2-r46",
  "./icons/icon-512-maskable.png?v=9.4.2-r46",
  "./icons/icon-512.png?v=9.4.2-r46",
  "./index.html",
  "./js/app.js?v=9.4.2-r46",
  "./js/backup-import-compat.js?v=9.4.2-r46",
  "./js/platform/local-capability-store.js?v=9.4.2-r46",
  "./js/backup/backup-directory-manager.js?v=9.4.2-r46",
  "./js/backup/sqlite-backup-engine.js?v=9.4.2-r46",
  "./js/backup/backup-import-coordinator.js?v=9.4.2-r46",
  "./js/backup/local-backup-coordinator.js?v=9.4.2-r46",
  "./js/backup/local-backup-engine.js?v=9.4.2-r46",
  "./js/cloud-sync.js?v=9.4.2-r46",
  "./js/core/api-config.js?v=9.4.2-r46",
  "./js/core/app-activity.js?v=9.4.2-r46",
  "./js/core/app-data.js?v=9.4.2-r46",
  "./js/core/app-navigation.js?v=9.4.2-r46",
  "./js/core/app-notifications.js?v=9.4.2-r46",
  "./js/core/app-permissions.js?v=9.4.2-r46",
  "./js/core/app-release.js?v=9.4.2-r46",
  "./js/core/app-search.js?v=9.4.2-r46",
  "./js/core/app-startup.js?v=9.4.2-r46",
  "./js/core/app-state.js?v=9.4.2-r46",
  "./js/core/app-ui.js?v=9.4.2-r46",
  "./js/core/branch-identity.js?v=9.4.2-r46",
  "./js/core/installment-engine.js?v=9.4.2-r46",
  "./js/core/local-preferences.js?v=9.4.2-r46",
  "./js/core/tenant-storage.js?v=9.4.2-r46",
  "./js/data/global-data-consistency.js?v=9.4.2-r46",
  "./js/data/moto-db-backups.js?v=9.4.2-r46",
  "./js/data/moto-db-core.js?v=9.4.2-r46",
  "./js/data/moto-db-ready.js?v=9.4.2-r46",
  "./js/data/moto-db-records.js?v=9.4.2-r46",
  "./js/data/moto-db-storage-adapter.js?v=9.4.2-r46",
  "./js/data/moto-db-sync.js?v=9.4.2-r46",
  "./js/data/sqlite-business-module-catalog.js?v=9.4.2-r46",
  "./js/data/sqlite-domain-schema-catalog.js?v=9.4.2-r46",
  "./js/data/sqlite-extension-registration.js?v=9.4.2-r46",
  "./js/data/sqlite-license-repository.js?v=9.4.2-r46",
  "./js/data/sqlite-module-registry.js?v=9.4.2-r46",
  "./js/data/sqlite-page-data-router.js?v=9.4.2-r46",
  "./js/data/sqlite-page-repository-bindings.js?v=9.4.2-r46",
  "./js/data/sqlite-platform-capabilities.js?v=9.4.2-r46",
  "./js/data/sqlite-repository-contracts.js?v=9.4.2-r46",
  "./js/data/sqlite-repository-runtime.js?v=9.4.2-r46",
  "./js/data/sqlite-runtime-bridge.js?v=9.4.2-r46",
  "./js/data/sqlite-db.dedicated-worker.js?v=9.4.2-r46",
  "./js/data/sqlite-storage-engine.js?v=9.4.2-r46",
  "./js/data/sqlite-stage3g-probe-records.js?v=9.4.2-r46",
  "./js/data/sqlite-browser-vfs-adapter.js?v=9.4.2-r46",
  "./js/data/sqlite-stage-b52-stability-probe.js?v=9.4.2-r46",
  "./js/data/sqlite-json-import-core.js?v=9.4.2-r46",
  "./js/data/sqlite-json-import-ui.js?v=9.4.2-r46",
  "./database/sqlite/schema-migrations.json?v=9.4.2-r46",
  "./database/sqlite/schema-v1.sql?v=9.4.2-r46",
  "./database/sqlite/schema-v2.sql?v=9.4.2-r46",
  "./database/sqlite/schema-v3.sql?v=9.4.2-r46",
  "./database/sqlite/schema-v4.sql?v=9.4.2-r46",
  "./database/sqlite/schema-v5.sql?v=9.4.2-r46",
  "./database/sqlite/license-schema-v1.sql?v=9.4.2-r46",
  "./vendor/sqlite-wasm/3.55.0/sqlite3.mjs",
  "./vendor/sqlite-wasm/3.55.0/sqlite3.wasm",
  "./vendor/sqlite-wasm/3.55.0/sqlite3-opfs-async-proxy.js",
  "./js/db.js?v=9.4.2-r46",
  "./js/live-search.js?v=9.4.2-r46",
  "./js/login-diagnostics.js?v=9.4.2-r46",
  "./js/modules/accounting.js?v=9.4.2-r46",
  "./js/modules/audit.js?v=9.4.2-r46",
  "./js/modules/auth-login-controller.js?v=9.4.2-r46",
  "./js/modules/auth.js?v=9.4.2-r46",
  "./js/modules/calculator.js?v=9.4.2-r46",
  "./js/modules/customers.js?v=9.4.2-r46",
  "./js/modules/dashboard.js?v=9.4.2-r46",
  "./js/modules/defaults.js?v=9.4.2-r46",
  "./js/modules/device-management.js?v=9.4.2-r46",
  "./js/modules/duplicate-checker.js?v=9.4.2-r46",
  "./js/modules/guarantors.js?v=9.4.2-r46",
  "./js/modules/installments.js?v=9.4.2-r46",
  "./js/modules/inventory-audit-pdf.js?v=9.4.2-r46",
  "./js/modules/inventory-audit.js?v=9.4.2-r46",
  "./js/modules/local-license.js?v=9.4.2-r46",
  "./js/modules/outgoing-register.js?v=9.4.2-r46",
  "./js/modules/products.js?v=9.4.2-r46",
  "./js/modules/reports.js?v=9.4.2-r46",
  "./js/modules/sales.js?v=9.4.2-r46",
  "./js/modules/security.js?v=9.4.2-r46",
  "./js/modules/settings.js?v=9.4.2-r46",
  "./js/modules/six-month-audit.js?v=9.4.2-r46",
  "./js/modules/suppliers.js?v=9.4.2-r46",
  "./js/modules/traffic.js?v=9.4.2-r46",
  "./js/platform/apply-initial-route.js",
  "./js/platform/auth-session-coordinator.js?v=9.4.2-r46",
  "./js/platform/auth-state-bootstrap.js?v=9.4.2-r46",
  "./js/platform/browser-engine.js?v=9.4.2-r46",
  "./js/platform/credential-isolation.js?v=9.4.2-r46",
  "./js/platform/error-capture.js",
  "./js/platform/global-error-handler.js?v=9.4.2-r46",
  "./js/platform/initial-route-bootstrap.js",
  "./js/platform/local-runtime-policy.js?v=9.4.2-r46",
  "./js/platform/local-session-coordinator.js?v=9.4.2-r46",
  "./js/platform/platform-manager.js?v=9.4.2-r46",
  "./js/platform/pwa-engine.js?v=9.4.2-r46",
  "./js/platform/pwa-install.js?v=9.4.2-r46",
  "./js/platform/responsive-engine.js?v=9.4.2-r46",
  "./js/platform/service-worker-registration.js?v=9.4.2-r46",
  "./js/platform/release-updater.js?v=9.4.2-r46",
  "./js/sync/sync-diagnostics-ui.js?v=9.4.2-r46",
  "./js/sync/sync-diagnostics.js?v=9.4.2-r46",
  "./js/sync/sync-merge-engine.js?v=9.4.2-r46",
  "./js/ui-preferences.js?v=9.4.2-r46",
  "./js/ui/brand-and-interactions.js?v=9.4.2-r46",
  "./js/ui/context-menu.js?v=9.4.2-r46",
  "./js/ui/date-fields.js?v=9.4.2-r46",
  "./js/ui/dialogs.js?v=9.4.2-r46",
  "./js/xlsx.full.min.js",
  "./manifest.webmanifest?v=9.4.2-r46",
  "./sw.js",
  "./release.json",
  "./webfonts/fa-regular-400.woff2",
  "./webfonts/fa-solid-900.woff2",
]);

const cacheUrl = path => new URL(path, self.registration.scope).href;
const reportUrl = () => new URL(REPORT_PATH, self.registration.scope).href;
const unique = values => [...new Set(values)];

function expectedMime(path) {
  const clean = new URL(path, self.registration.scope).pathname.toLowerCase();
  if (/\.(m?js)$/.test(clean)) return /(?:javascript|ecmascript)/i;
  if (/\.css$/.test(clean)) return /text\/css/i;
  if (/\.wasm$/.test(clean)) return /application\/wasm/i;
  if (/\.(png|jpg|jpeg|webp|ico|svg)$/.test(clean)) return /image\//i;
  if (/\.woff2?$/.test(clean)) return /font\/|application\/font|application\/octet-stream/i;
  if (/\.webmanifest$|\.json$/.test(clean)) return /(?:json|manifest)/i;
  if (/\.html?$/.test(clean) || clean.endsWith('/')) return /text\/html/i;
  return null;
}

async function cacheResource(cache, path) {
  const url = cacheUrl(path);
  const parsed = new URL(url);
  if (parsed.origin !== self.location.origin) throw new Error('cross-origin resource rejected');
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(new Request(url, {
        method: 'GET', cache: 'no-store', credentials: 'same-origin', redirect: 'follow'
      }));
      if (response.status !== 200 || !response.ok) throw new Error(`HTTP ${response.status}`);
      if (response.type === 'opaque' || response.type === 'opaqueredirect') throw new Error('opaque response is not cacheable');
      if (response.url && new URL(response.url).origin !== self.location.origin) throw new Error('redirected outside application origin');
      const mimeRule = expectedMime(path);
      const contentType = response.headers.get('content-type') || '';
      if (mimeRule && !mimeRule.test(contentType)) throw new Error(`wrong or missing MIME: ${contentType || 'unknown'}`);
      // Fully buffer and rebuild a clean 200 response before Cache.put(). This avoids
      // Cache.put failures on streamed/locked/partially consumed response bodies.
      const bytes = await response.arrayBuffer();
      const headers = new Headers();
      for (const name of ['content-type', 'cache-control', 'etag', 'last-modified']) {
        const value = response.headers.get(name);
        if (value) headers.set(name, value);
      }
      const safeResponse = new Response(bytes, { status: 200, statusText: 'OK', headers });
      await cache.put(url, safeResponse);
      return { url: path, ok: true, bytes: bytes.byteLength, contentType, attempts: attempt };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 250));
    }
  }
  throw new Error(`${lastError?.message || lastError || 'cache failed'} (3 attempts)`);
}

async function notifyUpdateClients(message) {
  try {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
    for (const client of clients) client.postMessage(message);
  } catch (_) {}
}

async function runPrecache() {
  const cache = await caches.open(CACHE_NAME);
  const paths = unique(CORE);
  const required = unique([...REQUIRED]);
  const requiredSet = new Set(required);
  const successes = [];
  const failures = [];
  const concurrency = 3;
  for (let offset = 0; offset < paths.length; offset += concurrency) {
    const batch = paths.slice(offset, offset + concurrency);
    const results = await Promise.all(batch.map(async path => {
      try { return await cacheResource(cache, path); }
      catch (error) { return { url: path, ok: false, error: String(error?.message || error), required: requiredSet.has(path) }; }
    }));
    for (const result of results) {
      (result.ok ? successes : failures).push(result);
      const processed = successes.length + failures.length;
      await notifyUpdateClients({ type: 'BAKRY_UPDATE_PROGRESS', release: 'V9.4.2', processed, total: paths.length, percent: Math.round(processed / Math.max(1, paths.length) * 100), failed: failures.length });
    }
  }
  const requiredFailures = failures.filter(item => requiredSet.has(item.url));
  const report = {
    release: 'V9.4.2', cacheName: CACHE_NAME, generatedAt: new Date().toISOString(),
    total: paths.length, cached: successes.length, failed: failures.length,
    requiredTotal: required.length, requiredFailed: requiredFailures.length,
    readyForOffline: requiredFailures.length === 0,
    failures
  };
  await cache.put(reportUrl(), new Response(JSON.stringify(report), {
    status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  }));
  if (report.readyForOffline) await notifyUpdateClients({ type: 'BAKRY_UPDATE_READY', release: 'V9.4.2', cached: report.cached, total: report.total });
  else await notifyUpdateClients({ type: 'BAKRY_UPDATE_FAILED', release: 'V9.4.2', message: `فشل تحميل ${report.requiredFailed} من الموارد المطلوبة.` });
  return report;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    let report;
    try {
      report = await runPrecache();
    } catch (error) {
      // Resolve install rather than forcing the worker into `redundant` for a
      // cache/report exception. It remains waiting and cannot replace the active
      // worker until a later successful update; the active app remains usable.
      try {
        const cache = await caches.open(CACHE_NAME);
        const fallback = {
          release: 'V9.4.2', cacheName: CACHE_NAME, generatedAt: new Date().toISOString(),
          total: CORE.length, cached: 0, failed: CORE.length, requiredTotal: REQUIRED.size,
          requiredFailed: REQUIRED.size, readyForOffline: false,
          fatal: String(error?.message || error || 'precache_failed'), failures: []
        };
        await cache.put(reportUrl(), new Response(JSON.stringify(fallback), {
          status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' }
        }));
      } catch (_) {}
      return;
    }
    // First installation may activate automatically. An update stays waiting until
    // the user explicitly approves it from the version panel.
    if (report.readyForOffline) {
      const existing = await self.registration?.active;
      if (!existing) await self.skipWaiting();
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('bakry-erp-local-v') && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'BAKRY_ACTIVATE_UPDATE') {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE_NAME);
      const response = await cache.match(reportUrl());
      const report = response ? await response.json().catch(() => null) : null;
      if (!report?.readyForOffline || Number(report.requiredFailed || 0) > 0) return;
      await self.skipWaiting();
    })());
    return;
  }
  if (event.data?.type !== 'BAKRY_GET_PRECACHE_REPORT') return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(reportUrl());
    const report = response ? await response.json().catch(() => null) : null;
    try { event.ports?.[0]?.postMessage(report || { release: 'V9.4.2', readyForOffline: false, reason: 'precache_report_not_found' }); } catch (_) {}
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const managerPath = new URL('./owner-app/', self.registration.scope).pathname;
  if (url.pathname.startsWith(managerPath)) return;
  if (url.pathname.startsWith('/api/')) return;

  const releaseManifestPath = new URL('./release.json', self.registration.scope).pathname;
  if (url.pathname === releaseManifestPath) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const manualCheck = request.headers.get('X-Bakry-Manual-Release-Check') === '1';
      if (manualCheck) {
        // The only network path for release discovery: invoked by the explicit user button.
        try {
          const fresh = await fetch(new Request(request, { cache: 'no-store', credentials: 'same-origin' }));
          if (fresh.ok && fresh.type !== 'opaque' && fresh.status === 200) {
            const bytes = await fresh.arrayBuffer();
            const headers = new Headers({ 'Content-Type': fresh.headers.get('content-type') || 'application/json; charset=utf-8' });
            await cache.put(cacheUrl('./release.json'), new Response(bytes, { status: 200, headers }));
            return new Response(bytes, { status: 200, headers });
          }
        } catch (_) {}
      }
      const cached = await cache.match(cacheUrl('./release.json'));
      return cached || new Response(JSON.stringify({ version: '9.4.2', displayVersion: 'V9.4.2', offline: true }), {
        status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    })());
    return;
  }

  const isNavigation = request.mode === 'navigate' || /\.html?$/i.test(url.pathname) || url.pathname.endsWith('/');
  const isStatic = /\.(m?js|css|json|webmanifest|wasm|png|jpe?g|webp|svg|ico|woff2?)$/i.test(url.pathname)
    || /\/(js|css|icons|fonts|webfonts|vendor|database)\//i.test(url.pathname);

  if (isStatic) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request, { ignoreSearch: false });
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok && response.type !== 'opaque') await cache.put(request, response.clone());
        return response;
      } catch (_) {
        return new Response(`Bakry ERP Offline: المورد غير محفوظ محلياً: ${url.pathname}`, {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Bakry-Offline-Miss': url.pathname }
        });
      }
    })());
    return;
  }

  if (isNavigation) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request, { ignoreSearch: true })
        || await cache.match(cacheUrl('./index.html'), { ignoreSearch: true })
        || await cache.match(cacheUrl('./'), { ignoreSearch: true });
      // An installed shell always wins: opening/reloading pages never waits for network.
      if (cached) return cached;
      // Only a first-ever, not-yet-installed visit can reach this network fallback.
      try {
        const response = await fetch(request);
        if (response.ok && response.status === 200) {
          const copy = response.clone();
          try { await cache.put(cacheUrl('./index.html'), copy); } catch (_) {}
        }
        return response;
      } catch (_) {
        return new Response('Bakry ERP: لا توجد واجهة محلية محفوظة بعد. افتح التطبيق مرة واحدة باتصال آمن لإكمال التثبيت الأول فقط.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
  }
});
