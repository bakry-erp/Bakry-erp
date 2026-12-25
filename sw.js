/* Bakry ERP Stable Offline Service Worker.
 * This script is intentionally stable across routine releases. Release assets
 * are fetched only through the explicit version-panel protocol; ordinary page
 * loads and Reload always read the installed cache first.
 *
 * One-time migration behavior: when an earlier cache exists, the first stable
 * worker activation adopts it without downloading or replacing app assets.
 */
const STABLE_WORKER_ID = 'bakry-stable-offline-runtime-r1';
const META_CACHE = 'bakry-erp-sw-meta-r1';
const ACTIVE_KEY = '__bakry_internal__/active-cache.json';
const REPORT_PATH = '__bakry_internal__/precache-report.json';
const BOOTSTRAP_RELEASE_URL = './release.json';
// Stable scratch cache for the one-time R4.6 -> stable-worker migration.
// Never reuse a versioned app cache here: doing so could overwrite its verified report.
const DEFAULT_CACHE_NAME = 'bakry-erp-migration-staging-r1';
const MIGRATION_RELEASE = 'V9.4.17'; // Must match this release: legacy updaters validate the waiting-worker report version.
const LEGACY_BRIDGE_PROTOCOL = 1;
const SCOPE_URL = self.registration.scope;

const cacheUrl = path => new URL(path, SCOPE_URL).href;
const reportUrl = cacheName => new URL(`${REPORT_PATH}?cache=${encodeURIComponent(cacheName)}`, SCOPE_URL).href;
const unique = values => [...new Set(values)];

async function notifyLegacyUpdateClients(message) {
  try {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
    for (const client of clients) client.postMessage(message);
  } catch (_) {}
}

async function readMeta(key) {
  const cache = await caches.open(META_CACHE);
  const response = await cache.match(cacheUrl(key));
  return response ? response.json().catch(() => null) : null;
}
async function writeMeta(key, value) {
  const cache = await caches.open(META_CACHE);
  await cache.put(cacheUrl(key), new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  }));
}
async function getActiveCacheName() {
  const meta = await readMeta(ACTIVE_KEY);
  if (meta?.cacheName && await caches.has(meta.cacheName)) return meta.cacheName;
  const keys = (await caches.keys()).filter(key => /^bakry-erp-local-v\d/.test(key));
  if (keys.length) {
    const chosen = keys.sort().at(-1);
    await writeMeta(ACTIVE_KEY, { cacheName: chosen, version: 'unknown', adopted: true });
    return chosen;
  }
  return DEFAULT_CACHE_NAME;
}

function expectedMime(path) {
  const pathname = new URL(path, SCOPE_URL).pathname.toLowerCase();
  if (/\.(m?js)$/.test(pathname)) return /(?:javascript|ecmascript)/i;
  if (/\.css$/.test(pathname)) return /text\/css/i;
  if (/\.wasm$/.test(pathname)) return /application\/wasm/i;
  if (/\.(png|jpg|jpeg|webp|ico|svg)$/.test(pathname)) return /image\//i;
  if (/\.woff2?$/.test(pathname)) return /font\/|application\/font|application\/octet-stream/i;
  if (/\.webmanifest$|\.json$/.test(pathname)) return /(?:json|manifest)/i;
  if (/\.html?$/.test(pathname) || pathname.endsWith('/')) return /text\/html/i;
  return null;
}
function toHex(buffer) { return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join(''); }

async function verifiedResourceDigest(bytes, expected, resourcePath) {
  const rawHash = toHex(await crypto.subtle.digest('SHA-256', bytes));
  if (rawHash === expected) return true;
  const pathname = new URL(resourcePath, SCOPE_URL).pathname;
  if (!/\\.(?:css|js|mjs|json|sql|html|svg|webmanifest)$/i.test(pathname)) return false;
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const normalized = decoded.replace(/\\r\\n?/g, '\\n');
    const lfBytes = new TextEncoder().encode(normalized);
    const lfHash = toHex(await crypto.subtle.digest('SHA-256', lfBytes));
    if (lfHash === expected) return true;
    const crlfBytes = new TextEncoder().encode(normalized.replace(/\\n/g, '\\r\\n'));
    const crlfHash = toHex(await crypto.subtle.digest('SHA-256', crlfBytes));
    return crlfHash === expected;
  } catch (_) {
    return false;
  }
}
async function cacheVerifiedResource(cache, entry) {
  const path = String(entry.url || '');
  const url = cacheUrl(path);
  if (new URL(url).origin !== self.location.origin) throw new Error(`cross-origin URL blocked: ${path}`);
  const response = await fetch(new Request(url, { method: 'GET', cache: 'no-store', credentials: 'same-origin', redirect: 'follow' }));
  if (!response.ok || response.status !== 200 || response.type === 'opaque') throw new Error(`HTTP ${response.status || 'opaque'}: ${path}`);
  if (response.url && new URL(response.url).origin !== self.location.origin) throw new Error(`redirect خارج نطاق التطبيق: ${path}`);
  const mime = expectedMime(path);
  const contentType = response.headers.get('content-type') || '';
  if (mime && !mime.test(contentType)) throw new Error(`نوع محتوى غير صالح (${contentType || 'غير محدد'}): ${path}`);
  const bytes = await response.arrayBuffer();
  const expected = String(entry.sha256 || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error(`SHA-256 مفقود للملف: ${path}`);
  const matches = await verifiedResourceDigest(bytes, expected, path);
  if (!matches) throw new Error(`فشل التحقق من SHA-256: ${path}`);
  const headers = new Headers();
  for (const name of ['content-type', 'cache-control', 'etag', 'last-modified']) {
    const value = response.headers.get(name); if (value) headers.set(name, value);
  }
  await cache.put(url, new Response(bytes, { status: 200, statusText: 'OK', headers }));
  return { url: path, bytes: bytes.byteLength, contentType };
}

async function validateReleaseManifest(manifest) {
  if (!manifest || !/^\d+\.\d+\.\d+$/.test(String(manifest.version || '')) || !/^bakry-erp-local-v\d+[a-z0-9-]*$/i.test(String(manifest.cacheName || ''))) {
    throw new Error('ملف الإصدار لا يحتوي هوية صالحة.');
  }
  if (!Array.isArray(manifest.assets?.resources) || manifest.assets.resources.length < 20) throw new Error('قائمة موارد الإصدار ناقصة.');
  if (Number(manifest.assets.resourceCount) !== manifest.assets.resources.length) throw new Error(`عدد الموارد في البيان (${manifest.assets.resourceCount ?? 'غير محدد'}) لا يطابق عدد العناصر (${manifest.assets.resources.length}).`);
  const seen = new Set();
  for (const entry of manifest.assets.resources) {
    const resourceUrl = String(entry?.url || '');
    if (!entry || typeof entry.url !== 'string' || !resourceUrl.startsWith('./') || resourceUrl.startsWith('/') || resourceUrl.includes('..') || resourceUrl.includes('\\')) {
      throw new Error(`مسار مورد غير صالح: ${resourceUrl || '(فارغ)'}`);
    }
    if (seen.has(resourceUrl)) throw new Error(`مسار مورد مكرر في بيان الإصدار: ${resourceUrl}. تم إيقاف التحديث قبل الكتابة إلى الكاش.`);
    seen.add(resourceUrl);
    const resolved = new URL(resourceUrl, SCOPE_URL);
    if (resolved.origin !== self.location.origin || !resolved.pathname.startsWith(new URL(SCOPE_URL).pathname)) throw new Error(`المورد خارج نطاق التطبيق: ${resourceUrl}`);
    if (resourceUrl === './sw.js' || resourceUrl === './release.json') throw new Error('لا يجوز إدراج sw.js أو release.json ضمن موارد محتوى الإصدار.');
    if (!/^[a-f0-9]{64}$/i.test(String(entry.sha256 || ''))) throw new Error(`بصمة مورد غير صالحة: ${resourceUrl}`);
  }
  return manifest;
}

async function writeReleaseInCache(cache, manifest) {
  await cache.put(cacheUrl('./release.json'), new Response(JSON.stringify(manifest), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  }));
}

// Recover an evicted/missing file from the *installed release only*. The manifest
// is read from the active cache, never from the network. Every restored byte is
// SHA-256 checked against that local manifest before it becomes cache-visible.
async function readInstalledManifest(cache) {
  const response = await cache.match(cacheUrl('./release.json'), { ignoreSearch: true });
  if (!response) return null;
  try { return await validateReleaseManifest(await response.json()); }
  catch (_) { return null; }
}

function findInstalledEntry(manifest, request, isNavigation) {
  const resources = manifest?.assets?.resources || [];
  if (isNavigation) {
    return resources.find(entry => {
      const url = new URL(String(entry.url || ''), SCOPE_URL);
      return url.pathname === new URL('./index.html', SCOPE_URL).pathname;
    }) || null;
  }
  const target = new URL(request.url);
  const samePath = resources.filter(entry => {
    const url = new URL(String(entry.url || ''), SCOPE_URL);
    return url.origin === target.origin && url.pathname === target.pathname;
  });
  const exact = samePath.find(entry => new URL(entry.url, SCOPE_URL).search === target.search);
  if (exact) return exact;
  // Query strings are cache-busting hints. A path can be recovered without the
  // hint only when the installed manifest has exactly one entry for that path.
  return samePath.length === 1 ? samePath[0] : null;
}

async function recoverInstalledResource(cache, request, isNavigation) {
  const manifest = await readInstalledManifest(cache);
  if (!manifest) return null;
  const entry = findInstalledEntry(manifest, request, isNavigation);
  if (!entry) return null;
  await cacheVerifiedResource(cache, entry);
  return cache.match(cacheUrl(entry.url), { ignoreSearch: false });
}

async function bootstrapEmptyBrowserCache() {
  // This is a first-install/recovery path only: no versioned application cache
  // exists in this browser profile. It does not replace or advance an installed
  // release, and it never touches IndexedDB/OPFS business data.
  const response = await fetch(new Request(cacheUrl(BOOTSTRAP_RELEASE_URL), {
    method: 'GET', cache: 'no-store', credentials: 'same-origin',
    headers: { 'X-Bakry-Initial-Shell-Bootstrap': '1' }
  }));
  if (!response.ok || response.status !== 200 || response.type === 'opaque') {
    throw new Error(`تعذر تهيئة واجهة هذا المتصفح لأول مرة (HTTP ${response.status || 'opaque'}).`);
  }
  const manifest = await validateReleaseManifest(await response.json());
  const report = await precacheManifest(manifest);
  if (!report.readyForOffline || Number(report.requiredFailed || 0) > 0) {
    throw new Error('لم يكتمل تنزيل والتحقق من ملفات واجهة الإصدار الأول.');
  }
  await activateCache(manifest.cacheName, manifest);
  return caches.open(manifest.cacheName);
}
async function writeReport(cache, cacheName, manifest, successes, failures) {
  const requiredFailures = failures.filter(item => item.required);
  const report = {
    release: manifest.displayVersion || `V${manifest.version}`,
    version: String(manifest.version), cacheName,
    generatedAt: new Date().toISOString(),
    total: successes.length + failures.length, cached: successes.length, failed: failures.length,
    requiredTotal: manifest.assets.resources.filter(item => item.required !== false).length,
    requiredFailed: requiredFailures.length,
    readyForOffline: requiredFailures.length === 0,
    failures
  };
  await cache.put(reportUrl(cacheName), new Response(JSON.stringify(report), {
    status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  }));
  return report;
}

async function precacheManifest(manifest, { cacheName = manifest.cacheName, progress = () => {} } = {}) {
  await validateReleaseManifest(manifest);
  // A pending cache is never the active one until every required item verifies.
  if (cacheName !== await getActiveCacheName() && await caches.has(cacheName)) await caches.delete(cacheName);
  const cache = await caches.open(cacheName);
  const successes = [];
  const failures = [];
  const resources = manifest.assets.resources;
  const concurrency = 3;
  for (let offset = 0; offset < resources.length; offset += concurrency) {
    const batch = resources.slice(offset, offset + concurrency);
    const outcomes = await Promise.all(batch.map(async entry => {
      try { return { ...await cacheVerifiedResource(cache, entry), required: entry.required !== false, ok: true }; }
      catch (error) { return { url: entry.url, required: entry.required !== false, ok: false, error: String(error?.message || error) }; }
    }));
    for (const item of outcomes) {
      (item.ok ? successes : failures).push(item);
      progress({ processed: successes.length + failures.length, total: resources.length,
        percent: Math.round((successes.length + failures.length) / resources.length * 100),
        failed: failures.length, url: item.url, ok: item.ok });
    }
  }
  const report = await writeReport(cache, cacheName, manifest, successes, failures);
  if (!report.readyForOffline) throw new Error(`فشل التحقق من ${report.requiredFailed} موردًا مطلوبًا. بقي الإصدار الحالي نشطًا.`);
  await writeReleaseInCache(cache, manifest);
  return report;
}

async function activateCache(cacheName, manifest) {
  if (!await caches.has(cacheName)) throw new Error('كاش الإصدار الجديد غير موجود.');
  const cache = await caches.open(cacheName);
  const response = await cache.match(reportUrl(cacheName));
  const report = response ? await response.json().catch(() => null) : null;
  if (!report?.readyForOffline || Number(report.requiredFailed || 0) > 0) throw new Error('لم ينجح التحقق النهائي من موارد الإصدار.');
  await writeMeta(ACTIVE_KEY, {
    cacheName, version: String(manifest.version), displayVersion: manifest.displayVersion || `V${manifest.version}`,
    activatedAt: new Date().toISOString()
  });
  await writeReleaseInCache(cache, manifest);
  // Keep the previous two caches for rollback and in-flight tabs. Cleanup is deferred.
  const oldKeys = (await caches.keys()).filter(key => /^bakry-erp-local-v\d/.test(key) && key !== cacheName).sort().reverse();
  for (const stale of oldKeys.slice(2)) { try { await caches.delete(stale); } catch (_) {} }
  return { activated: true, cacheName, version: String(manifest.version) };
}

async function bootstrapInstall() {
  const keys = await caches.keys();
  const existing = keys.filter(key => /^bakry-erp-local-v\d/.test(key)).sort().reverse();
  if (existing.length) {
    // R4.8 one-time bridge: retain the previous active shell and wait. The legacy
    // updater can explicitly request this worker to download the new release.
    const chosen = existing[0];
    const existingMeta = await readMeta(ACTIVE_KEY);
    if (!existingMeta?.cacheName || !await caches.has(existingMeta.cacheName)) {
      await writeMeta(ACTIVE_KEY, { cacheName: chosen, version: 'legacy-adopted', adoptedAt: new Date().toISOString() });
    }
    const pending = await caches.open(DEFAULT_CACHE_NAME);
    await pending.put(reportUrl(DEFAULT_CACHE_NAME), new Response(JSON.stringify({
      release: MIGRATION_RELEASE, cacheName: DEFAULT_CACHE_NAME, readyForOffline: true,
      requiredFailed: 0, migrationPending: true, legacyBridge: true, bridgeProtocol: LEGACY_BRIDGE_PROTOCOL, cached: 0, total: 0,
      generatedAt: new Date().toISOString()
    }), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }));
    return { readyForOffline: false, migrationPending: true, cacheName: DEFAULT_CACHE_NAME };
  }
  // First installation only: there is no previous local shell to preserve.
  const response = await fetch(cacheUrl(BOOTSTRAP_RELEASE_URL), { cache: 'no-store', credentials: 'same-origin' });
  if (!response.ok) throw new Error(`تعذر تحميل بيان الإصدار لأول تثبيت (${response.status}).`);
  const manifest = await validateReleaseManifest(await response.json());
  const report = await precacheManifest(manifest);
  await activateCache(manifest.cacheName, manifest);
  return report;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const report = await bootstrapInstall();
      // This worker changes only the cache-routing layer. When migrating an already
      // installed client, it adopts the existing cache and leaves app data untouched.
      if (report.readyForOffline) await self.skipWaiting();
    } catch (error) {
      // Do not invalidate a working previous worker if first install cannot cache the shell.
      console.error('Bakry stable SW install failed:', error);
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => { await self.clients.claim(); })());
});

self.addEventListener('message', event => {
  const message = event.data || {};
  const port = event.ports?.[0];
  if (message.type === 'BAKRY_PREPARE_UPDATE') {
    event.waitUntil((async () => {
      try {
        const current = await getActiveCacheName();
        const manifest = await validateReleaseManifest(message.manifest);
        if (manifest.cacheName === current) throw new Error('الإصدار المطلوب هو الإصدار النشط بالفعل.');
        const report = await precacheManifest(manifest, { progress: value => { try { port?.postMessage({ type: 'progress', ...value }); } catch (_) {} } });
        try { port?.postMessage({ type: 'ready', report, cacheName: manifest.cacheName, version: manifest.version }); } catch (_) {}
      } catch (error) {
        try { port?.postMessage({ type: 'error', message: String(error?.message || error) }); } catch (_) {}
      }
    })());
    return;
  }
  if (message.type === 'BAKRY_ACTIVATE_PREPARED') {
    event.waitUntil((async () => {
      try {
        const manifest = await validateReleaseManifest(message.manifest);
        const result = await activateCache(manifest.cacheName, manifest);
        try { port?.postMessage({ type: 'activated', ...result }); } catch (_) {}
        await self.clients.claim();
      } catch (error) {
        try { port?.postMessage({ type: 'error', message: String(error?.message || error) }); } catch (_) {}
      }
    })());
    return;
  }
  if (message.type === 'BAKRY_GET_PRECACHE_REPORT') {
    event.waitUntil((async () => {
      const pendingMigration = await caches.has(DEFAULT_CACHE_NAME)
        ? await (await caches.open(DEFAULT_CACHE_NAME)).match(reportUrl(DEFAULT_CACHE_NAME)) : null;
      const pendingReport = pendingMigration ? await pendingMigration.json().catch(() => null) : null;
      if (pendingReport?.migrationPending) {
        try { port?.postMessage(pendingReport); } catch (_) {}
        return;
      }
      const active = await getActiveCacheName();
      const cache = await caches.open(active);
      const response = await cache.match(reportUrl(active));
      const report = response ? await response.json().catch(() => null) : null;
      try { port?.postMessage(report || { release: 'installed-cache', readyForOffline: true, cacheName: active }); } catch (_) {}
    })());
    return;
  }
  // Legacy compatibility action: accepted from installed clients using the
  // BAKRY_GET_PRECACHE_REPORT / BAKRY_ACTIVATE_UPDATE manual-update contract.
  if (message.type === 'BAKRY_ACTIVATE_UPDATE') {
    event.waitUntil((async () => {
      const requestedRelease = String(message.expectedRelease || '').trim() || MIGRATION_RELEASE;
      try {
        const pendingCache = await caches.open(DEFAULT_CACHE_NAME);
        const pendingResponse = await pendingCache.match(reportUrl(DEFAULT_CACHE_NAME));
        const pendingReport = pendingResponse ? await pendingResponse.json().catch(() => null) : null;
        if (pendingReport?.migrationPending) {
          // This network operation is reached only after the legacy app's explicit
          // user-approved "Download and update" action.
          const response = await fetch(cacheUrl('./release.json'), {
            cache: 'no-store', credentials: 'same-origin',
            headers: { 'X-Bakry-Manual-Release-Check': '1' }
          });
          if (!response.ok) throw new Error(`تعذر تحميل بيان الإصدار بعد موافقة المستخدم (HTTP ${response.status}).`);
          const manifest = await validateReleaseManifest(await response.json());
          const expectedRelease = String(message.expectedRelease || '').trim().replace(/^V/i, '');
          if (expectedRelease && String(manifest.version) !== expectedRelease) {
            throw new Error('بيان الإصدار الذي تم فحصه لا يطابق الإصدار المطلوب.');
          }
          const report = await precacheManifest(manifest, { progress: value => {
            void self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).then(clients => {
              for (const client of clients) client.postMessage({ type: 'BAKRY_UPDATE_PROGRESS', release: manifest.displayVersion || `V${manifest.version}`, ...value });
            });
          }});
          if (!report.readyForOffline || Number(report.requiredFailed || 0) > 0) throw new Error('تعذر التحقق من جميع موارد الإصدار الجديد.');
          await activateCache(manifest.cacheName, manifest);
          await notifyLegacyUpdateClients({ type: 'BAKRY_UPDATE_READY', release: manifest.displayVersion || `V${manifest.version}`, cached: report.cached, total: report.total });
          try { port?.postMessage({ type: 'activated', activated: true, release: manifest.displayVersion || `V${manifest.version}`, report }); } catch (_) {}
          await self.skipWaiting();
          return;
        }
        const active = await getActiveCacheName();
        const cache = await caches.open(active);
        const response = await cache.match(reportUrl(active));
        const report = response ? await response.json().catch(() => null) : null;
        if (report?.readyForOffline) await self.skipWaiting();
      } catch (error) {
        const messageText = String(error?.message || error);
        try { port?.postMessage({ type: 'error', message: messageText }); } catch (_) {}
        await notifyLegacyUpdateClients({ type: 'BAKRY_UPDATE_FAILED', release: requestedRelease, message: messageText });
      }
    })());
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const managerPath = new URL('./owner-app/', SCOPE_URL).pathname;
  if (url.pathname.startsWith(managerPath) || url.pathname.startsWith('/api/')) return;

  const releaseManifestPath = new URL('./release.json', SCOPE_URL).pathname;
  if (url.pathname === releaseManifestPath) {
    const explicitCheck = request.headers.get('X-Bakry-Manual-Release-Check') === '1';
    if (explicitCheck) {
      event.respondWith(fetch(new Request(request, { cache: 'no-store', credentials: 'same-origin' })));
      return;
    }
  }

  event.respondWith((async () => {
    const isNavigation = request.mode === 'navigate' || /\.html?$/i.test(url.pathname) || url.pathname.endsWith('/');
    let active = await getActiveCacheName();
    let cache = await caches.open(active);

    // If browser storage evicted Cache Storage but retained the registration,
    // there is no installed release to update. Bootstrap the currently published
    // shell once; existing versioned caches are never advanced by this path.
    if (isNavigation && !/^bakry-erp-local-v\d/i.test(active)) {
      try {
        cache = await bootstrapEmptyBrowserCache();
        active = cache.name || await getActiveCacheName();
      } catch (error) {
        console.warn('Bakry initial shell bootstrap failed:', error);
      }
    }

    const cached = await cache.match(request, { ignoreSearch: false })
      || (isNavigation ? await cache.match(cacheUrl('./index.html'), { ignoreSearch: true }) : null)
      || (isNavigation ? await cache.match(cacheUrl('./'), { ignoreSearch: true }) : null);
    if (cached) return cached;

    // A partial cache is repaired from this same installed release, using its
    // locally stored manifest and verified asset digest. No latest release URL
    // is consulted and no update is activated as a side effect of Reload.
    try {
      const repaired = await recoverInstalledResource(cache, request, isNavigation);
      if (repaired) return repaired;
    } catch (error) {
      console.warn('Bakry installed-cache repair rejected a resource:', error);
    }

    return new Response(isNavigation
      ? 'Bakry ERP: تعذر استعادة ملف الواجهة من الإصدار المثبت. افتح البرنامج مع اتصال بالإنترنت لإصلاح ملفات هذا الإصدار، ثم أعد المحاولة.'
      : `Bakry ERP Offline: المورد غير موجود في الإصدار المثبت: ${url.pathname}`, {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Bakry-Offline-Miss': url.pathname }
    });
  })());
});
