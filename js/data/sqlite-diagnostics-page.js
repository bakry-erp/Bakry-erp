/* Stage 3G local OPFS and same-device cross-tab validation. Business database remains untouched. */
(() => {
  'use strict';

  const RELEASE = window.BakryAppRelease?.version || 'V9.3.82';
  const DB_NAME = 'bakry_erp_stage3g_multitab_probe.sqlite';
  const PERSISTENCE_KEY = 'page-reload-persistence-v1';
  const PERSISTENCE_MARKER = 'bakry-stage3g-persistence-v2';
  const OWNER_KEY = 'first-tab-owner-v1';
  const OWNER_MARKER = 'bakry-stage3g-owner-record-v1';
  const ROLLBACK_ID = () => Date.now();
  const PAGE_INSTANCE = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `page-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const results = [];
  const coordinationChecks = [];
  const $ = id => document.getElementById(id);
  const runButton = $('run-tests');
  const copyButton = $('copy-report');
  const probeButton = $('probe-other-tab');
  const reacquireButton = $('reacquire-lock');
  const releaseButton = $('release-owner-lock');
  const surfaceButton = $('record-surface');
  const clearSurfaceButton = $('clear-surface-records');
  const desktopButton = $('run-desktop-suite');
  let reportMetadata = {};
  let running = false;
  let completed = false;
  let lockRetainedForCoordination = false;

  function setOverall(label, state) {
    const badge = $('overall-status');
    badge.textContent = label;
    badge.className = `status-badge status-${state}`;
  }
  function progress(message) { $('progress-message').textContent = message; }
  function coordinationProgress(message) { $('coordination-status').textContent = message; }
  function addRow(container, name, state, detail = '') {
    const row = document.createElement('div');
    row.className = `result-row result-${state}`;
    const text = document.createElement('div');
    const title = document.createElement('span');
    title.className = 'result-name';
    title.textContent = name;
    const description = document.createElement('span');
    description.className = 'result-detail';
    description.textContent = detail;
    text.append(title, description);
    const badge = document.createElement('span');
    badge.className = 'result-state';
    badge.textContent = state === 'pass' ? 'نجح' : state === 'warn' ? 'بانتظار' : 'فشل';
    row.append(text, badge);
    container.append(row);
  }
  function addResult(name, state, detail = '') {
    const entry = { name, state, detail, testedAt: new Date().toISOString() };
    results.push(entry);
    if (results.length === 1) $('results').replaceChildren();
    addRow($('results'), name, state, detail);
    updateReport();
    return entry;
  }
  function addCoordinationCheck(name, state, detail = '') {
    const entry = { name, state, detail, testedAt: new Date().toISOString() };
    coordinationChecks.push(entry);
    if (coordinationChecks.length === 1) $('coordination-results').replaceChildren();
    addRow($('coordination-results'), name, state, detail);
    updateReport();
    return entry;
  }
  function updateReport(extra = {}) {
    const report = {
      app: 'Bakry ERP',
      release: RELEASE,
      phase: 'Stage 3G + 3H + 3I + 4 + 5B — Local validation',
      workerArchitecture: 'This device: Page → direct Dedicated Worker → Web Locks exclusive origin lease → SQLite OPFS SAH-pool. Cloud synchronization is deferred and not part of this release.',
      reportStatus: completed ? 'completed' : running ? 'in-progress' : coordinationChecks.length ? 'coordination-captured' : results.length ? 'diagnostics-captured' : 'not-started',
      reportComplete: completed,
      database: DB_NAME,
      testedAt: new Date().toISOString(),
      pageInstance: PAGE_INSTANCE,
      localOnly: true,
      liveWritesEnabled: false,
      applicationStorage: 'IndexedDB remains the live engine',
      businessDataTouched: false,
      results,
      coordinationChecks,
      stage3hSurfaceChecks: window.BakrySQLitePwaSurfaceDiagnostics?.readSaved?.() || {},
      stage3iDesktopEnvironment: window.BakrySQLiteDesktopSurfaceDiagnostics?.readSaved?.() || null,
      stage4MigrationPlanner: window.BakrySQLiteMigrationPlanner?.readStoredReport?.() || window.BakrySQLiteMigrationPlanner?.readReport?.() || null,
      stage5ShadowVerification: window.BakrySQLiteShadowVerification?.readReport?.() || null,
      coordination: {
        lockName: window.BakrySQLiteBridge?.lockName || 'bakry-erp-sqlite-opfs-owner-v1',
        lockRetainedForCoordination,
        currentTabOwnsLock: Boolean(window.BakrySQLiteBridge?.status().originLockHeld)
      },
      ...reportMetadata,
      ...extra
    };
    reportMetadata = { ...reportMetadata, ...extra };
    $('report-output').textContent = JSON.stringify(report, null, 2);
    const hasSurfaceRecord = Object.keys(window.BakrySQLitePwaSurfaceDiagnostics?.readSaved?.() || {}).length > 0;
    const stage4State = window.BakrySQLiteMigrationPlanner?.readStoredReport?.() || window.BakrySQLiteMigrationPlanner?.readReport?.() || {};
    const hasStage4Record = Boolean(stage4State.readOnlyPlan || stage4State.syntheticSqliteTrial || stage4State.discovery);
    const hasStage5Record = Boolean(window.BakrySQLiteShadowVerification?.readReport?.()?.testedAt);
    copyButton.disabled = (results.length === 0 && coordinationChecks.length === 0 && !hasSurfaceRecord && !hasStage4Record && !hasStage5Record) || running;
    releaseButton.disabled = !window.BakrySQLiteBridge?.status().originLockHeld;
  }
  function clearResults() {
    results.length = 0;
    coordinationChecks.length = 0;
    completed = false;
    $('results').replaceChildren();
    $('coordination-results').replaceChildren();
    updateReport();
  }
  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }
  async function request(action, payload = {}, timeout = 90000) {
    assert(window.BakrySQLiteBridge, 'جسر SQLite غير محمل. أعد تحميل الصفحة من الإصدار الجديد.');
    return window.BakrySQLiteBridge.request(action, payload, timeout);
  }
  async function execute(databaseName, operations) {
    return request('database-execute', { databaseName, operations });
  }

  async function run() {
    if (running) return;
    running = true;
    completed = false;
    runButton.disabled = true;
    clearResults();
    setOverall('جارٍ الاختبار', 'running');
    let databaseOpened = false;
    let failed = false;

    try {
      progress('فحص دعم الجهاز والمتصفح للتخزين المحلي...');
      assert(window.BakrySQLitePlatform, 'فاحص قدرات SQLite غير محمل.');
      const capabilities = await window.BakrySQLitePlatform.inspect();
      const capabilityItems = [
        ['اتصال HTTPS الآمن', capabilities.secureContext],
        ['WebAssembly', capabilities.wasm],
        ['Dedicated Worker مباشر', capabilities.dedicatedWorker],
        ['واجهة OPFS', capabilities.opfsApi],
        ['تنسيق التبويبات عبر Web Locks', capabilities.webLocks]
      ];
      capabilityItems.forEach(([name, ok]) => addResult(name, ok ? 'pass' : 'fail', ok ? 'متاح في هذا السياق.' : 'غير متاح في هذا المتصفح أو سياق الصفحة.'));
      assert(capabilities.secureContext && capabilities.wasm && capabilities.dedicatedWorker && capabilities.opfsApi && capabilities.webLocks,
        'هذا المتصفح لا يوفر كل متطلبات SQLite عبر OPFS. سيظل البرنامج على IndexedDB بأمان.');

      progress('حجز ملكية OPFS لهذا التبويب وإنشاء Dedicated Worker مباشرة...');
      await window.BakrySQLiteBridge.connect();
      const hello = await request('hello');
      const identityOk = hello.workerVersion === window.BakrySQLiteBridge.version && hello.bridgeProtocol === window.BakrySQLiteBridge.protocolVersion && hello.workerType === 'DedicatedWorker' && hello.originLockRequired === true && window.BakrySQLiteBridge.status().originLockHeld;
      addResult('تطابق إصدار Dedicated Worker والجسر', identityOk ? 'pass' : 'fail', `Dedicated Worker ${hello.workerVersion} (${hello.workerType}) · Bridge ${window.BakrySQLiteBridge.version} · Protocol ${hello.bridgeProtocol} · Storage Engine ${hello.engineVersion} · Runtime ${hello.runtimeVersion}`);
      assert(identityOk, 'هوية أو بروتوكول عمال SQLite لا يطابق إصدار صفحة التشخيص والجسر.');
      addResult('تنسيق ملكية OPFS لهذا التبويب', window.BakrySQLiteBridge.status().originLockHeld ? 'pass' : 'fail', `Web Lock: ${window.BakrySQLiteBridge.lockName}`);
      addResult('توفر createSyncAccessHandle داخل Dedicated Worker', hello.opfsSyncAccessHandle === true ? 'pass' : 'fail', `FileSystemSyncAccessHandle API: ${hello.opfsSyncAccessHandle}`);
      assert(hello.opfsSyncAccessHandle === true, 'واجهة createSyncAccessHandle غير متاحة داخل Dedicated Worker.');
      addResult('حماية الكتابة التشغيلية', hello.liveWritesEnabled === false ? 'pass' : 'fail', `Live writes: ${hello.liveWritesEnabled}`);
      assert(hello.liveWritesEnabled === false, 'حالة حماية الكتابة الحية غير متوقعة.');

      progress('تحميل مكونات SQLite والتحقق من OPFS... قد يستغرق ذلك وقتًا في أول مرة.');
      const smoke = await window.BakrySQLiteBridge.runSmokeTest();
      addResult('فتح SQLite عبر OPFS SAH-pool', smoke.status === 'passed' ? 'pass' : 'fail', `SQLite ${smoke.sqliteVersion} · VFS ${smoke.vfs}`);
      addResult('كتابة وقراءة سجل تجريبي', smoke.insertedAndReadBack ? 'pass' : 'fail', 'تمت مطابقة القيمة بعد إدخالها في قاعدة Probe محلية مستقلة.');
      addResult('فحص سلامة SQLite', smoke.integrityCheck === 'ok' ? 'pass' : 'fail', `PRAGMA integrity_check: ${smoke.integrityCheck}`);
      assert(smoke.status === 'passed' && smoke.businessDataTouched === false && smoke.indexedDbChanged === false,
        'لم يجتز اختبار OPFS داخل Dedicated Worker أو ظهرت حالة حماية غير متوقعة.');

      progress('فتح قاعدة Stage 3G المحلية المعزولة والتحقق من استمرار البيانات...');
      const opened = await window.BakrySQLiteBridge.openDatabase(DB_NAME);
      databaseOpened = true;
      addResult('فتح قاعدة Stage 3G المحلية المعزولة', opened.opened === true ? 'pass' : 'fail', `${opened.databaseName} · Schema ${opened.schemaVersion}`);
      assert(opened.liveWritesEnabled === false, 'الكتابة الحية يجب أن تظل معطلة.');

      const before = await request('stage3g-read-record', { databaseName: DB_NAME, recordKey: PERSISTENCE_KEY });
      const previousRecord = before.record;
      const persistedAcrossReload = Boolean(previousRecord
        && previousRecord.marker === PERSISTENCE_MARKER
        && previousRecord.pageInstance !== PAGE_INSTANCE);
      const persistenceWrite = await request('stage3g-write-record', {
        databaseName: DB_NAME, recordKey: PERSISTENCE_KEY,
        marker: PERSISTENCE_MARKER, pageInstance: PAGE_INSTANCE, release: RELEASE
      });
      const ownerWrite = await request('stage3g-write-record', {
        databaseName: DB_NAME, recordKey: OWNER_KEY,
        marker: OWNER_MARKER, pageInstance: PAGE_INSTANCE, release: RELEASE
      });
      const roundTrip = persistenceWrite.written === true && ownerWrite.written === true
        && ownerWrite.record?.pageInstance === PAGE_INSTANCE;
      addResult('حفظ سجل تشخيص مخصص داخل SQLite', roundTrip ? 'pass' : 'fail',
        `${persistenceWrite.table || ownerWrite.table || 'سجل تشخيص'} · لا تتم الكتابة في مخازن العملاء أو المبيعات.`);
      addResult('حفظ هوية التبويب المالك', ownerWrite.written ? 'pass' : 'fail',
        ownerWrite.written ? `تم حفظ معرّف التبويب الأول: ${PAGE_INSTANCE}.` : 'لم يتم تأكيد حفظ سجل مالك التبويب.');
      addResult('استمرار البيانات بعد إعادة التحميل', persistedAcrossReload ? 'pass' : 'warn', persistedAcrossReload
        ? `تم العثور على سجل الإصدار السابق من صفحة ${previousRecord.pageInstance}.`
        : 'سيتم إثبات الاستمرارية بعد إعادة تحميل هذه الصفحة وتشغيل الاختبار مرة أخرى.');
      assert(roundTrip, 'فشل حفظ سجل Stage 3G المخصص أو قراءته عكسيًا.');

      progress('اختبار المعاملة وRollback...');
      const rollbackId = ROLLBACK_ID();
      let rollbackTriggered = false;
      try {
        await execute(DB_NAME, [
          { store: 'customers', method: 'put', value: { id: rollbackId, name: 'ROLLBACK PROBE' } },
          { store: 'customers', method: 'add', value: { id: rollbackId, name: 'DUPLICATE SHOULD FAIL' } }
        ]);
      } catch (_) { rollbackTriggered = true; }
      const rolledBackRow = (await execute(DB_NAME, [{ store: 'customers', method: 'get', key: rollbackId }]))[0];
      const rollbackPassed = rollbackTriggered && !rolledBackRow;
      addResult('المعاملة الذرية وRollback', rollbackPassed ? 'pass' : 'fail', rollbackPassed
        ? 'فشل الإدخال المكرر كما هو متوقع، وتم التراجع عن العملية الأولى.'
        : 'لم يثبت التراجع الكامل عن المعاملة.');
      assert(rollbackPassed, 'اختبار Rollback لم ينجح.');

      progress('فحص سلامة قاعدة الاختبار وإغلاقها مع الاحتفاظ بقفل التبويب لاختبار التعدد...');
      const integrity = await request('database-integrity-check', { databaseName: DB_NAME });
      addResult('Integrity Check لقاعدة الاختبار', integrity.passed ? 'pass' : 'fail', `PRAGMA integrity_check: ${integrity.integrityCheck}`);
      assert(integrity.passed, 'فشل فحص سلامة قاعدة الاختبار.');
      addResult('حماية قاعدة المعرض وIndexedDB', 'pass', 'لم يتم فتح قاعدة المعرض؛ Live writes معطلة وIndexedDB لم يتغير وفق حدود هذا الاختبار.');
      lockRetainedForCoordination = true;
    } catch (error) {
      failed = true;
      addResult('توقف الاختبار', 'fail', error?.message || String(error));
    } finally {
      if (databaseOpened) {
        try { await window.BakrySQLiteBridge.closeDatabase(DB_NAME); }
        catch (error) { addResult('إغلاق قاعدة الاختبار', 'warn', error.message); }
      }
      // Keep the origin lock after a successful run so a second tab can verify exclusion.
      // It is released by the explicit button or by pagehide when the owner tab closes.
      if (failed && window.BakrySQLiteBridge) {
        await window.BakrySQLiteBridge.close();
        lockRetainedForCoordination = false;
      }
      const hasFail = failed || results.some(item => item.state === 'fail');
      const persistencePending = results.some(item => item.name === 'استمرار البيانات بعد إعادة التحميل' && item.state === 'warn');
      if (hasFail) setOverall('لم يكتمل — راجع النتائج', 'fail');
      else if (persistencePending) setOverall('الاختبار الأولي ناجح — أعد التحميل', 'warn');
      else setOverall('نجح اختبار المتصفح المحلي', 'pass');
      progress(persistencePending && !hasFail
        ? 'الاختبار الأولي ناجح. أعد تحميل الصفحة وشغّل الاختبار مرة أخرى لإثبات الاستمرارية.'
        : hasFail ? 'راجع البنود الحمراء وانسخ التقرير لإرساله.' : 'نجح الاختبار المحلي. اترك هذا التبويب مفتوحًا واختبر التبويب الثاني.');
      running = false;
      completed = true;
      const capabilities = window.BakrySQLitePlatform ? await window.BakrySQLitePlatform.inspect() : null;
      updateReport({ overall: $('overall-status').textContent, capabilities, completedAt: new Date().toISOString() });
      runButton.disabled = false;
      updateReport();
    }
  }

  async function probeSecondTab() {
    probeButton.disabled = true;
    coordinationProgress('فحص ما إذا كان تبويب آخر يمتلك قفل OPFS...');
    try {
      assert(window.BakrySQLiteTabCoordination, 'وحدة فحص تعدد التبويبات غير محملة.');
      const check = await window.BakrySQLiteTabCoordination.probeOwnership();
      if (check.blockedByAnotherContext) {
        addCoordinationCheck('منع التملك المتزامن بين التبويبات', 'pass', 'القفل محجوز بالفعل من سياق آخر؛ التبويب الحالي لم يفتح SQLite ولم يلمس بيانات المعرض.');
        coordinationProgress('نجح الفحص: تبويب آخر يمتلك القفل، وتم منع هذا التبويب من امتلاكه بالتوازي.');
      } else {
        addCoordinationCheck('منع التملك المتزامن بين التبويبات', 'warn', 'لم يكن القفل محجوزًا وقت الفحص. اترك التبويب الأول مفتوحًا ثم أعد المحاولة.');
        coordinationProgress('لم نعثر على مالك آخر للقفل. تأكد أن الاختبار الأساسي يعمل في التبويب الأول.');
      }
    } catch (error) {
      addCoordinationCheck('فحص ملكية OPFS بين التبويبات', 'fail', error?.message || String(error));
      coordinationProgress('تعذر إتمام فحص القفل.');
    } finally {
      probeButton.disabled = false;
      updateReport();
    }
  }

  async function reacquireAfterOwnerClosed() {
    reacquireButton.disabled = true;
    coordinationProgress('التحقق أولًا من تحرير قفل التبويب الأول...');
    let databaseOpened = false;
    let testFailed = false;
    try {
      assert(window.BakrySQLiteTabCoordination, 'وحدة فحص تعدد التبويبات غير محملة.');
      const ownership = await window.BakrySQLiteTabCoordination.probeOwnership(window.BakrySQLiteBridge?.lockName);
      if (ownership.blockedByAnotherContext) {
        testFailed = true;
        addCoordinationCheck('تحرير قفل التبويب الأول', 'warn', 'القفل ما زال محجوزًا من سياق آخر. تأكد من إغلاق التبويب الأول بالكامل ثم أعد المحاولة.');
        coordinationProgress('القفل ما زال محجوزًا؛ لم نحاول فتح SQLite.');
        return;
      }
      addCoordinationCheck('تحرير قفل التبويب الأول', 'pass', 'أصبح القفل متاحًا بعد إغلاق التبويب المالك، وتم تحرير قفل الفحص المؤقت تلقائيًا.');

      await window.BakrySQLiteBridge.connect();
      const bridgeStatus = window.BakrySQLiteBridge.status();
      const ownsLock = bridgeStatus.originLockHeld === true;
      addCoordinationCheck('امتلاك التبويب الثاني للقفل', ownsLock ? 'pass' : 'fail', `حالة Web Lock: ${ownsLock ? 'مملوك لهذا التبويب' : 'غير مملوك'}.`);
      assert(ownsLock, 'تم الاتصال دون إثبات امتلاك قفل OPFS.');

      const hello = await window.BakrySQLiteBridge.request('hello');
      const identityOk = hello.workerVersion === RELEASE.slice(1) && hello.workerType === 'DedicatedWorker' && hello.originLockRequired === true;
      addCoordinationCheck('هوية العامل بعد إعادة الامتلاك', identityOk ? 'pass' : 'fail', `Worker ${hello.workerVersion || 'غير معروف'} · ${hello.workerType || 'نوع غير معروف'} · Web Lock required: ${hello.originLockRequired}`);
      assert(identityOk, 'إصدار العامل أو نوعه أو متطلب القفل غير مطابق.');

      const smoke = await window.BakrySQLiteBridge.runSmokeTest();
      const smokeOk = smoke.status === 'passed' && smoke.integrityCheck === 'ok' && smoke.businessDataTouched === false;
      addCoordinationCheck('اختبار محرك SQLite بعد إعادة الامتلاك', smokeOk ? 'pass' : 'fail', `الحالة: ${smoke.status} · Integrity: ${smoke.integrityCheck} · بيانات المعرض: ${smoke.businessDataTouched ? 'تم لمسها' : 'لم تُلمس'}.`);
      assert(smokeOk, 'فشل اختبار محرك SQLite بعد إعادة امتلاك القفل.');

      const reopened = await window.BakrySQLiteBridge.openDatabase(DB_NAME);
      databaseOpened = true;
      const openedOk = reopened.opened === true && reopened.liveWritesEnabled === false;
      addCoordinationCheck('إعادة فتح ملف OPFS السابق', openedOk ? 'pass' : 'fail', `${reopened.databaseName || DB_NAME} · Live writes: ${reopened.liveWritesEnabled}`);
      assert(openedOk, 'تم امتلاك القفل لكن تعذر إعادة فتح ملف OPFS الاختباري السابق.');

      const ownerRead = await request('stage3g-read-record', { databaseName: DB_NAME, recordKey: OWNER_KEY });
      const ownerRecord = ownerRead.record;
      const markerOk = Boolean(ownerRead.tableExists && ownerRecord
        && ownerRecord.marker === OWNER_MARKER && ownerRecord.release === RELEASE
        && ownerRecord.pageInstance);
      const crossPageOk = Boolean(markerOk && ownerRecord.pageInstance !== PAGE_INSTANCE);
      addCoordinationCheck('قراءة سجل التبويب السابق', markerOk ? 'pass' : 'fail', markerOk
        ? `تم العثور على سجل المالك داخل ${DB_NAME}. المصدر: ${ownerRecord.pageInstance} · الإصدار: ${ownerRecord.release}.`
        : `الجدول موجود: ${ownerRead.tableExists ? 'نعم' : 'لا'} · السجل موجود: ${ownerRecord ? 'نعم' : 'لا'} · لم يُعثر على سجل المالك الذي كتبه التبويب الأول.`);
      addCoordinationCheck('إثبات القراءة من صفحة/تبويب مختلف', crossPageOk ? 'pass' : 'fail', crossPageOk
        ? `معرّف مصدر السجل ${ownerRecord.pageInstance} مختلف عن الصفحة الحالية ${PAGE_INSTANCE}.`
        : 'لم يتم إثبات أن السجل مقروء من تبويب مختلف. تأكد أن الاختبار الأساسي اكتمل في التبويب الأول قبل إغلاقه.');

      const integrity = await window.BakrySQLiteBridge.request('database-integrity-check', { databaseName: DB_NAME });
      addCoordinationCheck('Integrity Check بعد إعادة الامتلاك', integrity.passed ? 'pass' : 'fail', `PRAGMA integrity_check: ${integrity.integrityCheck}`);
      testFailed = !markerOk || !integrity.passed || !crossPageOk;
      coordinationProgress(testFailed
        ? 'تمت إعادة امتلاك القفل. راجع بند سجل التبويب السابق أو Integrity Check لمعرفة الجزء الذي يحتاج متابعة.'
        : 'نجح تحرير القفل وإعادة امتلاكه وفتح ملف OPFS وقراءة سجل التبويب السابق وفحص سلامة القاعدة.');
    } catch (error) {
      testFailed = true;
      const isBusy = error?.name === 'LockNotGrantedError';
      addCoordinationCheck('تفاصيل إعادة امتلاك القفل', isBusy ? 'warn' : 'fail', error?.message || String(error));
      coordinationProgress(isBusy ? 'القفل ما زال محجوزًا من تبويب آخر.' : 'تعذر إكمال جزء من اختبار إعادة الامتلاك؛ تم تسجيل السبب بالتفصيل.');
    } finally {
      if (databaseOpened) {
        try { await window.BakrySQLiteBridge.closeDatabase(DB_NAME); }
        catch (error) { addCoordinationCheck('إغلاق قاعدة الاختبار بعد الفحص', 'warn', error?.message || String(error)); }
      }
      await window.BakrySQLiteBridge.close();
      lockRetainedForCoordination = false;
      reacquireButton.disabled = false;
      updateReport({
        stage3gReacquireCompleted: true, stage3gReacquireHadFailure: testFailed,
        stage3gRecordRead: testFailed ? 'failed-or-incomplete' : 'passed'
      });
    }
  }

  async function releaseCurrentLock() {
    const status = window.BakrySQLiteBridge?.status();
    if (!status?.originLockHeld) {
      coordinationProgress('هذا التبويب لا يمتلك قفل OPFS حاليًا.');
      return;
    }
    const closeResult = await window.BakrySQLiteBridge.close();
    lockRetainedForCoordination = false;
    const released = closeResult?.originLockReleased === true;
    addCoordinationCheck('تحرير قفل OPFS يدويًا', released ? 'pass' : 'fail', released ? 'اكتمل callback الخاص بـ Web Locks وأصبح القفل متاحًا.' : 'لم يؤكد الجسر اكتمال تحرير القفل.');
    coordinationProgress(released ? 'تم تحرير القفل بعد اكتمال Web Locks. يمكن لتبويب آخر امتلاكه الآن.' : 'تعذر تأكيد تحرير القفل؛ راجع التقرير.');
    updateReport();
  }

  function renderSurfaceComparison(saved) {
    const container = $('surface-results');
    container.replaceChildren();
    const browser = saved?.browser;
    const pwa = saved?.pwa;
    const entries = [
      ['البيئة داخل Chrome', browser, 'browser'],
      ['البيئة داخل التطبيق المثبّت', pwa, 'pwa']
    ];
    for (const [label, value] of entries) {
      if (!value) {
        addRow(container, label, 'warn', 'لم يتم تسجيل هذا الوضع بعد.');
      } else {
        const detail = `${value.platform || 'غير معروف'} · ${value.viewport?.width || '?'}×${value.viewport?.height || '?'} · HTTPS ${value.secureContext ? 'متاح' : 'غير متاح'} · OPFS ${value.opfsApi ? 'متاح' : 'غير متاح'} · Web Locks ${value.webLocks ? 'متاح' : 'غير متاح'}`;
        addRow(container, label, 'pass', `${detail} · ${value.capturedAt || ''}`);
      }
    }
    if (browser && pwa) {
      const checks = ['secureContext', 'dedicatedWorker', 'opfsApi', 'webLocks'];
      checks.forEach(key => {
        const ok = browser[key] === true && pwa[key] === true;
        const labels = { secureContext: 'HTTPS آمن', dedicatedWorker: 'Dedicated Worker', opfsApi: 'OPFS', webLocks: 'Web Locks' };
        addRow(container, `توافق ${labels[key]} في Chrome وPWA`, ok ? 'pass' : 'fail', `Chrome: ${browser[key] ? 'متاح' : 'غير متاح'} · PWA: ${pwa[key] ? 'متاح' : 'غير متاح'}`);
      });
    }
  }

  async function recordSurface() {
    surfaceButton.disabled = true;
    $('surface-status').textContent = 'جارٍ تسجيل بيئة التشغيل الحالية ومقارنتها...';
    try {
      assert(window.BakrySQLitePwaSurfaceDiagnostics, 'وحدة تشخيص PWA غير محملة. أعد تحميل الصفحة.');
      const result = await window.BakrySQLitePwaSurfaceDiagnostics.recordCurrentSurface();
      const saved = result.saved;
      renderSurfaceComparison(saved);
      const label = result.current.surfaceLabel;
      $('surface-status').textContent = saved.browser && saved.pwa
        ? `اكتملت مقارنة Chrome وPWA. تم تسجيل الوضع الحالي: ${label}.`
        : `تم تسجيل ${label}. افتح الوضع الآخر على الهاتف واضغط الزر نفسه لإكمال المقارنة.`;
      updateReport();
    } catch (error) {
      $('surface-status').textContent = error?.message || String(error);
      addRow($('surface-results'), 'تسجيل بيئة التشغيل', 'fail', error?.message || String(error));
    } finally {
      surfaceButton.disabled = false;
    }
  }


  function renderDesktopReport(report) {
    const container = $('desktop-results');
    container.replaceChildren();
    const classification = report.classification;
    const classLabel = classification === 'likely-desktop' ? 'إشارات كمبيوتر واضحة'
      : classification === 'possible-desktop' ? 'إشارات كمبيوتر محتملة'
      : classification === 'mobile-or-tablet' ? 'موبايل أو تابلت'
      : 'نوع الجهاز غير محسوم';
    addRow(container, 'تصنيف بيئة الجهاز', classification === 'likely-desktop' ? 'pass' : 'warn', `${classLabel}. ${report.classificationNote}`);
    const caps = report.capabilities || {};
    const labels = [
      ['secureContext', 'HTTPS آمن'], ['webAssembly', 'WebAssembly'],
      ['dedicatedWorker', 'Dedicated Worker'], ['opfs', 'OPFS'], ['webLocks', 'Web Locks']
    ];
    for (const [key, label] of labels) {
      addRow(container, label, caps[key] === true ? 'pass' : 'fail', caps[key] === true ? 'متاح في متصفح الكمبيوتر.' : 'غير متاح في بيئة التشغيل الحالية.');
    }
    addRow(container, 'معلومات الجهاز والشاشة', 'pass',
      `${report.platform} · شاشة ${report.screen.width}×${report.screen.height} · مساحة العرض ${report.viewport.width}×${report.viewport.height} · الأنوية المنطقية ${report.hardware.logicalCores ?? 'غير متاح'}`);
    addRow(container, 'حماية بيانات المعرض', 'pass', 'هذا التسجيل لا يفتح SQLite ولا يقرأ أو يكتب بيانات المعرض.');
    $('desktop-status').textContent = classification === 'likely-desktop'
      ? 'تم تسجيل بيئة كمبيوتر مرجحة. استخدم زر تشغيل اختبار SQLite أدناه لإكمال الاختبار الفعلي.'
      : 'تم تسجيل البيئة، لكن إشارات المتصفح لا تؤكد أنها كمبيوتر حقيقي. سيظل التقرير متاحًا للمراجعة.';
    updateReport();
  }

  async function runDesktopSuite() {
    if (running) return;
    desktopButton.disabled = true;
    $('desktop-status').textContent = 'جارٍ تسجيل بيئة الكمبيوتر ثم تشغيل اختبار SQLite المعزول...';
    try {
      assert(window.BakrySQLiteDesktopSurfaceDiagnostics, 'وحدة تشخيص الكمبيوتر غير محملة. أعد تحميل الصفحة من الإصدار الجديد.');
      const report = await window.BakrySQLiteDesktopSurfaceDiagnostics.recordCurrentSurface();
      renderDesktopReport(report);
      reportMetadata = { ...reportMetadata, stage3iDesktopTestRequested: true, stage3iDesktopClassification: report.classification };
      updateReport();
      await run();
      const suitePassed = $('overall-status')?.classList.contains('status-pass') === true;
      $('desktop-status').textContent = suitePassed
        ? 'اكتمل تسجيل بيئة الكمبيوتر واجتاز الاختبار المحلي. اترك التبويب مفتوحًا ثم اختبر التبويب الثاني.'
        : 'تم تسجيل بيئة الكمبيوتر، لكن اختبار SQLite يحتوي على نتائج تحتاج مراجعة. انسخ التقرير لإرساله.';
    } catch (error) {
      $('desktop-status').textContent = error?.message || String(error);
      addRow($('desktop-results'), 'اختبار الكمبيوتر', 'fail', error?.message || String(error));
      updateReport();
    } finally {
      desktopButton.disabled = false;
    }
  }

  function restoreDesktopReport() {
    const saved = window.BakrySQLiteDesktopSurfaceDiagnostics?.readSaved?.();
    if (saved) renderDesktopReport(saved);
  }

  function clearSurfaceRecords() {
    const ok = window.BakrySQLitePwaSurfaceDiagnostics?.clearSavedSurfaces?.() === true;
    $('surface-results').replaceChildren();
    addRow($('surface-results'), 'سجلات مقارنة Chrome وPWA', ok ? 'pass' : 'warn', ok
      ? 'تم مسح سجلات المقارنة التشخيصية فقط. لم يتم مسح بيانات البرنامج أو قاعدة SQLite.'
      : 'تعذر مسح سجل المقارنة التشخيصي.');
    $('surface-status').textContent = ok ? 'تم مسح سجل المقارنة التشخيصي فقط.' : 'تعذر مسح السجل.';
    updateReport();
  }

  window.addEventListener('bakry:stage4-plan-updated', () => updateReport());
  window.addEventListener('bakry:stage5-updated', () => updateReport());
  runButton.addEventListener('click', run);
  probeButton.addEventListener('click', probeSecondTab);
  reacquireButton.addEventListener('click', reacquireAfterOwnerClosed);
  releaseButton.addEventListener('click', releaseCurrentLock);
  surfaceButton?.addEventListener('click', recordSurface);
  clearSurfaceButton?.addEventListener('click', clearSurfaceRecords);
  desktopButton?.addEventListener('click', runDesktopSuite);
  copyButton.addEventListener('click', async () => {
    const hasSurfaceRecord = Object.keys(window.BakrySQLitePwaSurfaceDiagnostics?.readSaved?.() || {}).length > 0;
    const stage4State = window.BakrySQLiteMigrationPlanner?.readStoredReport?.() || window.BakrySQLiteMigrationPlanner?.readReport?.() || {};
    const hasStage4Record = Boolean(stage4State.readOnlyPlan || stage4State.syntheticSqliteTrial || stage4State.discovery);
    const hasStage5Record = Boolean(window.BakrySQLiteShadowVerification?.readReport?.()?.testedAt);
    if (running || (results.length === 0 && coordinationChecks.length === 0 && !hasSurfaceRecord && !hasStage4Record && !hasStage5Record)) {
      progress('سجّل فحصًا واحدًا على الأقل قبل نسخ التقرير.');
      return;
    }
    try {
      await navigator.clipboard.writeText($('report-output').textContent);
      progress('تم نسخ التقرير. أرسله كما هو للمراجعة.');
    } catch (_) {
      progress('تعذر النسخ التلقائي؛ اضغط مطولًا على التقرير وحدد «نسخ».');
    }
  });
  if (window.BakrySQLitePwaSurfaceDiagnostics) renderSurfaceComparison(window.BakrySQLitePwaSurfaceDiagnostics.readSaved());
  if (window.BakrySQLiteDesktopSurfaceDiagnostics) restoreDesktopReport();
  updateReport();
})();
