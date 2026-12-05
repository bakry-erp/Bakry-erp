/* Single source of truth for the Bakry ERP frontend release. */
(() => {
  'use strict';

  const RELEASE_VERSION = 'V9.3.73';
  const meta = document.querySelector('meta[name="bakry-app-version"]');
  if (meta) meta.content = RELEASE_VERSION.slice(1);

  document.documentElement.dataset.appRelease = RELEASE_VERSION;
  document.querySelectorAll('[data-app-release]').forEach(node => {
    node.textContent = RELEASE_VERSION;
    node.setAttribute('aria-label', `إصدار البرنامج ${RELEASE_VERSION}`);
  });

  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION });
})();
