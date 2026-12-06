/* Safe opt-in SQLite bridge. Direct DedicatedWorker + Web Locks lease; MotoDB remains IndexedDB. */
(() => {
  'use strict';

  const VERSION = '9.3.84';
  const PROTOCOL_VERSION = 3;
  const LOCK_NAME = 'bakry-erp-sqlite-opfs-owner-v1';
  const WORKER_URL = new URL('./sqlite-db.dedicated-worker.js?v=' + VERSION, document.currentScript?.src || window.location.href);
  let worker = null;
  let connecting = null;
  let connected = false;
  let nextRequestId = 1;
  let lockAttempt = null;
  let lockRelease = null;
  let lockHeld = false;
  const pending = new Map();

  function makeError(message, name = 'Error') {
    const error = new Error(message);
    error.name = name;
    return error;
  }

  function settlePending(error) {
    for (const [requestId, waiter] of pending) {
      pending.delete(requestId);
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }

  function releaseOriginLock() {
    if (typeof lockRelease === 'function') {
      const release = lockRelease;
      lockRelease = null;
      try { release(); } catch (_) {}
    }
    lockHeld = false;
  }

  function acquireOriginLock() {
    if (lockHeld) return Promise.resolve(true);
    if (lockAttempt) return lockAttempt;
    if (typeof navigator.locks?.request !== 'function') {
      return Promise.reject(makeError('هذا المتصفح لا يوفر Web Locks اللازمة لمنع فتح ملف SQLite نفسه من أكثر من تبويب. سيظل البرنامج على IndexedDB بأمان.', 'NotSupportedError'));
    }

    lockAttempt = new Promise((resolve, reject) => {
      let entered = false;
      navigator.locks.request(LOCK_NAME, { mode: 'exclusive', ifAvailable: true }, async lock => {
        if (!lock) {
          reject(makeError('قاعدة SQLite التجريبية مستخدمة بالفعل من تبويب أو نافذة أخرى على هذا الجهاز. أغلق الاختبار الآخر ثم أعد المحاولة.', 'LockNotGrantedError'));
          return;
        }
        entered = true;
        lockHeld = true;
        resolve(true);
        await new Promise(release => { lockRelease = release; });
        lockHeld = false;
        lockRelease = null;
      }).catch(error => {
        if (!entered) reject(error);
      });
    }).finally(() => {
      lockAttempt = null;
    });
    return lockAttempt;
  }

  function rawRequest(action, payload = {}, timeoutMs = 45000) {
    if (!worker) return Promise.reject(makeError('عامل SQLite غير منشأ.'));
    return new Promise((resolve, reject) => {
      const requestId = nextRequestId++;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(makeError('انتهت مهلة انتظار محرك SQLite. لم يتم تغيير محرك بيانات البرنامج.', 'TimeoutError'));
      }, timeoutMs);
      pending.set(requestId, { resolve, reject, timer });
      try {
        worker.postMessage({ requestId, action, payload });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(requestId);
        reject(error);
      }
    });
  }

  function destroyWorker(reason) {
    if (worker) {
      try { worker.terminate(); } catch (_) {}
    }
    worker = null;
    connected = false;
    if (reason) settlePending(reason);
  }

  async function connect() {
    if (connected && worker && lockHeld) return true;
    if (connecting) return connecting;

    connecting = (async () => {
      if (!window.isSecureContext) {
        throw makeError('محرك SQLite يحتاج HTTPS أو localhost حتى يسمح المتصفح بالتخزين الدائم.', 'SecurityError');
      }
      await acquireOriginLock();
      if (typeof Worker !== 'function') {
        throw makeError('هذا المتصفح لا يدعم Dedicated Worker. سيستمر البرنامج باستخدام IndexedDB دون تغيير.', 'NotSupportedError');
      }
      worker = new Worker(WORKER_URL, {
        type: 'module',
        name: `bakry-erp-sqlite-opfs-v${VERSION}`
      });
      worker.onmessage = event => {
        const message = event.data || {};
        const waiter = pending.get(message.requestId);
        if (!waiter) return;
        pending.delete(message.requestId);
        clearTimeout(waiter.timer);
        if (message.ok) waiter.resolve(message.result);
        else waiter.reject(makeError(message.error?.message || 'تعذر تنفيذ طلب SQLite.', message.error?.name || 'Error'));
      };
      worker.onerror = event => {
        event.preventDefault?.();
        const error = makeError(`تعذر تشغيل Dedicated Worker الخاص بـ SQLite: ${event.message || 'خطأ تحميل غير معروف'}`);
        destroyWorker(error);
        releaseOriginLock();
      };
      worker.onmessageerror = () => {
        const error = makeError('تعذر استقبال رد محرك SQLite.');
        destroyWorker(error);
        releaseOriginLock();
      };

      const hello = await rawRequest('hello', {}, 30000);
      const valid = hello?.workerVersion === VERSION
        && hello?.bridgeProtocol === PROTOCOL_VERSION
        && hello?.workerType === 'DedicatedWorker'
        && hello?.opfsSyncAccessHandle === true
        && hello?.originLockRequired === true;
      if (!valid) {
        throw makeError(`هوية عامل SQLite غير مطابقة. المتوقع DedicatedWorker ${VERSION} / Protocol ${PROTOCOL_VERSION} / OPFS SyncAccessHandle / Web Lock. الموجود: ${JSON.stringify(hello)}.`, 'VersionError');
      }
      connected = true;
      return true;
    })().catch(error => {
      destroyWorker();
      releaseOriginLock();
      throw error;
    }).finally(() => {
      connecting = null;
    });
    return connecting;
  }

  function request(action, payload = {}, timeoutMs = 45000) {
    return connect().then(() => rawRequest(action, payload, timeoutMs));
  }

  function closePort() {
    destroyWorker(makeError('تم إغلاق اتصال تشخيص SQLite.'));
    releaseOriginLock();
  }

  window.addEventListener('pagehide', closePort, { once: true });
  window.BakrySQLiteBridge = Object.freeze({
    version: VERSION,
    protocolVersion: PROTOCOL_VERSION,
    lockName: LOCK_NAME,
    status: () => Object.freeze({
      connected: Boolean(connected && worker),
      workerType: 'DedicatedWorker',
      originLockHeld: lockHeld,
      liveWritesEnabled: false,
      sourceEngine: 'MotoDB/IndexedDB'
    }),
    connect,
    request,
    inspect: () => request('inspect'),
    runSmokeTest: () => request('smoke-test', {}, 90000),
    openCleanDatabase: () => request('open-clean-database', {}, 90000),
    inspectCleanDatabase: () => request('inspect-clean-database', {}, 30000),
    closeCleanDatabase: () => request('close-clean-database', {}, 30000),
    openDatabase: databaseName => request('open-database', { databaseName }, 90000),
    closeDatabase: databaseName => request('close-database', { databaseName }),
    close: closePort
  });
})();
