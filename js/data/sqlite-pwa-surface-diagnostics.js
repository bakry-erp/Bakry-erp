/* Stage 3H: identify Chrome-tab vs installed-PWA runtime surfaces. No database access. */
(() => {
  'use strict';

  const STORAGE_KEY = 'bakry_erp_stage3h_surface_checks_v1';
  const isStandalone = () => {
    let mediaStandalone = false;
    try { mediaStandalone = Boolean(window.matchMedia?.('(display-mode: standalone)').matches); } catch (_) {}
    return mediaStandalone || navigator.standalone === true;
  };

  function currentSurface() {
    const standalone = isStandalone();
    const params = new URLSearchParams(window.location.search);
    const ua = String(navigator.userAgent || '');
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    return Object.freeze({
      surface: standalone ? 'pwa' : 'browser',
      surfaceLabel: standalone ? 'التطبيق المثبت (PWA)' : 'المتصفح',
      standalone,
      platform: isAndroid ? 'Android' : isIOS ? 'iOS' : 'other',
      userAgent: ua.slice(0, 240),
      hrefHasPwaHint: params.get('bakry_surface') === 'pwa',
      secureContext: globalThis.isSecureContext === true,
      dedicatedWorker: typeof Worker === 'function',
      opfsApi: typeof navigator.storage?.getDirectory === 'function',
      webLocks: typeof navigator.locks?.request === 'function',
      serviceWorkerController: Boolean(navigator.serviceWorker?.controller),
      viewport: { width: Number(window.innerWidth || 0), height: Number(window.innerHeight || 0) },
      capturedAt: new Date().toISOString(),
      businessDataTouched: false,
      sqliteOpened: false
    });
  }

  function readSaved() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return value && typeof value === 'object' ? value : {};
    } catch (_) { return {}; }
  }

  async function recordCurrentSurface() {
    const current = currentSurface();
    let persistentStorage = null;
    let storageEstimate = null;
    try { persistentStorage = await navigator.storage?.persisted?.() ?? null; } catch (_) {}
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (estimate) storageEstimate = { usage: Number.isFinite(estimate.usage) ? estimate.usage : null, quota: Number.isFinite(estimate.quota) ? estimate.quota : null };
    } catch (_) {}
    const captured = Object.freeze({ ...current, persistentStorage, storageEstimate, online: navigator.onLine !== false });
    const saved = readSaved();
    saved[captured.surface] = captured;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); }
    catch (error) {
      const wrapped = new Error(`تعذر حفظ سجل مقارنة بيئة التشغيل محليًا: ${error?.message || error}`);
      wrapped.name = 'StorageError';
      throw wrapped;
    }
    return Object.freeze({ current: captured, saved: Object.freeze({ ...saved }) });
  }

  function clearSavedSurfaces() {
    try { localStorage.removeItem(STORAGE_KEY); return true; }
    catch (_) { return false; }
  }

  window.BakrySQLitePwaSurfaceDiagnostics = Object.freeze({
    key: STORAGE_KEY,
    currentSurface,
    readSaved,
    recordCurrentSurface,
    clearSavedSurfaces
  });
})();
