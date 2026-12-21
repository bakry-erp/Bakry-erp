/* Bakry ERP Platform Layer — composes browser, PWA and responsive engines. */
(function (global) {
  'use strict';

  function detect(savedBrowserLayout) {
    const pwa = global.BakryPWAEngine ? global.BakryPWAEngine.detect() : { installed: false, surface: 'browser', reason: 'fallback' };
    if (pwa.installed) {
      const mobileDevice = global.BakryBrowserEngine
        ? global.BakryBrowserEngine.isMobileDevice()
        : /Android|iPhone|iPad|iPod|Mobile/i.test(String(global.navigator.userAgent || ''));
      return {
        surface: 'pwa', installed: true, reason: pwa.reason,
        layout: 'auto', mobileDevice
      };
    }
    const browser = global.BakryBrowserEngine
      ? global.BakryBrowserEngine.createContext(savedBrowserLayout)
      : { surface: 'browser', installed: false, reason: 'fallback', layout: 'auto', mobileDevice: false };
    return browser;
  }

  function apply(context, layout) {
    if (!global.BakryResponsiveEngine) return;
    global.BakryResponsiveEngine.apply(context && context.surface, layout || context?.layout || 'auto', context?.mobileDevice);
  }

  function bindInstalledGuards(context, onLock) {
    if (!context || context.surface !== 'pwa') return;
    const enforce = () => {
      if (typeof onLock === 'function') onLock();
      apply(context, context.layout || 'auto');
      const select = global.document.getElementById('set-layout-mode');
      if (select) {
        select.disabled = false;
        select.setAttribute('aria-disabled', 'false');
        select.value = context.layout || 'auto';
        select.title = 'اختيار طريقة العرض داخل التطبيق المثبت';
        const help = select.parentElement && select.parentElement.querySelector('small');
        if (help) help.textContent = 'الوضع التلقائي يعرض واجهة الهاتف على الهاتف وواجهة الكمبيوتر على الكمبيوتر. ويمكنك اختيار العرض يدويًا.';
      }
    };
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', enforce, { once: true });
    else enforce();
    ['pageshow', 'orientationchange', 'resize', 'focus'].forEach(eventName => global.addEventListener(eventName, enforce));
    global.document.addEventListener('visibilitychange', () => { if (!global.document.hidden) enforce(); });
  }

  global.BakryPlatformManager = Object.freeze({ detect, apply, bindInstalledGuards });
})(window);
