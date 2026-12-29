/*
 * MotoDB storage-driver contract — V9.4.18 R6.2 HF62.
 * SQLite is the only business-data driver: browser OPFS for web/PWA and native SQLite/Python for Windows. IndexedDB is not a database fallback.
 */
(function installMotoDBStorageAdapter(global) {
  'use strict';

  const READ_METHODS = new Set(['get', 'getAll', 'count', 'getAllByIndex', 'getByIndex', 'countByIndex']);
  const WRITE_METHODS = new Set(['add', 'put', 'delete', 'clear']);
  const ALLOWED_METHODS = new Set([...READ_METHODS, ...WRITE_METHODS]);

  function asError(error, fallback) {
    if (error instanceof Error) return error;
    return new Error(String(error || fallback || 'تعذر تنفيذ عملية التخزين المحلي.'));
  }

  const SQLITE_STORES = new Set([
    'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales', 'installments',
    'transactions', 'supplier_dues', 'audit_logs', 'branches', 'defaults', 'traffic',
    'notifications', 'collection_notes', 'outgoing_records', 'purchases', 'purchase_items',
    'sale_guarantors', 'cases_records', 'cloud_meta', 'cloud_outbox', 'backup_snapshots', 'file_handles'
  ]);

  function serializeQuery(query) {
    if (typeof global.IDBKeyRange === 'function' && query instanceof global.IDBKeyRange) {
      return {
        __bakryKeyRange: true,
        ...(query.lower === undefined ? {} : { lower: query.lower }),
        ...(query.upper === undefined ? {} : { upper: query.upper }),
        lowerOpen: Boolean(query.lowerOpen),
        upperOpen: Boolean(query.upperOpen)
      };
    }
    return query;
  }

  class SQLiteStorageDriver {
    constructor({ databaseName, bridge = global.BakrySQLiteBridge } = {}) {
      if (!(/^(?:bakry_erp_stage3(?:c|f|g)_[a-z0-9_-]{1,60}|bakry_erp_clean_local_v1)\.sqlite$/i.test(String(databaseName || '')))) {
        throw new TypeError('اسم قاعدة SQLite غير معتمد؛ استخدم قاعدة التشغيل المحلية النظيفة أو قاعدة تشخيص معزولة.');
      }
      if (!bridge || typeof bridge.openDatabase !== 'function' || typeof bridge.request !== 'function') {
        throw new Error('جسر SQLite غير محمل؛ لا يوجد محرك بيانات بديل في هذا الإصدار.');
      }
      this.databaseName = String(databaseName);
      this.bridge = bridge;
      const nativeDesktop = bridge.status?.().desktopNative === true;
      this.database = Object.freeze({ name: this.databaseName, engine: nativeDesktop ? 'SQLite Native/Python' : 'SQLite WASM/OPFS' });
      this.kind = nativeDesktop ? 'sqlite-native' : 'sqlite-opfs';
      this.contractVersion = 2;
      this._openPromise = null;
      this._closed = false;
    }

    hasStore(storeName) {
      const name = String(storeName || '');
      if (SQLITE_STORES.has(name)) return true;
      // Future pages may register additive stores through BakrySQLiteFeatureRegistration.
      // The native/OPFS database remains the final authority and rejects stores without
      // an installed SQL migration; this is only the client-side contract gate.
      const catalog = global.BakrySQLiteDomainSchemaCatalog;
      return Boolean(catalog?.hasStore?.(name) && catalog?.getStore?.(name)?.extensible === true);
    }

    hasIndex(storeName, indexName) {
      if ((storeName === 'installments' && ['bySaleId', 'byStatus'].includes(indexName)) ||
          (storeName === 'collection_notes' && indexName === 'bySaleId')) return true;
      const descriptor = String(indexName || '');
      return this.hasStore(storeName) && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(descriptor);
    }

    async initialize() {
      if (this._closed) throw new Error('موصل SQLite مغلق. أنشئ موصلًا جديدًا لإعادة فتح القاعدة.');
      if (!this._openPromise) {
        this._openPromise = this.bridge.openDatabase(this.databaseName).catch(error => {
          this._openPromise = null;
          throw error;
        });
      }
      return this._openPromise;
    }

    async _request(action, payload = {}, timeout = 45000) {
      await this.initialize();
      return this.bridge.request(action, { databaseName: this.databaseName, ...payload }, timeout);
    }

    read(storeName, method, options = {}) {
      return this.execute([{ store: storeName, method, ...options }], { mode: 'readonly' }).then(results => results[0]);
    }

    execute(operations, options = {}) {
      if (!Array.isArray(operations)) return Promise.reject(new TypeError('قائمة عمليات التخزين غير صالحة.'));
      if (!operations.length) return Promise.resolve([]);
      const normalized = operations.map((operation, index) => {
        if (!operation || typeof operation !== 'object') throw new TypeError(`عملية التخزين رقم ${index + 1} غير صالحة.`);
        const store = String(operation.store || '');
        const method = String(operation.method || '');
        if (!this.hasStore(store)) throw new Error(`مخزن SQLite غير معروف: ${store || '(فارغ)'}`);
        if (!ALLOWED_METHODS.has(method)) throw new Error(`عملية تخزين غير مسموح بها: ${method || '(فارغة)'}`);
        if (method === 'get' && !('key' in operation)) throw new TypeError('عملية get تحتاج key.');
        if ((method === 'add' || method === 'put') && !('value' in operation)) throw new TypeError(`عملية ${method} تحتاج value.`);
        if (method === 'delete' && !('key' in operation)) throw new TypeError('عملية delete تحتاج key.');
        if (['getAllByIndex', 'getByIndex', 'countByIndex'].includes(method) && !operation.indexName) throw new TypeError('عملية الفهرس تحتاج indexName.');
        if (['getAllByIndex', 'getByIndex', 'countByIndex'].includes(method) && !this.hasIndex(store, operation.indexName)) throw new Error(`الفهرس ${operation.indexName} غير متاح في ${store}.`);
        if (store === 'file_handles' && ['add', 'put'].includes(method) && !String(operation.value?.key || '').startsWith('local-pref:')) {
          throw new Error('لا تخزن SQLite مقابض نظام الملفات؛ احفظ المقابض في خزنة صلاحيات الجهاز فقط.');
        }
        if (store === 'cloud_meta' && ['add', 'put'].includes(method) && /(?:token|secret|password|credential)/i.test(String(operation.value?.key || ''))) {
          throw new Error('تم منع تخزين مفاتيح الاعتماد والأسرار في SQLite غير المشفرة.');
        }
        const clean = { ...operation, store, method };
        if (Object.hasOwn(clean, 'query')) clean.query = serializeQuery(clean.query);
        return clean;
      });
      const mode = options.mode || (normalized.some(item => WRITE_METHODS.has(item.method)) ? 'readwrite' : 'readonly');
      if (!['readonly', 'readwrite'].includes(mode)) return Promise.reject(new TypeError('وضع المعاملة غير صالح.'));
      if (mode === 'readonly' && normalized.some(item => WRITE_METHODS.has(item.method))) return Promise.reject(new Error('لا يمكن تنفيذ كتابة داخل معاملة قراءة فقط.'));
      return this._request('database-execute', { operations: normalized, options: { mode } });
    }

    commitBatch(payload = {}) {
      if (!Array.isArray(payload.writes || [])) return Promise.reject(new TypeError('قائمة الكتابات غير صالحة.'));
      return this._request('database-commit-batch', { payload });
    }

    clearOperationalData(options = {}) {
      return this._request('database-clear-operational-data', { payload: options });
    }

    acknowledgeOutboxBatch(operations = [], conflictMap = {}) {
      return this._request('database-acknowledge-outbox', { payload: { operations, conflictMap } });
    }

    acquireMetaLease(storeName, key, owner, now, expiresAt) {
      return this._request('database-meta-lease', { payload: { storeName, key, owner, options: { mode: 'acquire', now, expiresAt } } });
    }

    renewMetaLease(storeName, key, owner, expiresAt) {
      return this._request('database-meta-lease', { payload: { storeName, key, owner, options: { mode: 'renew', expiresAt } } });
    }

    releaseMetaLease(storeName, key, owner) {
      return this._request('database-meta-lease', { payload: { storeName, key, owner, options: { mode: 'release' } } });
    }

    snapshot(storeNames) {
      if (!Array.isArray(storeNames) || !storeNames.length) return Promise.reject(new TypeError('قائمة مخازن اللقطة غير صالحة.'));
      return this._request('database-snapshot', { payload: { storeNames: [...new Set(storeNames.map(String))] } });
    }

    async integrityCheck() { return this._request('database-integrity-check'); }

    async close() {
      if (this._closed) return true;
      this._closed = true;
      this._openPromise = null;
      return this.bridge.closeDatabase(this.databaseName);
    }
  }

  const adapter = Object.freeze({
    contractVersion: 2,
    createIndexedDbDriver() { throw new Error('تم إيقاف IndexedDB كمحرك بيانات للمعرض نهائيًا. محرك التشغيل المعتمد هو SQLite فقط (OPFS للمتصفح أو SQLite الأصلية لبرنامج Windows).'); },
    createSqliteDriver(options) { return new SQLiteStorageDriver(options); },
    supportedDrivers: Object.freeze(['sqlite-opfs', 'sqlite-native']),
    writeMethods: Object.freeze([...WRITE_METHODS]),
    readMethods: Object.freeze([...READ_METHODS])
  });
  global.MotoDBStorageAdapter = adapter;
  if (global.window && global.window !== global) global.window.MotoDBStorageAdapter = adapter;
})(globalThis);
