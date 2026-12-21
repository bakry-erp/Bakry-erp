/* Deterministic JSON-to-SQLite shadow import planner. No source database access or mutation. */
export const SQLITE_IMPORT_STAGE_DATABASE = 'bakry_erp_json_import_stage_v1.sqlite';
export const SQLITE_JSON_IMPORT_VERSION = 1;
const ALIASES = Object.freeze({ activity_log: 'audit_logs' });
const PROTECTED_STORES = new Set([
  'cloud_meta', 'cloud_outbox', 'pending_cloud_operations', 'file_handles', 'backup_snapshots',
  'licensing', 'license', 'licenses', 'local_licenses', 'backup_config', 'users', 'credentials',
  'sessions', 'tokens', 'secrets', 'passwords'
]);

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function verifyBakrySnapshot(document) {
  if (!document || document.format !== 'bakry-erp-local-backup') return { supported: false, verified: false, reason: 'legacy-or-unknown-format' };
  if (Number(document.format_version) !== 2 || !document.stores || typeof document.stores !== 'object' || !Array.isArray(document.pending_cloud_operations)) {
    throw new Error('ملف النسخة يحمل توقيع Bakry ERP لكن بنية الإصدار غير مكتملة أو غير مدعومة.');
  }
  const recordCounts = {};
  for (const [name, rows] of Object.entries(document.stores)) {
    if (!Array.isArray(rows)) throw new Error(`جدول ${name} في النسخة ليس قائمة سجلات.`);
    recordCounts[name] = rows.length;
  }
  const counts = {
    record_counts: recordCounts,
    total_records: Object.values(recordCounts).reduce((sum, count) => sum + count, 0),
    pending_operations: document.pending_cloud_operations.length
  };
  if (canonical(counts) !== canonical(document.integrity?.counts)) throw new Error('فشل تحقق أعداد السجلات في ملف JSON؛ لم نبدأ الاستيراد.');
  if (!globalThis.crypto?.subtle) throw new Error('المتصفح لا يدعم SHA-256 للتحقق من ملف JSON.');
  const content = new TextEncoder().encode(canonical({ stores: document.stores, pending_cloud_operations: document.pending_cloud_operations }));
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', content)), value => value.toString(16).padStart(2, '0')).join('');
  const expected = String(document.integrity?.sha256 || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected) || digest !== expected) throw new Error('فشل تحقق SHA-256 لملف JSON؛ لم نكتب أي سجل في SQLite.');
  return { supported: true, verified: true, sha256: digest, counts };
}

export async function createSQLiteImportPlan(document, activeStoreNames) {
  if (!document || typeof document !== 'object' || Array.isArray(document)) throw new TypeError('ملف JSON يجب أن يحتوي كائنًا رئيسيًا.');
  const integrity = await verifyBakrySnapshot(document);
  const stores = document.stores && typeof document.stores === 'object'
    ? document.stores
    : document.tables && typeof document.tables === 'object'
      ? document.tables : document;
  const active = new Set(activeStoreNames.map(String));
  const seen = new Set();
  const items = [];
  const skipped = [];
  let totalRows = 0;

  for (const [sourceName, rows] of Object.entries(stores)) {
    if (PROTECTED_STORES.has(sourceName) || sourceName.startsWith('local-pref:')) {
      skipped.push({ store: sourceName, reason: 'protected-control-or-capability-data', count: Array.isArray(rows) ? rows.length : 0 });
      continue;
    }
    if (!Array.isArray(rows)) continue;
    const targetName = ALIASES[sourceName] || sourceName;
    if (!active.has(targetName)) {
      skipped.push({ store: sourceName, reason: 'not-registered-in-sqlite-schema', count: rows.length });
      continue;
    }
    if (seen.has(targetName)) throw new Error(`الملف يحتوي مصدرين لنفس جدول SQLite (${targetName})؛ أوقفنا الاستيراد لتجنب الدمج التخَميني.`);
    seen.add(targetName);
    const ids = new Set();
    const records = rows.map((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new TypeError(`سجل ${sourceName}[${index}] ليس كائنًا صالحًا.`);
      const id = Number(row.id);
      if (!Number.isSafeInteger(id) || id <= 0) throw new TypeError(`معرف السجل ${sourceName}[${index}] يجب أن يكون عددًا صحيحًا موجبًا.`);
      if (ids.has(id)) throw new Error(`يوجد معرف مكرر (${id}) داخل جدول ${sourceName}.`);
      ids.add(id);
      const payload = JSON.stringify(row);
      if (!payload || payload === 'null') throw new TypeError(`تعذر تحويل السجل ${sourceName}[${index}] إلى JSON.`);
      return { id, cloudUuid: typeof row.cloud_uuid === 'string' ? row.cloud_uuid : null, cloudRevision: Number.isSafeInteger(Number(row.cloud_revision)) ? Number(row.cloud_revision) : 0, payload };
    });
    items.push({ sourceName, store: targetName, records });
    totalRows += records.length;
  }
  if (!items.length || totalRows === 0) throw new Error('لم يتم العثور على سجلات أعمال متوافقة للاستيراد إلى SQLite.');
  return {
    formatVersion: SQLITE_JSON_IMPORT_VERSION,
    sourceFormat: integrity.supported ? 'bakry-erp-local-backup-v2' : 'legacy-table-arrays',
    integrity,
    items,
    skipped,
    totalRows
  };
}
