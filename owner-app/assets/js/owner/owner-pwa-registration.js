/* Dedicated registration for the license-manager PWA only. */
(() => {
  'use strict';
  const host = location.hostname;
  const secureLocalhost = location.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
  if (!('serviceWorker' in navigator) || (!window.isSecureContext && !secureLocalhost)) return;
  const expected = new URL('./sw.js', location.href).href;
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      await registration.update().catch(() => {});
      if (registration.active && registration.active.scriptURL !== expected) throw new Error('تم تسجيل عامل خدمة غير تابع لتطبيق إدارة التراخيص.');
    } catch (error) {
      console.warn('Bakry License Manager service worker registration failed:', error?.message || error);
    }
  }, { once: true });
})();
