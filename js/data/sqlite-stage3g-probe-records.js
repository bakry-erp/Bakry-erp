/* Stage 3G marker storage for the isolated OPFS probe database only. */
export const STAGE3G_DATABASE = 'bakry_erp_stage3g_multitab_probe.sqlite';
export const STAGE3G_OWNER_KEY = 'first-tab-owner-v1';
export const STAGE3G_PERSISTENCE_KEY = 'page-reload-persistence-v1';
export const STAGE3G_OWNER_MARKER = 'bakry-stage3g-owner-record-v1';
export const STAGE3G_PERSISTENCE_MARKER = 'bakry-stage3g-persistence-v2';

const TABLE = 'bakry_stage3g_diagnostic_records';
const ALLOWED_KEYS = new Set([STAGE3G_OWNER_KEY, STAGE3G_PERSISTENCE_KEY]);

function assertProbeDatabase(databaseName) {
  if (databaseName !== STAGE3G_DATABASE) {
    const error = new Error('سجلات Stage 3G مسموح بها داخل قاعدة الاختبار المعزولة فقط.');
    error.name = 'SecurityError';
    throw error;
  }
}

function assertRecordInput({ recordKey, marker, pageInstance, release }) {
  if (!ALLOWED_KEYS.has(recordKey)) throw new TypeError('مفتاح سجل Stage 3G غير مسموح.');
  if (typeof marker !== 'string' || !marker.startsWith('bakry-stage3g-')) throw new TypeError('علامة Stage 3G غير صالحة.');
  if (typeof pageInstance !== 'string' || pageInstance.length < 8 || pageInstance.length > 120) throw new TypeError('معرّف الصفحة غير صالح.');
  if (typeof release !== 'string' || !/^V9\.3\.\d+$/.test(release)) throw new TypeError('رقم الإصدار غير صالح.');
}

export function writeStage3GProbeRecord(db, databaseName, input) {
  assertProbeDatabase(databaseName);
  assertRecordInput(input || {});
  const { recordKey, marker, pageInstance, release } = input;
  const writtenAt = new Date().toISOString();
  db.exec({ sql: `CREATE TABLE IF NOT EXISTS ${TABLE} (
    record_key TEXT PRIMARY KEY NOT NULL,
    marker TEXT NOT NULL,
    page_instance TEXT NOT NULL,
    release TEXT NOT NULL,
    written_at TEXT NOT NULL
  );` });
  db.exec({
    sql: `INSERT INTO ${TABLE}(record_key, marker, page_instance, release, written_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(record_key) DO UPDATE SET
            marker=excluded.marker,
            page_instance=excluded.page_instance,
            release=excluded.release,
            written_at=excluded.written_at;`,
    bind: [recordKey, marker, pageInstance, release, writtenAt]
  });
  const rows = [];
  db.exec({
    sql: `SELECT record_key, marker, page_instance, release, written_at FROM ${TABLE} WHERE record_key = ?;`,
    bind: [recordKey], rowMode: 'object', resultRows: rows
  });
  const row = rows[0] || null;
  return Object.freeze({
    written: Boolean(row && row.marker === marker && row.page_instance === pageInstance),
    table: TABLE,
    record: row ? Object.freeze({
      recordKey: row.record_key, marker: row.marker, pageInstance: row.page_instance,
      release: row.release, writtenAt: row.written_at
    }) : null,
    businessDataTouched: false,
    liveWritesEnabled: false
  });
}

export function readStage3GProbeRecord(db, databaseName, recordKey) {
  assertProbeDatabase(databaseName);
  if (!ALLOWED_KEYS.has(recordKey)) throw new TypeError('مفتاح سجل Stage 3G غير مسموح.');
  const tables = [];
  db.exec({
    sql: "SELECT name FROM sqlite_master WHERE type='table' AND name = ? LIMIT 1;",
    bind: [TABLE], rowMode: 'object', resultRows: tables
  });
  if (!tables.length) {
    return Object.freeze({ tableExists: false, record: null, businessDataTouched: false, liveWritesEnabled: false });
  }
  const rows = [];
  db.exec({
    sql: `SELECT record_key, marker, page_instance, release, written_at FROM ${TABLE} WHERE record_key = ? LIMIT 1;`,
    bind: [recordKey], rowMode: 'object', resultRows: rows
  });
  const row = rows[0] || null;
  return Object.freeze({
    tableExists: true,
    record: row ? Object.freeze({
      recordKey: row.record_key, marker: row.marker, pageInstance: row.page_instance,
      release: row.release, writtenAt: row.written_at
    }) : null,
    businessDataTouched: false,
    liveWritesEnabled: false
  });
}
