/* Bakry ERP SQLite Module Registry — extensible registration without coupling existing pages. */
(() => {
  'use strict';
  const contracts = window.BakrySQLiteRepositoryContracts;
  const schemaCatalog = window.BakrySQLiteDomainSchemaCatalog;
  if (!contracts || !schemaCatalog) throw new Error('SQLite Domain Schema Catalog وRepository Contracts يجب تحميلهما قبل Module Registry.');

  const modules = new Map();
  let finalized = false;

  function assertStoresRegistered(descriptor) {
    for (const storeName of descriptor.stores) {
      const store = schemaCatalog.getStore(storeName);
      if (!store) {
        throw new Error(`النظام ${descriptor.id} يعلن مخزنًا غير مسجل في مخطط SQLite: ${storeName}. سجّل امتداد Schema ومفتاح Migration أولًا.`);
      }
      if (Number(descriptor.schemaVersion) < Number(store.schemaVersion)) {
        throw new Error(`النظام ${descriptor.id} يستخدم إصدار مخطط أقدم من المخزن ${storeName}.`);
      }
      if (descriptor.id === store.ownerModule && store.migrationKey && descriptor.migrationKey !== store.migrationKey) {
        throw new Error(`النظام ${descriptor.id} لا يطابق مفتاح ترحيل المخزن ${storeName}.`);
      }
    }
  }

  function register(definition) {
    const descriptor = contracts.normalizeDescriptor(definition);
    assertStoresRegistered(descriptor);
    if (modules.has(descriptor.id)) throw new Error(`نظام SQLite مسجل بالفعل: ${descriptor.id}`);
    if (finalized) {
      const missing = descriptor.dependencies.filter(id => !modules.has(id));
      if (descriptor.aliasOf && !modules.has(descriptor.aliasOf)) missing.push(descriptor.aliasOf);
      if (missing.length) throw new Error(`لا يمكن تسجيل ${descriptor.id} قبل تسجيل اعتمادياته: ${missing.join('، ')}`);
    }
    modules.set(descriptor.id, descriptor);
    if (finalized) {
      try { validateGraph(); }
      catch (error) { modules.delete(descriptor.id); throw error; }
    }
    return descriptor;
  }

  function registerBatch(definitions) {
    if (!Array.isArray(definitions) || !definitions.length) throw new TypeError('دفعة الأنظمة الجديدة غير صالحة.');
    const added = [];
    try {
      for (const definition of definitions) {
        const descriptor = contracts.normalizeDescriptor(definition);
        assertStoresRegistered(descriptor);
        if (modules.has(descriptor.id) || added.some(item => item.id === descriptor.id)) {
          throw new Error(`نظام SQLite مسجل بالفعل: ${descriptor.id}`);
        }
        added.push(descriptor);
      }
      for (const descriptor of added) modules.set(descriptor.id, descriptor);
      validateGraph();
      return Object.freeze([...added]);
    } catch (error) {
      for (const descriptor of added) modules.delete(descriptor.id);
      throw error;
    }
  }

  function get(id) {
    const descriptor = modules.get(String(id || ''));
    if (!descriptor) throw new Error(`نظام SQLite غير مسجل: ${id || '(فارغ)'}`);
    return descriptor;
  }

  function has(id) { return modules.has(String(id || '')); }

  function unregister(id) {
    const key = String(id || '');
    if (!modules.has(key)) return false;
    const dependents = [...modules.values()].filter(item => item.id !== key &&
      (item.dependencies.includes(key) || item.aliasOf === key));
    if (dependents.length) throw new Error(`لا يمكن إلغاء ${key}؛ توجد أنظمة تعتمد عليه: ${dependents.map(item => item.id).join('، ')}`);
    modules.delete(key);
    return true;
  }

  function list() { return Object.freeze([...modules.values()]); }

  function validateGraph() {
    const missing = [];
    for (const module of modules.values()) {
      for (const dependency of module.dependencies) {
        if (!modules.has(dependency)) missing.push(`${module.id} -> ${dependency}`);
      }
      if (module.aliasOf && !modules.has(module.aliasOf)) missing.push(`${module.id} alias -> ${module.aliasOf}`);
    }
    if (missing.length) throw new Error(`اعتماديات SQLite غير مسجلة: ${missing.join('، ')}`);

    const visiting = new Set();
    const visited = new Set();
    function visit(id) {
      if (visiting.has(id)) throw new Error(`اكتُشفت حلقة اعتماد بين أنظمة SQLite عند: ${id}`);
      if (visited.has(id)) return;
      visiting.add(id);
      for (const dependency of modules.get(id).dependencies) visit(dependency);
      visiting.delete(id);
      visited.add(id);
    }
    for (const id of modules.keys()) visit(id);
    return Object.freeze({ valid: true, moduleCount: modules.size, dependencyCount: [...modules.values()].reduce((sum, item) => sum + item.dependencies.length, 0) });
  }

  function finalize() {
    const report = validateGraph();
    finalized = true;
    return report;
  }

  window.BakrySQLiteModuleRegistry = Object.freeze({
    register,
    registerBatch,
    get,
    has,
    unregister,
    list,
    validateGraph,
    finalize,
    schemaCatalog,
    get finalized() { return finalized; },
    get size() { return modules.size; }
  });
})();
