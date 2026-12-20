/* Local-only Web Locks diagnostics. This module never opens SQLite or touches business data. */
(() => {
  'use strict';

  const FALLBACK_LOCK_NAME = 'bakry-erp-sqlite-opfs-owner-v1';

  async function probeOwnership(lockName = window.BakrySQLiteBridge?.lockName || FALLBACK_LOCK_NAME) {
    if (typeof navigator !== 'object' || typeof navigator.locks?.request !== 'function') {
      const error = new Error('Web Locks غير متاح في هذا المتصفح.');
      error.name = 'NotSupportedError';
      throw error;
    }
    const name = String(lockName || '').trim();
    if (!name) throw new TypeError('اسم قفل SQLite غير محدد.');

    let acquired = false;
    await navigator.locks.request(name, { mode: 'exclusive', ifAvailable: true }, async lock => {
      acquired = Boolean(lock);
      // Returning from the callback immediately releases this short diagnostic lease.
    });

    return Object.freeze({
      lockName: name,
      acquired,
      blockedByAnotherContext: !acquired,
      diagnosticLeaseReleased: acquired,
      testedAt: new Date().toISOString(),
      businessDataTouched: false,
      sqliteOpened: false
    });
  }

  window.BakrySQLiteTabCoordination = Object.freeze({
    lockName: window.BakrySQLiteBridge?.lockName || FALLBACK_LOCK_NAME,
    probeOwnership
  });
})();
