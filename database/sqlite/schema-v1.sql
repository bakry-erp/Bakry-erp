-- Bakry ERP SQLite browser/native compatible logical schema.
-- Version: 1 | SQLite: >= 3.45 (bundled browser runtime: 3.55.0)
-- PURPOSE: Creates the independent clean local SQLite foundation only. It never reads or copies IndexedDB records.
-- Live application writes remain disabled until all modules, offline behavior, backup/restore and rollback are validated.
-- Row bodies are kept as JSON to preserve the current application's flexible record shape.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS bakry_schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bakry_app_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL CHECK (json_valid(value_json))
);

CREATE TABLE IF NOT EXISTS bakry_local_preferences (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL CHECK (json_valid(value_json))
);

-- The 16 current MotoDB operational object stores.
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS guarantors (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS installments (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS supplier_dues (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS defaults (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS traffic (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS collection_notes (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE TABLE IF NOT EXISTS outgoing_records (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);

-- Match the only three secondary indexes declared by the current IDB schema.
-- json_type is included so number/string keys retain distinct IndexedDB semantics.
CREATE INDEX IF NOT EXISTS installments_by_sale_id
  ON installments(json_type(payload_json, '$.saleId'), json_extract(payload_json, '$.saleId'));
CREATE INDEX IF NOT EXISTS installments_by_status
  ON installments(json_type(payload_json, '$.status'), json_extract(payload_json, '$.status'));
CREATE INDEX IF NOT EXISTS collection_notes_by_sale_id
  ON collection_notes(json_type(payload_json, '$.saleId'), json_extract(payload_json, '$.saleId'));
CREATE INDEX IF NOT EXISTS customers_by_cloud_uuid ON customers(cloud_uuid);
CREATE INDEX IF NOT EXISTS guarantors_by_cloud_uuid ON guarantors(cloud_uuid);
CREATE INDEX IF NOT EXISTS suppliers_by_cloud_uuid ON suppliers(cloud_uuid);
CREATE INDEX IF NOT EXISTS products_by_cloud_uuid ON products(cloud_uuid);
CREATE INDEX IF NOT EXISTS units_by_cloud_uuid ON units(cloud_uuid);
CREATE INDEX IF NOT EXISTS sales_by_cloud_uuid ON sales(cloud_uuid);
CREATE INDEX IF NOT EXISTS installments_by_cloud_uuid ON installments(cloud_uuid);
CREATE INDEX IF NOT EXISTS transactions_by_cloud_uuid ON transactions(cloud_uuid);
CREATE INDEX IF NOT EXISTS supplier_dues_by_cloud_uuid ON supplier_dues(cloud_uuid);
CREATE INDEX IF NOT EXISTS audit_logs_by_cloud_uuid ON audit_logs(cloud_uuid);
CREATE INDEX IF NOT EXISTS branches_by_cloud_uuid ON branches(cloud_uuid);
CREATE INDEX IF NOT EXISTS defaults_by_cloud_uuid ON defaults(cloud_uuid);
CREATE INDEX IF NOT EXISTS traffic_by_cloud_uuid ON traffic(cloud_uuid);
CREATE INDEX IF NOT EXISTS notifications_by_cloud_uuid ON notifications(cloud_uuid);
CREATE INDEX IF NOT EXISTS collection_notes_by_cloud_uuid ON collection_notes(cloud_uuid);
CREATE INDEX IF NOT EXISTS outgoing_records_by_cloud_uuid ON outgoing_records(cloud_uuid);

-- Cloud synchronization support; data shape is retained in payload_json.
CREATE TABLE IF NOT EXISTS bakry_cloud_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL CHECK (json_valid(value_json))
);
CREATE TABLE IF NOT EXISTS bakry_cloud_outbox (
  operation_uuid TEXT PRIMARY KEY NOT NULL,
  store_name TEXT,
  record_uuid TEXT,
  action TEXT,
  tenant_id TEXT,
  device_id TEXT,
  device_mode TEXT,
  created_at TEXT,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE INDEX IF NOT EXISTS cloud_outbox_owner_order
  ON bakry_cloud_outbox(tenant_id, device_id, device_mode, created_at);
CREATE INDEX IF NOT EXISTS cloud_outbox_record
  ON bakry_cloud_outbox(store_name, record_uuid);

CREATE TABLE IF NOT EXISTS bakry_backup_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE INDEX IF NOT EXISTS backup_snapshots_created_at
  ON bakry_backup_snapshots(created_at DESC, id DESC);

-- FileSystemDirectoryHandle objects are browser capability objects, not JSON records.
-- They remain in a tiny IndexedDB capability vault until a platform-specific replacement exists.
-- The string preferences currently stored alongside them move to this SQLite table.
-- Credentials/tokens in cloud metadata require a separately reviewed secure-vault migration.
