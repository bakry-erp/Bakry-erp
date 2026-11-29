/* Bakry ERP Platform Layer — composes browser, PWA and responsive engines. */
(function (global) {
  'use strict';

  function detect(savedBrowserLayout) {
    const pwa = global.BakryPWAEngine ? global.BakryPWAEngine.detect() : { installed: false, surface: 'browser', reason: 'fallback' };
    if (pwa.installed) {
      return {
        surface: 'pwa', installed: true, reason: pwa.reason,
        layout: 'mobile', mobileDevice: true
      };
    }
    const browser = global.BakryBrowserEngine
      ? global.BakryBrowserEngine.createContext(savedBrowserLayout)
      : { surface: 'browser', installed: false, reason: 'fallback', layout: 'auto', mobileDevice: false };
    return browser;
  }

  function apply(context, layout) {
    if (!global.BakryResponsiveEngine) return;
    global.BakryResponsiveEngine.apply(context && context.surface, context && context.surface === 'pwa' ? 'mobile' : layout);
  }

  function bindInstalledGuards(context, onLock) {
    if (!context || context.surface !== 'pwa') return;
    const enforce = () => {
      if (typeof onLock === 'function') onLock();
      apply(context, 'mobile');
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
    if (global.document.readyState === 'loading') {
      global.document.addEventListener('DOMContentLoaded', enforce, { once: true });
    } else {
      enforce();
    }
    ['pageshow', 'orientationchange', 'resize', 'focus'].forEach(eventName => global.addEventListener(eventName, enforce));
    global.document.addEventListener('visibilitychange', () => { if (!global.document.hidden) enforce(); });
  }

  global.BakryPlatformManager = Object.freeze({ detect, apply, bindInstalledGuards });
})(window);
