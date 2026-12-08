/* Bakry ERP SQLite license repository — V9.3.97 R4.1.
 * License and business databases share one Dedicated Worker/OPFS lease.
 * Closing the license database must never terminate the shared worker or business database.
 */
(() => {
  'use strict';
  const DATABASE_NAME = 'bakry_local_licenses_v1.sqlite';
  const LOCK_RETRIES = 24;
  const LOCK_DELAY_MS = 250;
  let queue = Promise.resolve();

  function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
  function uuid(value) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || '')); }
  function normalizeError(error) {
    const message = String(error?.message || error || 'تعذر الوصول إلى قاعدة تراخيص SQLite.');
    if (/OPFS|Web Locks|Dedicated Worker|Secure context|navigator\.storage|getDirectory|SyncAccessHandle/i.test(message)) {
      return new Error(`قاعدة التراخيص SQLite غير متاحة في بيئة التشغيل الحالية؛ تم إيقاف التفعيل والكتابة لحماية الاشتراك. ${message}`);
    }
    return error instanceof Error ? error : new Error(message);
  }

  async function withDatabase(installationId, task) {
    if (!uuid(installationId)) throw new TypeError('Installation ID غير صحيح.');
    const bridge = window.BakrySQLiteBridge;
    if (!bridge || typeof bridge.openLicenseDatabase !== 'function') {
      throw new Error('مكوّن SQLite الخاص بالتراخيص غير محمّل. حدّث ملفات البرنامج كاملة.');
    }
    let opened = false;
    let lastError = null;
    for (let attempt = 0; attempt <= LOCK_RETRIES; attempt += 1) {
      try {
        await bridge.openLicenseDatabase({ installationId });
        opened = true;
        break;
      } catch (error) {
        lastError = error;
        if (error?.name !== 'LockNotGrantedError' && !/LockNotGrantedError|مستخدم بالفعل من تبويب/.test(String(error?.message || ''))) break;
        if (attempt < LOCK_RETRIES) await delay(LOCK_DELAY_MS);
      }
    }
    if (!opened) throw normalizeError(lastError || new Error('تعذر امتلاك قفل قاعدة التراخيص.'));
    try {
      return await task(bridge);
    } catch (error) {
      throw normalizeError(error);
    } finally {
      // Close only the isolated license DB. The Dedicated Worker also owns the
      // open business DB, so bridge.close() here would terminate the whole
      // SQLite runtime and invalidate MotoDB's still-open driver.
      try { await bridge.closeLicenseDatabase(); } catch (_) {}
    }
  }

  function serialize(operation) {
    const run = queue.then(operation, operation);
    queue = run.catch(() => {});
    return run;
  }

  const api = Object.freeze({
    version: '1.0.0',
    databaseName: DATABASE_NAME,
    read(installationId) {
      return serialize(() => withDatabase(installationId, bridge => bridge.readLicenseState({ installationId })));
    },
    activate(record) {
      if (!record || typeof record !== 'object') return Promise.reject(new TypeError('بيانات التفعيل غير صالحة.'));
      return serialize(() => withDatabase(record.installationId, bridge => bridge.activateLocalLicense(record)));
    },
    touch(data) {
      if (!data || typeof data !== 'object') return Promise.reject(new TypeError('بيانات ساعة الترخيص غير صالحة.'));
      return serialize(() => withDatabase(data.installationId, bridge => bridge.touchLicenseClock(data)));
    },
    inspect(installationId) {
      return serialize(() => withDatabase(installationId, bridge => bridge.inspectLicenseDatabase({ installationId })));
    }
  });

  window.BakrySQLiteLicenseRepository = api;
})();
