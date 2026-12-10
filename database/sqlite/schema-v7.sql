-- Schema v7: lossless retention of every imported JSON source record.
-- This is a dedicated source-retention store, not a live business repository.
-- Protected licensing/control records are retained here only; the separate local
-- subscription database and its runtime are never opened or mutated by import.
ALTER TABLE bakry_json_import_history ADD COLUMN operational_record_count INTEGER NOT NULL DEFAULT 0 CHECK(operational_record_count>=0);
ALTER TABLE bakry_json_import_history ADD COLUMN preserved_record_count INTEGER NOT NULL DEFAULT 0 CHECK(preserved_record_count>=0);
ALTER TABLE bakry_json_import_history ADD COLUMN preservation_version INTEGER NOT NULL DEFAULT 0 CHECK(preservation_version>=0);

CREATE TABLE bakry_import_preserved_records (
  record_pk INTEGER PRIMARY KEY AUTOINCREMENT,
  import_id TEXT NOT NULL,
  source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64),
  source_store TEXT NOT NULL CHECK(length(source_store)>=1),
  source_ordinal INTEGER NOT NULL CHECK(source_ordinal>=0),
  source_record_id TEXT,
  record_json TEXT NOT NULL CHECK(json_valid(record_json)),
  target_store TEXT,
  target_record_id INTEGER,
  disposition TEXT NOT NULL CHECK(disposition IN ('operational','preserved-only')),
  reason TEXT,
  imported_at TEXT NOT NULL,
  UNIQUE(source_sha256, source_store, source_ordinal)
);
CREATE INDEX idx_bakry_import_preserved_source
  ON bakry_import_preserved_records(source_sha256, source_store, source_ordinal);
CREATE INDEX idx_bakry_import_preserved_target
  ON bakry_import_preserved_records(target_store, target_record_id)
  WHERE target_store IS NOT NULL;
