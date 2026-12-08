/* Lossless legacy backup compatibility layer — no row rewriting, merging or dropping. */
(function (root) {
  'use strict';
  const aliases = Object.freeze({
    activity_log: 'audit_logs',
    activityLog: 'audit_logs',
    supplierDues: 'supplier_dues',
    collectionNotes: 'collection_notes',
    auditLogs: 'audit_logs',
    outgoingRecords: 'outgoing_records'
  });

  function normalize(payload, allowedStores) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'ملف JSON لا يحتوي على كائن نسخة احتياطية صالح.' };
    }
    const allowed = new Set(Array.isArray(allowedStores) ? allowedStores.map(String) : []);
    const tables = Object.fromEntries([...allowed].map(store => [store, []]));
    const sourceEntries = [];
    const assignedTargets = new Map();
    const unknownNonEmpty = [];

    for (const [sourceName, rows] of Object.entries(payload)) {
      if (sourceName === '_meta' || !Array.isArray(rows)) continue;
      const targetStore = allowed.has(sourceName) ? sourceName : (aliases[sourceName] || null);
      if (!targetStore || !allowed.has(targetStore)) {
        if (rows.length) unknownNonEmpty.push({ sourceName, count: rows.length });
        sourceEntries.push({ sourceName, targetStore: null, records: rows });
        continue;
      }
      const priorSource = assignedTargets.get(targetStore);
      if (priorSource) {
        return { ok: false, error: `الملف يحتوي جدولين يشيران إلى نفس القسم (${priorSource} و${sourceName}). لن ندمجهما أو نختار أحدهما؛ لم يتم لمس قاعدة البيانات.` };
      }
      assignedTargets.set(targetStore, sourceName);
      for (let index = 0; index < rows.length; index++) {
        const row = rows[index];
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          return { ok: false, error: `الجدول ${sourceName} يحتوي سجلًا غير صالح في الموضع ${index + 1}. لم يتم استيراد أي بيانات.` };
        }
      }
      // Preserve the parsed records exactly: no ID coercion, alias rewriting,
      // field repair, natural-key merging, UUID replacement or duplicate removal.
      tables[targetStore] = rows;
      sourceEntries.push({ sourceName, targetStore, records: rows });
    }

    if (unknownNonEmpty.length) {
      const details = unknownNonEmpty.map(item => `${item.sourceName}: ${item.count}`).join('، ');
      return { ok: false, error: `توجد جداول تحتوي سجلات ولا يوجد لها مخزن تشغيلي معروف (${details}). أوقفنا الاستيراد بدل إسقاطها. لم يتم لمس قاعدة البيانات.` };
    }

    const totalRecords = sourceEntries.reduce((sum, entry) => sum + entry.records.length, 0);
    if (!sourceEntries.length || !totalRecords) {
      return { ok: false, error: 'لم يتم العثور على جداول سجلات في النسخة الاحتياطية. لم يتم لمس قاعدة البيانات.' };
    }

    const meta = payload._meta && typeof payload._meta === 'object' && !Array.isArray(payload._meta) ? payload._meta : {};
    const manifest = meta.recordCounts;
    if (manifest !== undefined) {
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        return { ok: false, error: 'بيان أعداد السجلات في النسخة الاحتياطية غير صالح. لم يتم لمس قاعدة البيانات.' };
      }
      let manifestTotal = 0;
      for (const [store, rawExpected] of Object.entries(manifest)) {
        const expected = Number(rawExpected);
        const source = sourceEntries.find(entry => entry.targetStore === store || entry.sourceName === store);
        const actual = source ? source.records.length : 0;
        if (!Number.isSafeInteger(expected) || expected < 0 || actual !== expected) {
          return { ok: false, error: `فشل فحص اكتمال النسخة في جدول ${store}: البيان يقول ${rawExpected} سجلًا بينما الملف يحتوي ${actual}. لم يتم لمس قاعدة البيانات.` };
        }
        manifestTotal += expected;
      }
      if (meta.totalRecords !== undefined && Number(meta.totalRecords) !== manifestTotal) {
        return { ok: false, error: `إجمالي سجلات النسخة (${meta.totalRecords}) لا يطابق مجموع بيان الجداول (${manifestTotal}). لم يتم لمس قاعدة البيانات.` };
      }
      if (meta.totalRecords !== undefined && Number(meta.totalRecords) !== totalRecords) {
        return { ok: false, error: `إجمالي السجلات الفعلي (${totalRecords}) لا يطابق بيان النسخة (${meta.totalRecords}). لم يتم لمس قاعدة البيانات.` };
      }
    }

    const counts = Object.fromEntries(sourceEntries.map(entry => [entry.sourceName, entry.records.length]));
    const sourceFormat = meta.app || (Array.isArray(payload.activity_log) ? 'MotoMax القديم' : 'نسخة JSON متوافقة');
    return {
      ok: true,
      tables,
      sourceEntries,
      meta,
      counts,
      totalRecords,
      sourceFormat: String(sourceFormat).slice(0, 80),
      branches: Array.isArray(meta.branches) ? meta.branches : (Array.isArray(payload.branches) ? payload.branches : []),
      defaultBranch: typeof meta.defaultBranch === 'string' ? meta.defaultBranch.trim() : ''
    };
  }
  root.BakryBackupCompat = Object.freeze({ normalize });
})(typeof window !== 'undefined' ? window : globalThis);
