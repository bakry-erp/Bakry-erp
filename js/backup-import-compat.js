/* Lossless backup compatibility layer — V9.4.21 R6.5 HF65.
 * Every source row is retained in sourceEntries. Known business stores are mapped
 * for operational projection; protected, unknown and malformed rows remain
 * first-class source rows for the SQLite preservation store.
 */
(function (root) {
  'use strict';

  const aliases = Object.freeze({
    activity_log: 'audit_logs', activitylog: 'audit_logs', auditlogs: 'audit_logs',
    supplierdues: 'supplier_dues', collectionnotes: 'collection_notes',
    outgoingrecords: 'outgoing_records', purchaseitems: 'purchase_items',
    saleguarantors: 'sale_guarantors', cases: 'cases_records', casesrecords: 'cases_records',
    // The independent local-license database and device-control data are never
    // restored from an ERP business backup. They are retained source-only.
    locallicenses: null, local_licenses: null,
    backupconfig: null, backup_config: null,
    licensing: null, license: null, licenses: null,
    local_preferences: null, localpreferences: null,
    credentials: null, sessions: null, tokens: null, secrets: null, passwords: null,
    cloud_meta: null, cloud_outbox: null, pending_cloud_operations: null,
    file_handles: null, backup_snapshots: null
  });

  const PROTECTED = new Set([
    'locallicenses','local_licenses','backupconfig','backup_config','licensing','license','licenses',
    'local_preferences','localpreferences','credentials','sessions','tokens','secrets','passwords',
    'cloud_meta','cloud_outbox','pending_cloud_operations','file_handles','backup_snapshots'
  ]);

  function normalizeName(value) {
    return String(value || '')
      .trim()
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/[\s.-]+/g, '_')
      .toLowerCase();
  }

  function resolveTarget(sourceName, allowed) {
    const key = normalizeName(sourceName);
    const compact = key.replace(/_/g, '');
    if (PROTECTED.has(key) || PROTECTED.has(compact)) return null;
    if (Object.prototype.hasOwnProperty.call(aliases, key)) return aliases[key] && allowed.has(aliases[key]) ? aliases[key] : null;
    if (Object.prototype.hasOwnProperty.call(aliases, compact)) return aliases[compact] && allowed.has(aliases[compact]) ? aliases[compact] : null;
    if (allowed.has(key)) return key;
    if (allowed.has(String(sourceName))) return String(sourceName);
    return null;
  }

  function asRows(value) {
    return Array.isArray(value) ? value : [value];
  }

  function normalize(payload, allowedStores) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'ملف JSON لا يحتوي على كائن نسخة احتياطية صالح.' };
    }

    const allowed = new Set(Array.isArray(allowedStores) ? allowedStores.map(String) : []);
    const tables = Object.fromEntries([...allowed].map(store => [store, []]));
    const sourceEntries = [];
    const counts = {};
    const warnings = [];
    const nested = payload.stores && typeof payload.stores === 'object' && !Array.isArray(payload.stores)
      ? payload.stores
      : payload.tables && typeof payload.tables === 'object' && !Array.isArray(payload.tables)
        ? payload.tables : payload;

    const meta = payload._meta && typeof payload._meta === 'object' && !Array.isArray(payload._meta) ? payload._meta
      : payload.meta && typeof payload.meta === 'object' && !Array.isArray(payload.meta) ? payload.meta : {};

    for (const [sourceName, rawValue] of Object.entries(nested)) {
      if (['_meta', 'meta', 'integrity', 'format', 'format_version', 'created_at', 'tenant', 'branding', 'ui_preferences', '_bakry_backup'].includes(sourceName)) continue;
      if (nested === payload && ['stores', 'tables'].includes(sourceName)) continue;

      const records = asRows(rawValue);
      const targetStore = resolveTarget(sourceName, allowed);
      const protectedStore = PROTECTED.has(normalizeName(sourceName)) || PROTECTED.has(normalizeName(sourceName).replace(/_/g, ''));
      const malformedCount = records.filter(row => !row || typeof row !== 'object' || Array.isArray(row)).length;
      const entry = {
        sourceName: String(sourceName),
        targetStore,
        records,
        sourceCount: records.length,
        reason: targetStore ? null : protectedStore ? 'protected-local-control-data' : 'unknown-source-store',
        malformedCount
      };
      sourceEntries.push(entry);
      counts[String(sourceName)] = records.length;

      if (targetStore) {
        for (const sourceRow of records) {
          if (!sourceRow || typeof sourceRow !== 'object' || Array.isArray(sourceRow)) continue;
          tables[targetStore].push({ ...sourceRow });
        }
      } else if (records.length) {
        warnings.push({
          type: protectedStore ? 'protected_source_store' : 'unmapped_source_store',
          store: String(sourceName), count: records.length,
          reason: protectedStore
            ? 'سيتم الاحتفاظ بكل سجل داخل مخزن الاستيراد الخام دون لمس قاعدة التراخيص أو بيانات التحكم المستقلة.'
            : 'لا يوجد جدول تشغيلي مطابق؛ سيتم الاحتفاظ بكل سجل داخل مخزن SQLite المخصص لحين إضافة ربط تشغيلي صحيح.'
        });
      }

      if (malformedCount) warnings.push({
        type: 'malformed_record', store: String(sourceName), count: malformedCount,
        reason: 'السجلات غير الكائنية ستُحفظ كما وردت، ولن تُحوّل إلى سجلات تشغيلية.'
      });
    }

    const totalRecords = sourceEntries.reduce((sum, entry) => sum + entry.records.length, 0);
    if (!sourceEntries.length || totalRecords <= 0) {
      return { ok: false, error: 'لم يتم العثور على سجلات بيانات داخل ملف JSON. لم يتم لمس قاعدة البيانات.' };
    }

    const manifest = meta.recordCounts || meta.record_counts || meta.counts;
    if (manifest && typeof manifest === 'object' && !Array.isArray(manifest)) {
      for (const [name, rawExpected] of Object.entries(manifest)) {
        const expected = Number(rawExpected);
        const entry = sourceEntries.find(item => item.sourceName === name || item.targetStore === name);
        const actual = entry ? entry.records.length : 0;
        if (!Number.isSafeInteger(expected) || expected < 0 || expected !== actual) {
          warnings.push({ type: 'manifest_count_mismatch', store: String(name), expected: rawExpected, actual,
            reason: 'بيانات العد الوصفية لا تطابق عدد السجلات الفعلي في الملف؛ سيُستخدم العدد الفعلي.' });
        }
      }
    }
    if (meta.totalRecords !== undefined && Number(meta.totalRecords) !== totalRecords) {
      warnings.push({ type: 'manifest_total_mismatch', expected: meta.totalRecords, actual: totalRecords,
        reason: 'الإجمالي الفعلي للملف هو المرجع؛ لم يتم إسقاط أي سجل.' });
    }

    const operationalCandidateCount = sourceEntries.reduce((sum, entry) =>
      sum + (entry.targetStore ? entry.records.filter(row => row && typeof row === 'object' && !Array.isArray(row)).length : 0), 0);
    const preservedOnlyRecords = Math.max(0, totalRecords - operationalCandidateCount);
    const sourceFormat = meta.app || meta.application || payload.format ||
      (Array.isArray(payload.activity_log) ? 'MotoMax القديم' : 'نسخة JSON متوافقة');

    return {
      ok: true, tables, sourceEntries, meta, counts, totalRecords,
      operationalRecordCount: operationalCandidateCount,
      preservedOnlyRecords,
      // Compatibility alias retained for older UI/report consumers. These are
      // preserved in SQLite, not silently archived or skipped.
      archivedOnlyRecords: preservedOnlyRecords,
      warnings,
      sourceFormat: String(sourceFormat).slice(0, 100),
      branches: Array.isArray(meta.branches) ? meta.branches : (Array.isArray(payload.branches) ? payload.branches : []),
      defaultBranch: typeof meta.defaultBranch === 'string' ? meta.defaultBranch.trim() : ''
    };
  }

  root.BakryBackupCompat = Object.freeze({ normalize, resolveTarget, normalizeName });
})(typeof window !== 'undefined' ? window : globalThis);
