/* Bakry ERP SQLite read-only Repository Runtime — V9.3.80 / Schema v2. */
(() => {
  'use strict';

  const DATABASE_NAME = 'bakry_erp_clean_local_v1.sqlite';
  const registry = window.BakrySQLiteModuleRegistry;
  const contracts = window.BakrySQLiteRepositoryContracts;
  let opened = false;
  let opening = null;
  let openedSchemaVersion = 0;

  if (!registry || !contracts || !window.BakrySQLiteBridge) {
    throw new Error('SQLite Repository Runtime يحتاج Contracts وRegistry وBridge قبل تحميله.');
  }

  async function ensureOpen() {
    if (opened) return true;
    if (opening) return opening;
    opening = (async () => {
      const bridge = window.BakrySQLiteBridge;
      await bridge.connect();
      const state = bridge.status();
      if (!state.originLockHeld || state.workerType !== 'DedicatedWorker' || state.liveWritesEnabled !== false) {
        throw new Error('تعذر تأكيد ملكية قفل SQLite أو وضع منع الكتابة الحية.');
      }
      const result = await bridge.openCleanDatabase();
      const schemaVersion = Number(result?.schemaVersion);
      if (result?.opened !== true || result?.databaseName !== DATABASE_NAME || !Number.isSafeInteger(schemaVersion) || schemaVersion < registry.schemaCatalog.currentSchemaVersion) {
        throw new Error('لم يتم فتح قاعدة SQLite النظيفة أو أن مخططها أقدم من المخطط الذي تتطلبه الوحدات.');
      }
      openedSchemaVersion = schemaVersion;
      opened = true;
      return true;
    })().finally(() => { opening = null; });
    return opening;
  }

  async function assertStoresAvailable(stores) {
    const bridge = window.BakrySQLiteBridge;
    for (const storeName of stores) {
      const result = await bridge.request('database-has-store', { storeName });
      if (result?.supported !== true) {
        throw new Error(`مخزن SQLite (${storeName}) غير موجود في إصدار المخطط الحالي. أضف ترحيل مخطط مستقلًا قبل تفعيل هذا النظام.`);
      }
    }
  }

  async function executeRead(moduleId, operations) {
    const module = registry.get(moduleId);
    const safeOperations = operations.map(operation => contracts.assertReadOperation(operation, module.stores));
    if (!safeOperations.length) return [];
    await ensureOpen();
    await assertStoresAvailable([...new Set(safeOperations.map(operation => operation.store))]);
    return window.BakrySQLiteBridge.request('database-execute', {
      databaseName: DATABASE_NAME,
      operations: safeOperations,
      options: { mode: 'readonly' }
    }, 90000);
  }

  function createRepository(moduleId) {
    const module = registry.get(moduleId);
    const primaryStore = module.primaryStore;
    const readOne = async (key, store = primaryStore) => {
      if (!store) throw new Error(`النظام ${moduleId} لا يحدد مخزنًا أساسيًا.`);
      const result = await executeRead(moduleId, [{ store, method: 'get', key }]);
      return result[0];
    };
    const readMany = async ({ store = primaryStore, limit } = {}) => {
      if (!store) throw new Error(`النظام ${moduleId} يحتاج تحديد مخزن للقراءة.`);
      const operation = { store, method: 'getAll' };
      if (limit !== undefined) operation.count = limit;
      const result = await executeRead(moduleId, [operation]);
      return result[0] || [];
    };
    const count = async (store = primaryStore) => {
      if (!store) throw new Error(`النظام ${moduleId} يحتاج تحديد مخزن للعد.`);
      const result = await executeRead(moduleId, [{ store, method: 'count' }]);
      return Number(result[0] || 0);
    };
    const readByIndex = async (indexName, query, { store = primaryStore, firstOnly = false } = {}) => {
      if (!store) throw new Error(`النظام ${moduleId} يحتاج تحديد مخزن للفهرس.`);
      const allowed = module.indexes[store] || [];
      if (!allowed.includes(indexName)) throw new Error(`الفهرس ${indexName} غير معلن ضمن عقد النظام ${moduleId}.`);
      const result = await executeRead(moduleId, [{ store, method: firstOnly ? 'getByIndex' : 'getAllByIndex', indexName, query }]);
      return result[0];
    };
    const readSnapshot = async () => {
      const operations = module.stores.map(store => ({ store, method: 'getAll' }));
      const result = await executeRead(moduleId, operations);
      return Object.freeze(Object.fromEntries(module.stores.map((store, index) => [store, result[index] || []])));
    };

    return Object.freeze({
      module,
      readOne,
      readMany,
      count,
      readByIndex,
      readSnapshot,
      get writesEnabled() { return false; }
    });
  }

  async function close() {
    if (!opened) return { closed: false, alreadyClosed: true };
    let result = { closed: true };
    try { result = await window.BakrySQLiteBridge.closeCleanDatabase(); }
    finally {
      opened = false;
      openedSchemaVersion = 0;
      window.BakrySQLiteBridge.close();
    }
    return result;
  }

  window.BakrySQLiteRepositoryRuntime = Object.freeze({
    version: '2.0.0',
    get schemaVersion() { return openedSchemaVersion || registry.schemaCatalog.currentSchemaVersion; },
    databaseName: DATABASE_NAME,
    writesEnabled: false,
    connect: ensureOpen,
    close,
    createRepository,
    listModules: () => registry.list(),
    getModule: id => registry.get(id),
    status: () => Object.freeze({ opened, opening: Boolean(opening), databaseName: DATABASE_NAME, schemaVersion: openedSchemaVersion || null, writesEnabled: false, indexedDbAccess: false })
  });
})();
