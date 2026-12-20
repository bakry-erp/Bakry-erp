/* Per-tenant browser preferences. Never fall back from a tenant partition to
   unscoped legacy keys: those keys may belong to a different showroom. */
(() => {
  'use strict';

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  function activeTenantId() {
    const dbName = String(window.MotoDB?.dbName || window.MotoDB?.db?.name || '');
    const match = /_tenant_([0-9a-f]{32})$/i.exec(dbName);
    if (match) {
      const compact = match[1].toLowerCase();
      const id = `${compact.slice(0,8)}-${compact.slice(8,12)}-${compact.slice(12,16)}-${compact.slice(16,20)}-${compact.slice(20)}`;
      return UUID_RE.test(id) ? id : null;
    }
    const cloudId = String(window.CloudSync?.tenant?.id || '').trim().toLowerCase();
    return UUID_RE.test(cloudId) ? cloudId : null;
  }

  function isTenantPartition() {
    return Boolean(activeTenantId());
  }

  function storageKey(key) {
    const tenantId = activeTenantId();
    return tenantId ? `bakry_tenant_${tenantId.replace(/-/g, '')}_${String(key)}` : String(key);
  }

  function get(key, fallback = null) {
    try {
      const value = localStorage.getItem(storageKey(key));
      return value === null ? fallback : value;
    } catch (_) { return fallback; }
  }

  function set(key, value) {
    try { localStorage.setItem(storageKey(key), String(value)); return true; }
    catch (_) { return false; }
  }

  function remove(key) {
    try { localStorage.removeItem(storageKey(key)); return true; }
    catch (_) { return false; }
  }

  window.BakryTenantStorage = Object.freeze({
    activeTenantId,
    isTenantPartition,
    storageKey,
    get,
    set,
    remove
  });
})();
