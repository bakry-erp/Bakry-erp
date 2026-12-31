/* Bakry ERP typed SQLite Repository Runtime — V9.4.21 R6.5 HF65 / production schema v8. */
(() => {
  'use strict';

  const DATABASE_NAME = 'bakry_erp_clean_local_v1.sqlite';
  const registry = window.BakrySQLiteModuleRegistry;
  const contracts = window.BakrySQLiteRepositoryContracts;
  const WRITE_OPERATIONS_ENABLED = true;
  let opened = false;
  let opening = null;
  let openedSchemaVersion = 0;

  if (!registry || !contracts || !window.BakrySQLiteBridge) {
    throw new Error('SQLite Repository Runtime يحتاج Contracts وRegistry وBridge قبل تحميله.');
  }

  function assertWritableModule(module) {
    if (module.kind === 'derived' || module.aliasOf) {
      throw new Error(`النظام ${module.id} مشتق أو Alias؛ لا يمتلك عمليات كتابة مباشرة.`);
    }
  }

  function writesDisabledError() {
    const error = new Error('عمليات الكتابة التجارية في SQLite ما زالت معطلة حتى اكتمال B4 وB5 والاعتماد الصريح. لم يتم إرسال أي كتابة.');
    error.name = 'WritesDisabledError';
    return error;
  }

  async function ensureOpen() {
    if (opened) return true;
    if (opening) return opening;
    opening = (async () => {
      const bridge = window.BakrySQLiteBridge;
      await bridge.connect();
      const state = bridge.status();
      const nativeReady = state.desktopNative === true && state.nativeReady === true && state.workerType === 'LocalFastAPI'
        && state.sourceEngine === 'SQLite Native/Python';
      const browserReady = (state.originLockHeld === true || state.sharedOwnerConnected === true)
        && state.workerType === 'DedicatedWorker' && state.sourceEngine === 'SQLite WASM/OPFS';
      if (state.connected !== true || (!nativeReady && !browserReady) || state.liveWritesEnabled !== true) {
        throw new Error('تعذر تأكيد محرك SQLite المحلي أو تفعيل الكتابة.');
      }
      const result = await bridge.openCleanDatabase();
      const schemaVersion = Number(result?.schemaVersion);
      if (result?.opened !== true || result?.databaseName !== DATABASE_NAME || result?.liveWritesEnabled !== true || !Number.isSafeInteger(schemaVersion) || schemaVersion < registry.schemaCatalog.currentSchemaVersion) {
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
      const result = await bridge.request('database-has-store', { databaseName: DATABASE_NAME, storeName });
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

  async function validateRecord(module, store, record) {
    if (!module.stores.includes(store)) throw new Error(`المخزن ${store} غير تابع للنظام ${module.id}.`);
    if (module.kind === 'derived') throw new Error(`النظام المشتق ${module.id} للقراءة فقط.`);
    await ensureOpen();
    await assertStoresAvailable([store]);
    return window.BakrySQLiteBridge.request('database-validate-record', {
      databaseName: DATABASE_NAME, storeName: store, record
    }, 30000);
  }

  function createRepository(moduleId) {
    const module = registry.get(moduleId);
    const primaryStore = module.primaryStore;
    const assertStore = store => {
      const target = store || primaryStore;
      if (!target) throw new Error(`النظام ${moduleId} يحتاج تحديد مخزن.`);
      if (!module.stores.includes(target)) throw new Error(`المخزن ${target} غير معلن ضمن عقد النظام ${moduleId}.`);
      return target;
    };
    const readOne = async (key, store = primaryStore) => {
      const target = assertStore(store);
      const result = await executeRead(moduleId, [{ store: target, method: 'get', key }]);
      return result[0];
    };
    const readMany = async ({ store = primaryStore, limit } = {}) => {
      const target = assertStore(store);
      const operation = { store: target, method: 'getAll' };
      if (limit !== undefined) operation.count = limit;
      const result = await executeRead(moduleId, [operation]);
      return result[0] || [];
    };
    const count = async (store = primaryStore) => {
      const target = assertStore(store);
      const result = await executeRead(moduleId, [{ store: target, method: 'count' }]);
      return Number(result[0] || 0);
    };
    const readByIndex = async (indexName, query, { store = primaryStore, firstOnly = false, limit } = {}) => {
      const target = assertStore(store);
      const allowed = module.indexes[target] || [];
      if (!allowed.includes(indexName)) throw new Error(`الفهرس ${indexName} غير معلن ضمن عقد النظام ${moduleId}.`);
      const operation = { store: target, method: firstOnly ? 'getByIndex' : 'getAllByIndex', indexName, query };
      if (!firstOnly && limit !== undefined) operation.count = limit;
      const result = await executeRead(moduleId, [operation]);
      return result[0];
    };
    const countByIndex = async (indexName, query, { store = primaryStore } = {}) => {
      const target = assertStore(store);
      if (!(module.indexes[target] || []).includes(indexName)) throw new Error(`الفهرس ${indexName} غير معلن ضمن عقد النظام ${moduleId}.`);
      const result = await executeRead(moduleId, [{ store: target, method: 'countByIndex', indexName, query }]);
      return Number(result[0] || 0);
    };
    const readSnapshot = async () => {
      const operations = module.stores.map(store => ({ store, method: 'getAll' }));
      const result = await executeRead(moduleId, operations);
      return Object.freeze(Object.fromEntries(module.stores.map((store, index) => [store, result[index] || []])));
    };

    const prepareCreate = async (record, { store = primaryStore } = {}) => {
      assertWritableModule(module);
      const target = assertStore(store);
      if (!record || typeof record !== 'object' || Array.isArray(record)) throw new TypeError('بيانات الإنشاء يجب أن تكون سجلًا.');
      if (record.id !== undefined && record.id !== null) throw new TypeError('إنشاء السجل يولّد المعرف من SQLite؛ لا تمرر id يدويًا.');
      const generatedId = window.MotoDB?.makeCloudLocalId?.();
      if (!Number.isSafeInteger(Number(generatedId)) || Number(generatedId) <= 0) throw new Error('تعذر إنشاء معرف SQLite ثابت للسجل الجديد.');
      const validation = await validateRecord(module, target, { ...record, id: Number(generatedId) });
      return Object.freeze({ planType: 'bakry-sqlite-write-plan', planVersion: 1, moduleId, schemaVersion: openedSchemaVersion, store: target, method: 'add', record: validation.record, projection: validation.projection, validated: true });
    };
    const prepareUpdate = async (id, patch, { store = primaryStore } = {}) => {
      assertWritableModule(module);
      const target = assertStore(store);
      if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) throw new TypeError('معرف التعديل يجب أن يكون عددًا صحيحًا موجبًا.');
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError('بيانات التعديل يجب أن تكون سجلًا.');
      if (patch.id !== undefined && Number(patch.id) !== Number(id)) throw new Error('لا يمكن تغيير هوية السجل أثناء التعديل.');
      const current = await readOne(Number(id), target);
      if (!current) throw new Error(`السجل ${id} غير موجود في ${target}.`);
      const merged = { ...current, ...patch, id: Number(id) };
      const validation = await validateRecord(module, target, merged);
      return Object.freeze({ planType: 'bakry-sqlite-write-plan', planVersion: 1, moduleId, schemaVersion: openedSchemaVersion, store: target, method: 'put', record: validation.record, projection: validation.projection, validated: true });
    };
    const prepareDelete = async (id, { store = primaryStore } = {}) => {
      assertWritableModule(module);
      const target = assertStore(store);
      if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) throw new TypeError('معرف الحذف يجب أن يكون عددًا صحيحًا موجبًا.');
      await ensureOpen();
      const policy = await window.BakrySQLiteBridge.request('database-delete-policy', { databaseName: DATABASE_NAME, storeName: target, recordId: Number(id) }, 30000);
      if (!policy?.allowed) {
        const detail = policy?.blockers?.length ? ` مراجع: ${policy.blockers.map(item => `${item.sourceStore} (${item.count})`).join('، ')}.` : '';
        throw new Error(`${policy?.reason || 'سياسة الحذف تمنع العملية.'}${detail}`);
      }
      const existing = await readOne(Number(id), target);
      if (!existing) throw new Error(`السجل ${id} غير موجود في ${target}.`);
      return Object.freeze({ planType: 'bakry-sqlite-write-plan', planVersion: 1, moduleId, schemaVersion: openedSchemaVersion, store: target, method: 'delete', key: Number(id), validated: true, deletePolicy: policy });
    };

    const executePrepared = async plan => {
      assertWritableModule(module);
      if (!plan || plan.planType !== 'bakry-sqlite-write-plan' || plan.planVersion !== 1 || plan.moduleId !== moduleId || plan.schemaVersion !== openedSchemaVersion || plan.validated !== true) {
        throw new Error('خطة كتابة SQLite غير صالحة أو صادرة عن مخطط مختلف.');
      }
      await ensureOpen();
      let operation;
      if (plan.method === 'add') operation = { store: assertStore(plan.store), method: 'add', value: plan.record };
      else if (plan.method === 'put') operation = { store: assertStore(plan.store), method: 'put', value: plan.record };
      else if (plan.method === 'delete') {
        const fresh = await window.BakrySQLiteBridge.request('database-delete-policy', { databaseName: DATABASE_NAME, storeName: assertStore(plan.store), recordId: Number(plan.key) }, 30000);
        if (!fresh?.allowed) throw new Error(fresh?.reason || 'سياسة الحذف تمنع العملية.');
        operation = { store: assertStore(plan.store), method: 'delete', key: Number(plan.key) };
      } else throw new Error('نوع خطة الكتابة غير مدعوم.');
      const auditStore = 'audit_logs';
      let audit = null;
      if (plan.store !== auditStore) {
        const auditId = window.MotoDB?.makeCloudLocalId?.();
        if (!Number.isSafeInteger(Number(auditId)) || Number(auditId) <= 0) throw new Error('تعذر تجهيز سجل التدقيق للكتابة المنفذة عبر Repository.');
        const now = new Date();
        const timestamp = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
        const row = plan.record || (plan.method === 'delete' ? { id: plan.key } : {});
        const verb = plan.method === 'add' ? 'إضافة' : plan.method === 'put' ? 'تعديل' : 'حذف';
        audit = {
          id: Number(auditId), timestamp, user: String(window.currentRole || 'غير محدد'),
          action: `${verb} ${module.title}`,
          details: `${verb} سجل في ${module.title} عبر SQLite Repository (المعرف ${Number(row.id || plan.key)}).`,
          moduleId, entityKind: String(plan.store), entityId: String(row.id || plan.key || ''),
          correlationId: window.MotoDB.makeRecordUuid(), operationOutcome: 'success', auditSource: 'sqlite-repository-transaction',
          _cloudUuid: window.MotoDB.makeRecordUuid(), _cloudRevision: 0
        };
      }
      const operations = [operation];
      if (audit) operations.push({ store: auditStore, method: 'add', value: audit });
      const result = await window.BakrySQLiteBridge.request('database-execute', {
        databaseName: DATABASE_NAME, operations, options: { mode: 'readwrite' }
      }, 90000);
      window.MotoDB?._rememberAutomaticAudit?.(audit);
      return result?.[0] ?? true;
    };
    const create = async (record, options = {}) => {
      const plan = await prepareCreate(record, options);
      return executePrepared(plan);
    };
    const update = async (id, patch, options = {}) => {
      const plan = await prepareUpdate(id, patch, options);
      return executePrepared(plan);
    };
    const remove = async (id, options = {}) => {
      const plan = await prepareDelete(id, options);
      return executePrepared(plan);
    };

    return Object.freeze({
      module, readOne, readMany, count, readByIndex, countByIndex, readSnapshot,
      validate: (record, options = {}) => validateRecord(module, assertStore(options.store), record),
      prepareCreate, prepareUpdate, prepareDelete,
      create, update, remove, executePrepared,
      get writesEnabled() { return WRITE_OPERATIONS_ENABLED; },
      get writePlansEnabled() { return true; }
    });
  }

  async function close() {
    if (!opened) return { closed: false, alreadyClosed: true };
    // This runtime shares the canonical business DB and Worker with MotoDB.
    // A diagnostics consumer must not close the database/worker while the live
    // application still owns it.
    if (window.MotoDB?._sqliteReady === true && window.MotoDB?.db?.name === DATABASE_NAME) {
      return { closed: false, sharedDatabaseKeptOpen: true, databaseName: DATABASE_NAME };
    }
    let result = { closed: true };
    try { result = await window.BakrySQLiteBridge.closeCleanDatabase(); }
    finally {
      opened = false;
      openedSchemaVersion = 0;
      // Worker lifetime is page-scoped; only the bridge's pagehide lifecycle may
      // terminate it. Releasing it here would also invalidate independent users.
    }
    return result;
  }

  window.BakrySQLiteRepositoryRuntime = Object.freeze({
    version: '4.0.0',
    get schemaVersion() { return openedSchemaVersion || registry.schemaCatalog.currentSchemaVersion; },
    databaseName: DATABASE_NAME,
    writesEnabled: WRITE_OPERATIONS_ENABLED,
    connect: ensureOpen,
    close,
    createRepository,
    listModules: () => registry.list(),
    getModule: id => registry.get(id),
    status: () => Object.freeze({ opened, opening: Boolean(opening), databaseName: DATABASE_NAME, schemaVersion: openedSchemaVersion || null, writesEnabled: WRITE_OPERATIONS_ENABLED, writePlansEnabled: true, indexedDbAccess: false, provider: 'sqlite', stage: 'production-local-sqlite' })
  });
})();
