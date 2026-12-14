/* Bakry ERP Platform Layer — installed PWA detection.
   The explicit manifest launch marker is retained as a session-only fallback. */
(function (global) {
  'use strict';

  const SESSION_MARKER_KEY = 'bakry_pwa_surface_session_v1';
  const DISPLAY_MODES = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];

  function matchesDisplayMode() {
    if (typeof global.matchMedia !== 'function') return false;
    return DISPLAY_MODES.some(mode => {
      try { return global.matchMedia(`(display-mode: ${mode})`).matches === true; }
      catch (_) { return false; }
    });
  }

  function consumeLaunchMarker() {
    try {
      const params = new URLSearchParams(global.location.search || '');
      if (params.get('bakry_surface') !== 'pwa') return false;
      try { global.sessionStorage.setItem(SESSION_MARKER_KEY, '1'); } catch (_) {}
      params.delete('bakry_surface');
      const query = params.toString();
      const cleanUrl = `${global.location.pathname || '/'}${query ? `?${query}` : ''}${global.location.hash || ''}`;
      try { global.history.replaceState(global.history.state, '', cleanUrl); } catch (_) {}
      return true;
    } catch (_) { return false; }
  }

  function hasSessionMarker() {
    try { return global.sessionStorage.getItem(SESSION_MARKER_KEY) === '1'; }
    catch (_) { return false; }
  }

  function detect() {
    const launchMarker = consumeLaunchMarker();
    const displayMode = matchesDisplayMode();
    const iosStandalone = global.navigator && global.navigator.standalone === true;
    const referrer = String(global.document && global.document.referrer || '');
    const androidApp = referrer.startsWith('android-app://');
    const sessionMarker = hasSessionMarker();
    const installed = Boolean(displayMode || iosStandalone || androidApp || launchMarker || sessionMarker);

    let reason = 'browser-tab';
    if (displayMode) reason = 'display-mode';
    else if (iosStandalone) reason = 'ios-standalone';
    else if (androidApp) reason = 'android-app-referrer';
    else if (launchMarker) reason = 'manifest-launch-marker';
    else if (sessionMarker) reason = 'pwa-session-marker';

    return { installed, surface: installed ? 'pwa' : 'browser', reason };
  }

  global.BakryPWAEngine = Object.freeze({ detect, SESSION_MARKER_KEY });
})(window);
