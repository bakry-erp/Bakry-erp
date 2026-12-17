/* Shared API destination policy. Endpoints are internal configuration, never user-editable form fields. */
(() => {
  'use strict';
  const PRIMARY_API_BASE = 'https://bakry-erp-api.cinajone222.workers.dev';
  const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

  function normalizeBase(value) {
    let url;
    try { url = new URL(String(value || '').trim()); }
    catch { return PRIMARY_API_BASE; }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return PRIMARY_API_BASE;
    url.hash = '';
    url.search = '';
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/api$/i, '');
    return url.origin + (url.pathname === '/' ? '' : url.pathname);
  }

  function resolveStorageKey(key) {
    let saved = '';
    try { saved = localStorage.getItem(key) || ''; } catch (_) {}
    if (!saved || /example\.com/i.test(saved)) return PRIMARY_API_BASE;
    const normalized = normalizeBase(saved);
    let hostname = '';
    try { hostname = new URL(normalized).hostname; } catch (_) {}
    // Production traffic must use the single Cloudflare Worker endpoint. Only
    // explicit local development hosts may override it. In particular, saved
    // Render URLs and obsolete Worker hosts are migrated away, never contacted.
    if (!LOCAL_HOSTS.has(hostname) && normalized !== PRIMARY_API_BASE) {
      try { localStorage.setItem(key, PRIMARY_API_BASE); } catch (_) {}
      return PRIMARY_API_BASE;
    }
    return normalized;
  }

  window.BakryApiConfig = Object.freeze({
    primaryBase: PRIMARY_API_BASE,
    getTenantApiBase() { return resolveStorageKey('bakry_api_base_url'); },
    getOwnerApiBase() { return resolveStorageKey('bakry_owner_api_base'); },
    normalizeBase
  });
})();
