/*
 * Bakry ERP SQLite storage engine — V9.4.21 R6.5 HF65 / typed schema-v4 domain model.
 * Isolated from the live MotoDB/IndexedDB path. It exposes only the fixed operation vocabulary.
 * Record stores are registered in bakry_sqlite_store_registry; no arbitrary table names or SQL are accepted.
 */

export const SQLITE_ENGINE_VERSION = '1.0.0';

export const SQLITE_STORES = Object.freeze([
  'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales',
  'installments', 'transactions', 'supplier_dues', 'audit_logs', 'branches',
  'defaults', 'traffic', 'notifications', 'collection_notes', 'outgoing_records',
  'purchases', 'purchase_items', 'sale_guarantors', 'cases_records',
  'cloud_meta', 'cloud_outbox', 'backup_snapshots', 'file_handles'
]);

const BUILTIN_RECORD_STORES = new Set([
  'customers', 'guarantors', 'suppliers', 'products', 'units', 'sales', 'installments',
  'transactions', 'supplier_dues', 'audit_logs', 'branches', 'defaults', 'traffic',
  'notifications', 'collection_notes', 'outgoing_records', 'purchases', 'purchase_items', 'sale_guarantors', 'cases_records'
]);
const SYSTEM_STORES = new Set(['cloud_meta', 'cloud_outbox', 'backup_snapshots', 'file_handles']);
const LEGACY_INDEXES = Object.freeze({
  installments: Object.freeze({ bySaleId: 'saleId', byStatus: 'status' }),
  collection_notes: Object.freeze({ bySaleId: 'saleId' })
});
const READ_METHODS = new Set(['get', 'getAll', 'count', 'getAllByIndex', 'getByIndex', 'countByIndex']);
const WRITE_METHODS = new Set(['add', 'put', 'delete', 'clear']);
const SENSITIVE_META_KEY = /(?:token|secret|password|credential)/i;
const SENSITIVE_META_EXACT = new Set(['cloud_shared_session_v1']);

function fail(message, Type = Error) { throw new Type(message); }
function jsonEncode(value, label = 'قيمة التخزين') {
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch (error) { throw new TypeError(`${label} لا يمكن تحويلها إلى JSON: ${error.message}`); }
  if (encoded === undefined) throw new TypeError(`${label} غير قابلة للتخزين بصيغة JSON.`);
  try { JSON.parse(encoded); } catch (_) { throw new TypeError(`${label} غير صالحة بصيغة JSON.`); }
  return encoded;
}
function jsonDecode(value) {
  if (value === null || value === undefined) return undefined;
  return JSON.parse(value);
}
function sqlExec(db, sql, bind = undefined) {
  db.exec(bind === undefined ? { sql } : { sql, bind });
}
function sqlRows(db, sql, bind = undefined) {
  const resultRows = [];
  db.exec({ sql, ...(bind === undefined ? {} : { bind }), rowMode: 'object', resultRows });
  return resultRows;
}
function sqlOne(db, sql, bind = undefined) { return sqlRows(db, sql, bind)[0] || null; }
function isRecordStore(db, store) {
  const name = String(store || '');
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(name)) return false;
  if (BUILTIN_RECORD_STORES.has(name)) return true;
  if (!db) return false;
  try {
    return Boolean(sqlOne(db, "SELECT 1 AS found FROM bakry_sqlite_store_registry WHERE store_name=? AND store_kind='record' AND status='active'", [name]));
  } catch (_) { return false; }
}
function assertStore(db, store) {
  const name = String(store || '');
  if (SYSTEM_STORES.has(name) || isRecordStore(db, name)) return name;
  fail(`مخزن SQLite غير مسجل أو غير نشط: ${store || '(فارغ)'}`);
}
function isRegisteredIndex(db, store, indexName) {
  if (!db) return Boolean(LEGACY_INDEXES[String(store)]?.[String(indexName)]);
  try {
    return Boolean(sqlOne(db, 'SELECT 1 AS found FROM bakry_sqlite_index_registry WHERE store_name=? AND index_name=?', [String(store), String(indexName)]));
  } catch (_) { return Boolean(LEGACY_INDEXES[String(store)]?.[String(indexName)]); }
}
function assertSensitiveMetaKey(key) {
  const text = String(key || '');
  if (!text) fail('مفتاح cloud_meta غير صالح.', TypeError);
  if (SENSITIVE_META_KEY.test(text) || SENSITIVE_META_EXACT.has(text)) {
    fail(`تم منع نقل المفتاح الحساس ${text} إلى SQLite غير المشفرة.`, Error);
  }
}
function isKeyRange(value) {
  return Boolean(value && typeof value === 'object' && value.__bakryKeyRange === true);
}
function validateRange(range) {
  if (range.lower === undefined && range.upper === undefined) fail('نطاق مفتاح SQLite فارغ.', TypeError);
  for (const value of [range.lower, range.upper]) {
    if (value !== undefined && !['string', 'number'].includes(typeof value)) {
      fail('نطاق مفاتيح SQLite التجريبي يدعم الأرقام والنصوص فقط.', TypeError);
    }
  }
  if (range.lower !== undefined && range.upper !== undefined && typeof range.lower !== typeof range.upper) {
    fail('يجب أن يكون نوعا حدّي نطاق المفتاح متطابقين.', TypeError);
  }
  return range;
}
function keyWhere(column, query, bind) {
  if (query === undefined) return '';
  if (isKeyRange(query)) {
    const range = validateRange(query);
    const clauses = [];
    if (range.lower !== undefined) { clauses.push(`${column} ${range.lowerOpen ? '>' : '>='} ?`); bind.push(range.lower); }
    if (range.upper !== undefined) { clauses.push(`${column} ${range.upperOpen ? '<' : '<='} ?`); bind.push(range.upper); }
    return clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  }
  if (!['string', 'number'].includes(typeof query)) fail('نوع مفتاح القراءة غير مدعوم في SQLite.', TypeError);
  bind.push(query);
  return ` WHERE ${column} = ?`;
}
function indexWhere(db, store, indexName, query, bind) {
  const descriptor = db ? sqlOne(db,
    'SELECT index_kind,field_path,sql_column FROM bakry_sqlite_index_registry WHERE store_name=? AND index_name=?',
    [store, indexName]) : null;
  const legacyPath = LEGACY_INDEXES[store]?.[indexName];
  const kind = descriptor?.index_kind || (legacyPath ? 'json' : null);
  const fieldPath = descriptor?.field_path || legacyPath;
  const sqlColumn = descriptor?.sql_column;
  const safeFieldPath = typeof fieldPath === 'string' && /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/.test(fieldPath);
  if (!kind || (kind === 'json' && !safeFieldPath) || (kind === 'column' && !/^[a-z][a-z0-9_]{0,63}$/.test(String(sqlColumn || '')))) {
    fail(`الفهرس ${indexName} غير متاح في ${store}.`);
  }
  if (query === undefined) return '';
  const jsonPath = fieldPath ? `$.${fieldPath}` : null;
  const typeExpr = kind === 'json' ? `json_type(payload_json, '${jsonPath}')` : null;
  const valueExpr = kind === 'json' ? `json_extract(payload_json, '${jsonPath}')` : sqlColumn;
  if (isKeyRange(query)) {
    const range = validateRange(query);
    const clauses = [];
    if (kind === 'json') {
      const bound = range.lower ?? range.upper;
      const jsonType = typeof bound === 'number' ? 'integer' : 'text';
      clauses.push(`${typeExpr} = '${jsonType}'`);
    }
    if (range.lower !== undefined) { clauses.push(`${valueExpr} ${range.lowerOpen ? '>' : '>='} ?`); bind.push(range.lower); }
    if (range.upper !== undefined) { clauses.push(`${valueExpr} ${range.upperOpen ? '<' : '<='} ?`); bind.push(range.upper); }
    return ` WHERE ${clauses.join(' AND ')}`;
  }
  if (kind === 'column') {
    if (!['string', 'number'].includes(typeof query)) fail('قيمة فهرس العمود يجب أن تكون نصًا أو رقمًا.', TypeError);
    bind.push(query);
    return ` WHERE ${valueExpr} = ?`;
  }
  let jsonType;
  let value = query;
  if (query === null) jsonType = 'null';
  else if (typeof query === 'string') jsonType = 'text';
  else if (typeof query === 'number') jsonType = Number.isInteger(query) ? 'integer' : 'real';
  else if (typeof query === 'boolean') { jsonType = query ? 'true' : 'false'; value = null; }
  else fail('قيمة الفهرس يجب أن تكون نصًا أو رقمًا أو Boolean أو null.', TypeError);
  bind.push(value);
  return ` WHERE ${typeExpr} = '${jsonType}'${value === null ? '' : ` AND ${valueExpr} = ?`}`;
}
function parseRecord(row) { return row ? jsonDecode(row.payload_json) : undefined; }
function rowKey(store, value) {
  if (store === 'cloud_meta') return value?.key;
  if (store === 'cloud_outbox') return value?.operation_uuid;
  if (store === 'file_handles') return value?.key;
  return value?.id;
}
function assertRecordObject(value, method) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`عملية ${method} تحتاج سجلًا صالحًا.`, TypeError);
}
function normalizedId(value, { allowMissing = false } = {}) {
  const id = value?.id;
  if ((id === undefined || id === null) && allowMissing) return null;
  const number = Number(id);
  if (!Number.isSafeInteger(number) || number <= 0) fail('معرف السجل يجب أن يكون عددًا صحيحًا موجبًا.', TypeError);
  return number;
}
function executeFileHandle(db, operation) {
  const { method, key, value } = operation;
  if (method === 'clear') { sqlExec(db, 'DELETE FROM bakry_local_preferences'); return undefined; }
  if (method === 'getAll') {
    return sqlRows(db, 'SELECT key, value_json FROM bakry_local_preferences ORDER BY key').map(row => ({
      key: `local-pref:${row.key}`, value: jsonDecode(row.value_json)
    }));
  }
  if (method === 'count') return Number(sqlOne(db, 'SELECT COUNT(*) AS count FROM bakry_local_preferences').count);
  const preferenceKey = method === 'add' || method === 'put' ? value?.key : key;
  if (typeof preferenceKey !== 'string' || !preferenceKey.startsWith('local-pref:') || preferenceKey.length <= 11) {
    fail('SQLite لا تخزن FileSystemDirectoryHandle. يظل مفتاح backup-directory في خزنة IndexedDB.', Error);
  }
  const keyPart = preferenceKey.slice('local-pref:'.length);
  if (method === 'get') {
    const row = sqlOne(db, 'SELECT value_json FROM bakry_local_preferences WHERE key = ?', [keyPart]);
    return row ? { key: preferenceKey, value: jsonDecode(row.value_json) } : undefined;
  }
  if (method === 'delete') { sqlExec(db, 'DELETE FROM bakry_local_preferences WHERE key = ?', [keyPart]); return undefined; }
  if (method === 'add' || method === 'put') {
    assertRecordObject(value, method);
    if (!Object.hasOwn(value, 'value')) fail('تفضيل SQLite المحلي يحتاج value.', TypeError);
    const encoded = jsonEncode(value.value, 'قيمة التفضيل');
    if (method === 'add') sqlExec(db, 'INSERT INTO bakry_local_preferences(key, value_json) VALUES (?, ?)', [keyPart, encoded]);
    else sqlExec(db, 'INSERT INTO bakry_local_preferences(key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json', [keyPart, encoded]);
    return preferenceKey;
  }
  fail(`عملية ${method} غير مدعومة على file_handles في SQLite.`);
}
function executeCloudMeta(db, operation) {
  const { method, key, value } = operation;
  if (method === 'get') {
    const row = sqlOne(db, 'SELECT value_json FROM bakry_cloud_meta WHERE key = ?', [key]);
    return row ? { key, value: jsonDecode(row.value_json) } : undefined;
  }
  if (method === 'getAll') return sqlRows(db, 'SELECT key, value_json FROM bakry_cloud_meta ORDER BY key').map(row => ({ key: row.key, value: jsonDecode(row.value_json) }));
  if (method === 'count') return Number(sqlOne(db, 'SELECT COUNT(*) AS count FROM bakry_cloud_meta').count);
  if (method === 'delete') { sqlExec(db, 'DELETE FROM bakry_cloud_meta WHERE key = ?', [key]); return undefined; }
  if (method === 'clear') { sqlExec(db, 'DELETE FROM bakry_cloud_meta'); return undefined; }
  if (method === 'add' || method === 'put') {
    assertRecordObject(value, method); assertSensitiveMetaKey(value.key);
    const encoded = jsonEncode(value.value, 'قيمة cloud_meta');
    if (method === 'add') sqlExec(db, 'INSERT INTO bakry_cloud_meta(key, value_json) VALUES (?, ?)', [String(value.key), encoded]);
    else sqlExec(db, 'INSERT INTO bakry_cloud_meta(key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json', [String(value.key), encoded]);
    return value.key;
  }
}
function executeOutbox(db, operation) {
  const { method, key, value } = operation;
  if (method === 'get') {
    const row = sqlOne(db, 'SELECT payload_json FROM bakry_cloud_outbox WHERE operation_uuid = ?', [key]);
    return row ? jsonDecode(row.payload_json) : undefined;
  }
  if (method === 'getAll') return sqlRows(db, 'SELECT payload_json FROM bakry_cloud_outbox ORDER BY created_at, operation_uuid').map(row => jsonDecode(row.payload_json));
  if (method === 'count') return Number(sqlOne(db, 'SELECT COUNT(*) AS count FROM bakry_cloud_outbox').count);
  if (method === 'delete') { sqlExec(db, 'DELETE FROM bakry_cloud_outbox WHERE operation_uuid = ?', [key]); return undefined; }
  if (method === 'clear') { sqlExec(db, 'DELETE FROM bakry_cloud_outbox'); return undefined; }
  if (method === 'add' || method === 'put') {
    assertRecordObject(value, method);
    if (!value.operation_uuid) fail('سجل cloud_outbox يحتاج operation_uuid.', TypeError);
    const encoded = jsonEncode(value, 'سجل cloud_outbox');
    const fields = [value.operation_uuid, value.store_name ?? null, value.record_uuid ?? null, value.action ?? null,
      value.tenant_id ?? null, value.device_id ?? null, value.device_mode ?? null, value.created_at ?? null, encoded];
    if (method === 'add') sqlExec(db, `INSERT INTO bakry_cloud_outbox(operation_uuid,store_name,record_uuid,action,tenant_id,device_id,device_mode,created_at,payload_json) VALUES (?,?,?,?,?,?,?,?,?)`, fields);
    else sqlExec(db, `INSERT INTO bakry_cloud_outbox(operation_uuid,store_name,record_uuid,action,tenant_id,device_id,device_mode,created_at,payload_json) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(operation_uuid) DO UPDATE SET store_name=excluded.store_name, record_uuid=excluded.record_uuid, action=excluded.action, tenant_id=excluded.tenant_id, device_id=excluded.device_id, device_mode=excluded.device_mode, created_at=excluded.created_at, payload_json=excluded.payload_json`, fields);
    return value.operation_uuid;
  }
}
function executeBackup(db, operation) {
  const { method, key, value } = operation;
  if (method === 'get') {
    const row = sqlOne(db, 'SELECT payload_json FROM bakry_backup_snapshots WHERE id = ?', [key]);
    return row ? jsonDecode(row.payload_json) : undefined;
  }
  if (method === 'getAll') return sqlRows(db, 'SELECT payload_json FROM bakry_backup_snapshots ORDER BY id').map(row => jsonDecode(row.payload_json));
  if (method === 'count') return Number(sqlOne(db, 'SELECT COUNT(*) AS count FROM bakry_backup_snapshots').count);
  if (method === 'delete') { sqlExec(db, 'DELETE FROM bakry_backup_snapshots WHERE id = ?', [key]); return undefined; }
  if (method === 'clear') { sqlExec(db, 'DELETE FROM bakry_backup_snapshots'); return undefined; }
  if (method === 'add' || method === 'put') {
    assertRecordObject(value, method);
    const payload = { ...value };
    const encoded = jsonEncode(payload, 'لقطة النسخ الاحتياطي');
    if (payload.id === undefined || payload.id === null) {
      if (method === 'put') {
        sqlExec(db, 'INSERT INTO bakry_backup_snapshots(created_at,payload_json) VALUES (?,?)', [String(payload.created_at || new Date().toISOString()), encoded]);
      } else {
        sqlExec(db, 'INSERT INTO bakry_backup_snapshots(created_at,payload_json) VALUES (?,?)', [String(payload.created_at || new Date().toISOString()), encoded]);
      }
      const generated = Number(sqlOne(db, 'SELECT last_insert_rowid() AS id').id);
      payload.id = generated;
      sqlExec(db, 'UPDATE bakry_backup_snapshots SET payload_json=? WHERE id=?', [jsonEncode(payload), generated]);
      return generated;
    }
    const id = normalizedId(payload);
    const values = [id, String(payload.created_at || new Date().toISOString()), jsonEncode(payload)];
    if (method === 'add') {
      sqlExec(db, 'INSERT INTO bakry_backup_snapshots(id,created_at,payload_json) VALUES (?,?,?)', values);
    } else {
      sqlExec(db, 'INSERT INTO bakry_backup_snapshots(id,created_at,payload_json) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET created_at=excluded.created_at,payload_json=excluded.payload_json', values);
    }
    return id;
  }
}
function readDomainFieldRules(db, store) {
  try {
    return sqlRows(db, `SELECT field_name,sql_column,field_type,nullable,required,min_value,max_value,max_length,aliases_json,default_json
      FROM bakry_sqlite_field_registry WHERE store_name=? ORDER BY field_name`, [store]);
  } catch (_) {
    return [];
  }
}

function assertJsonSafeShape(value, path = '$', seen = new Set()) {
  if (!value || typeof value !== 'object') return;
  if (seen.has(value)) fail(`السجل يحتوي مرجعًا دائريًا عند ${path}.`, TypeError);
  seen.add(value);
  for (const key of Object.keys(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) {
      fail(`اسم حقل غير آمن داخل السجل: ${path}.${key}`, TypeError);
    }
    assertJsonSafeShape(value[key], `${path}.${key}`, seen);
  }
  seen.delete(value);
}

function normalizeDomainRecord(db, store, input) {
  assertRecordObject(input, 'validate');
  assertJsonSafeShape(input);
  let encoded = jsonEncode(input, `${store} record`);
  const record = JSON.parse(encoded);
  const rules = readDomainFieldRules(db, store);
  const projection = {};

  if (record.id !== undefined && record.id !== null) normalizedId(record);
  if (record._cloudUuid !== undefined && record._cloudUuid !== null &&
      (typeof record._cloudUuid !== 'string' || record._cloudUuid.length > 160)) {
    fail('_cloudUuid يجب أن يكون نصًا لا يتجاوز 160 حرفًا.', TypeError);
  }
  if (record._cloudRevision !== undefined && record._cloudRevision !== null &&
      (!Number.isSafeInteger(Number(record._cloudRevision)) || Number(record._cloudRevision) < 0)) {
    fail('_cloudRevision يجب أن يكون عددًا صحيحًا غير سالب.', TypeError);
  }

  for (const rule of rules) {
    const fieldName = String(rule.field_name || '');
    const column = String(rule.sql_column || '');
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(fieldName) || !/^[a-z][a-z0-9_]{0,63}$/.test(column)) {
      fail(`تعريف حقل SQLite غير آمن في ${store}.`, Error);
    }
    let aliases;
    try { aliases = JSON.parse(rule.aliases_json || '[]'); }
    catch (_) { fail(`قائمة الأسماء البديلة للحقل ${fieldName} غير صالحة.`); }
    if (!Array.isArray(aliases) || aliases.some(alias => typeof alias !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(alias))) {
      fail(`قائمة الأسماء البديلة للحقل ${fieldName} غير آمنة.`);
    }

    const supplied = [fieldName, ...aliases].filter(name => Object.hasOwn(record, name));
    // The live ERP modules historically read/write `status`, while the typed
    // schema exposes domain-specific names such as paymentStatus/dueStatus.
    // Prefer the live-module field for these three status families, then
    // synchronize every supplied spelling before validation/persistence.
    const preferredAliases = {
      installments: { paymentStatus: ['status', 'payment_status'] },
      supplier_dues: { dueStatus: ['status', 'due_status'] },
      traffic: { trafficStatus: ['status', 'traffic_status'] }
    };
    const preferred = preferredAliases[store]?.[fieldName] || [];
    const chosenName = [...preferred, fieldName, ...aliases].find(name => Object.hasOwn(record, name));
    let value = chosenName ? record[chosenName] : undefined;
    const statusCompatibilityField = Boolean(preferredAliases[store]?.[fieldName]);
    for (const alias of supplied) {
      if (alias === chosenName) continue;
      if (JSON.stringify(record[alias]) !== JSON.stringify(value) && !statusCompatibilityField) {
        fail(`تعارض بين الحقل ${fieldName} وأحد أسمائه البديلة (${alias}).`, TypeError);
      }
    }
    if (value === undefined) {
      if (rule.required === 1 || rule.required === true) fail(`الحقل ${fieldName} مطلوب في ${store}.`, TypeError);
      if (rule.default_json !== null && rule.default_json !== undefined) {
        try { value = JSON.parse(rule.default_json); }
        catch (_) { fail(`القيمة الافتراضية للحقل ${fieldName} غير صالحة.`); }
      } else if (rule.nullable === 0 || rule.nullable === false) {
        fail(`الحقل ${fieldName} لا يقبل قيمة فارغة في ${store}.`, TypeError);
      }
    }

    if (value === null) {
      if (rule.nullable === 0 || rule.nullable === false) fail(`الحقل ${fieldName} لا يقبل null.`, TypeError);
    } else if (value !== undefined) {
      const type = String(rule.field_type || '');
      if (type === 'text') {
        if (typeof value !== 'string') fail(`الحقل ${fieldName} يجب أن يكون نصًا.`, TypeError);
        if (rule.max_length !== null && rule.max_length !== undefined && value.length > Number(rule.max_length)) {
          fail(`الحقل ${fieldName} تجاوز الحد الأقصى للطول (${rule.max_length}).`, RangeError);
        }
      } else if (type === 'integer') {
        if (!Number.isSafeInteger(value)) fail(`الحقل ${fieldName} يجب أن يكون عددًا صحيحًا آمنًا.`, TypeError);
      } else if (type === 'number') {
        if (typeof value !== 'number' || !Number.isFinite(value)) fail(`الحقل ${fieldName} يجب أن يكون رقمًا محدودًا.`, TypeError);
      } else if (type === 'boolean') {
        if (![true, false, 0, 1].includes(value)) fail(`الحقل ${fieldName} يجب أن يكون Boolean أو 0/1.`, TypeError);
      } else {
        fail(`نوع الحقل ${fieldName} غير مدعوم: ${type}.`, Error);
      }
      if (typeof value === 'number') {
        if (rule.min_value !== null && rule.min_value !== undefined && value < Number(rule.min_value)) fail(`الحقل ${fieldName} أقل من الحد المسموح.`, RangeError);
        if (rule.max_value !== null && rule.max_value !== undefined && value > Number(rule.max_value)) fail(`الحقل ${fieldName} أكبر من الحد المسموح.`, RangeError);
      }
    }

    if (value !== undefined) {
      record[fieldName] = value;
      if (statusCompatibilityField) {
        for (const alias of aliases) record[alias] = value;
      }
    }
    const projected = value === undefined ? null : value === null ? null :
      String(rule.field_type) === 'boolean' ? (value === true || value === 1 ? 1 : 0) : value;
    projection[column] = projected;
  }

  // Re-check after aliases/defaults have been materialized.
  encoded = jsonEncode(record, `${store} record`);
  return Object.freeze({ record: Object.freeze(record), projection: Object.freeze(projection), fieldsValidated: rules.length });
}

export function validateDomainRecord(db, storeName, value) {
  const store = assertStore(db, storeName);
  if (!isRecordStore(db, store)) fail(`المخزن ${store} ليس مخزن سجلات تشغيلية.`, Error);
  const result = normalizeDomainRecord(db, store, value);
  return {
    store,
    record: result.record,
    projection: result.projection,
    fieldsValidated: result.fieldsValidated,
    schemaVersion: Number(sqlOne(db, 'PRAGMA user_version')?.user_version || 1)
  };
}

export function inspectDeletePolicy(db, storeName, recordId) {
  const store = assertStore(db, storeName);
  if (!isRecordStore(db, store)) fail(`المخزن ${store} ليس مخزن سجلات تشغيلية.`, Error);
  const id = normalizedId({ id: recordId });
  let policy;
  try { policy = sqlOne(db, 'SELECT policy_mode,reason FROM bakry_sqlite_delete_policy WHERE store_name=?', [store]); }
  catch (_) { policy = null; }
  const mode = String(policy?.policy_mode || 'deny');
  const reason = String(policy?.reason || 'لا توجد سياسة حذف معتمدة لهذا المخزن؛ الحذف مرفوض افتراضيًا.');
  if (!['allow', 'foreign-key', 'deny'].includes(mode)) fail(`سياسة حذف غير معروفة للمخزن ${store}.`);
  if (mode === 'deny') return { store, id, allowed: false, mode, reason, blockers: [] };
  if (mode === 'allow') return { store, id, allowed: true, mode, reason, blockers: [] };

  const relations = sqlRows(db, `SELECT relationship_id,source_store,source_column FROM bakry_sqlite_relationship_registry
    WHERE target_store=? AND target_column='id' AND enforcement='foreign-key' ORDER BY relationship_id`, [store]);
  const blockers = [];
  for (const relation of relations) {
    const sourceStore = String(relation.source_store || '');
    const sourceColumn = String(relation.source_column || '');
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(sourceStore) || !/^[a-z][a-z0-9_]{1,63}$/.test(sourceColumn) || !isRecordStore(db, sourceStore)) {
      fail(`علاقة الحذف ${relation.relationship_id} تحتوي اسم مخزن أو حقل غير آمن.`);
    }
    const count = Number(sqlOne(db, `SELECT COUNT(*) AS count FROM ${sourceStore} WHERE ${sourceColumn}=?`, [id])?.count || 0);
    if (count) blockers.push({ relationshipId: relation.relationship_id, sourceStore, sourceColumn, count });
  }
  return { store, id, allowed: blockers.length === 0, mode, reason, blockers };
}

function executeRecord(db, store, operation) {
  const { method, key, value, query, count } = operation;
  if (method === 'get') {
    const row = sqlOne(db, `SELECT payload_json FROM ${store} WHERE id = ?`, [key]);
    return parseRecord(row);
  }
  if (method === 'getAll' || method === 'count') {
    if (method === 'getAll' && count !== undefined && (!Number.isSafeInteger(Number(count)) || Number(count) < 0)) {
      fail('حد نتائج getAll يجب أن يكون عددًا صحيحًا غير سالب.', TypeError);
    }
    const bind = [];
    const where = keyWhere('id', query, bind);
    if (method === 'count') return Number(sqlOne(db, `SELECT COUNT(*) AS count FROM ${store}${where}`, bind).count);
    const limit = count === undefined ? '' : ' LIMIT ?';
    if (count !== undefined) bind.push(Number(count));
    return sqlRows(db, `SELECT payload_json FROM ${store}${where} ORDER BY id${limit}`, bind).map(parseRecord);
  }
  if (method === 'getAllByIndex' || method === 'getByIndex' || method === 'countByIndex') {
    const bind = [];
    const where = indexWhere(db, store, String(operation.indexName || ''), query, bind);
    if (method === 'countByIndex') return Number(sqlOne(db, `SELECT COUNT(*) AS count FROM ${store}${where}`, bind).count);
    if (method === 'getAllByIndex' && count !== undefined && (!Number.isSafeInteger(Number(count)) || Number(count) < 0)) {
      fail('حد نتائج getAllByIndex يجب أن يكون عددًا صحيحًا غير سالب.', TypeError);
    }
    const limit = method === 'getByIndex' ? ' LIMIT 1' : count === undefined ? '' : ' LIMIT ?';
    if (method === 'getAllByIndex' && count !== undefined) bind.push(Number(count));
    const rows = sqlRows(db, `SELECT payload_json FROM ${store}${where} ORDER BY id${limit}`, bind).map(parseRecord);
    return method === 'getByIndex' ? rows[0] : rows;
  }
  if (method === 'add' || method === 'put') {
    const normalized = normalizeDomainRecord(db, store, value);
    const payload = { ...normalized.record };
    const id = normalizedId(payload, { allowMissing: true });
    const cloudUuid = payload._cloudUuid == null ? null : String(payload._cloudUuid);
    const cloudRevision = payload._cloudRevision == null ? 0 : Number(payload._cloudRevision);
    const projection = normalized.projection;
    const mappedColumns = Object.keys(projection);
    const columns = ['id', 'cloud_uuid', 'cloud_revision', 'payload_json', ...mappedColumns];
    const values = [id, cloudUuid, cloudRevision, jsonEncode(payload, `${store} record`), ...mappedColumns.map(column => projection[column])];
    const quotedColumns = columns.join(',');
    const placeholders = columns.map(() => '?').join(',');
    const updates = ['cloud_uuid=excluded.cloud_uuid', 'cloud_revision=excluded.cloud_revision', 'payload_json=excluded.payload_json', ...mappedColumns.map(column => `${column}=excluded.${column}`)];
    const suffix = method === 'put' ? ` ON CONFLICT(id) DO UPDATE SET ${updates.join(',')}` : '';
    sqlExec(db, `INSERT INTO ${store}(${quotedColumns}) VALUES (${placeholders})${suffix}`, values);
    const finalId = id || Number(sqlOne(db, 'SELECT last_insert_rowid() AS id').id);
    if (payload.id === undefined || payload.id === null) {
      payload.id = finalId;
      sqlExec(db, `UPDATE ${store} SET payload_json=? WHERE id=?`, [jsonEncode(payload), finalId]);
    }
    return finalId;
  }
  if (method === 'delete') {
    const policy = inspectDeletePolicy(db, store, key);
    if (!policy.allowed) {
      const detail = policy.blockers.length ? ` مراجع تمنع الحذف: ${policy.blockers.map(item => `${item.sourceStore}.${item.sourceColumn} (${item.count})`).join('، ')}.` : '';
      fail(`${policy.reason}${detail}`, Error);
    }
    sqlExec(db, `DELETE FROM ${store} WHERE id = ?`, [key]);
    return undefined;
  }
  if (method === 'clear') { sqlExec(db, `DELETE FROM ${store}`); return undefined; }
  fail(`عملية ${method} غير مدعومة في ${store}.`);
}
function executeOne(db, rawOperation) {
  const operation = { ...rawOperation };
  const store = assertStore(db, operation.store);
  const method = String(operation.method || '');
  if (!READ_METHODS.has(method) && !WRITE_METHODS.has(method)) fail(`عملية تخزين غير مسموح بها: ${method || '(فارغة)'}`);
  if (method === 'get' && !Object.hasOwn(operation, 'key')) fail('عملية get تحتاج key.', TypeError);
  if (method === 'delete' && !Object.hasOwn(operation, 'key')) fail('عملية delete تحتاج key.', TypeError);
  if ((method === 'add' || method === 'put') && !Object.hasOwn(operation, 'value')) fail(`عملية ${method} تحتاج value.`, TypeError);
  if (['getAllByIndex', 'getByIndex', 'countByIndex'].includes(method) && !operation.indexName) fail('عملية الفهرس تحتاج indexName.', TypeError);
  if (store === 'cloud_meta') return executeCloudMeta(db, { ...operation, method });
  if (store === 'cloud_outbox') return executeOutbox(db, { ...operation, method });
  if (store === 'backup_snapshots') return executeBackup(db, { ...operation, method });
  if (store === 'file_handles') return executeFileHandle(db, { ...operation, method });
  if (!isRecordStore(db, store)) fail(`مخزن SQLite غير مدعوم: ${store}`);
  return executeRecord(db, store, { ...operation, method });
}
export function executeOperations(db, operations, options = {}) {
  if (!Array.isArray(operations)) fail('قائمة عمليات التخزين غير صالحة.', TypeError);
  if (!operations.length) return [];
  const writes = operations.some(operation => WRITE_METHODS.has(String(operation?.method || '')));
  const mode = options.mode || (writes ? 'readwrite' : 'readonly');
  if (!['readonly', 'readwrite'].includes(mode)) fail('وضع المعاملة غير صالح.', TypeError);
  if (mode === 'readonly' && writes) fail('لا يمكن تنفيذ كتابة داخل معاملة قراءة فقط.');
  return withTransaction(db, mode, () => operations.map(operation => executeOne(db, operation)));
}
function withTransaction(db, mode, callback) {
  sqlExec(db, mode === 'readwrite' ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const result = callback();
    sqlExec(db, 'COMMIT');
    return result;
  } catch (error) {
    try { sqlExec(db, 'ROLLBACK'); } catch (_) {}
    throw error;
  }
}

function normalizeCascadeIds(value, label) {
  if (!Array.isArray(value)) fail(`قائمة ${label} غير صالحة ضمن حذف الفاتورة.`, TypeError);
  const ids = value.map(item => {
    const id = Number(item);
    if (!Number.isSafeInteger(id) || id <= 0) fail(`معرّف غير صالح ضمن ${label} في حذف الفاتورة.`, TypeError);
    return id;
  });
  if (new Set(ids).size !== ids.length) fail(`يوجد معرّف مكرر ضمن ${label} في حذف الفاتورة.`);
  return [...ids].sort((a, b) => a - b);
}

function assertCascadeIdsMatch(expected, actual, label) {
  const left = normalizeCascadeIds(expected, label);
  const right = [...actual].map(Number).sort((a, b) => a - b);
  if (left.length !== right.length || left.some((id, index) => id !== right[index])) {
    fail(`تعذر حذف الفاتورة بأمان: سجلات ${label} الفعلية لا تطابق السجلات التي جهزتها الشاشة. لم يتم تغيير أي بيانات.`);
  }
}

function normalizeLegacyCustomerName(value) {
  return String(value || '').trim().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').toLocaleLowerCase('ar-EG');
}
function extractLegacyInvoice(text) {
  const match = String(text || '').match(/\b(INV-[A-Z0-9-]+)\b/i);
  return match ? match[1].toUpperCase() : '';
}
function extractLegacyCustomer(text) {
  const match = String(text || '').match(/(?:للعميل|العميل)\s*\(([^)]*)\)/);
  return match ? match[1].trim() : '';
}
function extractLegacyInstallmentNumber(text) {
  const match = String(text || '').match(/(?:للقسط|القسط|قسط\s+شهري|قسط)\s*(?:رقم\s*)?[\(#]?\s*(\d+)\s*\)?/i);
  return match ? Number(match[1]) : null;
}
function verifyLegacySaleTransactions(db, sale, installmentIds, installmentRows, allTransactionRows) {
  const invoice = String(sale.invoiceNo || '').trim().toUpperCase();
  const customerRow = sale.customerId == null ? null : sqlOne(db, 'SELECT payload_json FROM customers WHERE id=?', [Number(sale.customerId)]);
  const customer = parseRecord(customerRow);
  const customerName = String(customer?.name || '').trim();
  if (!invoice || !customerName) fail('لا يمكن تأكيد ملكية الإيصالات التاريخية دون رقم فاتورة واسم عميل محفوظين؛ أوقفنا الحذف.', Error);
  const saleRows = sqlRows(db, 'SELECT payload_json FROM sales').map(parseRecord).filter(row =>
    String(row?.invoiceNo || '').trim().toUpperCase() === invoice && Number(row?.customerId) === Number(sale.customerId)
  );
  if (saleRows.length !== 1 || Number(saleRows[0]?.id) !== Number(sale.id)) {
    fail('رقم الفاتورة مكرر لنفس العميل؛ تعذر إسناد الحركات القديمة بأمان. لم يتم حذف أي بيانات.', Error);
  }
  const allowed = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري', 'عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل']);
  const installmentSet = new Set(installmentIds.map(Number));
  const saleInstallments = installmentRows.map(parseRecord).filter(row => Number(row?.saleId) === Number(sale.id));
  const safe = [];
  const ambiguous = [];
  for (const row of allTransactionRows) {
    const tx = parseRecord(row) || {};
    const category = String(tx.category || '');
    if (['invoice_return_history', 'invoice_return'].includes(String(tx.sourceKind || tx.source_kind || ''))) continue;
    if (!allowed.has(category) || extractLegacyInvoice(tx.description) !== invoice) continue;
    const stableSaleId = Number(tx.saleId || 0);
    const stableInstallmentId = Number(tx.installmentId || 0);
    const stablePurchaseId = Number(tx.purchaseId || 0);
    if (stableSaleId || stableInstallmentId || stablePurchaseId) continue;
    const refId = Number(tx.refId || 0);
    if (refId && (refId === Number(sale.id) || installmentSet.has(refId))) continue;
    if (refId) {
      const existingSaleRef = sqlOne(db, 'SELECT id FROM sales WHERE id=?', [refId]);
      const existingInstallmentRef = sqlOne(db, 'SELECT id FROM installments WHERE id=?', [refId]);
      if (existingSaleRef || existingInstallmentRef) { ambiguous.push(Number(row.id)); continue; }
    }
    const namedCustomer = extractLegacyCustomer(tx.description);
    if (!namedCustomer) {
      ambiguous.push(Number(row.id));
      continue;
    }
    if (normalizeLegacyCustomerName(namedCustomer) !== normalizeLegacyCustomerName(customerName)) continue;
    if (['مبيعات كاش', 'مقدم قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(category)) {
      safe.push(Number(row.id));
      continue;
    }
    // If the imported installment sale has no schedule rows, a receipt carrying
    // the exact unique invoice number and customer identity still belongs to that
    // sale. It can be safely archived/refunded at invoice level without inventing
    // an installment link. The transaction amount/type is validated separately.
    if (!saleInstallments.length && String(sale.type || '') === 'installment') {
      safe.push(Number(row.id));
      continue;
    }
    const number = extractLegacyInstallmentNumber(tx.description);
    const matches = saleInstallments.filter(item => Number(item.installmentNumber) === number);
    if (!Number.isSafeInteger(number) || number <= 0 || matches.length !== 1) {
      ambiguous.push(Number(row.id));
      continue;
    }
    safe.push(Number(row.id));
  }
  if (ambiguous.length) fail(`توجد ${ambiguous.length} حركة تاريخية غير قابلة للربط الآمن بهذه الفاتورة؛ أوقفنا الحذف دون تغيير أي بيانات.`, Error);
  return [...new Set(safe)].sort((a,b)=>a-b);
}

function executeSaleFinancialCascade(db, plan) {
  if (!plan || typeof plan !== 'object' || plan.type !== 'sale-invoice-delete-v1') {
    fail('طلب الحذف المالي غير معروف؛ لم يتم تغيير أي بيانات.', TypeError);
  }
  const saleId = Number(plan.saleId);
  if (!Number.isSafeInteger(saleId) || saleId <= 0) fail('معرّف الفاتورة غير صالح في طلب الحذف المالي.', TypeError);
  const installmentIdsExpected = normalizeCascadeIds(plan.installmentIds, 'الأقساط');
  const transactionIdsExpected = normalizeCascadeIds(plan.transactionIds, 'حركات الخزنة');
  const legacyTransactionIdsExpected = normalizeCascadeIds(plan.legacyTransactionIds || [], 'الحركات التاريخية');
  if (legacyTransactionIdsExpected.some(id => !transactionIdsExpected.includes(id))) fail('قائمة الحركات التاريخية لا تتطابق مع قائمة الحركات المطلوب حذفها.', Error);
  const collectionNoteIdsExpected = normalizeCascadeIds(plan.collectionNoteIds, 'ملاحظات التحصيل');
  const saleGuarantorIdsExpected = normalizeCascadeIds(plan.saleGuarantorIds, 'ضمانات الفاتورة');
  const unitId = plan.deleteUnit === true ? Number(plan.unitId) : null;
  if (unitId !== null && (!Number.isSafeInteger(unitId) || unitId <= 0)) fail('قطعة المخزون غير صالحة ضمن حذف الفاتورة.', TypeError);

  const saleRow = sqlOne(db, 'SELECT payload_json FROM sales WHERE id=?', [saleId]);
  const sale = parseRecord(saleRow);
  if (!sale || Number(sale.id) !== saleId) fail('الفاتورة غير موجودة داخل SQLite؛ لم يتم حذف أي سجل.');
  if (unitId !== null && Number(sale.unitId) !== unitId) {
    fail('قطعة المخزون المطلوب حذفها لا تطابق قطعة الفاتورة؛ أوقفنا الحذف لحماية المخزون.');
  }

  const installmentRows = sqlRows(db,
    "SELECT id,payload_json,sale_id FROM installments WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
    [saleId, saleId]);
  const installmentIds = installmentRows.map(row => Number(row.id));
  const installmentSet = new Set(installmentIds);
  const noteClauses = ['sale_id=?', "json_extract(payload_json,'$.saleId')=?"];
  const noteBind = [saleId, saleId];
  if (installmentIds.length) {
    const marks = installmentIds.map(() => '?').join(',');
    noteClauses.push(`installment_id IN (${marks})`);
    noteBind.push(...installmentIds);
    noteClauses.push(`json_extract(payload_json,'$.installmentId') IN (${marks})`);
    noteBind.push(...installmentIds);
  }
  const noteRows = sqlRows(db,
    `SELECT id,payload_json,sale_id,installment_id FROM collection_notes WHERE ${noteClauses.join(' OR ')} ORDER BY id`,
    noteBind);
  const saleGuarantorRows = sqlRows(db,
    "SELECT id,payload_json,sale_id FROM sale_guarantors WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
    [saleId, saleId]);
  const installmentPlaceholders = installmentIds.map(() => '?').join(',');
  const txClauses = ['sale_id=?', "json_extract(payload_json,'$.saleId')=?"];
  const txBind = [saleId, saleId];
  if (installmentIds.length) {
    txClauses.push(`installment_id IN (${installmentPlaceholders})`);
    txBind.push(...installmentIds);
    txClauses.push(`json_extract(payload_json,'$.installmentId') IN (${installmentPlaceholders})`);
    txBind.push(...installmentIds);
    txClauses.push(`(json_extract(payload_json,'$.category') IN ('قسط شهري','عكس تحصيل قسط') AND CAST(json_extract(payload_json,'$.refId') AS INTEGER) IN (${installmentPlaceholders}))`);
    txBind.push(...installmentIds);
  }
  txClauses.push("(json_extract(payload_json,'$.category') IN ('مبيعات كاش','مقدم قسط','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل') AND CAST(json_extract(payload_json,'$.refId') AS INTEGER)=?)");
  txBind.push(saleId);
  if (unitId !== null) {
    txClauses.push("(json_extract(payload_json,'$.category')='شراء بضاعة' AND CAST(json_extract(payload_json,'$.refId') AS INTEGER)=?)");
    txBind.push(unitId);
  }
  const candidateRows = sqlRows(db,
    `SELECT id,payload_json,sale_id,installment_id FROM transactions WHERE ${txClauses.join(' OR ')} ORDER BY id`, txBind);
  const directTransactionRows = candidateRows.filter(row => {
    const record = parseRecord(row) || {};
    const directSale = Number(record.saleId ?? row.sale_id) === saleId;
    const directInstallment = installmentSet.has(Number(record.installmentId ?? row.installment_id));
    const category = String(record.category || '');
    const refId = Number(record.refId);
    const legacySale = ['مبيعات كاش', 'مقدم قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(category) && refId === saleId;
    const legacyInstallment = ['قسط شهري', 'عكس تحصيل قسط'].includes(category) && installmentSet.has(refId);
    const directUnitCost = unitId !== null && category === 'شراء بضاعة' && refId === unitId;
    return directSale || directInstallment || legacySale || legacyInstallment || directUnitCost;
  });
  const allTransactionRows = sqlRows(db, 'SELECT id,payload_json,sale_id,installment_id FROM transactions ORDER BY id');
  const verifiedLegacyIds = legacyTransactionIdsExpected.length
    ? verifyLegacySaleTransactions(db, sale, installmentIds, installmentRows, allTransactionRows)
    : [];
  const requestedLegacyIds = legacyTransactionIdsExpected;
  if (verifiedLegacyIds.length !== requestedLegacyIds.length || verifiedLegacyIds.some((id,index)=>id!==requestedLegacyIds[index])) {
    fail('الحركات التاريخية التي تم التحقق منها داخل SQLite لا تطابق قائمة الحذف التي جهزتها الشاشة؛ لم يتم تغيير أي بيانات.', Error);
  }
  const verifiedLegacyRows = allTransactionRows.filter(row => verifiedLegacyIds.includes(Number(row.id)));
  const transactionRows = [...directTransactionRows, ...verifiedLegacyRows];

  assertCascadeIdsMatch(installmentIdsExpected, installmentIds, 'الأقساط');
  assertCascadeIdsMatch(collectionNoteIdsExpected, noteRows.map(row => Number(row.id)), 'ملاحظات التحصيل');
  assertCascadeIdsMatch(transactionIdsExpected, transactionRows.map(row => Number(row.id)), 'حركات الخزنة');
  assertCascadeIdsMatch(saleGuarantorIdsExpected, saleGuarantorRows.map(row => Number(row.id)), 'ضمانات الفاتورة');

  // This is the only path allowed to remove protected invoice child rows. Ownership is
  // re-derived from SQLite inside the same IMMEDIATE transaction; public delete stays denied.
  for (const row of transactionRows) sqlExec(db, 'DELETE FROM transactions WHERE id=?', [Number(row.id)]);
  for (const row of noteRows) sqlExec(db, 'DELETE FROM collection_notes WHERE id=?', [Number(row.id)]);
  for (const row of installmentRows) sqlExec(db, 'DELETE FROM installments WHERE id=?', [Number(row.id)]);
  for (const row of saleGuarantorRows) sqlExec(db, 'DELETE FROM sale_guarantors WHERE id=?', [Number(row.id)]);
  return {
    saleId,
    deletedTransactions: transactionRows.length,
    deletedCollectionNotes: noteRows.length,
    deletedInstallments: installmentRows.length,
    deletedSaleGuarantors: saleGuarantorRows.length
  };
}

function executeSaleInvoiceReturn(db, plan) {
  if (!plan || typeof plan !== 'object' || plan.type !== 'sale-invoice-return-v1') {
    fail('طلب مرتجع الفاتورة غير معروف؛ لم يتم تغيير أي بيانات.', TypeError);
  }
  const saleId = Number(plan.saleId);
  if (!Number.isSafeInteger(saleId) || saleId <= 0) fail('معرّف الفاتورة غير صالح ضمن المرتجع.', TypeError);
  const expectedInvoiceNo = String(plan.invoiceNo || '').trim().toUpperCase();
  const expectedCustomerId = Number(plan.customerId);
  const expectedRefundAmount = Number(plan.refundAmount);
  const returnToken = String(plan.returnToken || '').trim();
  const refundTransactionId = plan.refundTransactionId == null ? null : Number(plan.refundTransactionId);
  if (!/^INV-[A-Z0-9-]+$/.test(expectedInvoiceNo) || !Number.isSafeInteger(expectedCustomerId) || expectedCustomerId <= 0 ||
      !Number.isFinite(expectedRefundAmount) || expectedRefundAmount < 0 || !returnToken) {
    fail('بيانات مرتجع الفاتورة غير مكتملة أو غير صالحة.', TypeError);
  }
  if (expectedRefundAmount > 0 && (!Number.isSafeInteger(refundTransactionId) || refundTransactionId <= 0)) {
    fail('حركة رد المبلغ غير موجودة ضمن طلب المرتجع؛ أوقفنا العملية.', Error);
  }
  if (expectedRefundAmount <= 0 && refundTransactionId !== null) {
    fail('لا يجوز إنشاء سند رد بمبلغ صفر؛ أوقفنا العملية.', Error);
  }

  const sale = parseRecord(sqlOne(db, 'SELECT payload_json FROM sales WHERE id=?', [saleId]));
  if (!sale || Number(sale.id) !== saleId) fail('الفاتورة لم تعد موجودة داخل SQLite؛ أعد الفحص قبل المرتجع.');
  if (String(sale.invoiceNo || '').trim().toUpperCase() !== expectedInvoiceNo || Number(sale.customerId) !== expectedCustomerId) {
    fail('تغيرت هوية الفاتورة أو العميل منذ فتح شاشة المرتجع؛ لم يتم تغيير أي بيانات.');
  }
  if (plan.unitId != null && Number(plan.unitId) !== Number(sale.unitId)) {
    fail('قطعة المخزون المحددة لا تطابق الفاتورة؛ أوقفنا المرتجع لحماية المخزون.');
  }
  if (plan.unitId != null) {
    if (!sqlOne(db, 'SELECT id FROM units WHERE id=?', [Number(plan.unitId)])) fail('قطعة المخزون غير موجودة؛ أوقفنا المرتجع لحماية الشاسيه والموتور.');
    if (sqlOne(db, 'SELECT id FROM sales WHERE unit_id=? AND id<>?', [Number(plan.unitId), saleId])) fail('قطعة المخزون مرتبطة بفاتورة بيع أخرى؛ لا يمكن إعادتها للمخزون بأمان.');
  }

  const expectedInstallmentIds = normalizeCascadeIds(plan.installmentIds, 'أقساط الفاتورة');
  const expectedTransactionIds = normalizeCascadeIds(plan.transactionIds, 'حركات الفاتورة');
  const expectedLegacyTransactionIds = normalizeCascadeIds(plan.legacyTransactionIds || [], 'الحركات التاريخية');
  if (expectedLegacyTransactionIds.some(id => !expectedTransactionIds.includes(id))) {
    fail('قائمة الحركات التاريخية لا تطابق قائمة حركات الفاتورة.', Error);
  }
  const expectedCollectionNoteIds = normalizeCascadeIds(plan.collectionNoteIds, 'ملاحظات التحصيل');
  const expectedSaleGuarantorIds = normalizeCascadeIds(plan.saleGuarantorIds, 'روابط الضامنين');

  const installmentRows = sqlRows(db,
    "SELECT id,payload_json,sale_id FROM installments WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
    [saleId, saleId]);
  const actualInstallmentIds = installmentRows.map(row => Number(row.id));
  assertCascadeIdsMatch(expectedInstallmentIds, actualInstallmentIds, 'أقساط الفاتورة');
  const installmentSet = new Set(actualInstallmentIds);

  const noteClauses = ['sale_id=?', "json_extract(payload_json,'$.saleId')=?"];
  const noteBind = [saleId, saleId];
  if (actualInstallmentIds.length) {
    const marks = actualInstallmentIds.map(() => '?').join(',');
    noteClauses.push(`installment_id IN (${marks})`); noteBind.push(...actualInstallmentIds);
    noteClauses.push(`json_extract(payload_json,'$.installmentId') IN (${marks})`); noteBind.push(...actualInstallmentIds);
  }
  const noteRows = sqlRows(db, `SELECT id,payload_json FROM collection_notes WHERE ${noteClauses.join(' OR ')} ORDER BY id`, noteBind);
  assertCascadeIdsMatch(expectedCollectionNoteIds, noteRows.map(row => Number(row.id)), 'ملاحظات التحصيل');

  const guarantorRows = sqlRows(db,
    "SELECT id,payload_json FROM sale_guarantors WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
    [saleId, saleId]);
  assertCascadeIdsMatch(expectedSaleGuarantorIds, guarantorRows.map(row => Number(row.id)), 'روابط الضامنين');

  const txClauses = ['sale_id=?', "json_extract(payload_json,'$.saleId')=?"];
  const txBind = [saleId, saleId];
  if (actualInstallmentIds.length) {
    const marks = actualInstallmentIds.map(() => '?').join(',');
    txClauses.push(`installment_id IN (${marks})`); txBind.push(...actualInstallmentIds);
    txClauses.push(`json_extract(payload_json,'$.installmentId') IN (${marks})`); txBind.push(...actualInstallmentIds);
    txClauses.push(`(json_extract(payload_json,'$.category') IN ('قسط شهري','عكس تحصيل قسط') AND CAST(json_extract(payload_json,'$.refId') AS INTEGER) IN (${marks}))`); txBind.push(...actualInstallmentIds);
  }
  txClauses.push("(json_extract(payload_json,'$.category') IN ('مبيعات كاش','مقدم قسط','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل') AND CAST(json_extract(payload_json,'$.refId') AS INTEGER)=?)");
  txBind.push(saleId);
  const candidateRows = sqlRows(db, `SELECT id,payload_json,sale_id,installment_id FROM transactions WHERE ${txClauses.join(' OR ')} ORDER BY id`, txBind);
  const directRows = candidateRows.filter(row => {
    const tx = parseRecord(row) || {};
    const directSale = Number(tx.saleId ?? row.sale_id) === saleId;
    const directInstallment = installmentSet.has(Number(tx.installmentId ?? row.installment_id));
    const category = String(tx.category || '');
    const refId = Number(tx.refId);
    const legacySale = ['مبيعات كاش', 'مقدم قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(category) && refId === saleId;
    const legacyInstallment = ['قسط شهري', 'عكس تحصيل قسط'].includes(category) && installmentSet.has(refId);
    return directSale || directInstallment || legacySale || legacyInstallment;
  });
  const allTransactionRows = sqlRows(db, 'SELECT id,payload_json,sale_id,installment_id FROM transactions ORDER BY id');
  // Always re-run the legacy resolver inside the same SQLite transaction, even when
  // the UI reports no legacy rows. This catches a newly ambiguous movement atomically.
  const verifiedLegacyIds = verifyLegacySaleTransactions(db, sale, actualInstallmentIds, installmentRows, allTransactionRows);
  const legacyRows = allTransactionRows.filter(row => verifiedLegacyIds.includes(Number(row.id)));
  const transactionRowsById = new Map();
  for (const row of [...directRows, ...legacyRows]) transactionRowsById.set(Number(row.id), row);
  const transactionRows = [...transactionRowsById.values()].sort((a,b) => Number(a.id) - Number(b.id));
  assertCascadeIdsMatch(expectedTransactionIds, transactionRows.map(row => Number(row.id)), 'حركات الفاتورة الفعلية');
  assertCascadeIdsMatch(expectedLegacyTransactionIds, verifiedLegacyIds, 'الحركات التاريخية المثبتة');

  const receiptCategories = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري']);
  const reversalCategories = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة']);
  let netCollectedCents = 0;
  for (const row of transactionRows) {
    const tx = parseRecord(row) || {};
    const category = String(tx.category || '');
    const type = String(tx.type || tx.transactionType || '');
    const amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount < 0) fail(`المبلغ في الحركة ${tx.code || row.id} غير صالح؛ لم نعتمد المرتجع.`);
    const cents = Math.round(amount * 100);
    if (receiptCategories.has(category)) {
      if (type !== 'قبض') fail(`نوع حركة التحصيل ${tx.code || row.id} غير متوافق مع تصنيفها؛ أوقفنا المرتجع للمراجعة.`);
      netCollectedCents += cents;
    } else if (reversalCategories.has(category)) {
      if (type !== 'صرف') fail(`نوع حركة العكس ${tx.code || row.id} غير متوافق مع تصنيفها؛ أوقفنا المرتجع للمراجعة.`);
      netCollectedCents -= cents;
    } else {
      fail(`تعذر تصنيف حركة مرتبطة بالفاتورة (${tx.code || row.id}) ماليًا؛ لم ننفذ المرتجع بالتخمين.`);
    }
  }
  if (netCollectedCents < 0) fail('إجمالي عكوسات الفاتورة أكبر من المقبوضات المسجلة؛ يلزم فحص يدوي قبل المرتجع.');
  const calculatedRefundAmount = netCollectedCents / 100;
  if (Math.abs(calculatedRefundAmount - expectedRefundAmount) > 0.005) {
    fail(`تغير صافي المقبوضات أثناء تجهيز المرتجع. القيمة المحسوبة من SQLite ${calculatedRefundAmount.toFixed(2)} ج.م؛ أعد فتح الشاشة.`);
  }

  if (refundTransactionId !== null) {
    if (sqlOne(db, 'SELECT id FROM transactions WHERE id=?', [refundTransactionId])) fail('معرّف سند المرتجع مستخدم بالفعل؛ أوقفنا العملية لمنع التكرار.');
    const duplicateReturn = sqlOne(db,
      "SELECT id FROM transactions WHERE json_extract(payload_json,'$.returnToken')=? AND json_extract(payload_json,'$.category')='مرتجع فاتورة'",
      [returnToken]);
    if (duplicateReturn) fail('يوجد سند مرتجع سابق لنفس العملية؛ لن نكرر الخصم من الخزينة.');
  }

  const returnedAt = String(plan.returnedAt || new Date().toISOString());
  for (const row of transactionRows) {
    const tx = parseRecord(row) || {};
    const originalSaleId = Number(tx.saleId ?? row.sale_id) || saleId;
    const originalRefId = Number(tx.refId) || null;
    const originalInstallmentId = Number(tx.installmentId ?? row.installment_id) ||
      ((['قسط شهري', 'عكس تحصيل قسط'].includes(String(tx.category || '')) && installmentSet.has(originalRefId)) ? originalRefId : null);
    const detached = {
      ...tx,
      saleId: null,
      installmentId: null,
      originalSaleId,
      originalInstallmentId,
      originalInvoiceNo: expectedInvoiceNo,
      returnSaleId: saleId,
      returnToken,
      returnStatus: 'preserved-original-history',
      sourceKind: 'invoice_return_history',
      sourceId: returnToken
    };
    sqlExec(db,
      'UPDATE transactions SET payload_json=?, sale_id=NULL, installment_id=NULL, source_kind=?, source_id=? WHERE id=?',
      [jsonEncode(detached, 'سجل حركة الخزينة التاريخية'), 'invoice_return_history', returnToken, Number(row.id)]);
  }

  for (const row of noteRows) sqlExec(db, 'DELETE FROM collection_notes WHERE id=?', [Number(row.id)]);
  for (const row of installmentRows) sqlExec(db, 'DELETE FROM installments WHERE id=?', [Number(row.id)]);
  for (const row of guarantorRows) sqlExec(db, 'DELETE FROM sale_guarantors WHERE id=?', [Number(row.id)]);

  return {
    saleId,
    invoiceNo: expectedInvoiceNo,
    preservedTransactions: transactionRows.length,
    preservedLegacyTransactions: verifiedLegacyIds.length,
    deletedCollectionNotes: noteRows.length,
    deletedInstallments: installmentRows.length,
    deletedSaleGuarantors: guarantorRows.length,
    refundAmount: calculatedRefundAmount,
    refundTransactionId,
    unitId: plan.unitId == null ? null : Number(plan.unitId)
  };
}


function executeSaleInvoiceFullCancel(db, plan) {
  if (!plan || typeof plan !== 'object' || plan.type !== 'sale-invoice-full-cancel-v1') {
    fail('طلب الإلغاء الشامل للفاتورة غير معروف؛ لم يتم تغيير أي بيانات.', TypeError);
  }
  const saleId = Number(plan.saleId);
  if (!Number.isSafeInteger(saleId) || saleId <= 0) fail('معرّف الفاتورة غير صالح ضمن الإلغاء الشامل.', TypeError);
  const expectedInvoiceNo = String(plan.invoiceNo || '').trim().toUpperCase();
  const expectedCustomerId = Number(plan.customerId);
  const cancelToken = String(plan.cancelToken || '').trim();
  const auditLogId = Number(plan.auditLogId);
  if (!/^INV-[A-Z0-9-]+$/.test(expectedInvoiceNo) || !Number.isSafeInteger(expectedCustomerId) || expectedCustomerId <= 0 ||
      !cancelToken || !Number.isSafeInteger(auditLogId) || auditLogId <= 0) {
    fail('بيانات الإلغاء الشامل للفاتورة غير مكتملة أو غير صالحة.', TypeError);
  }

  const sale = parseRecord(sqlOne(db, 'SELECT payload_json FROM sales WHERE id=?', [saleId]));
  if (!sale || Number(sale.id) !== saleId) fail('الفاتورة لم تعد موجودة داخل SQLite؛ أعد الفحص قبل المرتجع.');
  if (String(sale.invoiceNo || '').trim().toUpperCase() !== expectedInvoiceNo || Number(sale.customerId) !== expectedCustomerId) {
    fail('تغيرت هوية الفاتورة أو العميل منذ فتح شاشة المرتجع؛ لم يتم تغيير أي بيانات.');
  }
  if (plan.unitId != null && Number(plan.unitId) !== Number(sale.unitId)) {
    fail('قطعة المخزون المحددة لا تطابق الفاتورة؛ أوقفنا المرتجع لحماية المخزون.');
  }
  if (plan.unitId != null) {
    if (!sqlOne(db, 'SELECT id FROM units WHERE id=?', [Number(plan.unitId)])) fail('قطعة المخزون غير موجودة؛ أوقفنا المرتجع لحماية الشاسيه والموتور.');
    if (sqlOne(db, 'SELECT id FROM sales WHERE unit_id=? AND id<>?', [Number(plan.unitId), saleId])) fail('قطعة المخزون مرتبطة بفاتورة بيع أخرى؛ لا يمكن إعادتها للمخزون بأمان.');
  }

  const expectedInstallmentIds = normalizeCascadeIds(plan.installmentIds, 'أقساط الفاتورة');
  const expectedTransactionIds = normalizeCascadeIds(plan.transactionIds, 'حركات الفاتورة');
  const expectedLegacyTransactionIds = normalizeCascadeIds(plan.legacyTransactionIds || [], 'الحركات التاريخية');
  if (expectedLegacyTransactionIds.some(id => !expectedTransactionIds.includes(id))) {
    fail('قائمة الحركات التاريخية لا تطابق قائمة حركات الفاتورة.', Error);
  }
  const expectedCollectionNoteIds = normalizeCascadeIds(plan.collectionNoteIds, 'ملاحظات التحصيل');
  const expectedSaleGuarantorIds = normalizeCascadeIds(plan.saleGuarantorIds, 'روابط الضامنين');

  const installmentRows = sqlRows(db,
    "SELECT id,payload_json,sale_id FROM installments WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
    [saleId, saleId]);
  const actualInstallmentIds = installmentRows.map(row => Number(row.id));
  assertCascadeIdsMatch(expectedInstallmentIds, actualInstallmentIds, 'أقساط الفاتورة');
  const installmentSet = new Set(actualInstallmentIds);

  const noteClauses = ['sale_id=?', "json_extract(payload_json,'$.saleId')=?"];
  const noteBind = [saleId, saleId];
  if (actualInstallmentIds.length) {
    const marks = actualInstallmentIds.map(() => '?').join(',');
    noteClauses.push(`installment_id IN (${marks})`); noteBind.push(...actualInstallmentIds);
    noteClauses.push(`json_extract(payload_json,'$.installmentId') IN (${marks})`); noteBind.push(...actualInstallmentIds);
  }
  const noteRows = sqlRows(db, `SELECT id,payload_json FROM collection_notes WHERE ${noteClauses.join(' OR ')} ORDER BY id`, noteBind);
  assertCascadeIdsMatch(expectedCollectionNoteIds, noteRows.map(row => Number(row.id)), 'ملاحظات التحصيل');

  const guarantorRows = sqlRows(db,
    "SELECT id,payload_json FROM sale_guarantors WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
    [saleId, saleId]);
  assertCascadeIdsMatch(expectedSaleGuarantorIds, guarantorRows.map(row => Number(row.id)), 'روابط الضامنين');

  const txClauses = ['sale_id=?', "json_extract(payload_json,'$.saleId')=?"];
  const txBind = [saleId, saleId];
  if (actualInstallmentIds.length) {
    const marks = actualInstallmentIds.map(() => '?').join(',');
    txClauses.push(`installment_id IN (${marks})`); txBind.push(...actualInstallmentIds);
    txClauses.push(`json_extract(payload_json,'$.installmentId') IN (${marks})`); txBind.push(...actualInstallmentIds);
    txClauses.push(`(json_extract(payload_json,'$.category') IN ('قسط شهري','عكس تحصيل قسط') AND CAST(json_extract(payload_json,'$.refId') AS INTEGER) IN (${marks}))`); txBind.push(...actualInstallmentIds);
  }
  txClauses.push("(json_extract(payload_json,'$.category') IN ('مبيعات كاش','مقدم قسط','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل') AND CAST(json_extract(payload_json,'$.refId') AS INTEGER)=?)");
  txBind.push(saleId);
  const candidateRows = sqlRows(db, `SELECT id,payload_json,sale_id,installment_id FROM transactions WHERE ${txClauses.join(' OR ')} ORDER BY id`, txBind);
  const directRows = candidateRows.filter(row => {
    const tx = parseRecord(row) || {};
    const directSale = Number(tx.saleId ?? row.sale_id) === saleId;
    const directInstallment = installmentSet.has(Number(tx.installmentId ?? row.installment_id));
    const category = String(tx.category || '');
    const refId = Number(tx.refId);
    const legacySale = ['مبيعات كاش', 'مقدم قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(category) && refId === saleId;
    const legacyInstallment = ['قسط شهري', 'عكس تحصيل قسط'].includes(category) && installmentSet.has(refId);
    return directSale || directInstallment || legacySale || legacyInstallment;
  });
  const allTransactionRows = sqlRows(db, 'SELECT id,payload_json,sale_id,installment_id FROM transactions ORDER BY id');
  // Always re-run the legacy resolver inside the same SQLite transaction, even when
  // the UI reports no legacy rows. This catches a newly ambiguous movement atomically.
  const verifiedLegacyIds = verifyLegacySaleTransactions(db, sale, actualInstallmentIds, installmentRows, allTransactionRows);
  const legacyRows = allTransactionRows.filter(row => verifiedLegacyIds.includes(Number(row.id)));
  const transactionRowsById = new Map();
  for (const row of [...directRows, ...legacyRows]) transactionRowsById.set(Number(row.id), row);
  const transactionRows = [...transactionRowsById.values()].sort((a,b) => Number(a.id) - Number(b.id));
  assertCascadeIdsMatch(expectedTransactionIds, transactionRows.map(row => Number(row.id)), 'حركات الفاتورة الفعلية');
  assertCascadeIdsMatch(expectedLegacyTransactionIds, verifiedLegacyIds, 'الحركات التاريخية المثبتة');

  const receiptCategories = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري']);
  const reversalCategories = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة']);
  for (const row of transactionRows) {
    const tx = parseRecord(row) || {};
    const category = String(tx.category || '');
    const type = String(tx.type || tx.transactionType || '');
    const amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount < 0) fail(`المبلغ في الحركة ${tx.code || row.id} غير صالح؛ أوقفنا الإلغاء الشامل.`, Error);
    if (receiptCategories.has(category) && type !== 'قبض') fail(`نوع حركة التحصيل ${tx.code || row.id} غير متوافق مع تصنيفها؛ أوقفنا الإلغاء.`, Error);
    if (reversalCategories.has(category) && type !== 'صرف') fail(`نوع حركة العكس ${tx.code || row.id} غير متوافق مع تصنيفها؛ أوقفنا الإلغاء.`, Error);
    if (!receiptCategories.has(category) && !reversalCategories.has(category)) fail(`توجد حركة غير مصنفة مرتبطة بالفاتورة (${tx.code || row.id})؛ لن نحذفها بالتخمين.`, Error);
  }

  const cancelledAt = String(plan.cancelledAt || new Date().toISOString());
  for (const row of transactionRows) sqlExec(db, 'DELETE FROM transactions WHERE id=?', [Number(row.id)]);

  for (const row of noteRows) sqlExec(db, 'DELETE FROM collection_notes WHERE id=?', [Number(row.id)]);
  for (const row of installmentRows) sqlExec(db, 'DELETE FROM installments WHERE id=?', [Number(row.id)]);
  for (const row of guarantorRows) sqlExec(db, 'DELETE FROM sale_guarantors WHERE id=?', [Number(row.id)]);

  return {
    saleId, invoiceNo: expectedInvoiceNo, deletedTransactions: transactionRows.length,
    deletedLegacyTransactions: verifiedLegacyIds.length, deletedCollectionNotes: noteRows.length,
    deletedInstallments: installmentRows.length, deletedSaleGuarantors: guarantorRows.length,
    detachedCases: Number(plan.detachedCaseCount ?? 0), detachedTraffic: Number(plan.detachedTrafficCount ?? 0),
    auditLogId, cancelToken, unitId: plan.unitId == null ? null : Number(plan.unitId), cancelledAt
  };
}

function executeLegacyOrphanTransactionsCascade(db, plan) {
  if (!plan || typeof plan !== 'object' || plan.type !== 'legacy-orphan-transactions-delete-v1') fail('طلب إلغاء الحركات التاريخية غير معروف.', TypeError);
  const invoiceNo = String(plan.invoiceNo || '').trim().toUpperCase();
  const customerName = String(plan.customerName || '').trim();
  if (!/^INV-[A-Z0-9-]+$/.test(invoiceNo) || !customerName) fail('بيانات الفاتورة التاريخية غير صالحة.', TypeError);
  const transactionIdsExpected = normalizeCascadeIds(plan.transactionIds, 'حركات الفاتورة التاريخية');
  const allowed = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري', 'عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل']);
  const allTransactions = sqlRows(db, 'SELECT id,payload_json FROM transactions ORDER BY id');
  const ambiguous = [];
  const actual = [];
  for (const row of allTransactions) {
    const tx = parseRecord(row) || {};
    if (['invoice_return_history', 'invoice_return'].includes(String(tx.sourceKind || tx.source_kind || ''))) continue;
    if (!allowed.has(String(tx.category || '')) || extractLegacyInvoice(tx.description) !== invoiceNo) continue;
    const namedCustomer = extractLegacyCustomer(tx.description);
    if (!namedCustomer) { ambiguous.push(Number(row.id)); continue; }
    if (normalizeLegacyCustomerName(namedCustomer) !== normalizeLegacyCustomerName(customerName)) continue;
    if (Number(tx.saleId || 0) || Number(tx.installmentId || 0) || Number(tx.purchaseId || 0)) fail(`الحركة ${tx.code || row.id} مرتبطة بمعرّف داخلي؛ لا يمكن حذفها كحركة يتيمة.`, Error);
    const refId = Number(tx.refId || 0);
    if (refId && (sqlOne(db, 'SELECT id FROM sales WHERE id=?', [refId]) || sqlOne(db, 'SELECT id FROM installments WHERE id=?', [refId]))) {
      fail(`الحركة ${tx.code || row.id} تشير إلى فاتورة أو قسط حالي عبر المرجع القديم؛ أوقفنا الحذف لحماية سجل آخر.`, Error);
    }
    actual.push(Number(row.id));
  }
  if (ambiguous.length) fail('توجد حركات تحمل رقم الفاتورة دون اسم عميل؛ أوقفنا الحذف لحماية الخزينة.', Error);
  const normalizedActual = [...new Set(actual)].sort((a,b)=>a-b);
  if (normalizedActual.length !== transactionIdsExpected.length || normalizedActual.some((id,index)=>id!==transactionIdsExpected[index])) {
    fail('قائمة الحركات التاريخية تغيرت أو لا تطابق كامل الحركات التابعة للفاتورة والعميل؛ لم يتم حذف أي بيانات.', Error);
  }
  const customerNameById = new Map(sqlRows(db, 'SELECT id,payload_json FROM customers').map(row => [Number(row.id), parseRecord(row)?.name || '']));
  const matchingSales = sqlRows(db, 'SELECT payload_json FROM sales').map(parseRecord).filter(row =>
    String(row?.invoiceNo || '').trim().toUpperCase() === invoiceNo && normalizeLegacyCustomerName(String(customerNameById.get(Number(row?.customerId)) || '')) === normalizeLegacyCustomerName(customerName)
  );
  if (matchingSales.length) fail('توجد فاتورة بيع حاليّة بنفس الرقم والعميل؛ لا يمكن حذف الحركات كيتيمة.', Error);
  for (const id of normalizedActual) sqlExec(db, 'DELETE FROM transactions WHERE id=?', [id]);
  let deletedCustomerId = null;
  const customerId = plan.cleanupCustomerId == null ? null : Number(plan.cleanupCustomerId);
  if (customerId !== null) {
    if (!Number.isSafeInteger(customerId) || customerId <= 0) fail('معرّف العميل المراد تنظيفه غير صالح.', TypeError);
    const customer = parseRecord(sqlOne(db, 'SELECT payload_json FROM customers WHERE id=?', [customerId]));
    if (!customer || normalizeLegacyCustomerName(customer.name) !== normalizeLegacyCustomerName(customerName)) fail('تغيرت بيانات العميل أثناء الحذف؛ تم إيقاف العملية.', Error);
    const hasRows = (table, clause, bind) => Number(sqlOne(db, `SELECT COUNT(*) AS n FROM ${table} WHERE ${clause}`, bind)?.n || 0) > 0;
    const hasSales = hasRows('sales', 'customer_id=? OR json_extract(payload_json,\'$.customerId\')=?', [customerId, customerId]);
    const hasInstallments = hasRows('installments', 'customer_id=? OR json_extract(payload_json,\'$.customerId\')=?', [customerId, customerId]);
    const hasNotes = hasRows('collection_notes', 'customer_id=? OR json_extract(payload_json,\'$.customerId\')=?', [customerId, customerId]);
    const hasGuarantorRecord = hasRows('guarantors', 'json_extract(payload_json,\'$.customerId\')=?', [customerId]);
    const hasSaleGuarantor = hasRows('sale_guarantors', 'customer_id=? OR guarantor_id=? OR json_extract(payload_json,\'$.customerId\')=? OR json_extract(payload_json,\'$.guarantorId\')=?', [customerId, customerId, customerId, customerId]);
    const caseTableExists = Boolean(sqlOne(db, "SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name='cases_records'"));
    const caseRows = caseTableExists ? sqlRows(db, 'SELECT payload_json FROM cases_records').map(parseRecord) : [];
    const hasCase = caseRows.some(row => Number(row?.linkedCustomerId || row?.linkedPersonId || 0) === customerId);
    const remainingTx = sqlRows(db, 'SELECT payload_json FROM transactions').map(parseRecord);
    const hasCustomerTx = remainingTx.some(row => Number(row?.customerId || 0) === customerId || normalizeLegacyCustomerName(extractLegacyCustomer(row?.description)) === normalizeLegacyCustomerName(customerName));
    if (hasSales || hasInstallments || hasNotes || hasGuarantorRecord || hasSaleGuarantor || hasCase || hasCustomerTx) {
      fail('ملف العميل أصبح مرتبطًا ببيانات أخرى؛ أوقفنا حذف العميل مع الحفاظ على كل السجلات المرتبطة.', Error);
    }
    sqlExec(db, 'DELETE FROM customers WHERE id=?', [customerId]);
    deletedCustomerId = customerId;
  }
  return { deletedTransactions: normalizedActual.length, deletedCustomerId };
}

function executeTreasuryReconciliationCleanup(db, plan) {
  if (!plan || typeof plan !== 'object' || plan.type !== 'treasury-reconciliation-cleanup-v1') {
    fail('طلب تنظيف الخزينة غير معروف؛ لم يتم تغيير أي بيانات.', TypeError);
  }
  const invoiceNo = String(plan.invoiceNo || '').trim().toUpperCase();
  const customerName = String(plan.customerName || '').trim();
  const issueKind = String(plan.issueKind || '').trim();
  const allowedKinds = new Set(['orphan', 'identity', 'downpayment', 'installment', 'unmatched-installment']);
  if (!/^INV-[A-Z0-9-]+$/.test(invoiceNo) || !customerName || !allowedKinds.has(issueKind)) {
    fail('بيانات حالة تنظيف الخزينة غير مكتملة أو غير صالحة.', TypeError);
  }
  const expectedIds = normalizeCascadeIds(plan.transactionIds, 'حركات تنظيف الخزينة');
  if (!expectedIds.length) fail('لم يتم تحديد حركات مالية للتنظيف.', TypeError);
  const snapshots = Array.isArray(plan.transactionSnapshots) ? plan.transactionSnapshots : [];
  if (snapshots.length !== expectedIds.length) fail('نسخة الحركات المطلوبة للتدقيق غير مكتملة؛ أوقفنا التنظيف.', Error);
  const snapshotById = new Map(snapshots.map(row => [Number(row?.id), row]));
  if (snapshotById.size !== expectedIds.length || expectedIds.some(id => !snapshotById.has(id))) {
    fail('معرّفات الحركات لا تطابق نسخها المرجعية؛ أوقفنا التنظيف.', Error);
  }
  const normalizeName = normalizeLegacyCustomerName;
  const receiptCategories = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري']);
  const reversalCategories = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل']);
  const allowedCategories = new Set([...receiptCategories, ...reversalCategories]);
  // For orphan invoices, load only the candidate invoice group. The full group is
  // still compared with the reviewed IDs inside this same SQLite transaction.
  // This avoids materializing the entire transactions table on every cleanup.
  const allRows = issueKind === 'orphan'
    ? sqlRows(db, 'SELECT id,payload_json,sale_id,installment_id,purchase_id FROM transactions WHERE payload_json LIKE ? ORDER BY id', [`%${invoiceNo}%`])
    : sqlRows(db, 'SELECT id,payload_json,sale_id,installment_id,purchase_id FROM transactions ORDER BY id');
  const rowById = new Map(allRows.map(row => [Number(row.id), row]));
  const selectedRows = expectedIds.map(id => rowById.get(id));
  if (selectedRows.some(row => !row)) fail('إحدى حركات الخزينة لم تعد موجودة؛ أعد الفحص قبل التنظيف.', Error);
  const selected = selectedRows.map(parseRecord);
  const compareField = (current, expected, fields, label) => {
    for (const field of fields) {
      const a = current?.[field], b = expected?.[field];
      if (JSON.stringify(a === undefined ? null : a) !== JSON.stringify(b === undefined ? null : b)) {
        fail(`تغيرت بيانات ${label} (${field}) بعد المعاينة؛ أوقفنا التنظيف. أعد فحص الخزينة.`, Error);
      }
    }
  };
  const identityFields = [
    'amount','category','description','code','customerId','refId','saleId','installmentId',
    'purchaseId','paymentMethod','reversedAt','reversedByTransactionId','reversalOfTransactionId',
    '_cloudUuid','_cloudRevision'
  ];
  const archived = row => ['invoice_return_history', 'invoice_return'].includes(String(row?.sourceKind || row?.source_kind || ''));
  const assertTypeCategory = row => {
    const category = String(row?.category || '');
    const type = String(row?.type || row?.transactionType || '');
    if (!allowedCategories.has(category)) fail(`تصنيف الحركة ${row?.code || row?.id} خارج نطاق تنظيف فواتير البيع.`, Error);
    if ((receiptCategories.has(category) && type !== 'قبض') || (reversalCategories.has(category) && type !== 'صرف')) {
      fail(`نوع الحركة ${row?.code || row?.id} لا يطابق تصنيفها؛ أوقفنا التنظيف.`, Error);
    }
    const amount = Number(row?.amount);
    if (!Number.isFinite(amount) || amount < 0) fail(`مبلغ الحركة ${row?.code || row?.id} غير صالح؛ أوقفنا التنظيف.`, Error);
    if (archived(row) || String(row?.category || '') === 'مرتجع فاتورة') fail(`الحركة ${row?.code || row?.id} تاريخ مرتجع محفوظ وليست حركة تشغيلية قابلة للتنظيف.`, Error);
  };
  const invoiceSales = (issueKind === 'orphan'
    ? sqlRows(db, 'SELECT id,payload_json FROM sales WHERE payload_json LIKE ? ORDER BY id', [`%${invoiceNo}%`])
    : sqlRows(db, 'SELECT id,payload_json FROM sales ORDER BY id'))
    .map(parseRecord)
    .filter(row => String(row?.invoiceNo || '').trim().toUpperCase() === invoiceNo);
  const customers = issueKind === 'orphan' ? new Map() : new Map(sqlRows(db, 'SELECT id,payload_json FROM customers').map(row => {
    const customer = parseRecord(row) || {};
    return [Number(row.id), customer.name || ''];
  }));
  const installments = issueKind === 'orphan' ? [] : sqlRows(db, 'SELECT id,payload_json FROM installments ORDER BY id').map(parseRecord);
  const sales = issueKind === 'orphan' ? invoiceSales : sqlRows(db, 'SELECT id,payload_json FROM sales ORDER BY id').map(parseRecord);
  const saleCache = new Map(sales.map(row => [Number(row?.id), row]));
  const installmentCache = new Map(installments.map(row => [Number(row?.id), row]));
  const getSaleById = id => {
    const key = Number(id); if (!key) return null;
    if (saleCache.has(key)) return saleCache.get(key);
    const row = parseRecord(sqlOne(db, 'SELECT id,payload_json FROM sales WHERE id=?', [key]));
    saleCache.set(key, row || null); return row || null;
  };
  const getInstallmentById = id => {
    const key = Number(id); if (!key) return null;
    if (installmentCache.has(key)) return installmentCache.get(key);
    const row = parseRecord(sqlOne(db, 'SELECT id,payload_json FROM installments WHERE id=?', [key]));
    installmentCache.set(key, row || null); return row || null;
  };

  selected.forEach((tx, index) => {
    const id = expectedIds[index];
    const expectedSnapshot = snapshotById.get(id);
    compareField(tx, expectedSnapshot, identityFields, `الحركة ${tx?.code || id}`);
    const currentType = String(tx?.type || tx?.transactionType || '');
    const expectedType = String(expectedSnapshot?.type || expectedSnapshot?.transactionType || '');
    const currentDate = String(tx?.date || tx?.occurredAt || '');
    const expectedDate = String(expectedSnapshot?.date || expectedSnapshot?.occurredAt || '');
    const currentSource = String(tx?.sourceKind || tx?.source_kind || '');
    const expectedSource = String(expectedSnapshot?.sourceKind || expectedSnapshot?.source_kind || '');
    if (currentType !== expectedType || currentDate !== expectedDate || currentSource !== expectedSource) {
      fail(`تغير نوع الحركة أو تاريخها أو مصدرها بعد المعاينة (${tx?.code || id})؛ أوقفنا التنظيف.`, Error);
    }
    assertTypeCategory(tx);
    if (extractLegacyInvoice(tx.description) !== invoiceNo) fail(`الحركة ${tx.code || id} لا تحمل رقم الفاتورة المحددة.`, Error);
    const describedCustomer = extractLegacyCustomer(tx.description);
    if (!describedCustomer || normalizeName(describedCustomer) !== normalizeName(customerName)) {
      fail(`اسم العميل في الحركة ${tx.code || id} لا يطابق العميل المختار.`, Error);
    }
    const purchaseId = Number(tx.purchaseId || rowById.get(id)?.purchase_id || 0);
    if (purchaseId) fail(`الحركة ${tx.code || id} مرتبطة بمشتريات؛ لا يمكن تنظيفها كحركة فاتورة بيع.`, Error);
  });

  if (issueKind === 'orphan') {
    if (invoiceSales.length) fail('الفاتورة موجودة حاليًا؛ لا يمكن اعتبار حركاتها يتيمة.', Error);
    // The complete invoice/customer movement group must be selected. This catches
    // newly added receipts, reversals, and ambiguous descriptions before the commit.
    const group = allRows.map(row => parseRecord(row) || {}).filter(tx => {
      if (archived(tx)) return false;
      if (!allowedCategories.has(String(tx.category || '')) || extractLegacyInvoice(tx.description) !== invoiceNo) return false;
      const named = extractLegacyCustomer(tx.description);
      if (!named) fail('توجد حركة بنفس رقم الفاتورة دون اسم عميل واضح؛ أوقفنا تنظيف المجموعة بالكامل.', Error);
      return normalizeName(named) === normalizeName(customerName);
    });
    const groupIds = group.map(row => Number(row.id)).sort((a,b)=>a-b);
    if (groupIds.length !== expectedIds.length || groupIds.some((id,index)=>id !== expectedIds[index])) {
      fail('مجموعة حركات هذه الفاتورة تغيرت أو بها سندات لم تظهر في المعاينة؛ أعد فحص الخزينة.', Error);
    }
    for (const tx of selected) {
      const saleId = Number(tx.saleId || 0);
      const installmentId = Number(tx.installmentId || 0);
      const refId = Number(tx.refId || 0);
      if (saleId && getSaleById(saleId)) fail(`الحركة ${tx.code || tx.id} مرتبطة بفاتورة بيع حالية؛ أوقفنا التنظيف.`, Error);
      if (installmentId && getInstallmentById(installmentId)) fail(`الحركة ${tx.code || tx.id} مرتبطة بقسط موجود؛ أوقفنا التنظيف.`, Error);
      if (refId && (getSaleById(refId) || getInstallmentById(refId))) fail(`مرجع الحركة ${tx.code || tx.id} يشير إلى سجل حالي؛ أوقفنا التنظيف.`, Error);
    }
  } else {
    if (invoiceSales.length !== 1) fail('لا توجد فاتورة حالية واحدة محددة بهذا الرقم؛ أوقفنا التنظيف.', Error);
    const currentSale = invoiceSales[0];
    const currentCustomerName = String(customers.get(Number(currentSale.customerId)) || '').trim();
    if (!currentCustomerName) fail('بيانات العميل الحالي للفاتورة غير متاحة؛ أوقفنا التنظيف.', Error);
    if (issueKind === 'identity') {
      if (normalizeName(currentCustomerName) === normalizeName(customerName)) fail('لا يوجد تعارض هوية مؤكد بين السند والفاتورة الحالية.', Error);
    } else if (normalizeName(currentCustomerName) !== normalizeName(customerName)) {
      fail('العميل في الحركة لا يطابق العميل الحالي للفاتورة؛ أوقفنا التنظيف.', Error);
    }
    if (plan.saleId != null && Number(plan.saleId) !== Number(currentSale.id)) fail('تغير معرّف الفاتورة الحالية منذ المعاينة؛ أوقفنا التنظيف.', Error);
    for (const tx of selected) {
      const saleId = Number(tx.saleId || 0);
      const installmentId = Number(tx.installmentId || 0);
      const refId = Number(tx.refId || 0);
      if (saleId && saleId !== Number(currentSale.id)) fail(`الحركة ${tx.code || tx.id} مرتبطة بفاتورة أخرى؛ أوقفنا التنظيف.`, Error);
      if (installmentId) {
        const linkedInstallment = getInstallmentById(installmentId);
        if (!linkedInstallment || Number(linkedInstallment.saleId) !== Number(currentSale.id)) fail(`الحركة ${tx.code || tx.id} مرتبطة بقسط غير تابع للفاتورة المحددة.`, Error);
      }
      if (refId) {
        const refSale = getSaleById(refId);
        const refInstallment = getInstallmentById(refId);
        if ((refSale && Number(refSale.id) !== Number(currentSale.id)) || (refInstallment && Number(refInstallment.saleId) !== Number(currentSale.id))) {
          fail(`مرجع الحركة ${tx.code || tx.id} يشير إلى فاتورة أو قسط آخر.`, Error);
        }
      }
    }
    if (issueKind === 'downpayment') {
      if (selected.some(tx => !['مقدم قسط', 'مبيعات كاش'].includes(String(tx.category || '')) || String(tx.type || tx.transactionType || '') !== 'قبض')) {
        fail('تنظيف فرق مقدم البيع يقتصر على سندات قبض المقدم المحددة.', Error);
      }
      const saleAmount = String(currentSale.type || '') === 'cash' ? Number(currentSale.salePrice) || 0 : Number(currentSale.downpayment) || 0;
      const expectedNet = Number(plan.expectedNetAmount);
      if (!Number.isFinite(expectedNet)) fail('صافي المقدم المتوقع غير محدد في طلب التنظيف؛ أعد الفحص.', Error);
      const matched = allRows.map(row => parseRecord(row) || {}).filter(tx => {
        if (archived(tx) || !['مقدم قسط','مبيعات كاش','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل'].includes(String(tx.category || '')) || Number(tx.purchaseId || 0)) return false;
        const linkedSaleId = Number(tx.saleId || 0), linkedInstallmentId = Number(tx.installmentId || 0), refId = Number(tx.refId || 0);
        const refSale = refId ? getSaleById(refId) : null;
        const refInstallment = refId ? getInstallmentById(refId) : null;
        if (linkedSaleId && linkedSaleId !== Number(currentSale.id)) return false;
        if (linkedInstallmentId) { const linked = getInstallmentById(linkedInstallmentId); if (!linked || Number(linked.saleId) !== Number(currentSale.id)) return false; }
        if (refSale && Number(refSale.id) !== Number(currentSale.id)) return false;
        if (refInstallment && Number(refInstallment.saleId) !== Number(currentSale.id)) return false;
        if (refId && !refSale && !refInstallment && !linkedSaleId && !linkedInstallmentId) return false;
        const stableLink = linkedSaleId === Number(currentSale.id) || (refSale && Number(refSale.id) === Number(currentSale.id)) ||
          (refInstallment && Number(refInstallment.saleId) === Number(currentSale.id)) ||
          (linkedInstallmentId && getInstallmentById(linkedInstallmentId)?.saleId === Number(currentSale.id));
        const descName = extractLegacyCustomer(tx.description);
        const legacyLink = extractLegacyInvoice(tx.description) === invoiceNo && (!descName || normalizeName(descName) === normalizeName(customerName));
        return Boolean(stableLink || legacyLink);
      });
      matched.forEach(tx => {
        const category = String(tx.category || ''), movementType = String(tx.type || tx.transactionType || ''), amount = Number(tx.amount);
        if ((['مقدم قسط','مبيعات كاش'].includes(category) && movementType !== 'قبض') ||
            (['عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل'].includes(category) && movementType !== 'صرف') ||
            !Number.isFinite(amount) || amount < 0) fail(`نوع أو مبلغ حركة المقدم ${tx.code || tx.id} غير صالح؛ أوقفنا التنظيف.`, Error);
      });
      const actualNet = matched.reduce((sum, tx) => {
        const amount = Number(tx.amount) || 0;
        return sum + (String(tx.type || tx.transactionType || '') === 'قبض' ? amount : -amount);
      }, 0);
      if (Math.abs(actualNet - expectedNet) > 0.009) fail('صافي المقدم تغير بعد المعاينة؛ أعد فحص الخزينة.', Error);
      const removal = selected.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
      if (actualNet <= saleAmount + 0.009 || actualNet - removal < saleAmount - 0.009) {
        fail('الحركات المحددة لا تمثل زيادة مؤكدة فوق مقدم الفاتورة؛ أوقفنا التنظيف لحماية الرصيد.', Error);
      }
    }
    if (['installment', 'unmatched-installment'].includes(issueKind)) {
      if (selected.some(tx => String(tx.category || '') !== 'قسط شهري' || String(tx.type || tx.transactionType || '') !== 'قبض')) {
        fail('تنظيف فرق القسط يقتصر على سندات تحصيل الأقساط الشهرية.', Error);
      }
      const numbers = [...new Set(selected.map(tx => extractLegacyInstallmentNumber(tx.description)))];
      if (numbers.length !== 1 || !Number.isSafeInteger(numbers[0]) || numbers[0] <= 0) fail('رقم القسط غير محدد بصورة موحدة في السندات المختارة.', Error);
      const installmentNumber = Number(numbers[0]);
      const matchingInstallments = installments.filter(row => Number(row.saleId) === Number(currentSale.id) && Number(row.installmentNumber) === installmentNumber);
      if (issueKind === 'installment' && matchingInstallments.length !== 1) fail('القسط المستهدف غير موجود أو مكرر؛ أوقفنا التنظيف.', Error);
      if (issueKind === 'unmatched-installment' && matchingInstallments.length !== 0) fail('ظهر قسط مطابق بعد المعاينة؛ أوقفنا التنظيف.', Error);
      if (issueKind === 'installment') {
        const target = matchingInstallments[0];
        if (plan.installmentId != null && Number(target.id) !== Number(plan.installmentId)) fail('تغير معرّف القسط بعد المعاينة؛ أوقفنا التنظيف.', Error);
        const expected = plan.expectedInstallment;
        if (!expected || Number(expected.id) !== Number(target.id) || Number(expected.saleId) !== Number(target.saleId) ||
            Number(expected.installmentNumber) !== Number(target.installmentNumber) || Math.abs(Number(expected.amount) - Number(target.amount)) > 0.009 ||
            Math.abs(Number(expected.paidAmount) - (Number(target.paidAmount) || 0)) > 0.009 ||
            Number(expected.customerId || 0) !== Number(target.customerId || 0) || String(expected.status || '') !== String(target.status || '') ||
            Number(expected._cloudRevision || 0) !== Number(target._cloudRevision || 0)) {
          fail('بيانات القسط تغيرت بعد المعاينة؛ أعد فحص الخزينة.', Error);
        }
        const expectedNet = Number(plan.expectedNetAmount), recorded = Math.max(0, Number(target.paidAmount) || 0);
        if (!Number.isFinite(expectedNet)) fail('صافي تحصيل القسط المتوقع غير محدد؛ أعد الفحص.', Error);
        const related = allRows.map(row => parseRecord(row) || {}).filter(tx => {
          if (archived(tx) || !['قسط شهري','عكس تحصيل قسط'].includes(String(tx.category || '')) || Number(tx.purchaseId || 0)) return false;
          const direct = Number(tx.refId || 0) === Number(target.id) || Number(tx.installmentId || 0) === Number(target.id);
          const saleLinked = Number(tx.saleId || 0) === Number(currentSale.id) && extractLegacyInstallmentNumber(tx.description) === installmentNumber;
          const describedName = extractLegacyCustomer(tx.description);
          const legacy = extractLegacyInvoice(tx.description) === invoiceNo && extractLegacyInstallmentNumber(tx.description) === installmentNumber &&
            (!describedName || normalizeName(describedName) === normalizeName(customerName));
          return direct || saleLinked || legacy;
        });
        related.forEach(tx => {
          const category = String(tx.category || ''), movementType = String(tx.type || tx.transactionType || ''), amount = Number(tx.amount);
          if ((category === 'قسط شهري' && movementType !== 'قبض') || (category === 'عكس تحصيل قسط' && movementType !== 'صرف') || !Number.isFinite(amount) || amount < 0) {
            fail(`نوع أو مبلغ حركة القسط ${tx.code || tx.id} غير صالح؛ أوقفنا التنظيف.`, Error);
          }
        });
        const actualNet = related.reduce((sum, tx) => sum + (String(tx.type || tx.transactionType || '') === 'قبض' ? (Number(tx.amount) || 0) : -(Number(tx.amount) || 0)), 0);
        if (Math.abs(actualNet - expectedNet) > 0.009) fail('صافي تحصيل القسط تغير بعد المعاينة؛ أعد فحص الخزينة.', Error);
        const removal = selected.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
        if (actualNet <= recorded + 0.009 || actualNet - removal < recorded - 0.009) {
          fail('الحركات المحددة لا تمثل تحصيلًا زائدًا مؤكدًا عن المسدد بالقسط؛ أوقفنا التنظيف.', Error);
        }
      }
    }
  }

  for (const id of expectedIds) sqlExec(db, 'DELETE FROM transactions WHERE id=?', [id]);
  return { deletedTransactions: expectedIds.length, issueKind, invoiceNo, customerName };
}

function executeLegacyOrphanInvoiceReturn(db, plan) {
  if (!plan || typeof plan !== 'object' || plan.type !== 'legacy-orphan-invoice-return-v1') {
    fail('طلب مرتجع الفاتورة التاريخية غير معروف؛ لم يتم تغيير أي بيانات.', TypeError);
  }
  const invoiceNo = String(plan.invoiceNo || '').trim().toUpperCase();
  const customerName = String(plan.customerName || '').trim();
  const returnToken = String(plan.returnToken || '').trim();
  const expectedRefund = Number(plan.refundAmount);
  const refundTransactionId = plan.refundTransactionId == null ? null : Number(plan.refundTransactionId);
  if (!/^INV-[A-Z0-9-]+$/.test(invoiceNo) || !customerName || !returnToken || !Number.isFinite(expectedRefund) || expectedRefund < 0) {
    fail('بيانات مرتجع الفاتورة التاريخية غير مكتملة أو غير صالحة.', TypeError);
  }
  if (expectedRefund > 0 && (!Number.isSafeInteger(refundTransactionId) || refundTransactionId <= 0)) {
    fail('سند المرتجع المالي غير موجود؛ أوقفنا العملية.', Error);
  }
  if (expectedRefund === 0 && refundTransactionId !== null) fail('لا يجوز تسجيل سند مرتجع بمبلغ صفر.', Error);

  const receiptCategories = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري']);
  const reversalCategories = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة']);
  const allowed = new Set([...receiptCategories, ...reversalCategories]);
  const expectedIds = normalizeCascadeIds(plan.transactionIds, 'حركات الفاتورة التاريخية');
  const allRows = sqlRows(db, 'SELECT id,payload_json FROM transactions ORDER BY id');
  const matched = [];
  const ambiguous = [];
  for (const row of allRows) {
    const tx = parseRecord(row) || {};
    if (['invoice_return_history', 'invoice_return'].includes(String(tx.sourceKind || tx.source_kind || ''))) continue;
    if (!allowed.has(String(tx.category || '')) || extractLegacyInvoice(tx.description) !== invoiceNo) continue;
    const namedCustomer = extractLegacyCustomer(tx.description);
    if (!namedCustomer) { ambiguous.push(Number(row.id)); continue; }
    if (normalizeLegacyCustomerName(namedCustomer) !== normalizeLegacyCustomerName(customerName)) continue;
    if (Number(tx.saleId || 0) || Number(tx.installmentId || 0) || Number(tx.purchaseId || 0)) {
      fail(`الحركة ${tx.code || row.id} مرتبطة بسجل داخلي؛ لا يمكن تسويتها كفاتورة يتيمة.`, Error);
    }
    const refId = Number(tx.refId || 0);
    if (refId && (sqlOne(db, 'SELECT id FROM sales WHERE id=?', [refId]) || sqlOne(db, 'SELECT id FROM installments WHERE id=?', [refId]))) {
      fail(`الحركة ${tx.code || row.id} تشير إلى سجل بيع/قسط قائم؛ أوقفنا التسوية لحماية سجل آخر.`, Error);
    }
    matched.push({ id: Number(row.id), payload: tx });
  }
  if (ambiguous.length) fail('توجد حركات تحمل رقم الفاتورة دون اسم عميل؛ أوقفنا المرتجع لحماية الخزينة.', Error);
  const actualIds = matched.map(row => row.id).sort((a,b) => a-b);
  if (!actualIds.length || actualIds.length !== expectedIds.length || actualIds.some((id,index) => id !== expectedIds[index])) {
    fail('تغيرت مجموعة الحركات منذ فتح التقرير أو لا تطابق كل حركات الفاتورة؛ لم يتم تغيير أي بيانات.', Error);
  }
  const anyInvoice = sqlRows(db, 'SELECT payload_json FROM sales').map(parseRecord).some(row => String(row?.invoiceNo || '').trim().toUpperCase() === invoiceNo);
  if (anyInvoice) fail('رقم الفاتورة مستخدم في سجل بيع حالي؛ لا يمكن اعتباره يتيمًا.', Error);

  let netCents = 0;
  for (const { id, payload: tx } of matched) {
    const category = String(tx.category || '');
    const type = String(tx.type || tx.transactionType || '');
    const amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount < 0) fail(`المبلغ في الحركة ${tx.code || id} غير صالح؛ أوقفنا المرتجع.`, Error);
    if (receiptCategories.has(category)) {
      if (type !== 'قبض') fail(`نوع حركة التحصيل ${tx.code || id} غير متوافق مع التصنيف.`, Error);
      netCents += Math.round(amount * 100);
    } else {
      if (type !== 'صرف') fail(`نوع حركة العكس ${tx.code || id} غير متوافق مع التصنيف.`, Error);
      netCents -= Math.round(amount * 100);
    }
  }
  if (netCents < 0) fail('عكوسات الفاتورة التاريخية أكبر من المقبوضات؛ يلزم فحص يدوي.', Error);
  const calculatedRefund = netCents / 100;
  if (Math.abs(calculatedRefund - expectedRefund) > 0.005) fail(`صافي المقبوضات تغير. المبلغ المحسوب ${calculatedRefund.toFixed(2)} ج.م؛ أعد الفحص.`, Error);

  if (refundTransactionId !== null) {
    if (sqlOne(db, 'SELECT id FROM transactions WHERE id=?', [refundTransactionId])) fail('معرف سند المرتجع مستخدم بالفعل؛ منعنا التكرار.', Error);
    if (sqlOne(db, "SELECT id FROM transactions WHERE json_extract(payload_json,'$.returnToken')=?", [returnToken])) fail('تم تنفيذ مرتجع سابق بنفس المعرف؛ لن نكرر الخصم.', Error);
  }
  const auditSnapshot = Array.isArray(plan.auditTransactionIds) ? normalizeCascadeIds(plan.auditTransactionIds, 'نسخة تدقيق الحركات') : [];
  if (auditSnapshot.length !== actualIds.length || auditSnapshot.some((id,index) => id !== actualIds[index])) {
    fail('نسخة التدقيق لا تطابق كل الحركات التي ستتم تسويتها؛ لم يتم تغيير أي بيانات.', Error);
  }
  for (const { id, payload: tx } of matched) {
    const archived = {
      ...tx, saleId: null, installmentId: null, originalInvoiceNo: invoiceNo,
      returnToken, returnStatus: 'preserved-original-history',
      sourceKind: 'invoice_return_history', sourceId: returnToken
    };
    sqlExec(db,
      'UPDATE transactions SET payload_json=?, sale_id=NULL, installment_id=NULL, source_kind=?, source_id=? WHERE id=?',
      [jsonEncode(archived, 'حركة خزينة مؤرشفة بمرتجع فاتورة'), 'invoice_return_history', returnToken, id]);
  }
  return { invoiceNo, customerName, archivedTransactions: actualIds.length, refundAmount: calculatedRefund, refundTransactionId };
}

function validateWrite(db, write, index) {
  if (!write || typeof write !== 'object') fail(`كتابة رقم ${index + 1} غير صالحة.`, TypeError);
  const store = assertStore(db, write.store);
  const method = String(write.method || '');
  if (!['add', 'put', 'delete', 'clear'].includes(method)) fail(`كتابة غير مدعومة: ${method}`);
  if (['add', 'put'].includes(method) && !Object.hasOwn(write, 'value')) fail(`عملية ${method} تحتاج value.`, TypeError);
  if (method === 'delete' && !Object.hasOwn(write, 'key')) fail('عملية delete تحتاج key.', TypeError);
  return { ...write, store, method };
}
function normalizeRescheduleIds(value, label) {
  if (!Array.isArray(value)) fail(`قائمة ${label} غير صالحة ضمن إعادة جدولة الأقساط.`, TypeError);
  const ids = value.map(item => {
    const id = Number(item);
    if (!Number.isSafeInteger(id) || id <= 0) fail(`معرّف غير صالح ضمن ${label} في إعادة جدولة الأقساط.`, TypeError);
    return id;
  });
  if (new Set(ids).size !== ids.length) fail(`يوجد معرّف مكرر ضمن ${label} في إعادة جدولة الأقساط.`);
  return [...ids].sort((a,b) => a-b);
}

function executeUnpaidInstallmentReschedule(db, plan) {
  if (!plan || typeof plan !== 'object' || plan.type !== 'unpaid-installment-schedule-replacement-v1') {
    fail('طلب إعادة جدولة الأقساط غير معروف؛ لم يتم تغيير أي بيانات.', TypeError);
  }
  const saleId = Number(plan.saleId);
  if (!Number.isSafeInteger(saleId) || saleId <= 0) fail('معرّف فاتورة غير صالح ضمن إعادة الجدولة.', TypeError);
  const saleRow = sqlOne(db, 'SELECT payload_json FROM sales WHERE id=?', [saleId]);
  const sale = parseRecord(saleRow);
  if (!sale) fail('فاتورة البيع لم تعد موجودة داخل SQLite؛ لم يتم تغيير أي بيانات.');
  if (plan.expectedSaleRevision !== undefined && Number(sale._cloudRevision || 0) !== Number(plan.expectedSaleRevision || 0)) {
    fail('تغيرت الفاتورة أثناء تجهيز إعادة الجدولة؛ أعد فتح شاشة التعديل. لم يتم تغيير أي بيانات.');
  }
  const expectedIds = normalizeRescheduleIds(plan.expectedInstallmentIds, 'الأقساط الأصلية');
  const expectedRowRevisions = new Map((Array.isArray(plan.expectedInstallmentRows) ? plan.expectedInstallmentRows : []).map(row => [Number(row?.id), Number(row?._cloudRevision || 0)]));
  if (expectedRowRevisions.size && (expectedRowRevisions.size !== expectedIds.length || expectedIds.some(id => !expectedRowRevisions.has(id)))) fail('بيانات مراجعة الأقساط غير مكتملة؛ لم يتم تغيير أي بيانات.');
  const deleteIds = normalizeRescheduleIds(plan.deleteInstallmentIds, 'الأقساط المراد إعادة بنائها');
  const actualRows = sqlRows(db,
    "SELECT id,payload_json FROM installments WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
    [saleId, saleId]);
  const actualIds = actualRows.map(row => Number(row.id)).sort((a,b) => a-b);
  if (actualIds.length !== expectedIds.length || actualIds.some((id,index) => id !== expectedIds[index])) {
    fail('تغير جدول الأقساط منذ فتح شاشة التعديل؛ أعد فتح الفاتورة. لم يتم تغيير أي بيانات.');
  }
  const actualById = new Map(actualRows.map(row => [Number(row.id), parseRecord(row)]));
  for (const id of expectedIds) {
    if (expectedRowRevisions.size && Number(actualById.get(id)?._cloudRevision || 0) !== expectedRowRevisions.get(id)) fail(`تغير القسط رقم ${id} منذ فتح شاشة التعديل؛ أعد فتح الفاتورة. لم يتم تغيير أي بيانات.`);
  }
  for (const id of deleteIds) {
    const row = actualById.get(id);
    if (!row || Number(row.saleId) !== saleId) fail('يوجد قسط لا يتبع الفاتورة المحددة؛ أوقفنا إعادة الجدولة.');
    const paid = Number(row.paidAmount || 0);
    const status = String(row.status || row.paymentStatus || 'pending');
    if (paid > 0 || status === 'paid' || status === 'partial' || row.paidDate) {
      fail(`لا يمكن إعادة بناء القسط رقم ${row.installmentNumber || id} لأنه يحمل تحصيلاً أو تاريخ سداد محفوظًا.`);
    }
    if (!['pending','overdue'].includes(status)) {
      fail(`حالة القسط رقم ${row.installmentNumber || id} غير متوقعة؛ لم يتم تغيير أي بيانات.`);
    }
  }
  if (!deleteIds.length) return { saleId, deletedIds: [] };
  const deleteSet = new Set(deleteIds);
  const noteRows = sqlRows(db, 'SELECT payload_json FROM collection_notes').map(parseRecord).filter(row =>
    deleteSet.has(Number(row?.installmentId)) || deleteSet.has(Number(row?.installment_id))
  );
  if (noteRows.length) fail('لا يمكن إعادة بناء جدول الأقساط لأن بعض الأقساط المراد تغييرها تحتوي ملاحظات تحصيل مرتبطة. احتفظنا بها دون تغيير.');

  const txRows = sqlRows(db, 'SELECT payload_json FROM transactions').map(parseRecord).filter(Boolean);
  const invoiceNo = String(sale.invoiceNo || '');
  for (const id of deleteIds) {
    const row = actualById.get(id);
    const installmentNumber = Number(row.installmentNumber);
    const linked = txRows.some(tx => {
      if (String(tx.category || '') !== 'قسط شهري') return false;
      const direct = Number(tx.refId) === id || Number(tx.installmentId) === id || Number(tx.installment_id) === id;
      const saleLinked = Number(tx.saleId) === saleId && Number(tx.installmentNumber) === installmentNumber;
      const legacyDescription = invoiceNo && Number.isFinite(installmentNumber)
        && String(tx.description || '').includes(`(${installmentNumber})`)
        && String(tx.description || '').includes(`(${invoiceNo})`);
      return direct || saleLinked || legacyDescription;
    });
    if (linked) fail(`يوجد سجل خزينة مرتبط بالقسط رقم ${row.installmentNumber || id}؛ لن نحذف أو نعيد بناء هذا القسط حفاظًا على التاريخ المالي.`);
  }
  // This domain-specific path is the only permission to rebuild an unpaid schedule.
  // Generic Repository DELETE remains denied for installments.
  for (const id of deleteIds) sqlExec(db, 'DELETE FROM installments WHERE id=?', [id]);
  return { saleId, deletedIds: deleteIds };
}

function validateInvoiceReturnBundleWrites(writes, plan) {
  const refundCents = Math.round(Number(plan.refundAmount) * 100);
  if (!Number.isSafeInteger(refundCents) || refundCents < 0) fail('قيمة المرتجع غير صالحة ضمن حزمة الحفظ.', TypeError);
  const token = String(plan.returnToken || '').trim();
  const auditId = Number(plan.auditLogId);
  if (!token || !Number.isSafeInteger(auditId) || auditId <= 0) fail('معرف سجل تدقيق المرتجع غير صالح؛ أوقفنا الحفظ.', TypeError);
  const auditWrites = writes.filter(write => write.store === 'audit_logs' && write.method === 'add' && Number(write.value?.id) === auditId);
  if (auditWrites.length !== 1) fail('يجب حفظ سجل تدقيق واحد مطابق لعملية المرتجع داخل نفس معاملة SQLite.', Error);

  const refundId = plan.refundTransactionId == null ? null : Number(plan.refundTransactionId);
  const refundWrites = writes.filter(write => write.store === 'transactions' && write.method === 'add' && Number(write.value?.id) === refundId);
  const sameTokenRefunds = writes.filter(write => write.store === 'transactions' && ['add', 'put'].includes(write.method) &&
    String(write.value?.returnToken || '') === token && String(write.value?.category || '') === 'مرتجع فاتورة');
  if (refundCents > 0) {
    if (!Number.isSafeInteger(refundId) || refundId <= 0 || refundWrites.length !== 1 || sameTokenRefunds.length !== 1) {
      fail('سند المرتجع غير موجود أو مكرر ضمن حزمة الحفظ.', Error);
    }
    const refund = refundWrites[0].value;
    if (String(refund.type || refund.transactionType || '') !== 'صرف' || String(refund.category || '') !== 'مرتجع فاتورة' ||
        Math.round(Number(refund.amount) * 100) !== refundCents || String(refund.returnToken || '') !== token ||
        String(refund.sourceKind || '') !== 'invoice_return') {
      fail('بيانات سند المرتجع لا تطابق صافي المبلغ ومعرف العملية داخل SQLite.', Error);
    }
    if (plan.type === 'sale-invoice-return-v1' && Number(refund.returnSaleId) !== Number(plan.saleId)) {
      fail('سند المرتجع غير مرتبط بالفاتورة المحددة.', Error);
    }
    if (plan.type === 'legacy-orphan-invoice-return-v1' &&
        (String(refund.invoiceNo || '').trim().toUpperCase() !== String(plan.invoiceNo || '').trim().toUpperCase() ||
         String(refund.customerName || '') !== String(plan.customerName || ''))) {
      fail('سند المرتجع لا يطابق هوية الفاتورة التاريخية.', Error);
    }
  } else if (refundId !== null || sameTokenRefunds.length) {
    fail('لا يجوز إرفاق سند صرف بقيمة صفر أو سند زائد إلى عملية المرتجع.', Error);
  }

  const audit = auditWrites[0].value;
  const expectedTransactionIds = normalizeCascadeIds(plan.transactionIds, 'حركات سجل تدقيق المرتجع');
  if (plan.type === 'sale-invoice-return-v1') {
    const snapshot = audit.invoiceReturnSnapshot;
    if (!snapshot || String(snapshot.returnToken || '') !== token ||
        String(snapshot.invoiceNo || '').trim().toUpperCase() !== String(plan.invoiceNo || '').trim().toUpperCase() ||
        Number(snapshot.sale?.id) !== Number(plan.saleId) || Math.round(Number(snapshot.refundAmount) * 100) !== refundCents ||
        Number(snapshot.refundTransaction?.id || 0) !== (refundId || 0)) {
      fail('لقطة تدقيق مرتجع الفاتورة غير مكتملة أو لا تطابق معاملة SQLite.', Error);
    }
    const snapshotIds = rows => Array.isArray(rows) ? rows.map(row => Number(row?.id)).sort((a,b)=>a-b) : [];
    for (const [label, actual, expected] of [
      ['الحركات', snapshotIds(snapshot.originalTransactions), expectedTransactionIds],
      ['الأقساط', snapshotIds(snapshot.installments), normalizeCascadeIds(plan.installmentIds, 'أقساط سجل التدقيق')],
      ['ملاحظات التحصيل', snapshotIds(snapshot.collectionNotes), normalizeCascadeIds(plan.collectionNoteIds, 'ملاحظات سجل التدقيق')],
      ['روابط الضامنين', snapshotIds(snapshot.saleGuarantors), normalizeCascadeIds(plan.saleGuarantorIds, 'ضمانات سجل التدقيق')]
    ]) {
      if (actual.length !== expected.length || actual.some((id,index)=>id!==expected[index])) fail(`لقطة تدقيق ${label} لا تطابق سجلات المرتجع الفعلية.`, Error);
    }
    if (refundId && Number(snapshot.refundTransaction.id) !== refundId) fail('سند المرتجع في لقطة التدقيق لا يطابق سند الخزينة.', Error);
    if (!refundId && snapshot.refundTransaction != null) fail('لقطة التدقيق تحتوي على سند مرتجع غير مطلوب.', Error);
    if (plan.unitId == null ? snapshot.unitAfter != null : Number(snapshot.unitAfter?.id) !== Number(plan.unitId)) {
      fail('قطعة المخزون في لقطة التدقيق لا تطابق الفاتورة المرتجعة.', Error);
    }
  } else if (plan.type === 'legacy-orphan-invoice-return-v1') {
    const snapshot = audit.legacyOrphanInvoiceReturnSnapshot;
    if (!snapshot || String(snapshot.returnToken || '') !== token ||
        String(snapshot.invoiceNo || '').trim().toUpperCase() !== String(plan.invoiceNo || '').trim().toUpperCase() ||
        String(snapshot.customerName || '') !== String(plan.customerName || '') ||
        Math.round(Number(snapshot.refundAmount) * 100) !== refundCents ||
        Number(snapshot.refundTransaction?.id || 0) !== (refundId || 0)) {
      fail('لقطة تدقيق الفاتورة التاريخية غير مكتملة أو لا تطابق معاملة SQLite.', Error);
    }
    const snapshotIds = Array.isArray(snapshot.originalTransactions) ? snapshot.originalTransactions.map(row => Number(row?.id)).sort((a,b)=>a-b) : [];
    const snapshotArchivedIds = Array.isArray(snapshot.archivedTransactions) ? snapshot.archivedTransactions.map(row => Number(row?.id)).sort((a,b)=>a-b) : [];
    const archivedWrites = writes.filter(write => write.store === 'transactions' && write.method === 'put' &&
      expectedTransactionIds.includes(Number(write.value?.id)));
    const archivedIds = archivedWrites.map(write => Number(write.value?.id)).sort((a,b)=>a-b);
    if (snapshotIds.length !== expectedTransactionIds.length || snapshotIds.some((id,index)=>id!==expectedTransactionIds[index]) ||
        snapshotArchivedIds.length !== expectedTransactionIds.length || snapshotArchivedIds.some((id,index)=>id!==expectedTransactionIds[index]) ||
        archivedIds.length !== expectedTransactionIds.length || archivedIds.some((id,index)=>id!==expectedTransactionIds[index]) ||
        archivedWrites.some(write => String(write.value?.sourceKind || '') !== 'invoice_return_history' ||
          String(write.value?.returnToken || '') !== token || String(write.value?.originalInvoiceNo || '').trim().toUpperCase() !== String(plan.invoiceNo || '').trim().toUpperCase())) {
      fail('لقطة تدقيق وحركات الفاتورة التاريخية المؤرشفة لا تطابق مجموعة المرتجع المراد حفظها.', Error);
    }
  }
}

function validateInvoiceFullCancelBundleWrites(writes, plan) {
  const saleId = Number(plan.saleId), auditLogId = Number(plan.auditLogId);
  const auditWrites = writes.filter(write => write.store === 'audit_logs' && write.method === 'add' && Number(write.value?.id) === auditLogId);
  if (auditWrites.length !== 1) fail('يجب حفظ سجل تدقيق واحد للإلغاء الشامل ضمن نفس معاملة SQLite.', Error);
  const snapshot = auditWrites[0].value?.invoiceFullCancelSnapshot;
  if (!snapshot || String(snapshot.cancelToken || '') !== String(plan.cancelToken || '') ||
      String(snapshot.invoiceNo || '').trim().toUpperCase() !== String(plan.invoiceNo || '').trim().toUpperCase() ||
      Number(snapshot.sale?.id) !== saleId || Number(snapshot.sale?.customerId) !== Number(plan.customerId)) {
    fail('لقطة تدقيق الإلغاء الشامل غير مكتملة أو لا تطابق هوية الفاتورة والعميل.', Error);
  }
  if (writes.some(write => ['customers','guarantors'].includes(write.store) && write.method === 'delete')) {
    fail('لا يسمح الإلغاء الشامل بحذف ملف العميل أو سجلات الضامنين الأساسية.', Error);
  }
  const ids = rows => (Array.isArray(rows) ? rows.map(row => Number(row?.id)).sort((a,b)=>a-b) : []);
  for (const [label, snapshotRows, planIds, store] of [
    ['الحركات المالية', snapshot.originalTransactions, plan.transactionIds, 'transactions'],
    ['الأقساط', snapshot.installments, plan.installmentIds, 'installments'],
    ['ملاحظات التحصيل والوعود', snapshot.collectionNotes, plan.collectionNoteIds, 'collection_notes'],
    ['روابط الضامنين', snapshot.saleGuarantors, plan.saleGuarantorIds, 'sale_guarantors']
  ]) {
    const expected = normalizeCascadeIds(planIds || [], label), actual = ids(snapshotRows);
    if (expected.length !== actual.length || expected.some((id,index)=>id!==actual[index])) fail(`لقطة تدقيق ${label} لا تطابق السجلات المخطط لإلغائها.`, Error);
    const deletes = writes.filter(write => write.store === store && write.method === 'delete').map(write => Number(write.key)).sort((a,b)=>a-b);
    if (expected.length !== deletes.length || expected.some((id,index)=>id!==deletes[index])) fail(`عمليات حذف ${label} لا تطابق لقطة التدقيق.`, Error);
  }
  if (!writes.some(write => write.store === 'sales' && write.method === 'delete' && Number(write.key) === saleId)) fail('حذف الفاتورة غير موجود ضمن حزمة الإلغاء الشامل.', Error);
  const compareDetached = (label, snapshotRows, store, linkField) => {
    const expected = ids(snapshotRows), updates = writes.filter(write => write.store === store && write.method === 'put');
    const actual = updates.map(write => Number(write.value?.id)).sort((a,b)=>a-b);
    if (expected.length !== actual.length || expected.some((id,index)=>id!==actual[index]) ||
        updates.some(write => write.value?.[linkField] != null)) fail(`فك ارتباط ${label} غير مكتمل أو غير مطابق لسجل التدقيق.`, Error);
  };
  compareDetached('القضايا', snapshot.detachedCases, 'cases_records', 'linkedSaleId');
  compareDetached('سجلات المرور', snapshot.detachedTraffic, 'traffic', 'saleId');
  if (plan.unitId == null ? snapshot.unitAfter != null : Number(snapshot.unitAfter?.id) !== Number(plan.unitId)) fail('قطعة المخزون في لقطة الإلغاء لا تطابق الفاتورة.', Error);
  if (plan.unitId != null) {
    const unitWrite = writes.find(write => write.store === 'units' && write.method === 'put' && Number(write.value?.id) === Number(plan.unitId));
    if (!unitWrite || String(unitWrite.value?.status) !== 'متاح') fail('إعادة قطعة المخزون إلى الحالة متاح غير موجودة ضمن الحزمة.', Error);
    for (const field of ['chassis','chassisNumber','motor','motorNumber','productId']) {
      if (snapshot.unitBefore?.[field] !== unitWrite.value?.[field]) fail(`بيانات ${field} للدراجة لا تطابق النسخة المحفوظة قبل الإلغاء.`, Error);
    }
  }
}

function validateInstallmentCollectionBundle(db, plan, writes) {
  if (!plan) return;
  if (!plan || plan.type !== 'installment-collection-v1') fail('نوع عملية تحصيل الأقساط غير مدعوم.', TypeError);
  const operationId = String(plan.operationId || '').trim();
  const installmentIds = Array.isArray(plan.installmentIds) ? plan.installmentIds.map(Number) : [];
  if (!operationId || operationId.length > 120 || !installmentIds.length || installmentIds.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(installmentIds).size !== installmentIds.length) {
    fail('معرف عملية التحصيل أو قائمة الأقساط غير صالحة أو تحتوي على قسط مكرر.', TypeError);
  }
  if (sqlOne(db, "SELECT id FROM transactions WHERE json_extract(payload_json,'$.collectionOperationId')=? LIMIT 1", [operationId])) {
    fail('سبق اعتماد عملية التحصيل هذه؛ منعنا تسجيل الإيصالات مرة أخرى.');
  }
  const receiptWrites = writes.filter(write => write.store === 'transactions' && write.method === 'add' && String(write.value?.collectionOperationId || '') === operationId);
  if (!receiptWrites.length || receiptWrites.length > 50 || receiptWrites.length !== installmentIds.length) fail('يجب وجود إيصال واحد فقط لكل قسط محدد في عملية التحصيل.');
  for (const id of installmentIds) {
    const beforeRow = sqlOne(db, 'SELECT payload_json FROM installments WHERE id=?', [id]);
    if (!beforeRow) fail(`القسط رقم ${id} غير موجود في SQLite.`);
    const before = jsonDecode(beforeRow.payload_json) || {};
    const update = writes.find(write => write.store === 'installments' && write.method === 'put' && Number(write.value?.id) === id);
    if (!update) fail(`تحديث القسط ${id} غير موجود ضمن نفس معاملة التحصيل.`);
    const after = update.value || {};
    if (Number(before.saleId) <= 0 || Number(after.saleId) !== Number(before.saleId)) fail(`لا يجوز نقل القسط ${id} إلى عقد مختلف أثناء التحصيل.`);
    if (before.customerId != null && after.customerId != null && Number(before.customerId) !== Number(after.customerId)) fail(`لا يجوز تغيير هوية عميل القسط ${id} أثناء التحصيل.`);
    const amount = Number(after.amount);
    const oldPaid = Math.max(0, Number(before.paidAmount ?? (before.status === 'paid' ? before.amount : 0)) || 0);
    const newPaid = Math.max(0, Number(after.paidAmount) || 0);
    if (!Number.isFinite(amount) || amount < 0 || newPaid > amount + 0.009 || newPaid <= oldPaid + 0.009) fail(`قيمة القسط ${id} غير صالحة أو تم تجاوز المتبقي عليه.`);
    const receipts = receiptWrites.filter(write => Number(write.value?.installmentId ?? write.value?.refId) === id);
    if (receipts.length !== 1) fail(`يجب أن يحمل القسط ${id} إيصال تحصيل واحدًا فقط داخل العملية.`);
    const linkedSale = sqlOne(db,'SELECT payload_json FROM sales WHERE id=?',[Number(after.saleId)]);
    if (!linkedSale) fail(`عقد القسط ${id} غير موجود في SQLite.`);
    const linkedSaleValue = jsonDecode(linkedSale.payload_json)||{};
    const linkedCustomerId = Number(linkedSaleValue.customerId);
    if (Number(before.customerId || linkedCustomerId) !== linkedCustomerId || Number(after.customerId || linkedCustomerId) !== linkedCustomerId) fail(`هوية القسط ${id} لا تطابق العميل المرتبط بعقد SQLite.`);
    const receiptTotal = receipts.reduce((sum, write) => {
      const tx = write.value || {};
      if (String(tx.category || '') !== 'قسط شهري' || String(tx.type || tx.transactionType || '') !== 'قبض' || String(tx.collectionOperationId || '') !== operationId) fail('إيصال عملية التحصيل غير مرتبط بالقسط أو ليس حركة قبض قسط صحيحة.');
      const value = Number(tx.amount);
      if (!Number.isFinite(value) || value <= 0) fail('قيمة إيصال التحصيل يجب أن تكون موجبة وصحيحة.');
      return sum + value;
    }, 0);
    if (!receipts.length || Math.abs(receiptTotal - (newPaid - oldPaid)) > 0.009) fail(`إجمالي إيصالات القسط ${id} لا يساوي الزيادة الفعلية في المسدد؛ تم إلغاء المعاملة بالكامل.`);
    if (receipts.some(write => Number(write.value?.saleId) !== Number(after.saleId) || Number(write.value?.customerId) !== linkedCustomerId)) fail(`إيصال القسط ${id} لا يطابق معرف العقد والعميل المرتبطين به.`);
  }
  if (receiptWrites.some(write => !installmentIds.includes(Number(write.value?.installmentId ?? write.value?.refId)))) fail('تحتوي عملية التحصيل على إيصال لقسط غير محدد ضمن نفس العملية.');
}

export function commitBatch(db, { writes = [], outbox = null, financialCascade = null, installmentReschedule = null, installmentCollection = null } = {}) {
  if (!Array.isArray(writes)) fail('قائمة الكتابات غير صالحة.', TypeError);
  const normalizedWrites = writes.map((write, index) => validateWrite(db, write, index));
  const changes = outbox?.changes || [];
  if (!Array.isArray(changes)) fail('تغييرات طابور المزامنة غير صالحة.', TypeError);
  for (const change of changes) {
    if (!change || !isRecordStore(db, String(change.store || '')) || !change.row || !['put', 'delete'].includes(change.action)) fail('أحد تغييرات طابور المزامنة غير صالح.', TypeError);
    if (!change.operationUuid) fail('كل تغيير مزامنة يحتاج operationUuid احتياطيًا.', TypeError);
  }
  if (financialCascade && ['sale-invoice-return-v1', 'legacy-orphan-invoice-return-v1'].includes(String(financialCascade.type || ''))) {
    validateInvoiceReturnBundleWrites(normalizedWrites, financialCascade);
  }
  if (financialCascade?.type === 'sale-invoice-full-cancel-v1') validateInvoiceFullCancelBundleWrites(normalizedWrites, financialCascade);
  if (!normalizedWrites.length && !changes.length && !financialCascade && !installmentReschedule && !installmentCollection) return { writes: 0, outbox: 0 };
  return withTransaction(db, 'readwrite', () => {
    validateInstallmentCollectionBundle(db, installmentCollection, normalizedWrites);
    const cascadeResult = financialCascade
      ? (financialCascade.type === 'sale-invoice-delete-v1' ? executeSaleFinancialCascade(db, financialCascade)
        : financialCascade.type === 'sale-invoice-return-v1' ? executeSaleInvoiceReturn(db, financialCascade)
        : financialCascade.type === 'sale-invoice-full-cancel-v1' ? executeSaleInvoiceFullCancel(db, financialCascade)
        : financialCascade.type === 'legacy-orphan-transactions-delete-v1' ? executeLegacyOrphanTransactionsCascade(db, financialCascade)
        : financialCascade.type === 'treasury-reconciliation-cleanup-v1' ? executeTreasuryReconciliationCleanup(db, financialCascade)
        : financialCascade.type === 'legacy-orphan-invoice-return-v1' ? executeLegacyOrphanInvoiceReturn(db, financialCascade)
        : fail('نوع عملية التسوية المالية غير معروف؛ تم إلغاء المعاملة.', TypeError))
      : null;
    const scheduleResult = installmentReschedule ? executeUnpaidInstallmentReschedule(db, installmentReschedule) : null;
    const authorizedScheduleDeletes = new Set(scheduleResult?.deletedIds || []);
    const fullCancelDeletes = financialCascade?.type === 'sale-invoice-full-cancel-v1' ? new Map([
      ['transactions', new Set(normalizeCascadeIds(financialCascade.transactionIds || [], 'حركات الإلغاء الشامل'))],
      ['collection_notes', new Set(normalizeCascadeIds(financialCascade.collectionNoteIds || [], 'ملاحظات الإلغاء الشامل'))],
      ['installments', new Set(normalizeCascadeIds(financialCascade.installmentIds || [], 'أقساط الإلغاء الشامل'))],
      ['sale_guarantors', new Set(normalizeCascadeIds(financialCascade.saleGuarantorIds || [], 'ضمانات الإلغاء الشامل'))]
    ]) : null;
    for (const write of normalizedWrites) {
      if (write.store === 'installments' && write.method === 'delete' && authorizedScheduleDeletes.has(Number(write.key))) continue;
      if (fullCancelDeletes && write.method === 'delete' && fullCancelDeletes.get(write.store)?.has(Number(write.key))) continue;
      executeOne(db, write);
    }
    if (authorizedScheduleDeletes.size) {
      const requested = normalizedWrites.filter(write => write.store === 'installments' && write.method === 'delete').map(write => Number(write.key)).sort((a,b)=>a-b);
      const authorized = [...authorizedScheduleDeletes].sort((a,b)=>a-b);
      if (requested.length !== authorized.length || requested.some((id,index)=>id!==authorized[index])) fail('قائمة حذف الأقساط لا تطابق خطة إعادة الجدولة المعتمدة؛ تم التراجع عن العملية.');
    }
    if (changes.length) {
      let pending = [];
      if (outbox.coalesce !== false) pending = executeOne(db, { store: 'cloud_outbox', method: 'getAll' }) || [];
      const owner = outbox.owner || {};
      const inFlight = new Set((outbox.inFlightOperationUuids || []).map(String));
      const now = String(outbox.now || new Date().toISOString());
      for (const change of changes) {
        const row = change.row;
        const recordUuid = String(row._cloudUuid || '');
        if (!recordUuid) fail('سجل المزامنة لا يحتوي على UUID ثابت.');
        const same = pending.filter(item => item.store_name === change.store && item.record_uuid === recordUuid);
        const sameOwner = item => Boolean(owner.tenant_id && item.tenant_id === owner.tenant_id && item.device_id === owner.device_id && item.device_mode === owner.device_mode);
        const existing = same.find(item => sameOwner(item) && !inFlight.has(String(item.operation_uuid)));
        const sending = same.find(item => sameOwner(item) && inFlight.has(String(item.operation_uuid)));
        const clean = { ...row }; delete clean._cloudUuid; delete clean._cloudRevision;
        const action = change.action;
        const operationUuid = existing?.operation_uuid || change.operationUuid;
        const baseRevision = existing?.base_revision ?? (sending ? Number(sending.base_revision) + 1 : Number(row._cloudRevision) || 0);
        const createdAt = existing?.created_at || now;
        const item = {
          operation_uuid: operationUuid, record_uuid: recordUuid, store_name: change.store, action,
          base_revision: baseRevision, created_at: createdAt, ...owner, record_id: Number(row.id),
          ...(action === 'put' ? { record_data: clean } : { record_snapshot: clean })
        };
        executeOne(db, { store: 'cloud_outbox', method: 'put', value: item });
        pending.push(item);
      }
    }
    return { writes: normalizedWrites.length, outbox: changes.length, ...(cascadeResult ? { financialCascade: cascadeResult } : {}), ...(scheduleResult ? { installmentReschedule: scheduleResult } : {}) };
  });
}
function orderStoresForForeignKeyClear(db, storeNames) {
  const names = [...storeNames];
  const selected = new Set(names);
  const originalOrder = new Map(names.map((name, index) => [name, index]));
  const dependencies = new Map(names.map(name => [name, new Set()]));
  const incoming = new Map(names.map(name => [name, 0]));

  // A child table must be emptied before a referenced parent when RESTRICT is
  // active. Discover the relationship from SQLite itself so future registered
  // modules participate without hard-coded store lists.
  for (const child of names) {
    const foreignKeys = sqlRows(db, `PRAGMA foreign_key_list(${child})`);
    for (const relation of foreignKeys) {
      const parent = String(relation.table || '');
      if (!selected.has(parent) || parent === child || dependencies.get(child).has(parent)) continue;
      dependencies.get(child).add(parent);
      incoming.set(parent, incoming.get(parent) + 1);
    }
  }

  const ready = names.filter(name => incoming.get(name) === 0);
  const ordered = [];
  while (ready.length) {
    ready.sort((a, b) => originalOrder.get(a) - originalOrder.get(b));
    const child = ready.shift();
    ordered.push(child);
    for (const parent of dependencies.get(child)) {
      const next = incoming.get(parent) - 1;
      incoming.set(parent, next);
      if (next === 0) ready.push(parent);
    }
  }

  if (ordered.length !== names.length) {
    const cyclic = names.filter(name => !ordered.includes(name));
    fail(`تعذر ترتيب تنظيف جداول SQLite بسبب علاقة مرجعية دائرية (${cyclic.join('، ')}). لم يتم حذف أي سجل.`);
  }
  return ordered;
}

export function clearOperationalData(db, {
  storesToClear = [], outboxStore = 'cloud_outbox', preserveOutboxStoreNames = [],
  metaStore = 'cloud_meta', preserveMetaKeys = [], metaUpdates = []
} = {}) {
  if (!Array.isArray(storesToClear) || !Array.isArray(metaUpdates) || !Array.isArray(preserveMetaKeys) || !Array.isArray(preserveOutboxStoreNames)) fail('خيارات تنظيف البيانات غير صالحة.', TypeError);
  if (outboxStore !== 'cloud_outbox' || metaStore !== 'cloud_meta') fail('أسماء مخازن النظام غير صالحة.');
  const clearNames = [...new Set(storesToClear.map(name => assertStore(db, name)))];
  for (const name of clearNames) if (!isRecordStore(db, name) && name !== 'backup_snapshots') fail(`لا يسمح بتنظيف مخزن ${name} من هذه الواجهة.`);
  for (const update of metaUpdates) {
    if (!update || update.key === undefined || update.key === null) fail('تحديث metadata غير صالح.', TypeError);
    assertSensitiveMetaKey(update.key);
  }
  const deletionOrder = orderStoresForForeignKeyClear(db, clearNames);
  return withTransaction(db, 'readwrite', () => {
    // Keep FK enforcement enabled. Deferring checks until COMMIT plus a
    // child-before-parent order makes the operation safe for RESTRICT/CASCADE
    // graphs and still rolls back atomically if any preserved row is referenced.
    sqlExec(db, 'PRAGMA defer_foreign_keys = ON');
    for (const name of deletionOrder) executeOne(db, { store: name, method: 'clear' });
    const keepOutbox = new Set(preserveOutboxStoreNames.map(String));
    for (const row of executeOne(db, { store: 'cloud_outbox', method: 'getAll' })) {
      if (!keepOutbox.has(String(row?.store_name || ''))) executeOne(db, { store: 'cloud_outbox', method: 'delete', key: row.operation_uuid });
    }
    const keepMeta = new Set(preserveMetaKeys.map(String));
    for (const row of executeOne(db, { store: 'cloud_meta', method: 'getAll' })) {
      if (!keepMeta.has(String(row?.key || ''))) executeOne(db, { store: 'cloud_meta', method: 'delete', key: row.key });
    }
    for (const update of metaUpdates) executeOne(db, { store: 'cloud_meta', method: 'put', value: { key: update.key, value: update.value } });
    return true;
  });
}
export function acknowledgeOutboxBatch(db, operations = [], conflictMap = {}) {
  const accepted = Array.isArray(operations) ? operations.filter(item => item && typeof item.operation_uuid === 'string' && item.operation_uuid) : [];
  return withTransaction(db, 'readwrite', () => {
    for (const operation of accepted) {
      executeOne(db, { store: 'cloud_outbox', method: 'delete', key: operation.operation_uuid });
      if (operation.action !== 'put' || !isRecordStore(db, String(operation.store_name || ''))) continue;
      const id = Number(operation.record_data?.id);
      if (!Number.isSafeInteger(id) || id <= 0) continue;
      const current = executeOne(db, { store: operation.store_name, method: 'get', key: id });
      if (!current || current._cloudUuid !== operation.record_uuid) continue;
      const nextRevision = Math.max(Number(current._cloudRevision) || 0, Math.max(0, Number(operation.base_revision) || 0) + 1);
      executeOne(db, { store: operation.store_name, method: 'put', value: { ...current, _cloudRevision: nextRevision } });
    }
    executeOne(db, { store: 'cloud_meta', method: 'put', value: {
      key: 'cloud_sync_conflicts', value: JSON.stringify(conflictMap && typeof conflictMap === 'object' ? conflictMap : {})
    } });
    return { acknowledged: accepted.length };
  });
}
export function mutateMetaLease(db, storeName, key, owner, options) {
  if (storeName !== 'cloud_meta') fail('أقفال SQLite التجريبية تدعم cloud_meta فقط.');
  assertSensitiveMetaKey(key);
  return withTransaction(db, 'readwrite', () => {
    const row = executeOne(db, { store: 'cloud_meta', method: 'get', key });
    const value = row?.value;
    let changed = false;
    if (options.mode === 'acquire') {
      if (!value || Number(value.expiresAt) <= Number(options.now) || value.owner === owner) {
        executeOne(db, { store: 'cloud_meta', method: 'put', value: { key, value: { owner, expiresAt: Number(options.expiresAt) } } });
        changed = true;
      }
    } else if (options.mode === 'renew') {
      if (value?.owner === owner) {
        executeOne(db, { store: 'cloud_meta', method: 'put', value: { key, value: { owner, expiresAt: Number(options.expiresAt) } } });
        changed = true;
      }
    } else if (options.mode === 'release' && value?.owner === owner) {
      executeOne(db, { store: 'cloud_meta', method: 'delete', key }); changed = true;
    }
    return changed;
  });
}
export function snapshot(db, storeNames) {
  if (!Array.isArray(storeNames) || !storeNames.length) fail('قائمة مخازن اللقطة غير صالحة.', TypeError);
  const unique = [...new Set(storeNames.map(name => assertStore(db, name)))];
  return withTransaction(db, 'readonly', () => Object.fromEntries(unique.map(store => [store,
    executeOne(db, { store, method: 'getAll' }) || []
  ])));
}
export function hasStore(dbOrStoreName, maybeStoreName) {
  if (typeof dbOrStoreName === 'string' || dbOrStoreName == null) {
    const name = String(dbOrStoreName || '');
    return BUILTIN_RECORD_STORES.has(name) || SYSTEM_STORES.has(name);
  }
  const db = dbOrStoreName; const name = String(maybeStoreName || '');
  return SYSTEM_STORES.has(name) || isRecordStore(db, name);
}
export function hasIndex(dbOrStore, storeOrIndex, maybeIndex) {
  if (typeof dbOrStore === 'string') return Boolean(LEGACY_INDEXES[dbOrStore]?.[storeOrIndex]);
  return isRegisteredIndex(dbOrStore, storeOrIndex, maybeIndex);
}
export function assertDatabaseName(name) {
  const value = String(name || '');
  if (!( /^(?:bakry_erp_stage(?:3(?:c|f|g)|4|5)_[a-z0-9_-]{1,60}|bakry_erp_clean_local_v1)\.sqlite$/i.test(value)
    || value === 'bakry_erp_stage_b5_core_probe.sqlite'
    || value === 'bakry_erp_json_import_stage_v1.sqlite')) fail('اسم قاعدة SQLite يجب أن يكون قاعدة اختبار معزولة أو قاعدة المحرك المحلي النظيفة المعتمدة.', TypeError);
  return value;
}
export function initializeSchema(db, schemaSql, migrations = []) {
  if (typeof schemaSql !== 'string' || !schemaSql.trim()) fail('مخطط SQLite الأساسي غير متاح.', Error);
  if (!Array.isArray(migrations)) fail('قائمة ترحيلات SQLite غير صالحة.', TypeError);
  const sorted = [...migrations].sort((a, b) => Number(a?.version) - Number(b?.version));
  let latestVersion = 1;
  for (const migration of sorted) {
    const version = Number(migration?.version);
    if (!Number.isSafeInteger(version) || version < 2 || typeof migration.sql !== 'string' || !migration.sql.trim()) {
      fail('تعريف ترحيل SQLite غير صالح.', TypeError);
    }
    if (version !== latestVersion + 1) fail(`ترتيب ترحيلات SQLite غير متصل عند الإصدار ${version}.`);
    latestVersion = version;
  }

  const initialVersion = Number(sqlOne(db, 'PRAGMA user_version')?.user_version || 0);
  if (initialVersion > latestVersion) {
    fail(`قاعدة SQLite بإصدار مخطط أحدث (${initialVersion}) من الإصدار المدعوم (${latestVersion}). أوقفنا الفتح دون خفض الإصدار.`);
  }

  // Baseline is idempotent and contains only CREATE IF NOT EXISTS declarations.
  sqlExec(db, schemaSql);
  if (initialVersion < 1) {
    withTransaction(db, 'readwrite', () => {
      sqlExec(db, 'INSERT OR IGNORE INTO bakry_schema_migrations(version,name,applied_at) VALUES (1,?,?)', ['bakry-schema-v1', new Date().toISOString()]);
      sqlExec(db, 'PRAGMA user_version = 1');
    });
  }

  let appliedVersion = Math.max(1, initialVersion);
  for (const migration of sorted) {
    const version = Number(migration.version);
    if (version <= appliedVersion) continue;
    withTransaction(db, 'readwrite', () => {
      sqlExec(db, migration.sql);
      sqlExec(db, 'INSERT INTO bakry_schema_migrations(version,name,applied_at) VALUES (?,?,?)', [version, String(migration.name || `bakry-schema-v${version}`), new Date().toISOString()]);
      sqlExec(db, `PRAGMA user_version = ${version}`);
    });
    appliedVersion = version;
  }

  const check = sqlOne(db, 'PRAGMA integrity_check');
  const integrity = check?.integrity_check || Object.values(check || {})[0];
  if (integrity !== 'ok') fail(`فشل فحص سلامة SQLite بعد تهيئة المخطط: ${integrity || 'unknown'}`);
  const fkErrors = sqlRows(db, 'PRAGMA foreign_key_check');
  let hasExactRestoreArchive = false;
  try { hasExactRestoreArchive = Number(sqlOne(db, 'SELECT COUNT(*) AS count FROM bakry_backup_restore_archives')?.count || 0) > 0; } catch (_) {}
  if (fkErrors.length && !hasExactRestoreArchive) fail(`فشل فحص العلاقات الخارجية بعد الترقية: ${fkErrors.length} مخالفة.`);
  return {
    schemaVersion: appliedVersion,
    integrityCheck: integrity,
    foreignKeyCheck: fkErrors.length ? 'warning-preserved-source-records' : 'ok',
    foreignKeyViolations: fkErrors.length,
    migrationsApplied: appliedVersion - initialVersion
  };
}
