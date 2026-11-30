-- Bakry ERP V9.3.11 - Neon schema preparation
-- Prepared from backend/schema_subscription_v1.sql in the supplied project ZIP.
--
-- PURPOSE:
--   Prepare the existing flexible sync schema and tenant/licensing tables.
--   This does NOT restore/import the JSON backup.
--
-- SAFETY:
--   1. Take a full Neon backup/branch before running.
--   2. Run against the intended database only after confirming it is empty
--      or reviewing any existing Bakry ERP tables/data.
--   3. Existing app_records/sync_operations rows are NOT assigned to a tenant.
--   4. No JSON backup records, licensing secrets, or backup credentials are imported.
--   5. No existing application data is deleted.
--
-- The migration is additive and uses IF NOT EXISTS where appropriate.
-- Review the complete script before execution.
--
-- Bakry ERP: additive multi-tenant / licensing migration (v1)
-- IMPORTANT:
-- 1) Take a full PostgreSQL backup before running this file.
-- 2) This script does NOT assign existing app_records to a tenant.
-- 3) Legacy rows keep tenant_id = NULL until the owner reviews the data and explicitly adopts them.
-- 4) Do not execute this migration against the live database without approval.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Preserve compatibility with the original flexible sync tables.
CREATE TABLE IF NOT EXISTS app_records (
  record_uuid UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_name TEXT NOT NULL CHECK (store_name IN (
    'customers','guarantors','suppliers','products','units','sales','installments',
    'transactions','supplier_dues','audit_logs','branches','defaults','traffic',
    'notifications','collection_notes'
  )),
  record_data JSONB NOT NULL,
  revision BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sync_operations (
  operation_uuid UUID PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Preserve the two indexes defined by the V9.3.11 base schema.
CREATE INDEX IF NOT EXISTS app_records_store_updated_idx
  ON app_records(store_name, updated_at);
CREATE INDEX IF NOT EXISTS app_records_data_gin_idx
  ON app_records USING GIN(record_data);

CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenant_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  duration_code TEXT NOT NULL CHECK (duration_code IN ('month_1','month_2','month_4','year_1','lifetime')),
  month_mode TEXT CHECK (month_mode IN ('calendar','30_days')),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','expired','renewed','cancelled')),
  user_limit INTEGER CHECK (user_limit IS NULL OR user_limit >= 1),
  user_limit_unlimited BOOLEAN NOT NULL DEFAULT false,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((duration_code NOT IN ('month_1','month_2','month_4')) OR month_mode IS NOT NULL),
  CHECK ((duration_code = 'lifetime' AND ends_at IS NULL) OR (duration_code <> 'lifetime' AND ends_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS tenant_subscriptions_tenant_created_idx
  ON tenant_subscriptions(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS activation_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash CHAR(64) NOT NULL UNIQUE,
  code_hint TEXT NOT NULL,
  duration_code TEXT NOT NULL CHECK (duration_code IN ('month_1','month_2','month_4','year_1','lifetime')),
  month_mode TEXT CHECK (month_mode IN ('calendar','30_days')),
  user_limit INTEGER CHECK (user_limit IS NULL OR user_limit >= 1),
  user_limit_unlimited BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'unused' CHECK (status IN ('unused','activated','cancelled')),
  tenant_id UUID REFERENCES tenants(id) ON DELETE RESTRICT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  activated_at TIMESTAMPTZ,
  CHECK ((duration_code NOT IN ('month_1','month_2','month_4')) OR month_mode IS NOT NULL),
  CHECK ((status = 'activated' AND tenant_id IS NOT NULL AND activated_at IS NOT NULL)
      OR (status <> 'activated'))
);

CREATE INDEX IF NOT EXISTS activation_codes_status_created_idx
  ON activation_codes(status, created_at DESC);

CREATE TABLE IF NOT EXISTS tenant_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','sales','accounting','viewer')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, username)
);

CREATE INDEX IF NOT EXISTS tenant_users_tenant_active_idx
  ON tenant_users(tenant_id, is_active);

CREATE TABLE IF NOT EXISTS license_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS license_audit_tenant_created_idx
  ON license_audit_events(tenant_id, created_at DESC);

-- Tenant preferences and encrypted external backup credentials (additive, no existing rows removed).
CREATE TABLE IF NOT EXISTS tenant_app_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tenant ownership is nullable during migration so existing data is neither deleted nor
-- silently attributed to a newly-created tenant. Reads/writes in the new API always scope by tenant_id.
ALTER TABLE app_records
  ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE sync_operations
  ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE tenant_subscriptions
  ADD COLUMN IF NOT EXISTS user_limit_unlimited BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE activation_codes
  ADD COLUMN IF NOT EXISTS user_limit_unlimited BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS app_records_tenant_store_updated_idx
  ON app_records(tenant_id, store_name, updated_at);
CREATE INDEX IF NOT EXISTS sync_operations_tenant_applied_idx
  ON sync_operations(tenant_id, applied_at);

CREATE TABLE IF NOT EXISTS bakry_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO bakry_schema_migrations(version)
VALUES ('2026_11_multitenant_licensing_v1')
ON CONFLICT (version) DO NOTHING;

COMMIT;


-- POST-MIGRATION VERIFICATION (run after the transaction succeeds)
SELECT
  to_regclass('public.app_records') IS NOT NULL AS app_records_exists,
  to_regclass('public.sync_operations') IS NOT NULL AS sync_operations_exists,
  to_regclass('public.tenants') IS NOT NULL AS tenants_exists,
  to_regclass('public.tenant_users') IS NOT NULL AS tenant_users_exists,
  to_regclass('public.tenant_subscriptions') IS NOT NULL AS tenant_subscriptions_exists,
  to_regclass('public.activation_codes') IS NOT NULL AS activation_codes_exists,
  to_regclass('public.license_audit_events') IS NOT NULL AS license_audit_events_exists,
  to_regclass('public.tenant_app_settings') IS NOT NULL AS tenant_app_settings_exists,
  to_regclass('public.bakry_schema_migrations') IS NOT NULL AS migrations_table_exists;

-- Expected migration marker:
SELECT version, applied_at
FROM public.bakry_schema_migrations
WHERE version = '2026_11_multitenant_licensing_v1';

-- Expected: zero rows at this preparation stage unless the database already
-- contained data. Do NOT infer that an empty result means JSON restore occurred.
SELECT
  (SELECT count(*) FROM public.app_records) AS app_records_count,
  (SELECT count(*) FROM public.sync_operations) AS sync_operations_count,
  (SELECT count(*) FROM public.tenants) AS tenants_count;
