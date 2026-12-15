/* Bakry ERP Platform Layer — browser surface detection and browser-only preferences. */
(function (global) {
  'use strict';

  const VALID_LAYOUTS = new Set(['auto', 'mobile', 'desktop']);

  function isMobileDevice() {
    const ua = String(global.navigator && global.navigator.userAgent || '');
    const mobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    const width = Number(global.screen && global.screen.width) || 0;
    return mobileUA || (width > 0 && width <= 700);
  }

  function normalizeLayout(value) {
    return VALID_LAYOUTS.has(value) ? value : 'auto';
  }

  function createContext(savedLayout) {
    return {
      surface: 'browser',
      installed: false,
      reason: 'browser-tab',
      layout: normalizeLayout(savedLayout),
      mobileDevice: isMobileDevice()
    };
  }

  global.BakryBrowserEngine = Object.freeze({
    createContext,
    isMobileDevice,
    normalizeLayout
  });
})(window);
