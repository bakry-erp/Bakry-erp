/* Lossless legacy backup compatibility layer — V9.4.1 R4.5.
 * The source is never rewritten. Unsupported/malformed records remain in sourceEntries
 * and are archived by SQLite; only safely mappable records are candidates for live tables.
 */
(function (root) {
  'use strict';

  const aliases = Object.freeze({
    activity_log: 'audit_logs', activitylog: 'audit_logs', auditlogs: 'audit_logs',
    supplierdues: 'supplier_dues', collectionnotes: 'collection_notes',
    outgoingrecords: 'outgoing_records', purchaseitems: 'purchase_items',
    saleguarantors: 'sale_guarantors', locallicenses: 'local_licenses',
    backupconfig: null, licensing: null, license: null, licenses: null,
    local_preferences: null, localpreferences: null, credentials: null,
    sessions: null, tokens: null, secrets: null, passwords: null,
    backup_config: null
  });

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
    if (Object.prototype.hasOwnProperty.call(aliases, key)) return aliases[key] && allowed.has(aliases[key]) ? aliases[key] : null;
    if (Object.prototype.hasOwnProperty.call(aliases, compact)) return aliases[compact] && allowed.has(aliases[compact]) ? aliases[compact] : null;
    if (allowed.has(key)) return key;
    if (allowed.has(String(sourceName))) return String(sourceName);
    return null;
  }

  function asRows(value) {
    if (Array.isArray(value)) return value;
    // Explicit stores/tables maps may contain a single object rather than an array.
    if (value && typeof value === 'object') return [value];
    return [value];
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
    const assignedIds = new Map();
    const nextIds = new Map();
    const nested = payload.stores && typeof payload.stores === 'object' && !Array.isArray(payload.stores)
      ? payload.stores
      : payload.tables && typeof payload.tables === 'object' && !Array.isArray(payload.tables)
        ? payload.tables : payload;

    const meta = payload._meta && typeof payload._meta === 'object' && !Array.isArray(payload._meta) ? payload._meta
      : payload.meta && typeof payload.meta === 'object' && !Array.isArray(payload.meta) ? payload.meta : {};

    for (const [sourceName, rawValue] of Object.entries(nested)) {
      if (['_meta', 'meta', 'integrity', 'format', 'format_version', 'pending_cloud_operations', '_bakry_backup'].includes(sourceName)) continue;
      if (nested === payload && ['stores', 'tables'].includes(sourceName)) continue;
      const rows = asRows(rawValue);
      const targetStore = resolveTarget(sourceName, allowed);
      const entry = { sourceName: String(sourceName), targetStore, records: rows };
      sourceEntries.push(entry);
      counts[String(sourceName)] = rows.length;

      if (!targetStore) {
        if (rows.length) warnings.push({
          type: 'archive_only_unknown_store', store: String(sourceName), count: rows.length,
          reason: 'لا يوجد مخزن تشغيلي مسجل بهذا الاسم؛ تم الاحتفاظ بالسجلات في أرشيف الاستعادة.'
        });
        continue;
      }

      for (let index = 0; index < rows.length; index += 1) {
        const sourceRow = rows[index];
        if (!sourceRow || typeof sourceRow !== 'object' || Array.isArray(sourceRow)) {
          warnings.push({
            type: 'archive_only_malformed_record', store: String(sourceName), ordinal: index,
            reason: 'السجل ليس كائنًا؛ تم حفظ قيمته الأصلية في الأرشيف دون إسقاط.'
          });
          continue;
        }

        const record = { ...sourceRow };
        const key = `${targetStore}`;
        if (!assignedIds.has(key)) assignedIds.set(key, new Set());
        const ids = assignedIds.get(key);
        const rawId = record.id;
        const numericId = Number(rawId);
        const validId = Number.isSafeInteger(numericId) && numericId > 0;
        const duplicateId = validId && ids.has(numericId);
        if (!validId || duplicateId) {
          let candidate = Math.max(1, Number(nextIds.get(key) || 1));
          while (ids.has(candidate) && candidate < Number.MAX_SAFE_INTEGER) candidate += 1;
          if (candidate >= Number.MAX_SAFE_INTEGER) {
            warnings.push({ type: 'archive_only_id_space_exhausted', store: targetStore, ordinal: index, reason: 'لا يوجد معرف تشغيلي آمن متاح.' });
            continue;
          }
          record._bakryImportOriginalId = rawId == null ? null : rawId;
          record._bakryImportIdGenerated = true;
          record._bakryImportIdReason = duplicateId ? 'duplicate-source-id' : 'missing-or-invalid-source-id';
          record.id = candidate;
          warnings.push({
            type: duplicateId ? 'duplicate_id_reassigned' : 'invalid_id_reassigned',
            store: targetStore, sourceStore: String(sourceName), sourceId: rawId == null ? null : String(rawId),
            operationalId: candidate,
            reason: duplicateId
              ? 'تم توليد معرف تشغيلي جديد؛ أي علاقة تعتمد على المعرف القديم المكرر تحتاج مراجعة يدوية.'
              : 'تم توليد معرف تشغيلي للسجل مع حفظ المعرف الأصلي داخل حمولة السجل والأرشيف.'
          });
          ids.add(candidate);
          nextIds.set(key, candidate + 1);
        } else {
          record.id = numericId;
          ids.add(numericId);
          nextIds.set(key, Math.max(Number(nextIds.get(key) || 1), numericId + 1));
        }
        tables[targetStore].push(record);
      }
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
          warnings.push({
            type: 'manifest_count_mismatch', store: String(name), expected: rawExpected, actual,
            reason: 'بيانات العد الوصفية لا تطابق الملف؛ تم اعتماد محتوى الملف الفعلي وحفظ الاختلاف في التقرير.'
          });
        }
      }
    }
    if (meta.totalRecords !== undefined && Number(meta.totalRecords) !== totalRecords) {
      warnings.push({
        type: 'manifest_total_mismatch', expected: meta.totalRecords, actual: totalRecords,
        reason: 'الإجمالي الفعلي للملف هو المرجع؛ لم يتم إيقاف الاستيراد بسبب البيان الوصفي.'
      });
    }

    const operationalRecordCount = Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
    const archivedOnlyRecords = Math.max(0, totalRecords - operationalRecordCount);
    const sourceFormat = meta.app || meta.application || payload.format || (Array.isArray(payload.activity_log) ? 'MotoMax القديم' : 'نسخة JSON متوافقة');
    return {
      ok: true,
      tables,
      sourceEntries,
      meta,
      counts,
      totalRecords,
      operationalRecordCount,
      archivedOnlyRecords,
      warnings,
      sourceFormat: String(sourceFormat).slice(0, 100),
      branches: Array.isArray(meta.branches) ? meta.branches : (Array.isArray(payload.branches) ? payload.branches : []),
      defaultBranch: typeof meta.defaultBranch === 'string' ? meta.defaultBranch.trim() : ''
    };
  }

  root.BakryBackupCompat = Object.freeze({ normalize, resolveTarget, normalizeName });
})(typeof window !== 'undefined' ? window : globalThis);
