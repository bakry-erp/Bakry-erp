/* Non-mutating cross-device SQLite/OPFS capability probe. No database is opened or changed. */
(() => {
  'use strict';

  function safeBoolean(read) {
    try { return Boolean(read()); } catch (_) { return false; }
  }

  async function inspect() {
    const nav = typeof navigator === 'object' ? navigator : {};
    const storage = nav.storage || null;
    const wasm = safeBoolean(() => typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function');
    const dedicatedWorker = safeBoolean(() => typeof Worker === 'function');
    const sharedWorker = safeBoolean(() => typeof SharedWorker === 'function');
    const opfsApi = safeBoolean(() => typeof storage?.getDirectory === 'function');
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
    const opfsWorkerCandidate = secureContext && wasm && dedicatedWorker && opfsApi;
    let candidate = 'indexeddb-safe-fallback';
    let reason = 'OPFS worker prerequisites are not all available; retain the existing storage engine.';
    if (opfsWorkerCandidate && webLocks) {
      candidate = 'sqlite-wasm-opfs-direct-dedicated-worker-web-locks';
      reason = 'The page creates one Dedicated Worker directly; Web Locks prevents two same-origin tabs from owning the OPFS database at the same time. SharedWorker is not required.';
    } else if (opfsWorkerCandidate) {
      candidate = 'indexeddb-safe-fallback';
      reason = 'OPFS exists, but Web Locks is unavailable. SQLite is disabled to avoid concurrent file ownership; the app remains on IndexedDB.';
    }

    return Object.freeze({
      probeVersion: 3,
      testedAt: new Date().toISOString(),
      secureContext,
      wasm,
      dedicatedWorker,
      sharedWorker,
      opfsApi,
      webLocks,
      atomicsWaitAsync,
      persistentStorage: persistent,
      storageEstimate: estimate,
      candidate,
      reason,
      liveDatabaseChanged: false
    });
  }

  window.BakrySQLitePlatform = Object.freeze({ inspect, version: 3 });
})();
