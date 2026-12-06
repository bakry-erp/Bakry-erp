/* Local-first import lock. It uses the same exclusive data-write lock as MotoDB mutations. */
(() => {
  'use strict';

  function databaseScope(databaseName) {
    return String(databaseName || 'bakry_erp_local').replace(/[^a-z0-9_-]/gi, '_');
  }
  function lockName(databaseName) {
    return `bakry-erp-data-write:${databaseScope(databaseName)}`;
  }

  async function withImportLock(task, options = {}) {
    if (typeof task !== 'function') throw new TypeError('مهمة استيراد النسخة غير صالحة.');
    const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 300000);
    const databaseName = options.databaseName || window.MotoDB?.dbName || window.MotoDB?.db?.name || 'bakry_erp_local';

    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      let acquired = false;
      let timedOut = false;
      let timer = null;
      try {
        const request = navigator.locks.request(lockName(databaseName), {
          mode: 'exclusive',
          ...(controller ? { signal: controller.signal } : {})
        }, async lock => {
          if (!lock) return { acquired: false };
          acquired = true;
          if (timer) clearTimeout(timer);
          return { acquired: true, value: await task(), fallback: 'web-locks-local' };
        });
        if (controller) {
          timer = setTimeout(() => {
            if (acquired) return;
            timedOut = true;
            try { controller.abort(); } catch (_) {}
          }, timeoutMs);
        }
        return await request.catch(error => {
          if (timedOut && !acquired) {
            throw new Error('انتهت مهلة انتظار قفل قاعدة البيانات بسبب وجود عملية أخرى في تبويب مختلف. لم يبدأ الاستيراد ولم تتغير البيانات.');
          }
          throw error;
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    // On browsers without Web Locks, use the existing IndexedDB-backed lease.
    // This coordinates local writes but does not start or call any cloud service.
    if (typeof window.CloudSync?.withSyncLock === 'function') {
      const outcome = await window.CloudSync.withSyncLock(task, { timeoutMs });
      if (!outcome?.acquired) {
        throw new Error('تعذر الحصول على قفل محلي آمن لقاعدة البيانات. لم يبدأ الاستيراد ولم تتغير البيانات.');
      }
      return { acquired: true, value: outcome.value, fallback: 'indexeddb-local-lease' };
    }

    throw new Error('المتصفح لا يوفر وسيلة آمنة لتنسيق عمليات الكتابة بين التبويبات. لم يبدأ الاستيراد لحماية البيانات.');
  }

  window.BakryBackupImportCoordinator = Object.freeze({
    version: '1.0.0',
    withImportLock,
    getLockName: lockName
  });
})();
