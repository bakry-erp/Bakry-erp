/* Bakry ERP V9.3.78 — Stage 5C readonly orphan diagnosis + measurable progress. */
(() => {
  'use strict';

  const RELEASE = window.BakryAppRelease?.version || 'إصدار غير معروف';
  const REPORT_KEY = 'bakry_erp_stage5c_legacy_audit_v1';
  const $ = id => document.getElementById(id);
  const runButton = $('stage5c-run');
  const exportButton = $('stage5c-export');
  const status = $('stage5c-status');
  const output = $('stage5c-output');
  let currentReport = null;
  const progressBar = $('stage5c-progress-bar');
  const progressLabel = $('stage5c-progress-label');
  const progressPercent = $('stage5c-progress-percent');
  const progressDetail = $('stage5c-progress-detail');
  const progressElapsed = $('stage5c-progress-elapsed');
  const progressPanel = document.querySelector('.stage5c-progress');
  let progressStartedAt = 0;
  let progressLastChangedAt = 0;
  let progressValue = 0;
  let activeStage = 'لم يبدأ الفحص بعد';
  let progressWatchdog = null;

  const elapsedLabel = milliseconds => {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    return `الوقت: ${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  };
  function updateProgress(percent, label, detail = '') {
    const next = Math.max(progressValue, Math.min(100, Number(percent) || 0));
    const changed = next > progressValue || label !== activeStage;
    progressValue = next;
    activeStage = label || activeStage;
    if (changed) progressLastChangedAt = Date.now();
    if (progressBar) progressBar.value = progressValue;
    if (progressPercent) progressPercent.textContent = `${Math.round(progressValue)}%`;
    if (progressLabel) progressLabel.textContent = activeStage;
    if (progressDetail && detail) progressDetail.textContent = detail;
    if (progressPanel) {
      progressPanel.classList.toggle('is-running', Boolean(progressStartedAt) && progressValue < 100);
      progressPanel.classList.toggle('is-failed', false);
      progressPanel.classList.toggle('is-complete', progressValue >= 100);
    }
  }
  function startProgressWatchdog() {
    progressStartedAt = Date.now();
    progressLastChangedAt = progressStartedAt;
    progressValue = 0;
    if (progressWatchdog) clearInterval(progressWatchdog);
    progressWatchdog = setInterval(() => {
      const now = Date.now();
      const idleSeconds = Math.floor((now - progressLastChangedAt) / 1000);
      if (progressElapsed) progressElapsed.textContent = elapsedLabel(now - progressStartedAt);
      if (idleSeconds >= 120 && progressDetail) {
        progressDetail.textContent = `لم يصل تحديث تقدم منذ ${idleSeconds} ثانية أثناء «${activeStage}». قد تكون العملية معلّقة؛ لا تضغط مرة أخرى ولا تمسح بيانات المتصفح.`;
      } else if (idleSeconds >= 45 && progressDetail) {
        progressDetail.textContent = `العملية ما زالت في «${activeStage}» ولم تسجل دفعة جديدة منذ ${idleSeconds} ثانية. جارٍ الانتظار دون تنفيذ كتابة على البيانات.`;
      }
    }, 1000);
  }
  function stopProgressWatchdog() {
    if (progressWatchdog) clearInterval(progressWatchdog);
    progressWatchdog = null;
    if (progressElapsed && progressStartedAt) progressElapsed.textContent = elapsedLabel(Date.now() - progressStartedAt);
  }


  const cleanKey = value => {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'string') return value.trim() || null;
    return null;
  };
  const normSerial = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, '').toLocaleLowerCase('en');

  function setStatus(message) { if (status) status.textContent = message; }
  function render(report) {
    if (!output) return;
    const orphans = report?.orphanCases || [];
    const duplicateChassis = report?.legacyDataAudit?.duplicateChassisGroups || [];
    const duplicateMotor = report?.legacyDataAudit?.duplicateMotorGroups || [];
    const multiSales = report?.legacyDataAudit?.customersWithMultipleSales || [];
    output.textContent = [
      `Stage 5C · ${report?.testedAt || ''}`,
      `حالات العلاقات: ${orphans.length}`,
      ...orphans.map((item, index) => `${index + 1}) ${item.sourceStore}.${item.sourceField} → ${item.targetStore} | سجل المصدر ${item.sourceRecordKey} | المرجع ${String(item.referenceValue)} (${item.referenceValueType}) | ${item.classification} | القرار: مراجعة يدوية، دون إصلاح.`),
      '', `تكرار الشاسيه: ${duplicateChassis.length} مجموعة.`,
      `تكرار الموتور: ${duplicateMotor.length} مجموعة.`,
      `عملاء لديهم أكثر من عملية بيع: ${multiSales.length} عميل. (هذا ليس تكرارًا بحد ذاته).`,
      `عملاء دون مبيعات حالية: ${report?.legacyDataAudit?.customersWithoutSalesCount || 0}؛ منهم ${report?.legacyDataAudit?.customersWithoutSalesWithoutOtherReferencesCount || 0} بلا روابط تشغيلية أخرى (مرشح مراجعة، وليس حذفًا تلقائيًا).`,
      '', 'سياسة الاستيراد: هوية الفاتورة/السجل هي أساس منع إعادة الاستيراد؛ تشابه العميل أو الشاسيه أو الموتور لا يثبت وحده أن البيع مكرر.',
      '', `قرار التدقيق: ${report?.decision || 'غير محدد'} — ${report?.decisionReason || ''}`,
      '', 'تنبيه: التقرير قراءة فقط. لم تُكتب أو تُحذف أو تُصلح أي بيانات من IndexedDB.'
    ].join('\n');
  }

  function verifyPlannedCounts(db, plan, report5, onProgress = () => {}) {
    const expected = new Map((plan.stores || []).map(item => [String(item.store), Number(item.count)]));
    const expected5 = new Map((report5.stores || []).map(item => [String(item.storeName), Number(item.recordCount)]));
    const stores = [...expected.keys()];
    return new Promise((resolve, reject) => {
      let tx;
      const counts = {};
      try { tx = db.transaction(stores, 'readonly'); }
      catch (error) { reject(error); return; }
      let completed = 0;
      for (const name of stores) {
        const request = tx.objectStore(name).count();
        request.onsuccess = () => { counts[name] = Number(request.result || 0); completed += 1; onProgress(completed, stores.length, name); };
        request.onerror = () => reject(request.error || new Error(`تعذر التحقق من عدد سجلات ${name}.`));
      }
      tx.oncomplete = () => {
        const differences = stores.filter(name => counts[name] !== expected.get(name) || (expected5.has(name) && counts[name] !== expected5.get(name)));
        if (differences.length) reject(new Error(`تغيرت أعداد مخازن المصدر منذ Stage 4/5B: ${differences.join('، ')}. أوقفنا Stage 5C حتى لا نقرأ مواضع قديمة.`));
        else resolve(counts);
      };
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('فشل التحقق من أعداد المصدر.'));
    });
  }

  function projectLegacyRow(storeName, value) {
    const row = value && typeof value === 'object' ? value : {};
    if (storeName === 'units') return { productId: row.productId ?? null, supplierId: row.supplierId ?? null, chassis: row.chassis ?? '', motor: row.motor ?? '', status: row.status ?? '' };
    if (storeName === 'sales') return { unitId: row.unitId ?? null, customerId: row.customerId ?? null, invoiceNo: String(row.invoiceNo || '') };
    if (storeName === 'customers') return {};
    if (storeName === 'installments' || storeName === 'collection_notes' || storeName === 'transactions' || storeName === 'guarantors') {
      return { customerId: row.customerId ?? null, saleId: row.saleId ?? null };
    }
    return {};
  }

  function readAllRows(db, storeName, onProgress = () => {}) {
    return new Promise((resolve, reject) => {
      let tx;
      const rows = [];
      let scanned = 0;
      try { tx = db.transaction([storeName], 'readonly'); }
      catch (error) { reject(error); return; }
      const request = tx.objectStore(storeName).openCursor();
      request.onerror = () => reject(request.error || new Error(`تعذرت قراءة ${storeName} بوضع readonly.`));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        rows.push({ key: cursor.primaryKey, value: projectLegacyRow(storeName, cursor.value) });
        scanned += 1;
        if (scanned === 1 || scanned % 64 === 0) onProgress(scanned);
        cursor.continue();
      };
      tx.oncomplete = () => { onProgress(scanned, true); resolve(rows); };
      tx.onerror = tx.onabort = () => reject(tx.error || new Error(`انتهت معاملة القراءة ${storeName} بخطأ.`));
    });
  }

  function scanReferenceIds(db, storeName, field, onProgress = () => {}) {
    return new Promise((resolve, reject) => {
      let tx;
      const ids = new Set();
      let scanned = 0;
      try { tx = db.transaction([storeName], 'readonly'); }
      catch (error) { reject(error); return; }
      const request = tx.objectStore(storeName).openCursor();
      request.onerror = () => reject(request.error || new Error(`تعذرت قراءة روابط ${storeName} بوضع readonly.`));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const value = cursor.value?.[field];
        if (value !== null && value !== undefined && value !== '') ids.add(String(value));
        scanned += 1;
        if (scanned === 1 || scanned % 64 === 0) onProgress(scanned);
        cursor.continue();
      };
      tx.oncomplete = () => { onProgress(scanned, true); resolve(ids); };
      tx.onerror = tx.onabort = () => reject(tx.error || new Error(`فشل فحص روابط ${storeName}.`));
    });
  }

  // Read only the selected orphan rows in full, transiently, so Stage 5B's
  // persisted record HMAC can prove the row itself has not changed. Raw rows
  // are never copied into the Stage 5C report or localStorage.
  function readByOrdinals(db, storeName, ordinals, onProgress = () => {}) {
    const wanted = new Set(ordinals.map(Number));
    const found = new Map();
    if (!wanted.size) return Promise.resolve(found);
    const maxOrdinal = Math.max(...wanted);
    return new Promise((resolve, reject) => {
      let tx;
      let ordinal = 0;
      try { tx = db.transaction([storeName], 'readonly'); }
      catch (error) { reject(error); return; }
      const request = tx.objectStore(storeName).openCursor();
      request.onerror = () => reject(request.error || new Error(`تعذرت قراءة مواضع ${storeName}.`));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        ordinal += 1;
        if (wanted.has(ordinal)) found.set(ordinal, { key: cursor.primaryKey, rawValue: cursor.value, value: projectLegacyRow(storeName, cursor.value) });
        if (ordinal === 1 || ordinal % 64 === 0 || ordinal === maxOrdinal) onProgress(ordinal, maxOrdinal, found.size, wanted.size);
        if (ordinal < maxOrdinal && found.size < wanted.size) cursor.continue();
      };
      tx.oncomplete = () => {
        const missing = [...wanted].filter(value => !found.has(value));
        if (missing.length) reject(new Error(`تغير ترتيب/عدد سجلات ${storeName} منذ Stage 5B؛ المواضع غير المتاحة: ${missing.join(', ')}. أوقفنا التصنيف.`));
        else resolve(found);
      };
      tx.onerror = tx.onabort = () => reject(tx.error || new Error(`فشلت قراءة مواضع ${storeName}.`));
    });
  }

  async function readTargetKeyRoot(db, storeName, stage5Internals, cryptoKey, onProgress = () => {}) {
    let root = stage5Internals.ZERO_HASH;
    let cursor = null;
    let scanned = 0;
    while (true) {
      const page = await stage5Internals.readStoreBatch(db, storeName, cursor, 256, true);
      if (!page.items.length) break;
      for (const item of page.items) {
        root = await stage5Internals.chain(cryptoKey, root, [stage5Internals.keyToken(item.key)]);
        scanned += 1;
      }
      onProgress(scanned, page.total ?? null);
      cursor = page.nextCursor;
      if (page.items.length < 256) break;
    }
    return root;
  }

  function readKeyCandidates(db, storeName, key) {
    const candidates = [];
    const variants = [{ value: key, type: typeof key, exact: true }];
    if (typeof key === 'number') variants.push({ value: String(key), type: 'string', exact: false });
    else if (typeof key === 'string' && key.trim() !== '' && Number.isFinite(Number(key))) variants.push({ value: Number(key), type: 'number', exact: false });
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction([storeName], 'readonly'); }
      catch (error) { reject(error); return; }
      const store = tx.objectStore(storeName);
      let pending = variants.length;
      for (const variant of variants) {
        let request;
        try { request = store.get(variant.value); }
        catch (_) { candidates.push({ keyType: variant.type, exact: variant.exact, exists: false }); if (--pending === 0) resolve(candidates); continue; }
        request.onsuccess = () => {
          candidates.push({ keyType: variant.type, exact: variant.exact, exists: request.result !== undefined });
          pending -= 1;
          if (!pending) resolve(candidates);
        };
        request.onerror = () => reject(request.error || new Error(`تعذر فحص مفتاح مرجعي في ${storeName}.`));
      }
      tx.onerror = tx.onabort = () => reject(tx.error || new Error(`فشل فحص مفاتيح ${storeName}.`));
    });
  }

  function groupDuplicates(rows, field) {
    const groups = new Map();
    for (const row of rows) {
      const token = normSerial(row.value?.[field]);
      if (!token) continue;
      const list = groups.get(token) || [];
      list.push({ id: row.key, status: row.value?.status || '' });
      groups.set(token, list);
    }
    return [...groups.values()].filter(items => items.length > 1).map(items => ({
      count: items.length,
      unitIds: items.slice(0, 20).map(item => item.id),
      statuses: items.slice(0, 20).map(item => item.status)
    }));
  }

  async function run() {
    if (runButton?.disabled) return;
    runButton.disabled = true;
    if (exportButton) exportButton.disabled = true;
    startProgressWatchdog();
    setStatus('بدأ تدقيق Stage 5C للقراءة فقط.');
    updateProgress(1, 'التحقق من ملفات الفحص', 'فحص تحميل Stage 4 وStage 5B وSQLite Bridge.');
    try {
      const stage5 = window.BakrySQLiteShadowVerification;
      const stage4 = window.BakrySQLiteMigrationPlanner;
      if (!window.BakryAppRelease?.version) throw new Error('ملف مصدر رقم الإصدار المركزي غير محمل. حدّث الصفحة من رابط GitHub Pages ثم أعد المحاولة.');
      if (!stage5 || !stage4?.readStoredReport) throw new Error('ملفات الفحص السابقة غير محملة. حدّث الصفحة من رابط GitHub Pages ثم أعد المحاولة.');
      if (typeof stage5.readCheckpoint !== 'function' || !stage5.internals?.resolveFromStage4 || !window.BakrySQLiteBridge?.request) {
        throw new Error('واجهات التحقق المطلوبة غير مكتملة أو نسخة قديمة من أحد ملفات SQLite ما زالت محملة.');
      }

      updateProgress(4, 'التحقق من تقرير Stage 4', 'قراءة خطة المصدر المحفوظة دون فتح قاعدة بيانات بديلة.');
      const report5 = stage5.readStoredReport();
      const report4 = stage4.readStoredReport();
      if (!report5?.reportComplete || report5.release !== 'V9.3.68' || report5.sourceRevalidationPassed !== true || report5.recordFingerprintsMatched !== true || report5.integrityCheck !== 'ok') {
        throw new Error('تقرير Stage 5B غير مكتمل أو لا يطابق المصدر والبصمات وSQLite Integrity. شغّل Stage 5B مرة واحدة بعد نشر V9.3.70 أو إصدار أحدث متضمنًا إصلاح نقطة الاستكمال.');
      }
      const plan = report4?.readOnlyPlan;
      if (!plan?.sourceDatabaseLabel || !Number.isFinite(Number(plan.sourceDatabaseVersion))) {
        throw new Error('تقرير Stage 4 المحفوظ لا يحتوي خطة قراءة فقط كافية لتحديد قاعدة المصدر بأمان.');
      }

      updateProgress(8, 'التحقق من نقطة استكمال Stage 5B', 'قراءة نقطة الاستكمال المطابقة لرقم تشغيل Stage 5B.');
      const checkpoint = await stage5.readCheckpoint();
      if (!checkpoint?.cryptoKey || checkpoint.runId !== report5.runId) {
        throw new Error('نقطة استكمال Stage 5B المطابقة غير موجودة أو لا تطابق التقرير. شغّل Stage 5B مرة واحدة من نفس Brave وملف التعريف ثم أعد Stage 5C.');
      }

      updateProgress(13, 'تحديد قاعدة Brave المطابقة', 'مطابقة اسم المصدر وبصمته وإصدار IndexedDB مع خطة Stage 4.');
      const source = await stage5.internals.resolveFromStage4(plan, checkpoint.cryptoKey, checkpoint.sourceNameHmac);
      updateProgress(17, 'فتح قاعدة Brave للقراءة فقط', 'سيتم فتح قاعدة المصدر الموجودة فقط؛ لن يتم إنشاء قاعدة بديلة أو تعديل بياناتها.');
      const db = await stage5.internals.openExistingSource(source.name);
      try {
        updateProgress(21, 'إعادة إثبات هوية قاعدة المصدر', 'مراجعة المخطط وأعداد السجلات وتوقيع نقطة الاستكمال.');
        const currentMeta = await stage5.internals.inspectSource(db);
        stage5.internals.comparePlan(currentMeta, plan);
        if (!(await stage5.internals.validateCheckpoint(checkpoint, plan, currentMeta, source))) {
          throw new Error('تغيرت هوية المصدر أو مخططه أو أعداده منذ Stage 5B؛ أوقفنا التصنيف حتى إعادة الفحص.');
        }

        updateProgress(24, 'مطابقة أعداد الجداول', 'قراءة عدد السجلات في كل مخزن ومقارنته بتقريري Stage 4 وStage 5B.');
        const verifiedCounts = await verifyPlannedCounts(db, plan, report5, (done, total, name) => {
          updateProgress(24 + (done / Math.max(1, total)) * 5, 'مطابقة أعداد الجداول', `تم التحقق من ${done} من ${total} مخزنًا؛ آخر مخزن: ${name}.`);
        });

        // Recalculate target primary-key roots to detect insert/delete/key changes after Stage 5B.
        const summaryByStore = new Map((report5.stores || []).map(item => [String(item.storeName), item]));
        const targetKeyChecks = {};
        const targetStores = ['products', 'suppliers', 'sales'];
        for (let index = 0; index < targetStores.length; index += 1) {
          const storeName = targetStores[index];
          const expected = summaryByStore.get(storeName)?.keyIndexHmac;
          if (!expected) throw new Error(`بصمة مفاتيح Stage 5B غير موجودة للمخزن ${storeName}.`);
          const expectedCount = Number(summaryByStore.get(storeName)?.recordCount || 0);
          const actual = await readTargetKeyRoot(db, storeName, stage5.internals, checkpoint.cryptoKey, (scanned) => {
            const base = 30 + index * 5;
            const fraction = expectedCount ? Math.min(1, scanned / expectedCount) : 1;
            updateProgress(base + fraction * 5, `فحص مفاتيح مخزن ${storeName}`, `تمت قراءة ${scanned.toLocaleString('en-US')} من ${expectedCount.toLocaleString('en-US')} مفتاحًا.`);
          });
          if (actual !== expected) throw new Error(`تغيرت مفاتيح المخزن ${storeName} بعد Stage 5B؛ لا يجوز حسم علاقة قديمة على مصدر متغير.`);
          targetKeyChecks[storeName] = 'matched';
        }

        const diagnostics = Array.isArray(report5.relationshipDiagnostics) ? report5.relationshipDiagnostics : [];
        const grouped = new Map();
        for (const item of diagnostics) {
          const list = grouped.get(item.sourceStore) || [];
          list.push(Number(item.sourceRecordOrdinal));
          grouped.set(item.sourceStore, list);
        }
        const sourceRows = new Map();
        const groups = [...grouped.entries()];
        for (let index = 0; index < groups.length; index += 1) {
          const [store, ordinals] = groups[index];
          const uniqueOrdinals = [...new Set(ordinals)];
          const maxOrdinal = Math.max(...uniqueOrdinals);
          const found = await readByOrdinals(db, store, uniqueOrdinals, (ordinal, maximum, foundCount, wantedCount) => {
            const base = 45 + (index / Math.max(1, groups.length)) * 10;
            const fraction = maximum ? ordinal / maximum : 1;
            updateProgress(base + fraction * (10 / Math.max(1, groups.length)), `قراءة مواضع العلاقات في ${store}`, `موضع ${ordinal.toLocaleString('en-US')} من ${maximum.toLocaleString('en-US')} · تم العثور على ${foundCount} من ${wantedCount} سجلًا مطلوبًا.`);
          });
          sourceRows.set(store, found);
        }

        const orphanCases = [];
        for (let index = 0; index < diagnostics.length; index += 1) {
          const diagnostic = diagnostics[index];
          const sourceRow = sourceRows.get(diagnostic.sourceStore)?.get(Number(diagnostic.sourceRecordOrdinal));
          if (!sourceRow) throw new Error(`تعذر العثور على سجل ${diagnostic.sourceStore} عند الموضع ${diagnostic.sourceRecordOrdinal}.`);
          const sqlitePage = await window.BakrySQLiteBridge.request('stage5b-shadow-readback-page', {
            databaseName: stage5.SHADOW_DATABASE, runId: report5.runId, storeName: diagnostic.sourceStore,
            offset: Number(diagnostic.sourceRecordOrdinal) - 1, limit: 1
          });
          const shadowRecord = sqlitePage?.rows?.[0];
          if (!shadowRecord || Number(shadowRecord.ordinal) !== Number(diagnostic.sourceRecordOrdinal)) throw new Error(`تعذر قراءة بصمة SQLite الأصلية للسجل ${diagnostic.sourceStore} عند الموضع ${diagnostic.sourceRecordOrdinal}.`);
          const sourceKeyHmac = await stage5.internals.hmac(checkpoint.cryptoKey, stage5.internals.keyToken(sourceRow.key));
          if (sourceKeyHmac !== shadowRecord.recordKeyHmac || sourceKeyHmac.slice(0, 16) !== diagnostic.sourceRecordKeyFingerprint) throw new Error(`تغير مفتاح السجل ${diagnostic.sourceStore} عند الموضع ${diagnostic.sourceRecordOrdinal} منذ Stage 5B.`);
          const sourceRecordHmac = await stage5.internals.hmac(checkpoint.cryptoKey, stage5.internals.canonicalize(sourceRow.rawValue));
          if (sourceRecordHmac !== shadowRecord.recordHmac) throw new Error(`تغير محتوى السجل ${diagnostic.sourceStore} عند الموضع ${diagnostic.sourceRecordOrdinal} منذ Stage 5B؛ أوقفنا تصنيف الحالة.`);
          const referenceValue = sourceRow.value?.[diagnostic.sourceField];
          if (typeof referenceValue !== diagnostic.referenceValueType) throw new Error(`تغير نوع المرجع في ${diagnostic.sourceStore}.${diagnostic.sourceField} منذ Stage 5B؛ أوقفنا التصنيف.`);
          const candidates = await readKeyCandidates(db, diagnostic.targetStore, referenceValue);
          const exactExists = candidates.some(item => item.exact && item.exists);
          const alternateExists = candidates.some(item => !item.exact && item.exists);
          const classification = exactExists ? 'resolved-after-rescan' : alternateExists ? 'possible-key-type-mismatch' : 'confirmed-dangling-reference';
          orphanCases.push({
            sourceStore: diagnostic.sourceStore, sourceField: diagnostic.sourceField, targetStore: diagnostic.targetStore,
            sourceRecordOrdinal: diagnostic.sourceRecordOrdinal, sourceRecordKey: sourceRow.key,
            sourceRecordKeyFingerprint: diagnostic.sourceRecordKeyFingerprint,
            referenceValue: referenceValue ?? null, referenceValueType: typeof referenceValue,
            classification, targetKeyCandidates: candidates
          });
          updateProgress(56 + ((index + 1) / Math.max(1, diagnostics.length)) * 17, 'تصنيف العلاقات العشر', `تم التحقق من ${index + 1} من ${diagnostics.length} حالة علاقة؛ لا يتم إجراء أي إصلاح.`);
        }

        const expectedCountByStore = new Map((plan.stores || []).map(item => [String(item.store), Number(item.count || 0)]));
        const legacyStores = [
          ['units', 'rows'], ['sales', 'rows'], ['customers', 'rows'],
          ['installments', 'customerId'], ['collection_notes', 'customerId'],
          ['transactions', 'customerId'], ['guarantors', 'customerId']
        ];
        const scanTotals = legacyStores.reduce((sum, [store]) => sum + (expectedCountByStore.get(store) || 0), 0);
        let scanProcessed = 0;
        const scanProgressByStore = new Map();
        const onStoreScan = (scanned, _done, storeName) => {
          const planned = expectedCountByStore.get(storeName) || 0;
          // Each callback reports a cumulative count for its own store. The map avoids double counting.
          scanProgressByStore.set(storeName, scanned);
          scanProcessed = [...scanProgressByStore.values()].reduce((sum, value) => sum + value, 0);
          const fraction = scanTotals ? Math.min(1, scanProcessed / scanTotals) : 1;
          updateProgress(74 + fraction * 18, `جرد السجلات والعلاقات التشغيلية`, `تم فحص ${scanProcessed.toLocaleString('en-US')} من ${scanTotals.toLocaleString('en-US')} سجلًا/مرجعًا. آخر مخزن: ${storeName} (${Math.min(scanned, planned).toLocaleString('en-US')} من ${planned.toLocaleString('en-US')}).`);
        };
        const [unitRows, saleRows, customerRows, installmentCustomerIds, noteCustomerIds, transactionCustomerIds, guarantorCustomerIds] = await Promise.all([
          readAllRows(db, 'units', (count, done) => onStoreScan(count, done, 'units')),
          readAllRows(db, 'sales', (count, done) => onStoreScan(count, done, 'sales')),
          readAllRows(db, 'customers', (count, done) => onStoreScan(count, done, 'customers')),
          scanReferenceIds(db, 'installments', 'customerId', (count, done) => onStoreScan(count, done, 'installments')),
          scanReferenceIds(db, 'collection_notes', 'customerId', (count, done) => onStoreScan(count, done, 'collection_notes')),
          scanReferenceIds(db, 'transactions', 'customerId', (count, done) => onStoreScan(count, done, 'transactions')),
          scanReferenceIds(db, 'guarantors', 'customerId', (count, done) => onStoreScan(count, done, 'guarantors'))
        ]);

        const salesByUnit = new Map();
        const salesByCustomer = new Map();
        const saleUnitIds = new Set();
        for (const row of saleRows) {
          const sale = row.value || {};
          if (sale.unitId !== null && sale.unitId !== undefined) {
            const key = String(sale.unitId); const list = salesByUnit.get(key) || [];
            list.push({ saleId: row.key, invoiceNo: String(sale.invoiceNo || ''), customerId: sale.customerId ?? null });
            salesByUnit.set(key, list); saleUnitIds.add(key);
          }
          if (sale.customerId !== null && sale.customerId !== undefined) {
            const key = String(sale.customerId); const list = salesByCustomer.get(key) || [];
            list.push({ saleId: row.key, invoiceNo: String(sale.invoiceNo || '') });
            salesByCustomer.set(key, list);
          }
        }
        const customerRowsWithoutSales = customerRows.filter(row => !salesByCustomer.has(String(row.key))).map(row => row.key);
        const otherCustomerRefs = new Set([...installmentCustomerIds, ...noteCustomerIds, ...transactionCustomerIds, ...guarantorCustomerIds]);
        const customerRowsWithoutSalesStillReferenced = customerRowsWithoutSales.filter(id => otherCustomerRefs.has(String(id)));
        const customerRowsWithoutSalesWithoutOtherRefs = customerRowsWithoutSales.filter(id => !otherCustomerRefs.has(String(id)));
        const soldUnitsWithoutSales = unitRows.filter(row => String(row.value?.status || '') === 'مباع' && !saleUnitIds.has(String(row.key))).map(row => row.key);
        const legacyDataAudit = {
          unitsScanned: unitRows.length, salesScanned: saleRows.length, customersScanned: customerRows.length,
          duplicateChassisGroups: groupDuplicates(unitRows, 'chassis').map(group => ({ ...group, sales: group.unitIds.flatMap(id => salesByUnit.get(String(id)) || []) })),
          duplicateMotorGroups: groupDuplicates(unitRows, 'motor').map(group => ({ ...group, sales: group.unitIds.flatMap(id => salesByUnit.get(String(id)) || []) })),
          customersWithMultipleSales: [...salesByCustomer.entries()].filter(([, rows]) => rows.length > 1).map(([customerId, rows]) => ({ customerId, saleCount: rows.length, sales: rows.slice(0, 30) })),
          customersWithoutSalesCount: customerRowsWithoutSales.length,
          customersWithoutSalesSample: customerRowsWithoutSales.slice(0, 200),
          customersWithoutSalesStillReferencedCount: customerRowsWithoutSalesStillReferenced.length,
          customersWithoutSalesStillReferencedSample: customerRowsWithoutSalesStillReferenced.slice(0, 200),
          customersWithoutSalesWithoutOtherReferencesCount: customerRowsWithoutSalesWithoutOtherRefs.length,
          customersWithoutSalesWithoutOtherReferencesSample: customerRowsWithoutSalesWithoutOtherRefs.slice(0, 200),
          unitsWithMultipleSales: [...salesByUnit.entries()].filter(([, rows]) => rows.length > 1).map(([unitId, rows]) => ({ unitId, saleCount: rows.length, sales: rows.slice(0, 30) })),
          soldUnitsWithoutSalesCount: soldUnitsWithoutSales.length,
          soldUnitsWithoutSalesSample: soldUnitsWithoutSales.slice(0, 200)
        };
        const importBehaviorAudit = {
          jsonImport: {
            codePolicy: 'تم إلغاء اعتبار رقم الشاسيه أو الموتور مفتاحًا طبيعيًا يمنع استيراد وحدة أخرى. يظل منع إعادة السجل قائمًا على معرف السجل/الهوية السحابية والرقم الداخلي؛ وتظل أرقام الفواتير هي مفتاح منع إعادة الفاتورة نفسها.',
            liveImportExecuted: false, duplicateSerialsAreNotProofOfDuplicateSales: true
          },
          smartSalesSpreadsheetImport: {
            codePolicy: 'الرقم التسلسلي ليس مفتاحًا لتخطي فاتورة مستقلة. عند العثور على وحدة مباعة ورقم فاتورة جديد وفريد تُنشأ هوية وحدة مستقلة. إذا لم يوجد رقم فاتورة يثبت استقلال العملية، تُسجل الحالة للمراجعة بدل إعادة استخدام الوحدة أو التخمين.',
            liveImportExecuted: false, sameCustomerCanHaveMultipleSales: true, duplicateSerialsAreNotProofOfDuplicateSales: true
          },
          legacyStockSpreadsheetImport: {
            codePolicy: 'قسم استيراد المخزون يستخدم الشاسيه/الموتور لمطابقة قطعة المخزون الموجودة ومنع تكرار صف المخزون نفسه؛ هذا ليس قرارًا بتكرار أو تخطي فاتورة بيع. قسم استيراد المبيعات اللاحق ينشئ هوية وحدة منفصلة عند ربط رقم فاتورة جديد بوحدة مباعة، ويحيل التعارض غير المحسوم للمراجعة.',
            liveImportExecuted: false
          },
          historicalCauseLimit: 'لا يمكن إثبات أن علاقة يتيمة نشأت بسبب حذف قديم أو تخطي استيراد من لقطة قاعدة حالية وحدها؛ يلزم سجل تدقيق قديم أو نسخة احتياطية للمقارنة.'
        };
        updateProgress(95, 'إنشاء تقرير Stage 5C', 'تجميع نتيجة الجرد وحفظ تقرير محلي محدود الحقول.');
        const currentNavigatorPersisted = typeof navigator?.storage?.persisted === 'function'
          ? await navigator.storage.persisted().catch(() => null) : null;
        const unresolvedOrphans = orphanCases.some(item => item.classification === 'confirmed-dangling-reference' || item.classification === 'possible-key-type-mismatch');
        const stage5BDiagnosticsCount = Array.isArray(report5.relationshipDiagnostics) ? report5.relationshipDiagnostics.length : null;
        const stage5BDiagnosticsTotal = Number(report5.relationshipDiagnosticsTotal ?? report5.danglingRelationships ?? stage5BDiagnosticsCount ?? -1);
        const stage5BHasDuplicates = Number(report5.duplicateRecords || 0) > 0;
        const stage5BConsistencyPassed = report5.sourceRevalidationPassed === true
          && report5.recordFingerprintsMatched === true
          && report5.relationshipFingerprintsMatched === true
          && report5.sqliteReadbackMatched === true
          && report5.integrityCheck === 'ok';
        const persistenceGuaranteed = report5.storagePersistent === true && currentNavigatorPersisted === true;
        let decision = 'rescan-resolved-recheck-stage5b';
        let decisionReason = 'يلزم إعادة Stage 5B أو استكمال التحقق منه؛ لم تتوفر كل أدلة الاتساق المطلوبة.';
        if (unresolvedOrphans) {
          decision = 'review-required-no-repair';
          decisionReason = 'توجد علاقة غير محسومة في المصدر؛ المراجعة يدوية ولا يوجد إصلاح تلقائي.';
        } else if (report5.status !== 'passed' || stage5BDiagnosticsTotal !== 0 || stage5BHasDuplicates || !stage5BConsistencyPassed) {
          decision = 'rescan-resolved-recheck-stage5b';
          decisionReason = 'Stage 5B لم يقدم نتيجة نظيفة مكتملة مع صفر تشخيصات وتطابق إعادة التحقق وSQLite Integrity؛ يجب إعادة Stage 5B قبل الاعتماد.';
        } else if (!persistenceGuaranteed) {
          decision = 'persistence-recheck-required';
          decisionReason = 'نتائج Stage 5B نظيفة، لكن المتصفح لم يثبت ضمان التخزين الدائم في Stage 5B والفحص الحالي معًا.';
        } else {
          decision = 'passed-readonly-no-repair';
          decisionReason = 'لا توجد علاقات أو تكرارات للتصحيح، وتطابقت بصمات المصدر وقراءة SQLite العكسية وIntegrity، وثبت التخزين الدائم.';
        }
        currentReport = {
          app: 'Bakry ERP', release: RELEASE, phase: 'Stage 5C — Legacy Data & Import Behavior Audit',
          testedAt: new Date().toISOString(), reportStatus: 'completed', reportComplete: true,
          sourceDatabaseLabel: source.label, sourceDatabaseVersion: source.version,
          sourceReadMode: 'readonly', selectedSourceRowsRead: true, sourceDatabaseMutated: false,
          businessDataMutated: false, businessDataWritten: false, liveWritesEnabled: false,
          sourceRowsPersisted: false, cloudSyncUsed: false, jsonImportModifiedAtRuntime: false,
          orphanCases, legacyDataAudit, importBehaviorAudit,
          stage5BConsistency: { sourceRecordCount: report5.sourceRecordCount, sourceStoreCount: report5.sourceStoreCount, sourceRevalidationPassed: report5.sourceRevalidationPassed, recordFingerprintsMatched: report5.recordFingerprintsMatched, relationshipFingerprintsMatched: report5.relationshipFingerprintsMatched, verifiedStoreCounts: verifiedCounts, targetKeyRootsMatched: targetKeyChecks, orphanPrimaryKeysMatchedWithShadow: true, orphanSourceBodiesMatchedWithShadow: true },
          persistenceCheck: {
            stage5BReportedPersistent: report5.storagePersistent,
            storagePersistenceRequestAttempted: report5.storagePersistenceRequestAttempted === true,
            storagePersistenceRequestGranted: report5.storagePersistenceRequestGranted ?? null,
            currentNavigatorPersisted
          },
          stage5BRecheck: { diagnosticsCount: stage5BDiagnosticsCount, diagnosticsTotal: stage5BDiagnosticsTotal, duplicates: Number(report5.duplicateRecords || 0), consistencyPassed: stage5BConsistencyPassed, status: report5.status || null },
          decision, decisionReason,
          progress: { completed: true, percent: 100, storesScanned: legacyStores.length, sourceReadMode: 'readonly' },
          reportPersistence: { saved: true, verified: true },
          note: 'تم استخراج حقول الربط والمعرفات فقط للمواضع العشرة، والتحقق من بصمات مفاتيح وأجسام سجلات الحالات العشر مقابل SQLite، ومن جذور مفاتيح الجداول المستهدفة. لم تُقرأ نصوص ملاحظات التحصيل أو بيانات الاتصال ولم يحدث أي تعديل.'
        };
      } finally { db.close(); }

      // A completed percentage is shown only after the report is written and read back.
      // If browser storage is unavailable, keep the completed in-memory report exportable
      // and stop at 99% rather than claiming that the report was safely persisted.
      try {
        localStorage.setItem(REPORT_KEY, JSON.stringify(currentReport));
        const persistedReport = JSON.parse(localStorage.getItem(REPORT_KEY) || 'null');
        if (!persistedReport || persistedReport.reportComplete !== true ||
            persistedReport.testedAt !== currentReport.testedAt ||
            persistedReport.orphanCases?.length !== currentReport.orphanCases.length ||
            persistedReport.legacyDataAudit?.unitsScanned !== currentReport.legacyDataAudit.unitsScanned ||
            persistedReport.legacyDataAudit?.salesScanned !== currentReport.legacyDataAudit.salesScanned) {
          throw new Error('لم يطابق التقرير المحفوظ التقرير المكتمل عند إعادة قراءته.');
        }
      } catch (storageError) {
        currentReport.reportPersistence = { saved: false, verified: false, error: String(storageError?.message || storageError) };
        currentReport.progress = { completed: false, percent: 99, storesScanned: currentReport.legacyDataAudit ? 7 : 0, sourceReadMode: 'readonly' };
        render(currentReport);
        updateProgress(99, 'اكتمل الجرد ويلزم تصدير التقرير', 'اكتمل الفحص للقراءة فقط، لكن تعذر التحقق من حفظ التقرير في تخزين المتصفح. استخدم زر تصدير التقرير قبل إغلاق الصفحة.');
        setStatus('اكتمل جرد Stage 5C دون تعديل البيانات، لكن تعذر حفظ التقرير والتحقق منه داخل المتصفح. صدّر التقرير الآن للاحتفاظ بالنتيجة.');
        if (exportButton) exportButton.disabled = false;
        window.dispatchEvent(new CustomEvent('bakry:stage5c-updated'));
        return currentReport;
      }

      render(currentReport);
      const orphanCount = currentReport.orphanCases?.length || 0;
      const legacyAudit = currentReport.legacyDataAudit || {};
      updateProgress(100, 'اكتمل تدقيق Stage 5C', `اكتمل الفحص وحُفظ التقرير وتم التحقق منه: ${orphanCount} علاقة محل مراجعة، ${(legacyAudit.unitsScanned || 0).toLocaleString('en-US')} وحدة، ${(legacyAudit.salesScanned || 0).toLocaleString('en-US')} فاتورة. لم يتم تعديل أي بيانات.`);
      setStatus(`اكتمل Stage 5C للقراءة فقط: ${orphanCount} حالة علاقات، ${(legacyAudit.duplicateChassisGroups || []).length} مجموعات شاسيه متكرر، ${(legacyAudit.duplicateMotorGroups || []).length} مجموعات موتور متكرر. لم يتم إصلاح أو تعديل أي سجل.`);
      if (exportButton) exportButton.disabled = false;
      window.dispatchEvent(new CustomEvent('bakry:stage5c-updated'));
      return currentReport;
    } catch (error) {
      const message = String(error?.message || error);
      currentReport = { app: 'Bakry ERP', release: RELEASE, testedAt: new Date().toISOString(), reportStatus: 'blocked', reportComplete: false, sourceReadMode: 'readonly', businessDataMutated: false, sourceDatabaseMutated: false, businessDataWritten: false, liveWritesEnabled: false, stoppedAtStage: activeStage, progressPercent: Math.round(progressValue), error: message };
      render(currentReport);
      if (progressPanel) { progressPanel.classList.remove('is-running'); progressPanel.classList.add('is-failed'); }
      if (progressDetail) progressDetail.textContent = `توقف آمن عند «${activeStage}»: ${message}`;
      setStatus(`توقف Stage 5C بأمان: ${message}. لم يتم تعديل أي بيانات.`);
      if (exportButton) exportButton.disabled = false;
      return currentReport;
    } finally {
      stopProgressWatchdog();
      if (runButton) runButton.disabled = false;
    }
  }

  function exportReport() {
    const report = currentReport || (() => { try { return JSON.parse(localStorage.getItem(REPORT_KEY) || 'null'); } catch (_) { return null; } })();
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = `Bakry_ERP_${RELEASE.replace(/\./g, '_')}_Stage_5C_Legacy_Audit_${new Date().toISOString().slice(0,10)}.json`;
    document.body.append(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
  }
  runButton?.addEventListener('click', run);
  exportButton?.addEventListener('click', exportReport);
  try {
    const saved = JSON.parse(localStorage.getItem(REPORT_KEY) || 'null');
    if (saved?.release === RELEASE) { currentReport = saved; render(saved); if (exportButton) exportButton.disabled = false; setStatus(`تم استعادة تقرير Stage 5C المحفوظ بتاريخ ${saved.testedAt}؛ لم تتم إعادة الفحص تلقائيًا.`); }
  } catch (_) {}
  window.BakrySQLiteStage5CLegacyAudit = Object.freeze({ release: RELEASE, run, readReport: () => currentReport, readStoredReport: () => { try { return JSON.parse(localStorage.getItem(REPORT_KEY) || 'null'); } catch (_) { return null; } }, exportReport });
})();
