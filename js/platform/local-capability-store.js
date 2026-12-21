/* Bakry ERP — device-local capability vault. FileSystem handles stay outside business SQLite payloads. */
(() => {
  'use strict';
  const DB_NAME = 'bakry_erp_capabilities_v1'; // Capability-only vault; never stores business records.
  const STORE_NAME = 'capabilities';
  let opening = null;
  let database = null;

  function open() {
    if (database) return Promise.resolve(database);
    if (opening) return opening;
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB غير متاح لحفظ صلاحيات مجلد النسخ.'));
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      };
      request.onsuccess = () => {
        database = request.result;
        database.onversionchange = () => { database.close(); database = null; opening = null; };
        resolve(database);
      };
      request.onerror = () => reject(request.error || new Error('تعذر فتح مخزن صلاحيات الجهاز.'));
      request.onblocked = () => reject(new Error('مخزن صلاحيات الجهاز مستخدم من نافذة أخرى.'));
    }).finally(() => { opening = null; });
    return opening;
  }

  async function transact(mode, callback) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      let result;
      try { result = callback(store); } catch (error) { try { tx.abort(); } catch (_) {} reject(error); return; }
      tx.oncomplete = () => resolve(result?.result);
      tx.onerror = () => reject(tx.error || result?.error || new Error('فشلت معاملة مخزن الصلاحيات.'));
      tx.onabort = () => reject(tx.error || new Error('أُلغيت معاملة مخزن الصلاحيات.'));
    });
  }

  async function get(key) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(String(key));
      request.onsuccess = () => resolve(request.result?.value ?? null);
      request.onerror = () => reject(request.error || new Error('تعذرت قراءة صلاحية الجهاز.'));
    });
  }
  async function put(key, value) {
    if (!value || !['directory', 'file'].includes(value.kind)) throw new TypeError('مقبض نظام الملفات غير صالح.');
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ key: String(key), value, savedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('تعذر حفظ مقبض مجلد النسخ.'));
      tx.onabort = () => reject(tx.error || new Error('أُلغيت عملية حفظ مقبض مجلد النسخ.'));
    });
  }
  async function remove(key) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(String(key));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('تعذر حذف مقبض مجلد النسخ.'));
    });
  }

  window.BakryLocalCapabilities = Object.freeze({ get, put, remove, close() { database?.close(); database = null; opening = null; }, databaseName: DB_NAME });
})();
