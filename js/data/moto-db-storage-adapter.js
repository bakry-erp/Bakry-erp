/*
 * MotoDB storage-driver contract — V9.3.54.
 * The IndexedDB implementation is the only active driver in this release.
 * Callers use data operations rather than depending on IDBRequest callbacks.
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

  function containsName(nameList, name) {
    return Boolean(nameList && typeof nameList.contains === 'function' && nameList.contains(name));
  }

  class IndexedDBStorageDriver {
    constructor(database) {
      if (!database || typeof database.transaction !== 'function') {
        throw new TypeError('اتصال IndexedDB غير صالح لإنشاء موصل التخزين.');
      }
      this.database = database;
      this.kind = 'indexeddb';
      this.contractVersion = 1;
    }

    hasStore(storeName) {
      return containsName(this.database.objectStoreNames, storeName);
    }

    hasIndex(storeName, indexName) {
      if (!this.hasStore(storeName)) return false;
      const tx = this.database.transaction(storeName, 'readonly');
      return containsName(tx.objectStore(storeName).indexNames, indexName);
    }

    read(storeName, method, options = {}) {
      return this.execute([{ store: storeName, method, ...options }], { mode: 'readonly' })
        .then(results => results[0]);
    }

    execute(operations, options = {}) {
      if (!Array.isArray(operations)) return Promise.reject(new TypeError('قائمة عمليات التخزين غير صالحة.'));
      if (!operations.length) return Promise.resolve([]);

      const normalized = operations.map((operation, index) => {
        if (!operation || typeof operation !== 'object') throw new TypeError(`عملية التخزين رقم ${index + 1} غير صالحة.`);
        const store = String(operation.store || '');
        const method = String(operation.method || '');
        if (!store || !this.hasStore(store)) throw new Error(`مخزن تخزين غير معروف: ${store || '(فارغ)'}`);
        if (!ALLOWED_METHODS.has(method)) throw new Error(`عملية تخزين غير مسموح بها: ${method || '(فارغة)'}`);
        if (method === 'get' && !('key' in operation)) throw new TypeError('عملية get تحتاج key.');
        if ((method === 'add' || method === 'put') && !('value' in operation)) throw new TypeError(`عملية ${method} تحتاج value.`);
        if (method === 'delete' && !('key' in operation)) throw new TypeError('عملية delete تحتاج key.');
        if ((method === 'getAllByIndex' || method === 'getByIndex' || method === 'countByIndex') && !operation.indexName) {
          throw new TypeError('عملية الفهرس تحتاج indexName.');
        }
        return { ...operation, store, method };
      });

      const containsWrites = normalized.some(operation => WRITE_METHODS.has(operation.method));
      const mode = options.mode || (containsWrites ? 'readwrite' : 'readonly');
      if (!['readonly', 'readwrite'].includes(mode)) return Promise.reject(new TypeError('وضع المعاملة غير صالح.'));
      if (mode === 'readonly' && containsWrites) return Promise.reject(new Error('لا يمكن تنفيذ كتابة داخل معاملة قراءة فقط.'));

      const storeNames = [...new Set(normalized.map(operation => operation.store))];
      return new Promise((resolve, reject) => {
        let transaction;
        let settled = false;
        const results = new Array(normalized.length);
        const fail = error => {
          if (settled) return;
          settled = true;
          reject(asError(error, 'فشلت معاملة التخزين المحلي.'));
        };

        try {
          transaction = this.database.transaction(storeNames, mode);
          transaction.oncomplete = () => {
            if (settled) return;
            settled = true;
            resolve(results);
          };
          transaction.onerror = () => fail(transaction.error || new Error('فشلت معاملة التخزين المحلي.'));
          transaction.onabort = () => fail(transaction.error || new Error('تم إلغاء معاملة التخزين المحلي.'));

          normalized.forEach((operation, index) => {
            const store = transaction.objectStore(operation.store);
            let request;
            switch (operation.method) {
              case 'get': request = store.get(operation.key); break;
              case 'getAll':
                request = operation.count === undefined
                  ? (operation.query === undefined ? store.getAll() : store.getAll(operation.query))
                  : store.getAll(operation.query, operation.count);
                break;
              case 'count': request = operation.query === undefined ? store.count() : store.count(operation.query); break;
              case 'getAllByIndex':
              case 'getByIndex':
              case 'countByIndex': {
                if (!containsName(store.indexNames, operation.indexName)) {
                  throw new Error(`الفهرس ${operation.indexName} غير موجود في ${operation.store}.`);
                }
                const index = store.index(operation.indexName);
                if (operation.method === 'getAllByIndex') {
                  request = operation.count === undefined
                    ? (operation.query === undefined ? index.getAll() : index.getAll(operation.query))
                    : index.getAll(operation.query, operation.count);
                } else if (operation.method === 'getByIndex') {
                  request = index.get(operation.query);
                } else {
                  request = operation.query === undefined ? index.count() : index.count(operation.query);
                }
                break;
              }
              case 'add': request = store.add(operation.value); break;
              case 'put': request = store.put(operation.value); break;
              case 'delete': request = store.delete(operation.key); break;
              case 'clear': request = store.clear(); break;
              default: throw new Error('عملية تخزين غير مدعومة.');
            }
            request.onsuccess = () => { results[index] = request.result; };
            request.onerror = () => {
              try { transaction.abort(); } catch (_) {}
              fail(request.error || new Error(`فشلت عملية ${operation.method} على ${operation.store}.`));
            };
          });
        } catch (error) {
          try { transaction?.abort(); } catch (_) {}
          fail(error);
        }
      });
    }

    commitBatch({ writes = [], outbox = null } = {}) {
      if (!Array.isArray(writes)) return Promise.reject(new TypeError('قائمة الكتابات غير صالحة.'));
      const normalizedWrites = writes.map((write, index) => {
        if (!write || typeof write !== 'object') throw new TypeError(`كتابة رقم ${index + 1} غير صالحة.`);
        const store = String(write.store || '');
        const method = String(write.method || '');
        if (!store || !this.hasStore(store)) throw new Error(`مخزن تخزين غير معروف: ${store || '(فارغ)'}`);
        if (!['add', 'put', 'delete', 'clear'].includes(method)) throw new Error(`كتابة غير مدعومة: ${method}`);
        if ((method === 'add' || method === 'put') && !('value' in write)) throw new TypeError(`عملية ${method} تحتاج value.`);
        if (method === 'delete' && !('key' in write)) throw new TypeError('عملية delete تحتاج key.');
        return { ...write, store, method };
      });
      const outboxChanges = outbox?.changes || [];
      if (!Array.isArray(outboxChanges)) return Promise.reject(new TypeError('تغييرات طابور المزامنة غير صالحة.'));
      if (outboxChanges.length && !this.hasStore(outbox.store || 'cloud_outbox')) {
        return Promise.reject(new Error('مخزن طابور المزامنة غير متاح.'));
      }
      for (const change of outboxChanges) {
        if (!change || !this.hasStore(String(change.store || '')) || !change.row || !['put', 'delete'].includes(change.action)) {
          return Promise.reject(new TypeError('أحد تغييرات طابور المزامنة غير صالح.'));
        }
        if (!change.operationUuid) return Promise.reject(new TypeError('كل تغيير مزامنة يحتاج operationUuid احتياطيًا.'));
      }
      if (!normalizedWrites.length && !outboxChanges.length) return Promise.resolve({ writes: 0, outbox: 0 });

      const outboxStoreName = String(outbox?.store || 'cloud_outbox');
      const transactionStores = [...new Set([
        ...normalizedWrites.map(item => item.store),
        ...(outboxChanges.length ? [outboxStoreName] : [])
      ])];
      return new Promise((resolve, reject) => {
        let transaction;
        let settled = false;
        const fail = error => {
          if (settled) return;
          settled = true;
          reject(asError(error, 'فشلت المعاملة الذرية لحفظ البيانات.'));
        };
        try {
          transaction = this.database.transaction(transactionStores, 'readwrite');
          transaction.oncomplete = () => {
            if (settled) return;
            settled = true;
            resolve({ writes: normalizedWrites.length, outbox: outboxChanges.length });
          };
          transaction.onerror = () => fail(transaction.error);
          transaction.onabort = () => fail(transaction.error || new Error('تم إلغاء المعاملة الذرية؛ لم يتم اعتماد التغييرات.'));

          for (const write of normalizedWrites) {
            const store = transaction.objectStore(write.store);
            if (write.method === 'add') store.add(write.value);
            else if (write.method === 'put') store.put(write.value);
            else if (write.method === 'delete') store.delete(write.key);
            else store.clear();
          }

          if (outboxChanges.length) {
            const outboxStore = transaction.objectStore(outboxStoreName);
            const writeOutbox = pending => {
              try {
                const owner = outbox.owner || {};
                const inFlight = new Set((outbox.inFlightOperationUuids || []).map(String));
                const now = String(outbox.now || new Date().toISOString());
                for (const change of outboxChanges) {
                  const row = change.row;
                  const recordUuid = String(row._cloudUuid || '');
                  if (!recordUuid) throw new Error('سجل المزامنة لا يحتوي على UUID ثابت.');
                  const same = pending.filter(operation => operation.store_name === change.store && operation.record_uuid === recordUuid);
                  const sameOwner = operation => Boolean(owner.tenant_id && operation.tenant_id === owner.tenant_id &&
                    operation.device_id === owner.device_id && operation.device_mode === owner.device_mode);
                  const existing = same.find(operation => sameOwner(operation) && !inFlight.has(String(operation.operation_uuid)));
                  const sending = same.find(operation => sameOwner(operation) && inFlight.has(String(operation.operation_uuid)));
                  const clean = { ...row };
                  delete clean._cloudUuid;
                  delete clean._cloudRevision;
                  const action = change.action;
                  const operationUuid = existing?.operation_uuid || change.operationUuid;
                  const baseRevision = existing?.base_revision ?? (sending ? Number(sending.base_revision) + 1 : Number(row._cloudRevision) || 0);
                  const createdAt = existing?.created_at || now;
                  outboxStore.put({
                    operation_uuid: operationUuid, record_uuid: recordUuid, store_name: change.store, action,
                    base_revision: baseRevision, created_at: createdAt, ...owner,
                    record_id: Number(row.id),
                    ...(action === 'put' ? { record_data: clean } : { record_snapshot: clean })
                  });
                  pending.push({ operation_uuid: operationUuid, record_uuid: recordUuid, store_name: change.store,
                    action, base_revision: baseRevision, created_at: createdAt, ...owner });
                }
              } catch (error) {
                try { transaction.abort(); } catch (_) {}
                fail(error);
              }
            };
            if (outbox.coalesce === false) writeOutbox([]);
            else {
              const pendingRequest = outboxStore.getAll();
              pendingRequest.onsuccess = () => writeOutbox(pendingRequest.result || []);
              pendingRequest.onerror = () => {
                try { transaction.abort(); } catch (_) {}
                fail(pendingRequest.error || new Error('تعذرت قراءة طابور المزامنة داخل المعاملة.'));
              };
            }
          }
        } catch (error) {
          try { transaction?.abort(); } catch (_) {}
          fail(error);
        }
      });
    }

    clearOperationalData({
      storesToClear = [], outboxStore = 'cloud_outbox', preserveOutboxStoreNames = [],
      metaStore = 'cloud_meta', preserveMetaKeys = [], metaUpdates = []
    } = {}) {
      if (!Array.isArray(storesToClear) || !Array.isArray(metaUpdates) || !Array.isArray(preserveMetaKeys) || !Array.isArray(preserveOutboxStoreNames)) {
        return Promise.reject(new TypeError('خيارات تنظيف البيانات غير صالحة.'));
      }
      for (const update of metaUpdates) {
        if (!update || update.key === undefined || update.key === null) return Promise.reject(new TypeError('تحديث metadata غير صالح.'));
      }
      const clearNames = [...new Set(storesToClear.map(String))];
      const names = [...new Set([...clearNames, outboxStore, metaStore])];
      for (const name of names) if (!this.hasStore(name)) return Promise.reject(new Error(`مخزن تخزين غير معروف: ${name}`));
      return new Promise((resolve, reject) => {
        let transaction;
        let settled = false;
        const fail = error => { if (!settled) { settled = true; reject(asError(error, 'فشل تنظيف البيانات المحلية.')); } };
        try {
          transaction = this.database.transaction(names, 'readwrite');
          transaction.oncomplete = () => { if (!settled) { settled = true; resolve(true); } };
          transaction.onerror = () => fail(transaction.error);
          transaction.onabort = () => fail(transaction.error || new Error('تم إلغاء تنظيف البيانات المحلية.'));
          for (const name of clearNames) transaction.objectStore(name).clear();
          const outbox = transaction.objectStore(outboxStore);
          const outboxRequest = outbox.getAll();
          outboxRequest.onsuccess = () => {
            const keep = new Set(preserveOutboxStoreNames.map(String));
            for (const row of outboxRequest.result || []) if (!keep.has(String(row?.store_name || ''))) outbox.delete(row.operation_uuid);
          };
          outboxRequest.onerror = () => { try { transaction.abort(); } catch (_) {} };
          const meta = transaction.objectStore(metaStore);
          const metaRequest = meta.getAll();
          metaRequest.onsuccess = () => {
            const keep = new Set(preserveMetaKeys.map(String));
            for (const row of metaRequest.result || []) if (!keep.has(String(row?.key || ''))) meta.delete(row.key);
            for (const update of metaUpdates) meta.put({ key: update.key, value: update.value });
          };
          metaRequest.onerror = () => { try { transaction.abort(); } catch (_) {} };
        } catch (error) {
          try { transaction?.abort(); } catch (_) {}
          fail(error);
        }
      });
    }

    acknowledgeOutboxBatch(operations = [], conflictMap = {}) {
      const accepted = Array.isArray(operations) ? operations.filter(operation =>
        operation && typeof operation.operation_uuid === 'string' && operation.operation_uuid
      ) : [];
      const recordStores = [...new Set(accepted.filter(operation => operation.action === 'put' && this.hasStore(operation.store_name))
        .map(operation => operation.store_name))];
      const names = [...new Set(['cloud_outbox', 'cloud_meta', ...recordStores])];
      for (const name of names) if (!this.hasStore(name)) return Promise.reject(new Error(`مخزن تخزين غير معروف: ${name}`));
      return new Promise((resolve, reject) => {
        let transaction;
        let settled = false;
        const fail = error => { if (!settled) { settled = true; reject(asError(error, 'فشل اعتماد دفعة المزامنة.')); } };
        try {
          transaction = this.database.transaction(names, 'readwrite');
          transaction.oncomplete = () => { if (!settled) { settled = true; resolve({ acknowledged: accepted.length }); } };
          transaction.onerror = () => fail(transaction.error);
          transaction.onabort = () => fail(transaction.error || new Error('تم إلغاء اعتماد دفعة المزامنة.'));
          const outbox = transaction.objectStore('cloud_outbox');
          const meta = transaction.objectStore('cloud_meta');
          for (const operation of accepted) {
            outbox.delete(operation.operation_uuid);
            if (operation.action !== 'put' || !this.hasStore(operation.store_name)) continue;
            const id = Number(operation.record_data?.id);
            if (!Number.isSafeInteger(id) || id <= 0) continue;
            const store = transaction.objectStore(operation.store_name);
            const request = store.get(id);
            request.onsuccess = () => {
              const current = request.result;
              if (!current || current._cloudUuid !== operation.record_uuid) return;
              const nextRevision = Math.max(Number(current._cloudRevision) || 0,
                Math.max(0, Number(operation.base_revision) || 0) + 1);
              store.put({ ...current, _cloudRevision: nextRevision });
            };
            request.onerror = () => { try { transaction.abort(); } catch (_) {} };
          }
          meta.put({ key: 'cloud_sync_conflicts', value: JSON.stringify(conflictMap && typeof conflictMap === 'object' ? conflictMap : {}) });
        } catch (error) {
          try { transaction?.abort(); } catch (_) {}
          fail(error);
        }
      });
    }

    acquireMetaLease(storeName, key, owner, now, expiresAt) {
      return this._mutateMetaLease(storeName, key, owner, { mode: 'acquire', now, expiresAt });
    }

    renewMetaLease(storeName, key, owner, expiresAt) {
      return this._mutateMetaLease(storeName, key, owner, { mode: 'renew', expiresAt });
    }

    releaseMetaLease(storeName, key, owner) {
      return this._mutateMetaLease(storeName, key, owner, { mode: 'release' });
    }

    _mutateMetaLease(storeName, key, owner, options) {
      if (!this.hasStore(storeName)) return Promise.reject(new Error(`مخزن تخزين غير معروف: ${storeName}`));
      return new Promise((resolve, reject) => {
        let transaction;
        let changed = false;
        let settled = false;
        const fail = error => { if (!settled) { settled = true; reject(asError(error, 'تعذر تحديث قفل التخزين المحلي.')); } };
        try {
          transaction = this.database.transaction(storeName, 'readwrite');
          transaction.oncomplete = () => { if (!settled) { settled = true; resolve(changed); } };
          transaction.onerror = () => fail(transaction.error);
          transaction.onabort = () => fail(transaction.error || new Error('تم إلغاء تحديث القفل.'));
          const store = transaction.objectStore(storeName);
          const request = store.get(key);
          request.onsuccess = () => {
            const value = request.result?.value;
            if (options.mode === 'acquire') {
              if (!value || Number(value.expiresAt) <= Number(options.now) || value.owner === owner) {
                store.put({ key, value: { owner, expiresAt: Number(options.expiresAt) } });
                changed = true;
              }
            } else if (options.mode === 'renew') {
              if (value?.owner === owner) {
                store.put({ key, value: { owner, expiresAt: Number(options.expiresAt) } });
                changed = true;
              }
            } else if (options.mode === 'release' && value?.owner === owner) {
              store.delete(key);
              changed = true;
            }
          };
          request.onerror = () => { try { transaction.abort(); } catch (_) {} };
        } catch (error) {
          try { transaction?.abort(); } catch (_) {}
          fail(error);
        }
      });
    }

    snapshot(storeNames) {
      if (!Array.isArray(storeNames) || !storeNames.length) return Promise.reject(new TypeError('قائمة مخازن اللقطة غير صالحة.'));
      const unique = [...new Set(storeNames.map(String))];
      return this.execute(unique.map(store => ({ store, method: 'getAll' })), { mode: 'readonly' })
        .then(results => Object.fromEntries(unique.map((store, index) => [store, results[index] || []])));
    }
  }


  const SQLITE_STORES = new Set([
    'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales', 'installments',
    'transactions', 'supplier_dues', 'audit_logs', 'branches', 'defaults', 'traffic',
    'notifications', 'collection_notes', 'outgoing_records', 'cloud_meta', 'cloud_outbox',
    'backup_snapshots', 'file_handles'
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
      if (!/^bakry_erp_stage3(?:c|f)_[a-z0-9_-]{1,60}\.sqlite$/i.test(String(databaseName || ''))) {
        throw new TypeError('اسم قاعدة SQLite يجب أن يكون قاعدة اختبار معزولة خاصة بالمرحلة 3C.');
      }
      if (!bridge || typeof bridge.openDatabase !== 'function' || typeof bridge.request !== 'function') {
        throw new Error('جسر SQLite غير محمل. استمر باستخدام IndexedDB دون تغيير.');
      }
      this.databaseName = String(databaseName);
      this.bridge = bridge;
      this.kind = 'sqlite-opfs-sahpool';
      this.contractVersion = 2;
      this._openPromise = null;
      this._closed = false;
    }

    hasStore(storeName) { return SQLITE_STORES.has(String(storeName)); }

    hasIndex(storeName, indexName) {
      return (storeName === 'installments' && ['bySaleId', 'byStatus'].includes(indexName)) ||
        (storeName === 'collection_notes' && indexName === 'bySaleId');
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
          throw new Error('SQLite لا تخزن FileSystemDirectoryHandle؛ يظل backup-directory محفوظًا في IndexedDB.');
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
      return this.bridge.request('close-database', { databaseName: this.databaseName });
    }
  }

  const adapter = Object.freeze({
    contractVersion: 2,
    createIndexedDbDriver(database) { return new IndexedDBStorageDriver(database); },
    createSqliteDriver(options) { return new SQLiteStorageDriver(options); },
    supportedDrivers: Object.freeze(['indexeddb', 'sqlite-opfs-sahpool']),
    writeMethods: Object.freeze([...WRITE_METHODS]),
    readMethods: Object.freeze([...READ_METHODS])
  });
  global.MotoDBStorageAdapter = adapter;
  if (global.window && global.window !== global) global.window.MotoDBStorageAdapter = adapter;
})(globalThis);
