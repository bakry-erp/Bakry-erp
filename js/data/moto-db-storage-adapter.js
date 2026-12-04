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

    snapshot(storeNames) {
      if (!Array.isArray(storeNames) || !storeNames.length) return Promise.reject(new TypeError('قائمة مخازن اللقطة غير صالحة.'));
      const unique = [...new Set(storeNames.map(String))];
      return this.execute(unique.map(store => ({ store, method: 'getAll' })), { mode: 'readonly' })
        .then(results => Object.fromEntries(unique.map((store, index) => [store, results[index] || []])));
    }
  }

  global.MotoDBStorageAdapter = Object.freeze({
    contractVersion: 1,
    createIndexedDbDriver(database) { return new IndexedDBStorageDriver(database); },
    supportedDrivers: Object.freeze(['indexeddb']),
    writeMethods: Object.freeze([...WRITE_METHODS]),
    readMethods: Object.freeze([...READ_METHODS])
  });
})(window);
