/* HF10 layout adjustment: relocate the existing local-mode badge into the former report-card slot. */
(() => {
  'use strict';
  let observer = null;

  function relocateExistingLocalStatus() {
    const badge = document.getElementById('dashboard-cloud-status');
    const slot = document.getElementById('dashboard-local-mode-slot');
    if (!badge || !slot) return;
    const label = badge.querySelector('.badge-status');
    if (!label) return; // The local label may already have been moved out of the badge.
    const text = String(label.textContent || '').trim();
    if (text.startsWith('وضع محلي مستقل على هذا الجهاز')) {
      slot.replaceChildren(label); // Move the original status node; do not duplicate its text.
      slot.hidden = false;
      badge.classList.add('hf10-status-moved');
      return;
    }
    if (slot.childNodes.length) slot.replaceChildren();
    slot.hidden = true;
    badge.classList.remove('hf10-status-moved');
  }

  function start() {
    const badge = document.getElementById('dashboard-cloud-status');
    if (!badge) return;
    relocateExistingLocalStatus();
    observer?.disconnect();
    observer = new MutationObserver(relocateExistingLocalStatus);
    observer.observe(badge, { childList: true, subtree: true, characterData: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
