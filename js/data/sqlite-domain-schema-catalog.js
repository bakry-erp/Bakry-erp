/* Bakry ERP SQLite Domain Schema Catalog — V9.4.18 R6.2 HF62 / schema v8. */
(() => {
  'use strict';

  const CURRENT_SCHEMA_VERSION = 8;
  const NAME = /^[a-z][a-z0-9_]{1,63}$/;
  const MODULE_ID = /^[a-z][a-z0-9-]{1,63}$/;
  const MIGRATION_KEY = /^[a-z][a-z0-9-]{1,80}-v[0-9]+$/;
  const storeMap = new Map();
  const relationshipMap = new Map();
  const extensions = new Map();

  const baseStores = [
    ['customers','customers'], ['guarantors','guarantors'], ['suppliers','suppliers'],
    ['products','products'], ['units','units'], ['sales','sales'], ['installments','installments'],
    ['transactions','treasury'], ['supplier_dues','supplier-dues'], ['audit_logs','audit-logs'],
    ['branches','branches'], ['defaults','defaults'], ['traffic','traffic'],
    ['notifications','notifications'], ['collection_notes','collections'],
    ['outgoing_records','outgoing-register'], ['purchases','purchases'],
    ['purchase_items','purchases'], ['sale_guarantors','sales'], ['cases_records','cases'], ['local_licenses','local-licenses']
  ];
  for (const [name, ownerModule] of baseStores) {
    storeMap.set(name, Object.freeze({
      name, ownerModule, kind: 'record', keyColumn: 'id', payloadColumn: 'payload_json',
      schemaVersion: CURRENT_SCHEMA_VERSION, migrationKey: null, status: 'active', extensible: false
    }));
  }

  const relationships = [
    ['products.supplier_id','products','products','supplier_id','suppliers','suppliers','many-to-one','foreign-key','SET NULL',true],
    ['units.product_id','units','units','product_id','products','products','many-to-one','foreign-key','RESTRICT',false],
    ['units.supplier_id','units','units','supplier_id','suppliers','suppliers','many-to-one','foreign-key','SET NULL',true],
    ['units.branch_id','units','units','branch_id','branches','branches','many-to-one','foreign-key','SET NULL',true],
    ['sales.customer_id','sales','sales','customer_id','customers','customers','many-to-one','foreign-key','RESTRICT',false],
    ['sales.unit_id','sales','sales','unit_id','units','units','many-to-one','foreign-key','RESTRICT',false],
    ['sales.branch_id','sales','sales','branch_id','branches','branches','many-to-one','foreign-key','SET NULL',true],
    ['installments.sale_id','installments','installments','sale_id','sales','sales','many-to-one','foreign-key','CASCADE',false],
    ['installments.customer_id','installments','installments','customer_id','customers','customers','many-to-one','foreign-key','RESTRICT',false],
    ['sale_guarantors.sale_id','sales','sale_guarantors','sale_id','sales','sales','one-to-many','foreign-key','CASCADE',false],
    ['sale_guarantors.customer_id','sales','sale_guarantors','customer_id','customers','customers','many-to-one','foreign-key','RESTRICT',true],
    ['sale_guarantors.guarantor_id','sales','sale_guarantors','guarantor_id','guarantors','guarantors','many-to-one','foreign-key','SET NULL',true],
    ['collection_notes.sale_id','collections','collection_notes','sale_id','sales','sales','many-to-one','foreign-key','CASCADE',false],
    ['collection_notes.installment_id','collections','collection_notes','installment_id','installments','installments','many-to-one','foreign-key','SET NULL',true],
    ['collection_notes.customer_id','collections','collection_notes','customer_id','customers','customers','many-to-one','foreign-key','SET NULL',true],
    ['supplier_dues.supplier_id','supplier-dues','supplier_dues','supplier_id','suppliers','suppliers','many-to-one','foreign-key','RESTRICT',false],
    ['supplier_dues.purchase_id','supplier-dues','supplier_dues','purchase_id','purchases','purchases','many-to-one','foreign-key','SET NULL',true],
    ['purchases.supplier_id','purchases','purchases','supplier_id','suppliers','suppliers','many-to-one','foreign-key','RESTRICT',false],
    ['purchases.branch_id','purchases','purchases','branch_id','branches','branches','many-to-one','foreign-key','SET NULL',true],
    ['purchase_items.purchase_id','purchases','purchase_items','purchase_id','purchases','purchases','one-to-many','foreign-key','CASCADE',false],
    ['purchase_items.product_id','purchases','purchase_items','product_id','products','products','many-to-one','foreign-key','RESTRICT',false],
    ['purchase_items.unit_id','purchases','purchase_items','unit_id','units','units','many-to-one','foreign-key','SET NULL',true],
    ['transactions.sale_id','treasury','transactions','sale_id','sales','sales','many-to-one','foreign-key','RESTRICT',true],
    ['transactions.installment_id','treasury','transactions','installment_id','installments','installments','many-to-one','foreign-key','RESTRICT',true],
    ['transactions.supplier_due_id','treasury','transactions','supplier_due_id','supplier-dues','supplier_dues','many-to-one','foreign-key','RESTRICT',true],
    ['transactions.unit_id','treasury','transactions','unit_id','units','units','many-to-one','foreign-key','RESTRICT',true],
    ['transactions.purchase_id','treasury','transactions','purchase_id','purchases','purchases','many-to-one','foreign-key','RESTRICT',true],
    ['transactions.branch_id','treasury','transactions','branch_id','branches','branches','many-to-one','foreign-key','SET NULL',true],
    ['traffic.sale_id','traffic','traffic','sale_id','sales','sales','many-to-one','foreign-key','SET NULL',true],
    ['traffic.unit_id','traffic','traffic','unit_id','units','units','many-to-one','foreign-key','SET NULL',true],
    ['traffic.branch_id','traffic','traffic','branch_id','branches','branches','many-to-one','foreign-key','SET NULL',true],
    ['cases_records.customer_id','cases','cases_records','linkedCustomerId','customers','customers','many-to-one','application','N/A',true],
    ['cases_records.guarantor_sale_id','cases','cases_records','linkedSaleId','sales','sales','many-to-one','application','N/A',true]
  ];
  for (const [id, sourceModule, sourceStore, sourceColumn, targetModule, targetStore, cardinality, enforcement, onDelete, nullable] of relationships) {
    relationshipMap.set(id, Object.freeze({
      id, sourceModule, sourceStore, sourceColumn, targetModule, targetStore,
      targetColumn: 'id', cardinality, enforcement, onDelete, nullable,
      schemaVersion: CURRENT_SCHEMA_VERSION, status: 'active'
    }));
  }

  function cleanName(value, pattern, label) {
    const text = String(value || '').trim();
    if (!pattern.test(text)) throw new TypeError(`${label} غير صالح: ${text || '(فارغ)'}`);
    return text;
  }

  function registerExtension(definition) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) throw new TypeError('تعريف امتداد SQLite غير صالح.');
    const moduleId = cleanName(definition.moduleId, MODULE_ID, 'معرّف النظام');
    const migrationKey = cleanName(definition.migrationKey, MIGRATION_KEY, 'مفتاح ترحيل المخطط');
    const schemaVersion = Number(definition.schemaVersion);
    if (!Number.isSafeInteger(schemaVersion) || schemaVersion <= CURRENT_SCHEMA_VERSION) {
      throw new RangeError(`إصدار مخطط النظام الجديد يجب أن يكون أكبر من ${CURRENT_SCHEMA_VERSION}.`);
    }
    if (extensions.has(moduleId)) throw new Error(`امتداد SQLite مسجل بالفعل: ${moduleId}`);
    if (!Array.isArray(definition.stores) || !definition.stores.length) throw new TypeError('امتداد SQLite يحتاج مخزنًا جديدًا واحدًا على الأقل.');

    const newStores = [];
    const localNames = new Set();
    for (const raw of definition.stores) {
      const name = cleanName(typeof raw === 'string' ? raw : raw?.name, NAME, 'اسم مخزن');
      if (storeMap.has(name) || localNames.has(name)) throw new Error(`اسم مخزن SQLite مستخدم بالفعل: ${name}`);
      localNames.add(name);
      newStores.push(Object.freeze({
        name, ownerModule: moduleId, kind: 'record', keyColumn: 'id', payloadColumn: 'payload_json',
        schemaVersion, migrationKey, status: 'pending-migration', extensible: true
      }));
    }

    const localAvailable = new Set([...storeMap.keys(), ...localNames]);
    const newRelationships = [];
    for (const raw of definition.relationships || []) {
      if (!raw || typeof raw !== 'object') throw new TypeError('تعريف علاقة امتداد SQLite غير صالح.');
      const id = cleanName(raw.id, /^[a-z][a-z0-9_.-]{1,100}$/, 'معرّف العلاقة');
      if (relationshipMap.has(id) || newRelationships.some(item => item.id === id)) throw new Error(`العلاقة مسجلة بالفعل: ${id}`);
      const sourceStore = cleanName(raw.sourceStore, NAME, 'المخزن المصدر');
      const targetStore = cleanName(raw.targetStore, NAME, 'المخزن الهدف');
      if (!localAvailable.has(sourceStore) || !localAvailable.has(targetStore)) {
        throw new Error(`العلاقة ${id} تشير إلى مخزن غير مسجل في الامتداد أو النظام الحالي.`);
      }
      const enforcement = raw.enforcement || 'foreign-key';
      if (!['foreign-key','application','derived'].includes(enforcement)) throw new TypeError(`طريقة إنفاذ العلاقة ${id} غير صالحة.`);
      const onDelete = raw.onDelete || 'RESTRICT';
      if (!['RESTRICT','CASCADE','SET NULL','N/A'].includes(onDelete)) throw new TypeError(`سياسة الحذف للعلاقة ${id} غير صالحة.`);
      newRelationships.push(Object.freeze({
        id, sourceModule: moduleId, sourceStore,
        sourceColumn: cleanName(raw.sourceColumn, NAME, 'حقل العلاقة المصدر'),
        targetModule: raw.targetModule || moduleId, targetStore,
        targetColumn: cleanName(raw.targetColumn || 'id', NAME, 'حقل العلاقة الهدف'),
        cardinality: raw.cardinality || 'many-to-one', enforcement, onDelete,
        nullable: raw.nullable === true, schemaVersion, migrationKey, status: 'pending-migration'
      }));
    }

    for (const store of newStores) storeMap.set(store.name, store);
    for (const relation of newRelationships) relationshipMap.set(relation.id, relation);
    const extension = Object.freeze({
      moduleId, migrationKey, schemaVersion,
      stores: Object.freeze(newStores),
      relationships: Object.freeze(newRelationships),
      status: 'pending-migration'
    });
    extensions.set(moduleId, extension);
    return extension;
  }

  function unregisterExtension(moduleId) {
    const id = String(moduleId || '');
    const extension = extensions.get(id);
    if (!extension) return false;
    for (const store of extension.stores) storeMap.delete(store.name);
    for (const relationship of extension.relationships) relationshipMap.delete(relationship.id);
    extensions.delete(id);
    return true;
  }

  function getStore(name) { return storeMap.get(String(name || '')) || null; }
  function hasStore(name) { return storeMap.has(String(name || '')); }
  function listStores() { return Object.freeze([...storeMap.values()]); }
  function getRelationship(id) { return relationshipMap.get(String(id || '')) || null; }
  function listRelationships() { return Object.freeze([...relationshipMap.values()]); }
  function getExtension(moduleId) { return extensions.get(String(moduleId || '')) || null; }
  function isStoreInstalled(name, databaseSchemaVersion = CURRENT_SCHEMA_VERSION) {
    const store = getStore(name);
    return Boolean(store && store.status === 'active' && Number(store.schemaVersion) <= Number(databaseSchemaVersion));
  }

  window.BakrySQLiteDomainSchemaCatalog = Object.freeze({
    version: '3.1.0', currentSchemaVersion: CURRENT_SCHEMA_VERSION,
    hasStore, getStore, listStores, getRelationship, listRelationships,
    registerExtension, unregisterExtension, getExtension, isStoreInstalled
  });
})();
