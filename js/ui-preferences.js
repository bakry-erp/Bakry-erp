/* Bakry ERP — per-surface visual preferences.
   Browser/PWA detection and viewport rules live in js/platform/*.js. */
(function (global) {
  'use strict';

  const root = global.document.documentElement;
  const validThemes = ['light', 'dark', 'bluegold'];
  const validLayouts = ['auto', 'mobile', 'desktop'];
  const platformManager = global.BakryPlatformManager || null;

  function legacyDetectStandalone() {
    const sessionMarkerKey = 'bakry_pwa_surface_session_v1';
    try {
      const displayModes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
      const displayModeMatch = displayModes.some(mode => global.matchMedia && global.matchMedia(`(display-mode: ${mode})`).matches);
      const referrer = String(global.document.referrer || '');
      const androidApp = referrer.startsWith('android-app://');
      const iosStandalone = global.navigator.standalone === true;
      const params = new URLSearchParams(global.location.search || '');
      const launchMarker = params.get('bakry_surface') === 'pwa';
      if (launchMarker) {
        try { global.sessionStorage.setItem(sessionMarkerKey, '1'); } catch (_) {}
        params.delete('bakry_surface');
        const query = params.toString();
        const cleanUrl = `${global.location.pathname || '/'}${query ? `?${query}` : ''}${global.location.hash || ''}`;
        try { global.history.replaceState(global.history.state, '', cleanUrl); } catch (_) {}
      }
      let sessionMarker = false;
      try { sessionMarker = global.sessionStorage.getItem(sessionMarkerKey) === '1'; } catch (_) {}
      return iosStandalone || displayModeMatch || androidApp || launchMarker || sessionMarker;
    } catch (_) { return false; }
  }

  // Detect the runtime surface before loading CSS; PWA state never comes from the
  // browser's saved layout preference.
  const fallbackStandalone = platformManager ? false : legacyDetectStandalone();
  const context = platformManager
    ? platformManager.detect()
    : { surface: fallbackStandalone ? 'pwa' : 'browser', installed: fallbackStandalone, reason: 'legacy-fallback' };
  const isStandalone = context.surface === 'pwa';
  const surface = isStandalone ? 'pwa' : 'browser';
  const storageKey = `bakry_ui_preferences_v1_${surface}`;

  const readObject = (key) => {
    try { const value = global.localStorage.getItem(key); return value ? JSON.parse(value) : null; }
    catch (_) { return null; }
  };
  const legacyBranding = readObject('motomax_branding') || {};
  const saved = readObject(storageKey) || {};
  const state = {
    theme: validThemes.includes(saved.theme)
      ? saved.theme
      : (validThemes.includes(legacyBranding.theme) ? legacyBranding.theme : 'light'),
    layout: isStandalone ? 'mobile' : (validLayouts.includes(saved.layout) ? saved.layout : 'auto')
  };
  context.layout = state.layout;

  const persist = () => {
    try { global.localStorage.setItem(storageKey, JSON.stringify(state)); } catch (_) {}
  };

  function applyViewport() {
    if (platformManager) {
      platformManager.apply(context, state.layout);
      return;
    }
    const meta = global.document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    if (isStandalone) {
      const screenWidth = Number(global.screen && global.screen.width) || 393;
      const width = Math.min(430, Math.max(320, Math.round(screenWidth)));
      meta.setAttribute('content', `width=${width}, initial-scale=1, minimum-scale=0.75, maximum-scale=3, viewport-fit=cover`);
      return;
    }
    const mobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(global.navigator.userAgent || '') ||
      (global.screen && Number(global.screen.width) > 0 && Number(global.screen.width) <= 700);
    if (state.layout === 'desktop' && mobileDevice) {
      const screenWidth = Number(global.screen && global.screen.width) || 393;
      const scale = Math.max(0.30, Math.min(1, screenWidth / 1100));
      meta.setAttribute('content', `width=1100, initial-scale=${scale.toFixed(3)}, minimum-scale=0.25, maximum-scale=3, viewport-fit=cover`);
    } else {
      meta.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
    }
  }

  function apply() {
    if (platformManager) platformManager.apply(context, state.layout);
    else {
      root.setAttribute('data-bakry-surface', surface);
      root.setAttribute('data-layout-mode', state.layout);
      root.setAttribute('data-theme', state.theme);
      applyViewport();
    }
    root.setAttribute('data-theme', state.theme);
  }

  function get() { return { theme: state.theme, layout: state.layout, surface, reason: context.reason }; }
  function setTheme(theme) {
    state.theme = validThemes.includes(theme) ? theme : 'light';
    root.setAttribute('data-theme', state.theme);
    persist();
  }
  function setLayout(layout) {
    state.layout = isStandalone ? 'mobile' : (validLayouts.includes(layout) ? layout : 'auto');
    context.layout = state.layout;
    root.setAttribute('data-layout-mode', state.layout);
    persist();
    applyViewport();
  }

  global.BAKRY_UI_SURFACE = surface;
  global.BakryUIPreferences = { surface, storageKey, get, setTheme, setLayout, applyViewport, isStandalone };
  persist();
  apply();

  if (isStandalone && platformManager) {
    platformManager.bindInstalledGuards(context, () => {
      if (state.layout !== 'mobile') {
        state.layout = 'mobile';
        context.layout = 'mobile';
        persist();
      }
    });
  } else if (isStandalone) {
    const lockAndApply = () => {
      state.layout = 'mobile';
      context.layout = 'mobile';
      root.setAttribute('data-bakry-surface', 'pwa');
      root.setAttribute('data-layout-mode', 'mobile');
      persist();
      applyViewport();
      const select = global.document.getElementById('set-layout-mode');
      if (select) {
        select.value = 'mobile';
        select.disabled = true;
        select.setAttribute('aria-disabled', 'true');
        select.title = 'التطبيق المثبت يعمل بواجهة الهاتف فقط';
        const help = select.parentElement && select.parentElement.querySelector('small');
        if (help) help.textContent = 'التطبيق المثبت مخصص لواجهة الهاتف فقط. يمكنك تغيير طريقة العرض في الموقع داخل المتصفح دون التأثير على التطبيق.';
      }
    };
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', lockAndApply, { once: true });
    else lockAndApply();
    ['pageshow', 'orientationchange', 'resize', 'focus'].forEach(name => global.addEventListener(name, lockAndApply));
    global.document.addEventListener('visibilitychange', () => { if (!global.document.hidden) lockAndApply(); });
  }
})(window);
