/* Safe compatibility layer for legacy MotoMax/Bakry JSON backups. */
(function (root) {
  'use strict';
  const aliases = {
    activity_log: 'audit_logs',
    activityLog: 'audit_logs',
    supplierDues: 'supplier_dues',
    collectionNotes: 'collection_notes',
    auditLogs: 'audit_logs'
  };
  function normalize(payload, allowedStores) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'ملف JSON لا يحتوي على كائن نسخة احتياطية صالح.' };
    }
    const allowed = new Set(Array.isArray(allowedStores) ? allowedStores : []);
    const tables = {};
    const sourceKeys = Object.keys(payload);
    for (const key of sourceKeys) {
      const target = allowed.has(key) ? key : aliases[key];
      if (!target || !allowed.has(target) || !Array.isArray(payload[key])) continue;
      if (!tables[target]) tables[target] = [];
      for (const row of payload[key]) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          return { ok: false, error: `الجدول ${key} يحتوي على سجل غير صالح. لم يتم استيراد أي بيانات.` };
        }
        const copy = { ...row };
        if (target === 'audit_logs' && !copy.action && copy.activity) copy.action = copy.activity;
        if (copy.id !== undefined && copy.id !== null && copy.id !== '') {
          const numericId = Number(copy.id);
          if (Number.isSafeInteger(numericId) && numericId > 0) copy.id = numericId;
          else delete copy.id;
        }
        tables[target].push(copy);
      }
    }
    const populated = Object.values(tables).some(rows => rows.length > 0);
    if (!Object.keys(tables).length || !populated) {
      return { ok: false, error: 'لم يتم العثور على جداول بيانات معروفة تحتوي على سجلات. تم رفض الملف قبل لمس قاعدة البيانات.' };
    }
    const meta = payload._meta && typeof payload._meta === 'object' ? payload._meta : {};
    const sourceFormat = meta.app || (Array.isArray(payload.activity_log) ? 'MotoMax القديم' : 'نسخة JSON متوافقة');
    const branches = Array.isArray(meta.branches) ? meta.branches : (Array.isArray(payload.branches) ? payload.branches : []);
    const defaultBranch = typeof meta.defaultBranch === 'string' ? meta.defaultBranch.trim() : '';
    return { ok: true, tables, branches, defaultBranch, sourceFormat: String(sourceFormat).slice(0, 60) };
  }
  root.BakryBackupCompat = Object.freeze({ normalize });
})(typeof window !== 'undefined' ? window : globalThis);
