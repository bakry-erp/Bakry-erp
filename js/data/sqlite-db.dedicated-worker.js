import {
  SQLITE_ENGINE_VERSION, initializeSchema, executeOperations, commitBatch,
  clearOperationalData, acknowledgeOutboxBatch, mutateMetaLease, snapshot,
  hasStore, hasIndex, assertDatabaseName, validateDomainRecord, inspectDeletePolicy
} from './sqlite-storage-engine.js?v=9.4.19-r63-hf63';
import {
  writeStage3GProbeRecord, readStage3GProbeRecord, STAGE3G_DATABASE
} from './sqlite-stage3g-probe-records.js?v=9.4.19-r63-hf63';
import {
  createSQLiteBrowserVfsAdapter, listSQLiteStorageBackends, diagnoseSQLiteOpfsAccess
} from './sqlite-browser-vfs-adapter.js?v=9.4.19-r63-hf63';
import {
  STAGE_B52_DATABASE, runStageB52StabilityProbe
} from './sqlite-stage-b52-stability-probe.js?v=9.4.19-r63-hf63';
import { createSQLiteImportPlan, SQLITE_IMPORT_STAGE_DATABASE } from './sqlite-json-import-core.js?v=9.4.19-r63-hf63';
import { importJsonBackupBatched } from './sqlite-json-merge-import.js?v=9.4.19-r63-hf63';

/*
 * Bakry ERP SQLite Dedicated Worker runtime — V9.4.19 R6.3 / production local SQLite 3.55.0.
 * OPFS SAH-pool is initialized only inside this Dedicated Worker because createSyncAccessHandle
 * is restricted to Dedicated Workers by the File System API. The page creates this worker directly; Web Locks serialize same-origin OPFS ownership.
 * Stage 5 receives only keyed digests and summaries from the page; raw IndexedDB record bodies never enter this worker.
 * Only the canonical clean local database is the production data source. Stage/probe databases remain isolated and cannot become the business-data provider.
 */
const WORKER_BUILD_VERSION = '9.4.19-r63';
const RUNTIME_VERSION = '3.55.0';
const CACHE_NAME = 'bakry-sqlite-runtime-3.55.0-r63';
const LOCAL_PACKAGE_BASE = new URL('../../vendor/sqlite-wasm/3.55.0/', self.location.href);
const ASSETS = Object.freeze({
  module: { file: 'sqlite3.mjs', localUrl: new URL('sqlite3.mjs', LOCAL_PACKAGE_BASE).href, size: 445629, gitBlobSha1: 'fd6861972da129f71e107e8bc6fcd511c6c5de93', mime: 'text/javascript' },
  wasm: { file: 'sqlite3.wasm', localUrl: new URL('sqlite3.wasm', LOCAL_PACKAGE_BASE).href, size: 909791, gitBlobSha1: '7406d6ea1a1d2bb7971905e2f1a3052c4324c7b5', mime: 'application/wasm' },
  proxy: { file: 'sqlite3-opfs-async-proxy.js', localUrl: new URL('sqlite3-opfs-async-proxy.js', LOCAL_PACKAGE_BASE).href, size: 24521, gitBlobSha1: '133d122e88245f274441fefd809b8e4fdc7f0ff7', mime: 'text/javascript' }
});

const CLEAN_DATABASE_NAME = 'bakry_erp_clean_local_v1.sqlite';
const IMPORT_STAGE_DATABASE = SQLITE_IMPORT_STAGE_DATABASE;
const STAGE_B5_PROBE_DATABASE = 'bakry_erp_stage_b5_core_probe.sqlite';
const STAGE_B5_MARKER_PREFIX = 'BAKRY_B5_PROBE:';
let operationalSchemaVersion = 0;
let legacyRestoreForeignKeyWarnings = 0;

let initializePromise = null;
let sqlite3Module = null;
let poolUtil = null;
let browserVfsAdapter = null;
let sahPoolInitializationError = null;
let activeStorageBackend = null;
let probeDb = null;
let operationalDb = null;
let operationalDatabaseName = null;
let lastExportStats = null;
let licenseDb = null;
let licenseDbBackend = null;
let licenseVerificationKeyPromise = null;
const LICENSE_DATABASE_NAME = 'bakry_local_licenses_v1.sqlite';
const LICENSE_SCHEMA_SHA256 = 'ef97cfb4fa75ffe5632cef619b5b2809d2c0135e83f0675ba0942b636dd0cf4e';
let runtimeObjectUrls = [];
let commandQueue = Promise.resolve();

function errorPayload(error) {
  return { name: error?.name || 'Error', message: String(error?.message || error || 'Unknown error'), ...(error?.details ? { details: error.details } : {}) };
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
    let local;
    try {
      local = await fetch(asset.localUrl, { cache: 'no-cache', credentials: 'same-origin' });
    } catch (error) {
      throw new Error(`تعذر قراءة ملف SQLite المحلي ${asset.file}. وضع التشغيل الحالي لا يسمح بتنزيل مكونات من الإنترنت. التفاصيل: ${error?.message || error}`);
    }
    if (local.status === 404) {
      throw new Error(`ملف محرك SQLite الرسمي ${asset.file} غير مضمن داخل المشروع. لن نحاول تنزيله من الإنترنت؛ أضف الملف الرسمي المطابق للبصمة والحجم المحددين في vendor/sqlite-wasm/3.55.0/README_REQUIRED_ASSETS_AR.md.`);
    }
    if (!local.ok || local.type === 'opaque') {
      throw new Error(`ملف SQLite المحلي ${asset.file} أعاد HTTP ${local.status}.`);
    }
    const bytes = await local.arrayBuffer();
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
        'X-Bakry-SQLite-Source': 'bundled-local',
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
      throw new Error('هذا المتصفح لا يوفر OPFS الآمن المطلوب لمحرك SQLite. تم إيقاف تشغيل قاعدة الأعمال دون الرجوع إلى IndexedDB أو أي محرك بديل.');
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

    // Verify all official runtime files first, then import the real same-origin module URL.
    // A Blob URL breaks import.meta.url-relative OPFS proxy loading in the official ES module.
    await Promise.all([readVerifiedAsset(ASSETS.module), readVerifiedAsset(ASSETS.wasm), readVerifiedAsset(ASSETS.proxy)]);
    const runtimeModule = await import(ASSETS.module.localUrl);
    const init = runtimeModule.default;
    if (typeof init !== 'function') throw new Error('ملف SQLite الرسمي لا يحتوي دالة التهيئة المتوقعة.');

    sqlite3Module = await init({
      locateFile(fileName) {
        return new URL(fileName, LOCAL_PACKAGE_BASE).href;
      }
    });
    if (String(sqlite3Module.version?.libVersion || '').split('.').slice(0, 3).join('.') !== '3.55.0') {
      throw new Error(`إصدار SQLite المحمل غير متوقع: ${sqlite3Module.version?.libVersion || 'غير معروف'}.`);
    }
    poolUtil = null;
    sahPoolInitializationError = null;
    const sahInstallAttempts = [];
    if (typeof sqlite3Module.installOpfsSAHPoolVfs === 'function') {
      try {
        poolUtil = await sqlite3Module.installOpfsSAHPoolVfs({ preserveOnInitFailure: true });
        sahInstallAttempts.push({ attempt: 1, ok: true });
      } catch (error) {
        sahPoolInitializationError = errorPayload(error);
        sahInstallAttempts.push({ attempt: 1, ok: false, error: sahPoolInitializationError });
        // SQLite 3.47+ documents a cached first-init failure on some browsers.
        // The official recovery switch explicitly retries that cached failure;
        // preserveOnInitFailure prevents the failed attempt from deleting OPFS data.
        await new Promise(resolve => setTimeout(resolve, 350));
        try {
          poolUtil = await sqlite3Module.installOpfsSAHPoolVfs({
            preserveOnInitFailure: true,
            forceReinitIfPreviouslyFailed: true
          });
          sahInstallAttempts.push({ attempt: 2, ok: true, forcedRetry: true });
          sahPoolInitializationError = null;
        } catch (retryError) {
          sahPoolInitializationError = errorPayload(retryError);
          sahInstallAttempts.push({ attempt: 2, ok: false, forcedRetry: true, error: sahPoolInitializationError });
        }
      }
    } else {
      sahPoolInitializationError = { name: 'NotSupportedError', message: 'SQLite WASM build does not expose OPFS SAH-pool.' };
      sahInstallAttempts.push({ attempt: 1, ok: false, error: sahPoolInitializationError });
    }

    // One additional same-engine retry handles transient OPFS startup races (for
    // example, the browser waking the origin-private filesystem after resume).
    // This never switches to a memory VFS and never clears/recreates OPFS files.
    if (!poolUtil && typeof sqlite3Module.installOpfsSAHPoolVfs === 'function') {
      await new Promise(resolve => setTimeout(resolve, 850));
      try {
        poolUtil = await sqlite3Module.installOpfsSAHPoolVfs({
          preserveOnInitFailure: true,
          forceReinitIfPreviouslyFailed: true
        });
        sahInstallAttempts.push({ attempt: 3, ok: true, forcedRetry: true, delayedRetry: true });
        sahPoolInitializationError = null;
      } catch (finalRetryError) {
        sahPoolInitializationError = errorPayload(finalRetryError);
        sahInstallAttempts.push({ attempt: 3, ok: false, forcedRetry: true, delayedRetry: true, error: sahPoolInitializationError });
      }
    }

    browserVfsAdapter = createSQLiteBrowserVfsAdapter(sqlite3Module, poolUtil, navigator.storage);
    const availableBackends = listSQLiteStorageBackends(sqlite3Module, poolUtil);
    if (!availableBackends.length) {
      const error = new Error('لم ينجح تهيئة أي موصل SQLite دائم عبر OPFS بعد إعادة المحاولة الآمنة. لم نستخدم تخزينًا مؤقتًا أو غير دائم، ولم نغيّر ملف قاعدة البيانات.');
      error.details = {
        availableBackends,
        sahPoolInitializationError,
        sahInstallAttempts,
        opfsProbe: await diagnoseSQLiteOpfsAccess(navigator.storage)
      };
      throw error;
    }
    return true;
  })().catch(error => {
    initializePromise = null;
    sqlite3Module = null;
    poolUtil = null;
    browserVfsAdapter = null;
    for (const url of runtimeObjectUrls) URL.revokeObjectURL(url);
    runtimeObjectUrls = [];
    throw error;
  });
  return initializePromise;
}


async function loadSchemaMigrations() {
  const manifestUrl = new URL(`../../database/sqlite/schema-migrations.json?v=${WORKER_BUILD_VERSION}`, self.location.href);
  const manifestResponse = await fetch(manifestUrl.href, { cache: 'no-cache', credentials: 'same-origin' });
  if (!manifestResponse.ok) throw new Error(`تعذر تحميل سجل ترحيلات SQLite. HTTP ${manifestResponse.status}.`);
  let manifest;
  try { manifest = await manifestResponse.json(); }
  catch (_) { throw new Error('سجل ترحيلات SQLite ليس JSON صالحًا.'); }
  if (!manifest || manifest.formatVersion !== 1 || !Array.isArray(manifest.migrations)) {
    throw new Error('تنسيق سجل ترحيلات SQLite غير مدعوم.');
  }
  const migrations = [...manifest.migrations].sort((a, b) => Number(a?.version) - Number(b?.version));
  const names = new Set();
  const files = new Set();
  let expectedVersion = 2;
  const loaded = [];
  for (const migration of migrations) {
    const version = Number(migration?.version);
    const name = String(migration?.name || '');
    const file = String(migration?.file || '');
    const expectedHash = String(migration?.sha256 || '').toLowerCase();
    if (!Number.isSafeInteger(version) || version !== expectedVersion ||
        !/^[a-z][a-z0-9-]{1,79}-v[0-9]+$/.test(name) || names.has(name) ||
        !/^schema-v[1-9][0-9]*\.sql$/.test(file) || files.has(file) || !/^[a-f0-9]{64}$/.test(expectedHash)) {
      throw new Error(`تعريف ترحيل SQLite غير صالح أو غير متسلسل عند الإصدار ${expectedVersion}.`);
    }
    names.add(name); files.add(file);
    const migrationUrl = new URL(`../../database/sqlite/${file}?v=${WORKER_BUILD_VERSION}`, self.location.href);
    const response = await fetch(migrationUrl.href, { cache: 'no-cache', credentials: 'same-origin' });
    if (!response.ok) throw new Error(`تعذر تحميل ترحيل SQLite ${file}. HTTP ${response.status}.`);
    const bytes = await response.arrayBuffer();
    const digest = toHex(await crypto.subtle.digest('SHA-256', bytes));
    if (digest !== expectedHash) throw new Error(`فشل التحقق من SHA-256 لترحيل SQLite ${file}. أوقفنا الترقية قبل تطبيقه.`);
    const sql = new TextDecoder().decode(bytes);
    if (!sql.trim()) throw new Error(`ملف ترحيل SQLite ${file} فارغ.`);
    loaded.push({ version, name, sql });
    expectedVersion += 1;
  }
  const latestVersion = Number(manifest.latestVersion);
  const actualLatest = loaded.length ? loaded.at(-1).version : 1;
  if (!Number.isSafeInteger(latestVersion) || latestVersion !== actualLatest) {
    throw new Error(`آخر إصدار في سجل ترحيلات SQLite (${manifest.latestVersion}) لا يطابق الترحيلات المتاحة (${actualLatest}).`);
  }
  return loaded;
}

async function openOperationalDatabase(databaseName) {
  const safeName = assertDatabaseName(databaseName);
  if (operationalDb && operationalDatabaseName === safeName) {
    return { opened: true, databaseName: safeName, alreadyOpen: true, engineVersion: SQLITE_ENGINE_VERSION, sqliteVersion: sqlite3Module.version.libVersion, schemaVersion: operationalSchemaVersion, storageBackend: activeStorageBackend, liveWritesEnabled: safeName === CLEAN_DATABASE_NAME, purpose: safeName === CLEAN_DATABASE_NAME ? 'production-local-business-database' : 'isolated-diagnostic-database' };
  }
  if (operationalDb && operationalDatabaseName !== safeName) {
    throw new Error('يوجد ملف SQLite تجريبي آخر مفتوح في العامل الحالي. أغلقه أولًا قبل فتح ملف آخر لمنع خلط بيانات المنشآت.');
  }
  await loadRuntime();
  if (probeDb) {
    try { probeDb.close(); } catch (_) {}
    probeDb = null;
  }
  const schemaUrl = new URL(`../../database/sqlite/schema-v1.sql?v=${WORKER_BUILD_VERSION}`, self.location.href);
  const schemaResponse = await fetch(schemaUrl.href, { cache: 'no-cache', credentials: 'same-origin' });
  if (!schemaResponse.ok) throw new Error(`تعذر تحميل مخطط SQLite الأساسي. HTTP ${schemaResponse.status}.`);
  const schemaSql = await schemaResponse.text();
  if (!schemaSql.includes('CREATE TABLE IF NOT EXISTS customers') || !schemaSql.includes('CREATE TABLE IF NOT EXISTS bakry_cloud_outbox')) {
    throw new Error('مخطط SQLite الأساسي غير مكتمل.');
  }
  const migrations = await loadSchemaMigrations();
  let openedHandle;
  try {
    openedHandle = await browserVfsAdapter.openDatabase(safeName, { allowFirstUseFallback: safeName === CLEAN_DATABASE_NAME || safeName === STAGE_B5_PROBE_DATABASE || safeName === IMPORT_STAGE_DATABASE });
  } catch (error) {
    const opfsProbe = await diagnoseSQLiteOpfsAccess(navigator.storage);
    error.details = { ...(error.details || {}), opfsProbe, sahPoolInitializationError };
    throw error;
  }
  const db = openedHandle.db;
  try {
    const schemaResult = initializeSchema(db, schemaSql, migrations);
    operationalSchemaVersion = schemaResult.schemaVersion;
    legacyRestoreForeignKeyWarnings = Number(schemaResult.foreignKeyViolations || 0);
    if (schemaResult.foreignKeyViolations > 0) {
      // Preserve all historic rows when the source contains dangling references.
      // App-level relationship and deletion policies remain active.
      db.exec({ sql: 'PRAGMA foreign_keys=OFF;' });
    } else {
      db.exec({ sql: 'PRAGMA foreign_keys=ON;' });
    }
    operationalDb = db;
    operationalDatabaseName = safeName;
    activeStorageBackend = openedHandle.backend;
    return {
      opened: true, databaseName: safeName, engineVersion: SQLITE_ENGINE_VERSION,
      sqliteVersion: sqlite3Module.version.libVersion, ...schemaResult,
      storageBackend: openedHandle.backend,
      storageBackendProfileLocked: openedHandle.profileLocked,
      storageBackendFallbackUsed: openedHandle.fallbackUsed,
      storageBackendAttempts: openedHandle.attempts,
      availableStorageBackends: openedHandle.availableBackends,
      liveWritesEnabled: safeName === CLEAN_DATABASE_NAME, purpose: safeName === CLEAN_DATABASE_NAME ? 'production-local-business-database' : (safeName === IMPORT_STAGE_DATABASE ? 'isolated-json-import-shadow' : 'isolated-local-diagnostic-probe'), indexedDbTouched: false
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
  try { operationalDb.close(); } finally { operationalDb = null; operationalDatabaseName = null; operationalSchemaVersion = 0; activeStorageBackend = null; }
  return { closed: true, databaseName: safeName };
}

function licenseSqlRows(db, sql, bind = []) {
  const rows = [];
  db.exec({ sql, bind, rowMode: 'object', resultRows: rows });
  return rows;
}
function licenseSqlOne(db, sql, bind = []) { return licenseSqlRows(db, sql, bind)[0] || null; }
function assertInstallationId(value) {
  const id = String(value || '').toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    throw new TypeError('Installation ID غير صحيح لقاعدة التراخيص.');
  }
  return id;
}
function assertLicensePlan(value) {
  const plan = String(value || '');
  if (!['permanent','annual','semiannual','quarterly','custom'].includes(plan)) throw new TypeError('نوع الاشتراك غير مسموح.');
  return plan;
}
async function openLicenseDatabase(installationId) {
  const id = assertInstallationId(installationId);
  await loadRuntime();
  if (licenseDb) {
    const current = licenseSqlOne(licenseDb, 'SELECT installation_id FROM license_runtime_state WHERE singleton=1');
    if (current && current.installation_id !== id) throw new Error('Installation ID لا يطابق قاعدة التراخيص الموجودة على هذا الجهاز.');
    if (!current) throw new Error('سجل هوية قاعدة التراخيص غير مكتمل؛ أوقفنا التفعيل للحماية.');
    return { opened: true, alreadyOpen: true, databaseName: LICENSE_DATABASE_NAME, storageBackend: licenseDbBackend, purpose: 'local-license-only', schemaVersion: 1, liveBusinessWritesEnabled: false };
  }
  const schemaUrl = new URL(`../../database/sqlite/license-schema-v1.sql?v=${WORKER_BUILD_VERSION}`, self.location.href);
  const response = await fetch(schemaUrl.href, { cache: 'no-cache', credentials: 'same-origin' });
  if (!response.ok) throw new Error(`تعذر تحميل مخطط قاعدة التراخيص SQLite. HTTP ${response.status}.`);
  const schemaBytes = await response.arrayBuffer();
  const digest = toHex(await crypto.subtle.digest('SHA-256', schemaBytes));
  if (digest !== LICENSE_SCHEMA_SHA256) throw new Error('فشل التحقق من بصمة مخطط قاعدة التراخيص SQLite؛ لم يتم فتح قاعدة البيانات.');
  const schemaSql = new TextDecoder().decode(schemaBytes);
  const openedHandle = await browserVfsAdapter.openDatabase(LICENSE_DATABASE_NAME);
  if (!['opfs-sahpool','opfs-wl','opfs'].includes(openedHandle.backend)) {
    try { openedHandle.db.close(); } catch (_) {}
    throw new Error('قاعدة التراخيص تحتاج إلى OPFS دائم؛ لم نستخدم أي تخزين مؤقت أو غير دائم.');
  }
  const db = openedHandle.db;
  try {
    db.exec({ sql: 'PRAGMA foreign_keys=ON;' });
    const userVersion = Number(licenseSqlOne(db, 'PRAGMA user_version')?.user_version || 0);
    if (userVersion > 1) throw new Error(`قاعدة التراخيص بإصدار أحدث (${userVersion}) من هذا البرنامج؛ لم يتم خفضها.`);
    db.exec({ sql: schemaSql });
    if (userVersion < 1) db.exec({ sql: 'PRAGMA user_version=1;' });
    const state = licenseSqlOne(db, 'SELECT installation_id FROM license_runtime_state WHERE singleton=1');
    if (state && state.installation_id !== id) throw new Error('Installation ID لا يطابق قاعدة التراخيص الموجودة. لم يتم تغيير السجل.');
    if (!state) {
      db.exec({ sql: `INSERT INTO license_runtime_state(singleton,installation_id,active_license_id,last_seen_utc,last_seen_hmac,updated_at)
        VALUES(1,?,NULL,NULL,NULL,?);`, bind: [id, new Date().toISOString()] });
    }
    const integrity = licenseSqlOne(db, 'PRAGMA integrity_check')?.integrity_check;
    if (integrity !== 'ok') throw new Error(`فشل فحص سلامة قاعدة التراخيص: ${integrity || 'unknown'}.`);
    licenseDb = db;
    licenseDbBackend = openedHandle.backend;
    return {
      opened: true, databaseName: LICENSE_DATABASE_NAME, storageBackend: openedHandle.backend,
      storageBackendProfileLocked: openedHandle.profileLocked === true, schemaVersion: 1,
      sqliteVersion: sqlite3Module.version.libVersion, integrityCheck: integrity,
      purpose: 'local-license-only', businessDataTouched: false, indexedDbBusinessDataTouched: false,
      liveBusinessWritesEnabled: false
    };
  } catch (error) {
    try { db.close(); } catch (_) {}
    throw error;
  }
}
function requireLicenseDatabase(installationId) {
  if (!licenseDb) throw new Error('قاعدة التراخيص SQLite غير مفتوحة.');
  const id = assertInstallationId(installationId);
  const state = licenseSqlOne(licenseDb, 'SELECT * FROM license_runtime_state WHERE singleton=1');
  if (!state || state.installation_id !== id) throw new Error('هوية الجهاز لا تطابق قاعدة التراخيص.');
  return { db: licenseDb, state };
}
function readLicenseState({ installationId }) {
  const { db, state } = requireLicenseDatabase(installationId);
  const current = state.active_license_id ? licenseSqlOne(db,
    `SELECT license_id AS licenseId, installation_id AS installationId, token, token_fingerprint AS tokenFingerprint,
      plan, plan_label AS planLabel, issued_at AS issuedAt, expires_at AS expiresAt,
      activated_at AS activatedAt, customer_name AS customerName, issuer_key_id AS issuerKeyId
     FROM license_activations WHERE license_id=?`, [state.active_license_id]) : null;
  return {
    databaseName: LICENSE_DATABASE_NAME,
    state: {
      installationId: state.installation_id,
      activeLicenseId: state.active_license_id,
      lastSeenUtc: state.last_seen_utc,
      lastSeenHmac: state.last_seen_hmac,
      updatedAt: state.updated_at
    },
    current
  };
}
const LICENSE_PUBLIC_KEY_SPKI_B64 = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEmtqcYgRviY5AQDO32qshyoUVdjpD/u/hbMuxigINQCIFOeCxPS3jMdxwYuq2KD3/EuXjyPk4h6Ckq8MIo5kr2w==';
function licenseDecodeBase64Url(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
async function verifyLicenseTokenInWorker(token) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'BKRY1' || parts[1].length > 8192 || parts[2].length > 256) {
    throw new TypeError('صيغة كود الترخيص غير صحيحة داخل طبقة SQLite.');
  }
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(licenseDecodeBase64Url(parts[1]))); }
  catch (_) { throw new TypeError('بيانات كود الترخيص غير قابلة للقراءة داخل طبقة SQLite.'); }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const issued = Date.parse(payload.issuedAt || '');
  const expiry = payload.expiresAt === null ? null : Date.parse(payload.expiresAt || '');
  if (payload.app !== 'bakry-erp-local' || payload.version !== 1 || !uuid.test(String(payload.licenseId || ''))
    || !uuid.test(String(payload.installationId || '')) || !['permanent','annual','semiannual','quarterly','custom'].includes(payload.plan)
    || !Number.isFinite(issued) || (payload.expiresAt !== null && (!Number.isFinite(expiry) || expiry <= issued))
    || (payload.plan === 'permanent' && payload.expiresAt !== null) || (payload.plan !== 'permanent' && payload.expiresAt === null)) {
    throw new TypeError('حقول كود الترخيص أو مدته غير صالحة داخل طبقة SQLite.');
  }
  if (!licenseVerificationKeyPromise) {
    const spki = Uint8Array.from(atob(LICENSE_PUBLIC_KEY_SPKI_B64), char => char.charCodeAt(0));
    licenseVerificationKeyPromise = crypto.subtle.importKey('spki', spki, { name:'ECDSA', namedCurve:'P-256' }, false, ['verify']);
  }
  const valid = await crypto.subtle.verify({ name:'ECDSA', hash:'SHA-256' }, await licenseVerificationKeyPromise,
    licenseDecodeBase64Url(parts[2]), new TextEncoder().encode(parts[1]));
  if (!valid) throw new Error('رفضت طبقة SQLite كوداً لا يحمل توقيع Bakry موثوقاً.');
  const fingerprint = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token).trim())));
  return { payload, fingerprint };
}

async function activateLocalLicense(record) {
  if (!record || typeof record !== 'object') throw new TypeError('سجل الترخيص غير صالح.');
  const { db, state } = requireLicenseDatabase(record.installationId);
  const installationId = assertInstallationId(record.installationId);
  const token = String(record.token || '').trim();
  const verified = await verifyLicenseTokenInWorker(token);
  const payload = verified.payload;
  const licenseId = String(payload.licenseId || '').toLowerCase();
  const plan = assertLicensePlan(payload.plan);
  const planLabel = String(payload.planLabel || plan).slice(0,120);
  const issuedAt = new Date(payload.issuedAt || '').toISOString();
  const expiresAt = payload.expiresAt == null ? null : new Date(payload.expiresAt).toISOString();
  const activatedAt = new Date(record.activatedAt || new Date().toISOString()).toISOString();
  const customerName = String(payload.customerName || '').slice(0,160);
  const fingerprint = verified.fingerprint;
  if (payload.installationId !== installationId) throw new Error('هذا الترخيص صادر لجهاز مختلف؛ رفضت قاعدة SQLite تسجيله.');
  if (String(record.licenseId || '').toLowerCase() !== licenseId || String(record.plan || '') !== plan
    || String(record.issuedAt || '') !== payload.issuedAt || (record.expiresAt || null) !== (payload.expiresAt || null)
    || String(record.tokenFingerprint || '').toLowerCase() !== fingerprint) {
    throw new Error('بيانات التفعيل المرسلة لا تطابق ادعاءات الكود الموقّع.');
  }
  if (Date.parse(issuedAt) > Date.now() + 24 * 60 * 60 * 1000 || (expiresAt && Date.parse(expiresAt) <= Date.now())) {
    throw new Error('كود الترخيص لم يعد صالحاً للإصدار أو التفعيل في الوقت الحالي.');
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(licenseId)) throw new TypeError('License ID غير صحيح.');
  if (!token.startsWith('BKRY1.') || token.length > 12000) throw new TypeError('صيغة كود الترخيص غير مقبولة في SQLite.');
  if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new TypeError('بصمة كود الترخيص غير صحيحة.');
  if (plan === 'permanent' && expiresAt !== null) throw new TypeError('الترخيص الدائم لا يجب أن يحتوي تاريخ انتهاء.');
  if (plan !== 'permanent' && (!expiresAt || Date.parse(expiresAt) <= Date.parse(issuedAt))) throw new TypeError('تاريخ انتهاء الترخيص غير صالح.');
  const calculatedFingerprint = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  if (calculatedFingerprint !== fingerprint) throw new Error('بصمة الكود لا تطابق محتوى الترخيص.');
  const duplicate = licenseSqlOne(db, 'SELECT license_id FROM license_activations WHERE license_id=? OR token_fingerprint=?', [licenseId, fingerprint]);
  if (duplicate) throw new Error('هذا الترخيص مسجل بالفعل في قاعدة SQLite؛ تم منع تكراره.');
  db.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    db.exec({
      sql: `INSERT INTO license_activations(license_id,installation_id,token,token_fingerprint,plan,plan_label,issued_at,expires_at,activated_at,customer_name,issuer_key_id,source)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?);`,
      bind: [licenseId, installationId, token, fingerprint, plan, planLabel, issuedAt, expiresAt, activatedAt, customerName, String(record.issuerKeyId || 'bakry-issuer-p256-v1'), 'signed-license-code']
    });
    db.exec({
      sql: `INSERT INTO license_activation_history(license_id,installation_id,token_fingerprint,plan,issued_at,expires_at,activated_at,status)
        VALUES(?,?,?,?,?,?,?,?);`,
      bind: [licenseId, installationId, fingerprint, plan, issuedAt, expiresAt, activatedAt, state.active_license_id ? 'renewed' : 'accepted']
    });
    db.exec({
      sql: `UPDATE license_runtime_state SET active_license_id=?, last_seen_utc=NULL, last_seen_hmac=NULL, updated_at=? WHERE singleton=1 AND installation_id=?;`,
      bind: [licenseId, new Date().toISOString(), installationId]
    });
    db.exec({ sql: 'COMMIT;' });
  } catch (error) {
    try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {}
    throw error;
  }
  return { saved: true, licenseId, installationId, databaseName: LICENSE_DATABASE_NAME };
}
function touchLicenseClock(data) {
  if (!data || typeof data !== 'object') throw new TypeError('بيانات ساعة الترخيص غير صالحة.');
  const { db, state } = requireLicenseDatabase(data.installationId);
  const licenseId = String(data.licenseId || '').toLowerCase();
  const current = licenseSqlOne(db, 'SELECT license_id FROM license_activations WHERE license_id=?', [licenseId]);
  if (!current || state.active_license_id !== licenseId) throw new Error('لا يمكن تحديث وقت تشغيل ترخيص غير نشط.');
  const incomingDate = new Date(data.lastSeenUtc || '');
  if (!Number.isFinite(incomingDate.getTime())) throw new TypeError('تاريخ آخر استخدام غير صالح.');
  const incoming = incomingDate.toISOString();
  if (!/^[a-f0-9]{64}$/i.test(String(data.lastSeenHmac || ''))) throw new TypeError('بصمة وقت التشغيل غير صالحة.');
  const prior = state.last_seen_utc ? Date.parse(state.last_seen_utc) : 0;
  if (prior && incomingDate.getTime() + 5 * 60 * 1000 < prior) {
    return { clockRollback: true, lastSeenUtc: state.last_seen_utc, lastSeenHmac: state.last_seen_hmac };
  }
  if (!prior || incomingDate.getTime() > prior) {
    db.exec({
      sql: 'UPDATE license_runtime_state SET last_seen_utc=?,last_seen_hmac=?,updated_at=? WHERE singleton=1 AND installation_id=? AND active_license_id=?;',
      bind: [incoming, String(data.lastSeenHmac).toLowerCase(), new Date().toISOString(), data.installationId, licenseId]
    });
    return { clockRollback: false, updated: true, lastSeenUtc: incoming, lastSeenHmac: String(data.lastSeenHmac).toLowerCase() };
  }
  return { clockRollback: false, updated: false, lastSeenUtc: state.last_seen_utc, lastSeenHmac: state.last_seen_hmac };
}
function inspectLicenseDatabase({ installationId }) {
  const { db, state } = requireLicenseDatabase(installationId);
  const integrity = licenseSqlOne(db, 'PRAGMA integrity_check')?.integrity_check || null;
  const activationCount = Number(licenseSqlOne(db, 'SELECT COUNT(*) AS count FROM license_activations')?.count || 0);
  const historyCount = Number(licenseSqlOne(db, 'SELECT COUNT(*) AS count FROM license_activation_history')?.count || 0);
  return { databaseName: LICENSE_DATABASE_NAME, integrityCheck: integrity, integrityPassed: integrity === 'ok', activationCount, historyCount,
    installationId: state.installation_id, activeLicenseId: state.active_license_id, persistent: licenseDbBackend !== 'memory',
    businessDataTouched: false, liveBusinessWritesEnabled: false };
}
function closeLicenseDatabase() {
  if (!licenseDb) return { closed: false, alreadyClosed: true };
  try { licenseDb.close(); } finally { licenseDb = null; licenseDbBackend = null; }
  return { closed: true, databaseName: LICENSE_DATABASE_NAME };
}

// License operations are atomic at the Worker command-queue level. Previously the
// page issued open/read/close as three messages; requests from two tabs could interleave
// (Tab A open, Tab B open, Tab A close, Tab B read) and falsely report a missing license.
async function withAtomicLicenseDatabase(installationId, operation) {
  await openLicenseDatabase(installationId);
  try {
    return await operation();
  } finally {
    closeLicenseDatabase();
  }
}

function inspectCleanDatabase() {
  if (operationalDatabaseName !== CLEAN_DATABASE_NAME || !operationalDb) {
    throw new Error('قاعدة SQLite النظيفة غير مفتوحة في هذا العامل.');
  }
  const storeRows = [];
  operationalDb.exec({ sql: "SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active' ORDER BY store_name;", rowMode: 'object', resultRows: storeRows });
  const registeredStores = storeRows.map(row => String(row.store_name));
  const counts = {};
  for (const table of registeredStores) {
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(table)) throw new Error(`اسم مخزن غير آمن في سجل SQLite: ${table}`);
    const rows = [];
    operationalDb.exec({ sql: `SELECT COUNT(*) AS count FROM ${table};`, rowMode: 'object', resultRows: rows });
    counts[table] = Number(rows[0]?.count || 0);
  }
  const integrityRows = [];
  operationalDb.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: integrityRows });
  const integrityCheck = integrityRows[0]?.integrity_check || Object.values(integrityRows[0] || {})[0] || null;
  const totalOperationalRows = Object.values(counts).reduce((sum, value) => sum + value, 0);
  return {
    databaseName: CLEAN_DATABASE_NAME,
    schemaVersion: operationalSchemaVersion,
    operationalStoreCount: registeredStores.length,
    storeCounts: counts,
    totalOperationalRows,
    clean: totalOperationalRows === 0,
    integrityCheck,
    integrityPassed: integrityCheck === 'ok',
    sourceDatabaseCopied: false,
    indexedDbTouched: false,
    liveWritesEnabled: true,
    role: 'production-local-sqlite-business-database'
  };
}

async function inspectRuntime() {
  const base = {
    runtimeVersion: RUNTIME_VERSION,
    engineLoaded: Boolean(sqlite3Module),
    persistentStorage: Boolean(navigator.storage?.getDirectory),
    dedicatedWorkerOwner: true,
    workerType: 'DedicatedWorker',
    opfsSyncAccessHandle: typeof FileSystemFileHandle !== 'undefined' && typeof FileSystemFileHandle.prototype?.createSyncAccessHandle === 'function',
    liveWritesEnabled: operationalDatabaseName === CLEAN_DATABASE_NAME,
    businessDatabaseOpened: operationalDatabaseName === CLEAN_DATABASE_NAME,
    isolatedDatabaseOpened: Boolean(operationalDb),
    isolatedDatabaseName: operationalDatabaseName,
    sourceEngine: operationalDatabaseName === CLEAN_DATABASE_NAME ? 'SQLite WASM/OPFS' : 'SQLite diagnostic',
    availableStorageBackends: browserVfsAdapter?.availableBackends || [],
    activeStorageBackend,
    sahPoolInitializationError
  };
  if (!sqlite3Module) return { ...base, status: 'not-loaded' };
  return {
    ...base,
    status: 'ready',
    sqliteVersion: sqlite3Module.version.libVersion,
    sahpoolAvailable: Boolean(sqlite3Module.capi?.sqlite3_vfs_find('opfs-sahpool')),
    opfsAvailable: typeof sqlite3Module.oo1?.OpfsDb === 'function',
    opfsWebLocksAvailable: typeof sqlite3Module.oo1?.OpfsWlDb === 'function',
    availableStorageBackends: browserVfsAdapter?.availableBackends || [],
    activeStorageBackend,
    selectedStorageProfile: await browserVfsAdapter?.readProfile?.() || null,
    sahPoolInitializationError
  };
}

async function runSmokeTest() {
  if (operationalDb) throw new Error('أغلق قاعدة الاختبار المعزولة قبل تشغيل Probe منفصل.');
  await loadRuntime();
  if (probeDb) {
    try { probeDb.close(); } catch (_) {}
    probeDb = null;
  }
  const openedProbe = await browserVfsAdapter.openDatabase('bakry_erp_runtime_probe.sqlite', { allowFirstUseFallback: true });
  probeDb = openedProbe.db;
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
    vfs: openedProbe.backend,
    probeDatabase: 'bakry_erp_runtime_probe.sqlite',
    storageBackend: openedProbe.backend,
    storageBackendAttempts: openedProbe.attempts,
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



const STAGE5_SHADOW_DATABASE = 'bakry_erp_stage5_shadow_probe.sqlite';
const STAGE5_OPERATIONAL_STORES = new Set([
  'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales',
  'installments', 'transactions', 'supplier_dues', 'audit_logs', 'branches',
  'defaults', 'traffic', 'notifications', 'collection_notes', 'outgoing_records', 'cases_records'
]);
const STAGE5_HASH_PATTERN = /^[a-f0-9]{64}$/;

function assertStage5Database(databaseName) {
  if (databaseName !== STAGE5_SHADOW_DATABASE) {
    const error = new Error('سجلات Stage 5 مسموح بها داخل ملف Shadow التجريبي المعزول فقط.');
    error.name = 'SecurityError';
    throw error;
  }
  return requireOperationalDatabase(databaseName);
}

function stage5ValidateRunId(runId) {
  if (typeof runId !== 'string' || !/^[a-f0-9-]{32,36}$/i.test(runId)) {
    throw new TypeError('معرّف تشغيل Stage 5 غير صالح.');
  }
}

function stage5CreateTables(db) {
  db.exec({ sql: `
    CREATE TABLE IF NOT EXISTS bakry_stage5_shadow_runs (
      run_id TEXT PRIMARY KEY NOT NULL,
      release TEXT NOT NULL,
      source_label TEXT NOT NULL,
      source_version INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      source_count INTEGER NOT NULL,
      summary_hmac TEXT NOT NULL CHECK (length(summary_hmac) = 64),
      store_count INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bakry_stage5_shadow_stores (
      run_id TEXT NOT NULL,
      store_name TEXT NOT NULL,
      record_count INTEGER NOT NULL,
      root_hmac TEXT NOT NULL CHECK (length(root_hmac) = 64),
      relationship_checks INTEGER NOT NULL,
      dangling_relationships INTEGER NOT NULL,
      numeric_metric_count INTEGER NOT NULL,
      numeric_summary_hmac TEXT NOT NULL CHECK (length(numeric_summary_hmac) = 64),
      PRIMARY KEY (run_id, store_name),
      FOREIGN KEY (run_id) REFERENCES bakry_stage5_shadow_runs(run_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS bakry_stage5_shadow_records (
      run_id TEXT NOT NULL,
      store_name TEXT NOT NULL,
      record_key_hmac TEXT NOT NULL CHECK (length(record_key_hmac) = 64),
      record_hmac TEXT NOT NULL CHECK (length(record_hmac) = 64),
      relationship_hmac TEXT NOT NULL CHECK (length(relationship_hmac) = 64),
      numeric_hmac TEXT NOT NULL CHECK (length(numeric_hmac) = 64),
      PRIMARY KEY (run_id, store_name, record_key_hmac),
      FOREIGN KEY (run_id) REFERENCES bakry_stage5_shadow_runs(run_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS bakry_stage5_shadow_records_by_store
      ON bakry_stage5_shadow_records(run_id, store_name);
  ` });
}

function stage5ShadowStart(db, summary) {
  if (!summary || typeof summary !== 'object') throw new TypeError('ملخص تشغيل Stage 5 غير صالح.');
  stage5ValidateRunId(summary.runId);
  if (summary.release !== 'V9.3.67' || typeof summary.sourceLabel !== 'string'
    || !Number.isInteger(summary.sourceVersion) || !Number.isInteger(summary.sourceCount)
    || !STAGE5_HASH_PATTERN.test(String(summary.summaryHmac || ''))
    || !Array.isArray(summary.stores) || summary.stores.length !== STAGE5_OPERATIONAL_STORES.size) {
    throw new TypeError('بيانات ملخص Stage 5 لا تطابق عقد الإصدار الحالي.');
  }
  const seenStores = new Set();
  for (const item of summary.stores) {
    if (!item || !STAGE5_OPERATIONAL_STORES.has(item.storeName) || seenStores.has(item.storeName)
      || !Number.isInteger(item.recordCount) || item.recordCount < 0
      || !Number.isInteger(item.relationshipChecks) || item.relationshipChecks < 0
      || !Number.isInteger(item.danglingRelationships) || item.danglingRelationships < 0
      || !Number.isInteger(item.numericMetricCount) || item.numericMetricCount < 0
      || !STAGE5_HASH_PATTERN.test(String(item.rootHmac || ''))
      || !STAGE5_HASH_PATTERN.test(String(item.numericSummaryHmac || ''))) {
      throw new TypeError('أحد ملخصات مخازن Stage 5 غير صالح.');
    }
    seenStores.add(item.storeName);
  }
  const summaryCount = summary.stores.reduce((total, item) => total + item.recordCount, 0);
  if (summaryCount !== summary.sourceCount) throw new Error('مجموع أعداد Stage 5 لا يطابق العدد الكلي للمصدر.');
  stage5CreateTables(db);
  db.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    // This DELETE is strictly limited to prior hash manifests in the isolated Stage 5 probe database.
    db.exec({ sql: 'DELETE FROM bakry_stage5_shadow_records;' });
    db.exec({ sql: 'DELETE FROM bakry_stage5_shadow_stores;' });
    db.exec({ sql: 'DELETE FROM bakry_stage5_shadow_runs;' });
    db.exec({
      sql: `INSERT INTO bakry_stage5_shadow_runs
        (run_id, release, source_label, source_version, created_at, source_count, summary_hmac, store_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      bind: [summary.runId, summary.release, summary.sourceLabel, summary.sourceVersion,
        String(summary.createdAt || new Date().toISOString()), summary.sourceCount, summary.summaryHmac, summary.stores.length]
    });
    for (const item of summary.stores) {
      db.exec({
        sql: `INSERT INTO bakry_stage5_shadow_stores
          (run_id, store_name, record_count, root_hmac, relationship_checks,
           dangling_relationships, numeric_metric_count, numeric_summary_hmac)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        bind: [summary.runId, item.storeName, item.recordCount, item.rootHmac,
          item.relationshipChecks, item.danglingRelationships, item.numericMetricCount, item.numericSummaryHmac]
      });
    }
    db.exec({ sql: 'COMMIT;' });
  } catch (error) {
    try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {}
    throw error;
  }
  return { started: true, runId: summary.runId, storeCount: summary.stores.length, sourceCount: summary.sourceCount, rawRecordBodiesPersisted: false };
}

function stage5ShadowWriteBatch(db, runId, rows) {
  stage5ValidateRunId(runId);
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 250) throw new TypeError('دفعة بصمات Stage 5 يجب أن تحتوي من سجل واحد إلى 250 سجلًا.');
  db.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    for (const row of rows) {
      if (!row || !STAGE5_OPERATIONAL_STORES.has(row.storeName)
        || !STAGE5_HASH_PATTERN.test(String(row.recordKeyHmac || ''))
        || !STAGE5_HASH_PATTERN.test(String(row.recordHmac || ''))
        || !STAGE5_HASH_PATTERN.test(String(row.relationshipHmac || ''))
        || !STAGE5_HASH_PATTERN.test(String(row.numericHmac || ''))) {
        throw new TypeError('رفضنا صف بصمة Stage 5 غير صالح أو يحتوي على قيمة خارج عقد HMAC.');
      }
      db.exec({
        sql: `INSERT INTO bakry_stage5_shadow_records
          (run_id, store_name, record_key_hmac, record_hmac, relationship_hmac, numeric_hmac)
          VALUES (?, ?, ?, ?, ?, ?);`,
        bind: [runId, row.storeName, row.recordKeyHmac, row.recordHmac, row.relationshipHmac, row.numericHmac]
      });
    }
    db.exec({ sql: 'COMMIT;' });
  } catch (error) {
    try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {}
    throw error;
  }
  return { written: rows.length, rawRecordBodiesPersisted: false };
}

function stage5ShadowReadback(db, runId) {
  stage5ValidateRunId(runId);
  const runRows = [];
  db.exec({
    sql: `SELECT run_id, release, source_label, source_version, created_at, source_count, summary_hmac, store_count
          FROM bakry_stage5_shadow_runs WHERE run_id = ? LIMIT 1;`,
    bind: [runId], rowMode: 'object', resultRows: runRows
  });
  if (!runRows.length) throw new Error('لم يتم العثور على تشغيل Stage 5 داخل قاعدة Shadow المعزولة.');
  const storeRows = [];
  db.exec({
    sql: `SELECT store_name AS storeName, record_count AS recordCount, root_hmac AS rootHmac,
          relationship_checks AS relationshipChecks, dangling_relationships AS danglingRelationships,
          numeric_metric_count AS numericMetricCount, numeric_summary_hmac AS numericSummaryHmac
          FROM bakry_stage5_shadow_stores WHERE run_id = ? ORDER BY store_name;`,
    bind: [runId], rowMode: 'object', resultRows: storeRows
  });
  const recordRows = [];
  db.exec({
    sql: `SELECT store_name AS storeName, record_key_hmac AS recordKeyHmac,
          record_hmac AS recordHmac, relationship_hmac AS relationshipHmac, numeric_hmac AS numericHmac
          FROM bakry_stage5_shadow_records WHERE run_id = ? ORDER BY store_name, record_key_hmac;`,
    bind: [runId], rowMode: 'object', resultRows: recordRows
  });
  const integrityRows = [];
  db.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: integrityRows });
  const integrityCheck = integrityRows[0]?.integrity_check || Object.values(integrityRows[0] || {})[0] || null;
  const row = runRows[0];
  return {
    runId: row.run_id, release: row.release, sourceLabel: row.source_label,
    sourceVersion: Number(row.source_version), sourceCount: Number(row.source_count),
    summaryHmac: row.summary_hmac, storeCount: storeRows.length,
    recordCount: recordRows.length, stores: storeRows, records: recordRows,
    integrityCheck, integrityPassed: integrityCheck === 'ok',
    rawRecordBodiesPersisted: false, liveWritesEnabled: false, businessDatabase: false
  };
}


// Persistent Stage 5B manifest/checkpoint format marker; not the app build version.
const STAGE5B_PROTOCOL_RELEASE = 'V9.3.68';
const STAGE5B_HASH_PATTERN = /^[a-f0-9]{64}$/;

function stage5bCreateTables(db) {
  db.exec({ sql: `
    CREATE TABLE IF NOT EXISTS bakry_stage5b_runs (
      run_id TEXT PRIMARY KEY NOT NULL,
      release TEXT NOT NULL,
      source_label TEXT NOT NULL,
      source_version INTEGER NOT NULL,
      source_count INTEGER NOT NULL,
      source_signature TEXT NOT NULL CHECK(length(source_signature)=64),
      created_at TEXT NOT NULL,
      summary_hmac TEXT,
      store_count INTEGER NOT NULL,
      status TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bakry_stage5b_stores (
      run_id TEXT NOT NULL,
      store_name TEXT NOT NULL,
      record_count INTEGER NOT NULL,
      root_hmac TEXT NOT NULL CHECK(length(root_hmac)=64),
      relationship_checks INTEGER NOT NULL,
      dangling_relationships INTEGER NOT NULL,
      numeric_metric_count INTEGER NOT NULL,
      numeric_summary_hmac TEXT NOT NULL CHECK(length(numeric_summary_hmac)=64),
      key_index_hmac TEXT NOT NULL CHECK(length(key_index_hmac)=64),
      PRIMARY KEY(run_id, store_name),
      FOREIGN KEY(run_id) REFERENCES bakry_stage5b_runs(run_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS bakry_stage5b_records (
      run_id TEXT NOT NULL,
      store_name TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      record_key_hmac TEXT NOT NULL CHECK(length(record_key_hmac)=64),
      record_hmac TEXT NOT NULL CHECK(length(record_hmac)=64),
      relationship_hmac TEXT NOT NULL CHECK(length(relationship_hmac)=64),
      numeric_hmac TEXT NOT NULL CHECK(length(numeric_hmac)=64),
      content_hmac TEXT NOT NULL CHECK(length(content_hmac)=64),
      PRIMARY KEY(run_id, store_name, ordinal),
      UNIQUE(run_id, store_name, record_key_hmac),
      FOREIGN KEY(run_id) REFERENCES bakry_stage5b_runs(run_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS bakry_stage5b_records_store_order
      ON bakry_stage5b_records(run_id, store_name, ordinal);
    CREATE TABLE IF NOT EXISTS bakry_stage5b_fingerprints (
      run_id TEXT NOT NULL,
      store_name TEXT NOT NULL,
      content_hmac TEXT NOT NULL CHECK(length(content_hmac)=64),
      first_ordinal INTEGER NOT NULL,
      occurrence_count INTEGER NOT NULL,
      PRIMARY KEY(run_id, store_name, content_hmac),
      FOREIGN KEY(run_id) REFERENCES bakry_stage5b_runs(run_id) ON DELETE CASCADE
    );
  ` });
}

function stage5bValidateRunId(runId) {
  if (typeof runId !== 'string' || !/^[a-f0-9-]{32,36}$/i.test(runId)) throw new TypeError('معرّف تشغيل Stage 5B غير صالح.');
}

function stage5bShadowBegin(db, payload) {
  const { runId, release, sourceLabel, sourceVersion, sourceCount, sourceSignature, createdAt, resume, resumePhase } = payload || {};
  stage5bValidateRunId(runId);
  if (release !== STAGE5B_PROTOCOL_RELEASE || typeof sourceLabel !== 'string' || !Number.isInteger(sourceVersion)
    || !Number.isInteger(sourceCount) || sourceCount < 0 || !STAGE5B_HASH_PATTERN.test(String(sourceSignature || ''))) {
    throw new TypeError('بيانات بداية Stage 5B لا تطابق عقد الإصدار.');
  }
  stage5bCreateTables(db);
  if (resume) {
    const rows = [];
    db.exec({ sql: `SELECT run_id, release, source_label, source_version, source_count, source_signature, status
      FROM bakry_stage5b_runs WHERE run_id=? LIMIT 1;`, bind: [runId], rowMode: 'object', resultRows: rows });
    const row = rows[0];
    if (!row || row.release !== release || row.source_label !== sourceLabel || Number(row.source_version) !== sourceVersion
      || Number(row.source_count) !== sourceCount || row.source_signature !== sourceSignature
      || !(row.status === 'scanning' || (row.status === 'complete' && ['revalidate', 'readback', 'complete'].includes(resumePhase)))) {
      return { resumed: false, reason: 'run-or-source-mismatch' };
    }
    return { resumed: true, runId, status: row.status };
  }
  db.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    // These deletes are confined to Stage 5B hash-only tables in the isolated probe file.
    db.exec({ sql: 'DELETE FROM bakry_stage5b_records;' });
    db.exec({ sql: 'DELETE FROM bakry_stage5b_stores;' });
    db.exec({ sql: 'DELETE FROM bakry_stage5b_fingerprints;' });
    db.exec({ sql: 'DELETE FROM bakry_stage5b_runs;' });
    db.exec({ sql: `INSERT INTO bakry_stage5b_runs
      (run_id, release, source_label, source_version, source_count, source_signature, created_at, summary_hmac, store_count, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, 'scanning');`,
    bind: [runId, release, sourceLabel, sourceVersion, sourceCount, sourceSignature, String(createdAt || new Date().toISOString()), STAGE5_OPERATIONAL_STORES.size] });
    db.exec({ sql: 'COMMIT;' });
  } catch (error) { try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {} throw error; }
  return { resumed: false, started: true, runId, sourceCount };
}

function stage5bShadowWriteBatch(db, runId, rows) {
  stage5bValidateRunId(runId);
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 256) throw new TypeError('دفعة Stage 5B يجب أن تحتوي من سجل واحد إلى 256 سجلًا.');
  const runStatus = [];
  db.exec({ sql: 'SELECT status FROM bakry_stage5b_runs WHERE run_id=? LIMIT 1;', bind: [runId], rowMode: 'object', resultRows: runStatus });
  if (!runStatus.length || runStatus[0].status !== 'scanning') throw new Error('تشغيل Stage 5B غير موجود أو لم يعد في حالة استقبال دفعات.');
  db.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    for (const row of rows) {
      if (!row || !STAGE5_OPERATIONAL_STORES.has(row.storeName) || !Number.isInteger(row.ordinal) || row.ordinal < 1
        || !['recordKeyHmac','recordHmac','relationshipHmac','numericHmac','contentHmac'].every(key => STAGE5B_HASH_PATTERN.test(String(row[key] || '')))) {
        throw new TypeError('رفضنا بصمة Stage 5B غير صالحة أو خارج عقد HMAC.');
      }
      const existing = [];
      db.exec({ sql: `SELECT record_key_hmac AS recordKeyHmac, record_hmac AS recordHmac,
        relationship_hmac AS relationshipHmac, numeric_hmac AS numericHmac, content_hmac AS contentHmac
        FROM bakry_stage5b_records WHERE run_id=? AND store_name=? AND ordinal=? LIMIT 1;`,
      bind: [runId, row.storeName, row.ordinal], rowMode: 'object', resultRows: existing });
      if (existing.length) {
        const prior = existing[0];
        if (prior.recordKeyHmac !== row.recordKeyHmac || prior.recordHmac !== row.recordHmac
          || prior.relationshipHmac !== row.relationshipHmac || prior.numericHmac !== row.numericHmac || prior.contentHmac !== row.contentHmac) {
          throw new Error(`تعارض idempotency في ${row.storeName} عند الدفعة ${row.ordinal}؛ لم نستبدل البصمة الموجودة.`);
        }
        continue; // Safe replay after a checkpoint boundary was interrupted.
      }
      db.exec({ sql: `INSERT INTO bakry_stage5b_records
        (run_id, store_name, ordinal, record_key_hmac, record_hmac, relationship_hmac, numeric_hmac, content_hmac)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      bind: [runId, row.storeName, row.ordinal, row.recordKeyHmac, row.recordHmac, row.relationshipHmac, row.numericHmac, row.contentHmac] });
      db.exec({ sql: `INSERT INTO bakry_stage5b_fingerprints
        (run_id, store_name, content_hmac, first_ordinal, occurrence_count)
        VALUES (?, ?, ?, ?, 1)
        ON CONFLICT(run_id, store_name, content_hmac) DO UPDATE SET occurrence_count=occurrence_count+1;`,
      bind: [runId, row.storeName, row.contentHmac, row.ordinal] });
    }
    db.exec({ sql: 'COMMIT;' });
  } catch (error) { try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {} throw error; }
  return { written: rows.length, idempotentReplaySafe: true, rawRecordBodiesPersisted: false };
}

function stage5bShadowFinalize(db, runId, summaryHmac, stores) {
  stage5bValidateRunId(runId);
  if (!STAGE5B_HASH_PATTERN.test(String(summaryHmac || '')) || !Array.isArray(stores) || stores.length !== STAGE5_OPERATIONAL_STORES.size) {
    throw new TypeError('ملخص Stage 5B النهائي غير صالح.');
  }
  const allowed = new Set();
  let summaryTotal = 0;
  for (const item of stores) {
    if (!item || !STAGE5_OPERATIONAL_STORES.has(item.storeName) || allowed.has(item.storeName)
      || !Number.isInteger(item.recordCount) || !Number.isInteger(item.relationshipChecks)
      || !Number.isInteger(item.danglingRelationships) || !Number.isInteger(item.numericMetricCount)
      || !STAGE5B_HASH_PATTERN.test(String(item.rootHmac || ''))
      || !STAGE5B_HASH_PATTERN.test(String(item.numericSummaryHmac || ''))
      || !STAGE5B_HASH_PATTERN.test(String(item.keyIndexHmac || ''))) throw new TypeError('أحد ملخصات مخازن Stage 5B غير صالح.');
    allowed.add(item.storeName); summaryTotal += item.recordCount;
  }
  const runRows = [];
  db.exec({ sql: `SELECT source_count, status, summary_hmac AS summaryHmac FROM bakry_stage5b_runs WHERE run_id=? LIMIT 1;`, bind: [runId], rowMode: 'object', resultRows: runRows });
  if (!runRows[0] || Number(runRows[0].source_count) !== summaryTotal) throw new Error('لا يطابق عدد سجلات Manifest عدد المصدر المسجل.');
  if (runRows[0].status === 'complete') {
    const completedStores = [];
    const completedRecords = [];
    db.exec({ sql: 'SELECT COUNT(*) AS n FROM bakry_stage5b_stores WHERE run_id=?;', bind: [runId], rowMode: 'object', resultRows: completedStores });
    db.exec({ sql: 'SELECT COUNT(*) AS n FROM bakry_stage5b_records WHERE run_id=?;', bind: [runId], rowMode: 'object', resultRows: completedRecords });
    if (runRows[0].summaryHmac !== summaryHmac || Number(completedStores[0]?.n || 0) !== stores.length
      || Number(completedRecords[0]?.n || 0) !== summaryTotal) throw new Error('محاولة إعادة إنهاء Stage 5B لا تطابق Manifest المكتمل السابق.');
    return { finalized: true, idempotentReplay: true, storeCount: stores.length, recordCount: summaryTotal };
  }
  if (runRows[0].status !== 'scanning') throw new Error('تشغيل Stage 5B ليس في حالة تسمح بإنهاء Manifest.');
  const actualRows = [];
  db.exec({ sql: 'SELECT COUNT(*) AS n FROM bakry_stage5b_records WHERE run_id=?;', bind: [runId], rowMode: 'object', resultRows: actualRows });
  if (Number(actualRows[0]?.n || 0) !== summaryTotal) throw new Error('عدد بصمات SQLite قبل الإنهاء لا يطابق المصدر.');
  db.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    db.exec({ sql: 'DELETE FROM bakry_stage5b_stores WHERE run_id=?;', bind: [runId] });
    for (const item of stores) db.exec({ sql: `INSERT INTO bakry_stage5b_stores
      (run_id, store_name, record_count, root_hmac, relationship_checks, dangling_relationships, numeric_metric_count, numeric_summary_hmac, key_index_hmac)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    bind: [runId, item.storeName, item.recordCount, item.rootHmac, item.relationshipChecks, item.danglingRelationships, item.numericMetricCount, item.numericSummaryHmac, item.keyIndexHmac] });
    db.exec({ sql: `UPDATE bakry_stage5b_runs SET summary_hmac=?, status='complete' WHERE run_id=?;`, bind: [summaryHmac, runId] });
    db.exec({ sql: 'COMMIT;' });
  } catch (error) { try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {} throw error; }
  return { finalized: true, storeCount: stores.length, recordCount: summaryTotal };
}

function stage5bShadowReadbackPage(db, runId, storeName, offset, limit) {
  stage5bValidateRunId(runId);
  if (!STAGE5_OPERATIONAL_STORES.has(storeName)) throw new TypeError('اسم مخزن Stage 5B غير مسموح.');
  const runStatus = [];
  db.exec({ sql: 'SELECT status FROM bakry_stage5b_runs WHERE run_id=? LIMIT 1;', bind: [runId], rowMode: 'object', resultRows: runStatus });
  if (!runStatus.length || runStatus[0].status !== 'complete') throw new Error('قراءة SQLite العكسية متاحة بعد إكمال Manifest فقط.');
  const safeOffset = Math.max(0, Math.min(10000000, Math.trunc(Number(offset) || 0)));
  const safeLimit = Math.max(1, Math.min(512, Math.trunc(Number(limit) || 256)));
  const rows = [];
  db.exec({ sql: `SELECT ordinal, record_key_hmac AS recordKeyHmac, record_hmac AS recordHmac,
    relationship_hmac AS relationshipHmac, numeric_hmac AS numericHmac, content_hmac AS contentHmac
    FROM bakry_stage5b_records WHERE run_id=? AND store_name=? ORDER BY ordinal LIMIT ? OFFSET ?;`,
  bind: [runId, storeName, safeLimit, safeOffset], rowMode: 'object', resultRows: rows });
  return { rows };
}

function stage5bShadowInspect(db, runId) {
  stage5bValidateRunId(runId);
  const runs = []; const storeCounts = []; const stores = []; const counts = []; const duplicates = []; const integrity = [];
  db.exec({ sql: `SELECT run_id, release, source_count AS sourceCount, summary_hmac AS summaryHmac, status
    FROM bakry_stage5b_runs WHERE run_id=? LIMIT 1;`, bind: [runId], rowMode: 'object', resultRows: runs });
  if (!runs.length || runs[0].status !== 'complete') throw new Error('لم يكتمل Manifest Stage 5B داخل SQLite.');
  db.exec({ sql: 'SELECT COUNT(*) AS n FROM bakry_stage5b_stores WHERE run_id=?;', bind: [runId], rowMode: 'object', resultRows: storeCounts });
  db.exec({ sql: `SELECT store_name AS storeName, record_count AS recordCount, root_hmac AS rootHmac,
    relationship_checks AS relationshipChecks, dangling_relationships AS danglingRelationships,
    numeric_metric_count AS numericMetricCount, numeric_summary_hmac AS numericSummaryHmac,
    key_index_hmac AS keyIndexHmac FROM bakry_stage5b_stores WHERE run_id=?;`,
  bind: [runId], rowMode: 'object', resultRows: stores });
  db.exec({ sql: 'SELECT COUNT(*) AS n FROM bakry_stage5b_records WHERE run_id=?;', bind: [runId], rowMode: 'object', resultRows: counts });
  db.exec({ sql: `SELECT COALESCE(SUM(occurrence_count-1),0) AS n FROM bakry_stage5b_fingerprints WHERE run_id=?;`, bind: [runId], rowMode: 'object', resultRows: duplicates });
  db.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: integrity });
  const integrityCheck = integrity[0]?.integrity_check || Object.values(integrity[0] || {})[0] || null;
  return {
    runId, release: runs[0].release, summaryHmac: runs[0].summaryHmac,
    storeCount: Number(storeCounts[0]?.n || 0), stores, recordCount: Number(counts[0]?.n || 0),
    duplicateRecords: Number(duplicates[0]?.n || 0), integrityCheck, integrityPassed: integrityCheck === 'ok',
    rawRecordBodiesPersisted: false, businessDatabase: false, liveWritesEnabled: false
  };
}

function stage5bShadowDiscard(db, runId) {
  stage5bValidateRunId(runId);
  stage5bCreateTables(db);
  db.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    for (const table of ['bakry_stage5b_records','bakry_stage5b_stores','bakry_stage5b_fingerprints','bakry_stage5b_runs']) {
      db.exec({ sql: `DELETE FROM ${table} WHERE run_id=?;`, bind: [runId] });
    }
    db.exec({ sql: 'COMMIT;' });
  } catch (error) { try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {} throw error; }
  return { discarded: true, runId, businessDataTouched: false };
}



function assertStageB5ProbeDatabase(databaseName) {
  if (databaseName !== STAGE_B5_PROBE_DATABASE) {
    const error = new Error('اختبارات B5.1 مسموح بها داخل قاعدة Probe المخصصة والمعزولة فقط.');
    error.name = 'SecurityError';
    throw error;
  }
  return requireOperationalDatabase(databaseName);
}

function assertStageB5GenericWritesDisabled(action, payload = {}) {
  if (String(payload.databaseName || '') !== STAGE_B5_PROBE_DATABASE) return;
  const blockedActions = new Set([
    'database-commit-batch', 'database-clear-operational-data',
    'database-acknowledge-outbox', 'database-meta-lease'
  ]);
  if (blockedActions.has(action)) {
    throw new Error('قاعدة B5 مخصصة لاختبار CRUD المضبوط فقط؛ الكتابة العامة محظورة.');
  }
  if (action === 'database-execute') {
    const writeMethods = new Set(['add', 'put', 'delete', 'clear']);
    const operations = Array.isArray(payload.operations) ? payload.operations : [];
    if (payload.options?.mode === 'readwrite' || operations.some(operation => writeMethods.has(String(operation?.method || '')))) {
      throw new Error('الكتابة العامة محظورة على قاعدة B5. استخدم إجراء الفحص المعزول المخصص فقط.');
    }
  }
}

function stageB5ReadStoreCounts(db) {
  const rows = [];
  db.exec({
    sql: "SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active' ORDER BY store_name;",
    rowMode: 'object', resultRows: rows
  });
  const names = rows.map(row => String(row.store_name));
  const counts = {};
  for (const name of names) {
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(name)) throw new Error(`اسم مخزن غير آمن في سجل SQLite: ${name}`);
    counts[name] = Number(executeOperations(db, [{ store: name, method: 'count' }], { mode: 'readonly' })[0] || 0);
  }
  return { names, counts, total: Object.values(counts).reduce((sum, count) => sum + count, 0) };
}

function stageB5RemoveOwnedFixtures(db, ids, marker) {
  const owned = [];
  for (const id of ids) {
    const row = executeOperations(db, [{ store: 'outgoing_records', method: 'get', key: id }], { mode: 'readonly' })[0];
    if (row && row.outgoingNumber === marker && String(row.recordName || '').startsWith('B5 isolated probe')) owned.push(id);
  }
  if (owned.length) {
    executeOperations(db, owned.map(key => ({ store: 'outgoing_records', method: 'delete', key })), { mode: 'readwrite' });
  }
  return owned.length;
}

function runStageB5CoreProbe(payload = {}) {
  const db = assertStageB5ProbeDatabase(payload.databaseName);
  const runId = `${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
  const marker = `${STAGE_B5_MARKER_PREFIX}${runId}`;
  const baseId = Date.now();
  const rollbackId = baseId + 1;
  const ownedIds = [baseId, rollbackId];
  const checks = [];
  const addCheck = (name, passed, detail) => checks.push({ name, passed: passed === true, detail: String(detail || '') });
  let cleanedInterruptedFixtures = 0;
  let cleanupSucceeded = true;
  try {
    const stores = stageB5ReadStoreCounts(db);
    if (!stores.names.includes('outgoing_records')) throw new Error('مخزن outgoing_records غير موجود في قاعدة الاختبار.');
    const nonOutgoingRows = Object.entries(stores.counts).filter(([name, count]) => name !== 'outgoing_records' && count > 0);
    if (nonOutgoingRows.length) {
      throw new Error(`قاعدة B5 ليست فارغة؛ وُجدت سجلات خارج مخزن الاختبار: ${nonOutgoingRows.map(([name, count]) => `${name}=${count}`).join(', ')}. لم يتم تعديل أي سجل.`);
    }
    const existingProbeRows = executeOperations(db, [{ store: 'outgoing_records', method: 'getAll' }], { mode: 'readonly' })[0] || [];
    const onlyOwnedMarkers = existingProbeRows.every(row =>
      String(row?.outgoingNumber || '').startsWith(STAGE_B5_MARKER_PREFIX)
      && String(row?.recordName || '').startsWith('B5 isolated probe'));
    if (existingProbeRows.length && !onlyOwnedMarkers) {
      throw new Error('قاعدة B5 تحتوي سجلات غير تابعة للاختبار. أوقفنا الفحص دون حذف أو تعديل أي بيانات.');
    }
    if (existingProbeRows.length) {
      executeOperations(db, existingProbeRows.map(row => ({ store: 'outgoing_records', method: 'delete', key: row.id })), { mode: 'readwrite' });
      cleanedInterruptedFixtures = existingProbeRows.length;
    }
    const before = stageB5ReadStoreCounts(db);
    if (before.total !== 0) throw new Error('تعذر إثبات فراغ قاعدة الاختبار قبل بدء B5.1. لم تبدأ عمليات CRUD.');
    addCheck('قاعدة الاختبار فارغة قبل التشغيل', true, `${before.names.length} مخزنًا مسجلًا · 0 سجل قبل الاختبار.`);

    const record = {
      id: baseId,
      recordName: `B5 isolated probe ${runId}`,
      outgoingNumber: marker,
      issuingAuthority: 'Bakry ERP isolated B5.1 test',
      issuedAt: new Date().toISOString()
    };
    executeOperations(db, [{ store: 'outgoing_records', method: 'add', value: record }], { mode: 'readwrite' });
    const inserted = executeOperations(db, [{ store: 'outgoing_records', method: 'get', key: baseId }], { mode: 'readonly' })[0];
    const insertPassed = inserted?.outgoingNumber === marker && inserted?.id === baseId;
    addCheck('إضافة وقراءة عكسية', insertPassed, insertPassed ? 'تمت مطابقة السجل التجريبي داخل قاعدة B5 المعزولة.' : 'لم تطابق القراءة العكسية السجل المضاف.');
    if (!insertPassed) throw new Error('فشل اختبار الإضافة والقراءة العكسية.');

    const updatedRecord = { ...inserted, recordName: `B5 isolated probe updated ${runId}` };
    executeOperations(db, [{ store: 'outgoing_records', method: 'put', value: updatedRecord }], { mode: 'readwrite' });
    const updated = executeOperations(db, [{ store: 'outgoing_records', method: 'get', key: baseId }], { mode: 'readonly' })[0];
    const updatePassed = updated?.recordName === updatedRecord.recordName && updated?.outgoingNumber === marker;
    addCheck('تعديل وقراءة عكسية', updatePassed, updatePassed ? 'تم تعديل حقل السجل والتحقق من القيمة الجديدة.' : 'لم تتم مطابقة القيمة بعد التعديل.');
    if (!updatePassed) throw new Error('فشل اختبار التعديل.');

    let readonlyWriteBlocked = false;
    try {
      executeOperations(db, [{ store: 'outgoing_records', method: 'put', value: { ...updated, recordName: `B5 SHOULD NOT WRITE ${runId}` } }], { mode: 'readonly' });
    } catch (error) {
      readonlyWriteBlocked = /قراءة فقط/.test(String(error?.message || error));
    }
    addCheck('منع الكتابة داخل readonly', readonlyWriteBlocked, readonlyWriteBlocked ? 'رفض المحرك الكتابة داخل معاملة القراءة فقط.' : 'لم يثبت منع الكتابة داخل readonly.');
    if (!readonlyWriteBlocked) throw new Error('فشل اختبار حماية المعاملة readonly.');

    const rollbackRecord = {
      id: rollbackId,
      recordName: `B5 isolated probe rollback ${runId}`,
      outgoingNumber: marker,
      issuingAuthority: 'Bakry ERP isolated B5.1 rollback test',
      issuedAt: new Date().toISOString()
    };
    let rollbackTriggered = false;
    try {
      executeOperations(db, [
        { store: 'outgoing_records', method: 'add', value: rollbackRecord },
        { store: 'outgoing_records', method: 'add', value: rollbackRecord }
      ], { mode: 'readwrite' });
    } catch (_) { rollbackTriggered = true; }
    const rollbackRead = executeOperations(db, [{ store: 'outgoing_records', method: 'get', key: rollbackId }], { mode: 'readonly' })[0];
    const rollbackPassed = rollbackTriggered && !rollbackRead;
    addCheck('المعاملة الذرية وRollback', rollbackPassed, rollbackPassed ? 'فشل الإدخال المكرر وأعاد المحرك المعاملة كاملة؛ لم يبق السجل الأول.' : 'لم يثبت التراجع الكامل عن المعاملة.');
    if (!rollbackPassed) throw new Error('فشل اختبار المعاملة الذرية وRollback.');

    executeOperations(db, [{ store: 'outgoing_records', method: 'delete', key: baseId }], { mode: 'readwrite' });
    const deleted = executeOperations(db, [{ store: 'outgoing_records', method: 'get', key: baseId }], { mode: 'readonly' })[0];
    const deletePassed = !deleted;
    addCheck('الحذف التجريبي', deletePassed, deletePassed ? 'تم حذف سجل الاختبار فقط والتحقق من اختفائه.' : 'ظل سجل الاختبار موجودًا بعد الحذف.');
    if (!deletePassed) throw new Error('فشل اختبار الحذف.');

    const integrityRows = [];
    db.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: integrityRows });
    const integrity = integrityRows[0]?.integrity_check || Object.values(integrityRows[0] || {})[0] || null;
    const integrityPassed = integrity === 'ok';
    addCheck('سلامة ملف SQLite', integrityPassed, `PRAGMA integrity_check: ${integrity}`);
    if (!integrityPassed) throw new Error(`فشل فحص سلامة SQLite: ${integrity}`);

    const after = stageB5ReadStoreCounts(db);
    const emptyAfter = after.total === 0;
    addCheck('عدم ترك بيانات اختبار', emptyAfter, `${after.names.length} مخزنًا مسجلًا · ${after.total} سجل بعد التنظيف.`);
    if (!emptyAfter) throw new Error('انتهى الاختبار مع وجود سجلات متبقية في قاعدة B5.');

    return {
      release: `V${WORKER_BUILD_VERSION}`,
      stage: 'B5.1',
      status: 'passed',
      databaseName: STAGE_B5_PROBE_DATABASE,
      registeredStores: after.names.length,
      checks,
      cleanedInterruptedFixtures,
      operationalDatabaseTouched: false,
      cleanOperationalDatabaseTouched: false,
      motodbChanged: false,
      indexedDbTouched: false,
      sourceDatabaseCopied: false,
      liveWritesEnabled: false,
      completedAt: new Date().toISOString()
    };
  } catch (error) {
    try { stageB5RemoveOwnedFixtures(db, ownedIds, marker); }
    catch (_) { cleanupSucceeded = false; }
    let finalCounts = null;
    try { finalCounts = stageB5ReadStoreCounts(db); }
    catch (_) { cleanupSucceeded = false; }
    return {
      release: `V${WORKER_BUILD_VERSION}`,
      stage: 'B5.1',
      status: 'failed',
      databaseName: STAGE_B5_PROBE_DATABASE,
      checks,
      error: String(error?.message || error),
      cleanupSucceeded,
      remainingRows: finalCounts?.total ?? null,
      operationalDatabaseTouched: false,
      cleanOperationalDatabaseTouched: false,
      motodbChanged: false,
      indexedDbTouched: false,
      sourceDatabaseCopied: false,
      liveWritesEnabled: false,
      completedAt: new Date().toISOString()
    };
  }
}

async function importJsonIntoShadow(payload) {
  if (payload.databaseName !== IMPORT_STAGE_DATABASE || operationalDatabaseName !== IMPORT_STAGE_DATABASE || !operationalDb) {
    throw new Error('استيراد JSON مسموح فقط داخل قاعدة الاستيراد الظلية المنفصلة.');
  }
  const storeRows = [];
  operationalDb.exec({ sql: "SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active' ORDER BY store_name;", rowMode: 'object', resultRows: storeRows });
  const activeStores = storeRows.map(row => String(row.store_name));
  const plan = await createSQLiteImportPlan(payload.document, activeStores);
  const currentCounts = {};
  for (const item of plan.items) {
    const countRows = [];
    operationalDb.exec({ sql: `SELECT COUNT(*) AS count FROM ${item.store};`, rowMode: 'object', resultRows: countRows });
    currentCounts[item.store] = Number(countRows[0]?.count || 0);
    if (currentCounts[item.store] !== 0) throw new Error(`قاعدة الاستيراد الظلية تحتوي بيانات سابقة في ${item.store}. لم نستبدل أو ندمج أي بيانات.`);
  }

  let committed = false;
  const inserted = {};
  let counts = {};
  let integrityCheck = null;
  let fkRows = [];
  operationalDb.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    for (const item of plan.items) {
      if (!/^[a-z][a-z0-9_]{1,63}$/.test(item.store)) throw new Error(`اسم جدول SQLite غير آمن: ${item.store}`);
      const statement = operationalDb.prepare(`INSERT INTO ${item.store} (id, cloud_uuid, cloud_revision, payload_json) VALUES (?,?,?,?);`);
      try {
        for (const row of item.records) {
          statement.bind([row.id, row.cloudUuid, row.cloudRevision, row.payload]);
          statement.step();
          statement.reset();
        }
      } finally { statement.finalize(); }
      inserted[item.store] = item.records.length;
    }
    for (const store of activeStores) {
      if (!/^[a-z][a-z0-9_]{1,63}$/.test(store)) throw new Error(`اسم مخزن غير آمن في سجل SQLite: ${store}`);
      const rows = [];
      operationalDb.exec({ sql: `SELECT COUNT(*) AS count FROM ${store};`, rowMode: 'object', resultRows: rows });
      counts[store] = Number(rows[0]?.count || 0);
    }
    const integrityRows = [];
    operationalDb.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: integrityRows });
    integrityCheck = integrityRows[0]?.integrity_check || Object.values(integrityRows[0] || {})[0] || null;
    operationalDb.exec({ sql: 'PRAGMA foreign_key_check;', rowMode: 'object', resultRows: fkRows });
    if (integrityCheck !== 'ok' || fkRows.length) throw new Error(`فشل فحص قاعدة الاستيراد قبل اعتماد المعاملة: integrity=${integrityCheck}; foreignKeys=${fkRows.length}.`);
    operationalDb.exec({ sql: 'COMMIT;' });
    committed = true;
  } catch (error) {
    try { operationalDb.exec({ sql: 'ROLLBACK;' }); } catch (_) {}
    throw error;
  }
  if (!committed) throw new Error('لم تكتمل معاملة استيراد JSON.');
  return {
    imported: true, databaseName: IMPORT_STAGE_DATABASE, sourceFormat: plan.sourceFormat,
    snapshotIntegrity: plan.integrity, counts: inserted, totalImported: plan.totalRows,
    totalRowsInDatabase: Object.values(counts).reduce((sum, value) => sum + value, 0),
    allStoreCounts: counts, skippedStores: plan.skipped,
    sqliteIntegrityCheck: integrityCheck, foreignKeyViolations: fkRows.length,
    indexedDbTouched: false, motoDbTouched: false, productionDatabaseTouched: false,
    liveWritesEnabled: false, cutoverApproved: false
  };
}

function readSqliteRows(db, sql, bind = []) {
  const rows = [];
  db.exec({ sql, bind, rowMode: 'object', resultRows: rows });
  return rows;
}

function restoreExactBackup(payload) {
  if (String(payload.databaseName || '') !== CLEAN_DATABASE_NAME) throw new Error('الاستعادة الكاملة مسموحة داخل قاعدة SQLite التشغيلية النظيفة فقط.');
  const db = requireOperationalDatabase(CLEAN_DATABASE_NAME);
  const tables = payload.tables && typeof payload.tables === 'object' ? payload.tables : {};
  const sourceEntries = payload.sourceEntries;
  const archiveId = String(payload.archiveId || '');
  const sourceSha256 = String(payload.sourceSha256 || '').toLowerCase();
  const sourceFileName = String(payload.sourceFileName || '').slice(0, 240);
  const sourceFormat = String(payload.sourceFormat || 'JSON backup').slice(0, 100);
  const totalRecords = Number(payload.totalRecords);
  const metadata = payload.metadata && typeof payload.metadata === 'object' && !Array.isArray(payload.metadata) ? payload.metadata : {};
  const sourceCounts = payload.sourceCounts && typeof payload.sourceCounts === 'object' ? payload.sourceCounts : {};
  const sourceWarnings = Array.isArray(payload.warnings) ? payload.warnings : [];

  if (!/^[A-Za-z0-9._-]{8,100}$/.test(archiveId)) throw new TypeError('معرف أرشيف الاستعادة غير صالح.');
  if (!/^[a-f0-9]{64}$/.test(sourceSha256)) throw new TypeError('بصمة ملف النسخة الاحتياطية غير صالحة.');
  if (!Array.isArray(sourceEntries) || !sourceEntries.length || !tables || typeof tables !== 'object') throw new TypeError('بيانات الاستعادة والأرشفة غير مكتملة.');
  if (!Number.isSafeInteger(totalRecords) || totalRecords <= 0) throw new TypeError('إجمالي سجلات الاستعادة غير صالح.');

  const sourceCount = sourceEntries.reduce((sum, entry) => {
    if (!entry || typeof entry.sourceName !== 'string' || !Array.isArray(entry.records)) throw new TypeError('مدخل مصدر غير صالح في خطة الأرشفة.');
    return sum + entry.records.length;
  }, 0);
  if (sourceCount !== totalRecords) throw new Error(`تعذر مطابقة محتوى الأرشيف: المصدر يحتوي ${sourceCount} سجلًا بينما التقرير يذكر ${totalRecords}.`);

  const storeRows = readSqliteRows(db, "SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active' ORDER BY store_name;");
  const activeStores = storeRows.map(row => String(row.store_name));
  for (const [name, rows] of Object.entries(tables)) {
    if (!activeStores.includes(name) || !hasStore(db, name)) throw new Error(`المخزن ${name} غير مسجل تشغيليًا في مخطط SQLite الحالي؛ ستظل سجلاته في الأرشيف فقط.`);
    if (!Array.isArray(rows)) throw new TypeError(`جدول ${name} ليس قائمة سجلات.`);
  }
  for (const entry of sourceEntries) {
    if (entry.targetStore && !activeStores.includes(String(entry.targetStore))) {
      // Unknown targets are archived as raw data. They are never mapped to a guessed store.
      entry.targetStore = null;
    }
  }

  const archiveMetadata = {
    ...metadata,
    _bakryImport: {
      release: 'V9.4.19 R6.3',
      policy: 'archive-first-operational-best-effort-v1',
      warnings: sourceWarnings,
      operationalCandidateRecords: Object.values(tables).reduce((sum, rows) => sum + rows.length, 0)
    }
  };
  const metadataJson = JSON.stringify(archiveMetadata);
  const tableCountsJson = JSON.stringify(sourceCounts);

  // Phase 1: durably archive every source row before attempting any operational write.
  // This transaction succeeds independently of schema mapping or validation problems.
  let archivedRecords = 0;
  {
    const priorForeignKeys = Number(readSqliteRows(db, 'PRAGMA foreign_keys;')[0]?.foreign_keys || 0);
    let committed = false;
    try {
      db.exec({ sql: 'PRAGMA foreign_keys=ON;' });
      db.exec({ sql: 'BEGIN IMMEDIATE;' });
      db.exec({
        sql: `INSERT INTO bakry_backup_restore_archives
          (archive_id,source_file_name,source_format,source_sha256,created_at,total_records,table_counts_json,metadata_json,foreign_key_violations)
          VALUES (?,?,?,?,?,?,?,?,0);`,
        bind: [archiveId, sourceFileName, sourceFormat, sourceSha256, new Date().toISOString(), totalRecords, tableCountsJson, metadataJson]
      });
      for (const entry of sourceEntries) {
        for (let ordinal = 0; ordinal < entry.records.length; ordinal += 1) {
          const record = entry.records[ordinal];
          const recordJson = JSON.stringify(record);
          if (recordJson === undefined) throw new Error(`تعذر ترميز السجل الأصلي ${entry.sourceName}[${ordinal}] للأرشفة.`);
          db.exec({
            sql: `INSERT INTO bakry_backup_restore_records(archive_id,source_store,target_store,source_ordinal,source_id,record_json) VALUES (?,?,?,?,?,?);`,
            bind: [archiveId, entry.sourceName, entry.targetStore || null, ordinal, record && typeof record === 'object' && !Array.isArray(record) && record.id != null ? String(record.id) : null, recordJson]
          });
          archivedRecords += 1;
        }
      }
      const storedCount = Number(readSqliteRows(db, 'SELECT COUNT(*) AS count FROM bakry_backup_restore_records WHERE archive_id=?;', [archiveId])[0]?.count || 0);
      if (storedCount !== totalRecords) throw new Error(`فشل التحقق من اكتمال الأرشيف: تم حفظ ${storedCount} من ${totalRecords}.`);
      db.exec({ sql: 'COMMIT;' });
      committed = true;
    } catch (error) {
      try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {}
      throw new Error(`تعذر حفظ نسخة المصدر في أرشيف SQLite؛ لم تبدأ الاستعادة التشغيلية: ${error?.message || error}`);
    } finally {
      try { db.exec({ sql: `PRAGMA foreign_keys=${priorForeignKeys ? 'ON' : 'OFF'};` }); } catch (_) {}
    }
    if (!committed) throw new Error('لم يتم اعتماد أرشيف النسخة الأصلية.');
  }

  const archivedOnly = [];
  const preparedByStore = new Map();
  const candidateCounts = {};
  for (const store of activeStores) {
    const rows = Array.isArray(tables[store]) ? tables[store] : [];
    candidateCounts[store] = rows.length;
    const prepared = [];
    const seen = new Set();
    for (let index = 0; index < rows.length; index += 1) {
      const record = rows[index];
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        archivedOnly.push({ store, ordinal: index, reason: 'malformed-record', detail: 'السجل ليس كائن JSON.' });
        continue;
      }
      let id = Number(record.id);
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) {
        let next = 1;
        while (seen.has(next) && next < Number.MAX_SAFE_INTEGER) next += 1;
        if (next >= Number.MAX_SAFE_INTEGER) {
          archivedOnly.push({ store, ordinal: index, reason: 'id-space-exhausted', detail: 'تعذر توليد معرف تشغيلي آمن.' });
          continue;
        }
        record._bakryImportOriginalId = record.id == null ? null : record.id;
        record._bakryImportIdGenerated = true;
        record.id = next;
        id = next;
      }
      seen.add(id);
      try {
        const validation = validateDomainRecord(db, store, record);
        prepared.push({ id, record: validation.record || record, projection: validation.projection || {}, ordinal: index });
      } catch (error) {
        archivedOnly.push({ store, ordinal: index, sourceId: String(record.id), reason: 'domain-validation-failed', detail: String(error?.message || error) });
      }
    }
    preparedByStore.set(store, prepared);
  }

  // Existing non-empty operational data is never overwritten or merged.
  const existing = [];
  for (const store of activeStores) {
    const count = Number(readSqliteRows(db, `SELECT COUNT(*) AS count FROM ${store};`)[0]?.count || 0);
    if (count) existing.push({ store, count });
  }
  if (existing.length) {
    const summary = existing.map(item => `${item.store}: ${item.count}`).join('، ');
    const importedOperationalRecords = 0;
    const archiveOnlyRecords = totalRecords;
    const report = {
      restored: true, exact: false, archivePersisted: true, archiveId,
      databaseName: CLEAN_DATABASE_NAME, sourceFileName, sourceFormat,
      totalRecords, archivedRecords, importedOperationalRecords, archiveOnlyRecords,
      skippedRecords: archiveOnlyRecords, mergedRecords: 0, replacedRecords: 0, deletedRecords: 0,
      tableCounts: {}, sourceTableCounts: sourceCounts, integrityCheck: 'ok',
      foreignKeyViolations: 0, unresolvedRelationships: sourceWarnings,
      archiveOnlyBreakdown: [{ reason: 'database-not-empty', detail: `قاعدة SQLite ليست فارغة (${summary}); لم يتم دمج أو استبدال أي بيانات.` }],
      operationalImportError: 'database-not-empty', atomicArchive: true, atomicOperationalTransaction: false,
      indexedDbTouched: false, cloudTouched: false
    };
    return report;
  }

  // Phase 2: best-effort operational import. Every unusable/unique-conflicting row remains archived.
  const inserted = {};
  let importedOperationalRecords = 0;
  let integrityCheck = 'not-run';
  let fkRows = [];
  let operationalError = null;
  const priorForeignKeys = Number(readSqliteRows(db, 'PRAGMA foreign_keys;')[0]?.foreign_keys || 0);
  let committed = false;
  try {
    db.exec({ sql: 'PRAGMA foreign_keys=OFF;' });
    db.exec({ sql: 'BEGIN IMMEDIATE;' });
    for (const store of activeStores) {
      inserted[store] = 0;
      for (const item of preparedByStore.get(store) || []) {
        const projection = item.projection;
        const mappedColumns = Object.keys(projection).sort();
        for (const column of mappedColumns) {
          if (!/^[a-z][a-z0-9_]{0,63}$/.test(column)) throw new Error(`اسم عمود غير آمن في إسقاط ${store}: ${column}`);
        }
        const columns = ['id', 'cloud_uuid', 'cloud_revision', 'payload_json', ...mappedColumns];
        const cloudUuid = item.record._cloudUuid == null ? null : String(item.record._cloudUuid);
        const cloudRevision = Number.isSafeInteger(Number(item.record._cloudRevision)) && Number(item.record._cloudRevision) >= 0 ? Number(item.record._cloudRevision) : 0;
        const values = [item.id, cloudUuid, cloudRevision, JSON.stringify(item.record), ...mappedColumns.map(column => projection[column] ?? null)];
        try {
          db.exec({ sql: `INSERT INTO ${store}(${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')});`, bind: values });
          inserted[store] += 1;
          importedOperationalRecords += 1;
        } catch (error) {
          const detail = String(error?.message || error);
          if (/unique constraint failed|constraint failed:.*(invoice|outgoing|purchase|installment)|SQLITE_CONSTRAINT_UNIQUE/i.test(detail)) {
            archivedOnly.push({ store, ordinal: item.ordinal, sourceId: String(item.id), reason: 'natural-key-or-unique-conflict', detail });
            continue;
          }
          throw error;
        }
      }
    }

    const rowsByStore = {};
    for (const store of activeStores) {
      const actual = Number(readSqliteRows(db, `SELECT COUNT(*) AS count FROM ${store};`)[0]?.count || 0);
      rowsByStore[store] = actual;
      if (actual !== (inserted[store] || 0)) throw new Error(`فشل مطابقة عدد السجلات التشغيلية في ${store}: المتوقع ${inserted[store] || 0}، الفعلي ${actual}.`);
    }
    const integrityRows = readSqliteRows(db, 'PRAGMA integrity_check;');
    integrityCheck = integrityRows[0]?.integrity_check || Object.values(integrityRows[0] || {})[0] || null;
    if (integrityCheck !== 'ok') throw new Error(`فشل integrity_check قبل اعتماد البيانات التشغيلية: ${integrityCheck}.`);
    fkRows = readSqliteRows(db, 'PRAGMA foreign_key_check;');
    db.exec({ sql: 'UPDATE bakry_backup_restore_archives SET foreign_key_violations=? WHERE archive_id=?;', bind: [fkRows.length, archiveId] });
    db.exec({ sql: 'COMMIT;' });
    committed = true;
  } catch (error) {
    try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {}
    operationalError = String(error?.message || error);
    importedOperationalRecords = 0;
    for (const store of activeStores) inserted[store] = 0;
  } finally {
    try { db.exec({ sql: `PRAGMA foreign_keys=${priorForeignKeys ? 'ON' : 'OFF'};` }); } catch (_) {}
  }

  if (!committed) {
    archivedOnly.push({ reason: 'operational-transaction-failed', detail: operationalError || 'تعذر اعتماد معاملة SQLite التشغيلية.' });
    integrityCheck = integrityCheck === 'not-run' ? 'not-run' : integrityCheck;
  }

  const archiveOnlyRecords = Math.max(0, totalRecords - importedOperationalRecords);
  const unresolvedRelationships = [
    ...sourceWarnings,
    ...archivedOnly.filter(item => /id|relationship|foreign|constraint/i.test(`${item.reason} ${item.detail || ''}`)),
    ...fkRows.map(row => ({ type: 'foreign-key-unresolved', ...row }))
  ];
  const tableCounts = committed ? inserted : {};
  return {
    restored: true,
    exact: archiveOnlyRecords === 0 && importedOperationalRecords === totalRecords,
    archivePersisted: true,
    archiveId,
    databaseName: CLEAN_DATABASE_NAME,
    sourceFileName,
    sourceFormat,
    totalRecords,
    archivedRecords,
    importedOperationalRecords,
    restoredRecords: importedOperationalRecords,
    archiveOnlyRecords,
    skippedRecords: archiveOnlyRecords,
    mergedRecords: 0,
    replacedRecords: 0,
    deletedRecords: 0,
    tableCounts,
    sourceTableCounts: sourceCounts,
    integrityCheck,
    foreignKeyViolations: fkRows.length,
    foreignKeyWarningSample: fkRows.slice(0, 20),
    archiveOnlyBreakdown: archivedOnly,
    unresolvedRelationships,
    operationalImportError: operationalError,
    atomicArchive: true,
    atomicOperationalTransaction: committed,
    indexedDbTouched: false,
    cloudTouched: false
  };
}

function readDatabaseStorageStats(db) {
  const readNumber = sql => {
    const rows = [];
    db.exec({ sql, rowMode: 'object', resultRows: rows });
    const row = rows[0] || {};
    return Number(row[Object.keys(row)[0]] || 0);
  };
  const pageSize = readNumber('PRAGMA page_size;');
  const pageCount = readNumber('PRAGMA page_count;');
  const freePages = readNumber('PRAGMA freelist_count;');
  return {
    pageSize, pageCount, freePages,
    allocatedBytes: pageSize * pageCount,
    reclaimableBytes: pageSize * freePages,
    usedBytes: pageSize * Math.max(0, pageCount - freePages),
    freeRatio: pageCount ? freePages / pageCount : 0
  };
}

function exportDatabaseSnapshot(payload) {
  const db = requireOperationalDatabase(payload.databaseName);
  const before = readDatabaseStorageStats(db);
  // Old releases stored a complete JSON backup payload inside bakry_backup_snapshots.
  // Pruning deleted rows but did not return their pages to the exported file. Reclaim
  // only clearly material free space; VACUUM changes page layout, never row contents.
  const shouldCompact = before.freePages >= 64 && before.freeRatio >= 0.05;
  if (shouldCompact) db.exec({ sql: 'VACUUM;' });
  try { db.exec({ sql: 'PRAGMA optimize;' }); } catch (_) {}
  const after = readDatabaseStorageStats(db);
  const rows = [];
  db.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: rows });
  const integrity = rows[0]?.integrity_check || Object.values(rows[0] || {})[0] || null;
  if (integrity !== 'ok') throw new Error(`رفضنا إنشاء نسخة SQLite لأن integrity_check أعاد ${integrity}.`);
  const bytes = sqlite3Module.capi.sqlite3_js_db_export(db.pointer);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 100 || !(String.fromCharCode(...bytes.subarray(0, 15)) === 'SQLite format 3' && bytes[15] === 0)) {
    throw new Error('خرج SQLite serialized غير صالح؛ لم ننشئ ملف نسخة احتياطية.');
  }
  lastExportStats = { compacted: shouldCompact, before, after, exportBytes: bytes.byteLength, integrityCheck: integrity };
  return bytes;
}

async function sqliteBackupInPageBatches(sourceDb, destinationDb, report, phaseLabel) {
  const capi = sqlite3Module.capi;
  const backup = capi.sqlite3_backup_init(destinationDb.pointer, 'main', sourceDb.pointer, 'main');
  if (!backup) throw new Error(`تعذر بدء نسخ SQLite المرحلي (${phaseLabel}).`);
  let finished = false;
  try {
    let rc = 0;
    let guard = 0;
    while (true) {
      rc = capi.sqlite3_backup_step(backup, 128);
      const remaining = Math.max(0, Number(capi.sqlite3_backup_remaining(backup)) || 0);
      const total = Math.max(1, Number(capi.sqlite3_backup_pagecount(backup)) || 1);
      const completed = Math.max(0, total - remaining);
      report?.({ phase: phaseLabel, processedPages: completed, totalPages: total,
        percent: 10 + (completed / total) * 84, batchPages: 128 });
      if (rc === 101) break; // SQLITE_DONE
      if (rc !== 0 && rc !== 5 && rc !== 6) { // SQLITE_OK / BUSY / LOCKED
        throw new Error(`فشل SQLite backup_step برمز ${rc} أثناء ${phaseLabel}.`);
      }
      if (++guard > 1000000) throw new Error('تجاوزت عملية النسخ المرحلي حد المحاولات الآمن.');
      await new Promise(resolve => setTimeout(resolve, rc === 0 ? 0 : 20));
    }
    const finishRc = capi.sqlite3_backup_finish(backup);
    finished = true;
    if (finishRc !== 0) throw new Error(`فشل إنهاء نسخ SQLite برمز ${finishRc} أثناء ${phaseLabel}.`);
    return true;
  } finally {
    if (!finished) {
      try { capi.sqlite3_backup_finish(backup); } catch (_) {}
    }
  }
}

async function restoreSQLiteSnapshotBatched(payload, reportProgress = () => {}) {
  if (String(payload.databaseName || '') !== CLEAN_DATABASE_NAME || operationalDatabaseName !== CLEAN_DATABASE_NAME) {
    throw new Error('استعادة SQLite مسموحة فقط داخل قاعدة الأعمال المحلية المعتمدة.');
  }
  const rawBytes = payload.bytes instanceof ArrayBuffer
    ? new Uint8Array(payload.bytes)
    : (payload.bytes instanceof Uint8Array ? payload.bytes : null);
  if (!rawBytes || rawBytes.byteLength < 100 || rawBytes.byteLength > 160 * 1024 * 1024) {
    throw new TypeError('ملف SQLite فارغ أو يتجاوز حد الاستعادة المحلي الآمن.');
  }
  const header = String.fromCharCode(...rawBytes.subarray(0, 15));
  if (header !== 'SQLite format 3' || rawBytes[15] !== 0) throw new Error('الملف المختار ليس قاعدة SQLite صالحة.');
  const digest = toHex(await crypto.subtle.digest('SHA-256', rawBytes));
  if (digest !== String(payload.sha256 || '').toLowerCase()) throw new Error('فشلت مطابقة بصمة SHA-256 لملف النسخة الاحتياطية.');

  const sourceDb = new sqlite3Module.oo1.DB(':memory:');
  let allocated = 0;
  let ownsAllocation = false;
  const rollbackDb = new sqlite3Module.oo1.DB(':memory:');
  try {
    allocated = Number(sqlite3Module.capi.sqlite3_malloc64(rawBytes.byteLength));
    if (!allocated) throw new Error('تعذر حجز ذاكرة SQLite لاستقبال ملف النسخة.');
    sqlite3Module.wasm.heap8u().set(rawBytes, allocated);
    ownsAllocation = true;
    const deserializeRc = sqlite3Module.capi.sqlite3_deserialize(
      sourceDb.pointer, 'main', allocated, rawBytes.byteLength, rawBytes.byteLength, 3
    ); // SQLITE_DESERIALIZE_FREEONCLOSE | SQLITE_DESERIALIZE_RESIZEABLE
    if (deserializeRc !== 0) {
      try { sqlite3Module.capi.sqlite3_free(allocated); } catch (_) {}
      ownsAllocation = false;
      throw new Error(`رفض SQLite فتح النسخة الثنائية (deserialize=${deserializeRc}).`);
    }
    ownsAllocation = false; // The source connection owns this allocation now.

    const scalar = (db, sql) => {
      const rows = [];
      db.exec({ sql, rowMode: 'object', resultRows: rows });
      const row = rows[0] || {};
      return row[Object.keys(row)[0]];
    };
    const version = Number(scalar(sourceDb, 'PRAGMA user_version;'));
    if (version !== 8) throw new Error(`إصدار مخطط النسخة (${version}) غير مدعوم؛ الإصدار المطلوب 8.`);
    const tableRows = [];
    sourceDb.exec({ sql: "SELECT name FROM sqlite_master WHERE type='table'", rowMode: 'object', resultRows: tableRows });
    const tableNames = new Set(tableRows.map(row => String(row.name || '')));
    for (const required of ['customers', 'sales', 'installments', 'transactions', 'bakry_sqlite_store_registry']) {
      if (!tableNames.has(required)) throw new Error(`النسخة لا تحتوي جدول SQLite الأساسي: ${required}.`);
    }
    if (scalar(sourceDb, 'PRAGMA integrity_check;') !== 'ok') throw new Error('فشل فحص سلامة SQLite للنسخة المحددة.');
    const sourceForeignKeys = [];
    sourceDb.exec({ sql: 'PRAGMA foreign_key_check;', rowMode: 'object', resultRows: sourceForeignKeys });
    if (sourceForeignKeys.length) throw new Error(`النسخة تحتوي ${sourceForeignKeys.length} مخالفة علاقات؛ لم نعتمدها.`);

    const currentIntegrity = scalar(operationalDb, 'PRAGMA integrity_check;');
    if (currentIntegrity !== 'ok') throw new Error('قاعدة البيانات الحالية لا تجتاز فحص السلامة؛ أوقفنا الاستعادة قبل تغييرها.');
    reportProgress({ phase: 'validated', percent: 8, processedPages: 0,
      totalPages: Number(scalar(sourceDb, 'PRAGMA page_count;')) || 1 });

    // Make a rollback image before writing. The browser backup engine separately
    // persists an external verified safety snapshot before this command is issued.
    await sqliteBackupInPageBatches(operationalDb, rollbackDb, reportProgress, 'safety-snapshot');
    const beforeCheck = scalar(rollbackDb, 'PRAGMA integrity_check;');
    if (beforeCheck !== 'ok') throw new Error('تعذر التحقق من صورة التراجع؛ لم تبدأ الاستعادة.');

    try {
      await sqliteBackupInPageBatches(sourceDb, operationalDb, reportProgress, 'restoring-pages');
      const restoredIntegrity = scalar(operationalDb, 'PRAGMA integrity_check;');
      const restoredVersion = Number(scalar(operationalDb, 'PRAGMA user_version;'));
      const fkRows = [];
      operationalDb.exec({ sql: 'PRAGMA foreign_key_check;', rowMode: 'object', resultRows: fkRows });
      if (restoredIntegrity !== 'ok' || restoredVersion !== 8 || fkRows.length) {
        throw new Error(`فشل التحقق بعد الاستعادة: integrity=${restoredIntegrity}; schema=${restoredVersion}; foreignKeys=${fkRows.length}.`);
      }
      operationalDb.exec({ sql: 'PRAGMA foreign_keys=ON;' });
      operationalSchemaVersion = restoredVersion;
    } catch (error) {
      await sqliteBackupInPageBatches(rollbackDb, operationalDb, reportProgress, 'rolling-back');
      if (scalar(operationalDb, 'PRAGMA integrity_check;') !== 'ok') {
        throw new Error(`فشل التراجع الآلي بعد خطأ الاستعادة: ${error?.message || error}. احتفظ بملف الأمان الخارجي ولا تحذفه.`);
      }
      throw error;
    }
    reportProgress({ phase: 'complete', percent: 100, processedPages: Number(scalar(operationalDb, 'PRAGMA page_count;')) || 1,
      totalPages: Number(scalar(operationalDb, 'PRAGMA page_count;')) || 1 });
    return { restored: true, sourceFileName: String(payload.sourceFileName || '').slice(0, 240),
      sourceBytes: rawBytes.byteLength, sourceSha256: digest, schemaVersion: 8,
      integrityCheck: 'ok', foreignKeyViolations: 0, restoreMethod: 'sqlite-backup-api-page-batches', batchPages: 128 };
  } finally {
    try { sourceDb.close(); } catch (_) {}
    try { rollbackDb.close(); } catch (_) {}
    if (ownsAllocation && allocated) { try { sqlite3Module.capi.sqlite3_free(allocated); } catch (_) {} }
  }
}

function assertCleanDatabaseWritesDisabled(action, payload = {}) {
  if (String(payload.databaseName || '') !== CLEAN_DATABASE_NAME) return;
  // The canonical clean database is the sole production business database in this release.
  // Its operations still pass through the fixed store/method allow-list and SQLite transactions.
  if (String(action || '').startsWith('database-')) requireOperationalDatabase(CLEAN_DATABASE_NAME);
}

async function dispatch(action, payload = {}, reportProgress = () => {}) {
  assertCleanDatabaseWritesDisabled(action, payload);
  assertStageB5GenericWritesDisabled(action, payload);
  if (String(payload.databaseName || '') === IMPORT_STAGE_DATABASE && action.startsWith('database-') && action !== 'database-integrity-check' && action !== 'database-export-snapshot') {
    throw new Error('قاعدة الاستيراد الظلية لا تسمح بعمليات CRUD عامة؛ التعديل الوحيد المسموح هو استيراد JSON ذري عبر الإجراء المخصص.');
  }
  if (action === 'stage-b5-core-probe') return runStageB5CoreProbe(payload);
  if (action === 'stage-b52-stability-probe') {
    if (payload.databaseName !== STAGE_B52_DATABASE) throw new Error('إجراء B5.2 محصور في قاعدة Probe المعزولة فقط.');
    return runStageB52StabilityProbe(requireOperationalDatabase(payload.databaseName), payload);
  }
  if (action === 'stage-b52-timeout-probe') {
    if (payload.databaseName !== STAGE_B52_DATABASE) throw new Error('اختبار المهلة محصور في قاعدة Probe المعزولة فقط.');
    const delayMs = Math.max(50, Math.min(250, Number(payload.delayMs) || 120));
    await new Promise(resolve => setTimeout(resolve, delayMs));
    return { delayed: true, delayMs, databaseName: STAGE_B52_DATABASE, businessDataTouched: false, liveWritesEnabled: false };
  }
  if (action === 'hello') return { workerVersion: WORKER_BUILD_VERSION, workerType: 'DedicatedWorker', opfsSyncAccessHandle: typeof FileSystemFileHandle !== 'undefined' && typeof FileSystemFileHandle.prototype?.createSyncAccessHandle === 'function', runtimeVersion: RUNTIME_VERSION, engineVersion: SQLITE_ENGINE_VERSION, bridgeProtocol: 13, originLockRequired: true, liveWritesEnabled: true, storageBackends: browserVfsAdapter?.availableBackends || [], storageBackend: activeStorageBackend, supportedStages: ['R6.3-multitab-idle-session', 'R4.9-lossless-open-world-json-import-preservation', 'C1-license-sqlite', 'json-backup-compatibility', 'manual-release-update'] };
  if (action === 'inspect') return { ...(await inspectRuntime()), licenseDatabaseOpened: Boolean(licenseDb), licenseDatabaseName: licenseDb ? LICENSE_DATABASE_NAME : null, liveBusinessWritesEnabled: false };
  if (action === 'smoke-test') return runSmokeTest();
  if (action === 'license-db-open') return openLicenseDatabase(payload.installationId);
  if (action === 'license-db-read') return readLicenseState(payload);
  if (action === 'license-db-activate') return activateLocalLicense(payload.record);
  if (action === 'license-db-touch') return touchLicenseClock(payload.data);
  if (action === 'license-db-inspect') return inspectLicenseDatabase(payload);
  if (action === 'license-db-close') return closeLicenseDatabase();
  if (action === 'license-db-read-atomic') return withAtomicLicenseDatabase(payload.installationId, () => readLicenseState(payload));
  if (action === 'license-db-activate-atomic') return withAtomicLicenseDatabase(payload.record?.installationId, () => activateLocalLicense(payload.record));
  if (action === 'license-db-touch-atomic') return withAtomicLicenseDatabase(payload.data?.installationId, () => touchLicenseClock(payload.data));
  if (action === 'license-db-inspect-atomic') return withAtomicLicenseDatabase(payload.installationId, () => inspectLicenseDatabase(payload));
  if (action === 'open-database') return openOperationalDatabase(payload.databaseName);
  if (action === 'import-json-stage') return importJsonIntoShadow(payload);
  if (action === 'database-restore-exact') throw new Error('طريقة الاستعادة الأرشيفية القديمة معطلة. استخدم الاستيراد التشغيلي الدفعي الكامل.');
  if (action === 'database-restore-sqlite-batched') return restoreSQLiteSnapshotBatched(payload, reportProgress);
  if (action === 'database-import-json-batch') {
    if (payload.databaseName !== CLEAN_DATABASE_NAME) throw new Error('استيراد JSON محصور في قاعدة الأعمال المحلية المعتمدة.');
    const db = requireOperationalDatabase(CLEAN_DATABASE_NAME);
    return importJsonBackupBatched(db, payload, validateDomainRecord, { onProgress: reportProgress });
  }
  if (action === 'database-export-snapshot') return exportDatabaseSnapshot(payload);
  if (action === 'database-storage-stats') return { ...readDatabaseStorageStats(requireOperationalDatabase(payload.databaseName)), lastExport: lastExportStats };
  if (action === 'open-clean-database') {
    if (operationalDatabaseName && operationalDatabaseName !== CLEAN_DATABASE_NAME) throw new Error('أغلق قاعدة الفحص الأخرى أولًا قبل تهيئة قاعدة المحرك النظيفة.');
    return openOperationalDatabase(CLEAN_DATABASE_NAME);
  }
  if (action === 'inspect-clean-database') return inspectCleanDatabase();
  if (action === 'close-clean-database') return closeOperationalDatabase(CLEAN_DATABASE_NAME);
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
  if (action === 'database-has-store') {
    const db = requireOperationalDatabase(payload.databaseName);
    return { supported: hasStore(db, payload.storeName) };
  }
  if (action === 'database-validate-record') {
    const db = requireOperationalDatabase(payload.databaseName);
    return validateDomainRecord(db, payload.storeName, payload.record);
  }
  if (action === 'database-delete-policy') {
    const db = requireOperationalDatabase(payload.databaseName);
    return inspectDeletePolicy(db, payload.storeName, payload.recordId);
  }
  if (action === 'database-has-index') {
    const db = requireOperationalDatabase(payload.databaseName);
    return { supported: hasIndex(db, payload.storeName, payload.indexName) };
  }
  if (action === 'database-startup-check') {
    const db = requireOperationalDatabase(payload.databaseName);
    const rows = [];
    // quick_check(1) is intended for every app start. The full integrity_check
    // remains available for explicit diagnostics and backup verification.
    db.exec({ sql: 'PRAGMA quick_check(1);', rowMode: 'object', resultRows: rows });
    const value = rows[0]?.quick_check || Object.values(rows[0] || {})[0] || null;
    return { quickCheck: value, passed: value === 'ok', businessDatabase: payload.databaseName === CLEAN_DATABASE_NAME, liveWritesEnabled: payload.databaseName === CLEAN_DATABASE_NAME };
  }
  if (action === 'database-integrity-check') {
    const db = requireOperationalDatabase(payload.databaseName);
    const rows = [];
    db.exec({ sql: 'PRAGMA integrity_check;', rowMode: 'object', resultRows: rows });
    const value = rows[0]?.integrity_check || Object.values(rows[0] || {})[0] || null;
    return { integrityCheck: value, passed: value === 'ok', businessDatabase: payload.databaseName === CLEAN_DATABASE_NAME, liveWritesEnabled: payload.databaseName === CLEAN_DATABASE_NAME };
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
  if (action === 'stage5b-shadow-begin') {
    const db = assertStage5Database(payload.databaseName);
    return stage5bShadowBegin(db, payload);
  }
  if (action === 'stage5b-shadow-write-batch') {
    const db = assertStage5Database(payload.databaseName);
    return stage5bShadowWriteBatch(db, payload.runId, payload.rows);
  }
  if (action === 'stage5b-shadow-finalize') {
    const db = assertStage5Database(payload.databaseName);
    return stage5bShadowFinalize(db, payload.runId, payload.summaryHmac, payload.stores);
  }
  if (action === 'stage5b-shadow-readback-page') {
    const db = assertStage5Database(payload.databaseName);
    return stage5bShadowReadbackPage(db, payload.runId, payload.storeName, payload.offset, payload.limit);
  }
  if (action === 'stage5b-shadow-inspect') {
    const db = assertStage5Database(payload.databaseName);
    return stage5bShadowInspect(db, payload.runId);
  }
  if (action === 'stage5b-shadow-discard') {
    const db = assertStage5Database(payload.databaseName);
    return stage5bShadowDiscard(db, payload.runId);
  }
  if (action === 'stage5-shadow-start') {
    const db = assertStage5Database(payload.databaseName);
    return stage5ShadowStart(db, payload.summary);
  }
  if (action === 'stage5-shadow-write-batch') {
    const db = assertStage5Database(payload.databaseName);
    return stage5ShadowWriteBatch(db, payload.runId, payload.rows);
  }
  if (action === 'stage5-shadow-readback') {
    const db = assertStage5Database(payload.databaseName);
    return stage5ShadowReadback(db, payload.runId);
  }
  throw new Error(`طلب غير معروف لمحرك SQLite: ${action}`);
}

self.onmessage = messageEvent => {
  const request = messageEvent.data || {};
  const requestId = request.requestId;
  commandQueue = commandQueue.then(async () => {
    try {
      const result = await dispatch(request.action, request.payload || {}, progress => self.postMessage({ requestId, progress }));
      if (result instanceof Uint8Array) self.postMessage({ requestId, ok: true, result }, [result.buffer]);
      else self.postMessage({ requestId, ok: true, result });
    } catch (error) {
      self.postMessage({ requestId, ok: false, error: errorPayload(error) });
    }
  });
};
