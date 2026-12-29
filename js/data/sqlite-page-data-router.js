/* Bakry ERP — authoritative SQLite page-data router, V9.4.18 R6.2 HF62. */
(() => {
  'use strict';
  const db = window.MotoDB;
  const runtime = window.BakrySQLiteRepositoryRuntime;
  const registry = window.BakrySQLiteModuleRegistry;
  if (!db || !runtime || !registry) throw new Error('SQLite Page Router يحتاج MotoDB وRepository Runtime وModule Registry.');
  const DATABASE = 'bakry_erp_clean_local_v1.sqlite';
  function repositoryForStore(storeName) {
    const store = String(storeName || '');
    const candidates = registry.list().filter(module => module.stores.includes(store));
    if (!candidates.length) throw new Error(`لا يوجد Repository مسجل للمخزن: ${store || '(فارغ)'}.`);
    const metadata = registry.schemaCatalog.getStore(store);
    candidates.sort((a,b) => ((b.id === metadata?.ownerModule ? 100 : 0) + (b.primaryStore === store ? 30 : 0) + (b.kind === 'entity' ? 20 : 0))
      - ((a.id === metadata?.ownerModule ? 100 : 0) + (a.primaryStore === store ? 30 : 0) + (a.kind === 'entity' ? 20 : 0)));
    return runtime.createRepository(candidates[0].id);
  }
  async function readAll(store) { return repositoryForStore(store).readMany({store}); }
  async function readOne(store,id) { return (await repositoryForStore(store).readOne(Number(id),store)) ?? null; }
  async function readByIndex(store,indexName,key) { return repositoryForStore(store).readByIndex(indexName,key,{store}); }
  async function readSnapshot(names) {
    const selected = Array.isArray(names) && names.length ? [...new Set(names.map(String))] : [...db.stores];
    const entries = await Promise.all(selected.map(async name => [name, await db.getAll(name)]));
    return Object.fromEntries(entries);
  }
  async function selectProvider(name) {
    if (name && !['sqlite','sqlite-opfs'].includes(String(name))) throw new Error('محرك IndexedDB/أي محرك بديل معطل نهائيًا في هذا الإصدار.');
    await db.ensureReady();
    return status();
  }
  function status() {
    const bridge = window.BakrySQLiteBridge?.status?.() || {};
    const nativeDesktop = bridge.desktopNative === true;
    return Object.freeze({provider:'sqlite', databaseName:DATABASE, legacyProvider:null, sqliteWritesEnabled:true, connected:bridge.connected === true, businessDatabaseOpen:bridge.businessDatabaseOpen === true,
      providerSwitchAt:null, stage:nativeDesktop ? 'production-native-sqlite-desktop' : 'production-local-sqlite', activeProviderIsSQLite:true,
      indexedDbAccessByBusinessReads:false, sourceEngine:bridge.sourceEngine || 'SQLite WASM/OPFS', workerType:bridge.workerType || null,
      storageBackend:bridge.storageBackend || null, desktopNative:nativeDesktop,
      note:nativeDesktop ? 'جميع عمليات بيانات المعرض تمر عبر SQLite الأصلية في Windows.' : 'جميع قراءات وكتابات بيانات المعرض تمر عبر SQLite المحلية فقط.'});
  }
  window.BakrySQLitePageDataRouter = Object.freeze({version:'9.4.18-r62-hf62',selectProvider,status,repositoryForStore,readAll,readOne,readByIndex,readSnapshot,writesBlocked:false,writesEnabled:true});
})();
