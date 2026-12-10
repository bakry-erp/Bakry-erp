-- Bakry ERP dedicated local licensing database — schema v1.
-- Additive, isolated licensing storage. Does not modify MotoDB or business-data SQLite writes.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS license_activations (
  license_id TEXT PRIMARY KEY NOT NULL,
  installation_id TEXT NOT NULL,
  token TEXT NOT NULL,
  token_fingerprint TEXT NOT NULL UNIQUE CHECK (length(token_fingerprint) = 64),
  plan TEXT NOT NULL CHECK (plan IN ('permanent','annual','semiannual','quarterly','custom')),
  plan_label TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT,
  activated_at TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  issuer_key_id TEXT NOT NULL DEFAULT 'bakry-issuer-p256-v1',
  source TEXT NOT NULL DEFAULT 'signed-license-code'
);
CREATE INDEX IF NOT EXISTS idx_license_activations_installation ON license_activations(installation_id);
CREATE INDEX IF NOT EXISTS idx_license_activations_expiry ON license_activations(expires_at);

CREATE TABLE IF NOT EXISTS license_activation_history (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  license_id TEXT NOT NULL UNIQUE REFERENCES license_activations(license_id) ON DELETE RESTRICT,
  installation_id TEXT NOT NULL,
  token_fingerprint TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT,
  activated_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('accepted','renewed'))
);

CREATE TABLE IF NOT EXISTS license_runtime_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  installation_id TEXT NOT NULL,
  active_license_id TEXT REFERENCES license_activations(license_id) ON DELETE RESTRICT,
  last_seen_utc TEXT,
  last_seen_hmac TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS license_database_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO license_database_meta(key,value) VALUES ('schema_version','1');
INSERT OR IGNORE INTO license_database_meta(key,value) VALUES ('database_purpose','local-license-only');
