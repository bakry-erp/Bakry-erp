/* Mobile-friendly Stage 3D browser validation. Writes only to a dedicated OPFS probe DB. */
(() => {
  'use strict';

  const DB_NAME = 'bakry_erp_stage3f_dedicated_worker_probe.sqlite';
  const PERSISTENCE_ID = 930059;
  const ROLLBACK_ID = () => Date.now();
  const PAGE_INSTANCE = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `page-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const results = [];
  const $ = id => document.getElementById(id);
  const runButton = $('run-tests');
  const copyButton = $('copy-report');
  let running = false;
  let completed = false;
  let persistenceVerifiedThisPage = false;

  function setOverall(label, state) {
    const badge = $('overall-status');
    badge.textContent = label;
    badge.className = `status-badge status-${state}`;
  }
  function progress(message) { $('progress-message').textContent = message; }
  function addResult(name, state, detail = '') {
    const entry = { name, state, detail, testedAt: new Date().toISOString() };
    results.push(entry);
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
    $('results').append(row);
    updateReport();
    return entry;
  }
  function updateReport(extra = {}) {
    const report = {
      app: 'Bakry ERP',
      release: 'V9.3.60',
      phase: 'Stage 3F — Direct Dedicated Worker and cross-tab Web Lock',
      workerArchitecture: 'Page → direct Dedicated Worker → Web Locks origin lease → SQLite OPFS SAH-pool; cloud sync remains separate for cross-device data.',
      reportStatus: completed ? 'completed' : running ? 'in-progress' : 'not-started',
      reportComplete: completed,
      database: DB_NAME,
      testedAt: new Date().toISOString(),
      pageInstance: PAGE_INSTANCE,
      liveWritesEnabled: false,
      applicationStorage: 'IndexedDB remains the live engine',
      businessDataTouched: false,
      results,
      ...extra
    };
    $('report-output').textContent = JSON.stringify(report, null, 2);
    copyButton.disabled = results.length === 0 || running || !completed;
  }
  function clearResults() {
    results.length = 0;
    completed = false;
    $('results').replaceChildren();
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
      progress('فحص دعم المتصفح وواجهات التخزين...');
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
        'هذا المتصفح لا يوفر كل متطلبات SQLite عبر OPFS. سيبقى البرنامج على IndexedDB بأمان.');

      progress('حجز ملكية ملف OPFS لهذا التبويب وإنشاء Dedicated Worker مباشرة...');
      await window.BakrySQLiteBridge.connect();
      const hello = await request('hello');
      const identityOk = hello.workerVersion === window.BakrySQLiteBridge.version && hello.bridgeProtocol === 3 && hello.workerType === 'DedicatedWorker' && hello.originLockRequired === true && window.BakrySQLiteBridge.status().originLockHeld;
      addResult('تطابق إصدار Dedicated Worker والجسر', identityOk ? 'pass' : 'fail', `Dedicated Worker ${hello.workerVersion} (${hello.workerType}) · Bridge ${window.BakrySQLiteBridge.version} · Protocol ${hello.bridgeProtocol} · Storage Engine ${hello.engineVersion} · Runtime ${hello.runtimeVersion}`);
      assert(identityOk, 'هوية أو بروتوكول عمال SQLite لا يطابق إصدار صفحة التشخيص والجسر.');
      addResult('تنسيق ملكية OPFS بين التبويبات', window.BakrySQLiteBridge.status().originLockHeld ? 'pass' : 'fail', `Web Lock: ${window.BakrySQLiteBridge.lockName}`);
      addResult('توفر createSyncAccessHandle داخل Dedicated Worker', hello.opfsSyncAccessHandle === true ? 'pass' : 'fail', `FileSystemSyncAccessHandle API: ${hello.opfsSyncAccessHandle}`);
      assert(hello.opfsSyncAccessHandle === true, 'واجهة createSyncAccessHandle غير متاحة داخل Dedicated Worker.');
      addResult('حماية الكتابة التشغيلية', hello.liveWritesEnabled === false ? 'pass' : 'fail', `Live writes: ${hello.liveWritesEnabled}`);
      assert(hello.liveWritesEnabled === false, 'حالة حماية الكتابة الحية غير متوقعة.');

      progress('تحميل مكونات SQLite والتحقق من OPFS... قد يستغرق ذلك وقتًا في أول مرة.');
      const smoke = await window.BakrySQLiteBridge.runSmokeTest();
      addResult('فتح SQLite عبر OPFS SAH-pool', smoke.status === 'passed' ? 'pass' : 'fail', `SQLite ${smoke.sqliteVersion} · VFS ${smoke.vfs}`);
      addResult('كتابة وقراءة سجل تجريبي', smoke.insertedAndReadBack ? 'pass' : 'fail', 'تمت مطابقة القيمة بعد إدخالها في قاعدة Probe مستقلة.');
      addResult('فحص سلامة SQLite', smoke.integrityCheck === 'ok' ? 'pass' : 'fail', `PRAGMA integrity_check: ${smoke.integrityCheck}`);
      assert(smoke.status === 'passed' && smoke.businessDataTouched === false && smoke.indexedDbChanged === false,
        'لم يجتز اختبار OPFS داخل Dedicated Worker أو ظهرت حالة حماية غير متوقعة.');

      progress('فتح قاعدة الاختبار المعزولة والتحقق من استمرار البيانات...');
      const opened = await window.BakrySQLiteBridge.openDatabase(DB_NAME);
      databaseOpened = true;
      addResult('فتح قاعدة Stage 3F المعزولة', opened.opened === true ? 'pass' : 'fail', `${opened.databaseName} · Schema ${opened.schemaVersion}`);
      assert(opened.liveWritesEnabled === false, 'الكتابة الحية يجب أن تظل معطلة.');

      const before = (await execute(DB_NAME, [{ store: 'customers', method: 'get', key: PERSISTENCE_ID }]))[0];
      const persistedAcrossReload = persistenceVerifiedThisPage || Boolean(before && before.marker === 'bakry-stage3f-persistence-v1' && before.pageInstance !== PAGE_INSTANCE);
      if (persistedAcrossReload) persistenceVerifiedThisPage = true;
      await execute(DB_NAME, [{
        store: 'customers', method: 'put', value: {
          id: PERSISTENCE_ID,
          name: 'SQLite OPFS diagnostic record — not a real customer',
          marker: 'bakry-stage3f-persistence-v1',
          pageInstance: PAGE_INSTANCE,
          writtenAt: new Date().toISOString()
        }
      }]);
      const after = (await execute(DB_NAME, [{ store: 'customers', method: 'get', key: PERSISTENCE_ID }]))[0];
      const roundTrip = Boolean(after && after.marker === 'bakry-stage3f-persistence-v1' && after.pageInstance === PAGE_INSTANCE);
      addResult('الكتابة والقراءة من قاعدة الاختبار', roundTrip ? 'pass' : 'fail', 'تم التحقق من سجل اصطناعي داخل قاعدة OPFS المعزولة التي يديرها Dedicated Worker.');
      addResult('استمرار البيانات بعد إعادة التحميل', persistedAcrossReload ? 'pass' : 'warn', persistedAcrossReload
        ? 'تم العثور على سجل التشغيل السابق بعد فتح الصفحة من جديد.'
        : 'بانتظار إعادة تحميل الصفحة وتشغيل الاختبار مرة ثانية لإثبات الاستمرارية.');
      assert(roundTrip, 'فشلت مطابقة السجل بعد الكتابة والقراءة.');

      progress('اختبار المعاملة وRollback...');
      const rollbackId = ROLLBACK_ID();
      let rollbackTriggered = false;
      try {
        await execute(DB_NAME, [
          { store: 'customers', method: 'put', value: { id: rollbackId, name: 'ROLLBACK PROBE' } },
          { store: 'customers', method: 'add', value: { id: rollbackId, name: 'DUPLICATE SHOULD FAIL' } }
        ]);
      } catch (_) {
        rollbackTriggered = true;
      }
      const rolledBackRow = (await execute(DB_NAME, [{ store: 'customers', method: 'get', key: rollbackId }]))[0];
      const rollbackPassed = rollbackTriggered && !rolledBackRow;
      addResult('المعاملة الذرية وRollback', rollbackPassed ? 'pass' : 'fail', rollbackPassed
        ? 'فشل الإدخال المكرر كما هو متوقع، وتم التراجع عن العملية الأولى.'
        : 'لم يثبت التراجع الكامل عن المعاملة.');
      assert(rollbackPassed, 'اختبار Rollback لم ينجح.');

      progress('فحص سلامة قاعدة الاختبار وإغلاقها...');
      const integrity = await request('database-integrity-check', { databaseName: DB_NAME });
      addResult('Integrity Check لقاعدة الاختبار', integrity.passed ? 'pass' : 'fail', `PRAGMA integrity_check: ${integrity.integrityCheck}`);
      assert(integrity.passed, 'فشل فحص سلامة قاعدة الاختبار.');
      addResult('حماية قاعدة المعرض وIndexedDB', 'pass', 'لم يتم فتح قاعدة المعرض؛ Live writes معطلة وIndexedDB لم يتغير وفق حدود هذا الاختبار.');
    } catch (error) {
      failed = true;
      addResult('توقف الاختبار', 'fail', error?.message || String(error));
    } finally {
      if (databaseOpened) {
        try { await window.BakrySQLiteBridge.closeDatabase(DB_NAME); }
        catch (error) { addResult('إغلاق قاعدة الاختبار', 'warn', error.message); }
      }
      if (window.BakrySQLiteBridge) window.BakrySQLiteBridge.close();
      const hasFail = failed || results.some(item => item.state === 'fail');
      const persistencePending = results.some(item => item.name === 'استمرار البيانات بعد إعادة التحميل' && item.state === 'warn');
      if (hasFail) setOverall('لم يكتمل — راجع النتائج', 'fail');
      else if (persistencePending) setOverall('الاختبار الأولي ناجح — أعد التحميل', 'warn');
      else setOverall('نجح اختبار المتصفح', 'pass');
      progress(persistencePending && !hasFail
        ? 'نجحت الاختبارات الأولية. أعد تحميل الصفحة ثم شغّل الاختبار مرة ثانية لإثبات استمرار البيانات.'
        : hasFail ? 'راجع البنود الحمراء وانسخ التقرير لإرساله.' : 'نجحت الاختبارات المعروضة. احتفظ بالتقرير للمراجعة.');
      updateReport({ overall: $('overall-status').textContent, capabilities: window.BakrySQLitePlatform ? await window.BakrySQLitePlatform.inspect() : null });
      running = false;
      completed = true;
      updateReport({ overall: $('overall-status').textContent, capabilities: window.BakrySQLitePlatform ? await window.BakrySQLitePlatform.inspect() : null, completedAt: new Date().toISOString() });
      runButton.disabled = false;
    }
  }

  runButton.addEventListener('click', run);
  copyButton.addEventListener('click', async () => {
    if (running || !completed) {
      progress('لن يتاح نسخ التقرير إلا بعد اكتمال جميع الاختبارات.');
      return;
    }
    try {
      await navigator.clipboard.writeText($('report-output').textContent);
      progress('تم نسخ التقرير. أرسله كما هو للمراجعة.');
    } catch (_) {
      progress('تعذر النسخ التلقائي؛ اضغط مطولًا على التقرير وحدد «نسخ».');
    }
  });
  updateReport();
})();
