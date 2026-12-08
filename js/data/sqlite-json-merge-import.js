/* Atomic, lossless JSON merge importer for Bakry ERP SQLite.
 * All source rows are preflighted and inserted operationally in one transaction.
 * Any unresolved non-null relationship, malformed row or validation failure aborts
 * the entire import; no record is silently skipped or archived instead.
 */
const IDENTIFIER = /^[a-z][a-z0-9_]{1,63}$/;
const safeName = value => {
  const name = String(value || '');
  if (!IDENTIFIER.test(name)) throw new TypeError(`اسم مخزن/عمود SQLite غير آمن: ${name}`);
  return name;
};
const rows = (db, sql, bind = []) => {
  const resultRows = [];
  db.exec({ sql, bind, rowMode: 'object', resultRows });
  return resultRows;
};
const one = (db, sql, bind = []) => rows(db, sql, bind)[0] || null;
const countRows = (obj) => Object.values(obj).reduce((sum, value) => sum + value.length, 0);
const isPlainRecord = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const normalizeId = value => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

function setAlias(record, aliases, value) {
  let wrote = false;
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(record, alias)) {
      record[alias] = value;
      wrote = true;
    }
  }
  if (!wrote && aliases.length) record[aliases[0]] = value;
}

function getAlias(record, aliases) {
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(record, alias)) return { found: true, value: record[alias], key: alias };
  }
  return { found: false, value: undefined, key: null };
}

function relationDescriptors(db, store) {
  const foreignKeys = rows(db, `PRAGMA foreign_key_list(${safeName(store)})`);
  const columns = rows(db, `PRAGMA table_info(${safeName(store)})`);
  const fieldRows = rows(db,
    'SELECT field_name,sql_column,aliases_json FROM bakry_sqlite_field_registry WHERE store_name=?', [store]);
  return foreignKeys.map(fk => {
    const column = String(fk.from || '');
    const field = fieldRows.find(item => String(item.sql_column) === column);
    let aliases = [column];
    if (field) {
      try { aliases.push(String(field.field_name), ...JSON.parse(field.aliases_json || '[]').map(String)); } catch (_) { aliases.push(String(field.field_name)); }
    }
    return {
      column: safeName(column),
      targetStore: safeName(fk.table),
      targetColumn: safeName(fk.to || 'id'),
      notNull: Boolean(columns.find(item => String(item.name) === column)?.notnull),
      aliases: [...new Set(aliases)]
    };
  });
}

export async function importJsonBackupBatched(db, payload, validateRecord, options = {}) {
  const report = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  if (String(payload?.databaseName || '') !== 'bakry_erp_clean_local_v1.sqlite') {
    throw new Error('استيراد JSON مسموح داخل قاعدة الأعمال المحلية المعتمدة فقط.');
  }
  if (typeof validateRecord !== 'function') throw new TypeError('مُدقّق سجلات SQLite غير متاح.');
  const digest = String(payload.sourceSha256 || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new TypeError('بصمة ملف JSON غير صالحة.');
  const tables = payload.tables;
  if (!isPlainRecord(tables)) throw new TypeError('خرائط جداول JSON غير صالحة.');
  const totalRecords = Number(payload.totalRecords);
  if (!Number.isSafeInteger(totalRecords) || totalRecords <= 0 || countRows(tables) !== totalRecords) {
    throw new Error(`لم تتطابق أعداد المصدر: الملف يذكر ${totalRecords} سجلًا، والجداول تحتوي ${countRows(tables)}.`);
  }
  const prior = one(db, 'SELECT import_id,imported_record_count,table_counts_json FROM bakry_json_import_history WHERE source_sha256=?', [digest]);
  if (prior) {
    return {
      alreadyImported: true, importId: prior.import_id,
      importedOperationalRecords: Number(prior.imported_record_count),
      sourceRecordCount: totalRecords, skippedRecords: 0, archiveOnlyRecords: 0,
      tableCounts: JSON.parse(prior.table_counts_json || '{}'), integrityCheck: 'ok', foreignKeyViolations: 0
    };
  }

  const activeStores = rows(db,
    "SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active' ORDER BY store_name")
    .map(row => safeName(row.store_name));
  const nonEmptySourceStores = Object.entries(tables).filter(([, data]) => Array.isArray(data) && data.length).map(([name]) => name);
  for (const [store, data] of Object.entries(tables)) {
    safeName(store);
    if (!Array.isArray(data)) throw new Error(`المخزن ${store} ليس مصفوفة سجلات؛ أوقفنا العملية دون إسقاط أي سجل.`);
    if (!activeStores.includes(store)) throw new Error(`المخزن ${store} غير مسجل تشغيليًا في SQLite. لا يمكن استيراد الملف كاملًا دون تخطي بيانات؛ لم نبدأ الكتابة.`);
  }
  for (const store of nonEmptySourceStores) if (!activeStores.includes(store)) {
    throw new Error(`المخزن ${store} غير متاح للاستيراد التشغيلي؛ لم يتم تخطيه أو أرشفته بدل الاستيراد، وتم إيقاف العملية بالكامل قبل الكتابة.`);
  }

  // Preflight ID remapping for each store. Original IDs are retained in payload metadata.
  const sourceIdCounts = new Map();
  const idMaps = new Map();
  const importedRows = new Map();
  const remappedIds = {};
  const sourceIdAmbiguities = new Map();
  for (const store of activeStores) {
    const incoming = tables[store] || [];
    const existingIds = new Set(rows(db, `SELECT id FROM ${safeName(store)}`).map(row => Number(row.id)));
    const maxIdRow = one(db, `SELECT COALESCE(MAX(id),0) AS max_id FROM ${safeName(store)}`);
    let nextId = Math.max(1, Number(maxIdRow?.max_id || 0) + 1);
    const counts = new Map();
    for (const record of incoming) {
      if (!isPlainRecord(record)) throw new Error(`المخزن ${store} يحتوي سجلًا ليس كائن JSON. لم تبدأ أي كتابة.`);
      const id = normalizeId(record.id);
      if (id !== null) counts.set(id, (counts.get(id) || 0) + 1);
    }
    sourceIdCounts.set(store, counts);
    const uniqueMap = new Map();
    const prepared = [];
    for (let ordinal = 0; ordinal < incoming.length; ordinal += 1) {
      const original = incoming[ordinal];
      const record = structuredClone(original);
      const oldId = normalizeId(original.id);
      let newId = oldId;
      if (newId === null || existingIds.has(newId)) {
        while (existingIds.has(nextId)) nextId += 1;
        if (!Number.isSafeInteger(nextId) || nextId <= 0) throw new Error(`نفدت مساحة المعرفات في ${store}. لم تبدأ الكتابة.`);
        newId = nextId++;
      }
      existingIds.add(newId);
      if (oldId !== null && counts.get(oldId) === 1) uniqueMap.set(oldId, newId);
      if (newId !== oldId) {
        record._bakryImportOriginalId = original.id ?? null;
        record._bakryImportIdRemapped = true;
        (remappedIds[store] ||= []).push({ from: original.id ?? null, to: newId, ordinal });
      }
      record.id = newId;
      prepared.push({ id: newId, oldId, ordinal, original, record, projection: null });
    }
    for (const [oldId, count] of counts) if (count > 1) sourceIdAmbiguities.set(`${store}:${oldId}`, count);
    idMaps.set(store, uniqueMap);
    importedRows.set(store, prepared);
  }

  // Rewrite foreign keys to remapped source IDs. An ambiguous or unresolvable
  // non-nullable link blocks the whole import; no row is dropped.
  const unresolvedRelationships = [];
  const descriptors = new Map(activeStores.map(store => [store, relationDescriptors(db, store)]));
  for (const store of activeStores) {
    for (const item of importedRows.get(store) || []) {
      for (const relation of descriptors.get(store) || []) {
        const current = getAlias(item.record, relation.aliases);
        if (!current.found || current.value === null || current.value === undefined || current.value === '') continue;
        const targetId = normalizeId(current.value);
        if (targetId === null) {
          if (relation.notNull) throw new Error(`علاقة إلزامية غير صالحة في ${store}[${item.ordinal}] -> ${relation.targetStore}.${relation.targetColumn}: ${current.value}. لم يبدأ الاستيراد.`);
          const detail = { store, ordinal: item.ordinal, field: current.key, targetStore: relation.targetStore, originalValue: current.value, reason: 'invalid-nullable-reference' };
          unresolvedRelationships.push(detail);
          item.record._bakryImportUnresolvedRelationships ||= [];
          item.record._bakryImportUnresolvedRelationships.push(detail);
          // Keep the source field unchanged inside payload_json. Only the SQL
          // projection is set NULL so SQLite's FK constraint remains valid.
          item.unresolvedProjectionColumns ||= new Set();
          item.unresolvedProjectionColumns.add(relation.column);
          continue;
        }
        const ambiguousKey = `${relation.targetStore}:${targetId}`;
        if (sourceIdAmbiguities.has(ambiguousKey)) {
          throw new Error(`العلاقة ${store}[${item.ordinal}] تشير إلى معرف مصدر مكرر ${relation.targetStore}.id=${targetId}؛ لا يمكن تحديد السجل المقصود بأمان. لم يتم تخطي أي سجل ولم تبدأ الكتابة. يلزم حسم هذه العلاقة أولًا.`);
        }
        const mapped = idMaps.get(relation.targetStore)?.get(targetId);
        if (mapped !== undefined) {
          if (mapped !== targetId) setAlias(item.record, relation.aliases, mapped);
          continue;
        }
        const targetExists = one(db, `SELECT 1 AS found FROM ${safeName(relation.targetStore)} WHERE ${safeName(relation.targetColumn)}=? LIMIT 1`, [targetId]);
        if (targetExists) continue;
        if (relation.notNull) {
          throw new Error(`تعذر حسم العلاقة الإلزامية ${store}[${item.ordinal}] -> ${relation.targetStore}.${relation.targetColumn}=${targetId}. لم يبدأ الاستيراد حتى لا نفقد أو نربط سجلًا خطأ.`);
        }
        const detail = { store, ordinal: item.ordinal, field: current.key, targetStore: relation.targetStore, originalValue: current.value, reason: 'nullable-parent-not-found' };
        unresolvedRelationships.push(detail);
        item.record._bakryImportUnresolvedRelationships ||= [];
        item.record._bakryImportUnresolvedRelationships.push(detail);
        // Preserve original foreign-key value in the JSON payload; SQL's
        // nullable FK projection remains NULL and is explicitly audited.
        item.unresolvedProjectionColumns ||= new Set();
        item.unresolvedProjectionColumns.add(relation.column);
      }
    }
  }

  // Domain validation must succeed for every source row before the write transaction.
  const tableCounts = {};
  let validated = 0;
  for (const store of activeStores) {
    const prepared = importedRows.get(store) || [];
    tableCounts[store] = prepared.length;
    for (const item of prepared) {
      const validation = validateRecord(db, store, item.record);
      item.record = validation?.record || item.record;
      item.projection = { ...(validation?.projection || {}) };
      for (const column of item.unresolvedProjectionColumns || []) item.projection[column] = null;
      item.id = Number(item.record.id);
      if (!Number.isSafeInteger(item.id) || item.id <= 0) throw new Error(`فشل التحقق من معرف ${store}[${item.ordinal}].`);
      validated += 1;
    }
  }
  if (validated !== totalRecords) throw new Error(`تم التحقق من ${validated} سجلًا فقط من ${totalRecords}؛ لم تبدأ الكتابة.`);
  report({ phase: 'preflight-complete', percent: 20, validated, totalRecords });

  const importId = String(payload.importId || `import-${Date.now()}`);
  const previousForeignKeys = Number(one(db, 'PRAGMA foreign_keys')?.foreign_keys || 0);
  let inserted = 0;
  let processed = 0;
  try {
    db.exec({ sql: 'PRAGMA foreign_keys=ON' });
    db.exec({ sql: 'BEGIN IMMEDIATE' });
    db.exec({ sql: 'PRAGMA defer_foreign_keys=ON' });
    const importedAt = new Date().toISOString();
    for (const store of activeStores) {
      const prepared = importedRows.get(store) || [];
      if (!prepared.length) continue;
      const groups = new Map();
      for (const item of prepared) {
        const projection = item.projection || {};
        const projectionColumns = Object.keys(projection).sort().map(safeName);
        const columns = ['id', 'cloud_uuid', 'cloud_revision', 'payload_json', 'imported_from_json', ...projectionColumns];
        const key = columns.join('|');
        if (!groups.has(key)) groups.set(key, { columns, values: [] });
        const group = groups.get(key);
        const cloudUuid = item.record._cloudUuid == null ? null : String(item.record._cloudUuid);
        const cloudRevision = Number.isSafeInteger(Number(item.record._cloudRevision)) && Number(item.record._cloudRevision) >= 0 ? Number(item.record._cloudRevision) : 0;
        group.values.push([item.id, cloudUuid, cloudRevision, JSON.stringify(item.record), 1, ...projectionColumns.map(column => projection[column] ?? null)]);
      }
      for (const group of groups.values()) {
        const width = group.columns.length;
        const chunkSize = Math.max(1, Math.min(200, Math.floor(6000 / width)));
        for (let offset = 0; offset < group.values.length; offset += chunkSize) {
          const chunk = group.values.slice(offset, offset + chunkSize);
          const placeholders = chunk.map(() => `(${group.columns.map(() => '?').join(',')})`).join(',');
          const bind = chunk.flat();
          db.exec({ sql: `INSERT INTO ${safeName(store)}(${group.columns.join(',')}) VALUES ${placeholders}`, bind });
          inserted += chunk.length;
          processed += chunk.length;
          report({ phase: 'importing', store, processed, totalRecords, percent: 20 + (processed / totalRecords) * 70 });
        }
      }
      const count = Number(one(db, `SELECT COUNT(*) AS count FROM ${safeName(store)} WHERE imported_from_json=1`)?.count || 0);
      if (count < prepared.length) throw new Error(`عدد سجلات الاستيراد في ${store} أقل من المتوقع.`);
    }
    if (inserted !== totalRecords) throw new Error(`تم إدخال ${inserted} من ${totalRecords} سجلًا فقط؛ سيتم التراجع عن المعاملة كاملة.`);
    const integrity = one(db, 'PRAGMA integrity_check')?.integrity_check;
    if (integrity !== 'ok') throw new Error(`فشل فحص سلامة SQLite قبل اعتماد الاستيراد: ${integrity || 'unknown'}`);
    const foreignKeyViolations = rows(db, 'PRAGMA foreign_key_check');
    if (foreignKeyViolations.length) throw new Error(`فشل فحص العلاقات بعد الاستيراد: ${foreignKeyViolations.length} مخالفة. سيتم التراجع عن جميع السجلات.`);
    const remappedIdsJson = JSON.stringify(remappedIds);
    const unresolvedJson = JSON.stringify(unresolvedRelationships);
    db.exec({
      sql: `INSERT INTO bakry_json_import_history(import_id,source_sha256,source_file_name,imported_at,source_record_count,imported_record_count,table_counts_json,remapped_ids_json,unresolved_relationships_json)
            VALUES (?,?,?,?,?,?,?,?,?)`,
      bind: [importId, digest, String(payload.sourceFileName || 'backup.json').slice(0, 240), importedAt,
        totalRecords, inserted, JSON.stringify(tableCounts), remappedIdsJson, unresolvedJson]
    });
    db.exec({ sql: 'COMMIT' });
    report({ phase: 'complete', percent: 100, processed: inserted, totalRecords });
    return {
      alreadyImported: false, importId, sourceRecordCount: totalRecords,
      importedOperationalRecords: inserted, skippedRecords: 0, archiveOnlyRecords: 0,
      mergedRecords: 0, remappedRecords: Object.values(remappedIds).reduce((sum, list) => sum + list.length, 0),
      tableCounts, remappedIds, unresolvedRelationships, integrityCheck: 'ok', foreignKeyViolations: 0,
      transaction: 'committed-atomic', importMode: 'lossless-batched-merge'
    };
  } catch (error) {
    try { db.exec({ sql: 'ROLLBACK' }); } catch (_) {}
    throw new Error(`تم إيقاف الاستيراد والتراجع عن العملية كاملة؛ لم يتم تخطي أو اعتماد أي سجل: ${error?.message || error}`);
  } finally {
    try { db.exec({ sql: `PRAGMA foreign_keys=${previousForeignKeys ? 'ON' : 'OFF'}` }); } catch (_) {}
  }
}
