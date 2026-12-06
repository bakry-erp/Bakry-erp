-- Bakry ERP C1 local license repository schema — v4.
-- Additive only: creates an isolated license record store and metadata registry entries.
-- No legacy IndexedDB reads/migration and no live SQLite writes are enabled by this migration.
CREATE TABLE IF NOT EXISTS local_licenses (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE INDEX IF NOT EXISTS idx_local_licenses_cloud_uuid ON local_licenses(cloud_uuid);

INSERT OR IGNORE INTO bakry_sqlite_store_registry(store_name,store_kind,owner_module,schema_version,key_column,payload_column)
VALUES ('local_licenses','record','local-licenses',4,'id','payload_json');
INSERT OR IGNORE INTO bakry_sqlite_module_registry(module_id,title,module_kind,schema_version,status,definition_json)
VALUES ('local-licenses','التراخيص المحلية','entity',4,'schema-ready','{"stores":["local_licenses"],"localOnly":true,"writesEnabled":false}');
INSERT OR IGNORE INTO bakry_sqlite_field_registry(store_name,field_name,sql_column,field_type,nullable,required,max_length,aliases_json)
VALUES
 ('local_licenses','licenseId','license_id','text',0,1,80,'[]'),
 ('local_licenses','installationId','installation_id','text',0,1,80,'[]'),
 ('local_licenses','plan','plan','text',0,1,40,'[]'),
 ('local_licenses','issuedAt','issued_at','text',0,1,40,'[]'),
 ('local_licenses','expiresAt','expires_at','text',1,0,40,'[]'),
 ('local_licenses','status','status','text',0,1,24,'[]'),
 ('local_licenses','tokenFingerprint','token_fingerprint','text',0,1,128,'[]');
INSERT OR IGNORE INTO bakry_sqlite_delete_policy(store_name,policy_mode,reason)
VALUES ('local_licenses','deny','سجلات التراخيص المحلية سجلات تدقيق وحالة حساسة؛ لا يسمح بحذفها عبر Repository.');
