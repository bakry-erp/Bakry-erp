/* Bakry ERP SQLite Repository Contracts — V9.3.88 / Schema v4. */
(() => {
  'use strict';

  const MODULE_ID = /^[a-z][a-z0-9-]{1,63}$/;
  const STORE_NAME = /^[a-z][a-z0-9_]{1,63}$/;
  const MODULE_KINDS = new Set(['entity', 'aggregate', 'derived']);
  const READ_METHODS = new Set(['get', 'getAll', 'count', 'getAllByIndex', 'getByIndex', 'countByIndex']);
  const KNOWN_STORES = Object.freeze([
    'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales', 'installments',
    'transactions', 'supplier_dues', 'audit_logs', 'branches', 'defaults', 'traffic',
    'notifications', 'collection_notes', 'outgoing_records', 'purchases', 'purchase_items', 'sale_guarantors', 'cases_records', 'local_licenses'
  ]);

  function assert(condition, message, Type = TypeError) {
    if (!condition) throw new Type(message);
  }

  function cleanString(value, label, max = 120) {
    assert(typeof value === 'string', `${label} يجب أن يكون نصًا.`);
    const normalized = value.trim();
    assert(normalized.length > 0 && normalized.length <= max, `${label} فارغ أو أطول من المسموح.`);
    return normalized;
  }

  function normalizeList(value, label, pattern) {
    assert(Array.isArray(value), `${label} يجب أن يكون قائمة.`);
    const result = [...new Set(value.map(item => cleanString(item, label, 64)))];
    for (const item of result) assert(pattern.test(item), `قيمة غير صالحة في ${label}: ${item}`);
    return result;
  }

  function normalizeDescriptor(input) {
    assert(input && typeof input === 'object' && !Array.isArray(input), 'تعريف النظام غير صالح.');
    const id = cleanString(input.id, 'معرّف النظام', 64);
    assert(MODULE_ID.test(id), `معرّف النظام غير صالح: ${id}`);
    const kind = input.kind || 'entity';
    assert(MODULE_KINDS.has(kind), `نوع النظام غير مدعوم: ${kind}`);

    const stores = normalizeList(input.stores || [], 'مخازن النظام', STORE_NAME);
    const dependencies = normalizeList(input.dependencies || [], 'اعتماديات النظام', MODULE_ID);
    const primaryStore = input.primaryStore == null ? null : cleanString(input.primaryStore, 'المخزن الأساسي', 64);
    if (primaryStore !== null) {
      assert(STORE_NAME.test(primaryStore), 'اسم المخزن الأساسي غير صالح.');
      assert(stores.includes(primaryStore), 'المخزن الأساسي يجب أن يكون ضمن مخازن النظام.');
    }
    if (kind === 'entity') assert(primaryStore, `النظام ${id} يحتاج مخزنًا أساسيًا.`);
    if (kind === 'derived') assert(dependencies.length > 0, `النظام المشتق ${id} يحتاج اعتماديات معلنة.`);
    assert(stores.length > 0 || kind === 'derived', `النظام ${id} يحتاج مخزنًا واحدًا على الأقل.`);

    const indexes = {};
    if (input.indexes !== undefined) {
      assert(input.indexes && typeof input.indexes === 'object' && !Array.isArray(input.indexes), 'تعريف الفهارس غير صالح.');
      for (const [store, names] of Object.entries(input.indexes)) {
        assert(stores.includes(store), `الفهرس معلن لمخزن غير تابع للنظام: ${store}`);
        indexes[store] = normalizeList(names, `فهارس ${store}`, /^[a-z][a-zA-Z0-9]{0,63}$/);
      }
    }

    const schemaVersion = Number(input.schemaVersion ?? 1);
    assert(Number.isSafeInteger(schemaVersion) && schemaVersion > 0, 'إصدار مخطط النظام يجب أن يكون عددًا صحيحًا موجبًا.');
    const descriptor = {
      id,
      title: cleanString(input.title || id, 'اسم النظام', 120),
      kind,
      stores,
      primaryStore,
      dependencies,
      indexes,
      schemaVersion,
      status: input.status || 'foundation',
      aliasOf: input.aliasOf ? cleanString(input.aliasOf, 'النظام المرجعي', 64) : null,
      migrationKey: input.migrationKey ? cleanString(input.migrationKey, 'مفتاح الترحيل', 100) : null,
      description: input.description ? cleanString(input.description, 'وصف النظام', 500) : '',
      writesEnabled: false
    };
    return Object.freeze({
      ...descriptor,
      stores: Object.freeze([...descriptor.stores]),
      dependencies: Object.freeze([...descriptor.dependencies]),
      indexes: Object.freeze(Object.fromEntries(Object.entries(descriptor.indexes).map(([key, names]) => [key, Object.freeze([...names])]))),
    });
  }

  function assertReadOperation(operation, allowedStores) {
    assert(operation && typeof operation === 'object' && !Array.isArray(operation), 'عملية Repository غير صالحة.');
    const store = cleanString(operation.store, 'اسم المخزن', 64);
    assert(STORE_NAME.test(store), 'اسم المخزن غير صالح.');
    assert(allowedStores.includes(store), `المخزن ${store} غير معلن ضمن هذا النظام.`, Error);
    const method = cleanString(operation.method, 'نوع العملية', 32);
    assert(READ_METHODS.has(method), `عملية ${method} غير مسموح بها في واجهة القراءة فقط.`, Error);
    if (['get', 'getByIndex'].includes(method)) assert(Object.hasOwn(operation, 'key') || Object.hasOwn(operation, 'query'), `عملية ${method} تحتاج مفتاحًا أو استعلامًا.`);
    if (['getAllByIndex', 'getByIndex', 'countByIndex'].includes(method)) {
      const declared = operation.indexName;
      assert(typeof declared === 'string' && declared.length > 0, 'عملية الفهرس تحتاج اسم فهرس.');
    }
    const safe = { store, method };
    for (const key of ['key', 'query', 'indexName', 'count']) {
      if (Object.hasOwn(operation, key)) safe[key] = operation[key];
    }
    if (safe.count !== undefined) {
      const count = Number(safe.count);
      assert(Number.isSafeInteger(count) && count >= 0 && count <= 10000, 'حد القراءة يجب أن يكون بين 0 و10000.');
      safe.count = count;
    }
    return Object.freeze(safe);
  }

  window.BakrySQLiteRepositoryContracts = Object.freeze({
    version: '3.0.0',
    knownStores: KNOWN_STORES,
    readMethods: Object.freeze([...READ_METHODS]),
    normalizeDescriptor,
    assertReadOperation
  });
})();
