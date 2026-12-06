/* Bakry ERP V9.3.87 — isolated B5.2 lifecycle, recovery and performance probes. */
export const STAGE_B52_DATABASE = 'bakry_erp_stage_b5_core_probe.sqlite';
const FIXTURE_PREFIX = 'b52-';
const LIFECYCLE_TABLE = 'bakry_b52_lifecycle_probe';
const PERFORMANCE_TABLE = 'bakry_b52_performance_probe';
const PERFORMANCE_ROWS = 40;

function fail(message, name = 'Error') {
  const error = new Error(message);
  error.name = name;
  throw error;
}

function rows(db, sql, bind = []) {
  const resultRows = [];
  db.exec({ sql, bind, rowMode: 'object', resultRows });
  return resultRows;
}

function runIdFrom(payload) {
  const runId = String(payload?.runId || '');
  if (!new RegExp(`^${FIXTURE_PREFIX}[A-Za-z0-9-]{8,72}$`).test(runId)) {
    fail('معرّف اختبار B5.2 غير صالح؛ لم يتم تعديل أي سجل.', 'SecurityError');
  }
  return runId;
}

function ensureTables(db) {
  db.exec({ sql: `CREATE TABLE IF NOT EXISTS ${LIFECYCLE_TABLE} (
    run_id TEXT PRIMARY KEY NOT NULL,
    marker TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );` });
  db.exec({ sql: `CREATE TABLE IF NOT EXISTS ${PERFORMANCE_TABLE} (
    run_id TEXT NOT NULL,
    sequence_no INTEGER NOT NULL,
    value_text TEXT NOT NULL,
    PRIMARY KEY (run_id, sequence_no)
  );` });
}

function readIntegrity(db) {
  const result = rows(db, 'PRAGMA integrity_check;');
  return result[0]?.integrity_check || Object.values(result[0] || {})[0] || null;
}

function cleanInterruptedFixtures(db) {
  const lifecycle = rows(db, `SELECT run_id FROM ${LIFECYCLE_TABLE};`).map(row => String(row.run_id));
  const performance = rows(db, `SELECT run_id FROM ${PERFORMANCE_TABLE};`).map(row => String(row.run_id));
  const all = [...lifecycle, ...performance];
  if (all.some(id => !id.startsWith(FIXTURE_PREFIX))) {
    fail('قاعدة Probe تحتوي علامات لا تخص اختبارات B5.2. أوقفنا التنظيف دون حذفها.', 'SecurityError');
  }
  db.exec({ sql: `DELETE FROM ${LIFECYCLE_TABLE} WHERE run_id LIKE ?;`, bind: [`${FIXTURE_PREFIX}%`] });
  db.exec({ sql: `DELETE FROM ${PERFORMANCE_TABLE} WHERE run_id LIKE ?;`, bind: [`${FIXTURE_PREFIX}%`] });
  return all.length;
}

function prepare(db, payload) {
  const runId = runIdFrom(payload);
  ensureTables(db);
  const cleanedInterruptedFixtures = cleanInterruptedFixtures(db);
  const marker = `BAKRY_B52:${runId}`;
  const payloadValue = { stage: 'B5.2', purpose: 'isolated-worker-reopen-verification', sequence: 1 };
  const startedAt = globalThis.performance?.now?.() ?? Date.now();
  let performanceCount = 0;
  let performanceSum = 0;
  try {
    db.exec({ sql: 'BEGIN IMMEDIATE;' });
    db.exec({
      sql: `INSERT INTO ${LIFECYCLE_TABLE}(run_id, marker, payload_json, created_at) VALUES (?,?,?,?);`,
      bind: [runId, marker, JSON.stringify(payloadValue), new Date().toISOString()]
    });
    for (let index = 0; index < PERFORMANCE_ROWS; index += 1) {
      db.exec({
        sql: `INSERT INTO ${PERFORMANCE_TABLE}(run_id, sequence_no, value_text) VALUES (?,?,?);`,
        bind: [runId, index, `${marker}:${index}`]
      });
    }
    const aggregates = rows(db, `SELECT COUNT(*) AS row_count, COALESCE(SUM(sequence_no),0) AS sequence_sum FROM ${PERFORMANCE_TABLE} WHERE run_id=?;`, [runId]);
    performanceCount = Number(aggregates[0]?.row_count || 0);
    performanceSum = Number(aggregates[0]?.sequence_sum || 0);
    db.exec({ sql: 'COMMIT;' });
  } catch (error) {
    try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {}
    throw error;
  }
  const elapsedMs = Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - startedAt);
  if (performanceCount !== PERFORMANCE_ROWS || performanceSum !== (PERFORMANCE_ROWS * (PERFORMANCE_ROWS - 1)) / 2) {
    fail('فشل تحقق عدد أو مجموع سجلات اختبار الأداء داخل قاعدة Probe.');
  }
  return {
    phase: 'prepared', runId, marker, expectedPayload: payloadValue,
    performance: { rows: PERFORMANCE_ROWS, verifiedRows: performanceCount, sequenceSum: performanceSum, elapsedMs },
    cleanedInterruptedFixtures,
    databaseName: STAGE_B52_DATABASE,
    liveWritesEnabled: false,
    businessDataTouched: false
  };
}

function cleanupRun(db, runId, marker) {
  const existing = rows(db, `SELECT marker FROM ${LIFECYCLE_TABLE} WHERE run_id=?;`, [runId]);
  if (existing.length && existing[0].marker !== marker) {
    fail('علامة سجل B5.2 لا تطابق الاختبار الحالي؛ تم رفض حذفه.', 'SecurityError');
  }
  db.exec({ sql: `DELETE FROM ${PERFORMANCE_TABLE} WHERE run_id=?;`, bind: [runId] });
  db.exec({ sql: `DELETE FROM ${LIFECYCLE_TABLE} WHERE run_id=? AND marker=?;`, bind: [runId, marker] });
  const remainingLifecycle = rows(db, `SELECT COUNT(*) AS count FROM ${LIFECYCLE_TABLE} WHERE run_id=?;`, [runId]);
  const remainingPerformance = rows(db, `SELECT COUNT(*) AS count FROM ${PERFORMANCE_TABLE} WHERE run_id=?;`, [runId]);
  return Number(remainingLifecycle[0]?.count || 0) === 0 && Number(remainingPerformance[0]?.count || 0) === 0;
}

function verifyAndClean(db, payload) {
  ensureTables(db);
  const runId = runIdFrom(payload);
  const marker = `BAKRY_B52:${runId}`;
  const checks = [];
  const add = (name, passed, detail) => checks.push({ name, passed: passed === true, detail: String(detail || '') });
  const persisted = rows(db, `SELECT marker, payload_json FROM ${LIFECYCLE_TABLE} WHERE run_id=?;`, [runId])[0];
  let payloadValue = null;
  try { payloadValue = persisted ? JSON.parse(persisted.payload_json) : null; } catch (_) {}
  const persistencePassed = persisted?.marker === marker
    && payloadValue?.stage === 'B5.2'
    && payloadValue?.purpose === 'isolated-worker-reopen-verification'
    && payloadValue?.sequence === 1;
  add('استمرار السجل بعد إغلاق القاعدة وإعادة تشغيل Worker', persistencePassed,
    persistencePassed ? 'تمت قراءة العلامة والحمولة نفسها من الملف بعد إنشاء Dedicated Worker جديد.' : 'لم تُستعد علامة الاختبار أو حمولتها بعد إعادة الفتح.');

  const perfRows = rows(db, `SELECT COUNT(*) AS row_count, COALESCE(SUM(sequence_no),0) AS sequence_sum FROM ${PERFORMANCE_TABLE} WHERE run_id=?;`, [runId]);
  const count = Number(perfRows[0]?.row_count || 0);
  const sum = Number(perfRows[0]?.sequence_sum || 0);
  const performancePassed = count === PERFORMANCE_ROWS && sum === (PERFORMANCE_ROWS * (PERFORMANCE_ROWS - 1)) / 2;
  add('اختبار أداء SQLite المعزول', performancePassed,
    `${count} سجلًا تم حفظها وقراءتها؛ مجموع التسلسل ${sum}. لا يوجد حد زمني يغيّر نتيجة الاختبار حسب الجهاز.`);

  const rollbackId = `${runId}-rollback`;
  let duplicateRejected = false;
  try {
    db.exec({ sql: 'BEGIN IMMEDIATE;' });
    db.exec({ sql: `INSERT INTO ${LIFECYCLE_TABLE}(run_id,marker,payload_json,created_at) VALUES (?,?,?,?);`,
      bind: [rollbackId, `${marker}:rollback`, '{}', new Date().toISOString()] });
    db.exec({ sql: `INSERT INTO ${LIFECYCLE_TABLE}(run_id,marker,payload_json,created_at) VALUES (?,?,?,?);`,
      bind: [rollbackId, `${marker}:rollback`, '{}', new Date().toISOString()] });
    db.exec({ sql: 'COMMIT;' });
  } catch (error) {
    duplicateRejected = /UNIQUE|PRIMARY KEY|constraint/i.test(String(error?.message || error));
    try { db.exec({ sql: 'ROLLBACK;' }); } catch (_) {}
  }
  const rollbackRows = rows(db, `SELECT COUNT(*) AS count FROM ${LIFECYCLE_TABLE} WHERE run_id=?;`, [rollbackId]);
  const rollbackPassed = duplicateRejected && Number(rollbackRows[0]?.count || 0) === 0;
  add('Rollback بعد خطأ مفتاح مكرر', rollbackPassed,
    rollbackPassed ? 'رُفض الإدخال المكرر وأُلغيت المعاملة كاملة دون بقاء السجل الأول.' : 'لم يثبت التراجع الكامل عن معاملة الاختبار.');

  const integrity = readIntegrity(db);
  add('سلامة SQLite بعد إعادة الفتح', integrity === 'ok', `PRAGMA integrity_check: ${integrity}`);

  const cleanupSucceeded = cleanupRun(db, runId, marker);
  // The rollback key uses the same run prefix and is owned by this B5.2 invocation.
  db.exec({ sql: `DELETE FROM ${LIFECYCLE_TABLE} WHERE run_id=? AND marker=?;`, bind: [rollbackId, `${marker}:rollback`] });
  const remaining = rows(db, `SELECT (SELECT COUNT(*) FROM ${LIFECYCLE_TABLE} WHERE run_id LIKE ?) + (SELECT COUNT(*) FROM ${PERFORMANCE_TABLE} WHERE run_id LIKE ?) AS count;`, [`${runId}%`, `${runId}%`]);
  const empty = Number(remaining[0]?.count || 0) === 0;
  add('تنظيف ملفات الاختبار بعد التحقق', cleanupSucceeded && empty,
    cleanupSucceeded && empty ? 'تم حذف علامة دورة الحياة وسجلات الأداء والتحقق من عدم بقاء أي سجل تابع للتشغيل.' : 'تعذر تأكيد تنظيف كل سجلات هذا التشغيل.');

  return {
    phase: 'verified-and-cleaned',
    status: checks.every(check => check.passed) ? 'passed' : 'failed',
    checks,
    performance: { rows: count, sequenceSum: sum },
    cleanupSucceeded: cleanupSucceeded && empty,
    integrityCheck: integrity,
    databaseName: STAGE_B52_DATABASE,
    operationalDatabaseTouched: false,
    cleanOperationalDatabaseTouched: false,
    motodbChanged: false,
    indexedDbTouched: false,
    liveWritesEnabled: false,
    completedAt: new Date().toISOString()
  };
}

function cleanup(db, payload) {
  ensureTables(db);
  const runId = runIdFrom(payload);
  const marker = `BAKRY_B52:${runId}`;
  return {
    phase: 'cleanup', runId,
    cleanupSucceeded: cleanupRun(db, runId, marker),
    databaseName: STAGE_B52_DATABASE,
    businessDataTouched: false,
    liveWritesEnabled: false
  };
}

export function runStageB52StabilityProbe(db, payload = {}) {
  if (payload.databaseName !== STAGE_B52_DATABASE) {
    fail('اختبارات B5.2 مسموح بها داخل قاعدة Probe المعزولة فقط.', 'SecurityError');
  }
  switch (payload.phase) {
    case 'prepare': return prepare(db, payload);
    case 'verify-and-clean': return verifyAndClean(db, payload);
    case 'cleanup': return cleanup(db, payload);
    default: fail('مرحلة إجراء B5.2 غير معروفة.', 'TypeError');
  }
}
