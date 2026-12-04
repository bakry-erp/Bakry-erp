/*
 * Bakry ERP SQLite SharedWorker runtime — V9.3.53.
 * One worker is the only owner of the OPFS SAH-pool connection for this origin.
 * Only diagnostics are exposed in this release; no business-data reads/writes.
 */
const RUNTIME_VERSION = '3.54.1-build1';
const CACHE_NAME = 'bakry-sqlite-runtime-3.54.1-build1';
const PACKAGE_BASE = 'https://raw.githubusercontent.com/sqlite/sqlite-wasm/3.54.1-build1/src/bin';
const ASSETS = Object.freeze({
  module: {
    file: 'sqlite3-bundler-friendly.mjs',
    url: `${PACKAGE_BASE}/sqlite3-bundler-friendly.mjs`,
    size: 823586,
    gitBlobSha1: 'c55b1ed1943b2d712c586e1111d655f77ea8f463',
    mime: 'text/javascript'
  },
  wasm: {
    file: 'sqlite3.wasm',
    url: `${PACKAGE_BASE}/sqlite3.wasm`,
    size: 879084,
    gitBlobSha1: '2be0556ad829aa59bdcd3a19a688f38d131cf633',
    mime: 'application/wasm'
  }
});

let initializePromise = null;
let sqlite3Module = null;
let poolUtil = null;
let probeDb = null;
let runtimeObjectUrls = [];
let commandQueue = Promise.resolve();

function errorPayload(error) {
  return { name: error?.name || 'Error', message: String(error?.message || error || 'Unknown error') };
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}

async function sha1GitBlob(bytes) {
  const prefix = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
  const input = new Uint8Array(prefix.byteLength + bytes.byteLength);
  input.set(prefix, 0);
  input.set(new Uint8Array(bytes), prefix.byteLength);
  return toHex(await crypto.subtle.digest('SHA-1', input));
}

function cacheKey(asset) {
  return new Request(new URL(`./__bakry_sqlite_runtime__/${asset.file}`, self.location.href).href);
}

async function readVerifiedAsset(asset) {
  const cache = await caches.open(CACHE_NAME);
  const key = cacheKey(asset);
  let response = await cache.match(key);
  if (!response) {
    let fetched;
    try {
      fetched = await fetch(asset.url, { mode: 'cors', cache: 'force-cache', credentials: 'omit' });
    } catch (error) {
      throw new Error(`ملف محرك SQLite ${asset.file} غير محفوظ محليًا وتعذر تنزيله. اتصل بالإنترنت مرة واحدة لتهيئة المحرك. التفاصيل: ${error.message}`);
    }
    if (!fetched.ok || fetched.type === 'opaque') {
      throw new Error(`تعذر تنزيل مكون SQLite الرسمي (${asset.file}) من مستودع الحزمة. HTTP ${fetched.status}.`);
    }
    const bytes = await fetched.arrayBuffer();
    if (bytes.byteLength !== asset.size) {
      throw new Error(`حجم ملف SQLite غير مطابق (${asset.file}). أوقفنا التحميل دون تخزين الملف.`);
    }
    const digest = await sha1GitBlob(bytes);
    if (digest !== asset.gitBlobSha1) {
      throw new Error(`تعذر التحقق من بصمة ملف SQLite الرسمي (${asset.file}). لم يتم استخدامه.`);
    }
    response = new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': asset.mime,
        'X-Bakry-SQLite-Version': RUNTIME_VERSION,
        'X-Bakry-SQLite-Git-Blob-SHA1': digest
      }
    });
    await cache.put(key, response.clone());
  }

  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== asset.size || await sha1GitBlob(bytes) !== asset.gitBlobSha1) {
    await cache.delete(key);
    throw new Error(`فشل التحقق من النسخة المحلية المخزنة من ${asset.file}؛ حذفنا نسخة المحرك التالفة فقط.`);
  }
  return bytes;
}

async function loadRuntime() {
  if (initializePromise) return initializePromise;
  initializePromise = (async () => {
    if (!self.isSecureContext || !navigator.storage?.getDirectory) {
      throw new Error('هذا السياق لا يوفر OPFS الآمن. يظل التخزين التشغيلي الحالي IndexedDB دون تغيير.');
    }
    if (typeof WebAssembly !== 'object' || typeof SharedWorkerGlobalScope === 'undefined') {
      throw new Error('بيئة التشغيل لا توفر متطلبات SQLite WASM داخل SharedWorker.');
    }

    const [moduleBytes, wasmBytes] = await Promise.all([
      readVerifiedAsset(ASSETS.module),
      readVerifiedAsset(ASSETS.wasm)
    ]);
    const moduleUrl = URL.createObjectURL(new Blob([moduleBytes], { type: 'text/javascript' }));
    const wasmUrl = URL.createObjectURL(new Blob([wasmBytes], { type: 'application/wasm' }));
    runtimeObjectUrls = [moduleUrl, wasmUrl];

    const runtimeModule = await import(moduleUrl);
    const init = runtimeModule.default;
    if (typeof init !== 'function') throw new Error('ملف SQLite الرسمي لا يحتوي دالة التهيئة المتوقعة.');

    sqlite3Module = await init({
      locateFile(fileName, prefix) {
        return /\.wasm(?:$|\?)/i.test(fileName) ? wasmUrl : `${prefix || ''}${fileName}`;
      }
    });
    if (String(sqlite3Module.version?.libVersion || '').split('.').slice(0, 3).join('.') !== '3.54.1') {
      throw new Error(`إصدار SQLite المحمل غير متوقع: ${sqlite3Module.version?.libVersion || 'غير معروف'}.`);
    }
    if (typeof sqlite3Module.installOpfsSAHPoolVfs !== 'function') {
      throw new Error('بناء SQLite لا يوفر OPFS SAH-pool؛ لم يتم فتح أي قاعدة تشغيلية.');
    }

    poolUtil = await sqlite3Module.installOpfsSAHPoolVfs({ preserveOnInitFailure: true });
    if (!poolUtil?.OpfsSAHPoolDb) throw new Error('تعذر إنشاء موصل OPFS SAH-pool.');
    return true;
  })().catch(error => {
    initializePromise = null;
    sqlite3Module = null;
    poolUtil = null;
    for (const url of runtimeObjectUrls) URL.revokeObjectURL(url);
    runtimeObjectUrls = [];
    throw error;
  });
  return initializePromise;
}

async function inspectRuntime() {
  const base = {
    runtimeVersion: RUNTIME_VERSION,
    engineLoaded: Boolean(sqlite3Module),
    persistentStorage: Boolean(navigator.storage?.getDirectory),
    sharedWorkerOwner: true,
    liveWritesEnabled: false,
    businessDatabaseOpened: false,
    sourceEngine: 'MotoDB/IndexedDB'
  };
  if (!sqlite3Module) return { ...base, status: 'not-loaded' };
  return {
    ...base,
    status: 'ready',
    sqliteVersion: sqlite3Module.version.libVersion,
    sahpoolAvailable: Boolean(sqlite3Module.capi?.sqlite3_vfs_find('opfs-sahpool'))
  };
}

async function runSmokeTest() {
  await loadRuntime();
  if (probeDb) {
    try { probeDb.close(); } catch (_) {}
    probeDb = null;
  }
  probeDb = new poolUtil.OpfsSAHPoolDb('/bakry_erp_runtime_probe.sqlite');
  probeDb.exec({ sql: 'PRAGMA foreign_keys=ON;' });
  probeDb.exec({
    sql: 'CREATE TABLE IF NOT EXISTS bakry_runtime_probe (id INTEGER PRIMARY KEY, marker TEXT NOT NULL, created_at TEXT NOT NULL);'
  });
  const marker = `bakry-smoke-${Date.now()}`;
  probeDb.exec({ sql: 'INSERT INTO bakry_runtime_probe(marker, created_at) VALUES (?, ?);', bind: [marker, new Date().toISOString()] });
  const rows = [];
  probeDb.exec({
    sql: 'SELECT id, marker, created_at FROM bakry_runtime_probe WHERE marker = ? ORDER BY id DESC LIMIT 1;',
    bind: [marker],
    rowMode: 'object',
    resultRows: rows
  });
  const integrityRows = [];
  probeDb.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: integrityRows });
  const row = rows[0] || null;
  const integrity = integrityRows[0]?.integrity_check || Object.values(integrityRows[0] || {})[0] || null;
  const result = {
    status: row?.marker === marker && integrity === 'ok' ? 'passed' : 'failed',
    sqliteVersion: sqlite3Module.version.libVersion,
    vfs: 'opfs-sahpool',
    probeDatabase: 'bakry_erp_runtime_probe.sqlite',
    insertedAndReadBack: row?.marker === marker,
    integrityCheck: integrity,
    businessDataTouched: false,
    indexedDbChanged: false,
    liveWritesEnabled: false,
    testedAt: new Date().toISOString()
  };
  if (result.status !== 'passed') throw new Error('لم يجتز اختبار SQLite التجريبي فحص القراءة العكسية أو integrity_check.');
  return result;
}

async function dispatch(action) {
  if (action === 'hello') return { workerVersion: '9.3.53', runtimeVersion: RUNTIME_VERSION, liveWritesEnabled: false };
  if (action === 'inspect') return inspectRuntime();
  if (action === 'smoke-test') return runSmokeTest();
  throw new Error(`طلب غير معروف لمحرك SQLite: ${action}`);
}

self.onconnect = event => {
  const port = event.ports[0];
  port.onmessage = messageEvent => {
    const request = messageEvent.data || {};
    const requestId = request.requestId;
    commandQueue = commandQueue.then(async () => {
      try {
        const result = await dispatch(request.action);
        port.postMessage({ requestId, ok: true, result });
      } catch (error) {
        port.postMessage({ requestId, ok: false, error: errorPayload(error) });
      }
    });
  };
  port.start();
};
