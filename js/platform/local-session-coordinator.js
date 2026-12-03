/* Bakry ERP V9.3.46 — Same-origin local session continuity across tabs. */
(() => {
  'use strict';
  const KEY = 'bakry_local_shared_session_v1';
  const ROLES = new Set(['admin', 'sales', 'accounting', 'viewer']);

  function isLocalMode() {
    const mode = String(localStorage.getItem('bakry_login_mode') || 'local').toLowerCase();
    return mode !== 'cloud' && !window.CloudSync?.isActive?.();
  }

  function read() {
    if (!isLocalMode()) return '';
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return '';
      const data = JSON.parse(raw);
      return ROLES.has(data?.role) ? data.role : '';
    } catch (_) { return ''; }
  }

  function write(role) {
    if (!isLocalMode() || !ROLES.has(String(role || ''))) return false;
    const value = { role: String(role), updatedAt: Date.now(), mode: 'local' };
    try {
      localStorage.setItem(KEY, JSON.stringify(value));
      sessionStorage.setItem('motomax_session', value.role);
      return true;
    } catch (error) {
      console.warn('تعذر مشاركة جلسة الدخول المحلي بين التبويبات:', error?.message || error);
      return false;
    }
  }

  function clear() {
    try { localStorage.removeItem(KEY); } catch (_) {}
    try { sessionStorage.removeItem('motomax_session'); } catch (_) {}
  }

  function start() {
    window.addEventListener('storage', event => {
      if (event.key !== KEY || !isLocalMode()) return;
      if (!event.newValue) {
        sessionStorage.removeItem('motomax_session');
        if (!window.CloudSync?.isActive?.() && document.documentElement.classList.contains('bakry-authenticated')) {
          document.documentElement.classList.remove('bakry-authenticated', 'bakry-auth-pending');
          document.getElementById('app-wrapper')?.setAttribute('aria-hidden', 'true');
          const overlay = document.getElementById('login-overlay');
          if (overlay) overlay.style.display = 'flex';
        }
        return;
      }
      try {
        const data = JSON.parse(event.newValue);
        if (!ROLES.has(data?.role)) return;
        sessionStorage.setItem('motomax_session', data.role);
        if (typeof currentRole !== 'undefined' && currentRole !== data.role) {
          currentRole = data.role;
          window.App?.switchUserRole?.(data.role, true);
        }
      } catch (_) {}
    });
  }

  window.BakryLocalSession = Object.freeze({ key: KEY, read, write, clear, start });
  start();
})();
