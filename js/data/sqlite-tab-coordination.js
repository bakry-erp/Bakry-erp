/* Local-only cross-tab OPFS lock diagnostics. This module never opens SQLite or touches business data. */
(() => {
  'use strict';

  const LOCK_NAME = 'bakry-erp-sqlite-opfs-owner-v1';

  async function probeOwnership() {
    if (typeof navigator !== 'object' || typeof navigator.locks?.request !== 'function') {
      const error = new Error('Web Locks غير متاح في هذا المتصفح.');
      error.name = 'NotSupportedError';
      throw error;
    }
    let acquired = false;
    await navigator.locks.request(LOCK_NAME, { mode: 'exclusive', ifAvailable: true }, async lock => {
      acquired = Boolean(lock);
      // Returning from this callback releases this short-lived diagnostic lease immediately.
    });
    return Object.freeze({
      lockName: LOCK_NAME,
      acquired,
      blockedByAnotherContext: !acquired,
      testedAt: new Date().toISOString(),
      businessDataTouched: false,
      sqliteOpened: false
    });
  }

  window.BakrySQLiteTabCoordination = Object.freeze({
    lockName: LOCK_NAME,
    probeOwnership
  });
})();
