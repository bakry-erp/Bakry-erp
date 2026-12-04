/* Safe opt-in bridge to the SQLite SharedWorker. V9.3.59 does not replace MotoDB. */
(() => {
  'use strict';

  const VERSION = '9.3.59';
  const WORKER_URL = new URL('./sqlite-db.shared-worker.js?v=' + VERSION, document.currentScript?.src || window.location.href);
  let sharedWorker = null;
  let sharedPort = null;
  let nextRequestId = 1;
  const pending = new Map();

  function connect() {
    if (sharedPort) return Promise.resolve(true);
    if (typeof SharedWorker !== 'function') {
      return Promise.reject(new Error('SharedWorker غير متاح في هذا المتصفح؛ سيستمر البرنامج باستخدام IndexedDB دون تغيير.'));
    }
    if (!window.isSecureContext) {
      return Promise.reject(new Error('محرك SQLite يحتاج HTTPS أو localhost حتى يسمح المتصفح بالتخزين الدائم.'));
    }

    try {
      sharedWorker = new SharedWorker(WORKER_URL, {
        name: 'bakry-erp-sqlite-runtime-v9-3-59',
        type: 'module'
      });
      sharedPort = sharedWorker.port;
      sharedPort.onmessage = event => {
        const message = event.data || {};
        const waiter = pending.get(message.requestId);
        if (!waiter) return;
        pending.delete(message.requestId);
        clearTimeout(waiter.timer);
        if (message.ok) waiter.resolve(message.result);
        else waiter.reject(new Error(message.error?.message || 'تعذر تنفيذ طلب SQLite.'));
      };
      sharedPort.onmessageerror = () => {
        for (const waiter of pending.values()) {
          clearTimeout(waiter.timer);
          waiter.reject(new Error('تعذر استقبال رد محرك SQLite.'));
        }
        pending.clear();
      };
      sharedPort.start();
      return request('hello').then(hello => {
        if (hello?.workerVersion !== VERSION || hello?.coordinatorVersion !== VERSION || hello?.protocolVersion !== 2 || hello?.workerType !== 'DedicatedWorker') {
          closePort();
          throw new Error(`عدم تطابق هوية عمال SQLite. المتوقع Coordinator/Worker ${VERSION} مع DedicatedWorker Protocol 2؛ الموجود Coordinator ${hello?.coordinatorVersion || 'غير معروف'} / Worker ${hello?.workerVersion || 'غير معروف'} / Type ${hello?.workerType || 'غير معروف'}. أعد تحميل V9.3.59. لم يتم تغيير قاعدة بيانات البرنامج.`);
        }
        return true;
      });
    } catch (error) {
      sharedPort = null;
      sharedWorker = null;
      return Promise.reject(error);
    }
  }

  function request(action, payload = {}, timeoutMs = 45000) {
    return connect().then(() => new Promise((resolve, reject) => {
      const requestId = nextRequestId++;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error('انتهت مهلة انتظار محرك SQLite. لم يتم تغيير محرك بيانات البرنامج.'));
      }, timeoutMs);
      pending.set(requestId, { resolve, reject, timer });
      sharedPort.postMessage({ requestId, action, payload });
    }));
  }

  function closePort() {
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('تم إغلاق اتصال تشخيص SQLite.'));
    }
    pending.clear();
    try { sharedPort?.close(); } catch (_) {}
    sharedPort = null;
    sharedWorker = null;
  }

  window.BakrySQLiteBridge = Object.freeze({
    version: VERSION,
    status: () => Object.freeze({ connected: Boolean(sharedPort), liveWritesEnabled: false, sourceEngine: 'MotoDB/IndexedDB' }),
    connect,
    request,
    inspect: () => request('inspect'),
    runSmokeTest: () => request('smoke-test', {}, 90000),
    openDatabase: databaseName => request('open-database', { databaseName }, 90000),
    closeDatabase: databaseName => request('close-database', { databaseName }),
    close: closePort
  });
})();
