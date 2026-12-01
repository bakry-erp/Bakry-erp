-- Bakry ERP V9.3.20 — additive subscription/auth schema repair.
-- Run AFTER 001_schema_preparation.sql and 002_v9_3_19_trial_refresh.sql.
-- SAFETY: take a Neon backup first. This script does not delete or reassign business rows.
BEGIN;

DO $$
DECLARE
  missing_tables TEXT[];
BEGIN
  SELECT array_agg(required.table_name ORDER BY required.table_name)
    INTO missing_tables
  FROM (VALUES
    ('tenants'), ('tenant_users'), ('tenant_subscriptions'),
    ('activation_codes'), ('app_records'), ('sync_operations'),
    ('license_audit_events'), ('bakry_schema_migrations')
  ) AS required(table_name)
  WHERE to_regclass(format('public.%I', required.table_name)) IS NULL;

  IF COALESCE(array_length(missing_tables, 1), 0) > 0 THEN
    RAISE EXCEPTION
      'Bakry ERP base schema is incomplete. Missing tables: %. Run database/neon/001_schema_preparation.sql first after reviewing the target database.',
      array_to_string(missing_tables, ', ');
  END IF;
END $$;

-- These two fields were added in the multi-tenant licensing release but can
-- be absent on databases that received only part of that migration.
ALTER TABLE tenant_subscriptions
  ADD COLUMN IF NOT EXISTS user_limit INTEGER;
ALTER TABLE tenant_subscriptions
  ADD COLUMN IF NOT EXISTS user_limit_unlimited BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE activation_codes
  ADD COLUMN IF NOT EXISTS user_limit INTEGER;
ALTER TABLE activation_codes
  ADD COLUMN IF NOT EXISTS user_limit_unlimited BOOLEAN NOT NULL DEFAULT false;

-- Keep legacy rows unassigned. NULL tenant_id values are deliberately preserved.
ALTER TABLE app_records
  ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE sync_operations
  ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS tenant_data_state (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  generation BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE tenant_data_state
  ADD COLUMN IF NOT EXISTS generation BIGINT NOT NULL DEFAULT 1;
ALTER TABLE tenant_data_state
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS tenant_refresh_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES tenant_users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS tenant_refresh_sessions_user_idx
  ON tenant_refresh_sessions(user_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS app_records_tenant_store_updated_idx
  ON app_records(tenant_id, store_name, updated_at);
CREATE INDEX IF NOT EXISTS sync_operations_tenant_applied_idx
  ON sync_operations(tenant_id, applied_at);

-- Fail clearly instead of allowing the Worker to return a generic 503 if a
-- legacy table exists but is missing a business-critical authentication column.
DO $$
DECLARE
  missing_columns TEXT[];
BEGIN
  SELECT array_agg(required.table_name || '.' || required.column_name ORDER BY required.table_name, required.column_name)
    INTO missing_columns
  FROM (VALUES
    ('tenants','id'),('tenants','slug'),('tenants','display_name'),('tenants','status'),
    ('tenant_users','id'),('tenant_users','tenant_id'),('tenant_users','username'),
    ('tenant_users','password_hash'),('tenant_users','role'),('tenant_users','is_active'),
    ('tenant_subscriptions','id'),('tenant_subscriptions','tenant_id'),('tenant_subscriptions','status'),
    ('tenant_subscriptions','duration_code'),('tenant_subscriptions','starts_at'),('tenant_subscriptions','ends_at'),
    ('tenant_subscriptions','user_limit'),('tenant_subscriptions','user_limit_unlimited'),('tenant_subscriptions','created_at'),
    ('app_records','record_uuid'),('app_records','tenant_id'),('app_records','store_name'),
    ('app_records','record_data'),('app_records','revision'),('app_records','updated_at'),('app_records','deleted_at'),
    ('sync_operations','operation_uuid'),('sync_operations','tenant_id'),('sync_operations','applied_at'),
    ('license_audit_events','tenant_id'),('license_audit_events','action'),('license_audit_events','actor'),('license_audit_events','details'),
    ('tenant_data_state','tenant_id'),('tenant_data_state','generation'),('tenant_data_state','updated_at'),
    ('tenant_refresh_sessions','tenant_id'),('tenant_refresh_sessions','user_id'),('tenant_refresh_sessions','token_hash'),('tenant_refresh_sessions','expires_at')
  ) AS required(table_name, column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema='public'
      AND c.table_name=required.table_name
      AND c.column_name=required.column_name
  );

  IF COALESCE(array_length(missing_columns, 1), 0) > 0 THEN
    RAISE EXCEPTION
      'Bakry ERP auth schema remains incomplete. Review these columns and the original Neon migration: %',
      array_to_string(missing_columns, ', ');
  END IF;
END $$;

INSERT INTO bakry_schema_migrations(version)
VALUES ('2026_12_01_v9_3_20_auth_schema_repair')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- Expected: one migration marker and zero missing columns in the health API.
SELECT version, applied_at
FROM bakry_schema_migrations
WHERE version = '2026_12_01_v9_3_20_auth_schema_repair';
