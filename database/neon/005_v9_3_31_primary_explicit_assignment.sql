-- Bakry ERP V9.3.31 — make Primary assignment explicit.
-- Review and run only with the user's explicit approval.
-- Existing Primary rows created by the old automatic Desktop/Admin rule have
-- no tenant_primary_device_changed audit event. Explicitly claimed devices do.
-- This migration demotes only unaudited Primary device metadata to cloud_only;
-- it does not delete devices, sessions, users, business records, or outbox data.

BEGIN;

DO $$
DECLARE
  tenant_row RECORD;
BEGIN
  -- Use the same per-tenant advisory lock as the API transfer route.
  FOR tenant_row IN
    SELECT DISTINCT tenant_id
    FROM public.tenant_devices
    WHERE device_mode = 'primary' AND revoked_at IS NULL
    ORDER BY tenant_id
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtextextended('bakry-primary-device:' || tenant_row.tenant_id::text, 0)
    );
  END LOOP;
END $$;

UPDATE public.tenant_devices AS device
SET device_mode = 'cloud_only'
WHERE device.device_mode = 'primary'
  AND device.revoked_at IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.license_audit_events AS audit
    WHERE audit.tenant_id = device.tenant_id
      AND audit.action = 'tenant_primary_device_changed'
      AND audit.details->>'deviceId' = device.device_id::text
  );

COMMIT;
