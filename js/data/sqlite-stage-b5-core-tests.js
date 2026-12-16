/* Bakry ERP V9.3.89 — B5.1 isolated SQLite CRUD/transaction test runner. */
(() => {
  'use strict';

  const RELEASE = window.BakryAppRelease?.version || 'V9.3.89';
  const DATABASE_NAME = 'bakry_erp_stage_b5_core_probe.sqlite';
  const button = document.getElementById('stage-b5-core-run');
  const status = document.getElementById('stage-b5-core-status');
  const output = document.getElementById('stage-b5-core-output');
  let running = false;

  function renderStatus(message, state = 'idle') {
    if (!status) return;
    status.textContent = message;
    status.dataset.state = state;
  }

  function renderReport(report) {
    if (output) output.textContent = JSON.stringify(report, null, 2);
    window.dispatchEvent(new CustomEvent('bakry:sqlite-stage-b5-core-report', { detail: report }));
  }

  async function run() {
    if (running || !button) return;
    running = true;
    button.disabled = true;
    renderStatus('جارٍ تهيئة اتصال SQLite المعزول والتحقق من هوية العامل...', 'running');
    let opened = false;
    let report = null;
    let openedResult = null;
    try {
      const bridge = window.BakrySQLiteBridge;
      if (!bridge) throw new Error('جسر SQLite غير محمّل.');
      await bridge.connect();
      const hello = await bridge.request('hello');
      const statusSnapshot = bridge.status();
      const identityPassed = hello.workerVersion === bridge.version
        && hello.workerVersion === RELEASE.replace(/^V/, '')
        && hello.bridgeProtocol === bridge.protocolVersion
        && hello.workerType === 'DedicatedWorker'
        && hello.originLockRequired === true
        && hello.opfsSyncAccessHandle === true
        && statusSnapshot.originLockHeld === true
        && hello.liveWritesEnabled === false;
      if (!identityPassed) throw new Error(`فشل تحقق هوية Worker/Bridge أو حماية الكتابة: ${JSON.stringify({ hello, bridge: bridge.version, status: statusSnapshot })}`);

      renderStatus('جارٍ فتح ملف B5 الاختباري المستقل (وليس قاعدة المعرض)...', 'running');
      openedResult = await bridge.openDatabase(DATABASE_NAME);
      opened = openedResult?.opened === true && openedResult.databaseName === DATABASE_NAME;
      if (!opened) throw new Error('لم يتم تأكيد فتح قاعدة B5 الاختبارية المستقلة.');
      if (openedResult.liveWritesEnabled !== false) throw new Error('حالة الكتابة الحية غير آمنة.');

      renderStatus('جارٍ اختبار الإضافة والتعديل والحذف والمعاملات وRollback داخل قاعدة B5 فقط...', 'running');
      report = await bridge.request('stage-b5-core-probe', { databaseName: DATABASE_NAME }, 120000);
      report.pageRelease = RELEASE;
      report.workerIdentityVerified = identityPassed;
      report.workerVersion = hello.workerVersion;
      report.bridgeVersion = bridge.version;
      report.originLockHeld = statusSnapshot.originLockHeld;
      report.storageBackend = openedResult.storageBackend || null;
      report.storageBackendProfileLocked = openedResult.storageBackendProfileLocked === true;
      report.storageBackendFallbackUsed = openedResult.storageBackendFallbackUsed === true;
      report.storageBackendAttempts = openedResult.storageBackendAttempts || [];
      report.availableStorageBackends = openedResult.availableStorageBackends || [];
      report.cleanOperationalDatabaseTouched = false;
      report.motodbChanged = false;
      report.indexedDbTouched = false;
      report.liveWritesEnabled = false;
      renderReport(report);
      renderStatus(report.status === 'passed'
        ? 'اكتملت اختبارات B5.1 بنجاح داخل قاعدة منفصلة. لم يتم تغيير قاعدة المعرض أو MotoDB.'
        : 'لم تكتمل اختبارات B5.1 بنجاح. راجع تفاصيل التقرير قبل إعادة المحاولة.', report.status === 'passed' ? 'success' : 'error');
    } catch (error) {
      report = {
        release: RELEASE,
        stage: 'B5.1',
        status: 'blocked-or-failed',
        error: String(error?.message || error),
        errorDetails: error?.details || null,
        storageBackend: openedResult?.storageBackend || null,
        storageBackendAttempts: openedResult?.storageBackendAttempts || error?.details?.attempts || [],
        availableStorageBackends: openedResult?.availableStorageBackends || error?.details?.availableBackends || [],
        opfsProbe: error?.details?.opfsProbe || null,
        databaseName: DATABASE_NAME,
        productionDataTouched: false,
        cleanOperationalDatabaseTouched: false,
        motodbChanged: false,
        indexedDbTouched: false,
        sourceDatabaseCopied: false,
        liveWritesEnabled: false,
        completedAt: new Date().toISOString()
      };
      renderReport(report);
      renderStatus('توقف الفحص بأمان. لم يتم إجراء تحويل تشغيلي؛ راجع رسالة الخطأ.', 'error');
    } finally {
      if (opened) {
        try { await window.BakrySQLiteBridge.closeDatabase(DATABASE_NAME); }
        catch (error) {
          if (report) {
            report.closeDatabaseError = String(error?.message || error);
            renderReport(report);
            renderStatus('انتهت الاختبارات لكن تعذر تأكيد إغلاق ملف Probe. أغلق صفحة التشخيص قبل إعادة الفحص.', 'error');
          }
        }
      }
      button.disabled = false;
      running = false;
    }
  }

  button?.addEventListener('click', run);
})();
