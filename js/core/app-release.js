/* Displays the current application release from one metadata source. Update the meta value once per release. */
(() => {
  'use strict';
  const meta = document.querySelector('meta[name="bakry-app-version"]');
  const rawVersion = String(meta?.content || '').trim().replace(/^v/i, '');
  const version = /^\d+\.\d+\.\d+$/.test(rawVersion) ? `V${rawVersion}` : 'إصدار غير محدد';
  document.querySelectorAll('[data-app-release]').forEach(node => {
    node.textContent = version;
    node.setAttribute('aria-label', `إصدار البرنامج ${version}`);
  });
  window.BakryAppRelease = Object.freeze({ version });
})();
