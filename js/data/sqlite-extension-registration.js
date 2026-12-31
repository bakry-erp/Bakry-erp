/* Bakry ERP SQLite Extension Registration SDK — V9.4.21 R6.5 HF65.
 * New screens/domains register through this additive API; existing ERP modules remain untouched.
 * Extension stores stay pending until a versioned SQL migration is added and deployed.
 */
(() => {
  'use strict';

  const schema = window.BakrySQLiteDomainSchemaCatalog;
  const contracts = window.BakrySQLiteRepositoryContracts;
  const registry = window.BakrySQLiteModuleRegistry;
  const bindings = window.BakrySQLitePageBindings;
  if (!schema || !contracts || !registry || !bindings) {
    throw new Error('SQLite Extension SDK يحتاج Schema Catalog وContracts وModule Registry وPage Bindings.');
  }

  const featureMap = new Map();

  function assertObject(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} غير صالح.`);
  }

  function normalizeFeature(input) {
    assertObject(input, 'تعريف النظام الجديد');
    assertObject(input.schema, 'تعريف مخطط النظام');
    assertObject(input.module, 'تعريف Repository للنظام');
    assertObject(input.page, 'تعريف ربط صفحة النظام');

    const moduleId = String(input.schema.moduleId || '').trim();
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(moduleId)) throw new TypeError('معرّف نظام SQLite الجديد غير صالح.');
    if (String(input.module.id || '').trim() !== moduleId) throw new Error('يجب تطابق schema.moduleId مع module.id.');
    if (registry.has(moduleId) || featureMap.has(moduleId)) throw new Error(`نظام SQLite مسجل بالفعل: ${moduleId}`);

    const schemaVersion = Number(input.schema.schemaVersion);
    if (!Number.isSafeInteger(schemaVersion) || schemaVersion <= schema.currentSchemaVersion) {
      throw new RangeError(`يجب أن يكون إصدار مخطط الامتداد أكبر من ${schema.currentSchemaVersion}.`);
    }
    if (Number(input.module.schemaVersion ?? schemaVersion) !== schemaVersion) {
      throw new Error('إصدار مخطط Repository لا يطابق إصدار مخطط الامتداد.');
    }

    const stores = (input.schema.stores || []).map(item => typeof item === 'string' ? item : item?.name);
    const moduleStores = [...(input.module.stores || [])];
    if (!stores.length || stores.length !== moduleStores.length || stores.some(name => !moduleStores.includes(name))) {
      throw new Error('مخازن Schema يجب أن تطابق مخازن Repository للنظام الجديد واحداً بواحد.');
    }

    const moduleDescriptor = contracts.normalizeDescriptor({
      ...input.module,
      id: moduleId,
      stores: moduleStores,
      schemaVersion,
      migrationKey: input.schema.migrationKey
    });
    for (const dependency of moduleDescriptor.dependencies) {
      if (!registry.has(dependency)) throw new Error(`اعتمادية غير مسجلة للنظام ${moduleId}: ${dependency}`);
    }

    const page = input.page;
    const pageKey = String(page.key || '').trim();
    const pageId = String(page.pageId || '').trim();
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(pageKey)) throw new TypeError('مفتاح صفحة SQLite غير صالح.');
    if (!/^[a-z][a-z0-9-]{1,80}$/.test(pageId)) throw new TypeError('معرّف عنصر الصفحة غير صالح.');
    if (!String(page.title || '').trim() || String(page.title).trim().length > 120) throw new TypeError('عنوان صفحة SQLite مطلوب وبحد أقصى 120 حرفاً.');
    if (page.component && !/^[A-Z][A-Za-z0-9]{1,63}$/.test(String(page.component))) throw new TypeError('اسم مكون الصفحة غير صالح.');
    if (!Array.isArray(page.modules) || !page.modules.includes(moduleId)) throw new Error('يجب أن تتضمن الصفحة النظام الجديد ضمن modules.');
    const knownPages = bindings.list();
    if (knownPages.some(item => item.key === pageKey || item.pageId === pageId)) throw new Error('مفتاح الصفحة أو pageId مستخدم بالفعل.');
    for (const id of page.modules) {
      if (id !== moduleId && !registry.has(id)) throw new Error(`النظام ${id} غير مسجل ضمن صفحة ${pageKey}.`);
    }

    return Object.freeze({
      moduleId,
      schema: Object.freeze({ ...input.schema, stores: Object.freeze([...input.schema.stores]), relationships: Object.freeze([...(input.schema.relationships || [])]) }),
      module: moduleDescriptor,
      page: Object.freeze({ ...page, modules: Object.freeze([...page.modules]) })
    });
  }

  function registerFeature(input) {
    const feature = normalizeFeature(input);
    let schemaAdded = false;
    let moduleAdded = false;
    let pageAdded = false;
    try {
      const extension = schema.registerExtension(feature.schema);
      schemaAdded = true;
      const module = registry.register({ ...feature.module, status: 'pending-migration' });
      moduleAdded = true;
      const page = bindings.registerPage(feature.page);
      pageAdded = true;
      const result = Object.freeze({
        id: feature.moduleId,
        migrationKey: extension.migrationKey,
        schemaVersion: extension.schemaVersion,
        stores: Object.freeze(extension.stores.map(item => item.name)),
        pageKey: page.key,
        status: 'pending-migration',
        readyForLiveData: false,
        note: 'تم تسجيل النظام والصفحة عبر Schema + Repository + Page Binding. يلزم أن يكون ترحيل SQL المضاف موجودًا في قاعدة التشغيل قبل بدء الكتابة.'
      });
      featureMap.set(feature.moduleId, result);
      return result;
    } catch (error) {
      if (pageAdded) bindings.unregisterPage(feature.page.key);
      if (moduleAdded) registry.unregister(feature.moduleId);
      if (schemaAdded) schema.unregisterExtension(feature.moduleId);
      throw error;
    }
  }

  function registerPage(definition) {
    return bindings.registerPage(definition);
  }

  function get(id) { return featureMap.get(String(id || '')) || null; }
  function list() { return Object.freeze([...featureMap.values()]); }

  window.BakrySQLiteFeatureRegistration = Object.freeze({
    version: '9.4.21-r65-hf65',
    registerFeature,
    registerPage,
    get,
    list,
    get writesEnabled() { return true; },
    get currentSchemaVersion() { return schema.currentSchemaVersion; }
  });
})();
