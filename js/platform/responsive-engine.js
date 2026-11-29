/* Bakry ERP Platform Layer — viewport and responsive surface enforcement. */
(function (global) {
  'use strict';

  const root = global.document.documentElement;

  function viewportMeta() {
    return global.document.querySelector('meta[name="viewport"]');
  }

  function applyViewport(surface, layout) {
    const meta = viewportMeta();
    if (!meta) return;

    if (surface === 'pwa') {
      // A fixed phone layout viewport prevents Android Desktop Site's wide layout
      // viewport from activating desktop breakpoints inside the installed app.
      const screenWidth = Number(global.screen && global.screen.width) || 393;
      const width = Math.min(430, Math.max(320, Math.round(screenWidth)));
      meta.setAttribute('content', `width=${width}, initial-scale=1, minimum-scale=0.75, maximum-scale=3, viewport-fit=cover`);
      return;
    }

    const browser = global.BakryBrowserEngine;
    const mobileDevice = browser ? browser.isMobileDevice() : /Android|iPhone|iPad|iPod|Mobile/i.test(String(global.navigator.userAgent || ''));
    if (layout === 'desktop' && mobileDevice) {
      const screenWidth = Number(global.screen && global.screen.width) || 393;
      const scale = Math.max(0.30, Math.min(1, screenWidth / 1100));
      meta.setAttribute('content', `width=1100, initial-scale=${scale.toFixed(3)}, minimum-scale=0.25, maximum-scale=3, viewport-fit=cover`);
    } else {
      meta.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
    }
  }

  function apply(surface, layout) {
    const safeSurface = surface === 'pwa' ? 'pwa' : 'browser';
    const safeLayout = safeSurface === 'pwa' ? 'mobile' : (layout || 'auto');
    root.setAttribute('data-bakry-surface', safeSurface);
    root.setAttribute('data-layout-mode', safeLayout);
    if (root.classList) {
      root.classList.toggle('bakry-pwa-mobile-surface', safeSurface === 'pwa');
    }
    applyViewport(safeSurface, safeLayout);
  }

  global.BakryResponsiveEngine = Object.freeze({ apply, applyViewport });
})(window);
