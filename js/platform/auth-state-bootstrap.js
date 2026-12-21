// Decide before first paint whether an existing session is being restored.
// A local tab is authenticated only by the shared, timestamped local session record.
(function () {
  try {
    const root = document.documentElement;
    const validRoles = ['admin', 'sales', 'accounting', 'viewer'];
    const runtimePolicy = globalThis.window?.BakryRuntimePolicy || globalThis.BakryRuntimePolicy;
    const localOnly = runtimePolicy?.isLocalOnly?.() === true;
    const cloudToken = localOnly ? '' : (sessionStorage.getItem('bakry_tenant_token') || '');
    const sharedTenant = localStorage.getItem('bakry_cloud_session_tenant_id') || '';
    const sharedActivity = Number(localStorage.getItem('bakry_cloud_last_activity_v1')) || 0;
    const sharedCloudSession = !localOnly && /^[0-9a-f-]{36}$/i.test(sharedTenant)
      && sharedActivity > 0 && (Date.now() - sharedActivity) < 60 * 60 * 1000;
    const localRole = sessionStorage.getItem('motomax_session') || '';
    let sharedLocalRole = '';
    if (localOnly || (!cloudToken && (localStorage.getItem('bakry_login_mode') || 'local') !== 'cloud')) {
      try {
        const sharedLocal = JSON.parse(localStorage.getItem('bakry_local_shared_session_v1') || 'null');
        const lastActivityAt = Number(sharedLocal?.lastActivityAt || sharedLocal?.updatedAt || 0);
        const active = validRoles.includes(sharedLocal?.role) && lastActivityAt > 0
          && lastActivityAt <= Date.now() + 5 * 60 * 1000
          && (Date.now() - lastActivityAt) < 60 * 60 * 1000;
        if (active) sharedLocalRole = sharedLocal.role;
        else if (sharedLocal) {
          localStorage.removeItem('bakry_local_shared_session_v1');
          sessionStorage.removeItem('motomax_session');
        }
      } catch (_) {
        try { localStorage.removeItem('bakry_local_shared_session_v1'); sessionStorage.removeItem('motomax_session'); } catch (_) {}
      }
    }
    // Never let a stale per-tab sessionStorage value resurrect a local session.
    const hasRestorableSession = localOnly
      ? Boolean(sharedLocalRole)
      : Boolean(cloudToken || sharedCloudSession || validRoles.includes(localRole) || validRoles.includes(sharedLocalRole));
    if (hasRestorableSession) {
      root.classList.add('bakry-auth-pending');
      root.setAttribute('data-auth-restore', 'pending');
      // SQLite owner handoff can take up to 25s; leave room for OPFS startup and one retry.
      globalThis.window?.setTimeout?.(() => {
        if (root.classList.contains('bakry-auth-pending') && !root.classList.contains('bakry-authenticated')) {
          root.classList.remove('bakry-auth-pending');
          root.removeAttribute('data-auth-restore');
          const overlay = document.getElementById('login-overlay');
          if (overlay) overlay.style.display = 'flex';
          const hint = document.getElementById('login-hint');
          if (hint) {
            hint.style.display = 'block';
            hint.textContent = 'تأخر الاتصال بمحرك SQLite أثناء استعادة الجلسة. لم يتم إنهاء الجلسة أو حذف أي بيانات أو تغيير الاشتراك. استخدم إعادة المحاولة.';
          }
        }
      }, 80000);
    }
  } catch (_) {}
})();
