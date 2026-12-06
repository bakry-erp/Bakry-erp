/* Dedicated service worker registration for the owner PWA sub-scope. */
(() => {
  'use strict';
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      await registration.update().catch(() => {});
      if (registration.installing) {
        await new Promise(resolve => {
          const worker = registration.installing;
          const finish = () => { if (worker.state === 'activated' || worker.state === 'redundant') resolve(); };
          worker.addEventListener('statechange', finish);
          finish();
        });
      }
      const expected = new URL('./sw.js', location.href).href;
      const controlledByOwner = navigator.serviceWorker.controller?.scriptURL === expected;
      if (!controlledByOwner && !sessionStorage.getItem('bakry_owner_scope_reload_v9388r2')) {
        sessionStorage.setItem('bakry_owner_scope_reload_v9388r2', '1');
        // The first visit may still be controlled by the ERP root worker. Reload once
        // after the narrower owner-app worker is active so scope selection is deterministic.
        location.reload();
      }
    } catch (error) {
      console.warn('Bakry License Manager service worker registration failed:', error?.message || error);
    }
  }, { once: true });
})();
