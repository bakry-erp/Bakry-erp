-- Bakry ERP V9.3.25
-- Registers one primary (local + cloud) device and additional cloud-only devices
-- per tenant. Safe to apply more than once. This migration does not alter or delete
-- existing tenant business data, users, subscriptions, sessions, or backups.

BEGIN;

ALTER TABLE public.tenant_refresh_sessions
  ADD COLUMN IF NOT EXISTS device_id UUID;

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

CREATE UNIQUE INDEX IF NOT EXISTS tenant_devices_one_primary_idx
  ON public.tenant_devices(tenant_id)
  WHERE device_mode = 'primary' AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS tenant_devices_user_idx
  ON public.tenant_devices(tenant_id, user_id, last_seen_at DESC);

COMMIT;
