/* Bakry ERP V9.4.21 R6.5 HF65 — Local-only shared session with a one-hour idle timeout. */
(() => {
  'use strict';
  const KEY = 'bakry_local_shared_session_v1';
  const ROLES = new Set(['admin', 'sales', 'accounting', 'viewer']);
  const VERSION = 2;
  const IDLE_TIMEOUT_MS = 60 * 60 * 1000;
  const ACTIVITY_WRITE_THROTTLE_MS = 3000;
  let started = false;
  let lastLocalActivityWrite = 0;
  let idleTimer = null;

  function isLocalMode() {
    const mode = String(localStorage.getItem('bakry_login_mode') || 'local').toLowerCase();
    return mode !== 'cloud' && !window.CloudSync?.isActive?.();
  }

  function parseRecord(raw) {
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      const role = String(data?.role || '');
      const lastActivityAt = Number(data?.lastActivityAt || data?.updatedAt || 0);
      if (!ROLES.has(role) || !Number.isFinite(lastActivityAt) || lastActivityAt <= 0) return null;
      if (lastActivityAt > Date.now() + 5 * 60 * 1000) return null;
      if (Date.now() - lastActivityAt >= IDLE_TIMEOUT_MS) return null;
      return {
        version: VERSION,
        role,
        createdAt: Number(data.createdAt) > 0 ? Number(data.createdAt) : lastActivityAt,
        lastActivityAt,
        updatedAt: lastActivityAt,
        mode: 'local'
      };
    } catch (_) { return null; }
  }

  function readRecord() {
    if (!isLocalMode()) return null;
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const record = parseRecord(raw);
      if (!record) {
        localStorage.removeItem(KEY);
        try { sessionStorage.removeItem('motomax_session'); } catch (_) {}
        return null;
      }
      // Migrate the previous {role, updatedAt} representation without extending its lifetime.
      try {
        const old = JSON.parse(raw);
        if (old?.version !== VERSION || !Number(old?.lastActivityAt)) localStorage.setItem(KEY, JSON.stringify(record));
      } catch (_) {}
      return record;
    } catch (_) { return null; }
  }

  function read() {
    return readRecord()?.role || '';
  }

  function persist(record) {
    try {
      localStorage.setItem(KEY, JSON.stringify(record));
      try { sessionStorage.setItem('motomax_session', record.role); } catch (_) {}
      return true;
    } catch (error) {
      console.warn('تعذر حفظ جلسة الدخول المحلي المشتركة:', error?.message || error);
      return false;
    }
  }

  // Used only after a successful password check. This is the only operation that starts a new hour.
  function begin(role) {
    if (!isLocalMode() || !ROLES.has(String(role || ''))) return false;
    const now = Date.now();
    lastLocalActivityWrite = now;
    return persist({ version: VERSION, role: String(role), createdAt: now, lastActivityAt: now, updatedAt: now, mode: 'local' });
  }

  // Role changes and session restoration must never renew the idle deadline.
  function write(role) {
    if (!isLocalMode() || !ROLES.has(String(role || ''))) return false;
    const previous = readRecord();
    if (!previous) return false;
    return persist({ ...previous, version: VERSION, role: String(role), updatedAt: previous.lastActivityAt, mode: 'local' });
  }

  function showLogin(message) {
    const root = document.documentElement;
    root.classList.remove('bakry-authenticated', 'bakry-auth-pending');
    root.removeAttribute('data-auth-restore');
    document.getElementById('app-wrapper')?.setAttribute('aria-hidden', 'true');
    const overlay = document.getElementById('login-overlay');
    if (overlay) overlay.style.display = 'flex';
    if (message) {
      const hint = document.getElementById('login-hint');
      if (hint) { hint.style.display = 'block'; hint.textContent = message; }
    }
  }

  function clear() {
    try { localStorage.removeItem(KEY); } catch (_) {}
    try { sessionStorage.removeItem('motomax_session'); } catch (_) {}
  }

  function expireForIdle() {
    clear();
    showLogin('انتهت جلسة الدخول بسبب عدم استخدام البرنامج لمدة ساعة كاملة. سجّل الدخول مرة أخرى؛ بياناتك واشتراكك وتراخيصك لم تتغير.');
  }

  function checkIdle() {
    if (!isLocalMode()) return true;
    const record = readRecord();
    if (record) return true;
    try { sessionStorage.removeItem('motomax_session'); } catch (_) {}
    if (document.documentElement.classList.contains('bakry-authenticated') || document.documentElement.classList.contains('bakry-auth-pending')) {
      expireForIdle();
    }
    return false;
  }

  function markActivity() {
    if (!isLocalMode() || document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastLocalActivityWrite < ACTIVITY_WRITE_THROTTLE_MS) return;
    const previous = readRecord();
    if (!previous) {
      try { sessionStorage.removeItem('motomax_session'); } catch (_) {}
      return;
    }
    lastLocalActivityWrite = now;
    persist({ ...previous, lastActivityAt: now, updatedAt: now });
  }

  function applySharedRecord(raw) {
    if (!isLocalMode()) return;
    if (!raw) {
      try { sessionStorage.removeItem('motomax_session'); } catch (_) {}
      showLogin('تم إنهاء جلسة الدخول من تبويب آخر. يمكنك تسجيل الدخول مرة أخرى؛ لم يتم حذف أي بيانات.');
      return;
    }
    const record = parseRecord(raw);
    if (!record) { expireForIdle(); return; }
    try { sessionStorage.setItem('motomax_session', record.role); } catch (_) {}
    if (typeof currentRole !== 'undefined' && currentRole !== record.role) {
      currentRole = record.role;
      window.App?.switchUserRole?.(record.role, true);
    }
  }

  function start() {
    if (started) return;
    started = true;
    window.addEventListener('storage', event => {
      if (event.key === KEY) applySharedRecord(event.newValue);
    });
    const activityEvents = ['pointerdown', 'pointermove', 'mousemove', 'keydown', 'touchstart', 'wheel', 'click', 'input'];
    activityEvents.forEach(type => window.addEventListener(type, markActivity, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkIdle();
    });
    window.addEventListener('focus', checkIdle);
    window.addEventListener('pageshow', checkIdle);
    idleTimer = window.setInterval(checkIdle, 10000);
  }

  window.BakryLocalSession = Object.freeze({
    key: KEY,
    idleTimeoutMs: IDLE_TIMEOUT_MS,
    read,
    write,
    begin,
    clear,
    start,
    checkIdle
  });
  start();
})();
