-- Bakry ERP V9.3.41 — explicit auth/session schema preparation.
-- This replaces request-time CREATE/ALTER/UPDATE operations in the API.
-- IMPORTANT: Review and take a Neon backup before running. This file is NOT
-- executed by the application or by this release. Apply only after inspecting
-- /api/health and confirming the exact missing objects.
--
-- Safety:
--   * Additive and repeatable.
--   * Does not delete tenants, users, subscriptions, sessions, devices,
--     business records, sync operations, or R2 backups.
--   * Does not demote or otherwise rewrite device modes.
--   * Only backfills last_activity_at for rows where the column is newly added
--     or currently NULL, using existing activity/creation timestamps.

BEGIN;

DO $$
DECLARE
  missing_base TEXT[];
BEGIN
  SELECT array_agg(required.table_name ORDER BY required.table_name)
    INTO missing_base
  FROM (VALUES ('tenants'), ('tenant_users'), ('bakry_schema_migrations')) AS required(table_name)
  WHERE to_regclass(format('public.%I', required.table_name)) IS NULL;

  IF COALESCE(array_length(missing_base, 1), 0) > 0 THEN
    RAISE EXCEPTION 'Required Bakry ERP base tables are missing: %',
      array_to_string(missing_base, ', ');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.tenant_data_state (
  tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  generation BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tenant_data_state
  ADD COLUMN IF NOT EXISTS generation BIGINT NOT NULL DEFAULT 1;
ALTER TABLE public.tenant_data_state
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.tenant_refresh_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.tenant_users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  device_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ,
  last_activity_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
ALTER TABLE public.tenant_refresh_sessions
  ADD COLUMN IF NOT EXISTS device_id UUID;
ALTER TABLE public.tenant_refresh_sessions
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ;
ALTER TABLE public.tenant_refresh_sessions
  ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;
ALTER TABLE public.tenant_refresh_sessions
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

UPDATE public.tenant_refresh_sessions
SET last_activity_at = COALESCE(last_activity_at, last_used_at, created_at, now())
WHERE last_activity_at IS NULL;

ALTER TABLE public.tenant_refresh_sessions
  ALTER COLUMN last_activity_at SET DEFAULT now();
ALTER TABLE public.tenant_refresh_sessions
  ALTER COLUMN last_activity_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS tenant_refresh_sessions_user_idx
  ON public.tenant_refresh_sessions(user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS tenant_refresh_sessions_device_idx
  ON public.tenant_refresh_sessions(tenant_id, device_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.tenant_devices (
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  device_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES public.tenant_users(id) ON DELETE CASCADE,
  device_label TEXT NOT NULL DEFAULT 'Bakry device',
  device_mode TEXT NOT NULL DEFAULT 'cloud_only'
    CHECK (device_mode IN ('primary', 'cloud_only')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  PRIMARY KEY (tenant_id, device_id)
);
ALTER TABLE public.tenant_devices
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.tenant_users(id) ON DELETE CASCADE;
ALTER TABLE public.tenant_devices
  ADD COLUMN IF NOT EXISTS device_label TEXT NOT NULL DEFAULT 'Bakry device';
ALTER TABLE public.tenant_devices
  ADD COLUMN IF NOT EXISTS device_mode TEXT NOT NULL DEFAULT 'cloud_only';
ALTER TABLE public.tenant_devices
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.tenant_devices
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.tenant_devices
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS tenant_devices_one_primary_idx
  ON public.tenant_devices(tenant_id)
  WHERE device_mode = 'primary' AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS tenant_devices_user_idx
  ON public.tenant_devices(tenant_id, user_id, last_seen_at DESC);

INSERT INTO public.bakry_schema_migrations(version)
VALUES ('2026_12_03_v9_3_41_auth_schema_finalize')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- Post-migration verification (read-only):
SELECT
  to_regclass('public.tenant_data_state') IS NOT NULL AS tenant_data_state_exists,
  to_regclass('public.tenant_refresh_sessions') IS NOT NULL AS tenant_refresh_sessions_exists,
  to_regclass('public.tenant_devices') IS NOT NULL AS tenant_devices_exists,
  to_regclass('public.tenant_refresh_sessions_user_idx') IS NOT NULL AS refresh_user_index_exists,
  to_regclass('public.tenant_refresh_sessions_device_idx') IS NOT NULL AS refresh_device_index_exists,
  to_regclass('public.tenant_devices_one_primary_idx') IS NOT NULL AS device_primary_index_exists,
  to_regclass('public.tenant_devices_user_idx') IS NOT NULL AS device_user_index_exists;
