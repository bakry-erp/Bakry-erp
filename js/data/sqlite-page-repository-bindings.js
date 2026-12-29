/* Bakry ERP page-to-Repository bindings — V9.4.18 R6.2 HF62 / Stage B4.
 * Every existing data page receives a module-aware, read-only SQLite repository
 * surface. Derived pages consume source repositories; they never own duplicate data.
 */
(() => {
  'use strict';

  const registry = window.BakrySQLiteModuleRegistry;
  const runtime = window.BakrySQLiteRepositoryRuntime;
  if (!registry || !runtime) throw new Error('B4 Page Bindings تحتاج SQLite Registry وRuntime.');

  const PAGE_DEFINITIONS = Object.freeze([
    { key: 'dashboard', title: 'لوحة التحكم', pageId: 'dashboard-page', component: 'Dashboard', modules: ['reports-search', 'sales', 'installments', 'treasury', 'products', 'units'] },
    { key: 'customers', title: 'العملاء', pageId: 'customers-page', component: 'Customers', modules: ['customers', 'sales', 'installments'] },
    { key: 'guarantors', title: 'الضامنين', pageId: 'guarantors-page', component: 'Guarantors', modules: ['guarantors', 'sale-guarantors', 'sales', 'installments', 'units'] },
    { key: 'suppliers', title: 'الموردون', pageId: 'suppliers-page', component: 'Suppliers', modules: ['suppliers', 'products', 'units', 'supplier-dues'] },
    { key: 'purchases', title: 'إدارة المشتريات', pageId: 'purchases-page', component: 'HF9Purchases', modules: ['purchases', 'units', 'supplier-dues', 'treasury', 'suppliers', 'products', 'branches'] },
    { key: 'products', title: 'المنتجات والوحدات', pageId: 'products-page', component: 'Products', modules: ['products', 'units', 'suppliers', 'branches'] },
    { key: 'sales', title: 'المبيعات والفواتير', pageId: 'sales-page', component: 'Sales', modules: ['sales', 'invoices', 'customers', 'units', 'branches', 'installments', 'sale-guarantors'] },
    { key: 'traffic', title: 'حركة المرور', pageId: 'traffic-page', component: 'Traffic', modules: ['traffic', 'sales', 'units', 'branches'] },
    { key: 'installments', title: 'الأقساط والتحصيل', pageId: 'installments-page', component: 'Installments', modules: ['installments', 'collections', 'sales', 'customers', 'treasury'] },
    { key: 'accounting', title: 'الخزينة والمستحقات', pageId: 'accounting-page', component: 'Accounting', modules: ['treasury', 'supplier-dues', 'suppliers', 'purchases'] },
    { key: 'reports', title: 'التقارير والبحث', pageId: 'reports-page', component: 'Reports', modules: ['reports-search', 'sales', 'installments', 'collections', 'treasury', 'supplier-dues', 'customers'] },
    { key: 'comprehensive-inventory', title: 'الجرد الشامل', pageId: 'inventory-audit-page', component: 'InventoryAudit', modules: ['comprehensive-inventory'] },
    { key: 'defaults', title: 'الإعدادات الافتراضية', pageId: 'defaults-page', component: 'Defaults', modules: ['defaults', 'branches'] },
    { key: 'settings', title: 'الإعدادات وإدارة الفروع', pageId: 'settings-page', component: 'Settings', modules: ['branches', 'defaults', 'notifications', 'local-licenses'] },
    { key: 'local-license-activation', title: 'تفعيل الترخيص المحلي', pageId: 'local-license-screen', component: 'LocalLicense', modules: ['local-licenses'] },
    { key: 'owner-license-management', title: 'إدارة سجل التراخيص المحلية', pageId: 'owner-license-management-page', modules: ['local-licenses'] },
    { key: 'cases', title: 'القضايا', pageId: 'cases-page', component: 'Cases', modules: ['cases', 'customers', 'sales'] },
    { key: 'outgoing-register', title: 'رقم الصادر', pageId: 'outgoing-register-page', component: 'OutgoingRegister', modules: ['outgoing-register'] },
    { key: 'six-month-overdue', title: 'جرد تجاوز 6 شهور', pageId: 'six-month-audit-page', component: 'SixMonthAudit', modules: ['six-month-overdue'] },
    { key: 'fully-paid-customers', title: 'العقود مكتملة السداد', pageId: 'fully-paid-customers-page', component: 'FullyPaidCustomers', modules: ['fully-paid-contracts'] },
    { key: 'audit-logs', title: 'سجل العمليات', pageId: 'audit-page', component: 'Audit', modules: ['audit-logs'] }
  ]);

  const pageMap = new Map();
  const moduleRepoCache = new Map();
  const storeRepoCache = new Map();

  function getModuleRepository(moduleId) {
    const id = String(moduleId || '');
    if (!moduleRepoCache.has(id)) moduleRepoCache.set(id, runtime.createRepository(id));
    return moduleRepoCache.get(id);
  }

  function getRepositoryForStore(storeName, preferredModuleIds = []) {
    const store = String(storeName || '');
    const cacheKey = `${preferredModuleIds.join(',')}|${store}`;
    if (storeRepoCache.has(cacheKey)) return storeRepoCache.get(cacheKey);
    const preferred = preferredModuleIds.map(id => registry.get(id)).find(module => module.stores.includes(store));
    if (preferred) {
      const repo = getModuleRepository(preferred.id);
      storeRepoCache.set(cacheKey, repo);
      return repo;
    }
    const candidates = registry.list().filter(module => module.stores.includes(store));
    if (!candidates.length) throw new Error(`لا يوجد Repository يملك المخزن ${store}.`);
    const metadata = registry.schemaCatalog.getStore(store);
    candidates.sort((left, right) => {
      const score = module => (module.id === metadata?.ownerModule ? 100 : 0)
        + (module.primaryStore === store ? 30 : 0)
        + (module.kind === 'entity' ? 20 : module.kind === 'aggregate' ? 10 : 0)
        - (module.aliasOf ? 50 : 0);
      return score(right) - score(left);
    });
    const repo = getModuleRepository(candidates[0].id);
    storeRepoCache.set(cacheKey, repo);
    return repo;
  }

  function validatePageDefinition(definition) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) throw new TypeError('تعريف ربط الصفحة غير صالح.');
    const key = String(definition.key || '').trim();
    const title = String(definition.title || '').trim();
    const pageId = String(definition.pageId || '').trim();
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(key)) throw new TypeError('مفتاح صفحة SQLite غير صالح.');
    if (!title || title.length > 120) throw new TypeError('عنوان صفحة SQLite مطلوب وبحد أقصى 120 حرفًا.');
    if (!/^[a-z][a-z0-9-]{1,80}$/.test(pageId)) throw new TypeError('معرّف عنصر الصفحة غير صالح.');
    if (pageMap.has(key)) throw new Error(`صفحة SQLite مسجلة بالفعل: ${key}`);
    if ([...pageMap.values()].some(page => page.pageId === pageId)) throw new Error(`عنصر الصفحة مستخدم بالفعل: ${pageId}`);
    if (!Array.isArray(definition.modules) || !definition.modules.length) throw new TypeError('يجب ربط الصفحة بموديول SQLite واحد على الأقل.');
    const modules = [...new Set(definition.modules.map(id => String(id || '').trim()))];
    if (modules.length !== definition.modules.length) throw new Error('توجد موديولات مكررة في تعريف الصفحة.');
    for (const id of modules) registry.get(id);
    if (definition.component && !/^[A-Z][A-Za-z0-9]{1,63}$/.test(String(definition.component))) throw new TypeError('اسم مكون الصفحة غير صالح.');
    return Object.freeze({ key, title, pageId, component: definition.component || null, modules: Object.freeze(modules) });
  }

  function attachComponent(definition, facade) {
    const component = definition.component && window.App?.[definition.component];
    if (!component || typeof component !== 'object') return false;
    Object.defineProperty(component, 'sqliteRepository', {
      configurable: true, enumerable: false, writable: false, value: facade
    });
    return true;
  }

  function registerPage(definition) {
    const safe = validatePageDefinition(definition);
    const facade = createPageFacade(safe);
    pageMap.set(safe.key, facade);
    attachComponent(safe, facade);
    return facade;
  }

  function createPageFacade(definition) {
    const modules = definition.modules.map(id => registry.get(id));
    const uniqueStores = [...new Set(modules.flatMap(module => module.stores))];
    const facade = {
      key: definition.key,
      title: definition.title,
      pageId: definition.pageId,
      component: definition.component || null,
      moduleIds: Object.freeze([...definition.modules]),
      stores: Object.freeze(uniqueStores),
      getRepository(moduleId) {
        if (!definition.modules.includes(moduleId)) throw new Error(`النظام ${moduleId} غير معلن ضمن صفحة ${definition.key}.`);
        return getModuleRepository(moduleId);
      },
      getStoreRepository(storeName) {
        if (!uniqueStores.includes(storeName)) throw new Error(`المخزن ${storeName} غير معلن ضمن صفحة ${definition.key}.`);
        return getRepositoryForStore(storeName, definition.modules);
      },
      async readSnapshot() {
        await runtime.connect();
        const snapshot = Object.create(null);
        for (const storeName of uniqueStores) {
          const repo = getRepositoryForStore(storeName, definition.modules);
          snapshot[storeName] = await repo.readMany({ store: storeName });
        }
        return Object.freeze(snapshot);
      },
      async countStores() {
        await runtime.connect();
        const counts = Object.create(null);
        for (const storeName of uniqueStores) {
          const repo = getRepositoryForStore(storeName, definition.modules);
          counts[storeName] = await repo.count(storeName);
        }
        return Object.freeze(counts);
      },
      prepareCreate(storeName, record) {
        return this.getStoreRepository(storeName).prepareCreate(record, { store: storeName });
      },
      prepareUpdate(storeName, id, patch) {
        return this.getStoreRepository(storeName).prepareUpdate(id, patch, { store: storeName });
      },
      prepareDelete(storeName, id) {
        return this.getStoreRepository(storeName).prepareDelete(id, { store: storeName });
      },
      create(storeName, record) { return this.getStoreRepository(storeName).create(record,{store:storeName}); },
      update(storeName, id, patch) { return this.getStoreRepository(storeName).update(id,patch,{store:storeName}); },
      remove(storeName, id) { return this.getStoreRepository(storeName).remove(id,{store:storeName}); },
      get writesEnabled() { return true; },
      get writePlansEnabled() { return true; },
      get kind() { return modules.every(module => module.kind === 'derived' || module.aliasOf) ? 'derived' : 'mixed'; }
    };
    return Object.freeze(facade);
  }

  for (const definition of PAGE_DEFINITIONS) registerPage(definition);

  function unregisterPage(key) {
    const id = String(key || '');
    const facade = pageMap.get(id);
    if (!facade) return false;
    if (facade.component && window.App?.[facade.component]?.sqliteRepository === facade) {
      try { delete window.App[facade.component].sqliteRepository; } catch (_) {}
    }
    pageMap.delete(id);
    return true;
  }

  function getPage(key) {
    const page = pageMap.get(String(key || ''));
    if (!page) throw new Error(`صفحة SQLite غير مسجلة: ${key || '(فارغ)'}. سجّل Page Binding مستقلًا دون تعديل تعريفات الأنظمة القديمة.`);
    return page;
  }

  function listPages() {
    return Object.freeze([...pageMap.values()].map(page => Object.freeze({
      key: page.key, title: page.title, pageId: page.pageId,
      moduleIds: page.moduleIds, stores: page.stores,
      hasComponentBinding: Boolean(window.App && page.component && window.App[page.component]?.sqliteRepository === page)
    })));
  }

  async function verifyDatabaseBindings() {
    const graph = registry.validateGraph();
    const storeNames = registry.schemaCatalog.listStores().filter(store => store.kind === 'record').map(store => store.name);
    const moduleSummaries = registry.list().map(module => ({ id: module.id, kind: module.kind, stores: [...module.stores], dependencies: [...module.dependencies] }));
    const owners = Object.create(null);
    for (const storeName of storeNames) {
      const candidates = registry.list().filter(module => module.stores.includes(storeName));
      if (!candidates.length) throw new Error(`المخزن ${storeName} لا يملكه Repository مسجل.`);
      owners[storeName] = candidates[0].id;
    }

    await runtime.connect();
    const openedStatus = runtime.status();
    const counts = Object.create(null);
    let operationalRows = 0;
    try {
      for (const storeName of storeNames) {
        const repo = getRepositoryForStore(storeName, [owners[storeName]]);
        counts[storeName] = await repo.count(storeName);
        operationalRows += Number(counts[storeName] || 0);
      }
    } finally {
      await runtime.close().catch(() => {});
    }

    return Object.freeze({
      release: window.BakryAppRelease?.version || 'V9.4.18',
      stage: 'B4-page-repository-bindings',
      status: graph.valid && storeNames.every(name => Object.hasOwn(counts, name)) ? 'page-bindings-ready'  : 'review-required',
      databaseName: runtime.databaseName,
      schemaVersion: openedStatus.schemaVersion,
      moduleCount: moduleSummaries.length,
      pageBindingCount: pageMap.size,
      registeredRecordStores: storeNames.length,
      operationalRows,
      allStoresAccessible: storeNames.every(name => Object.hasOwn(counts, name)),
      counts,
      moduleSummaries,
      pages: listPages(),
      provider: window.BakrySQLitePageDataRouter?.status?.() || { provider: 'motodb-default-in-main-app', activeProviderIsSQLite: false, note: 'تم تحميل سجل ربط الصفحات في صفحة التشخيص فقط؛ Router الكامل يعمل داخل التطبيق الرئيسي.' },
      liveWritesEnabled: runtime.writesEnabled === true,
      indexedDbTouched: false,
      sourceDatabaseCopied: false,
      timestamp: new Date().toISOString()
    });
  }

  const api = Object.freeze({
    version: '9.3.91',
    list: listPages,
    registerPage,
    unregisterPage,
    get: getPage,
    getRepository: getModuleRepository,
    getRepositoryForStore,
    verifyDatabaseBindings,
    moduleCount: registry.size,
    get writesEnabled() { return true; },
    get provider() { return window.BakrySQLitePageDataRouter?.status?.().provider || 'motodb'; }
  });

  window.BakrySQLitePageBindings = api;
  if (window.App) {
    Object.defineProperty(window.App, 'SQLiteRepositories', {
      configurable: true, enumerable: false, writable: false, value: api
    });
  }
})();
