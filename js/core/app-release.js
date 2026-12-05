/* Single source of truth for the Bakry ERP frontend release.
 * IMPORTANT: do not use data-app-release on <html>; visible version labels
 * use that selector and textContent would otherwise replace the entire page.
 */
(() => {
  'use strict';

  const RELEASE_VERSION = 'V9.3.74';
  const meta = document.querySelector('meta[name="bakry-app-version"]');
  if (meta) meta.content = RELEASE_VERSION.slice(1);

  const root = document.documentElement;
  if (root) root.dataset.releaseVersion = RELEASE_VERSION;

  document.querySelectorAll('[data-app-release]').forEach(node => {
    if (node === root || node === document.body) return;
    node.textContent = RELEASE_VERSION;
    node.setAttribute('aria-label', `إصدار البرنامج ${RELEASE_VERSION}`);
  });

  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION });
})();
