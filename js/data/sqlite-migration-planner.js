/* Stage 4: read-only IndexedDB migration inventory and isolated synthetic SQLite rehearsal. */
(() => {
  'use strict';

  const RELEASE = 'V9.3.64';
  const PROBE_DATABASE = 'bakry_erp_stage4_migration_probe.sqlite';
  const REPORT_KEY = 'bakry_erp_stage4_migration_planner_v1';
  const APP_DATABASE_PATTERN = /^bakry_erp_local(?:_offline|_tenant_[a-f0-9]{32})?$/i;
  const OPERATIONAL_STORES = Object.freeze([
    'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales',
    'installments', 'transactions', 'supplier_dues', 'audit_logs', 'branches',
    'defaults', 'traffic', 'notifications', 'collection_notes', 'outgoing_records'
  ]);
  const SYSTEM_POLICIES = Object.freeze({
    cloud_meta: { category: 'system', target: 'bakry_cloud_meta', policy: 'مراجعة أمنية؛ يمنع نقل أي مفاتيح أو قيم اعتماد حساسة إلى SQLite غير مشفرة.' },
    cloud_outbox: { category: 'system', target: 'bakry_cloud_outbox', policy: 'مؤجل لمرحلة المزامنة؛ يلزم تدقيق العمليات المعلقة والملكية والتعارضات.' },
    backup_snapshots: { category: 'system', target: 'bakry_backup_snapshots', policy: 'مؤجل لمرحلة النسخ الاحتياطي؛ لا تُنقل اللقطات قبل إثبات التصدير والاستعادة.' },
    file_handles: { category: 'capability', target: 'IndexedDB capability vault', policy: 'تبقى مقابض FileSystemDirectoryHandle في IndexedDB؛ لا يمكن تحويل المقابض نفسها إلى JSON.' }
  });
  const reportState = { discovery: null, plan: null, syntheticTrial: null };
  const $ = id => document.getElementById(id);
  const select = $('stage4-source-database');
  const discoverButton = $('stage4-discover-databases');
  const planButton = $('stage4-run-readonly-plan');
  const trialButton = $('stage4-run-synthetic-trial');
  const status = $('stage4-status');
  const results = $('stage4-results');

  function emitReportChanged() {
    try { window.dispatchEvent(new CustomEvent('bakry:stage4-plan-updated')); } catch (_) {}
  }
  function safeDatabaseLabel(name, ordinal = 1) {
    const normalized = String(name || '').toLowerCase();
    if (normalized === 'bakry_erp_local') return 'قاعدة التشغيل المحلية الأساسية';
    if (normalized === 'bakry_erp_local_offline') return 'قاعدة التشغيل المحلية دون اتصال';
    if (normalized.startsWith('bakry_erp_local_tenant_')) return `قاعدة منشأة محلية (معرّف مخفي ${ordinal})`;
    return `قاعدة Bakry محلية (${ordinal})`;
  }
  function classifyStore(name) {
    if (OPERATIONAL_STORES.includes(name)) return {
      category: 'operational', target: name,
      policy: 'مرشح للترحيل إلى الجدول المناظر؛ يلزم Shadow Verification قبل أي نقل فعلي.'
    };
    if (SYSTEM_POLICIES[name]) return SYSTEM_POLICIES[name];
    return { category: 'unknown', target: null, policy: 'مراجعة يدوية مطلوبة قبل إدراجه في أي خطة ترحيل.' };
  }
  function renderRows(items) {
    results.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'لا توجد نتائج بعد. ابدأ باكتشاف قواعد البيانات الموجودة.';
      results.append(empty);
      return;
    }
    for (const item of items) {
      const row = document.createElement('div');
      row.className = `result-row result-${item.state || 'pass'}`;
      const copy = document.createElement('div');
      const title = document.createElement('span');
      title.className = 'result-name';
      title.textContent = item.name;
      const detail = document.createElement('span');
      detail.className = 'result-detail';
      detail.textContent = item.detail || '';
      copy.append(title, detail);
      const badge = document.createElement('span');
      badge.className = 'result-state';
      badge.textContent = item.state === 'fail' ? 'فشل' : item.state === 'warn' ? 'مراجعة' : 'نجح';
      row.append(copy, badge);
      results.append(row);
    }
  }
  function updateStatus(message) {
    status.textContent = message;
  }
  function readReport() {
    return Object.freeze({
      release: RELEASE,
      phase: 'Stage 4 — Read-only migration planner and isolated synthetic rehearsal',
      sourceReadMode: 'readonly',
      actualRecordBodiesRead: false,
      sourceDatabaseMutated: false,
      sourceRecordsCopied: false,
      liveWritesEnabled: false,
      businessDataTouched: false,
      discovery: reportState.discovery,
      readOnlyPlan: reportState.plan,
      syntheticSqliteTrial: reportState.syntheticTrial
    });
  }
  function readStoredReport() {
    try { return JSON.parse(localStorage.getItem(REPORT_KEY) || 'null'); }
    catch (_) { return null; }
  }
  function restoreStoredReport() {
    const saved = readStoredReport();
    if (!saved || saved.release !== RELEASE) return false;
    reportState.discovery = saved.discovery || null;
    reportState.plan = saved.readOnlyPlan || null;
    reportState.syntheticTrial = saved.syntheticSqliteTrial || null;
    const rows = [];
    if (reportState.discovery) {
      rows.push({
        name: 'استعادة نتيجة اكتشاف قواعد البيانات', state: 'pass',
        detail: `تم استعادة نتيجة اكتشاف سابقة: ${reportState.discovery.candidateCount || 0} قاعدة. لم تتم إعادة فتح المصدر.`
      });
    }
    if (reportState.plan) {
      rows.push({
        name: 'استعادة جرد IndexedDB السابق',
        state: reportState.plan.decision === 'blocked' ? 'fail' : reportState.plan.decision === 'review-required' ? 'warn' : 'pass',
        detail: `تم استعادة تقرير القراءة فقط بتاريخ ${reportState.plan.generatedAt || 'غير معروف'}؛ لم يتم إعادة قراءة المصدر تلقائيًا.`
      });
    }
    if (reportState.syntheticTrial) {
      rows.push({
        name: 'استعادة التجربة الاصطناعية السابقة',
        state: reportState.syntheticTrial.status === 'passed' ? 'pass' : 'fail',
        detail: `حالة التجربة المحفوظة: ${reportState.syntheticTrial.status || 'غير معروفة'} · لا تعني إعادة تشغيل الاختبار.`
      });
    }
    if (rows.length) renderRows(rows);
    updateStatus(rows.length
      ? 'تم استعادة تقارير Stage 4 المحفوظة محليًا. النتائج المعروضة محفوظة من تشغيل سابق وليست فحصًا جديدًا.'
      : 'لم يتم العثور على تقرير Stage 4 سابق لهذا الإصدار.');
    return rows.length > 0;
  }
  function persistReport() {
    try { localStorage.setItem(REPORT_KEY, JSON.stringify(readReport())); } catch (_) {}
    emitReportChanged();
  }
  function indexedDbDatabaseList() {
    if (!window.indexedDB || typeof window.indexedDB.databases !== 'function') {
      const error = new Error('هذا المتصفح لا يوفر indexedDB.databases()؛ لم نحاول فتح قاعدة بالاسم حتى لا ننشئ قاعدة فارغة بالخطأ.');
      error.name = 'NotSupportedError';
      throw error;
    }
    return window.indexedDB.databases();
  }
  async function discoverDatabases() {
    discoverButton.disabled = true;
    planButton.disabled = true;
    updateStatus('جارٍ اكتشاف قواعد Bakry الموجودة دون فتحها أو تعديلها...');
    try {
      const list = await indexedDbDatabaseList();
      const candidates = (Array.isArray(list) ? list : [])
        .filter(item => item && typeof item.name === 'string' && APP_DATABASE_PATTERN.test(item.name))
        .sort((a, b) => a.name.localeCompare(b.name));
      const tenantCounter = { value: 0 };
      const normalized = candidates.map(item => {
        const isTenant = item.name.toLowerCase().startsWith('bakry_erp_local_tenant_');
        const ordinal = isTenant ? ++tenantCounter.value : 1;
        return { name: item.name, version: Number(item.version || 0), label: safeDatabaseLabel(item.name, ordinal) };
      });
      reportState.discovery = {
        supported: true,
        discoveredAt: new Date().toISOString(),
        candidateCount: normalized.length,
        databases: normalized.map(({ version, label }) => ({ version, label })),
        rawDatabaseNamesOmitted: true
      };
      select.replaceChildren();
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = normalized.length ? 'اختر قاعدة البيانات المحلية المراد فحصها' : 'لم يتم العثور على قاعدة Bakry محلية';
      select.append(placeholder);
      normalized.forEach(item => {
        const option = document.createElement('option');
        option.value = item.name;
        option.textContent = `${item.label} · إصدار ${item.version || 'غير معروف'}`;
        select.append(option);
      });
      select.disabled = normalized.length === 0;
      planButton.disabled = normalized.length === 0;
      const rows = normalized.map(item => ({
        name: item.label, state: 'pass', detail: `تم العثور على قاعدة موجودة مسبقًا · إصدار IndexedDB ${item.version || 'غير معروف'} · لم يتم فتحها أو قراءة سجلاتها بعد.`
      }));
      if (!rows.length) rows.push({ name: 'قواعد بيانات Bakry المحلية', state: 'warn', detail: 'لم يتم العثور على قاعدة مطابقة. لم يتم إنشاء أي قاعدة جديدة.' });
      renderRows(rows);
      updateStatus(normalized.length
        ? `تم العثور على ${normalized.length} قاعدة محلية محتملة. اختر القاعدة النشطة ثم شغّل الفحص للقراءة فقط.`
        : 'لم يتم العثور على قاعدة محلية مطابقة. لم يتم إنشاء قاعدة أو تعديل أي بيانات.');
      persistReport();
      return normalized;
    } catch (error) {
      reportState.discovery = { supported: false, error: error.message, databases: [], rawDatabaseNamesOmitted: true };
      renderRows([{ name: 'اكتشاف قواعد البيانات', state: 'fail', detail: error.message }]);
      updateStatus(error.message);
      persistReport();
      return [];
    } finally {
      discoverButton.disabled = false;
    }
  }
  async function openExistingDatabaseReadOnly(databaseName) {
    const currentList = await indexedDbDatabaseList();
    const existing = (currentList || []).some(item => item?.name === databaseName);
    if (!existing || !APP_DATABASE_PATTERN.test(databaseName)) {
      const error = new Error('قاعدة البيانات المحددة لم تعد موجودة أو ليست قاعدة Bakry معروفة. لم يتم فتح اسم جديد.');
      error.name = 'NotFoundError';
      throw error;
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let wasNewDatabase = false;
      const request = window.indexedDB.open(databaseName);
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { request.result?.close(); } catch (_) {}
        reject(new Error('انتهت مهلة فتح قاعدة البيانات الموجودة للقراءة فقط. لم يتم تنفيذ أي ترحيل.'));
      }, 15000);
      request.onupgradeneeded = () => {
        // Opening a deleted/raced database without a version would create it.
        // Abort the upgrade transaction so no empty database is persisted.
        wasNewDatabase = true;
        try { request.transaction.abort(); } catch (_) {}
      };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const error = wasNewDatabase
          ? Object.assign(new Error('اختفت قاعدة البيانات قبل فتحها؛ تم إلغاء الإنشاء التلقائي.'), { name: 'NotFoundError' })
          : (request.error || new Error('تعذر فتح قاعدة البيانات للقراءة فقط.'));
        reject(error);
      };
      request.onblocked = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('قاعدة البيانات تنتظر إغلاق اتصال آخر. أغلق التبويبات القديمة ثم أعد الفحص.'));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (settled) { try { db.close(); } catch (_) {} return; }
        if (wasNewDatabase) {
          settled = true;
          clearTimeout(timer);
          try { db.close(); } catch (_) {}
          reject(Object.assign(new Error('تم إلغاء محاولة فتح قاعدة غير موجودة دون إنشائها.'), { name: 'NotFoundError' }));
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(db);
      };
    });
  }
  function keyPathLabel(keyPath) {
    if (Array.isArray(keyPath)) return keyPath.map(String);
    return keyPath == null ? null : String(keyPath);
  }
  async function countStoresReadOnly(db) {
    const storeNames = Array.from(db.objectStoreNames || []).map(String);
    if (!storeNames.length) return { stores: [], totalOperationalRecords: 0, totalSystemRecords: 0, transactionMode: 'readonly' };
    const tx = db.transaction(storeNames, 'readonly');
    const stores = storeNames.map(name => {
      const objectStore = tx.objectStore(name);
      const detail = {
        name,
        count: null,
        keyPath: keyPathLabel(objectStore.keyPath),
        autoIncrement: Boolean(objectStore.autoIncrement),
        indexes: Array.from(objectStore.indexNames || []).map(String).sort(),
        ...classifyStore(name)
      };
      const countRequest = objectStore.count();
      countRequest.onsuccess = () => { detail.count = Number(countRequest.result || 0); };
      countRequest.onerror = () => { try { tx.abort(); } catch (_) {} };
      return detail;
    });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء معاملة القراءة فقط أثناء جرد الجداول.'));
      tx.onerror = () => reject(tx.error || new Error('تعذر جرد الجداول للقراءة فقط.'));
    });
    const operational = stores.filter(item => item.category === 'operational').reduce((sum, item) => sum + item.count, 0);
    const system = stores.filter(item => item.category !== 'operational').reduce((sum, item) => sum + item.count, 0);
    return { stores, totalOperationalRecords: operational, totalSystemRecords: system, transactionMode: 'readonly' };
  }
  async function runReadOnlyPlan() {
    const databaseName = String(select.value || '');
    if (!databaseName) { updateStatus('اختر قاعدة بيانات محلية موجودة أولًا.'); return; }
    planButton.disabled = true;
    discoverButton.disabled = true;
    updateStatus('جارٍ فحص أسماء الجداول والفهارس وعدد السجلات فقط. لن نقرأ محتوى أي سجل...');
    let db = null;
    try {
      db = await openExistingDatabaseReadOnly(databaseName);
      const inventory = await countStoresReadOnly(db);
      const label = safeDatabaseLabel(databaseName, 1);
      const mappings = inventory.stores.map(store => ({
        store: store.name, count: store.count, category: store.category,
        target: store.target, policy: store.policy
      }));
      const unmapped = inventory.stores.filter(item => item.category === 'unknown').map(item => item.name);
      const absentOperationalStores = OPERATIONAL_STORES.filter(name => !inventory.stores.some(item => item.name === name));
      const plan = {
        generatedAt: new Date().toISOString(),
        sourceDatabaseLabel: label,
        sourceDatabaseVersion: Number(db.version || 0),
        storeCount: inventory.stores.length,
        stores: mappings,
        schema: inventory.stores.map(item => ({ name: item.name, keyPath: item.keyPath, autoIncrement: item.autoIncrement, indexes: item.indexes })),
        totalOperationalRecords: inventory.totalOperationalRecords,
        totalSystemRecords: inventory.totalSystemRecords,
        absentOperationalStores,
        unmappedStores: unmapped,
        transactionMode: 'readonly',
        recordBodiesRead: false,
        sourceDatabaseMutated: false,
        sqliteOpened: false,
        recordsCopied: false,
        liveWritesEnabled: false,
        businessDataTouched: false,
        decision: unmapped.length || absentOperationalStores.length ? 'review-required' : 'ready-for-stage-5-shadow-verification',
        decisionNote: 'هذه خريطة جاهزية أولية من العدّ وبنية الجداول فقط؛ لا تثبت تكافؤ محتوى السجلات ولا تسمح بترحيلها.'
      };
      reportState.plan = plan;
      const rows = inventory.stores.map(item => ({
        name: item.name,
        state: item.category === 'unknown' ? 'warn' : 'pass',
        detail: `${item.count} سجل · ${item.target || 'لا يوجد هدف تلقائي'} · ${item.policy}`
      }));
      rows.unshift({ name: 'وضع القراءة', state: 'pass', detail: 'تم استخدام معاملة IndexedDB readonly واستدعاء count() فقط؛ لم تتم قراءة قيم السجلات أو تعديل المصدر.' });
      rows.push({ name: 'إجمالي السجلات التشغيلية', state: 'pass', detail: `${inventory.totalOperationalRecords} سجل عبر المخازن التشغيلية المعروفة.` });
      rows.push({ name: 'قرار المرحلة', state: plan.decision === 'review-required' ? 'warn' : 'pass', detail: plan.decisionNote });
      renderRows(rows);
      updateStatus(plan.decision === 'review-required'
        ? 'اكتمل الجرد، لكن توجد جداول ناقصة أو غير معروفة وتحتاج مراجعة قبل Shadow Verification.'
        : 'اكتمل Migration Planner للقراءة فقط. لم يتم نسخ أي سجل أو فتح قاعدة SQLite لهذا الفحص.');
      persistReport();
      return plan;
    } catch (error) {
      reportState.plan = {
        generatedAt: new Date().toISOString(), error: error.message,
        transactionMode: 'readonly', recordBodiesRead: false, sourceDatabaseMutated: false,
        sqliteOpened: false, recordsCopied: false, liveWritesEnabled: false, businessDataTouched: false,
        decision: 'blocked'
      };
      renderRows([{ name: 'فشل Migration Planner', state: 'fail', detail: error.message }]);
      updateStatus(`توقف الفحص دون تعديل قاعدة البيانات: ${error.message}`);
      persistReport();
      return reportState.plan;
    } finally {
      try { db?.close(); } catch (_) {}
      planButton.disabled = false;
      discoverButton.disabled = false;
    }
  }
  function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  async function runSyntheticTrial() {
    if (!window.BakrySQLiteBridge) { updateStatus('جسر SQLite غير محمل؛ أعد تحميل صفحة الاختبار.'); return; }
    trialButton.disabled = true;
    discoverButton.disabled = true;
    planButton.disabled = true;
    updateStatus('جارٍ تشغيل تجربة اصطناعية في ملف SQLite منفصل. لا تتم قراءة سجلات المعرض...');
    let opened = false;
    let connectedHere = false;
    try {
      await window.BakrySQLiteBridge.connect();
      connectedHere = true;
      const hello = await window.BakrySQLiteBridge.request('hello');
      if (hello.liveWritesEnabled !== false || !window.BakrySQLiteBridge.status().originLockHeld) {
        throw new Error('تعذر تأكيد قفل OPFS أو وضع حماية الكتابة قبل التجربة الاصطناعية.');
      }
      const open = await window.BakrySQLiteBridge.openDatabase(PROBE_DATABASE);
      opened = true;
      if (!open.opened || open.liveWritesEnabled !== false) throw new Error('لم يتم فتح قاعدة التجربة المعزولة في وضع الحماية المتوقع.');
      const synthetic = [
        { store: 'customers', method: 'put', value: { id: 990640001, name: 'BAKRY STAGE4 SYNTHETIC CUSTOMER', phone: '0000000000', _stage4Probe: 'V9.3.64' } },
        { store: 'sales', method: 'put', value: { id: 990640002, customerId: 990640001, total: 1000, downPayment: 100, remaining: 900, note: 'سجل تجريبي فقط', _stage4Probe: 'V9.3.64' } },
        { store: 'installments', method: 'put', value: { id: 990640003, saleId: 990640002, amount: 300, status: 'pending', dueDate: '2026-12-05', extra: { source: 'synthetic-stage4' }, _stage4Probe: 'V9.3.64' } }
      ];
      await window.BakrySQLiteBridge.request('database-execute', { databaseName: PROBE_DATABASE, operations: synthetic });
      const reads = await window.BakrySQLiteBridge.request('database-execute', {
        databaseName: PROBE_DATABASE,
        operations: [
          { store: 'customers', method: 'get', key: 990640001 },
          { store: 'sales', method: 'get', key: 990640002 },
          { store: 'installments', method: 'get', key: 990640003 },
          { store: 'installments', method: 'getAllByIndex', indexName: 'bySaleId', query: 990640002 }
        ]
      });
      const expected = synthetic.map(item => item.value);
      const readBack = [reads[0], reads[1], reads[2]];
      const rowRoundTrip = expected.every((row, index) => sameJson(row, readBack[index]));
      const indexRoundTrip = Array.isArray(reads[3]) && reads[3].length === 1 && reads[3][0]?.id === 990640003;
      const integrity = await window.BakrySQLiteBridge.request('database-integrity-check', { databaseName: PROBE_DATABASE });
      const passed = rowRoundTrip && indexRoundTrip && integrity.passed === true;
      reportState.syntheticTrial = {
        testedAt: new Date().toISOString(),
        targetDatabase: PROBE_DATABASE,
        status: passed ? 'passed' : 'failed',
        syntheticRowsWritten: 3,
        syntheticRowsReadBack: readBack.filter(Boolean).length,
        nestedPayloadPreserved: sameJson(expected[2], readBack[2]),
        indexedLookupPreserved: indexRoundTrip,
        integrityCheck: integrity.integrityCheck,
        sourceIndexedDbRead: false,
        sourceIndexedDbWritten: false,
        businessDataTouched: false,
        liveWritesEnabled: false,
        cloudSyncUsed: false,
        note: 'التجربة كتبت سجلات ثابتة اصطناعية في ملف OPFS مستقل؛ لم تستخدم أي سجل حقيقي من IndexedDB.'
      };
      renderRows([
        { name: 'إنشاء/فتح قاعدة Stage 4 المعزولة', state: open.opened ? 'pass' : 'fail', detail: `${PROBE_DATABASE} · IndexedDB لم يُقرأ.` },
        { name: 'كتابة وقراءة 3 سجلات اصطناعية', state: rowRoundTrip ? 'pass' : 'fail', detail: `${reportState.syntheticTrial.syntheticRowsReadBack}/3 سجلات طابقت القيم الاصطناعية.` },
        { name: 'الحفاظ على الحقول المتداخلة والفهرس', state: indexRoundTrip && reportState.syntheticTrial.nestedPayloadPreserved ? 'pass' : 'fail', detail: 'فحص سجل الأقساط عبر الفهرس bySaleId والحمولة المتداخلة.' },
        { name: 'SQLite Integrity Check', state: integrity.passed ? 'pass' : 'fail', detail: `PRAGMA integrity_check: ${integrity.integrityCheck}` },
        { name: 'حماية قاعدة المعرض', state: 'pass', detail: 'لا قراءة لمحتوى IndexedDB ولا كتابة فيه ولا لمس بيانات المعرض.' }
      ]);
      updateStatus(passed
        ? 'نجحت التجربة الاصطناعية المعزولة. هذا يثبت مسار الكتابة/القراءة في SQLite فقط، ولا يعني ترحيل بيانات المعرض.'
        : 'التجربة الاصطناعية لم تجتز كل التحققات. راجع النتائج والتقرير.');
      persistReport();
      return reportState.syntheticTrial;
    } catch (error) {
      reportState.syntheticTrial = {
        testedAt: new Date().toISOString(), status: 'failed', error: error.message,
        targetDatabase: PROBE_DATABASE, sourceIndexedDbRead: false, sourceIndexedDbWritten: false,
        businessDataTouched: false, liveWritesEnabled: false, cloudSyncUsed: false
      };
      renderRows([{ name: 'التجربة الاصطناعية المعزولة', state: 'fail', detail: error.message }]);
      updateStatus(`توقفت التجربة دون لمس قاعدة المعرض: ${error.message}`);
      persistReport();
      return reportState.syntheticTrial;
    } finally {
      if (opened) {
        try { await window.BakrySQLiteBridge.closeDatabase(PROBE_DATABASE); } catch (_) {}
      }
      if (connectedHere) await window.BakrySQLiteBridge.close();
      trialButton.disabled = false;
      discoverButton.disabled = false;
      planButton.disabled = !select.value;
    }
  }

  discoverButton.addEventListener('click', discoverDatabases);
  planButton.addEventListener('click', runReadOnlyPlan);
  trialButton.addEventListener('click', runSyntheticTrial);
  window.BakrySQLiteMigrationPlanner = Object.freeze({
    release: RELEASE,
    readReport,
    readStoredReport,
    restoreStoredReport,
    discoverDatabases,
    runReadOnlyPlan,
    runSyntheticTrial,
    internals: Object.freeze({ safeDatabaseLabel, classifyStore, APP_DATABASE_PATTERN, OPERATIONAL_STORES, PROBE_DATABASE })
  });
  restoreStoredReport();
  if (!reportState.discovery && !reportState.plan && !reportState.syntheticTrial) renderRows([]);
})();
