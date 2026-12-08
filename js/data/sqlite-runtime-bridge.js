/* Production local SQLite bridge. Dedicated Worker + awaited Web Locks lease; SQLite is the only business-data provider. */
(() => {
  'use strict';

  const VERSION = '9.3.96-r40';
  const PROTOCOL_VERSION = 6;
  const LOCK_NAME = 'bakry-erp-sqlite-opfs-owner-v1';
  const WORKER_URL = new URL('./sqlite-db.dedicated-worker.js?v=' + VERSION, document.currentScript?.src || window.location.href);
  let worker = null;
  let connecting = null;
  let connected = false;
  let nextRequestId = 1;
  let lockAttempt = null;
  let lockRequestTask = null;
  let lockRelease = null;
  let lockClosing = null;
  let lockReleaseRequested = false;
  let lockHeld = false;
  let licenseDatabaseOpened = false;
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

  function acquireOriginLock() {
    if (lockClosing) return lockClosing.then(acquireOriginLock);
    if (lockHeld) return Promise.resolve(true);
    if (lockAttempt) return lockAttempt;
    if (typeof navigator.locks?.request !== 'function') {
      return Promise.reject(makeError('هذا المتصفح لا يوفر Web Locks اللازمة لمنع فتح ملف SQLite نفسه من أكثر من تبويب. سيظل البرنامج على IndexedDB بأمان.', 'NotSupportedError'));
    }

    let resolveAcquired;
    let rejectAcquired;
    let acquiredSettled = false;
    let entered = false;
    const acquired = new Promise((resolve, reject) => {
      resolveAcquired = resolve;
      rejectAcquired = reject;
    });
    lockReleaseRequested = false;

    const requestTask = navigator.locks.request(LOCK_NAME, { mode: 'exclusive', ifAvailable: true }, async lock => {
      if (!lock) {
        if (!acquiredSettled) {
          acquiredSettled = true;
          rejectAcquired(makeError('قاعدة SQLite التجريبية مستخدمة بالفعل من تبويب أو نافذة أخرى على هذا الجهاز. أغلق الاختبار الآخر ثم أعد المحاولة.', 'LockNotGrantedError'));
        }
        return;
      }

      entered = true;
      lockHeld = true;
      if (!acquiredSettled) {
        acquiredSettled = true;
        resolveAcquired(true);
      }

      // The lock remains owned until the callback itself finishes. Releasing the
      // signal is not enough: close() must await requestTask before reporting free.
      await new Promise(resolve => {
        let released = false;
        lockRelease = () => {
          if (released) return;
          released = true;
          resolve();
        };
        if (lockReleaseRequested) lockRelease();
      });
    }).catch(error => {
      if (!entered && !acquiredSettled) {
        acquiredSettled = true;
        rejectAcquired(error);
      }
    });

    lockRequestTask = requestTask;
    requestTask.then(() => {
      if (!lockHeld && lockRequestTask === requestTask && !lockClosing) lockRequestTask = null;
    });

    lockAttempt = acquired;
    acquired.then(() => {
      if (lockAttempt === acquired) lockAttempt = null;
    }, () => {
      if (lockAttempt === acquired) lockAttempt = null;
    });
    return acquired;
  }

  function releaseOriginLock() {
    if (lockClosing) return lockClosing;

    lockClosing = (async () => {
      lockReleaseRequested = true;
      if (typeof lockRelease === 'function') {
        try { lockRelease(); } catch (_) {}
      }

      const requestTask = lockRequestTask;
      if (requestTask) {
        // Web Locks releases ownership only after the callback's promise settles.
        // Await that settlement to prevent an immediate reacquire race.
        await requestTask;
      }
      if (lockRequestTask === requestTask) lockRequestTask = null;
      lockRelease = null;
      lockHeld = false;
      lockReleaseRequested = false;
    })().finally(() => {
      lockClosing = null;
    });

    return lockClosing;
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
    if (connected && worker && lockHeld && !lockClosing) return true;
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
        void releaseOriginLock().catch(() => {});
      };
      worker.onmessageerror = () => {
        const error = makeError('تعذر استقبال رد محرك SQLite.');
        destroyWorker(error);
        void releaseOriginLock().catch(() => {});
      };

      const hello = await rawRequest('hello', {}, 30000);
      const valid = hello?.workerVersion === VERSION
        && hello?.bridgeProtocol === PROTOCOL_VERSION
        && hello?.workerType === 'DedicatedWorker'
        && hello?.opfsSyncAccessHandle === true
        && hello?.originLockRequired === true
        && hello?.liveWritesEnabled === true;
      if (!valid) {
        throw makeError(`هوية عامل SQLite غير مطابقة. المتوقع DedicatedWorker ${VERSION} / Protocol ${PROTOCOL_VERSION} / OPFS SyncAccessHandle / Web Lock. الموجود: ${JSON.stringify(hello)}.`, 'VersionError');
      }
      connected = true;
      return true;
    })().catch(async error => {
      destroyWorker();
      await releaseOriginLock();
      throw error;
    }).finally(() => {
      connecting = null;
    });
    return connecting;
  }

  function hasSuccessfulBusinessWrite(action, payload = {}) {
    if (String(payload.databaseName || '') !== 'bakry_erp_clean_local_v1.sqlite') return false;
    if (['database-commit-batch', 'database-clear-operational-data', 'database-acknowledge-outbox', 'database-meta-lease'].includes(action)) return true;
    if (action !== 'database-execute') return false;
    const writes = new Set(['add', 'put', 'delete', 'clear']);
    const operations = Array.isArray(payload.operations) ? payload.operations : [];
    return payload.options?.mode === 'readwrite' || operations.some(operation => writes.has(String(operation?.method || '')));
  }

  function request(action, payload = {}, timeoutMs = 45000) {
    return connect().then(() => rawRequest(action, payload, timeoutMs)).then(result => {
      if (hasSuccessfulBusinessWrite(action, payload)) {
        // Debounced SQLite file snapshot: this becomes active only after the clean DB is approved for writes.
        try { window.BakrySQLiteBackupEngine?.scheduleAutomatic?.({ databaseName: payload.databaseName, delayMs: 30000 }); } catch (_) {}
      }
      return result;
    });
  }

  async function closePort() {
    if (connected && worker && licenseDatabaseOpened) {
      try { await rawRequest('license-db-close', {}, 15000); } catch (_) {}
      licenseDatabaseOpened = false;
    }
    destroyWorker(makeError('تم إغلاق اتصال SQLite.'));
    await releaseOriginLock();
    return Object.freeze({ closed: true, originLockReleased: !lockHeld && !lockRequestTask });
  }

  async function openLicenseDatabase(payload = {}) {
    const result = await request('license-db-open', payload, 90000);
    licenseDatabaseOpened = true;
    return result;
  }
  async function closeLicenseDatabase() {
    if (!licenseDatabaseOpened) return { closed: false, alreadyClosed: true };
    try { return await request('license-db-close', {}, 30000); }
    finally { licenseDatabaseOpened = false; }
  }

  window.addEventListener('pagehide', () => { void closePort().catch(() => {}); }, { once: true });
  window.BakrySQLiteBridge = Object.freeze({
    version: VERSION,
    protocolVersion: PROTOCOL_VERSION,
    lockName: LOCK_NAME,
    status: () => Object.freeze({
      connected: Boolean(connected && worker),
      workerType: 'DedicatedWorker',
      originLockHeld: lockHeld,
      originLockReleasePending: Boolean(lockClosing || lockReleaseRequested),
      liveWritesEnabled: true,
      sourceEngine: 'SQLite WASM/OPFS'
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
    openLicenseDatabase,
    closeLicenseDatabase,
    readLicenseState: payload => request('license-db-read', payload || {}, 30000),
    activateLocalLicense: record => request('license-db-activate', { record }, 30000),
    touchLicenseClock: data => request('license-db-touch', { data }, 30000),
    inspectLicenseDatabase: payload => request('license-db-inspect', payload || {}, 30000),
    close: closePort
  });
})();
