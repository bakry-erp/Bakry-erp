/* ERP-only service worker registration. License Manager has a separate nested scope and cache. */
(function () {
  'use strict';
  const host = location.hostname;
  const secureLocalhost = location.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
  if (!('serviceWorker' in navigator) || (!window.isSecureContext && !secureLocalhost)) return;
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(function (registration) {
      return registration.update().catch(function () {});
    }).catch(function (error) {
      console.warn('Bakry ERP service worker registration failed:', error && error.message ? error.message : error);
    });
  }, { once: true });
})();
