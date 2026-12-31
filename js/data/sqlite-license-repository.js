/* Bakry ERP SQLite license repository — V9.4.21 R6.5 HF65.
 * License and business databases share one Dedicated Worker/OPFS lease.
 * Closing the license database must never terminate the shared worker or business database.
 */
(() => {
  'use strict';
  const DATABASE_NAME = 'bakry_local_licenses_v1.sqlite';
  let queue = Promise.resolve();

  function serialize(operation) {
    const run = queue.then(operation, operation);
    queue = run.catch(() => {});
    return run;
  }
  function getBridge() {
    const bridge = window.BakrySQLiteBridge;
    if (!bridge || typeof bridge.readLicenseState !== 'function') {
      throw new Error('مستودع SQLite الخاص بالتراخيص غير محمّل. حدّث ملفات البرنامج كاملة.');
    }
    return bridge;
  }

  const api = Object.freeze({
    version: '1.1.0',
    databaseName: DATABASE_NAME,
    read(installationId) {
      return serialize(() => getBridge().readLicenseState({ installationId }));
    },
    activate(record) {
      if (!record || typeof record !== 'object') return Promise.reject(new TypeError('بيانات التفعيل غير صالحة.'));
      return serialize(() => getBridge().activateLocalLicense(record));
    },
    touch(data) {
      if (!data || typeof data !== 'object') return Promise.reject(new TypeError('بيانات ساعة الترخيص غير صالحة.'));
      return serialize(() => getBridge().touchLicenseClock(data));
    },
    inspect(installationId) {
      return serialize(() => getBridge().inspectLicenseDatabase({ installationId }));
    }
  });

  window.BakrySQLiteLicenseRepository = api;
})();
