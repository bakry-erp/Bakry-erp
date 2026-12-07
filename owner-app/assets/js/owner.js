/* Backward-compatible owner page entry point. Feature logic lives in js/owner/*.js. */
(() => {
  'use strict';
  const start = () => window.BakryOwnerBootstrap?.init();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
