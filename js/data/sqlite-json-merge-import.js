/* Lossless open-world JSON importer — V9.4.18 R6.2 HF62.
 * Every parsed source record is committed to bakry_import_preserved_records.
 * Only records that validate against a registered business store are projected
 * into operational tables. Missing stores, malformed records, and unresolved
 * relationships remain preserved-only; they never block retention of siblings.
 * Both layers and the import audit row commit atomically in one SQLite transaction.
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
const isPlainRecord = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const normalizeId = value => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};
const cloneJson = value => JSON.parse(JSON.stringify(value));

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
      try { aliases.push(String(field.field_name), ...JSON.parse(field.aliases_json || '[]').map(String)); }
      catch (_) { aliases.push(String(field.field_name)); }
    }
    return {
      column: safeName(column), targetStore: safeName(fk.table),
      targetColumn: safeName(fk.to || 'id'),
      notNull: Boolean(columns.find(item => String(item.name) === column)?.notnull),
      aliases: [...new Set(aliases)]
    };
  });
}

function buildSourceEntries(payload) {
  if (Array.isArray(payload.sourceEntries)) return payload.sourceEntries;
  const tables = payload.tables;
  if (!isPlainRecord(tables)) throw new TypeError('مصادر JSON غير صالحة.');
  return Object.entries(tables).map(([sourceName, records]) => ({
    sourceName, targetStore: sourceName, records: Array.isArray(records) ? records : [],
    sourceCount: Array.isArray(records) ? records.length : 0
  }));
}

function serializeSourceRecord(value, sourceName, ordinal) {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new TypeError(`تعذر ترميز ${sourceName}[${ordinal}] بصيغة JSON.`);
  return encoded;
}

function sourceRecordId(value) {
  if (!isPlainRecord(value) || value.id === undefined || value.id === null) return null;
  try { return String(value.id).slice(0, 1000); } catch (_) { return null; }
}

function buildExistingIdSet(db, store) {
  const existing = new Set(rows(db, `SELECT id FROM ${safeName(store)}`).map(row => Number(row.id)));
  const maximum = Number(one(db, `SELECT COALESCE(MAX(id),0) AS max_id FROM ${safeName(store)}`)?.max_id || 0);
  return { existing, nextId: Math.max(1, maximum + 1) };
}

function countPreservedByDigest(db, digest) {
  return Number(one(db, 'SELECT COUNT(*) AS count FROM bakry_import_preserved_records WHERE source_sha256=?', [digest])?.count || 0);
}

function backfillPriorImport(db, prior, sourceEntries, totalRecords, digest, importedAt) {
  const priorSourceCount = Number(prior.source_record_count || 0);
  if (priorSourceCount && priorSourceCount !== totalRecords) {
    throw new Error(`بصمة الملف مسجلة سابقًا بعدد ${priorSourceCount} سجلًا، بينما الملف الحالي يحتوي ${totalRecords}.`);
  }
  const priorRemaps = JSON.parse(prior.remapped_ids_json || '{}');
  const tableCounts = {};
  const importId = String(prior.import_id);
  let saved = 0;
  for (const entry of sourceEntries) {
    const sourceName = String(entry.sourceName || '(empty-key)');
    const targetStore = typeof entry.targetStore === 'string' && IDENTIFIER.test(entry.targetStore) ? entry.targetStore : null;
    tableCounts[sourceName] = Number(tableCounts[sourceName] || 0) + entry.records.length;
    const remaps = new Map((priorRemaps[targetStore] || []).map(item => [Number(item.ordinal), Number(item.to)]));
    for (let ordinal = 0; ordinal < entry.records.length; ordinal += 1) {
      const sourceRecord = entry.records[ordinal];
      const sourceRecordIdValue = sourceRecordId(sourceRecord);
      let targetRecordId = sourceRecordIdValue === null ? null : normalizeId(sourceRecordIdValue);
      if (remaps.has(ordinal)) targetRecordId = remaps.get(ordinal);
      const disposition = targetStore && isPlainRecord(sourceRecord) ? 'operational' : 'preserved-only';
      db.exec({
        sql: `INSERT OR IGNORE INTO bakry_import_preserved_records
          (import_id,source_sha256,source_store,source_ordinal,source_record_id,record_json,target_store,target_record_id,disposition,reason,imported_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        bind: [importId, digest, sourceName, ordinal, sourceRecordIdValue,
          serializeSourceRecord(sourceRecord, sourceName, ordinal), targetStore,
          disposition === 'operational' ? targetRecordId : null, disposition,
          'backfilled-from-prior-r4.8-import', importedAt]
      });
      saved += 1;
    }
  }
  const stored = countPreservedByDigest(db, digest);
  if (stored !== totalRecords) throw new Error(`تعذر استكمال الحفظ الخام لعملية سابقة: ${stored} من ${totalRecords}.`);
  db.exec({
    sql: `UPDATE bakry_json_import_history
          SET imported_record_count=?,operational_record_count=?,preserved_record_count=?,preservation_version=1
          WHERE source_sha256=?`,
    bind: [totalRecords, Number(prior.imported_record_count || 0), totalRecords - Number(prior.imported_record_count || 0), digest]
  });
  return {
    alreadyImported: true, importId, sourceRecordCount: totalRecords,
    importedRecordCount: totalRecords,
    importedOperationalRecords: Number(prior.imported_record_count || 0),
    preservedRawRecords: totalRecords,
    preservedOnlyRecords: totalRecords - Number(prior.imported_record_count || 0),
    skippedRecords: 0, archiveOnlyRecords: 0, tableCounts,
    integrityCheck: 'ok', foreignKeyViolations: 0, backfilledSourceRetention: true
  };
}

export async function importJsonBackupBatched(db, payload, validateRecord, options = {}) {
  const report = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  if (String(payload?.databaseName || '') !== 'bakry_erp_clean_local_v1.sqlite') {
    throw new Error('استيراد JSON مسموح داخل قاعدة الأعمال المحلية المعتمدة فقط.');
  }
  if (typeof validateRecord !== 'function') throw new TypeError('مُدقّق سجلات SQLite غير متاح.');
  const digest = String(payload.sourceSha256 || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new TypeError('بصمة ملف JSON غير صالحة.');

  const sourceEntries = buildSourceEntries(payload);
  if (!sourceEntries.length) throw new Error('لا توجد جداول مصدرية في ملف JSON.');
  let totalRecords = 0;
  const tableCounts = {};
  for (const entry of sourceEntries) {
    if (!entry || typeof entry.sourceName !== 'string' || !Array.isArray(entry.records)) {
      throw new TypeError('مدخل مصدر JSON غير صالح.');
    }
    totalRecords += entry.records.length;
    tableCounts[entry.sourceName] = Number(tableCounts[entry.sourceName] || 0) + entry.records.length;
  }
  if (!Number.isSafeInteger(totalRecords) || totalRecords <= 0 || totalRecords !== Number(payload.totalRecords)) {
    throw new Error(`إجمالي المصدر غير متطابق: بيانات الملف ${payload.totalRecords}، السجلات الفعلية ${totalRecords}.`);
  }

  const prior = one(db, 'SELECT * FROM bakry_json_import_history WHERE source_sha256=?', [digest]);
  if (prior && Number(prior.preservation_version || 0) >= 1) {
    const saved = countPreservedByDigest(db, digest);
    const preservedOnlyStored = Number(one(db, "SELECT COUNT(*) AS count FROM bakry_import_preserved_records WHERE source_sha256=? AND disposition='preserved-only'", [digest])?.count || 0);
    if (saved !== totalRecords || Number(prior.source_record_count || 0) !== totalRecords ||
        preservedOnlyStored !== Number(prior.preserved_record_count || 0)) {
      throw new Error(`سجل الاستيراد السابق غير مكتمل في مخزن الحفظ الخام (${saved}/${totalRecords}). لم نكرر العملية.`);
    }
    return {
      alreadyImported: true, importId: prior.import_id, sourceRecordCount: totalRecords,
      importedRecordCount: totalRecords,
      importedOperationalRecords: Number(prior.operational_record_count || 0),
      preservedRawRecords: saved, preservedOnlyRecords: Number(prior.preserved_record_count || 0),
      skippedRecords: 0, archiveOnlyRecords: 0,
      tableCounts: JSON.parse(prior.table_counts_json || '{}'), integrityCheck: 'ok', foreignKeyViolations: 0
    };
  }
  if (prior) {
    const importedAt = new Date().toISOString();
    try {
      db.exec({ sql: 'BEGIN IMMEDIATE' });
      const backfill = backfillPriorImport(db, prior, sourceEntries, totalRecords, digest, importedAt);
      const integrity = one(db, 'PRAGMA integrity_check')?.integrity_check;
      if (integrity !== 'ok') throw new Error(`فشل فحص SQLite بعد استكمال الحفظ السابق: ${integrity || 'unknown'}.`);
      db.exec({ sql: 'COMMIT' });
      return backfill;
    } catch (error) {
      try { db.exec({ sql: 'ROLLBACK' }); } catch (_) {}
      throw new Error(`تعذر استكمال الحفظ الخام لعملية استيراد سابقة؛ لم نكرر السجلات التشغيلية: ${error?.message || error}`);
    }
  }

  const activeStores = rows(db,
    "SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active' ORDER BY store_name")
    .map(row => safeName(row.store_name));
  const activeSet = new Set(activeStores);
  const incomingByStore = new Map(activeStores.map(store => [store, []]));
  const rawStoreIds = new Map();
  let rawOrdinal = 0;
  for (const entry of sourceEntries) {
    const target = typeof entry.targetStore === 'string' && activeSet.has(entry.targetStore) ? entry.targetStore : null;
    if (!target) continue;
    const list = incomingByStore.get(target);
    for (let ordinal = 0; ordinal < entry.records.length; ordinal += 1) {
      const original = entry.records[ordinal];
      if (isPlainRecord(original)) {
        const id = normalizeId(original.id);
        if (id !== null) {
          const key = `${target}:${id}`;
          rawStoreIds.set(key, (rawStoreIds.get(key) || 0) + 1);
        }
      }
      list.push({ sourceName: entry.sourceName, sourceOrdinal: ordinal, rawOrdinal: rawOrdinal++, original,
        rawTarget: target, record: isPlainRecord(original) ? cloneJson(original) : null,
        operational: false, reason: null, unresolvedProjectionColumns: new Set(), projection: null, id: null, oldId: null });
    }
  }

  // Map IDs across the combined source records for each destination store.
  // Duplicate source IDs are intentionally not guessed when resolving children.
  const idMaps = new Map();
  const sourceIdAmbiguities = new Set();
  const remappedIds = {};
  for (const store of activeStores) {
    const candidates = incomingByStore.get(store) || [];
    const { existing, nextId: initialNextId } = buildExistingIdSet(db, store);
    let nextId = initialNextId;
    const counts = new Map();
    for (const item of candidates) {
      const id = item.record ? normalizeId(item.record.id) : null;
      if (id !== null) counts.set(id, (counts.get(id) || 0) + 1);
    }
    const uniqueMap = new Map();
    for (const item of candidates) {
      if (!item.record) { item.reason = 'malformed-source-record'; continue; }
      const oldId = normalizeId(item.record.id);
      let newId = oldId;
      if (newId === null || existing.has(newId)) {
        while (existing.has(nextId)) nextId += 1;
        if (!Number.isSafeInteger(nextId) || nextId <= 0) throw new Error(`نفدت مساحة معرفات SQLite في ${store}.`);
        newId = nextId++;
      }
      existing.add(newId);
      item.oldId = oldId;
      item.id = newId;
      item.record.id = newId;
      if (oldId !== null && counts.get(oldId) === 1) uniqueMap.set(oldId, newId);
      if (newId !== oldId) (remappedIds[store] ||= []).push({ from: item.original.id ?? null, to: newId, ordinal: item.sourceOrdinal, sourceStore: item.sourceName });
      if (oldId !== null && counts.get(oldId) > 1) sourceIdAmbiguities.add(`${store}:${oldId}`);
    }
    idMaps.set(store, uniqueMap);
  }

  const unresolvedRelationships = [];
  const descriptors = new Map(activeStores.map(store => [store, relationDescriptors(db, store)]));
  for (const store of activeStores) {
    for (const item of incomingByStore.get(store) || []) {
      if (!item.record) continue;
      for (const relation of descriptors.get(store) || []) {
        const current = getAlias(item.record, relation.aliases);
        if (!current.found || current.value === null || current.value === undefined || current.value === '') continue;
        const targetId = normalizeId(current.value);
        let resolvedId = null;
        let reason = null;
        if (targetId === null) reason = 'invalid-reference-value';
        else {
          const relationKey = `${relation.targetStore}:${targetId}`;
          if (sourceIdAmbiguities.has(relationKey)) reason = 'ambiguous-duplicate-source-id';
          else if (idMaps.get(relation.targetStore)?.has(targetId)) resolvedId = idMaps.get(relation.targetStore).get(targetId);
          else if (rawStoreIds.has(relationKey)) reason = 'source-parent-not-operational';
          else if (one(db, `SELECT 1 AS found FROM ${safeName(relation.targetStore)} WHERE ${safeName(relation.targetColumn)}=? LIMIT 1`, [targetId])) resolvedId = targetId;
          else reason = 'parent-not-found';
        }
        if (resolvedId !== null) {
          if (resolvedId !== targetId) setAlias(item.record, relation.aliases, resolvedId);
          continue;
        }
        const detail = { store, sourceStore: item.sourceName, ordinal: item.sourceOrdinal,
          field: current.key, targetStore: relation.targetStore, originalValue: current.value,
          required: relation.notNull, reason };
        unresolvedRelationships.push(detail);
        if (relation.notNull) {
          item.reason ||= `required-relation-${reason}`;
        } else {
          setAlias(item.record, relation.aliases, null);
          item.unresolvedProjectionColumns.add(relation.column);
        }
      }
    }
  }

  // A failed field/domain mapping makes only that record preserved-only.
  // Other independent records continue through the same all-or-nothing transaction.
  let operationalPrepared = 0;
  let validated = 0;
  for (const store of activeStores) {
    for (const item of incomingByStore.get(store) || []) {
      if (!item.record || item.reason) continue;
      try {
        const validation = validateRecord(db, store, item.record);
        item.record = cloneJson(validation?.record || item.record);
        item.projection = { ...(validation?.projection || {}) };
        for (const column of item.unresolvedProjectionColumns) item.projection[column] = null;
        item.id = Number(item.record.id);
        if (!Number.isSafeInteger(item.id) || item.id <= 0) throw new Error('معرف تشغيلي غير صالح.');
        item.operational = true;
        operationalPrepared += 1;
        validated += 1;
      } catch (error) {
        item.reason = `domain-validation:${String(error?.message || error).slice(0, 240)}`;
        item.operational = false;
      }
    }
  }

  // Validation can make a previously mapped parent source-only. Re-check the
  // operational relationship graph after validation so no child points at a
  // parent that will not be inserted. Repeat to a fixed point for multi-level
  // dependencies. Optional links become NULL in the operational projection;
  // required links make only the dependent child source-only.
  let relationshipStateChanged = true;
  let relationshipPass = 0;
  while (relationshipStateChanged && relationshipPass <= totalRecords) {
    relationshipStateChanged = false;
    relationshipPass += 1;
    const availableIds = new Map(activeStores.map(store => [store,
      new Set((incomingByStore.get(store) || []).filter(item => item.operational).map(item => item.id))]));
    for (const store of activeStores) {
      for (const item of incomingByStore.get(store) || []) {
        if (!item.operational) continue;
        for (const relation of descriptors.get(store) || []) {
          const current = getAlias(item.record, relation.aliases);
          if (!current.found || current.value === null || current.value === undefined || current.value === '') continue;
          const targetId = normalizeId(current.value);
          const existsInDatabase = targetId !== null && Boolean(one(db,
            `SELECT 1 AS found FROM ${safeName(relation.targetStore)} WHERE ${safeName(relation.targetColumn)}=? LIMIT 1`, [targetId]));
          const existsInIncoming = targetId !== null && Boolean(availableIds.get(relation.targetStore)?.has(targetId));
          if (existsInDatabase || existsInIncoming) continue;
          const reason = 'mapped-parent-not-operational';
          const detail = { store, sourceStore: item.sourceName, ordinal: item.sourceOrdinal,
            field: current.key, targetStore: relation.targetStore, originalValue: current.value,
            required: relation.notNull, reason };
          unresolvedRelationships.push(detail);
          if (relation.notNull) {
            item.operational = false;
            item.reason = `required-relation-${reason}`;
            operationalPrepared = Math.max(0, operationalPrepared - 1);
            relationshipStateChanged = true;
            break;
          }
          setAlias(item.record, relation.aliases, null);
          item.unresolvedProjectionColumns.add(relation.column);
          if (item.projection) item.projection[relation.column] = null;
        }
      }
    }
  }

  const sourceRawPlan = [];
  for (const entry of sourceEntries) {
    const target = typeof entry.targetStore === 'string' && activeSet.has(entry.targetStore) ? entry.targetStore : null;
    const matching = target ? incomingByStore.get(target) || [] : [];
    for (let ordinal = 0; ordinal < entry.records.length; ordinal += 1) {
      const candidate = matching.find(item => item.sourceName === entry.sourceName && item.sourceOrdinal === ordinal);
      sourceRawPlan.push({ entry, sourceName: String(entry.sourceName || '(empty-key)'), ordinal,
        original: entry.records[ordinal], candidate: candidate || null,
        targetStore: candidate?.rawTarget || null,
        targetRecordId: candidate?.operational ? candidate.id : null,
        disposition: candidate?.operational ? 'operational' : 'preserved-only',
        reason: candidate?.reason || (candidate ? 'not-operationally-mapped' :
          (target ? 'record-not-operationally-projectable' : 'unknown-or-protected-source-store')) });
    }
  }
  if (sourceRawPlan.length !== totalRecords) throw new Error('تعذر بناء خطة حفظ المصدر لكل السجلات؛ لم تبدأ الكتابة.');
  report({ phase: 'preflight-complete', percent: 20, validated, totalRecords,
    operationalCandidates: operationalPrepared, preservedOnly: totalRecords - operationalPrepared });

  const importId = String(payload.importId || `import-${Date.now()}`).slice(0, 100);
  const importedAt = new Date().toISOString();
  const previousForeignKeys = Number(one(db, 'PRAGMA foreign_keys')?.foreign_keys || 0);
  let operationalInserted = 0;
  let preservedInserted = 0;
  let processed = 0;
  try {
    db.exec({ sql: 'PRAGMA foreign_keys=ON' });
    db.exec({ sql: 'BEGIN IMMEDIATE' });
    db.exec({ sql: 'PRAGMA defer_foreign_keys=ON' });

    // Preserve the original source records first. This table is separate from
    // the independently managed local subscription/license database.
    const rawBatches = [];
    for (const item of sourceRawPlan) {
      const sourceId = sourceRecordId(item.original);
      rawBatches.push([importId, digest, item.sourceName, item.ordinal, sourceId,
        serializeSourceRecord(item.original, item.sourceName, item.ordinal),
        item.targetStore, item.targetRecordId, item.disposition, item.reason, importedAt]);
    }
    const rawChunkSize = 150;
    for (let offset = 0; offset < rawBatches.length; offset += rawChunkSize) {
      const chunk = rawBatches.slice(offset, offset + rawChunkSize);
      const placeholders = chunk.map(() => '(?,?,?,?,?,?,?,?,?,?,?)').join(',');
      db.exec({
        sql: `INSERT INTO bakry_import_preserved_records
          (import_id,source_sha256,source_store,source_ordinal,source_record_id,record_json,target_store,target_record_id,disposition,reason,imported_at)
          VALUES ${placeholders}`,
        bind: chunk.flat()
      });
      preservedInserted += chunk.length;
      report({ phase: 'preserving-source', processed: preservedInserted, totalRecords,
        percent: 20 + (preservedInserted / totalRecords) * 20 });
    }
    const rawCount = countPreservedByDigest(db, digest);
    if (rawCount !== totalRecords) throw new Error(`حفظ المصدر غير مكتمل: ${rawCount}/${totalRecords}.`);

    // Insert only valid operational projections. Source-only rows remain intact
    // in the raw store. If a row-specific SQLite constraint still rejects a
    // projection, keep that row raw-only and continue with the other records.
    const insertedItems = new Map();
    const importedRowKey = (store, id) => `${store}:${id}`;
    const markPreservedOnly = (item, reason) => {
      if (!item || !item.operational) return;
      item.operational = false;
      item.didInsert = false;
      item.reason = String(reason || 'operational-projection-rejected').slice(0, 400);
      operationalInserted = Math.max(0, operationalInserted - 1);
      db.exec({
        sql: `UPDATE bakry_import_preserved_records
              SET disposition='preserved-only',target_record_id=NULL,reason=?
              WHERE import_id=? AND source_sha256=? AND source_store=? AND source_ordinal=?`,
        bind: [item.reason, importId, digest, item.sourceName, item.sourceOrdinal]
      });
    };
    let recordSavepoint = 0;
    for (const store of activeStores) {
      const prepared = (incomingByStore.get(store) || []).filter(item => item.operational);
      if (!prepared.length) continue;
      const groups = new Map();
      for (const item of prepared) {
        const projection = item.projection || {};
        const projectionColumns = Object.keys(projection).sort().map(safeName);
        const columns = ['id', 'cloud_uuid', 'cloud_revision', 'payload_json', 'imported_from_json', ...projectionColumns];
        const key = columns.join('|');
        if (!groups.has(key)) groups.set(key, { columns, values: [], items: [] });
        const group = groups.get(key);
        const cloudUuid = item.record._cloudUuid == null ? null : String(item.record._cloudUuid);
        const cloudRevision = Number.isSafeInteger(Number(item.record._cloudRevision)) && Number(item.record._cloudRevision) >= 0
          ? Number(item.record._cloudRevision) : 0;
        group.values.push([item.id, cloudUuid, cloudRevision, JSON.stringify(item.record), 1,
          ...projectionColumns.map(column => projection[column] ?? null)]);
        group.items.push(item);
      }
      for (const group of groups.values()) {
        const width = group.columns.length;
        const chunkSize = Math.max(1, Math.min(150, Math.floor(6000 / width)));
        for (let offset = 0; offset < group.values.length; offset += chunkSize) {
          const chunk = group.values.slice(offset, offset + chunkSize);
          const chunkItems = group.items.slice(offset, offset + chunkSize);
          const placeholders = chunk.map(() => `(${group.columns.map(() => '?').join(',')})`).join(',');
          const sql = `INSERT INTO ${safeName(store)}(${group.columns.join(',')}) VALUES ${placeholders}`;
          try {
            db.exec({ sql, bind: chunk.flat() });
            for (const item of chunkItems) {
              item.didInsert = true;
              insertedItems.set(importedRowKey(store, item.id), item);
            }
            operationalInserted += chunk.length;
          } catch (batchError) {
            // A failed multi-row statement is retried one row at a time. This
            // isolates the incompatible projection without losing its source.
            for (let index = 0; index < chunkItems.length; index += 1) {
              const item = chunkItems[index];
              const savepoint = `json_import_row_${++recordSavepoint}`;
              db.exec({ sql: `SAVEPOINT ${savepoint}` });
              try {
                db.exec({ sql: `INSERT INTO ${safeName(store)}(${group.columns.join(',')}) VALUES (${group.columns.map(() => '?').join(',')})`, bind: chunk[index] });
                db.exec({ sql: `RELEASE SAVEPOINT ${savepoint}` });
                item.didInsert = true;
                insertedItems.set(importedRowKey(store, item.id), item);
                operationalInserted += 1;
              } catch (rowError) {
                try { db.exec({ sql: `ROLLBACK TO SAVEPOINT ${savepoint}` }); } catch (_) {}
                try { db.exec({ sql: `RELEASE SAVEPOINT ${savepoint}` }); } catch (_) {}
                item.reason = `sqlite-constraint:${String(rowError?.message || batchError?.message || rowError).slice(0, 320)}`;
                item.operational = false;
                item.didInsert = false;
                db.exec({
                  sql: `UPDATE bakry_import_preserved_records
                        SET disposition='preserved-only',target_record_id=NULL,reason=?
                        WHERE import_id=? AND source_sha256=? AND source_store=? AND source_ordinal=?`,
                  bind: [item.reason, importId, digest, item.sourceName, item.sourceOrdinal]
                });
              }
            }
          }
          processed += chunkItems.length;
          report({ phase: 'importing-operational', store, processed,
            totalRecords: operationalPrepared,
            percent: 40 + (processed / Math.max(1, operationalPrepared)) * 48 });
        }
      }
    }

    // Resolve any remaining FK violations caused by SQLite-level restrictions or
    // delete cascades. Only rows inserted by this transaction can be downgraded;
    // pre-existing records are never deleted or rewritten by recovery.
    let fkRows = rows(db, 'PRAGMA foreign_key_check');
    let fkRecoveryPass = 0;
    while (fkRows.length && fkRecoveryPass <= totalRecords) {
      fkRecoveryPass += 1;
      let recovered = false;
      // SQLite may report multiple broken FK columns for the same child row.
      // Recover each imported child once, not once per violated column.
      const childViolations = new Map();
      for (const violation of fkRows) {
        const childStore = String(violation.table || '');
        const childId = Number(violation.rowid);
        const key = Number.isSafeInteger(childId) ? importedRowKey(childStore, childId) : null;
        if (key && !childViolations.has(key)) childViolations.set(key, violation);
      }
      for (const [key, violation] of childViolations) {
        const childStore = String(violation.table || '');
        const childId = Number(violation.rowid);
        const item = insertedItems.get(key);
        if (!item || !item.didInsert) {
          throw new Error(`تعذر إصلاح علاقة قائمة دون لمس بيانات سابقة: ${childStore}[${String(violation.rowid)}].`);
        }
        const childStillExists = one(db,
          `SELECT 1 AS found FROM ${safeName(childStore)} WHERE id=? AND imported_from_json=1 LIMIT 1`, [childId]);
        if (childStillExists) {
          db.exec({ sql: `DELETE FROM ${safeName(childStore)} WHERE id=? AND imported_from_json=1`, bind: [childId] });
        }
        markPreservedOnly(item, `foreign-key-integrity:${String(violation.parent || 'unknown-parent')}`);
        recovered = true;
      }
      // ON DELETE CASCADE may remove imported descendants; retain them raw-only.
      for (const [key, item] of insertedItems) {
        if (!item.operational || !item.didInsert) continue;
        const store = key.slice(0, key.lastIndexOf(':'));
        const exists = one(db, `SELECT 1 AS found FROM ${safeName(store)} WHERE id=? AND imported_from_json=1`, [item.id]);
        if (!exists) {
          markPreservedOnly(item, 'dependent-row-cascaded-during-integrity-recovery');
          recovered = true;
        }
      }
      if (!recovered) throw new Error(`لم يمكن معالجة ${fkRows.length} مخالفة مفاتيح أجنبية دون تغيير بيانات موجودة.`);
      fkRows = rows(db, 'PRAGMA foreign_key_check');
    }
    if (fkRows.length) throw new Error(`تبقت ${fkRows.length} مخالفة علاقات بعد معالجة السجلات المصدرية.`);

    const integrity = one(db, 'PRAGMA integrity_check')?.integrity_check;
    if (integrity !== 'ok') throw new Error(`فشل فحص سلامة SQLite: ${integrity || 'unknown'}.`);
    const foreignKeyViolations = rows(db, 'PRAGMA foreign_key_check');
    if (foreignKeyViolations.length) {
      throw new Error(`ظهرت ${foreignKeyViolations.length} مخالفة علاقات في السجلات التشغيلية؛ تم إيقاف المعاملة لحماية قاعدة البيانات.`);
    }

    const remappedIdsJson = JSON.stringify(remappedIds);
    const unresolvedJson = JSON.stringify(unresolvedRelationships);
    const preservedOnlyRecords = totalRecords - operationalInserted;
    db.exec({
      sql: `INSERT INTO bakry_json_import_history
        (import_id,source_sha256,source_file_name,imported_at,source_record_count,imported_record_count,
         table_counts_json,remapped_ids_json,unresolved_relationships_json,operational_record_count,preserved_record_count,preservation_version)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`,
      bind: [importId, digest, String(payload.sourceFileName || 'backup.json').slice(0, 240), importedAt,
        totalRecords, totalRecords, JSON.stringify(tableCounts), remappedIdsJson, unresolvedJson,
        operationalInserted, preservedOnlyRecords]
    });
    db.exec({ sql: 'COMMIT' });
    report({ phase: 'complete', percent: 100, processed: totalRecords, totalRecords,
      operationalRecords: operationalInserted, preservedOnlyRecords });
    return {
      alreadyImported: false, importId, sourceRecordCount: totalRecords,
      importedRecordCount: totalRecords, importedOperationalRecords: operationalInserted,
      preservedRawRecords: preservedInserted, preservedOnlyRecords,
      skippedRecords: 0, archiveOnlyRecords: 0,
      remappedRecords: Object.values(remappedIds).reduce((sum, list) => sum + list.length, 0),
      tableCounts, remappedIds, unresolvedRelationships,
      integrityCheck: 'ok', foreignKeyViolations: 0,
      transaction: 'committed-atomic', importMode: 'lossless-open-world-batched-merge',
      preservationVersion: 1
    };
  } catch (error) {
    try { db.exec({ sql: 'ROLLBACK' }); } catch (_) {}
    throw new Error(`تم التراجع عن المعاملة كاملة لحماية قاعدة البيانات؛ لم يتم اعتماد استيراد جزئي: ${error?.message || error}`);
  } finally {
    try { db.exec({ sql: `PRAGMA foreign_keys=${previousForeignKeys ? 'ON' : 'OFF'}` }); } catch (_) {}
  }
}
