import {
  SQLITE_ENGINE_VERSION, initializeSchema, executeOperations, commitBatch,
  clearOperationalData, acknowledgeOutboxBatch, mutateMetaLease, snapshot,
  hasStore, hasIndex, assertDatabaseName
} from './sqlite-storage-engine.js?v=9.3.62';
import {
  writeStage3GProbeRecord, readStage3GProbeRecord, STAGE3G_DATABASE
} from './sqlite-stage3g-probe-records.js?v=9.3.63';

/*
 * Bakry ERP SQLite Dedicated Worker runtime — V9.3.63 / Stage 3G record persistence and Stage 3I desktop diagnostics.
 * OPFS SAH-pool is initialized only inside this Dedicated Worker because createSyncAccessHandle
 * is restricted to Dedicated Workers by the File System API. The page creates this worker directly; Web Locks serialize same-origin OPFS ownership.
 * Only diagnostics are exposed in this release; no business-data reads/writes.
 */
const WORKER_BUILD_VERSION = '9.3.63';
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
let operationalDb = null;
let operationalDatabaseName = null;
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
    if (!self.isSecureContext || typeof navigator.storage?.getDirectory !== 'function') {
      throw new Error('هذا العامل لا يوفر OPFS الآمن عبر navigator.storage.getDirectory(). يظل التخزين التشغيلي الحالي IndexedDB دون تغيير.');
    }
    if (typeof DedicatedWorkerGlobalScope === 'undefined' || !(self instanceof DedicatedWorkerGlobalScope)) {
      throw new Error('محرك SQLite OPFS يجب تشغيله داخل DedicatedWorker؛ لا يمكن فتح SyncAccessHandle من الصفحة الرئيسية.');
    }
    if (typeof FileSystemFileHandle === 'undefined' || typeof FileSystemFileHandle.prototype?.createSyncAccessHandle !== 'function') {
      throw new Error('واجهة FileSystemFileHandle.createSyncAccessHandle غير متاحة داخل DedicatedWorker الحالي. لم يتم فتح قاعدة بيانات.');
    }
    if (typeof WebAssembly !== 'object') {
      throw new Error('بيئة التشغيل لا توفر WebAssembly المطلوب لمحرك SQLite.');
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


async function openOperationalDatabase(databaseName) {
  const safeName = assertDatabaseName(databaseName);
  if (operationalDb && operationalDatabaseName === safeName) {
    return { opened: true, databaseName: safeName, alreadyOpen: true, engineVersion: SQLITE_ENGINE_VERSION, sqliteVersion: sqlite3Module.version.libVersion, schemaVersion: 1, liveWritesEnabled: false };
  }
  if (operationalDb && operationalDatabaseName !== safeName) {
    throw new Error('يوجد ملف SQLite تجريبي آخر مفتوح في العامل الحالي. أغلقه أولًا قبل فتح ملف آخر لمنع خلط بيانات المنشآت.');
  }
  await loadRuntime();
  if (probeDb) {
    try { probeDb.close(); } catch (_) {}
    probeDb = null;
  }
  const schemaUrl = new URL('../../database/sqlite/schema-v1.sql?v=1', self.location.href);
  const schemaResponse = await fetch(schemaUrl.href, { cache: 'no-cache', credentials: 'same-origin' });
  if (!schemaResponse.ok) throw new Error(`تعذر تحميل مخطط SQLite المحفوظ محليًا. HTTP ${schemaResponse.status}.`);
  const schemaSql = await schemaResponse.text();
  if (!schemaSql.includes('CREATE TABLE IF NOT EXISTS customers') || !schemaSql.includes('CREATE TABLE IF NOT EXISTS bakry_cloud_outbox')) {
    throw new Error('ملف مخطط SQLite غير مكتمل أو لا يطابق بنية Bakry ERP v1.');
  }
  const db = new poolUtil.OpfsSAHPoolDb('/' + safeName);
  try {
    const schemaResult = initializeSchema(db, schemaSql);
    operationalDb = db;
    operationalDatabaseName = safeName;
    return {
      opened: true, databaseName: safeName, engineVersion: SQLITE_ENGINE_VERSION,
      sqliteVersion: sqlite3Module.version.libVersion, ...schemaResult,
      liveWritesEnabled: false, purpose: 'isolated-stage-3f-validation', indexedDbTouched: false
    };
  } catch (error) {
    try { db.close(); } catch (_) {}
    throw error;
  }
}

function requireOperationalDatabase(databaseName) {
  const safeName = assertDatabaseName(databaseName);
  if (!operationalDb || operationalDatabaseName !== safeName) {
    throw new Error('قاعدة SQLite المطلوبة غير مفتوحة في هذا العامل. افتح قاعدة اختبار معزولة أولًا.');
  }
  return operationalDb;
}

function closeOperationalDatabase(databaseName) {
  const safeName = assertDatabaseName(databaseName);
  if (!operationalDb || operationalDatabaseName !== safeName) return { closed: false, alreadyClosed: true };
  try { operationalDb.close(); } finally { operationalDb = null; operationalDatabaseName = null; }
  return { closed: true, databaseName: safeName };
}

async function inspectRuntime() {
  const base = {
    runtimeVersion: RUNTIME_VERSION,
    engineLoaded: Boolean(sqlite3Module),
    persistentStorage: Boolean(navigator.storage?.getDirectory),
    dedicatedWorkerOwner: true,
    workerType: 'DedicatedWorker',
    opfsSyncAccessHandle: typeof FileSystemFileHandle !== 'undefined' && typeof FileSystemFileHandle.prototype?.createSyncAccessHandle === 'function',
    liveWritesEnabled: false,
    businessDatabaseOpened: false,
    isolatedDatabaseOpened: Boolean(operationalDb),
    isolatedDatabaseName: operationalDatabaseName,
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
  if (operationalDb) throw new Error('أغلق قاعدة الاختبار المعزولة قبل تشغيل Probe منفصل.');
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

async function dispatch(action, payload = {}) {
  if (action === 'hello') return { workerVersion: WORKER_BUILD_VERSION, workerType: 'DedicatedWorker', opfsSyncAccessHandle: typeof FileSystemFileHandle !== 'undefined' && typeof FileSystemFileHandle.prototype?.createSyncAccessHandle === 'function', runtimeVersion: RUNTIME_VERSION, engineVersion: SQLITE_ENGINE_VERSION, bridgeProtocol: 3, originLockRequired: true, liveWritesEnabled: false };
  if (action === 'inspect') return inspectRuntime();
  if (action === 'smoke-test') return runSmokeTest();
  if (action === 'open-database') return openOperationalDatabase(payload.databaseName);
  if (action === 'close-database') return closeOperationalDatabase(payload.databaseName);
  if (action === 'database-execute') {
    const db = requireOperationalDatabase(payload.databaseName);
    return executeOperations(db, payload.operations, payload.options || {});
  }
  if (action === 'database-commit-batch') {
    const db = requireOperationalDatabase(payload.databaseName);
    return commitBatch(db, payload.payload || {});
  }
  if (action === 'database-clear-operational-data') {
    const db = requireOperationalDatabase(payload.databaseName);
    return clearOperationalData(db, payload.payload || {});
  }
  if (action === 'database-acknowledge-outbox') {
    const db = requireOperationalDatabase(payload.databaseName);
    const args = payload.payload || {};
    return acknowledgeOutboxBatch(db, args.operations || [], args.conflictMap || {});
  }
  if (action === 'database-meta-lease') {
    const db = requireOperationalDatabase(payload.databaseName);
    const args = payload.payload || {};
    return mutateMetaLease(db, args.storeName, args.key, args.owner, args.options || {});
  }
  if (action === 'database-snapshot') {
    const db = requireOperationalDatabase(payload.databaseName);
    return snapshot(db, payload.payload?.storeNames);
  }
  if (action === 'database-has-store') return { supported: hasStore(payload.storeName) };
  if (action === 'database-has-index') return { supported: hasIndex(payload.storeName, payload.indexName) };
  if (action === 'database-integrity-check') {
    const db = requireOperationalDatabase(payload.databaseName);
    const rows = [];
    db.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: rows });
    const value = rows[0]?.integrity_check || Object.values(rows[0] || {})[0] || null;
    return { integrityCheck: value, passed: value === 'ok', businessDatabase: false, liveWritesEnabled: false };
  }
  if (action === 'stage3g-write-record') {
    const db = requireOperationalDatabase(payload.databaseName);
    return writeStage3GProbeRecord(db, payload.databaseName, payload);
  }
  if (action === 'stage3g-read-record') {
    const db = requireOperationalDatabase(payload.databaseName);
    if (payload.databaseName !== STAGE3G_DATABASE) throw new Error('سجلات Stage 3G تخص قاعدة الاختبار المعزولة فقط.');
    return readStage3GProbeRecord(db, payload.databaseName, payload.recordKey);
  }
  throw new Error(`طلب غير معروف لمحرك SQLite: ${action}`);
}

self.onmessage = messageEvent => {
  const request = messageEvent.data || {};
  const requestId = request.requestId;
  commandQueue = commandQueue.then(async () => {
    try {
      const result = await dispatch(request.action, request.payload || {});
      self.postMessage({ requestId, ok: true, result });
    } catch (error) {
      self.postMessage({ requestId, ok: false, error: errorPayload(error) });
    }
  });
};
