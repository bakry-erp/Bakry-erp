-- Bakry ERP schema v5: exact, lossless restore archive.
-- Stores original source records without rewriting; operational restore is all-or-nothing.
CREATE TABLE IF NOT EXISTS bakry_backup_restore_archives (
  archive_id TEXT PRIMARY KEY NOT NULL,
  source_file_name TEXT NOT NULL,
  source_format TEXT NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256)=64),
  created_at TEXT NOT NULL,
  total_records INTEGER NOT NULL CHECK (total_records >= 0),
  table_counts_json TEXT NOT NULL CHECK (json_valid(table_counts_json)),
  metadata_json TEXT NOT NULL CHECK (json_valid(metadata_json)),
  foreign_key_violations INTEGER NOT NULL DEFAULT 0 CHECK (foreign_key_violations >= 0)
);
CREATE TABLE IF NOT EXISTS bakry_backup_restore_records (
  archive_id TEXT NOT NULL,
  source_store TEXT NOT NULL,
  target_store TEXT,
  source_ordinal INTEGER NOT NULL CHECK (source_ordinal >= 0),
  source_id TEXT,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  PRIMARY KEY (archive_id, source_store, source_ordinal),
  FOREIGN KEY (archive_id) REFERENCES bakry_backup_restore_archives(archive_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_bakry_restore_records_source
  ON bakry_backup_restore_records(archive_id, source_store, source_ordinal);
INSERT OR IGNORE INTO bakry_app_meta(key,value_json)
VALUES ('backup_restore_policy', json('"exact-restore-no-skip-no-merge-v1"'));
