/* Bakry ERP page-data router — V9.3.82 / Stage B4.
 * Keeps the current MotoDB provider as the production default while routing all
 * business-page CRUD entry points through one switchable boundary. The SQLite
 * candidate is read-only until Stage B5 and explicit approval.
 */
(() => {
  'use strict';

  const db = window.MotoDB;
  const runtime = window.BakrySQLiteRepositoryRuntime;
  const registry = window.BakrySQLiteModuleRegistry;
  if (!db || !runtime || !registry) {
    throw new Error('B4 Data Router يحتاج MotoDB وSQLite Repository Runtime وModule Registry.');
  }

  const SQLITE_READONLY = 'sqlite-readonly';
  const LEGACY_PROVIDER = 'motodb';
  const original = new Map();
  let provider = LEGACY_PROVIDER;
  let providerSwitchAt = null;

  function writeBlockedError(method) {
    const error = new Error(`تم إيقاف ${method} لأن SQLite تعمل حاليًا بوضع القراءة فقط. لن يتم تحويل أي كتابة إلى IndexedDB أو SQLite قبل اكتمال B5 والاعتماد الصريح.`);
    error.name = 'WritesDisabledError';
    return error;
  }

  function repositoryForStore(storeName) {
    const store = String(storeName || '');
    const candidates = registry.list().filter(module => module.stores.includes(store));
    if (!candidates.length) throw new Error(`لا يوجد Repository مسجل للمخزن: ${store || '(فارغ)'}.`);
    const metadata = registry.schemaCatalog.getStore(store);
    const ownerId = metadata?.ownerModule;
    candidates.sort((left, right) => {
      const score = module => (module.id === ownerId ? 100 : 0)
        + (module.primaryStore === store ? 30 : 0)
        + (module.kind === 'entity' ? 20 : module.kind === 'aggregate' ? 10 : 0)
        - (module.aliasOf ? 50 : 0);
      return score(right) - score(left);
    });
    return runtime.createRepository(candidates[0].id);
  }

  async function readAll(storeName) {
    return repositoryForStore(storeName).readMany({ store: storeName });
  }

  async function readOne(storeName, id) {
    return (await repositoryForStore(storeName).readOne(Number(id), storeName)) ?? null;
  }

  async function readByIndex(storeName, indexName, key) {
    return repositoryForStore(storeName).readByIndex(indexName, key, { store: storeName });
  }

  async function readSnapshot(storeNames) {
    const names = Array.isArray(storeNames) ? [...new Set(storeNames.map(String))] : [...(db.stores || [])];
    const entries = await Promise.all(names.map(async name => [name, await readAll(name)]));
    return Object.fromEntries(entries);
  }

  function wrapRead(method, sqliteHandler) {
    const fn = db[method];
    if (typeof fn !== 'function') return;
    original.set(method, fn);
    db[method] = function routedRead(...args) {
      if (provider === SQLITE_READONLY) return sqliteHandler(...args);
      return fn.apply(this, args);
    };
  }

  function wrapWrite(method) {
    const fn = db[method];
    if (typeof fn !== 'function') return;
    original.set(method, fn);
    db[method] = function routedWrite(...args) {
      if (provider === SQLITE_READONLY) return Promise.reject(writeBlockedError(method));
      return fn.apply(this, args);
    };
  }

  // Business-page reads. Existing page modules keep their familiar method names.
  wrapRead('getAll', storeName => readAll(storeName));
  wrapRead('getById', (storeName, id) => readOne(storeName, id));
  wrapRead('getAllByIndex', (storeName, indexName, key) => readByIndex(storeName, indexName, key));
  wrapRead('getSnapshot', storeNames => readSnapshot(storeNames));

  // Guard ordinary and transactional business writes so no split-provider write can occur.
  [
    'add', 'addBatch', 'update', 'updateBatch', 'delete', 'deleteSaleCascade',
    'applyInstallmentScheduleChange', 'applyInstallmentPaymentBatch', 'applyDataConsistencyBatch',
    '_addUnlocked', '_addBatchUnlocked', '_updateUnlocked', '_updateBatchUnlocked',
    '_deleteUnlocked', '_deleteSaleCascadeUnlocked', '_applyDataConsistencyBatchUnlocked',
    '_applyInstallmentScheduleChangeUnlocked', '_applyInstallmentPaymentBatchUnlocked',
    'rawPut', 'rawApplyRemoteBatch', 'rawDelete',
    'clearAll', 'clearTenantReplicaForCloudRestore', 'clearVerifiedTenantPartition'
  ].forEach(wrapWrite);

  async function selectProvider(nextProvider) {
    const next = String(nextProvider || '');
    if (next === LEGACY_PROVIDER) {
      provider = LEGACY_PROVIDER;
      providerSwitchAt = new Date().toISOString();
      // Release OPFS/Web Lock when leaving the SQLite preview route.
      await runtime.close().catch(() => {});
      return status();
    }
    if (next !== SQLITE_READONLY) throw new TypeError(`مزود البيانات غير مدعوم: ${next}`);
    if (runtime.writesEnabled !== false) throw new Error('تعذر اختيار SQLite: حاجز الكتابة ليس مغلقًا.');
    await runtime.connect();
    if (runtime.schemaVersion < registry.schemaCatalog.currentSchemaVersion) {
      await runtime.close().catch(() => {});
      throw new Error('مخطط SQLite أقدم من المخطط المطلوب للربط.');
    }
    provider = SQLITE_READONLY;
    providerSwitchAt = new Date().toISOString();
    return status();
  }

  function status() {
    return Object.freeze({
      provider,
      legacyProvider: LEGACY_PROVIDER,
      sqliteCandidateProvider: SQLITE_READONLY,
      sqliteWritesEnabled: runtime.writesEnabled === true,
      providerSwitchAt,
      stage: 'B4-page-data-router',
      activeProviderIsSQLite: provider === SQLITE_READONLY,
      indexedDbAccessByBusinessReads: provider !== SQLITE_READONLY,
      note: provider === SQLITE_READONLY
        ? 'قراءات الأعمال تمر إلى SQLite فقط؛ كل الكتابات التجارية محظورة.'
        : 'الصفحات تمر عبر حد التوجيه، ومزود MotoDB القديم يظل نشطًا حتى اعتماد B5.'
    });
  }

  window.BakrySQLitePageDataRouter = Object.freeze({
    version: '9.3.82',
    selectProvider,
    status,
    repositoryForStore,
    readAll,
    readOne,
    readByIndex,
    readSnapshot,
    writesBlocked: true
  });
})();
