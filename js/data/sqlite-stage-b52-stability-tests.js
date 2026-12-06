/* Bakry ERP V9.3.86 — Stage B5.2 isolated lifecycle and worker stability runner. */
(() => {
  'use strict';

  const RELEASE = window.BakryAppRelease?.version || 'V9.3.86';
  const DATABASE_NAME = 'bakry_erp_stage_b5_core_probe.sqlite';
  const button = document.getElementById('stage-b52-run');
  const status = document.getElementById('stage-b52-status');
  const output = document.getElementById('stage-b52-output');
  let running = false;

  function renderStatus(message, state = 'idle') {
    if (!status) return;
    status.textContent = message;
    status.dataset.state = state;
  }

  function renderReport(report) {
    if (output) output.textContent = JSON.stringify(report, null, 2);
    window.dispatchEvent(new CustomEvent('bakry:sqlite-stage-b52-report', { detail: report }));
  }

  function addCheck(report, name, passed, detail) {
    report.checks.push({ name, passed: passed === true, detail: String(detail || '') });
    return passed === true;
  }

  async function probeLockAvailability(lockName) {
    let acquired = false;
    await navigator.locks.request(lockName, { mode: 'exclusive', ifAvailable: true }, lock => {
      acquired = Boolean(lock);
    });
    return acquired;
  }

  async function run() {
    if (running || !button) return;
    running = true;
    button.disabled = true;
    const runId = `b52-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
    const report = {
      release: RELEASE,
      stage: 'B5.2',
      status: 'running',
      databaseName: DATABASE_NAME,
      runId,
      checks: [],
      cleanedInterruptedFixtures: null,
      workerRestarts: 0,
      storageBackend: null,
      productionDataTouched: false,
      cleanOperationalDatabaseTouched: false,
      motodbChanged: false,
      indexedDbTouched: false,
      sourceDatabaseCopied: false,
      liveWritesEnabled: false,
      completedAt: null
    };
    let databaseOpen = false;
    let fixturePrepared = false;
    let bridgeClosed = false;
    const bridge = window.BakrySQLiteBridge;

    try {
      if (!bridge) throw new Error('جسر SQLite غير محمّل.');
      if (!navigator.locks?.request || !bridge.lockName) throw new Error('Web Locks غير متاحة؛ لا يمكن اختبار منع تعارض التبويبات بأمان.');

      renderStatus('جارٍ التحقق من هوية Worker وقفل Origin...', 'running');
      await bridge.connect();
      const helloBefore = await bridge.request('hello');
      const identityBefore = helloBefore?.workerVersion === bridge.version
        && helloBefore?.workerVersion === RELEASE.replace(/^V/, '')
        && helloBefore?.bridgeProtocol === bridge.protocolVersion
        && helloBefore?.workerType === 'DedicatedWorker'
        && helloBefore?.originLockRequired === true
        && helloBefore?.liveWritesEnabled === false
        && bridge.status().originLockHeld === true;
      addCheck(report, 'هوية Worker والإصدار قبل الاختبار', identityBefore,
        `Worker ${helloBefore?.workerVersion || 'غير معروف'} · Protocol ${helloBefore?.bridgeProtocol ?? 'غير معروف'} · قفل Origin ${bridge.status().originLockHeld ? 'مملوك' : 'غير مملوك'}.`);
      if (!identityBefore) throw new Error('فشل التحقق من هوية Worker/Bridge قبل فتح قاعدة الاختبار.');

      renderStatus('جارٍ التأكد من أن قفل Origin يمنع مالكًا ثانيًا...', 'running');
      const secondOwnerAcquired = await probeLockAvailability(bridge.lockName);
      addCheck(report, 'منع امتلاك قفل Origin مرتين', !secondOwnerAcquired,
        secondOwnerAcquired ? 'تمكن طلب ثانٍ من امتلاك القفل رغم اتصال الجسر؛ أوقفنا الاختبار.' : 'رفض Web Locks منح قفل حصري ثانٍ أثناء امتلاك الجسر له.');
      if (secondOwnerAcquired) throw new Error('فشل اختبار حصرية قفل Origin.');

      renderStatus('جارٍ فتح قاعدة Probe وكتابة علامة دورة حياة مؤقتة...', 'running');
      const opened = await bridge.openDatabase(DATABASE_NAME);
      databaseOpen = opened?.opened === true && opened.databaseName === DATABASE_NAME;
      report.storageBackend = opened?.storageBackend || null;
      addCheck(report, 'فتح قاعدة Probe المعزولة', databaseOpen && opened?.liveWritesEnabled === false,
        `القاعدة ${opened?.databaseName || 'غير معروفة'} · المحرك ${opened?.storageBackend || 'غير مسجل'} · الكتابة الحية مغلقة.`);
      if (!databaseOpen || opened?.liveWritesEnabled !== false) throw new Error('لم يتم تأكيد فتح قاعدة B5 المعزولة في وضع آمن.');

      const prepared = await bridge.request('stage-b52-stability-probe', {
        phase: 'prepare', databaseName: DATABASE_NAME, runId
      }, 90000);
      fixturePrepared = prepared?.phase === 'prepared' && prepared?.runId === runId;
      report.cleanedInterruptedFixtures = Number(prepared?.cleanedInterruptedFixtures || 0);
      report.performance = prepared?.performance || null;
      addCheck(report, 'إنشاء علامة الاستعادة وبيانات الأداء', fixturePrepared,
        `تم تجهيز ${prepared?.performance?.verifiedRows || 0} سجل أداء؛ زمن القياس ${Number(prepared?.performance?.elapsedMs || 0).toFixed(2)} ms. سجلات انقطاع سابقة نُظفت: ${report.cleanedInterruptedFixtures}.`);
      if (!fixturePrepared) throw new Error('تعذر إنشاء علامة B5.2 داخل قاعدة الاختبار.');

      renderStatus('جارٍ إغلاق قاعدة الاختبار ثم إنهاء Worker بالكامل...', 'running');
      const closeResult = await bridge.closeDatabase(DATABASE_NAME);
      databaseOpen = false;
      addCheck(report, 'إغلاق اتصال قاعدة Probe قبل إعادة التشغيل', closeResult?.closed === true,
        closeResult?.closed ? 'أكد العامل إغلاق ملف SQLite قبل إنهائه.' : 'لم يؤكد العامل إغلاق القاعدة.');
      if (closeResult?.closed !== true) throw new Error('لم يتم تأكيد إغلاق قاعدة Probe.');

      const closeOutcome = await bridge.close();
      bridgeClosed = closeOutcome?.closed === true;
      report.originLockReleasedByBridge = closeOutcome?.originLockReleased === true;
      report.workerRestarts += 1;
      const closeState = bridge.status();
      const closeReleased = bridgeClosed && report.originLockReleasedByBridge === true
        && closeState.connected === false && closeState.originLockHeld === false
        && closeState.originLockReleasePending === false;
      addCheck(report, 'إنهاء Worker وانتظار اكتمال تحرير قفل Origin', closeReleased,
        `الاتصال ${closeState.connected ? 'ما زال نشطًا' : 'مغلق'} · القفل ${closeState.originLockHeld ? 'ما زال محجوزًا' : 'محرر'} · انتظار التحرير ${closeState.originLockReleasePending ? 'مستمر' : 'مكتمل'}.`);
      if (!closeReleased) throw new Error('لم يكتمل تحرير قفل Origin بعد انتهاء callback الخاص بـ Web Locks.');

      const lockAvailableAfterClose = await probeLockAvailability(bridge.lockName);
      addCheck(report, 'إمكانية امتلاك القفل بعد إغلاق Worker', lockAvailableAfterClose,
        lockAvailableAfterClose ? 'أصبح القفل متاحًا بعد إنهاء العامل السابق.' : 'ظل القفل محجوزًا بعد إنهاء العامل.');
      if (!lockAvailableAfterClose) throw new Error('تعذر إعادة امتلاك القفل بعد إنهاء Worker السابق.');

      renderStatus('جارٍ إنشاء Dedicated Worker جديد وإعادة فتح ملف SQLite نفسه...', 'running');
      await bridge.connect();
      bridgeClosed = false;
      const helloAfter = await bridge.request('hello');
      const identityAfter = helloAfter?.workerVersion === RELEASE.replace(/^V/, '')
        && helloAfter?.bridgeProtocol === bridge.protocolVersion
        && helloAfter?.workerType === 'DedicatedWorker'
        && bridge.status().originLockHeld === true;
      addCheck(report, 'إعادة إنشاء Worker والتحقق من الهوية', identityAfter,
        `Worker الجديد ${helloAfter?.workerVersion || 'غير معروف'} · Protocol ${helloAfter?.bridgeProtocol ?? 'غير معروف'} · القفل ${bridge.status().originLockHeld ? 'مستعاد' : 'غير مستعاد'}.`);
      if (!identityAfter) throw new Error('فشل تحقق هوية Worker الجديد بعد إعادة التشغيل.');

      const reopened = await bridge.openDatabase(DATABASE_NAME);
      databaseOpen = reopened?.opened === true && reopened.databaseName === DATABASE_NAME;
      const backendConsistent = databaseOpen
        && reopened?.storageBackend === report.storageBackend
        && reopened?.storageBackendProfileLocked === true
        && reopened?.storageBackendFallbackUsed === false;
      addCheck(report, 'إعادة فتح ملف SQLite نفسه بالمحرك المثبت', databaseOpen && reopened?.liveWritesEnabled === false && backendConsistent,
        `إعادة الفتح ${databaseOpen ? 'نجحت' : 'فشلت'} · المحرك ${reopened?.storageBackend || 'غير مسجل'} · الملف التعريفي مثبت ${reopened?.storageBackendProfileLocked === true ? 'نعم' : 'لا'} · تبديل احتياطي ${reopened?.storageBackendFallbackUsed ? 'نعم' : 'لا'}.`);
      if (!databaseOpen || reopened?.liveWritesEnabled !== false || !backendConsistent) {
        throw new Error('تعذر إثبات إعادة فتح ملف Probe نفسه بالمحرك المحلي المثبت دون تبديل تلقائي.');
      }

      renderStatus('جارٍ التحقق من استمرار العلامة وRollback وسلامة الملف والتنظيف...', 'running');
      const verified = await bridge.request('stage-b52-stability-probe', {
        phase: 'verify-and-clean', databaseName: DATABASE_NAME, runId
      }, 90000);
      for (const check of verified?.checks || []) addCheck(report, check.name, check.passed, check.detail);
      report.cleanupSucceeded = verified?.cleanupSucceeded === true;
      report.integrityCheck = verified?.integrityCheck || null;
      if (verified?.status !== 'passed') throw new Error('فشل تحقق دورة الحياة أو الأداء أو التنظيف بعد إعادة فتح قاعدة B5.2.');
      fixturePrepared = false;

      renderStatus('جارٍ اختبار مهلة الطلب والتأكد من بقاء العامل قابلًا للاستجابة...', 'running');
      let timeoutRejected = false;
      try {
        await bridge.request('stage-b52-timeout-probe', { databaseName: DATABASE_NAME, delayMs: 140 }, 15);
      } catch (error) {
        timeoutRejected = error?.name === 'TimeoutError';
      }
      const timeoutPassed = timeoutRejected;
      addCheck(report, 'التعامل مع مهلة الطلب', timeoutPassed,
        timeoutPassed ? 'انتهت مهلة الطلب المحدد دون تمكين كتابة أو إسقاط هوية العامل.' : 'لم يستقبل الجسر TimeoutError المتوقع.');
      if (!timeoutPassed) throw new Error('لم يثبت تعامل الجسر مع مهلة الطلب كما هو متوقع.');

      const helloAfterTimeout = await bridge.request('hello', {}, 30000);
      const recoveredAfterTimeout = helloAfterTimeout?.workerVersion === RELEASE.replace(/^V/, '')
        && bridge.status().connected === true && bridge.status().originLockHeld === true;
      addCheck(report, 'استجابة Worker بعد المهلة', recoveredAfterTimeout,
        recoveredAfterTimeout ? 'استجاب العامل للطلب التالي بعد وصول الرد المتأخر للطلب المنتهي.' : 'لم يستجب العامل بصورة سليمة بعد انتهاء المهلة.');
      if (!recoveredAfterTimeout) throw new Error('تأثر اتصال Worker بعد اختبار المهلة.');

      let intentionalErrorReceived = false;
      try {
        await bridge.request('stage-b52-intentional-invalid-action', { databaseName: DATABASE_NAME }, 15000);
      } catch (error) {
        intentionalErrorReceived = /طلب غير معروف/.test(String(error?.message || error));
      }
      const errorIsolationPassed = intentionalErrorReceived && (await bridge.request('hello')).workerVersion === RELEASE.replace(/^V/, '');
      addCheck(report, 'عزل خطأ الطلب عن اتصال Worker', errorIsolationPassed,
        errorIsolationPassed ? 'عاد العامل برسالة خطأ متوقعة، ثم استجاب لطلب Hello دون إعادة فتح التطبيق.' : 'أثر الخطأ على اتصال العامل أو لم يُرجع الخطأ المتوقع.');
      if (!errorIsolationPassed) throw new Error('فشل اختبار عزل الأخطاء داخل Worker.');

      report.status = report.checks.every(check => check.passed) ? 'passed' : 'failed';
    } catch (error) {
      report.status = 'blocked-or-failed';
      report.error = String(error?.message || error);
      report.errorName = error?.name || 'Error';
    } finally {
      if (fixturePrepared) {
        try {
          if (!databaseOpen) {
            await bridge.connect();
            const reopened = await bridge.openDatabase(DATABASE_NAME);
            databaseOpen = reopened?.opened === true;
          }
          if (databaseOpen) {
            const cleanupResult = await bridge.request('stage-b52-stability-probe', {
              phase: 'cleanup', databaseName: DATABASE_NAME, runId
            }, 30000);
            report.cleanupSucceeded = cleanupResult?.cleanupSucceeded === true;
            addCheck(report, 'تنظيف احتياطي عند توقف الاختبار', report.cleanupSucceeded,
              report.cleanupSucceeded ? 'تم حذف علامات الاختبار التي تخص التشغيل الحالي.' : 'تعذر تأكيد التنظيف الاحتياطي.');
          }
        } catch (cleanupError) {
          report.cleanupSucceeded = false;
          report.cleanupError = String(cleanupError?.message || cleanupError);
        }
      }
      if (databaseOpen) {
        try { await bridge.closeDatabase(DATABASE_NAME); }
        catch (closeError) { report.closeDatabaseError = String(closeError?.message || closeError); }
      }
      try { const closeOutcome = await bridge.close(); bridgeClosed = closeOutcome?.closed === true; report.originLockReleasedAtEnd = closeOutcome?.originLockReleased === true; }
      catch (closeError) { report.bridgeCloseError = String(closeError?.message || closeError); }
      if (bridge && navigator.locks?.request) {
        try {
          const finalLockReleased = await probeLockAvailability(bridge.lockName);
          addCheck(report, 'تحرير قفل Origin في نهاية الفحص', finalLockReleased,
            finalLockReleased ? 'أصبح القفل متاحًا بعد إغلاق الجسر وقاعدة Probe.' : 'ظل القفل محجوزًا بعد انتهاء الفحص.');
        } catch (lockError) {
          addCheck(report, 'تحرير قفل Origin في نهاية الفحص', false, lockError?.message || lockError);
        }
      }
      if (report.status === 'running') report.status = report.checks.every(check => check.passed) ? 'passed' : 'failed';
      if (report.checks.length && !report.checks.every(check => check.passed) && report.status === 'passed') report.status = 'failed';
      if (report.cleanupSucceeded === false) report.status = 'blocked-or-failed';
      report.bridgeClosedAtEnd = bridgeClosed;
      report.finalLiveWritesEnabled = false;
      report.productionDataTouched = false;
      report.cleanOperationalDatabaseTouched = false;
      report.motodbChanged = false;
      report.indexedDbTouched = false;
      report.sourceDatabaseCopied = false;
      report.liveWritesEnabled = false;
      report.completedAt = new Date().toISOString();
      renderReport(report);
      renderStatus(report.status === 'passed'
        ? 'اجتازت B5.2 اختبارات الإغلاق وإعادة الفتح وWorker والقفل والاستعادة بأمان.'
        : 'توقفت B5.2 أو لم تجتز جميع الفحوص. راجع التقرير قبل إعادة المحاولة.', report.status === 'passed' ? 'success' : 'error');
      button.disabled = false;
      running = false;
    }
  }

  button?.addEventListener('click', run);
})();
