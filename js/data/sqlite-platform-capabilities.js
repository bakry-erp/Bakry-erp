/* Non-mutating SQLite/OPFS capability probe. Does not open, create, or modify any database. */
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
    if (opfsWorkerCandidate && sharedWorker) {
      candidate = 'sqlite-wasm-opfs-shared-worker-candidate';
      reason = 'SharedWorker and OPFS APIs are exposed. Cross-context sharing still requires a real browser/PWA test.';
    } else if (opfsWorkerCandidate && webLocks && atomicsWaitAsync) {
      candidate = 'sqlite-wasm-opfs-web-locks-candidate';
      reason = 'Dedicated Worker, OPFS, Web Locks and Atomics.waitAsync are exposed. Test VFS and concurrency before use.';
    } else if (opfsWorkerCandidate) {
      candidate = 'sqlite-wasm-opfs-single-context-candidate';
      reason = 'OPFS is available, but safe multi-context coordination has not been established.';
    }

    return Object.freeze({
      probeVersion: 1,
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

  window.BakrySQLitePlatform = Object.freeze({ inspect, version: 1 });
})();
