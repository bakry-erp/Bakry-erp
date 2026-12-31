/* Bakry ERP runtime policy — V9.4.21 R6.5 HF65.
 * The current project phase is local-only. Cloud code remains isolated for a future
 * explicitly authorized phase, but no startup, login, backup, or data operation may
 * silently restore or contact a cloud session in this build.
 */
(() => {
  'use strict';
  const DESKTOP_LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
  const isNativeDesktopOrigin = location.protocol === 'http:' && DESKTOP_LOOPBACK_HOSTS.includes(location.hostname) && location.port === '18080';
  if (isNativeDesktopOrigin) {
    try { Object.defineProperty(window, '__BAKRY_LOCAL_DESKTOP__', { value: true, configurable: false, enumerable: false }); } catch (_) {}
  }
  const MODE = 'local-only';
  const root = document.documentElement;
  if (root) root.dataset.bakryRuntimeMode = MODE;

  function isLocalOnly() { return MODE === 'local-only'; }
  function enforceLocalMode() {
    try { localStorage.setItem('bakry_login_mode', 'local'); } catch (_) {}
    // Remove only stale session credentials/restore markers; business data and
    // tenant partitions are intentionally untouched.
    try { sessionStorage.removeItem('bakry_tenant_token'); } catch (_) {}
    try { sessionStorage.removeItem('bakry_cloud_restore_retry_required'); } catch (_) {}
    return true;
  }

  const api = Object.freeze({ mode: MODE, isLocalOnly, enforceLocalMode });
  Object.defineProperty(window, 'BakryRuntimePolicy', {
    configurable: false, enumerable: true, writable: false, value: api
  });

  // Final safety boundary: this app release is local-only. Permit same-origin
  // application assets (Manifest, Service Worker, local modules and JSON), but
  // reject any API endpoint or cross-origin fetch even if a legacy caller misses
  // its own CloudSync guard. Dedicated Workers and the Service Worker have their
  // own fetch scope and use same-origin asset URLs only.
  const nativeFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  if (nativeFetch && !window.__bakryLocalFetchGuardInstalled) {
    Object.defineProperty(window, '__bakryLocalFetchGuardInstalled', { value: true, configurable: false });
    window.fetch = function(input, init) {
      let requestUrl = '';
      try {
        const raw = typeof input === 'string' ? input : (input && input.url) || String(input);
        const url = new URL(raw, window.location.href);
        requestUrl = url.href;
        const isSameOrigin = url.origin === window.location.origin;
        const isApiRoute = /^\/api(?:\/|$)/i.test(url.pathname);
        const isLoopbackHost = DESKTOP_LOOPBACK_HOSTS.includes(url.hostname) && url.port === '18080';
        const isAuthenticatedLocalDesktop = isSameOrigin && isLoopbackHost && window.__BAKRY_LOCAL_DESKTOP__ === true;
        const isLocalSqliteApi = isAuthenticatedLocalDesktop && /^\/api\/local-sqlite(?:\/|$)/i.test(url.pathname);
        // Bakry AI uses a separate, token-protected loopback proxy. Permit only
        // this exact local namespace; arbitrary /api routes and all remote URLs
        // remain blocked in local-only mode.
        const isLocalAiApi = isAuthenticatedLocalDesktop && /^\/api\/local-ai(?:\/|$)/i.test(url.pathname);
        if (!isSameOrigin || (isApiRoute && !(isLocalSqliteApi || isLocalAiApi))) {
          return Promise.reject(new TypeError(`Bakry ERP local-only mode blocked network request: ${url.origin === window.location.origin ? url.pathname : url.origin}`));
        }
      } catch (error) {
        return Promise.reject(error instanceof TypeError ? error : new TypeError('Bakry ERP blocked an unrecognized network request in local-only mode.'));
      }
      return nativeFetch(input, init);
    };
  }

  enforceLocalMode();

  // Cloud login is intentionally unavailable while this project is in its local-only phase.
  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('login-mode-select');
    if (select) {
      const cloudOption = select.querySelector('option[value="cloud"]');
      if (cloudOption) { cloudOption.disabled = true; cloudOption.hidden = true; }
      select.value = 'local';
    }
    const cloudFields = document.getElementById('login-cloud-fields');
    if (cloudFields) cloudFields.hidden = true;
    const cloudCreate = document.getElementById('login-cloud-create-btn');
    if (cloudCreate) cloudCreate.hidden = true;
  }, { once: true });
})();
