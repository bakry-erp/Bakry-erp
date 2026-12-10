/* Non-mutating cross-device SQLite/OPFS capability probe. No database is opened or changed. */
(() => {
  'use strict';

  function safeBoolean(read) {
    try { return Boolean(read()); } catch (_) { return false; }
  }

  async function inspect() {
    const nav = typeof navigator === 'object' ? navigator : {};
    const storage = nav.storage || null;
    // Windows desktop uses the same repository contract over native SQLite/Python;
    // OPFS capability is irrelevant in that mode and must not be reported as a blocker.
    if (window.BakryDesktopRuntime?.isDesktop === true) {
      const bridge = window.BakrySQLiteBridge;
      try { await bridge?.connect?.(); } catch (_) {}
      const nativeReady = bridge?.status?.().nativeReady === true;
      return Object.freeze({
        probeVersion: 5, testedAt: new Date().toISOString(), secureContext: true,
        wasm: false, dedicatedWorker: false, sharedWorker: false, opfsApi: false,
        syncAccessHandle: false, workerHandshakeError: null, webLocks: false, atomicsWaitAsync: false,
        persistentStorage: null, storageEstimate: null, candidate: nativeReady ? 'sqlite-native-fastapi-desktop' : 'sqlite-native-desktop-not-ready',
        reason: nativeReady ? 'محرك SQLite الأصلي يعمل من خلال Python وFastAPI داخل برنامج Windows.' : 'خادم SQLite المحلي لم يكتمل اتصاله بعد.',
        nativeSqlite: true, liveDatabaseChanged: false
      });
    }
    const wasm = safeBoolean(() => typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function');
    const dedicatedWorker = safeBoolean(() => typeof Worker === 'function');
    const sharedWorker = safeBoolean(() => typeof SharedWorker === 'function');
    const opfsApi = safeBoolean(() => typeof storage?.getDirectory === 'function');
    // createSyncAccessHandle is a DedicatedWorker-only surface in several engines.
    // Do not infer support from the Window realm; ask the production Worker handshake.
    let syncAccessHandle = false;
    let workerHandshakeError = null;
    try {
      const bridge = window.BakrySQLiteBridge;
      if (!bridge || typeof bridge.connect !== 'function') throw new Error('جسر SQLite غير محمل.');
      await bridge.connect();
      syncAccessHandle = bridge.status?.().opfsSyncAccessHandle === true;
      if (!syncAccessHandle) throw new Error('عامل SQLite لا يعلن دعم SyncAccessHandle.');
    } catch (error) {
      workerHandshakeError = String(error?.message || error);
    }
    const webLocks = safeBoolean(() => typeof nav.locks?.request === 'function');
    const atomicsWaitAsync = safeBoolean(() => typeof Atomics?.waitAsync === 'function');
    let persistent = null;
    let estimate = null;
    if (typeof storage?.persisted === 'function') {
      try { persistent = await storage.persisted(); } catch (_) { persistent = null; }
    }
    if (typeof storage?.estimate === 'function') {
      try {
        const result = await storage.estimate();
        estimate = {
          usage: Number.isFinite(result?.usage) ? result.usage : null,
          quota: Number.isFinite(result?.quota) ? result.quota : null
        };
      } catch (_) { estimate = null; }
    }

    const secureContext = safeBoolean(() => globalThis.isSecureContext === true);
    const opfsWorkerCandidate = secureContext && wasm && dedicatedWorker && opfsApi && syncAccessHandle;
    let candidate = 'unsupported-blocked';
    let reason = 'متطلبات SQLite OPFS غير مكتملة؛ تم إيقاف تشغيل بيانات المعرض دون الرجوع إلى IndexedDB أو أي محرك بديل.';
    if (opfsWorkerCandidate && webLocks) {
      candidate = 'sqlite-wasm-opfs-direct-dedicated-worker-web-locks';
      reason = 'SQLite هي محرك بيانات المعرض الوحيد. Dedicated Worker وOPFS وWeb Locks جاهزة لتنسيق قاعدة هذا الجهاز.';
    } else if (opfsWorkerCandidate) {
      candidate = 'unsupported-blocked';
      reason = 'OPFS متاح لكن Web Locks غير متاح. لا يمكن تشغيل SQLite بأمان على هذا المتصفح، ولن يتم استخدام IndexedDB كمحرك بديل.';
    }

    return Object.freeze({
      probeVersion: 5,
      testedAt: new Date().toISOString(),
      secureContext,
      wasm,
      dedicatedWorker,
      sharedWorker,
      opfsApi,
      syncAccessHandle,
      workerHandshakeError,
      webLocks,
      atomicsWaitAsync,
      persistentStorage: persistent,
      storageEstimate: estimate,
      candidate,
      reason,
      liveDatabaseChanged: false
    });
  }

  window.BakrySQLitePlatform = Object.freeze({ inspect, version: 5 });
})();
