/* Central release identity. Visible version is intentionally limited to the sidebar. */
(() => {
  'use strict';

  const RELEASE_VERSION = 'V9.3.84';
  const meta = document.querySelector('meta[name="bakry-app-version"]');
  if (meta) meta.content = RELEASE_VERSION.slice(1);

  const root = document.documentElement;
  if (root) root.dataset.releaseVersion = RELEASE_VERSION;

  // The only user-visible release label allowed in the application.
  document.querySelectorAll('.sidebar-build-version [data-app-release]').forEach(node => {
    if (node === root || node === document.body) return;
    node.textContent = RELEASE_VERSION;
    node.setAttribute('aria-label', `إصدار البرنامج ${RELEASE_VERSION}`);
  });

  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION });
})();
