/* Bakry ERP Platform Layer — viewport and responsive surface enforcement. */
(function (global) {
  'use strict';

  const root = global.document.documentElement;

  function viewportMeta() {
    return global.document.querySelector('meta[name="viewport"]');
  }

  function applyViewport(surface, layout, mobileDevice) {
    const meta = viewportMeta();
    if (!meta) return;

    const browser = global.BakryBrowserEngine;
    const deviceIsMobile = typeof mobileDevice === 'boolean'
      ? mobileDevice
      : (browser ? browser.isMobileDevice() : /Android|iPhone|iPad|iPod|Mobile/i.test(String(global.navigator.userAgent || '')));
    if (surface === 'pwa' && layout === 'mobile') {
      const screenWidth = Number(global.screen && global.screen.width) || 393;
      const width = Math.min(430, Math.max(320, Math.round(screenWidth)));
      meta.setAttribute('content', `width=${width}, initial-scale=1, minimum-scale=0.75, maximum-scale=3, viewport-fit=cover`);
      return;
    }
    if (surface === 'pwa' && layout === 'desktop' && deviceIsMobile) {
      const screenWidth = Number(global.screen && global.screen.width) || 393;
      const scale = Math.max(0.30, Math.min(1, screenWidth / 1100));
      meta.setAttribute('content', `width=1100, initial-scale=${scale.toFixed(3)}, minimum-scale=0.25, maximum-scale=3, viewport-fit=cover`);
      return;
    }
    if (layout === 'desktop' && deviceIsMobile) {
      const screenWidth = Number(global.screen && global.screen.width) || 393;
      const scale = Math.max(0.30, Math.min(1, screenWidth / 1100));
      meta.setAttribute('content', `width=1100, initial-scale=${scale.toFixed(3)}, minimum-scale=0.25, maximum-scale=3, viewport-fit=cover`);
    } else {
      meta.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
    }
  }

  function apply(surface, layout, mobileDevice) {
    const safeSurface = surface === 'pwa' ? 'pwa' : 'browser';
    const browser = global.BakryBrowserEngine;
    const deviceIsMobile = typeof mobileDevice === 'boolean'
      ? mobileDevice
      : (browser ? browser.isMobileDevice() : /Android|iPhone|iPad|iPod|Mobile/i.test(String(global.navigator.userAgent || '')));
    const requestedLayout = ['auto', 'mobile', 'desktop'].includes(layout) ? layout : 'auto';
    const safeLayout = requestedLayout === 'auto' ? (deviceIsMobile ? 'mobile' : 'desktop') : requestedLayout;
    root.setAttribute('data-bakry-surface', safeSurface);
    root.setAttribute('data-layout-mode', safeLayout);
    root.setAttribute('data-layout-preference', requestedLayout);
    if (root.classList) root.classList.toggle('bakry-pwa-mobile-surface', safeSurface === 'pwa' && safeLayout === 'mobile');
    applyViewport(safeSurface, safeLayout, deviceIsMobile);
  }

  global.BakryResponsiveEngine = Object.freeze({ apply, applyViewport });
})(window);
