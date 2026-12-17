/* Stage 5B: resumable, bounded-memory, local-only Smart Shadow Verification. */
(() => {
  'use strict';

  // Stage 5B report/checkpoint compatibility marker; intentionally distinct from app build version.
  const STAGE5B_PROTOCOL_RELEASE = 'V9.3.68';
  const SHADOW_DATABASE = 'bakry_erp_stage5_shadow_probe.sqlite';
  const REPORT_KEY = 'bakry_erp_stage5b_smart_shadow_verification_v1';
  const CONTROL_DATABASE = 'bakry_erp_stage5b_control_v1';
  const CONTROL_STORE = 'runs';
  const CHECKPOINT_ID = 'active';
  const APP_DATABASE_PATTERN = /^bakry_erp_local(?:_offline|_tenant_[a-f0-9]{32})?$/i;
  const OPERATIONAL_STORES = Object.freeze([
    'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales',
    'installments', 'transactions', 'supplier_dues', 'audit_logs', 'branches',
    'defaults', 'traffic', 'notifications', 'collection_notes', 'outgoing_records'
  ]);
  const RELATIONSHIPS = Object.freeze([
    ['sales', 'customerId', 'customers'],
    ['sales', 'unitId', 'units'],
    ['units', 'productId', 'products'],
    ['units', 'supplierId', 'suppliers'],
    ['products', 'supplierId', 'suppliers'],
    ['installments', 'saleId', 'sales'],
    ['collection_notes', 'saleId', 'sales'],
    ['transactions', 'saleId', 'sales'],
    ['supplier_dues', 'supplierId', 'suppliers']
  ]);
  const NUMERIC_FIELDS = Object.freeze({
    sales: ['total', 'totalAmount', 'grandTotal', 'subtotal', 'downPayment', 'paidAmount', 'remaining', 'remainingAmount', 'discount', 'salePrice', 'originalPrice'],
    installments: ['amount', 'paidAmount', 'remaining'],
    transactions: ['amount', 'debit', 'credit'],
    supplier_dues: ['amount', 'totalAmount', 'paidAmount', 'remaining'],
    products: ['price', 'cost', 'quantity', 'stock'],
    units: ['cost', 'soldPrice']
  });
  const ZERO_HASH = '0'.repeat(64);
  const MAX_RELATIONSHIP_DIAGNOSTICS = 100;
  const engine = window.BakrySmartProcessingEngine;
  const reportState = { result: null, running: false, pauseRequested: false };
  let activeCheckpoint = null;
  const $ = id => document.getElementById(id);
  const runButton = $('stage5b-run');
  const pauseButton = $('stage5b-pause');
  const discardButton = $('stage5b-discard');
  const status = $('stage5b-status');
  const results = $('stage5b-results');
  const progressBar = $('stage5b-progress-bar');
  const progressText = $('stage5b-progress-text');

  function emitChanged() { try { window.dispatchEvent(new CustomEvent('bakry:stage5-updated')); } catch (_) {} }
  function setStatus(message) { if (status) status.textContent = message; }

  async function requestStoragePersistence() {
    const storage = navigator?.storage;
    let before = false;
    let requestSupported = typeof storage?.persist === 'function';
    let requestAttempted = false;
    let requestGranted = null;
    let after = false;
    try { before = typeof storage?.persisted === 'function' ? Boolean(await storage.persisted()) : false; } catch (_) {}
    if (!before && requestSupported) {
      requestAttempted = true;
      try { requestGranted = Boolean(await storage.persist()); } catch (_) { requestGranted = false; }
    }
    try { after = typeof storage?.persisted === 'function' ? Boolean(await storage.persisted()) : false; } catch (_) {}
    return { before, requestSupported, requestAttempted, requestGranted, persisted: after };
  }
  function setProgress(progress) {
    if (progressBar) progressBar.style.width = `${Math.max(0, Math.min(100, progress.percent || 0))}%`;
    if (progressText) progressText.textContent = `${progress.processed || 0} / ${progress.total || 0} سجل · ${progress.percent || 0}% · المتبقي ${progress.remaining ?? 0} · الوقت المتوقع ${progress.eta || 'يُحسب'}`;
  }
  function renderRows(items) {
    if (!results) return;
    results.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'لم يبدأ الفحص الذكي بعد.';
      results.append(empty);
      return;
    }
    for (const item of items) {
      const row = document.createElement('div');
      row.className = `result-row result-${item.state || 'pass'}`;
      const copy = document.createElement('div');
      const title = document.createElement('span');
      title.className = 'result-name'; title.textContent = item.name;
      const detail = document.createElement('span');
      detail.className = 'result-detail'; detail.textContent = item.detail || '';
      copy.append(title, detail);
      const badge = document.createElement('span');
      badge.className = 'result-state';
      badge.textContent = item.state === 'fail' ? 'فشل' : item.state === 'warn' ? 'مراجعة' : 'نجح';
      row.append(copy, badge); results.append(row);
    }
  }
  function readReport() { return Object.freeze({ release: STAGE5B_PROTOCOL_RELEASE, phase: 'Stage 5B — Smart Shadow Verification', ...reportState.result }); }
  function readStoredReport() { try { return JSON.parse(localStorage.getItem(REPORT_KEY) || 'null'); } catch (_) { return null; } }
  function persistReport() {
    try { localStorage.setItem(REPORT_KEY, JSON.stringify(readReport())); } catch (_) {}
    emitChanged();
  }
  function restoreStoredReport() {
    const saved = readStoredReport();
    if (!saved || saved.release !== STAGE5B_PROTOCOL_RELEASE || !saved.testedAt) return false;
    reportState.result = saved;
    renderRows(saved.rows || []);
    setStatus(`تم استعادة تقرير Stage 5B المحفوظ بتاريخ ${saved.testedAt}. هذه ليست إعادة تشغيل للفحص.`);
    const completed = saved.reportComplete === true && ['passed', 'review-required'].includes(saved.status);
    const processed = Number(saved.sourceRecordCount || 0);
    setProgress({ processed: completed ? processed : 0, total: completed ? processed : 0,
      percent: completed ? 100 : 0, remaining: completed ? 0 : null, eta: completed ? 'مكتمل' : 'لم يكتمل' });
    emitChanged();
    return true;
  }

  function normalize(value, ancestors = new WeakSet()) {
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
    if (typeof value === 'function' || typeof value === 'symbol') throw new TypeError('نوع قيمة غير مدعوم داخل سجل تشغيلي.');
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) throw new TypeError('يوجد تاريخ غير صالح داخل سجل تشغيلي.');
      return { $type: 'date', value: value.toISOString() };
    }
    if (value instanceof ArrayBuffer) return { $type: 'array-buffer', value: hex(new Uint8Array(value)) };
    if (ArrayBuffer.isView(value)) return { $type: value.constructor?.name || 'typed-array', value: hex(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    if (typeof value !== 'object') throw new TypeError('نوع سجل غير مدعوم في الفحص الذكي.');
    if (ancestors.has(value)) throw new TypeError('تم العثور على مرجع دائري داخل سجل تشغيلي.');
    ancestors.add(value);
    try {
      if (Array.isArray(value)) return value.map(item => normalize(item, ancestors));
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) throw new TypeError(`نوع كائن غير مدعوم (${value.constructor?.name || 'unknown'}).`);
      const output = {};
      for (const key of Object.keys(value).sort()) output[key] = normalize(value[key], ancestors);
      return output;
    } finally { ancestors.delete(value); }
  }
  function canonicalize(value) { return JSON.stringify(normalize(value)); }
  function hex(bytes) { return Array.from(bytes, item => item.toString(16).padStart(2, '0')).join(''); }
  function keyToken(key) { return canonicalize(key); }
  function pathValue(value, path) { return String(path || '').split('.').reduce((current, part) => current == null ? undefined : current[part], value); }
  function schemaKeyPath(path) { return Array.isArray(path) ? path.map(String) : path == null ? null : String(path); }
  function safeLabel(name, ordinal = 1) {
    const normalized = String(name || '').toLowerCase();
    if (normalized === 'bakry_erp_local') return 'قاعدة التشغيل المحلية الأساسية';
    if (normalized === 'bakry_erp_local_offline') return 'قاعدة التشغيل المحلية دون اتصال';
    if (normalized.startsWith('bakry_erp_local_tenant_')) return `قاعدة منشأة محلية (معرّف مخفي ${ordinal})`;
    return `قاعدة Bakry محلية (${ordinal})`;
  }
  async function createHmacKey() {
    if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) throw new Error('المتصفح لا يوفر Web Crypto الآمن اللازم للفحص.');
    const raw = new Uint8Array(32); crypto.getRandomValues(raw);
    try { return await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); }
    finally { raw.fill(0); }
  }
  async function hmac(key, value) {
    const bytes = new TextEncoder().encode(typeof value === 'string' ? value : canonicalize(value));
    return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes)));
  }
  async function chain(key, previous, fields) { return hmac(key, `${previous}|${fields.join('|')}`); }
  function numericMetrics(storeName, record) {
    const output = {};
    for (const field of NUMERIC_FIELDS[storeName] || []) {
      if (Object.prototype.hasOwnProperty.call(record, field) && typeof record[field] === 'number' && Number.isFinite(record[field])) output[field] = record[field];
    }
    return output;
  }
  function contentWithoutPrimaryKey(record, keyPath) {
    if (typeof keyPath !== 'string' || !Object.prototype.hasOwnProperty.call(record, keyPath)) return canonicalize(record);
    const copy = {};
    for (const key of Object.keys(record)) if (key !== keyPath) copy[key] = record[key];
    return canonicalize(copy);
  }
  function scalarKey(value) {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return null;
  }
  function newKeyIndex() { return { exact: new Set(), normalized: new Map(), keyRoot: ZERO_HASH, count: 0 }; }
  function addKey(index, key) {
    const token = keyToken(key);
    if (index.exact.has(token)) throw new Error('تم اكتشاف مفتاح أساسي متكرر أثناء جرد المخزن.');
    index.exact.add(token);
    const scalar = scalarKey(key);
    if (scalar !== null) {
      if (!index.normalized.has(scalar)) index.normalized.set(scalar, new Set());
      index.normalized.get(scalar).add(typeof key);
    }
    index.count += 1;
    return token;
  }
  function relationEntries(storeName, record, keyIndexes) {
    const entries = []; let checked = 0; let dangling = 0;
    for (const [from, field, to] of RELATIONSHIPS) {
      if (from !== storeName || !Object.prototype.hasOwnProperty.call(record, field)) continue;
      const value = record[field];
      if (value === null || value === undefined || value === '') continue;
      if (!['string', 'number'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value))) {
        throw new TypeError(`العلاقة ${storeName}.${field} ليست مفتاحًا نصيًا أو رقميًا؛ أوقفنا التخمين.`);
      }
      checked += 1;
      const target = keyIndexes[to];
      const exists = target?.exact.has(keyToken(value)) === true;
      const normalized = scalarKey(value);
      const candidates = !exists && normalized !== null && target?.normalized.has(normalized)
        ? [...target.normalized.get(normalized)].filter(type => type !== typeof value) : [];
      if (!exists) dangling += 1;
      entries.push({ field, targetStore: to, exists, referenceType: typeof value, candidateKeyTypes: candidates });
    }
    return { entries, checked, dangling };
  }

  let controlDbPromise = null;
  function openControlDatabase() {
    if (controlDbPromise) return controlDbPromise;
    controlDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(CONTROL_DATABASE, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CONTROL_STORE)) db.createObjectStore(CONTROL_STORE, { keyPath: 'id' });
      };
      request.onerror = () => reject(request.error || new Error('تعذر فتح مخزن نقاط الاستكمال المحلي.'));
      request.onsuccess = () => resolve(request.result);
      request.onblocked = () => reject(new Error('قاعدة نقاط الاستكمال محجوبة من تبويب آخر. أغلق صفحة الفحص المكررة ثم أعد المحاولة.'));
    });
    return controlDbPromise;
  }
  async function controlGet() {
    const db = await openControlDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONTROL_STORE, 'readonly');
      const request = tx.objectStore(CONTROL_STORE).get(CHECKPOINT_ID);
      request.onsuccess = () => resolve(request.result?.checkpoint || null);
      request.onerror = () => reject(request.error || new Error('تعذرت قراءة نقطة الاستكمال.'));
    });
  }
  async function controlPut(checkpoint) {
    const db = await openControlDatabase();
    // Runtime key indexes contain raw local primary keys and stay in memory only.
    const { _keyIndexes, ...safeCheckpoint } = checkpoint;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONTROL_STORE, 'readwrite');
      tx.objectStore(CONTROL_STORE).put({ id: CHECKPOINT_ID, checkpoint: safeCheckpoint });
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('تعذر حفظ نقطة الاستكمال.'));
    });
  }
  async function controlDelete() {
    const db = await openControlDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONTROL_STORE, 'readwrite');
      tx.objectStore(CONTROL_STORE).delete(CHECKPOINT_ID);
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('تعذر حذف نقطة استكمال Stage 5B.'));
    });
  }

  async function resolveFromStage4(plan, keyForFingerprint = null, expectedNameFingerprint = null) {
    if (!indexedDB || typeof indexedDB.databases !== 'function') throw new Error('المتصفح لا يدعم تعداد قواعد IndexedDB الحالية. لم نحاول فتح قاعدة بديلة.');
    const list = await indexedDB.databases();
    const candidates = (Array.isArray(list) ? list : []).filter(item => item?.name && APP_DATABASE_PATTERN.test(item.name)).sort((a, b) => a.name.localeCompare(b.name));
    let tenantOrdinal = 0;
    const labeled = candidates.map(item => {
      const isTenant = item.name.toLowerCase().startsWith('bakry_erp_local_tenant_');
      return { ...item, safeLabel: safeLabel(item.name, isTenant ? ++tenantOrdinal : 1) };
    });
    const matches = [];
    for (const item of labeled) {
      if (item.safeLabel !== plan.sourceDatabaseLabel || Number(item.version || 0) !== Number(plan.sourceDatabaseVersion)) continue;
      if (expectedNameFingerprint && keyForFingerprint) {
        if (await hmac(keyForFingerprint, item.name) !== expectedNameFingerprint) continue;
      }
      matches.push({ name: item.name, version: Number(item.version || 0), label: plan.sourceDatabaseLabel });
    }
    if (matches.length !== 1) throw new Error(matches.length ? 'وجدنا أكثر من قاعدة تطابق تقرير Stage 4؛ أوقفنا الاختيار حتى لا نفحص قاعدة خاطئة.' : 'لم تعد قاعدة Brave المطابقة لتقرير Stage 4 موجودة أو تغير إصدارها.');
    return matches[0];
  }
  async function openExistingSource(name) {
    const list = await indexedDB.databases();
    if (!(list || []).some(item => item?.name === name) || !APP_DATABASE_PATTERN.test(name)) throw new Error('قاعدة المصدر لم تعد موجودة؛ لم نحاول إنشاء قاعدة بديلة.');
    return new Promise((resolve, reject) => {
      let settled = false; let upgradeSeen = false;
      const request = indexedDB.open(name);
      const timer = setTimeout(() => {
        if (settled) return; settled = true;
        try { request.result?.close(); } catch (_) {}
        reject(new Error('انتهت مهلة فتح قاعدة المصدر. لم يتم إنشاء قاعدة جديدة.'));
      }, 12000);
      request.onupgradeneeded = () => { upgradeSeen = true; try { request.transaction.abort(); } catch (_) {} };
      request.onerror = () => { if (settled) return; settled = true; clearTimeout(timer); reject(request.error || new Error('تعذر فتح قاعدة المصدر.')); };
      request.onsuccess = () => {
        const db = request.result;
        if (settled || upgradeSeen) { db.close(); return; }
        if (db.version !== (list.find(item => item.name === name)?.version || db.version)) { db.close(); settled = true; clearTimeout(timer); reject(new Error('تغير إصدار قاعدة المصدر أثناء الفتح.')); return; }
        settled = true; clearTimeout(timer); resolve(db);
      };
    });
  }
  function inspectSource(db) {
    const available = Array.from(db.objectStoreNames || []).map(String);
    const missing = OPERATIONAL_STORES.filter(name => !available.includes(name));
    if (missing.length) throw new Error(`مخازن تشغيلية ناقصة: ${missing.join('، ')}.`);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OPERATIONAL_STORES, 'readonly');
      const counts = {}; const schema = {}; let countRequests = 0; let failed = false;
      const fail = error => { if (!failed) { failed = true; try { tx.abort(); } catch (_) {} reject(error); } };
      for (const name of OPERATIONAL_STORES) {
        const store = tx.objectStore(name);
        schema[name] = { keyPath: schemaKeyPath(store.keyPath), autoIncrement: Boolean(store.autoIncrement), indexes: Array.from(store.indexNames || []).map(String).sort() };
        const request = store.count();
        request.onerror = () => fail(new Error(`تعذر عد سجلات مخزن ${name}.`));
        request.onsuccess = () => { counts[name] = Number(request.result || 0); countRequests += 1; };
      }
      tx.oncomplete = () => { if (!failed && countRequests === OPERATIONAL_STORES.length) resolve({ counts, schema, total: Object.values(counts).reduce((a, b) => a + b, 0) }); };
      tx.onerror = tx.onabort = () => { if (!failed) reject(tx.error || new Error('فشلت معاملة الجرد readonly.')); };
    });
  }
  function comparePlan(meta, plan) {
    if (!plan || plan.decision !== 'ready-for-stage-5-shadow-verification') throw new Error('لا توجد خطة Stage 4 جاهزة؛ شغّل جرد المصدر أولًا.');
    const plannedCounts = new Map((plan.stores || []).map(item => [item.store, Number(item.count)]));
    const countDiff = OPERATIONAL_STORES.filter(name => plannedCounts.get(name) !== meta.counts[name]);
    if (countDiff.length) throw new Error(`تغيرت أعداد السجلات منذ Stage 4 في: ${countDiff.join('، ')}. لم نبدأ الفحص.`);
    const plannedSchema = new Map((plan.schema || []).map(item => [item.name, item]));
    const schemaDiff = [];
    for (const name of OPERATIONAL_STORES) {
      const previous = plannedSchema.get(name); const current = meta.schema[name];
      if (!previous || canonicalize(previous.keyPath) !== canonicalize(current.keyPath)
        || Boolean(previous.autoIncrement) !== current.autoIncrement
        || canonicalize((previous.indexes || []).map(String).sort()) !== canonicalize(current.indexes)) schemaDiff.push(name);
    }
    if (schemaDiff.length) throw new Error(`تغير مخطط المخازن منذ Stage 4: ${schemaDiff.join('، ')}.`);
    if (plan.unmappedStores?.length || plan.absentOperationalStores?.length) throw new Error('خطة Stage 4 تحتوي مخازن غير معروفة أو ناقصة.');
  }
  function readStoreBatch(db, storeName, afterKey, limit, keysOnly = false) {
    return new Promise((resolve, reject) => {
      let tx; let request; let failed = false; const items = []; let lastKey = afterKey;
      try {
        tx = db.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        const range = afterKey === null || afterKey === undefined ? undefined : IDBKeyRange.lowerBound(afterKey, true);
        request = keysOnly ? store.openKeyCursor(range, 'next') : store.openCursor(range, 'next');
      } catch (error) { reject(error); return; }
      request.onerror = () => { failed = true; reject(request.error || new Error(`تعذرت قراءة دفعة ${storeName}.`)); };
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor || items.length >= limit) return;
        lastKey = cursor.primaryKey;
        items.push(keysOnly ? { key: cursor.primaryKey } : { key: cursor.primaryKey, value: cursor.value });
        cursor.continue();
      };
      tx.oncomplete = () => { if (!failed) resolve({ items, nextCursor: items.length ? lastKey : afterKey }); };
      tx.onerror = tx.onabort = () => { if (!failed) reject(tx.error || new Error(`أُلغيت معاملة قراءة ${storeName}.`)); };
    });
  }
  async function buildKeyIndexes(db, total, onProgress) {
    const keyIndexes = Object.fromEntries(OPERATIONAL_STORES.map(name => [name, newKeyIndex()]));
    let processed = 0;
    for (const storeName of OPERATIONAL_STORES) {
      const index = keyIndexes[storeName]; let cursor = null;
      await engine.runBatches({
        operationId: `stage5b-key-index-${storeName}`, total,
        initialBatchSize: engine.estimateBatchSize(),
        getBatch: (after, size) => readStoreBatch(db, storeName, after, size, true),
        processBatch: async items => {
          for (const item of items) {
            const token = addKey(index, item.key);
            index.keyRoot = await chain(activeCheckpoint.cryptoKey, index.keyRoot, [token]);
          }
          processed += items.length;
        },
        initialCursor: cursor,
        minBatchSize: 24, maxBatchSize: 320, targetMs: 35, maxRetries: 0,
        onProgress: p => {
          const overallProcessed = Math.min(total, processed);
          onProgress?.({ ...p, processed: overallProcessed, total,
            remaining: Math.max(0, total - overallProcessed),
            percent: total ? Math.round(overallProcessed / total * 1000) / 10 : 100 });
        }
      });
    }
    return keyIndexes;
  }
  function addDiagnostic(checkpoint, storeName, ordinal, key, relationship) {
    checkpoint.danglingRelationships += 1;
    const classification = relationship.candidateKeyTypes.length ? 'possible-key-type-mismatch' : 'target-key-not-found';
    const groupKey = `${storeName}.${relationship.field}->${relationship.targetStore}|${classification}`;
    const group = checkpoint.relationshipGroups[groupKey] || {
      sourceStore: storeName, sourceField: relationship.field, targetStore: relationship.targetStore,
      classification, count: 0, candidateTargetKeyTypes: []
    };
    group.count += 1;
    for (const type of relationship.candidateKeyTypes) if (!group.candidateTargetKeyTypes.includes(type)) group.candidateTargetKeyTypes.push(type);
    checkpoint.relationshipGroups[groupKey] = group;
    if (checkpoint.relationshipDiagnostics.length < MAX_RELATIONSHIP_DIAGNOSTICS) {
      checkpoint.relationshipDiagnostics.push({
        sourceStore: storeName, sourceField: relationship.field, targetStore: relationship.targetStore,
        sourceRecordOrdinal: ordinal, sourceRecordKeyFingerprint: key.slice(0, 16),
        referenceValueType: relationship.referenceType, classification,
        candidateTargetKeyTypes: relationship.candidateKeyTypes
      });
    }
  }
  async function makeRow(checkpoint, storeName, ordinal, item, keyIndex, keyIndexes) {
    const record = item.value;
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error(`يوجد سجل غير كائني في مخزن ${storeName}.`);
    const keyPath = keyIndex.keyPath;
    if (keyToken(pathValue(record, keyPath)) !== keyToken(item.key)) throw new Error(`المفتاح الأساسي داخل سجل ${storeName} لا يطابق مفتاح IndexedDB.`);
    const recordKeyHmac = await hmac(checkpoint.cryptoKey, keyToken(item.key));
    const recordCanonical = canonicalize(record);
    const recordHmac = await hmac(checkpoint.cryptoKey, recordCanonical);
    const relations = relationEntries(storeName, record, keyIndexes);
    const relationshipHmac = await hmac(checkpoint.cryptoKey, relations.entries);
    const metrics = numericMetrics(storeName, record);
    const numericHmac = await hmac(checkpoint.cryptoKey, metrics);
    const contentHmac = await hmac(checkpoint.cryptoKey, contentWithoutPrimaryKey(record, keyPath));
    return {
      row: { storeName, ordinal, recordKeyHmac, recordHmac, relationshipHmac, numericHmac, contentHmac },
      relations, metricCount: Object.keys(metrics).length, estimatedBytes: new TextEncoder().encode(recordCanonical).byteLength
    };
  }
  function updateProgressUi(progress, phaseLabel) {
    setProgress(progress);
    setStatus(`${phaseLabel} — ${progress.processed} من ${progress.total} · دفعة ${progress.batchSize} · ${progress.recordsPerSecond} سجل/ثانية · المتبقي ${progress.eta}`);
  }
  async function runStoreScan(db, checkpoint, storeName, storeIndex) {
    const storeState = checkpoint.storeStates[storeName] || {
      recordCount: 0, rootHmac: ZERO_HASH, numericSummaryHmac: ZERO_HASH,
      relationshipChecks: 0, danglingRelationships: 0, numericMetricCount: 0,
      keyIndexHmac: checkpoint.keyIndexes[storeName].keyRoot,
      lastKey: null, nextOrdinal: 1, batchSize: engine.estimateBatchSize()
    };
    const total = checkpoint.meta.counts[storeName];
    const processedBefore = storeState.recordCount;
    const priorStoresCompleted = OPERATIONAL_STORES.slice(0, storeIndex).reduce((sum, name) => sum + (checkpoint.storeStates[name]?.recordCount || 0), 0);
    const storeKeyPath = checkpoint.meta.schema[storeName].keyPath;
    if (typeof storeKeyPath !== 'string') throw new Error(`المخزن ${storeName} يستخدم مسار مفتاح غير نصي بسيط؛ يحتاج mapping صريح قبل المتابعة.`);
    checkpoint.keyIndexes[storeName].keyPath = storeKeyPath;
    const initialState = { cursor: storeState.lastKey, processed: processedBefore, batchSize: storeState.batchSize, batchCount: storeState.batchCount || 0 };
    await engine.runBatches({
      operationId: `stage5b-records-${storeName}-${checkpoint.runId}`,
      total,
      state: initialState,
      minBatchSize: 24,
      maxBatchSize: 256,
      targetMs: 50,
      targetBatchBytes: 1024 * 1024,
      maxRetries: 2,
      shouldPause: () => reportState.pauseRequested,
      getBatch: (afterKey, size) => readStoreBatch(db, storeName, afterKey, size, false),
      processBatch: async (items, batchInfo) => {
        const rows = [];
        let root = storeState.rootHmac;
        let numericRoot = storeState.numericSummaryHmac;
        let relationshipChecks = storeState.relationshipChecks;
        let dangling = storeState.danglingRelationships;
        let metricCount = storeState.numericMetricCount;
        let ordinal = storeState.nextOrdinal;
        let estimatedBytes = 0;
        const pendingDiagnostics = [];
        for (const item of items) {
          let built;
          try { built = await makeRow(checkpoint, storeName, ordinal, item, checkpoint._keyIndexes[storeName], checkpoint._keyIndexes); }
          catch (error) { throw new Error(`مخزن ${storeName} · السجل رقم ${ordinal}: ${error.message}`); }
          estimatedBytes += built.estimatedBytes;
          rows.push(built.row);
          root = await chain(checkpoint.cryptoKey, root, [String(ordinal), built.row.recordKeyHmac, built.row.recordHmac, built.row.relationshipHmac, built.row.numericHmac, built.row.contentHmac]);
          numericRoot = await chain(checkpoint.cryptoKey, numericRoot, [String(ordinal), built.row.numericHmac]);
          relationshipChecks += built.relations.checked;
          dangling += built.relations.dangling;
          metricCount += built.metricCount;
          for (const relationship of built.relations.entries.filter(entry => !entry.exists)) {
            pendingDiagnostics.push({ ordinal, recordKeyHmac: built.row.recordKeyHmac, relationship });
          }
          ordinal += 1;
        }
        await window.BakrySQLiteBridge.request('stage5b-shadow-write-batch', {
          databaseName: SHADOW_DATABASE, runId: checkpoint.runId, rows
        }, 90000);
        // Commit diagnostics only after SQLite confirms the idempotent batch write.
        // A failed request/retry must never count the same relationship twice.
        for (const item of pendingDiagnostics) addDiagnostic(checkpoint, storeName, item.ordinal, item.recordKeyHmac, item.relationship);
        storeState.rootHmac = root;
        storeState.numericSummaryHmac = numericRoot;
        storeState.relationshipChecks = relationshipChecks;
        storeState.danglingRelationships = dangling;
        storeState.numericMetricCount = metricCount;
        storeState.recordCount += items.length;
        storeState.nextOrdinal = ordinal;
        storeState.lastKey = batchInfo.nextCursor;
        storeState.batchSize = batchInfo.batchSize;
        storeState.batchCount = batchInfo.batchOrdinal;
        checkpoint.storeStates[storeName] = storeState;
        checkpoint.storeIndex = storeIndex;
        checkpoint.phase = 'hashing';
        checkpoint.updatedAt = new Date().toISOString();
        return { estimatedBytes };
      },
      onCheckpoint: async state => {
        storeState.lastKey = state.cursor;
        storeState.batchSize = state.batchSize;
        storeState.batchCount = state.batchCount;
        await controlPut(checkpoint);
      },
      onProgress: progress => {
        const overallProcessed = priorStoresCompleted + progress.processed;
        updateProgressUi({ ...progress, processed: overallProcessed, total: checkpoint.meta.total, remaining: Math.max(0, checkpoint.meta.total - overallProcessed), percent: checkpoint.meta.total ? Math.round(overallProcessed / checkpoint.meta.total * 1000) / 10 : 100 }, `فحص سجلات ${storeName}`);
      }
    });
    if (storeState.recordCount !== total) throw new Error(`عدد سجلات ${storeName} بعد المعالجة (${storeState.recordCount}) لا يطابق الجرد (${total}).`);
    storeState.lastKey = null;
    checkpoint.storeStates[storeName] = storeState;
    checkpoint.storeIndex = storeIndex + 1;
    checkpoint.updatedAt = new Date().toISOString();
    await controlPut(checkpoint);
  }
  function storeSummaries(checkpoint) {
    return OPERATIONAL_STORES.map(storeName => {
      const state = checkpoint.storeStates[storeName] || {
        recordCount: 0, rootHmac: ZERO_HASH, numericSummaryHmac: ZERO_HASH,
        relationshipChecks: 0, danglingRelationships: 0, numericMetricCount: 0,
        keyIndexHmac: checkpoint.keyIndexes[storeName].keyRoot
      };
      return {
        storeName, recordCount: state.recordCount, rootHmac: state.rootHmac,
        relationshipChecks: state.relationshipChecks, danglingRelationships: state.danglingRelationships,
        numericMetricCount: state.numericMetricCount, numericSummaryHmac: state.numericSummaryHmac,
        keyIndexHmac: state.keyIndexHmac
      };
    });
  }
  async function summaryFingerprint(checkpoint, summaries) { return hmac(checkpoint.cryptoKey, summaries); }
  async function revalidateSource(db, checkpoint) {
    setStatus('فحص الثبات: إعادة جرد مفاتيح المصدر للتحقق من عدم تغير مجموعة السجلات...');
    const secondIndexes = await buildKeyIndexes(db, checkpoint.meta.total, p => updateProgressUi(p, 'إعادة التحقق من مفاتيح المصدر'));
    for (const name of OPERATIONAL_STORES) {
      if (secondIndexes[name].count !== checkpoint.keyIndexes[name].count || secondIndexes[name].keyRoot !== checkpoint.keyIndexes[name].keyRoot) {
        throw new Error(`تغيرت مفاتيح مخزن ${name} أثناء الفحص؛ أوقفنا النتيجة ولم نعتمد لقطة غير متسقة.`);
      }
      secondIndexes[name].keyPath = checkpoint.meta.schema[name].keyPath;
    }
    const summaries = storeSummaries(checkpoint);
    let validatedBefore = 0;
    for (const storeName of OPERATIONAL_STORES) {
      const expected = summaries.find(item => item.storeName === storeName);
      let root = ZERO_HASH; let numericRoot = ZERO_HASH; let count = 0; let relChecks = 0; let dangling = 0; let metricCount = 0; let cursor = null;
      await engine.runBatches({
        operationId: `stage5b-revalidate-${storeName}-${checkpoint.runId}`,
        total: checkpoint.meta.counts[storeName], initialBatchSize: engine.estimateBatchSize(),
        minBatchSize: 24, maxBatchSize: 256, targetMs: 50, targetBatchBytes: 1024 * 1024, maxRetries: 0,
        getBatch: (after, size) => readStoreBatch(db, storeName, after, size, false),
        shouldPause: () => reportState.pauseRequested,
        processBatch: async items => {
          for (const item of items) {
            const built = await makeRow(checkpoint, storeName, count + 1, item, secondIndexes[storeName], secondIndexes);
            root = await chain(checkpoint.cryptoKey, root, [String(count + 1), built.row.recordKeyHmac, built.row.recordHmac, built.row.relationshipHmac, built.row.numericHmac, built.row.contentHmac]);
            numericRoot = await chain(checkpoint.cryptoKey, numericRoot, [String(count + 1), built.row.numericHmac]);
            relChecks += built.relations.checked; dangling += built.relations.dangling; metricCount += built.metricCount; count += 1;
          }
        },
        onProgress: p => {
          const overallProcessed = validatedBefore + p.processed;
          updateProgressUi({ ...p, processed: overallProcessed, total: checkpoint.meta.total,
            remaining: Math.max(0, checkpoint.meta.total - overallProcessed),
            percent: checkpoint.meta.total ? Math.round(overallProcessed / checkpoint.meta.total * 1000) / 10 : 100 },
          `إعادة التحقق من محتوى ${storeName}`);
        }
      });
      validatedBefore += count;
      if (count !== expected.recordCount || root !== expected.rootHmac || numericRoot !== expected.numericSummaryHmac
        || relChecks !== expected.relationshipChecks || dangling !== expected.danglingRelationships || metricCount !== expected.numericMetricCount) {
        throw new Error(`لم يثبت ثبات محتوى أو علاقات مخزن ${storeName} بين مرحلتي الفحص. لا نسمح بقرار تطابق.`);
      }
    }
    return true;
  }
  async function readbackAndCompare(checkpoint, summaries, expectedSummaryHmac) {
    const readbackStarted = Date.now();
    let readbackProcessed = 0;
    for (const summary of summaries) {
      let root = ZERO_HASH; let numericRoot = ZERO_HASH; let offset = 0; let count = 0;
      while (true) {
        const page = await window.BakrySQLiteBridge.request('stage5b-shadow-readback-page', {
          databaseName: SHADOW_DATABASE, runId: checkpoint.runId, storeName: summary.storeName, offset, limit: 256
        }, 90000);
        if (!Array.isArray(page.rows)) throw new Error(`قراءة SQLite العكسية لمخزن ${summary.storeName} غير صالحة.`);
        if (!page.rows.length) break;
        for (const row of page.rows) {
          const ordinal = Number(row.ordinal);
          if (ordinal !== count + 1) throw new Error(`يوجد ترتيب أو صف مفقود في قراءة SQLite العكسية لمخزن ${summary.storeName}.`);
          root = await chain(checkpoint.cryptoKey, root, [String(ordinal), row.recordKeyHmac, row.recordHmac, row.relationshipHmac, row.numericHmac, row.contentHmac]);
          numericRoot = await chain(checkpoint.cryptoKey, numericRoot, [String(ordinal), row.numericHmac]);
          count += 1;
        }
        offset += page.rows.length;
        readbackProcessed += page.rows.length;
        const elapsed = Date.now() - readbackStarted;
        const rate = elapsed > 0 ? readbackProcessed / (elapsed / 1000) : 0;
        const remainingMs = rate > 0 ? ((checkpoint.meta.total - readbackProcessed) / rate) * 1000 : null;
        updateProgressUi({ processed: readbackProcessed, total: checkpoint.meta.total,
          remaining: Math.max(0, checkpoint.meta.total - readbackProcessed),
          percent: checkpoint.meta.total ? Math.round(readbackProcessed / checkpoint.meta.total * 1000) / 10 : 100,
          batchSize: page.rows.length, recordsPerSecond: Math.round(rate * 10) / 10,
          eta: engine.formatDuration(remainingMs) }, `مطابقة SQLite التجريبية · ${summary.storeName}`);
        if (page.rows.length < 256) break;
      }
      if (count !== summary.recordCount || root !== summary.rootHmac || numericRoot !== summary.numericSummaryHmac) {
        throw new Error(`بصمات القراءة العكسية في SQLite لا تطابق المصدر داخل ${summary.storeName}.`);
      }
    }
    const inspect = await window.BakrySQLiteBridge.request('stage5b-shadow-inspect', { databaseName: SHADOW_DATABASE, runId: checkpoint.runId });
    if (inspect.integrityCheck !== 'ok' || !inspect.integrityPassed) throw new Error(`فشل SQLite PRAGMA integrity_check: ${inspect.integrityCheck || 'غير معروف'}.`);
    const totalRecords = summaries.reduce((sum, item) => sum + item.recordCount, 0);
    if (Number(inspect.recordCount) !== totalRecords || Number(inspect.storeCount) !== OPERATIONAL_STORES.length || inspect.summaryHmac !== expectedSummaryHmac) {
      throw new Error('ملخص أو عدد سجلات SQLite لا يطابق Manifest المصدر.');
    }
    if (!Array.isArray(inspect.stores) || inspect.stores.length !== summaries.length) throw new Error('ملخصات المخازن المحفوظة في SQLite غير مكتملة.');
    const persistedByName = new Map(inspect.stores.map(item => [item.storeName, item]));
    const persistedSummaries = OPERATIONAL_STORES.map(storeName => {
      const row = persistedByName.get(storeName);
      if (!row) throw new Error(`ملخص المخزن ${storeName} غير موجود في SQLite.`);
      return {
        storeName, recordCount: Number(row.recordCount), rootHmac: row.rootHmac,
        relationshipChecks: Number(row.relationshipChecks), danglingRelationships: Number(row.danglingRelationships),
        numericMetricCount: Number(row.numericMetricCount), numericSummaryHmac: row.numericSummaryHmac,
        keyIndexHmac: row.keyIndexHmac
      };
    });
    if (await summaryFingerprint(checkpoint, persistedSummaries) !== expectedSummaryHmac) {
      throw new Error('بصمة ملخصات المخازن المقروءة من SQLite لا تطابق بصمة المصدر.');
    }
    return inspect;
  }
  async function initializeCheckpoint(plan, source, meta, keyIndexes, key) {
    const sourceNameHmac = await hmac(key, source.name);
    const sourceSignature = await hmac(key, { sourceNameHmac, version: source.version, label: source.label, counts: meta.counts, schema: meta.schema });
    const checkpoint = {
      id: CHECKPOINT_ID, release: STAGE5B_PROTOCOL_RELEASE, runId: crypto.randomUUID(),
      cryptoKey: key, sourceNameHmac, sourceSignature, sourceLabel: source.label, sourceVersion: source.version,
      meta, phase: 'hashing', storeIndex: 0, storeStates: {},
      keyIndexes: Object.fromEntries(OPERATIONAL_STORES.map(name => [name, { count: keyIndexes[name].count, keyRoot: keyIndexes[name].keyRoot, keyPath: meta.schema[name].keyPath }])),
      relationshipGroups: {}, relationshipDiagnostics: [], danglingRelationships: 0,
      startedAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    await window.BakrySQLiteBridge.request('stage5b-shadow-begin', {
      databaseName: SHADOW_DATABASE, runId: checkpoint.runId, release: STAGE5B_PROTOCOL_RELEASE,
      sourceLabel: source.label, sourceVersion: source.version, sourceCount: meta.total,
      sourceSignature, createdAt: checkpoint.startedAt, resume: false
    });
    await controlPut(checkpoint);
    return checkpoint;
  }
  async function validateCheckpoint(checkpoint, plan, meta, source) {
    if (!checkpoint || checkpoint.release !== STAGE5B_PROTOCOL_RELEASE || !checkpoint.cryptoKey || !checkpoint.runId) return false;
    if (checkpoint.sourceLabel !== source.label || checkpoint.sourceVersion !== source.version) return false;
    const sourceNameHmac = await hmac(checkpoint.cryptoKey, source.name);
    if (sourceNameHmac !== checkpoint.sourceNameHmac) return false;
    const signature = await hmac(checkpoint.cryptoKey, { sourceNameHmac, version: source.version, label: source.label, counts: meta.counts, schema: meta.schema });
    return signature === checkpoint.sourceSignature;
  }
  async function prepareResume(checkpoint) {
    const result = await window.BakrySQLiteBridge.request('stage5b-shadow-begin', {
      databaseName: SHADOW_DATABASE, runId: checkpoint.runId, release: STAGE5B_PROTOCOL_RELEASE,
      sourceLabel: checkpoint.sourceLabel, sourceVersion: checkpoint.sourceVersion,
      sourceCount: checkpoint.meta.total, sourceSignature: checkpoint.sourceSignature,
      createdAt: checkpoint.startedAt, resume: true, resumePhase: checkpoint.phase
    });
    if (!result.resumed) throw new Error('تعذر استعادة ملف SQLite التجريبي المطابق لنقطة الاستكمال. احتفظنا بنقطة الاستكمال ولم نبدأ تشغيلًا جديدًا تلقائيًا.');
  }
  function buildResult(checkpoint, summaries, inspect, verification) {
    const diagnostics = checkpoint.relationshipDiagnostics;
    const hasAnomalies = checkpoint.danglingRelationships > 0 || inspect.duplicateRecords > 0;
    const rows = [
      { name: 'مطابقة مصدر Brave مع Stage 4', state: 'pass', detail: `${checkpoint.sourceLabel} · الإصدار ${checkpoint.sourceVersion} · ${checkpoint.meta.total.toLocaleString('en-US')} سجل.` },
      { name: 'فحص العلاقات بين المخازن', state: checkpoint.danglingRelationships ? 'warn' : 'pass', detail: `${summaries.reduce((s, x) => s + x.relationshipChecks, 0).toLocaleString('en-US')} علاقة مفحوصة · ${checkpoint.danglingRelationships.toLocaleString('en-US')} علاقة غير متطابقة.` },
      { name: 'كشف التكرارات', state: inspect.duplicateRecords ? 'warn' : 'pass', detail: `${Number(inspect.duplicateRecords || 0).toLocaleString('en-US')} سجلًا ضمن بصمات محتوى مكررة بعد استبعاد المفتاح الأساسي.` },
      { name: 'إعادة التحقق من ثبات المصدر', state: 'pass', detail: 'أعيدت قراءة المفاتيح وأجسام السجلات على دفعات، وتطابقت بصمات المخازن قبل وبعد الفحص.' },
      { name: 'مطابقة قراءة SQLite العكسية', state: 'pass', detail: `${verification.recordCount.toLocaleString('en-US')} بصمة · ${verification.storeCount} مخزن.` },
      { name: 'SQLite Integrity Check', state: 'pass', detail: `PRAGMA integrity_check: ${verification.integrityCheck}.` },
      { name: 'حماية قاعدة التشغيل', state: 'pass', detail: 'IndexedDB بقيت للقراءة فقط؛ لا حذف أو تعديل أو نقل لسجلات حقيقية.' },
      { name: 'استمرارية نقاط الاستكمال', state: checkpoint.storagePersistent ? 'pass' : 'warn', detail: checkpoint.storagePersistent ? 'تم طلب حماية التخزين والتحقق من navigator.storage.persisted() وأعلن المتصفح أن التخزين مستمر.' : `طلب الحماية: ${checkpoint.storagePersistenceRequestAttempted ? (checkpoint.storagePersistenceRequestGranted ? 'مُنح' : 'لم يُمنح') : 'غير مطلوب/غير مدعوم'}؛ navigator.storage.persisted() ما زالت false، لذلك لا نعتبر التخزين دائمًا.` }
    ];
    if (diagnostics.length) {
      for (const item of diagnostics.slice(0, 20)) {
        rows.push({
          name: `علاقة تحتاج مراجعة: ${item.sourceStore}.${item.sourceField} ← ${item.targetStore}`,
          state: 'warn',
          detail: `موضع السجل ${item.sourceRecordOrdinal} · نوع المرجع ${item.referenceValueType} · بصمة السجل ${item.sourceRecordKeyFingerprint} · ${item.classification === 'possible-key-type-mismatch' ? `مرشح اختلاف نوع المفتاح: ${(item.candidateTargetKeyTypes || []).join('، ')}` : 'المفتاح الهدف غير موجود'}.`
        });
      }
    }
    if (checkpoint.danglingRelationships > diagnostics.length) rows.push({ name: 'تفاصيل علاقات إضافية', state: 'warn', detail: `هناك ${checkpoint.danglingRelationships - diagnostics.length} علاقة أخرى غير مطابقة لم تعرض تفاصيلها الفردية.` });
    rows.push({ name: 'قرار Stage 5B', state: hasAnomalies ? 'warn' : 'pass', detail: hasAnomalies ? 'الفحص اكتمل، لكن توجد علاقات أو تكرارات تحتاج مراجعة في Stage 5C. لا يُسمح بالترحيل.' : 'اجتاز الفحص الذكي والمقارنة. هذا لا يفعّل الترحيل؛ النسخ الاحتياطي والاستعادة والرجوع الآمن ما زالت شروطًا لاحقة.' });
    return {
      testedAt: new Date().toISOString(), status: hasAnomalies ? 'review-required' : 'passed', reportStatus: 'completed', reportComplete: true,
      runId: checkpoint.runId, sourceDatabaseLabel: checkpoint.sourceLabel, sourceDatabaseVersion: checkpoint.sourceVersion,
      sourceRecordCount: checkpoint.meta.total, sourceStoreCount: OPERATIONAL_STORES.length,
      sourceReadMode: 'readonly-chunked-two-pass', sourceRecordBodiesRead: true, businessDataRead: true,
      businessDataMutated: false, businessDataWritten: false, sourceDatabaseMutated: false,
      sourceRecordBodiesPersisted: false, actualRecordsCopied: false, liveWritesEnabled: false,
      shadowDatabase: SHADOW_DATABASE, hashManifestPersisted: true,
      duplicateRecords: Number(inspect.duplicateRecords || 0), duplicatePrimaryKeys: 0,
      relationshipChecks: summaries.reduce((s, x) => s + x.relationshipChecks, 0),
      danglingRelationships: checkpoint.danglingRelationships, numericMetricCount: summaries.reduce((s, x) => s + x.numericMetricCount, 0),
      relationshipDiagnostics: diagnostics, relationshipDiagnosticSummary: Object.values(checkpoint.relationshipGroups),
      relationshipDiagnosticsTotal: checkpoint.danglingRelationships,
      relationshipDiagnosticsTruncated: Math.max(0, checkpoint.danglingRelationships - diagnostics.length),
      recordFingerprintsMatched: true, relationshipFingerprintsMatched: true,
      numericFingerprintsMatched: true, summaryFingerprintMatched: true,
      sourceRevalidationPassed: true, sourceConsistency: 'two-pass-optimistic-verification',
      adaptiveBatching: true, batchSizeByDeviceTimeAndPayload: true, resumeSupported: true, progressCheckpointed: true,
      storagePersistent: Boolean(checkpoint.storagePersistent),
      storagePersistenceRequestSupported: Boolean(checkpoint.storagePersistenceRequestSupported),
      storagePersistenceRequestAttempted: Boolean(checkpoint.storagePersistenceRequestAttempted),
      storagePersistenceRequestGranted: checkpoint.storagePersistenceRequestGranted === null || checkpoint.storagePersistenceRequestGranted === undefined ? null : Boolean(checkpoint.storagePersistenceRequestGranted),
      storagePersistenceCheckedAt: checkpoint.storagePersistenceCheckedAt || null,
      sqliteReadbackMatched: true, integrityCheck: verification.integrityCheck,
      cloudSyncUsed: false, cloudDataRead: false, jsonImportModified: false,
      rows, stores: summaries,
      note: 'تم فحص المصدر على دفعات متكيفة بذاكرة محدودة، وأعيدت قراءة المصدر للتحقق من الثبات، ثم طوبقت البصمات من SQLite التجريبية. لا توجد أي كتابة في قاعدة تشغيل المعرض.'
    };
  }
  function assertWorkerIdentity(hello, bridge = window.BakrySQLiteBridge) {
    const expectedVersion = String(bridge?.version || '');
    const lockHeld = bridge?.status?.().originLockHeld === true;
    const validVersion = /^\d+\.\d+\.\d+$/.test(expectedVersion) && hello?.workerVersion === expectedVersion;
    const valid = validVersion && hello?.workerType === 'DedicatedWorker'
      && hello?.liveWritesEnabled === false && lockHeld;
    if (!valid) {
      throw new Error(`تعذر تأكيد توافق Worker (${hello?.workerVersion || 'غير معروف'}) مع Bridge (${expectedVersion || 'غير معروف'}) وقفل OPFS وتعطيل الكتابة التشغيلية.`);
    }
    return true;
  }
  async function connectShadow() {
    await window.BakrySQLiteBridge.connect();
    const hello = await window.BakrySQLiteBridge.request('hello');
    try { assertWorkerIdentity(hello, window.BakrySQLiteBridge); }
    catch (error) { await window.BakrySQLiteBridge.close(); throw error; }
    const opened = await window.BakrySQLiteBridge.openDatabase(SHADOW_DATABASE);
    if (!opened.opened || opened.liveWritesEnabled !== false || opened.indexedDbTouched !== false) {
      await window.BakrySQLiteBridge.close();
      throw new Error('لم يتم فتح ملف SQLite التجريبي المعزول بالحالة الآمنة.');
    }
  }
  async function run() {
    if (reportState.running) return;
    if (!engine) { setStatus('محرك Smart Processing Engine غير محمل.'); return; }
    reportState.running = true; reportState.pauseRequested = false;
    setProgress({ processed: 0, total: 0, percent: 0, remaining: null, eta: 'يُحسب' });
    runButton.disabled = true; if (pauseButton) pauseButton.disabled = true; if (discardButton) discardButton.disabled = true;
    let sourceDb = null; let bridgeConnected = false;
    const rows = [];
    const add = (name, state, detail) => rows.push({ name, state, detail });
    try {
      // A user-initiated Stage 5B run is the appropriate moment to ask the browser
      // for durable origin storage. A false result remains a warning, never a pass.
      const storagePersistence = await requestStoragePersistence();
      const plannerReport = window.BakrySQLiteMigrationPlanner?.readStoredReport?.() || window.BakrySQLiteMigrationPlanner?.readReport?.();
      const plan = plannerReport?.readOnlyPlan;
      if (!plan) throw new Error('تقرير Stage 4 غير متاح محليًا. شغّل جرد المصدر readonly أولًا.');
      let checkpoint = await controlGet();
      let source;
      let meta;
      if (checkpoint?.release === STAGE5B_PROTOCOL_RELEASE) {
        const tempCandidate = await resolveFromStage4(plan, checkpoint.cryptoKey, checkpoint.sourceNameHmac);
        source = tempCandidate;
        sourceDb = await openExistingSource(source.name);
        meta = await inspectSource(sourceDb);
        comparePlan(meta, plan);
        if (!(await validateCheckpoint(checkpoint, plan, meta, source))) {
          sourceDb.close(); sourceDb = null;
          throw new Error('نقطة الاستكمال لا تطابق هوية أو أعداد أو مخطط قاعدة Brave الحالية. لم نخلط نتائج قديمة بمصدر مختلف. استخدم حذف نقطة الاستكمال لبدء جولة جديدة بعد مراجعة المصدر.');
        }
        await connectShadow(); bridgeConnected = true;
        await prepareResume(checkpoint);
        if (typeof checkpoint.storagePersistent !== 'boolean') { try { checkpoint.storagePersistent = await navigator.storage?.persisted?.() || false; } catch (_) { checkpoint.storagePersistent = false; } }
        add('استكمال فحص سابق', 'pass', `استعادة آخر نقطة تحقق بعد ${checkpoint.storeStates[OPERATIONAL_STORES[Math.max(0, checkpoint.storeIndex - 1)]]?.recordCount || 0} سجلًا محفوظًا في نقطة الاستكمال.`);
      } else {
        const provisional = await createHmacKey();
        source = await resolveFromStage4(plan);
        sourceDb = await openExistingSource(source.name);
        meta = await inspectSource(sourceDb);
        comparePlan(meta, plan);
        add('مطابقة مصدر Brave مع Stage 4', 'pass', `${source.label} · إصدار IndexedDB ${source.version} · ${meta.total.toLocaleString('en-US')} سجل.`);
        setStatus('المرحلة 1/5: بناء فهارس مفاتيح العلاقات دون قراءة أجسام السجلات...');
        // A new checkpoint is not committed until the source identity and full key index are confirmed.
        const draft = { cryptoKey: provisional };
        activeCheckpoint = draft;
        const keyIndexes = await buildKeyIndexes(sourceDb, meta.total, p => updateProgressUi(p, 'بناء فهارس المفاتيح'));
        for (const name of OPERATIONAL_STORES) keyIndexes[name].keyPath = meta.schema[name].keyPath;
        await connectShadow(); bridgeConnected = true;
        checkpoint = await initializeCheckpoint(plan, source, meta, keyIndexes, provisional);
        try { checkpoint.storagePersistent = await navigator.storage?.persisted?.() || false; } catch (_) { checkpoint.storagePersistent = false; }
        // Keep the relationship indexes only in memory; controlPut strips them from persistent checkpoints.
        checkpoint._keyIndexes = keyIndexes;
        await controlPut(checkpoint);
        add('جرد مفاتيح العلاقات', 'pass', `تم تعداد مفاتيح المخازن التشغيلية الستة عشر: ${meta.total.toLocaleString('en-US')} سجل.`);
      }

      checkpoint.storagePersistenceRequestSupported = storagePersistence.requestSupported;
      checkpoint.storagePersistenceRequestAttempted = storagePersistence.requestAttempted;
      checkpoint.storagePersistenceRequestGranted = storagePersistence.requestGranted;
      checkpoint.storagePersistent = storagePersistence.persisted;
      checkpoint.storagePersistenceCheckedAt = new Date().toISOString();
      await controlPut(checkpoint);

      // Rebuild relationship lookup sets from current source keys. This does not read record bodies.
      let keyIndexes = checkpoint._keyIndexes || null;
      if (!keyIndexes) {
        setStatus('إعادة بناء فهارس العلاقات اللازمة للاستكمال...');
        activeCheckpoint = checkpoint;
        keyIndexes = await buildKeyIndexes(sourceDb, meta.total, p => updateProgressUi(p, 'إعادة بناء فهارس المفاتيح'));
        for (const name of OPERATIONAL_STORES) {
          keyIndexes[name].keyPath = meta.schema[name].keyPath;
          const saved = checkpoint.keyIndexes[name];
          if (saved.count !== keyIndexes[name].count || saved.keyRoot !== keyIndexes[name].keyRoot) throw new Error(`تغيرت مفاتيح المخزن ${name} منذ نقطة الاستكمال؛ أوقفنا الاستكمال.`);
        }
        checkpoint._keyIndexes = keyIndexes;
      }
      activeCheckpoint = checkpoint;
      if (pauseButton) pauseButton.disabled = !['hashing', 'revalidate'].includes(checkpoint.phase);

      if (checkpoint.phase === 'hashing') {
        setStatus('المرحلة 2/5: قراءة أجسام السجلات على دفعات متكيفة وبصمات HMAC فقط...');
        for (let index = checkpoint.storeIndex; index < OPERATIONAL_STORES.length; index += 1) {
          await runStoreScan(sourceDb, checkpoint, OPERATIONAL_STORES[index], index);
          if (reportState.pauseRequested) throw new engine.ProcessingPause();
        }
        checkpoint.phase = 'revalidate'; checkpoint.storeIndex = OPERATIONAL_STORES.length;
        if (pauseButton) pauseButton.disabled = false;
        checkpoint.updatedAt = new Date().toISOString(); await controlPut(checkpoint);
      }

      if (checkpoint.phase === 'revalidate') {
        setStatus('المرحلة 3/5: إعادة فحص المصدر للتأكد من عدم تغير البيانات أثناء معالجة الدفعات...');
        await revalidateSource(sourceDb, checkpoint);
        const summaries = storeSummaries(checkpoint);
        const summaryHmac = await summaryFingerprint(checkpoint, summaries);
        await window.BakrySQLiteBridge.request('stage5b-shadow-finalize', {
          databaseName: SHADOW_DATABASE, runId: checkpoint.runId, summaryHmac, stores: summaries
        }, 90000);
        checkpoint.summaries = summaries; checkpoint.summaryHmac = summaryHmac;
        checkpoint.phase = 'readback'; if (pauseButton) pauseButton.disabled = true;
        checkpoint.updatedAt = new Date().toISOString(); await controlPut(checkpoint);
      }

      if (checkpoint.phase === 'readback') {
        setStatus('المرحلة 4/5: قراءة SQLite التجريبية على صفحات صغيرة ومطابقة البصمات...');
        const verification = await readbackAndCompare(checkpoint, checkpoint.summaries, checkpoint.summaryHmac);
        checkpoint.verification = verification;
        checkpoint.phase = 'complete'; checkpoint.updatedAt = new Date().toISOString(); await controlPut(checkpoint);
        const result = buildResult(checkpoint, checkpoint.summaries, verification, verification);
        reportState.result = result; renderRows(result.rows);
        setProgress({ processed: meta.total, total: meta.total, remaining: 0, percent: 100, eta: 'مكتمل', recordsPerSecond: 0 });
        setStatus(result.status === 'passed'
          ? 'اكتملت Stage 5B بنجاح: كل البصمات متطابقة ولم تظهر علاقات يتيمة أو سجلات مكررة.'
          : 'اكتملت Stage 5B مع حالات تحتاج مراجعة في Stage 5C. لا يوجد ترحيل فعلي.');
        // Keep the completed checkpoint: Stage 5C must revalidate the exact
        // Stage 5B source identity, HMAC key, and runId before reading legacy rows.
        // It is metadata only; the live IndexedDB business database remains readonly.
        await controlPut(checkpoint);
        persistReport();
      } else if (checkpoint.phase === 'complete') {
        const verification = checkpoint.verification;
        reportState.result = buildResult(checkpoint, checkpoint.summaries, verification, verification);
        renderRows(reportState.result.rows); persistReport();
      }
    } catch (error) {
      if (error?.name === 'ProcessingPause') {
        const checkpoint = await controlGet();
        reportState.result = {
          testedAt: new Date().toISOString(), status: 'paused', reportStatus: 'in-progress', reportComplete: false,
          phase: checkpoint?.phase || 'hashing', runId: checkpoint?.runId || null,
          sourceRecordCount: checkpoint?.meta?.total || null,
          checkpointSaved: Boolean(checkpoint), safeToResume: Boolean(checkpoint),
          businessDataMutated: false, sourceDatabaseMutated: false, actualRecordsCopied: false, liveWritesEnabled: false,
          error: error.message, rows: [{ name: 'توقف آمن', state: 'warn', detail: 'تم إيقاف الفحص عند حد دفعة بعد حفظ نقطة الاستكمال. يمكن متابعة نفس الجولة لاحقًا.' }]
        };
        renderRows(reportState.result.rows); setStatus(error.message); persistReport();
      } else {
        reportState.result = {
          testedAt: new Date().toISOString(), status: 'blocked', reportStatus: 'blocked', reportComplete: false,
          sourceReadMode: 'readonly-chunked', error: String(error?.message || error),
          businessDataMutated: false, sourceDatabaseMutated: false, businessDataWritten: false,
          actualRecordsCopied: false, liveWritesEnabled: false, cloudSyncUsed: false,
          jsonImportModified: false,
          rows: [{ name: 'إيقاف آمن للفحص', state: 'fail', detail: String(error?.message || error) }]
        };
        renderRows(reportState.result.rows); setStatus(`توقف الفحص بأمان: ${error?.message || error}`); persistReport();
      }
    } finally {
      try { sourceDb?.close(); } catch (_) {}
      if (bridgeConnected) { try { await window.BakrySQLiteBridge.closeDatabase(SHADOW_DATABASE); } catch (_) {} await window.BakrySQLiteBridge.close(); }
      reportState.running = false; reportState.pauseRequested = false;
      let savedCheckpoint = null;
      try { savedCheckpoint = await controlGet(); } catch (_) {}
      runButton.disabled = false; runButton.textContent = savedCheckpoint ? 'استكمال الفحص الذكي' : 'بدء الفحص الذكي الشامل';
      if (pauseButton) pauseButton.disabled = true;
      if (discardButton) discardButton.disabled = !savedCheckpoint;
      emitChanged();
    }
  }

  async function discardCheckpoint() {
    if (reportState.running) return;
    const checkpoint = await controlGet();
    if (!checkpoint) { setStatus('لا توجد نقطة استكمال محفوظة.'); return; }
    // Delete the isolated shadow rows first. Keep the checkpoint if this operation cannot be confirmed.
    try {
      await connectShadow();
      await window.BakrySQLiteBridge.request('stage5b-shadow-discard', { databaseName: SHADOW_DATABASE, runId: checkpoint.runId });
      await window.BakrySQLiteBridge.closeDatabase(SHADOW_DATABASE); await window.BakrySQLiteBridge.close();
      await controlDelete();
      try { localStorage.removeItem(REPORT_KEY); } catch (_) {}
    } catch (error) {
      try { await window.BakrySQLiteBridge?.close(); } catch (_) {}
      setStatus(`لم نؤكد حذف بيانات الظل؛ أبقينا نقطة الاستكمال كما هي. التفاصيل: ${error?.message || error}`);
      return;
    }
    runButton.textContent = 'بدء الفحص الذكي الشامل'; discardButton.disabled = true;
    reportState.result = null; setStatus('تم حذف نقطة استكمال وبصمات Stage 5B التجريبية فقط. بيانات المعرض لم تتغير.');
    renderRows([]); emitChanged();
  }

  runButton.addEventListener('click', run);
  if (pauseButton) pauseButton.addEventListener('click', () => {
    if (!reportState.running || pauseButton.disabled) return;
    reportState.pauseRequested = true;
    pauseButton.disabled = true;
    setStatus('سيتم الإيقاف بعد إتمام الدفعة الحالية وتثبيت نقطة الاستكمال...');
  });
  if (discardButton) discardButton.addEventListener('click', discardCheckpoint);

  window.BakrySQLiteShadowVerification = Object.freeze({
    release: STAGE5B_PROTOCOL_RELEASE, SHADOW_DATABASE, readReport, readStoredReport, run,
    readCheckpoint: controlGet,
    internals: Object.freeze({
      OPERATIONAL_STORES, RELATIONSHIPS, NUMERIC_FIELDS, ZERO_HASH, canonicalize, keyToken, hmac, chain, inspectSource, comparePlan, validateCheckpoint,
      estimateBatchSize: engine?.estimateBatchSize, readStoreBatch, relationEntries, assertWorkerIdentity,
      contentWithoutPrimaryKey, normalize, MAX_RELATIONSHIP_DIAGNOSTICS,
      resolveFromStage4, openExistingSource, safeLabel
    })
  });
  (async () => {
    if (!restoreStoredReport()) renderRows([]);
    try {
      const checkpoint = await controlGet();
      if (checkpoint?.release === STAGE5B_PROTOCOL_RELEASE) {
        runButton.textContent = 'استكمال الفحص الذكي';
        discardButton.disabled = false;
        setStatus('توجد نقطة استكمال محفوظة من فحص سابق. سيتم التحقق من هوية قاعدة Brave ومخططها قبل الاستكمال.');
      }
    } catch (error) { setStatus(`تعذر فحص نقطة الاستكمال: ${error.message}`); }
  })();
})();
