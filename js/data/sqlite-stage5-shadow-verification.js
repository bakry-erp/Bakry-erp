/* Stage 5: local-only, hash-only Shadow Verification. Source IndexedDB is readonly; no record bodies are persisted to SQLite. */
(() => {
  'use strict';

  const RELEASE = 'V9.3.67';
  const SHADOW_DATABASE = 'bakry_erp_stage5_shadow_probe.sqlite';
  const REPORT_KEY = 'bakry_erp_stage5_shadow_verification_v2';
  const APP_DATABASE_PATTERN = /^bakry_erp_local(?:_offline|_tenant_[a-f0-9]{32})?$/i;
  const OPERATIONAL_STORES = Object.freeze([
    'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales',
    'installments', 'transactions', 'supplier_dues', 'audit_logs', 'branches',
    'defaults', 'traffic', 'notifications', 'collection_notes', 'outgoing_records'
  ]);
  const RELATIONSHIPS = Object.freeze([
    ['sales', 'customerId', 'customers'],
    ['sales', 'branchId', 'branches'],
    ['sales', 'productId', 'products'],
    ['products', 'unitId', 'units'],
    ['installments', 'saleId', 'sales'],
    ['collection_notes', 'saleId', 'sales'],
    ['transactions', 'saleId', 'sales'],
    ['supplier_dues', 'supplierId', 'suppliers']
  ]);
  const NUMERIC_FIELDS = Object.freeze({
    sales: ['total', 'totalAmount', 'grandTotal', 'subtotal', 'downPayment', 'paidAmount', 'remaining', 'remainingAmount', 'discount'],
    installments: ['amount', 'paidAmount', 'remaining'],
    transactions: ['amount', 'debit', 'credit'],
    supplier_dues: ['amount', 'paidAmount', 'remaining'],
    products: ['price', 'cost', 'quantity', 'stock']
  });
  const MAX_TOTAL_RECORDS = 20000;
  const MAX_CANONICAL_BYTES = 64 * 1024 * 1024;
  const BATCH_SIZE = 250;
  const MAX_RELATIONSHIP_DIAGNOSTICS = 100;
  const reportState = { result: null, running: false };
  const $ = id => document.getElementById(id);
  const runButton = $('stage5-run-shadow-verification');
  const status = $('stage5-status');
  const results = $('stage5-results');

  function emitChanged() {
    try { window.dispatchEvent(new CustomEvent('bakry:stage5-updated')); } catch (_) {}
  }
  function setStatus(message) { status.textContent = message; }
  function renderRows(items) {
    results.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'لم يبدأ Shadow Verification بعد.';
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
  function readReport() {
    return Object.freeze({
      release: RELEASE,
      phase: 'Stage 5A.2 — Relationship prevention validation',
      ...reportState.result
    });
  }
  function readStoredReport() {
    try { return JSON.parse(localStorage.getItem(REPORT_KEY) || 'null'); }
    catch (_) { return null; }
  }
  function persistReport() {
    try { localStorage.setItem(REPORT_KEY, JSON.stringify(readReport())); } catch (_) {}
    emitChanged();
  }
  function restoreStoredReport() {
    const saved = readStoredReport();
    if (!saved || saved.release !== RELEASE || !saved.testedAt) return false;
    reportState.result = saved;
    const passed = saved.status === 'passed';
    const needsReview = saved.status === 'review-required';
    renderRows([
      { name: 'استعادة تقرير Stage 5 سابق', state: passed ? 'pass' : needsReview ? 'warn' : 'fail', detail: `تمت استعادة تقرير محفوظ بتاريخ ${saved.testedAt}. هذه ليست إعادة تشغيل للفحص.` },
      { name: 'بيانات المصدر', state: 'pass', detail: 'لم تتم إعادة فتح IndexedDB عند استعادة التقرير.' }
    ]);
    setStatus('تمت استعادة نتيجة Shadow Verification محفوظة محليًا. اضغط تشغيل جديد لإعادة الفحص عند الحاجة.');
    emitChanged();
    return true;
  }

  function normalizeForCanonical(value, ancestors = new WeakSet()) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (value === undefined) return { $type: 'undefined' };
    if (typeof value === 'number') {
      if (Number.isNaN(value)) return { $type: 'number', value: 'NaN' };
      if (value === Infinity) return { $type: 'number', value: 'Infinity' };
      if (value === -Infinity) return { $type: 'number', value: '-Infinity' };
      if (Object.is(value, -0)) return { $type: 'number', value: '-0' };
      return value;
    }
    if (typeof value === 'bigint') return { $type: 'bigint', value: value.toString() };
    if (typeof value === 'function' || typeof value === 'symbol') throw new TypeError('يوجد نوع قيمة غير مدعوم في سجل تشغيلي؛ أوقفنا المقارنة دون تغيير المصدر.');
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) throw new TypeError('يوجد تاريخ غير صالح داخل سجل تشغيلي.');
      return { $type: 'date', value: value.toISOString() };
    }
    if (value instanceof ArrayBuffer) {
      return { $type: 'array-buffer', value: bytesToHex(new Uint8Array(value)) };
    }
    if (ArrayBuffer.isView(value)) {
      return { $type: value.constructor?.name || 'typed-array', value: bytesToHex(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    }
    if (typeof value !== 'object') throw new TypeError('نوع سجل غير مدعوم في Shadow Verification.');
    if (ancestors.has(value)) throw new TypeError('تم العثور على مرجع دائري داخل سجل تشغيلي؛ يحتاج ترميزًا مخصصًا قبل المقارنة.');
    ancestors.add(value);
    try {
      if (Array.isArray(value)) return value.map(item => normalizeForCanonical(item, ancestors));
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError(`نوع كائن غير مدعوم (${value.constructor?.name || 'unknown'})؛ لم نخمن طريقة تحويله.`);
      }
      const output = {};
      for (const key of Object.keys(value).sort()) output[key] = normalizeForCanonical(value[key], ancestors);
      return output;
    } finally {
      ancestors.delete(value);
    }
  }
  function canonicalize(value) { return JSON.stringify(normalizeForCanonical(value)); }
  function bytesToHex(bytes) { return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(''); }
  async function createEphemeralHmacKey() {
    if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) throw new Error('المتصفح لا يوفر Web Crypto الآمن اللازم لبصمات Shadow Verification.');
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    try { return await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); }
    finally { raw.fill(0); }
  }
  async function hmacHex(key, value) {
    const bytes = new TextEncoder().encode(typeof value === 'string' ? value : canonicalize(value));
    return bytesToHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes)));
  }
  function keyToken(key) { return canonicalize(key); }
  function schemaKeyPath(keyPath) { return Array.isArray(keyPath) ? keyPath.map(String) : keyPath == null ? null : String(keyPath); }
  function getPath(value, path) {
    if (Array.isArray(path)) return path.map(part => value?.[part]);
    return String(path || '').split('.').reduce((current, part) => current == null ? undefined : current[part], value);
  }
  function safeDatabaseLabel(name, ordinal = 1) {
    const normalized = String(name || '').toLowerCase();
    if (normalized === 'bakry_erp_local') return 'قاعدة التشغيل المحلية الأساسية';
    if (normalized === 'bakry_erp_local_offline') return 'قاعدة التشغيل المحلية دون اتصال';
    if (normalized.startsWith('bakry_erp_local_tenant_')) return `قاعدة منشأة محلية (معرّف مخفي ${ordinal})`;
    return `قاعدة Bakry محلية (${ordinal})`;
  }
  async function resolveSourceDatabase(plan) {
    if (!window.indexedDB || typeof indexedDB.databases !== 'function') throw new Error('المتصفح لا يدعم تعداد قواعد IndexedDB الحالية؛ لم نحاول فتح أي قاعدة بالاسم.');
    const list = await indexedDB.databases();
    const candidates = (Array.isArray(list) ? list : [])
      .filter(item => item && typeof item.name === 'string' && APP_DATABASE_PATTERN.test(item.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    let tenantOrdinal = 0;
    const labeled = candidates.map(item => {
      const tenant = item.name.toLowerCase().startsWith('bakry_erp_local_tenant_');
      return { name: item.name, version: Number(item.version || 0), label: safeDatabaseLabel(item.name, tenant ? ++tenantOrdinal : 1) };
    });
    const matches = labeled.filter(item => item.label === plan.sourceDatabaseLabel && item.version === Number(plan.sourceDatabaseVersion));
    if (matches.length !== 1) throw new Error(matches.length
      ? 'وجدنا أكثر من قاعدة تطابق نتيجة Stage 4. أعد اكتشاف القواعد واختر قاعدة التشغيل المقصودة قبل المقارنة.'
      : 'لم تعد قاعدة المصدر المطابقة لنتيجة Stage 4 موجودة أو تغير إصدارها. أعد اكتشافها وجردها قبل المقارنة.');
    return matches[0];
  }
  async function openExistingSource(databaseName) {
    const list = await indexedDB.databases();
    if (!(list || []).some(item => item?.name === databaseName) || !APP_DATABASE_PATTERN.test(databaseName)) {
      throw new Error('قاعدة المصدر لم تعد موجودة. لم نحاول إنشاء قاعدة بديلة.');
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let upgradeSeen = false;
      const request = indexedDB.open(databaseName);
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { request.result?.close(); } catch (_) {}
        reject(new Error('انتهت مهلة فتح المصدر للقراءة فقط. لم يتم تنفيذ أي كتابة.'));
      }, 15000);
      request.onupgradeneeded = () => {
        upgradeSeen = true;
        try { request.transaction.abort(); } catch (_) {}
      };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(upgradeSeen ? 'تم إلغاء محاولة إنشاء قاعدة جديدة لأن المصدر اختفى أثناء الفتح.' : request.error?.message || 'تعذر فتح قاعدة المصدر.'));
      };
      request.onblocked = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('قاعدة المصدر تنتظر اتصالًا آخر. أغلق الصفحات القديمة ثم أعد المحاولة.'));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (settled || upgradeSeen) {
          try { db.close(); } catch (_) {}
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(db);
      };
    });
  }
  function waitForTransaction(tx, getFailure) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => reject(getFailure() || tx.error || new Error('أُلغيت معاملة IndexedDB للقراءة فقط.'));
      tx.onerror = () => reject(getFailure() || tx.error || new Error('حدث خطأ في معاملة القراءة فقط.'));
    });
  }
  async function readSourceSnapshot(db) {
    const available = Array.from(db.objectStoreNames || []).map(String);
    const missing = OPERATIONAL_STORES.filter(name => !available.includes(name));
    if (missing.length) throw new Error(`توجد مخازن تشغيلية ناقصة في المصدر: ${missing.join('، ')}. أوقفنا المقارنة.`);
    const tx = db.transaction(OPERATIONAL_STORES, 'readonly');
    let txFailure = null;
    const done = waitForTransaction(tx, () => txFailure);
    const data = {};
    const counts = {};
    const schema = {};
    let canonicalBytes = 0;
    let countResponses = 0;
    let retrievalQueued = false;
    const failTransaction = error => {
      if (!txFailure) txFailure = error instanceof Error ? error : new Error(String(error));
      try { tx.abort(); } catch (_) {}
    };
    for (const storeName of OPERATIONAL_STORES) {
      const store = tx.objectStore(storeName);
      schema[storeName] = {
        keyPath: schemaKeyPath(store.keyPath),
        autoIncrement: Boolean(store.autoIncrement),
        indexes: Array.from(store.indexNames || []).map(String).sort()
      };
      const countRequest = store.count();
      countRequest.onerror = () => failTransaction(new Error(`تعذر عد سجلات ${storeName} في معاملة القراءة فقط.`));
      countRequest.onsuccess = () => {
        counts[storeName] = Number(countRequest.result || 0);
        countResponses += 1;
        if (countResponses !== OPERATIONAL_STORES.length || retrievalQueued) return;
        retrievalQueued = true;
        const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
        if (total > MAX_TOTAL_RECORDS) {
          failTransaction(new Error(`عدد السجلات (${total}) يتجاوز حد الفحص الآمن ${MAX_TOTAL_RECORDS}. لم نقرأ أجسام السجلات أو نكتب أي نسخة ظل.`));
          return;
        }
        for (const name of OPERATIONAL_STORES) {
          const objectStore = tx.objectStore(name);
          const keyPath = schema[name].keyPath;
          if (typeof keyPath !== 'string') {
            failTransaction(new Error(`مسار المفتاح الأساسي في ${name} ليس مسارًا نصيًا بسيطًا؛ يحتاج مراجعة قبل التحقق.`));
            return;
          }
          data[name] = { values: [], keys: [] };
          const cursorRequest = objectStore.openCursor();
          cursorRequest.onerror = () => failTransaction(new Error(`تعذرت قراءة مخزن ${name} داخل معاملة readonly.`));
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) {
              return;
            }
            try {
              const record = cursor.value;
              if (!record || typeof record !== 'object' || Array.isArray(record)) {
                throw new Error(`يوجد سجل غير كائني في ${name}؛ أوقفنا المقارنة.`);
              }
              const embeddedKey = getPath(record, keyPath);
              if (keyToken(embeddedKey) !== keyToken(cursor.primaryKey)) {
                throw new Error(`المفتاح الأساسي داخل سجل ${name} لا يطابق مفتاح IndexedDB.`);
              }
              canonicalBytes += new TextEncoder().encode(canonicalize(record)).byteLength;
              if (canonicalBytes > MAX_CANONICAL_BYTES) {
                throw new Error(`حجم السجلات المعياري تجاوز ${Math.round(MAX_CANONICAL_BYTES / 1024 / 1024)} ميجابايت. أوقفنا المقارنة قبل الكتابة إلى SQLite.`);
              }
              data[name].values.push(record);
              data[name].keys.push(cursor.primaryKey);
              cursor.continue();
            } catch (error) {
              failTransaction(error);
            }
          };
        }
      };
    }
    await done;
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    for (const name of OPERATIONAL_STORES) {
      const values = data[name]?.values;
      const keys = data[name]?.keys;
      if (!Array.isArray(values) || !Array.isArray(keys) || values.length !== counts[name] || keys.length !== counts[name]) {
        throw new Error(`تغير عدد سجلات ${name} أثناء الفحص أو لم تكتمل القراءة. أعد المحاولة بعد إيقاف التعديلات مؤقتًا.`);
      }
    }
    return { data, counts, schema, totalRecords: total, canonicalBytes };
  }
  function compareSourceSchema(snapshot, plan) {
    const expected = new Map((plan.schema || []).map(item => [item.name, item]));
    const differences = [];
    for (const name of OPERATIONAL_STORES) {
      const old = expected.get(name);
      const current = snapshot.schema[name];
      if (!old) { differences.push(`${name}: غير موجود في مخطط Stage 4`); continue; }
      const expectedIndexes = (old.indexes || []).map(String).sort();
      if (canonicalize(old.keyPath) !== canonicalize(current.keyPath)
        || Boolean(old.autoIncrement) !== current.autoIncrement
        || canonicalize(expectedIndexes) !== canonicalize(current.indexes)) differences.push(`${name}: تغيرت بنية المخزن أو فهارسه منذ Stage 4`);
    }
    return differences;
  }
  function numericMetrics(storeName, record) {
    const output = {};
    for (const field of NUMERIC_FIELDS[storeName] || []) {
      if (Object.prototype.hasOwnProperty.call(record, field) && typeof record[field] === 'number' && Number.isFinite(record[field])) {
        output[field] = record[field];
      }
    }
    return output;
  }
  function normalizedScalarKey(value) {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return null;
  }
  function buildRelationshipKeyIndex(snapshot) {
    const indexes = {};
    for (const storeName of OPERATIONAL_STORES) {
      const exact = new Set();
      const normalized = new Map();
      for (const key of snapshot.data[storeName].keys) {
        exact.add(keyToken(key));
        const token = normalizedScalarKey(key);
        if (token === null) continue;
        if (!normalized.has(token)) normalized.set(token, []);
        normalized.get(token).push(typeof key);
      }
      indexes[storeName] = { exact, normalized };
    }
    return indexes;
  }
  function relationshipEntries(storeName, record, keySets) {
    const entries = [];
    let checked = 0;
    let dangling = 0;
    for (const [sourceStore, field, targetStore] of RELATIONSHIPS) {
      if (sourceStore !== storeName || !Object.prototype.hasOwnProperty.call(record, field)) continue;
      const value = record[field];
      if (value === null || value === undefined || value === '') continue;
      if (!['string', 'number'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value))) {
        throw new TypeError(`العلاقة ${storeName}.${field} ليست مفتاحًا نصيًا أو رقميًا؛ أوقفنا المقارنة بدل تخمين معناها.`);
      }
      checked += 1;
      const targetIndex = keySets[targetStore];
      const exactSet = targetIndex?.exact instanceof Set ? targetIndex.exact : targetIndex;
      const exists = exactSet?.has(keyToken(value)) === true;
      const normalized = normalizedScalarKey(value);
      const candidateTypes = !exists && normalized !== null && targetIndex?.normalized instanceof Map
        ? [...new Set((targetIndex.normalized.get(normalized) || []).filter(type => type !== typeof value))]
        : [];
      if (!exists) dangling += 1;
      entries.push({
        field, targetStore, key: value, exists,
        referenceType: typeof value,
        typeMismatchCandidateCount: candidateTypes.length,
        candidateKeyTypes: candidateTypes
      });
    }
    return { entries, checked, dangling };
  }
  async function buildSourceManifest(snapshot, hmacKey) {
    const keySets = buildRelationshipKeyIndex(snapshot);
    const manifestRows = [];
    const summaries = [];
    const relationshipDiagnostics = [];
    const relationshipDiagnosticGroups = new Map();
    let danglingRelationshipCountTotal = 0;
    let duplicateKeys = 0;
    let relationshipChecks = 0;
    let danglingRelationships = 0;
    let numericMetricCount = 0;
    for (const storeName of OPERATIONAL_STORES) {
      const source = snapshot.data[storeName];
      const seen = new Set();
      const storeRows = [];
      const numericTotals = {};
      let storeRelationships = 0;
      let storeDangling = 0;
      let storeMetricValues = 0;
      for (let index = 0; index < source.values.length; index += 1) {
        const key = source.keys[index];
        const keyCanonical = keyToken(key);
        if (seen.has(keyCanonical)) duplicateKeys += 1;
        seen.add(keyCanonical);
        const record = source.values[index];
        const relations = relationshipEntries(storeName, record, keySets);
        storeRelationships += relations.checked;
        storeDangling += relations.dangling;
        if (relations.dangling) {
          for (const relation of relations.entries.filter(item => !item.exists)) {
            danglingRelationshipCountTotal += 1;
            const classification = relation.typeMismatchCandidateCount > 0
              ? 'possible-key-type-mismatch'
              : 'target-key-not-found';
            const groupKey = `${storeName}.${relation.field}->${relation.targetStore}|${classification}`;
            const group = relationshipDiagnosticGroups.get(groupKey) || {
              sourceStore: storeName,
              sourceField: relation.field,
              targetStore: relation.targetStore,
              classification,
              count: 0,
              candidateKeyTypes: new Set()
            };
            group.count += 1;
            for (const type of relation.candidateKeyTypes || []) group.candidateKeyTypes.add(type);
            relationshipDiagnosticGroups.set(groupKey, group);
            if (relationshipDiagnostics.length < MAX_RELATIONSHIP_DIAGNOSTICS) {
              relationshipDiagnostics.push({
                sourceStore: storeName,
                sourceField: relation.field,
                targetStore: relation.targetStore,
                sourceRecordOrdinal: index + 1,
                sourceRecordKeyFingerprint: (await hmacHex(hmacKey, keyCanonical)).slice(0, 16),
                referencedKeyFingerprint: (await hmacHex(hmacKey, keyToken(relation.key))).slice(0, 16),
                sourceKeyType: typeof key,
                referenceValueType: relation.referenceType,
                classification,
                candidateTargetKeyTypes: [...new Set(relation.candidateKeyTypes || [])]
              });
            }
          }
        }
        const metrics = numericMetrics(storeName, record);
        for (const [field, value] of Object.entries(metrics)) {
          if (!numericTotals[field]) numericTotals[field] = { count: 0, sum: 0 };
          numericTotals[field].count += 1;
          numericTotals[field].sum += value;
          storeMetricValues += 1;
        }
        const row = {
          storeName,
          recordKeyHmac: await hmacHex(hmacKey, keyCanonical),
          recordHmac: await hmacHex(hmacKey, canonicalize(record)),
          relationshipHmac: await hmacHex(hmacKey, relations.entries),
          numericHmac: await hmacHex(hmacKey, metrics)
        };
        storeRows.push(row);
      }
      storeRows.sort((a, b) => a.recordKeyHmac.localeCompare(b.recordKeyHmac));
      const rootHmac = await hmacHex(hmacKey, storeRows.map(row => [row.recordKeyHmac, row.recordHmac, row.relationshipHmac, row.numericHmac]));
      const numericSummaryHmac = await hmacHex(hmacKey, numericTotals);
      manifestRows.push(...storeRows);
      summaries.push({
        storeName, recordCount: source.values.length, rootHmac,
        relationshipChecks: storeRelationships, danglingRelationships: storeDangling,
        numericMetricCount: storeMetricValues, numericSummaryHmac
      });
      relationshipChecks += storeRelationships;
      danglingRelationships += storeDangling;
      numericMetricCount += storeMetricValues;
    }
    manifestRows.sort((a, b) => a.storeName.localeCompare(b.storeName) || a.recordKeyHmac.localeCompare(b.recordKeyHmac));
    const summaryHmac = await hmacHex(hmacKey, summaries);
    const relationshipDiagnosticSummary = [...relationshipDiagnosticGroups.values()].map(group => ({
      sourceStore: group.sourceStore,
      sourceField: group.sourceField,
      targetStore: group.targetStore,
      classification: group.classification,
      count: group.count,
      candidateTargetKeyTypes: [...group.candidateKeyTypes]
    }));
    return {
      manifestRows, summaries, summaryHmac, duplicateKeys,
      relationshipChecks, danglingRelationships, numericMetricCount,
      relationshipDiagnostics,
      relationshipDiagnosticSummary,
      relationshipDiagnosticsTotal: danglingRelationshipCountTotal,
      relationshipDiagnosticsTruncated: Math.max(0, danglingRelationshipCountTotal - relationshipDiagnostics.length)
    };
  }
  function assertStage4Preconditions(savedReport, snapshot, resolved) {
    const plan = savedReport?.readOnlyPlan;
    if (!plan || plan.decision !== 'ready-for-stage-5-shadow-verification') throw new Error('لا توجد خريطة Stage 4 جاهزة. أعد اكتشاف قاعدة التشغيل وشغّل فحص القراءة فقط أولًا.');
    if (plan.sourceDatabaseLabel !== resolved.label || Number(plan.sourceDatabaseVersion) !== resolved.version) throw new Error('مصدر IndexedDB الحالي لا يطابق قاعدة Stage 4 التي سبق فحصها.');
    if (plan.unmappedStores?.length || plan.absentOperationalStores?.length) throw new Error('توجد مخازن غير معروفة أو ناقصة في خطة Stage 4؛ يجب مراجعتها قبل Shadow Verification.');
    const plannedCounts = new Map((plan.stores || []).map(item => [item.store, Number(item.count)]));
    const countDifferences = OPERATIONAL_STORES.filter(name => plannedCounts.get(name) !== snapshot.counts[name]);
    if (countDifferences.length) throw new Error(`تغيرت أعداد السجلات منذ Stage 4 في: ${countDifferences.join('، ')}. أعد جرد Stage 4 قبل المقارنة.`);
    const schemaDifferences = compareSourceSchema(snapshot, plan);
    if (schemaDifferences.length) throw new Error(`تغير مخطط المصدر منذ Stage 4: ${schemaDifferences.join('؛ ')}.`);
    return plan;
  }
  function makeRunId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
    return bytesToHex(bytes);
  }
  function compareReadback(expectedRows, expectedSummaries, actual) {
    if (!actual || !actual.integrityPassed) throw new Error(`فشل Integrity Check في قاعدة Stage 5: ${actual?.integrityCheck || 'غير معروف'}.`);
    const actualRows = actual.records || [];
    const actualSummaries = actual.stores || [];
    if (actualRows.length !== expectedRows.length) throw new Error(`عدد بصمات SQLite (${actualRows.length}) لا يطابق المصدر (${expectedRows.length}).`);
    if (actualSummaries.length !== expectedSummaries.length) throw new Error('عدد ملخصات المخازن في SQLite لا يطابق المصدر.');
    const rowKey = row => `${row.storeName}|${row.recordKeyHmac}`;
    const expectedMap = new Map(expectedRows.map(row => [rowKey(row), row]));
    if (expectedMap.size !== expectedRows.length) throw new Error('تكرار بصمة مفتاح سجل داخل المصدر؛ لم نقبل المطابقة.');
    for (const actualRow of actualRows) {
      const expected = expectedMap.get(rowKey(actualRow));
      if (!expected || expected.recordHmac !== actualRow.recordHmac
        || expected.relationshipHmac !== actualRow.relationshipHmac
        || expected.numericHmac !== actualRow.numericHmac) {
        throw new Error(`لم تتطابق بصمة سجل في مخزن ${actualRow.storeName || 'غير معروف'} بعد كتابتها وقراءتها من SQLite.`);
      }
      expectedMap.delete(rowKey(actualRow));
    }
    if (expectedMap.size) throw new Error('بعض بصمات المصدر لم تظهر في قراءة SQLite العكسية.');
    const expectedSummaryMap = new Map(expectedSummaries.map(item => [item.storeName, item]));
    for (const item of actualSummaries) {
      const expected = expectedSummaryMap.get(item.storeName);
      if (!expected || Number(item.recordCount) !== expected.recordCount
        || item.rootHmac !== expected.rootHmac
        || Number(item.relationshipChecks) !== expected.relationshipChecks
        || Number(item.danglingRelationships) !== expected.danglingRelationships
        || Number(item.numericMetricCount) !== expected.numericMetricCount
        || item.numericSummaryHmac !== expected.numericSummaryHmac) {
        throw new Error(`لم يتطابق ملخص العدّ والعلاقات والقيم الرقمية للمخزن ${item.storeName || 'غير معروف'}.`);
      }
      expectedSummaryMap.delete(item.storeName);
    }
    if (expectedSummaryMap.size) throw new Error('بعض ملخصات المخازن لم تظهر في قراءة SQLite العكسية.');
    return true;
  }
  async function openShadowDatabase() {
    await window.BakrySQLiteBridge.connect();
    try {
      const hello = await window.BakrySQLiteBridge.request('hello');
      if (hello.liveWritesEnabled !== false || hello.workerType !== 'DedicatedWorker' || !window.BakrySQLiteBridge.status().originLockHeld) {
        throw new Error('تعذر تأكيد Dedicated Worker وقفل OPFS ووضع تعطيل الكتابة التشغيلية.');
      }
      const opened = await window.BakrySQLiteBridge.openDatabase(SHADOW_DATABASE);
      if (!opened.opened || opened.liveWritesEnabled !== false || opened.indexedDbTouched !== false) {
        throw new Error('لم يتم فتح ملف Shadow المنفصل بالحالة الآمنة المتوقعة.');
      }
      return true;
    } catch (error) {
      await window.BakrySQLiteBridge.close();
      throw error;
    }
  }
  async function writeAndVerifyShadow(runId, sourceMeta, built) {
    const summaryPayload = {
      runId,
      release: RELEASE,
      sourceLabel: sourceMeta.label,
      sourceVersion: sourceMeta.version,
      createdAt: new Date().toISOString(),
      sourceCount: built.manifestRows.length,
      summaryHmac: built.summaryHmac,
      stores: built.summaries
    };
    const started = await window.BakrySQLiteBridge.request('stage5-shadow-start', {
      databaseName: SHADOW_DATABASE, summary: summaryPayload
    });
    if (!started.started) throw new Error('تعذر تهيئة جداول بصمات Stage 5 في ملف الاختبار المعزول.');
    for (let offset = 0; offset < built.manifestRows.length; offset += BATCH_SIZE) {
      const batch = built.manifestRows.slice(offset, offset + BATCH_SIZE);
      await window.BakrySQLiteBridge.request('stage5-shadow-write-batch', {
        databaseName: SHADOW_DATABASE, runId, rows: batch
      }, 90000);
      setStatus(`حُفظت بصمات ${Math.min(offset + batch.length, built.manifestRows.length)} من ${built.manifestRows.length} في ملف الاختبار المعزول...`);
    }
    const readback = await window.BakrySQLiteBridge.request('stage5-shadow-readback', {
      databaseName: SHADOW_DATABASE, runId
    }, 120000);
    compareReadback(built.manifestRows, built.summaries, readback);
    if (readback.summaryHmac !== built.summaryHmac || Number(readback.recordCount) !== built.manifestRows.length) {
      throw new Error('لم يطابق ملخص التشغيل أو العدد الإجمالي بعد القراءة العكسية من SQLite.');
    }
    return { integrityCheck: readback.integrityCheck, verifiedRecordCount: readback.recordCount, verifiedStoreCount: readback.storeCount };
  }
  async function run() {
    if (reportState.running) return;
    reportState.running = true;
    runButton.disabled = true;
    setStatus('جارٍ التحقق من تقرير Stage 4 ثم قراءة المصدر محليًا داخل معاملة readonly...');
    renderRows([]);
    let sourceDb = null;
    let sourceBodiesRead = false;
    let shadowOpened = false;
    let bridgeConnectedHere = false;
    const rows = [];
    const add = (name, state, detail) => rows.push({ name, state, detail });
    try {
      const savedReport = window.BakrySQLiteMigrationPlanner?.readStoredReport?.()
        || window.BakrySQLiteMigrationPlanner?.readReport?.();
      const plan = savedReport?.readOnlyPlan;
      if (!plan) throw new Error('تقرير Stage 4 غير متاح محليًا. شغّل اكتشاف القواعد وفحص القراءة فقط قبل المرحلة الخامسة.');
      const sourceMeta = await resolveSourceDatabase(plan);
      add('مطابقة مصدر Stage 4', 'pass', `${sourceMeta.label} · إصدار IndexedDB ${sourceMeta.version} · لم يتم عرض اسم قاعدة المنشأة الخام.`);
      sourceDb = await openExistingSource(sourceMeta.name);
      if (Number(sourceDb.version) !== sourceMeta.version) throw new Error('تغير إصدار قاعدة المصدر منذ اكتشاف Stage 4.');
      setStatus('جارٍ قراءة المخازن التشغيلية الستة عشر في معاملة IndexedDB readonly؛ لن تُكتب أو تُحذف سجلات المصدر...');
      const snapshot = await readSourceSnapshot(sourceDb);
      sourceBodiesRead = true;
      const currentPlan = assertStage4Preconditions(savedReport, snapshot, sourceMeta);
      add('وضع قراءة المصدر', 'pass', `معاملة readonly · ${snapshot.totalRecords} سجلًا · لم تُنفذ أي كتابة أو حذف في IndexedDB.`);
      add('مطابقة مخطط Stage 4', 'pass', 'تطابقت مسارات المفاتيح والفهارس وخصائص autoIncrement للمخازن التشغيلية الستة عشر.');
      add('ثبات أعداد السجلات منذ Stage 4', 'pass', `تمت مطابقة أعداد المخازن الستة عشر مع جرد Stage 4.`);
      sourceDb.close();
      sourceDb = null;
      setStatus('جارٍ حساب HMAC مؤقت لكل سجل وعلاقاته وملخص قيمه الرقمية داخل المتصفح... لا يتم عرض محتوى السجلات أو حفظه.');
      const hmacKey = await createEphemeralHmacKey();
      const built = await buildSourceManifest(snapshot, hmacKey);
      // Drop references to raw source payloads before sending any data to the SQLite worker.
      for (const storeName of OPERATIONAL_STORES) {
        snapshot.data[storeName].values = [];
        snapshot.data[storeName].keys = [];
      }
      if (built.duplicateKeys) throw new Error(`تم اكتشاف ${built.duplicateKeys} مفتاحًا أساسيًا مكررًا ضمن المخازن المقروءة.`);
      add('تفرد المفاتيح الأساسية', 'pass', `لم يتم اكتشاف تكرار في مفاتيح ${snapshot.totalRecords} سجلًا.`);
      add('فحص العلاقات المعروفة', built.danglingRelationships ? 'warn' : 'pass', `${built.relationshipChecks} علاقة تم فحصها · ${built.danglingRelationships} علاقة يتيمة.`);
      if (built.relationshipDiagnostics.length) {
        add('تشخيص مواضع العلاقات اليتيمة', 'warn', `تم تحديد ${built.relationshipDiagnosticsTotal} موضعًا دون إظهار أي معرّفات خام. تظهر تفاصيل المخزن والحقل والجدول المستهدف وبصمات مؤقتة أدناه.`);
        for (const item of built.relationshipDiagnostics.slice(0, 20)) {
          const typeNote = item.classification === 'possible-key-type-mismatch'
            ? `مرشح اختلاف نوع المفتاح؛ أنواع مفاتيح الهدف المرشحة: ${(item.candidateTargetKeyTypes || []).join('، ') || 'غير محدد'}.`
            : 'لم يوجد مفتاح مطابق في المخزن المستهدف.';
          add(
            `علاقة تحتاج مراجعة: ${item.sourceStore}.${item.sourceField} ← ${item.targetStore}`,
            'warn',
            `موضع السجل رقم ${item.sourceRecordOrdinal} بترتيب المفتاح · نوع المفتاح المصدر ${item.sourceKeyType} · نوع المرجع ${item.referenceValueType} · بصمة مصدر ${item.sourceRecordKeyFingerprint} · بصمة المرجع ${item.referencedKeyFingerprint} · ${typeNote}`
          );
        }
        if (built.relationshipDiagnosticsTruncated) {
          add('تفاصيل إضافية للعلاقات اليتيمة', 'warn', `تم إخفاء ${built.relationshipDiagnosticsTruncated} تفصيلًا إضافيًا حفاظًا على حجم التقرير.`);
        }
      }
      add('بصمات القيم والإجماليات الرقمية', 'pass', `${built.manifestRows.length} سجلًا · ${built.numericMetricCount} قيمة رقمية في الحقول المالية/التشغيلية المحددة؛ القيم نفسها لا تُحفظ في التقرير أو SQLite.`);
      if (built.danglingRelationships) {
        const runId = makeRunId();
        await openShadowDatabase();
        bridgeConnectedHere = true;
        shadowOpened = true;
        const verification = await writeAndVerifyShadow(runId, sourceMeta, built);
        reportState.result = {
          testedAt: new Date().toISOString(), status: 'review-required', reportStatus: 'completed', reportComplete: true, runId,
          sourceDatabaseLabel: sourceMeta.label, sourceDatabaseVersion: sourceMeta.version,
          sourceReadMode: 'readonly', sourceRecordBodiesRead: true, businessDataRead: true,
          businessDataMutated: false, businessDataWritten: false, sourceDatabaseMutated: false,
          rawRecordBodiesPersistedInSqlite: false, actualRecordsCopied: false,
          shadowDatabase: SHADOW_DATABASE, hashManifestPersisted: true,
          sourceRecordCount: snapshot.totalRecords, verifiedRecordCount: verification.verifiedRecordCount,
          sourceStoreCount: OPERATIONAL_STORES.length, verifiedStoreCount: verification.verifiedStoreCount,
          duplicateKeys: built.duplicateKeys, relationshipChecks: built.relationshipChecks,
          danglingRelationships: built.danglingRelationships, numericMetricCount: built.numericMetricCount,
          relationshipDiagnostics: built.relationshipDiagnostics,
          relationshipDiagnosticSummary: built.relationshipDiagnosticSummary,
          relationshipDiagnosticsTotal: built.relationshipDiagnosticsTotal,
          relationshipDiagnosticsTruncated: built.relationshipDiagnosticsTruncated,
          diagnosticValuesPersisted: false, diagnosticHmacKeyPersisted: false,
          recordFingerprintsMatched: true, relationshipFingerprintsMatched: true,
          numericFingerprintsMatched: true, summaryFingerprintMatched: true,
          integrityCheck: verification.integrityCheck, liveWritesEnabled: false,
          cloudSyncUsed: false, cloudDataRead: false,
          note: 'تمت مطابقة HMAC مؤقتة لكل سجل في ملف SQLite منفصل. توجد علاقات يتيمة تحتاج مراجعة؛ لم تُنسخ أجسام السجلات أو تُعدّل قاعدة التشغيل.'
        };
        add('مطابقة بصمات القراءة العكسية في SQLite', 'pass', `${verification.verifiedRecordCount} بصمة سجل و${verification.verifiedStoreCount} ملخص مخزن تطابقت.`);
        add('SQLite Integrity Check', verification.integrityCheck === 'ok' ? 'pass' : 'fail', `PRAGMA integrity_check: ${verification.integrityCheck}`);
        add('قرار Shadow Verification', 'warn', 'البصمات متطابقة، لكن توجد علاقات يتيمة؛ يجب مراجعتها قبل أي ترحيل فعلي.');
      } else {
        const runId = makeRunId();
        await openShadowDatabase();
        bridgeConnectedHere = true;
        shadowOpened = true;
        const verification = await writeAndVerifyShadow(runId, sourceMeta, built);
        reportState.result = {
          testedAt: new Date().toISOString(), status: 'passed', reportStatus: 'completed', reportComplete: true, runId,
          sourceDatabaseLabel: sourceMeta.label, sourceDatabaseVersion: sourceMeta.version,
          sourceReadMode: 'readonly', sourceRecordBodiesRead: true, businessDataRead: true,
          businessDataMutated: false, businessDataWritten: false, sourceDatabaseMutated: false,
          rawRecordBodiesPersistedInSqlite: false, actualRecordsCopied: false,
          shadowDatabase: SHADOW_DATABASE, hashManifestPersisted: true,
          sourceRecordCount: snapshot.totalRecords, verifiedRecordCount: verification.verifiedRecordCount,
          sourceStoreCount: OPERATIONAL_STORES.length, verifiedStoreCount: verification.verifiedStoreCount,
          duplicateKeys: built.duplicateKeys, relationshipChecks: built.relationshipChecks,
          danglingRelationships: built.danglingRelationships, numericMetricCount: built.numericMetricCount,
          relationshipDiagnostics: built.relationshipDiagnostics,
          relationshipDiagnosticSummary: built.relationshipDiagnosticSummary,
          relationshipDiagnosticsTotal: built.relationshipDiagnosticsTotal,
          relationshipDiagnosticsTruncated: built.relationshipDiagnosticsTruncated,
          diagnosticValuesPersisted: false, diagnosticHmacKeyPersisted: false,
          recordFingerprintsMatched: true, relationshipFingerprintsMatched: true,
          numericFingerprintsMatched: true, summaryFingerprintMatched: true,
          integrityCheck: verification.integrityCheck, liveWritesEnabled: false,
          cloudSyncUsed: false, cloudDataRead: false,
          note: 'نجحت مقارنة بصمات HMAC لكل سجل ومفاتيحه وعلاقاته وملخص القيم الرقمية بعد حفظ البصمات وقراءتها من SQLite. لم تُحفظ أجسام السجلات أو البيانات الشخصية في SQLite.'
        };
        add('مطابقة بصمات القراءة العكسية في SQLite', 'pass', `${verification.verifiedRecordCount} بصمة سجل و${verification.verifiedStoreCount} ملخص مخزن تطابقت.`);
        add('SQLite Integrity Check', verification.integrityCheck === 'ok' ? 'pass' : 'fail', `PRAGMA integrity_check: ${verification.integrityCheck}`);
        add('قرار Shadow Verification', 'pass', 'اجتازت البصمات والعدّ والعلاقات المعروفة وملخصات القيم الرقمية المقارنة داخل ملف معزول. هذه ليست عملية نقل سجلات فعلية.');
      }
      add('حماية قاعدة التشغيل', 'pass', 'IndexedDB بقيت كما هي: لا كتابة، لا حذف، لا تغيير مخطط، ولم تُنسخ أجسام السجلات إلى SQLite.');
      renderRows(rows);
      setStatus(reportState.result.status === 'passed'
        ? 'نجحت Stage 5A — تمت مطابقة بصمات سجلات المصدر مع ملف SQLite المعزول. لم يحدث ترحيل فعلي.'
        : 'اكتملت المقارنة مع وجود علاقات يتيمة تحتاج مراجعة قبل السماح بالانتقال.' );
      persistReport();
      return readReport();
    } catch (error) {
      reportState.result = {
        testedAt: new Date().toISOString(), status: 'blocked', reportStatus: 'blocked', reportComplete: false, error: String(error?.message || error),
        sourceReadMode: 'readonly', sourceRecordBodiesRead: sourceBodiesRead,
        businessDataRead: sourceBodiesRead, businessDataMutated: false, businessDataWritten: false,
        sourceDatabaseMutated: false, rawRecordBodiesPersistedInSqlite: false,
        actualRecordsCopied: false, shadowDatabase: shadowOpened ? SHADOW_DATABASE : null,
        liveWritesEnabled: false, cloudSyncUsed: false, cloudDataRead: false,
        note: 'تم إيقاف الفحص عند أول مانع. لم يتم تعديل مصدر IndexedDB أو تفعيل الكتابة التشغيلية.'
      };
      add('توقف Shadow Verification', 'fail', error?.message || String(error));
      renderRows(rows);
      setStatus(`تم إيقاف المقارنة دون تعديل المصدر: ${error?.message || error}`);
      persistReport();
      return readReport();
    } finally {
      try { sourceDb?.close(); } catch (_) {}
      if (shadowOpened) {
        try { await window.BakrySQLiteBridge.closeDatabase(SHADOW_DATABASE); } catch (_) {}
      }
      if (bridgeConnectedHere) await window.BakrySQLiteBridge.close();
      reportState.running = false;
      runButton.disabled = false;
      emitChanged();
    }
  }

  runButton.addEventListener('click', run);
  window.BakrySQLiteShadowVerification = Object.freeze({
    release: RELEASE, readReport, readStoredReport, restoreStoredReport, run,
    internals: Object.freeze({
      OPERATIONAL_STORES, RELATIONSHIPS, NUMERIC_FIELDS, APP_DATABASE_PATTERN,
      SHADOW_DATABASE, MAX_TOTAL_RECORDS, canonicalize, keyToken,
      normalizeForCanonical, safeDatabaseLabel, compareSourceSchema, compareReadback,
      readSourceSnapshot, buildSourceManifest, createEphemeralHmacKey, relationshipEntries, buildRelationshipKeyIndex, MAX_RELATIONSHIP_DIAGNOSTICS
    })
  });
  restoreStoredReport();
  if (!reportState.result) renderRows([]);
})();
