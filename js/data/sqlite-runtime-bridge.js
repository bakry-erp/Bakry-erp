/* Bakry ERP SQLite bridge — V9.4.17 R6.1.
 * One OPFS owner per origin, with BroadcastChannel RPC for sibling tabs.
 * A client tab never opens a second SQLite Worker or touches the database file.
 */
(() => {
  'use strict';

  if (window.BakryDesktopRuntime?.isDesktop === true) {
    window.BakrySQLiteBridge = window.BakryDesktopRuntime.createBridge();
    return;
  }

  const VERSION = '9.4.17-r61';
  const PROTOCOL_VERSION = 13;
  const LOCK_NAME = 'bakry-erp-sqlite-opfs-owner-v1';
  const CHANNEL_NAME = 'bakry-erp-sqlite-tabs-v2';
  const WORKER_URL = new URL('./sqlite-db.dedicated-worker.js?v=' + VERSION + '-hf22', document.currentScript?.src || window.location.href);
  const CLIENT_ID = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const OWNER_STALE_AFTER_MS = 30000;
  const OWNER_DISCOVERY_TIMEOUT_MS = 35000;
  const OWNER_HEARTBEAT_INTERVAL_MS = 2000;
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL_NAME) : null;

  let worker = null;
  let connecting = null;
  let connected = false;
  let mode = 'idle'; // owner | client | idle
  let nextRequestId = 1;
  let lockRequestTask = null;
  let lockRelease = null;
  let lockHeld = false;
  let licenseDatabaseOpened = false;
  let ownerYielding = false;
  let activeRemoteRequests = 0;
  let operationalDatabaseName = null;
  let workerInfo = null;
  let currentOwnerId = null;
  let currentOwnerStatus = null;
  let lastOwnerHeartbeat = 0;
  let heartbeatTimer = null;
  const localPending = new Map();
  const remotePending = new Map();

  function makeError(message, name = 'Error') {
    const error = new Error(message);
    error.name = name;
    return error;
  }
  function safePost(message) {
    try { channel?.postMessage(message); } catch (_) {}
  }
  function dispatchChange(action, payload = {}, originClientId = CLIENT_ID) {
    const stores = new Set();
    for (const operation of payload.operations || payload.payload?.writes || []) {
      if (operation?.store) stores.add(String(operation.store));
    }
    for (const change of payload.payload?.outbox?.changes || []) if (change?.store) stores.add(String(change.store));
    if (action === 'database-commit-batch') {
      for (const write of payload.payload?.writes || []) if (write?.store) stores.add(String(write.store));
    }
    if (action === 'database-restore-sqlite-batched') {
      for (const store of ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','purchases','purchase_items','collection_notes','sale_guarantors','audit_logs','branches','defaults','traffic','notifications','outgoing_records','cases_records']) stores.add(store);
    }
    const detail = { action, stores: [...stores], at: new Date().toISOString(), originClientId };
    try { window.dispatchEvent(new CustomEvent('bakry:sqlite-change', { detail })); } catch (_) {}
    return detail;
  }
  function isWriteAction(action, payload = {}) {
    if (String(payload.databaseName || '') !== 'bakry_erp_clean_local_v1.sqlite') return false;
    if (['database-commit-batch', 'database-clear-operational-data', 'database-acknowledge-outbox', 'database-meta-lease', 'database-restore-sqlite-batched'].includes(action)) return true;
    if (action !== 'database-execute') return false;
    const writes = new Set(['add', 'put', 'delete', 'clear']);
    return (payload.options?.mode === 'readwrite') || (payload.operations || []).some(item => writes.has(String(item?.method || '')));
  }
  function broadcastOwnerStatus(target = null) {
    if (mode !== 'owner' || !connected) return;
    safePost({
      type: 'owner-status', ownerId: CLIENT_ID, target,
      status: {
        connected: true, workerType: 'DedicatedWorker', workerVersion: workerInfo?.workerVersion || null,
        bridgeProtocol: workerInfo?.bridgeProtocol || null, opfsSyncAccessHandle: workerInfo?.opfsSyncAccessHandle === true,
        liveWritesEnabled: true, businessDatabaseOpen: operationalDatabaseName === 'bakry_erp_clean_local_v1.sqlite',
        operationalDatabaseName, sourceEngine: 'SQLite WASM/OPFS', engineVersion: workerInfo?.engineVersion || null,
        storageBackend: workerInfo?.storageBackend || null, storageBackends: workerInfo?.storageBackends || []
      }
    });
  }
  function startHeartbeat() {
    clearInterval(heartbeatTimer);
    broadcastOwnerStatus();
    heartbeatTimer = setInterval(() => broadcastOwnerStatus(), OWNER_HEARTBEAT_INTERVAL_MS);
  }
  function stopHeartbeat() { clearInterval(heartbeatTimer); heartbeatTimer = null; }

  function onChannelMessage(event) {
    const message = event?.data || {};
    if (!message || typeof message !== 'object') return;

    if (message.type === 'discover' && mode === 'owner' && message.from !== CLIENT_ID) {
      // Only the visible tab should retain the OPFS owner lease. When another
      // foreground tab asks for the database, a hidden owner drains its queue,
      // closes its dedicated worker, and releases the Web Lock cooperatively.
      if (document.visibilityState === 'hidden') {
        void yieldOwnerWorker('foreground-tab-request');
      } else {
        broadcastOwnerStatus(String(message.from || ''));
      }
      return;
    }
    if (message.type === 'owner-status' && message.ownerId && message.ownerId !== CLIENT_ID && (!message.target || message.target === CLIENT_ID)) {
      currentOwnerId = String(message.ownerId);
      currentOwnerStatus = message.status || null;
      lastOwnerHeartbeat = Date.now();
      if (mode === 'client') connected = message.status?.connected === true;
      return;
    }
    if (message.type === 'owner-gone' && message.ownerId && message.ownerId === currentOwnerId) {
      currentOwnerId = null; currentOwnerStatus = null; lastOwnerHeartbeat = 0;
      const error = makeError('انقطع تبويب إدارة SQLite. سيتم إعادة انتخاب مالك جديد عند الطلب التالي. إذا كانت آخر عملية كتابة قد بدأت وقت الانقطاع، تحقق من نتيجتها قبل تكرارها.', 'OwnerLostError');
      for (const [id, waiter] of remotePending) { clearTimeout(waiter.timer); remotePending.delete(id); waiter.reject(error); }
      connected = false; mode = 'idle';
      return;
    }
    if (message.type === 'rpc' && mode === 'owner' && message.from !== CLIENT_ID) {
      const from = String(message.from || '');
      const remoteId = String(message.id || '');
      if (!from || !remoteId) return;
      activeRemoteRequests += 1;
      Promise.resolve().then(() => rawRequest(message.action, message.payload || {}, Number(message.timeoutMs) || 45000, progress => safePost({ type: 'rpc-progress', to: from, id: remoteId, progress }))).then(result => {
        safePost({ type: 'rpc-result', to: from, id: remoteId, ownerId: CLIENT_ID, ok: true, result });
        if (isWriteAction(message.action, message.payload || {})) {
          const detail = dispatchChange(message.action, message.payload || {}, from);
          safePost({ type: 'sqlite-change', ownerId: CLIENT_ID, detail });
          try { window.BakrySQLiteBackupEngine?.scheduleAutomatic?.({ databaseName: 'bakry_erp_clean_local_v1.sqlite', delayMs: 30000 }); } catch (_) {}
        }
        broadcastOwnerStatus();
      }).catch(error => {
        safePost({ type: 'rpc-result', to: from, id: remoteId, ownerId: CLIENT_ID, ok: false, error: { name: error?.name || 'Error', message: String(error?.message || error) } });
      }).finally(() => { activeRemoteRequests = Math.max(0, activeRemoteRequests - 1); });
      return;
    }
    if (message.type === 'rpc-progress' && message.to === CLIENT_ID) {
      const waiter = remotePending.get(String(message.id));
      if (waiter && typeof waiter.onProgress === 'function') {
        try { waiter.onProgress(message.progress || {}); } catch (_) {}
      }
      return;
    }
    if (message.type === 'rpc-result' && message.to === CLIENT_ID) {
      const waiter = remotePending.get(String(message.id));
      if (!waiter) return;
      remotePending.delete(String(message.id)); clearTimeout(waiter.timer);
      if (message.ownerId) { currentOwnerId = String(message.ownerId); lastOwnerHeartbeat = Date.now(); }
      if (message.ok) waiter.resolve(message.result);
      else waiter.reject(makeError(message.error?.message || 'فشل تنفيذ طلب SQLite من التبويب المالك.', message.error?.name || 'Error'));
      return;
    }
    if (message.type === 'sqlite-change' && message.ownerId && message.ownerId !== CLIENT_ID) {
      if (!currentOwnerId || currentOwnerId === message.ownerId) {
        currentOwnerId = String(message.ownerId); lastOwnerHeartbeat = Date.now();
        try { window.dispatchEvent(new CustomEvent('bakry:sqlite-change', { detail: message.detail || {} })); } catch (_) {}
      }
    }
  }
  if (channel) channel.addEventListener('message', onChannelMessage);

  function settleLocal(error) {
    for (const [requestId, waiter] of localPending) {
      localPending.delete(requestId); clearTimeout(waiter.timer); waiter.reject(error);
    }
  }
  function settleRemote(error) {
    for (const [requestId, waiter] of remotePending) {
      remotePending.delete(requestId); clearTimeout(waiter.timer); waiter.reject(error);
    }
  }
  function rawRequest(action, payload = {}, timeoutMs = 45000, onProgress = null) {
    if (!worker) return Promise.reject(makeError('عامل SQLite غير منشأ في التبويب المالك.'));
    return new Promise((resolve, reject) => {
      const requestId = nextRequestId++;
      const timer = setTimeout(() => { localPending.delete(requestId); reject(makeError('انتهت مهلة انتظار محرك SQLite.', 'TimeoutError')); }, timeoutMs);
      localPending.set(requestId, { resolve, reject, timer, onProgress });
      try { worker.postMessage({ requestId, action, payload }); }
      catch (error) { clearTimeout(timer); localPending.delete(requestId); reject(error); }
    });
  }
  function remoteRequest(action, payload = {}, timeoutMs = 45000, onProgress = null) {
    if (!channel || !currentOwnerId || Date.now() - lastOwnerHeartbeat > OWNER_STALE_AFTER_MS) {
      connected = false; mode = 'idle';
      return Promise.reject(makeError('لا يوجد تبويب متصل حاليًا بمالك قاعدة SQLite. أعد المحاولة؛ لن يتم فتح قاعدة مستقلة أو استخدام محرك بديل.', 'OwnerUnavailableError'));
    }
    const id = `${CLIENT_ID}:${nextRequestId++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        remotePending.delete(id);
        reject(makeError('انتهت مهلة الاتصال بالتبويب المالك. لا تكرر عملية مالية قبل التحقق من نتيجتها.', 'OwnerTimeoutError'));
      }, timeoutMs);
      remotePending.set(id, { resolve, reject, timer, onProgress });
      safePost({ type: 'rpc', from: CLIENT_ID, id, action, payload, timeoutMs });
    });
  }

  function acquireOriginLock() {
    if (lockHeld) return Promise.resolve(true);
    if (lockRequestTask) return Promise.resolve(false);
    if (typeof navigator.locks?.request !== 'function') return Promise.reject(makeError('المتصفح لا يوفر Web Locks لتنسيق التبويبات.', 'NotSupportedError'));
    let resolveAcquired;
    let rejectAcquired;
    let releaseResolve;
    let entered = false;
    const acquired = new Promise((resolve, reject) => { resolveAcquired = resolve; rejectAcquired = reject; });
    const hold = new Promise(resolve => { releaseResolve = resolve; });
    const task = navigator.locks.request(LOCK_NAME, { mode: 'exclusive', ifAvailable: true }, async lock => {
      if (!lock) { resolveAcquired(false); return; }
      entered = true; lockHeld = true; lockRelease = releaseResolve; resolveAcquired(true);
      await hold;
    }).catch(error => { if (!entered) rejectAcquired(error); });
    lockRequestTask = task;
    task.finally(() => { if (lockRequestTask === task) lockRequestTask = null; if (!entered) { lockHeld = false; lockRelease = null; } });
    return acquired;
  }
  async function releaseOriginLock() {
    if (lockRelease) { try { lockRelease(); } catch (_) {} }
    const task = lockRequestTask;
    if (task) await task.catch(() => {});
    lockRequestTask = null; lockRelease = null; lockHeld = false;
  }

  async function yieldOwnerWorker(reason = 'visibility-hidden') {
    if (ownerYielding || mode !== 'owner' || !lockHeld) return false;
    ownerYielding = true;
    try {
      const deadline = Date.now() + 12000;
      while ((localPending.size > 0 || activeRemoteRequests > 0) && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      // Never tear down an owner while it is processing a financial/storage request.
      if (localPending.size > 0 || activeRemoteRequests > 0) return false;
      stopHeartbeat();
      if (connected && worker && licenseDatabaseOpened) {
        try { await rawRequest('license-db-close', {}, 5000); } catch (_) {}
      }
      destroyWorker(makeError('تم نقل ملكية SQLite إلى تبويب نشط آخر.', 'AbortError'));
      await releaseOriginLock();
      connected = false; mode = 'idle'; currentOwnerId = null; currentOwnerStatus = null; lastOwnerHeartbeat = 0;
      safePost({ type: 'owner-gone', ownerId: CLIENT_ID, reason });
      return true;
    } finally {
      ownerYielding = false;
    }
  }
  function destroyWorker(reason) {
    if (worker) { try { worker.terminate(); } catch (_) {} }
    worker = null; operationalDatabaseName = null; licenseDatabaseOpened = false; workerInfo = null;
    if (reason) settleLocal(reason);
  }
  async function startOwnerWorker(attempt = 1) {
    if (typeof Worker !== 'function') throw makeError('هذا المتصفح لا يدعم Dedicated Worker المطلوب لتشغيل SQLite OPFS.', 'NotSupportedError');
    worker = new Worker(WORKER_URL, { type: 'module', name: `bakry-erp-sqlite-owner-${VERSION}-a${attempt}` });
    worker.onmessage = event => {
      const message = event.data || {}; const waiter = localPending.get(message.requestId); if (!waiter) return;
      if (message.progress) { try { waiter.onProgress?.(message.progress); } catch (_) {} return; }
      localPending.delete(message.requestId); clearTimeout(waiter.timer);
      if (message.ok) waiter.resolve(message.result);
      else waiter.reject(makeError(message.error?.message || 'تعذر تنفيذ طلب SQLite.', message.error?.name || 'Error'));
    };
    worker.onerror = event => {
      event.preventDefault?.(); const error = makeError(`تعذر تشغيل Dedicated Worker الخاص بـ SQLite: ${event.message || 'خطأ تحميل غير معروف'}`);
      destroyWorker(error); safePost({ type: 'owner-gone', ownerId: CLIENT_ID, reason: error.message }); void releaseOriginLock(); connected = false; mode = 'idle'; stopHeartbeat();
    };
    worker.onmessageerror = () => {
      const error = makeError('تعذر استقبال رد محرك SQLite.'); destroyWorker(error); safePost({ type: 'owner-gone', ownerId: CLIENT_ID }); void releaseOriginLock(); connected = false; mode = 'idle'; stopHeartbeat();
    };
    const hello = await rawRequest('hello', {}, 30000);
    const valid = hello?.workerVersion === VERSION && hello?.bridgeProtocol === PROTOCOL_VERSION
      && hello?.workerType === 'DedicatedWorker' && hello?.opfsSyncAccessHandle === true
      && hello?.originLockRequired === true && hello?.liveWritesEnabled === true;
    if (!valid) throw makeError(`هوية عامل SQLite غير مطابقة. المتوقع ${VERSION} / Protocol ${PROTOCOL_VERSION}.`, 'VersionError');
    workerInfo = hello; mode = 'owner'; connected = true; startHeartbeat();
  }

  async function connect() {
    if (connected && ((mode === 'owner' && worker && lockHeld) || (mode === 'client' && currentOwnerId && Date.now() - lastOwnerHeartbeat <= OWNER_STALE_AFTER_MS))) return true;
    if (connecting) return connecting;
    connecting = (async () => {
      if (!window.isSecureContext) throw makeError('محرك SQLite OPFS يحتاج HTTPS أو localhost.', 'SecurityError');
      if (!channel) throw makeError('المتصفح لا يدعم BroadcastChannel اللازم لمشاركة قاعدة SQLite بين التبويبات.', 'NotSupportedError');
      const deadline = Date.now() + OWNER_DISCOVERY_TIMEOUT_MS;
      let attempt = 0;
      let lastError = null;
      while (Date.now() < deadline) {
        // Ask a live owner first. A hidden owner receives this message and yields
        // after finishing outstanding requests, allowing the foreground tab to
        // take over without touching the database concurrently.
        safePost({ type: 'discover', from: CLIENT_ID });
        await new Promise(resolve => setTimeout(resolve, 180));
        if (currentOwnerId && Date.now() - lastOwnerHeartbeat <= OWNER_STALE_AFTER_MS) {
          mode = 'client'; connected = true; return true;
        }
        const acquired = await acquireOriginLock();
        if (acquired) {
          attempt += 1;
          try {
            await startOwnerWorker(attempt);
            return true;
          } catch (error) {
            lastError = error;
            destroyWorker(error);
            safePost({ type: 'owner-gone', ownerId: CLIENT_ID, reason: error.message });
            await releaseOriginLock();
            const permanent = ['NotSupportedError', 'SecurityError', 'VersionError'].includes(error?.name);
            if (permanent) throw error;
            if (attempt >= 3) throw error;
            await new Promise(resolve => setTimeout(resolve, 250 * attempt));
          }
        }
        // The lock is busy. Do not fail on the old 8-second heartbeat window:
        // Android/Chrome can throttle a background tab. Keep looking for a clean
        // handoff or for the browser to release the lock after a closed tab.
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      if (currentOwnerId && Date.now() - lastOwnerHeartbeat <= OWNER_STALE_AFTER_MS) {
        mode = 'client'; connected = true; return true;
      }
      const reason = lastError?.message || 'لم يكتمل انتقال ملكية SQLite من التبويب السابق.';
      throw makeError(`تعذر استعادة اتصال SQLite بعد انتظار انتقال الملكية. لم يتم إنشاء قاعدة بديلة ولم يتم حذف أي بيانات. ${reason}`, 'OwnerUnavailableError');
    })().finally(() => { connecting = null; });
    return connecting;
  }
  function rememberRuntimeInfo(result) {
    if (!result || typeof result !== 'object') return;
    workerInfo = { ...(workerInfo || {}), ...(result.engineVersion ? { engineVersion: result.engineVersion } : {}), ...(result.sqliteVersion ? { sqliteVersion: result.sqliteVersion } : {}), ...(result.storageBackend ? { storageBackend: result.storageBackend } : {}), ...(Array.isArray(result.availableStorageBackends) ? { storageBackends: result.availableStorageBackends } : {}) };
  }
  function request(action, payload = {}, timeoutMs = 45000, onProgress = null) {
    return connect().then(() => mode === 'owner' ? rawRequest(action, payload, timeoutMs, onProgress) : remoteRequest(action, payload, timeoutMs, onProgress)).then(result => {
      if (mode === 'owner' && isWriteAction(action, payload)) {
        const detail = dispatchChange(action, payload);
        safePost({ type: 'sqlite-change', ownerId: CLIENT_ID, detail });
        try { window.BakrySQLiteBackupEngine?.scheduleAutomatic?.({ databaseName: payload.databaseName, delayMs: 30000 }); } catch (_) {}
      } else if (mode === 'client' && isWriteAction(action, payload)) {
        // Owner broadcasts this event to all tabs after the actual SQLite commit.
      }
      broadcastOwnerStatus();
      return result;
    });
  }
  async function closePort() {
    if (mode === 'client') { connected = false; mode = 'idle'; settleRemote(makeError('تم إغلاق اتصال هذا التبويب بمالك SQLite.', 'AbortError')); return { closed: true, sharedOwnerPreserved: true }; }
    if (mode === 'owner') {
      await yieldOwnerWorker('owner-tab-closed');
      return Object.freeze({ closed: true, originLockReleased: !lockHeld && !lockRequestTask });
    }
    connected = false; return { closed: true };
  }
  function onOwnerHeartbeatTimeout() {
    if (mode === 'client' && currentOwnerId && Date.now() - lastOwnerHeartbeat > OWNER_STALE_AFTER_MS) {
      currentOwnerId = null; currentOwnerStatus = null; connected = false; mode = 'idle';
      settleRemote(makeError('فُقد الاتصال بالتبويب المالك. أعد المحاولة؛ لا تكرر آخر عملية مالية قبل التحقق من نتيجتها.', 'OwnerLostError'));
    }
  }
  setInterval(onOwnerHeartbeatTimeout, 2500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && mode === 'owner') {
      void yieldOwnerWorker('owner-tab-hidden');
    } else if (document.visibilityState === 'visible' && mode === 'idle') {
      Promise.resolve().then(() => window.MotoDB?.ensureReady?.()).catch(error => console.warn('إعادة الاتصال بمحرك SQLite بعد العودة إلى التبويب:', error?.message || error));
    }
  });
  window.addEventListener('pagehide', () => { void closePort().catch(() => {}); }, { once: true });
  window.addEventListener('pageshow', event => {
    if (!event?.persisted) return;
    Promise.resolve().then(() => window.MotoDB?.ensureReady?.()).catch(error => console.error('تعذر استعادة اتصال SQLite بعد استرجاع الصفحة:', error));
  });
  window.BakrySQLiteBridge = Object.freeze({
    version: VERSION, protocolVersion: PROTOCOL_VERSION, lockName: LOCK_NAME, channelName: CHANNEL_NAME,
    status: () => {
      const clientStatus = mode === 'client' ? currentOwnerStatus || {} : {};
      const online = Boolean(connected && (mode === 'owner' ? worker && lockHeld : mode === 'client' && currentOwnerId && Date.now() - lastOwnerHeartbeat <= OWNER_STALE_AFTER_MS));
      const dbName = operationalDatabaseName || clientStatus.operationalDatabaseName || null;
      return Object.freeze({
        connected: online, bridgeMode: mode, tabOwner: mode === 'owner', sharedOwnerConnected: mode === 'client' && online,
        workerType: 'DedicatedWorker', workerVersion: workerInfo?.workerVersion || clientStatus.workerVersion || null,
        bridgeProtocol: workerInfo?.bridgeProtocol || clientStatus.bridgeProtocol || null,
        opfsSyncAccessHandle: (workerInfo?.opfsSyncAccessHandle ?? clientStatus.opfsSyncAccessHandle) === true,
        originLockHeld: mode === 'owner' && Boolean(lockHeld), liveWritesEnabled: online,
        businessDatabaseOpen: online && dbName === 'bakry_erp_clean_local_v1.sqlite', operationalDatabaseName: online ? dbName : null,
        sourceEngine: 'SQLite WASM/OPFS', engineVersion: workerInfo?.engineVersion || clientStatus.engineVersion || null,
        storageBackend: workerInfo?.storageBackend || clientStatus.storageBackend || null,
        storageBackends: workerInfo?.storageBackends || clientStatus.storageBackends || []
      });
    },
    connect,
    request,
    inspect: () => request('inspect'),
    runSmokeTest: () => request('smoke-test', {}, 90000),
    openCleanDatabase: async () => { const result = await request('open-clean-database', {}, 90000); rememberRuntimeInfo(result); if (result?.opened) operationalDatabaseName = result.databaseName || 'bakry_erp_clean_local_v1.sqlite'; return result; },
    inspectCleanDatabase: () => request('inspect-clean-database', {}, 30000),
    closeCleanDatabase: async () => { const result = await request('close-clean-database', {}, 30000); operationalDatabaseName = null; return result; },
    openDatabase: async databaseName => { const result = await request('open-database', { databaseName: String(databaseName || '') }, 90000); rememberRuntimeInfo(result); if (result?.opened) operationalDatabaseName = result.databaseName || String(databaseName); return result; },
    closeDatabase: async databaseName => { const result = await request('close-database', { databaseName: String(databaseName || '') }); if (operationalDatabaseName === String(databaseName)) operationalDatabaseName = null; return result; },
    // Each license operation is a single Worker-queue message. The worker opens,
    // executes, and closes the license DB atomically, preventing one tab from closing
    // the shared license handle while another tab is reading it.
    openLicenseDatabase: async payload => { await connect(); return { opened: true, coordinated: true, databaseName: 'bakry_local_licenses_v1.sqlite' }; },
    closeLicenseDatabase: async () => ({ closed: false, alreadyClosed: true, atomicOperations: true }),
    readLicenseState: payload => request('license-db-read-atomic', payload || {}, 45000),
    activateLocalLicense: record => request('license-db-activate-atomic', { record }, 45000),
    touchLicenseClock: data => request('license-db-touch-atomic', { data }, 45000),
    inspectLicenseDatabase: payload => request('license-db-inspect-atomic', payload || {}, 45000),
    close: closePort
  });
})();
