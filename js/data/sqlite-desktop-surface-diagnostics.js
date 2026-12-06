/* Stage 3I: non-mutating diagnostics for a real desktop browser environment. */
(() => {
  'use strict';

  const STORAGE_KEY = 'bakry_erp_stage3i_desktop_surface_v1';

  function safeMatchMedia(query) {
    try { return Boolean(window.matchMedia?.(query).matches); } catch (_) { return false; }
  }

  async function readPlatformHints() {
    const uaData = navigator.userAgentData;
    if (!uaData) return null;
    const base = {
      platform: String(uaData.platform || ''),
      mobile: typeof uaData.mobile === 'boolean' ? uaData.mobile : null,
      brands: Array.isArray(uaData.brands) ? uaData.brands.map(item => ({ brand: String(item.brand || ''), version: String(item.version || '') })) : []
    };
    if (typeof uaData.getHighEntropyValues !== 'function') return base;
    try {
      const high = await uaData.getHighEntropyValues(['architecture', 'bitness', 'platformVersion', 'uaFullVersion']);
      return {
        ...base,
        architecture: String(high.architecture || ''),
        bitness: String(high.bitness || ''),
        platformVersion: String(high.platformVersion || ''),
        uaFullVersion: String(high.uaFullVersion || '')
      };
    } catch (_) { return base; }
  }

  function readSaved() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      return value && typeof value === 'object' ? value : null;
    } catch (_) { return null; }
  }

  async function recordCurrentSurface() {
    const platformHints = await readPlatformHints();
    const screenWidth = Number(window.screen?.width || 0);
    const screenHeight = Number(window.screen?.height || 0);
    const viewportWidth = Number(window.innerWidth || 0);
    const pointerFine = safeMatchMedia('(pointer: fine)');
    const hoverAvailable = safeMatchMedia('(hover: hover)');
    const touchPoints = Number(navigator.maxTouchPoints || 0);
    const platformText = String(platformHints?.platform || navigator.platform || 'unknown');
    const desktopPlatformHint = /windows|mac|linux|chrome ?os/i.test(platformText);
    const likelyDesktop = platformHints?.mobile === false && Math.max(screenWidth, viewportWidth) >= 1024 && pointerFine;
    const possibleDesktop = likelyDesktop || (platformHints?.mobile !== true && desktopPlatformHint && Math.max(screenWidth, viewportWidth) >= 1024 && (pointerFine || hoverAvailable));

    let persistentStorage = null;
    let storageEstimate = null;
    try { persistentStorage = await navigator.storage?.persisted?.() ?? null; } catch (_) {}
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (estimate) storageEstimate = {
        usage: Number.isFinite(estimate.usage) ? estimate.usage : null,
        quota: Number.isFinite(estimate.quota) ? estimate.quota : null
      };
    } catch (_) {}

    const report = Object.freeze({
      release: window.BakryAppRelease?.version || 'V9.3.82',
      phase: 'Stage 3I — Real desktop browser compatibility',
      capturedAt: new Date().toISOString(),
      classification: likelyDesktop ? 'likely-desktop' : possibleDesktop ? 'possible-desktop' : platformHints?.mobile === true ? 'mobile-or-tablet' : 'unknown',
      classificationNote: 'تصنيف إرشادي من إشارات المتصفح والشاشة؛ ليس إثباتًا عتاديًا لهوية الجهاز.',
      platform: platformText,
      userAgent: String(navigator.userAgent || '').slice(0, 360),
      userAgentData: platformHints,
      screen: { width: screenWidth, height: screenHeight, availWidth: Number(window.screen?.availWidth || 0), availHeight: Number(window.screen?.availHeight || 0), devicePixelRatio: Number(window.devicePixelRatio || 1) },
      viewport: { width: viewportWidth, height: Number(window.innerHeight || 0) },
      input: { pointerFine, hoverAvailable, maxTouchPoints: touchPoints },
      hardware: {
        logicalCores: Number.isFinite(navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : null,
        deviceMemoryGB: Number.isFinite(navigator.deviceMemory) ? navigator.deviceMemory : null
      },
      capabilities: {
        secureContext: globalThis.isSecureContext === true,
        webAssembly: typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function',
        dedicatedWorker: typeof Worker === 'function',
        opfs: typeof navigator.storage?.getDirectory === 'function',
        webLocks: typeof navigator.locks?.request === 'function',
        serviceWorker: 'serviceWorker' in navigator,
        serviceWorkerController: Boolean(navigator.serviceWorker?.controller),
        persistentStorage
      },
      storageEstimate,
      online: navigator.onLine !== false,
      businessDataTouched: false,
      sqliteOpened: false,
      liveWritesEnabled: false
    });

    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(report)); }
    catch (error) {
      const wrapped = new Error(`تعذر حفظ تقرير بيئة الكمبيوتر محليًا: ${error?.message || error}`);
      wrapped.name = 'StorageError';
      throw wrapped;
    }
    return report;
  }

  window.BakrySQLiteDesktopSurfaceDiagnostics = Object.freeze({
    key: STORAGE_KEY,
    readSaved,
    recordCurrentSurface
  });
})();
