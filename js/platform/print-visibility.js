/* Prevent legacy print/close action buttons from leaking into printed pages. */
(() => {
  'use strict';
  const normalize = value => String(value || '').replace(/\s+/g, ' ').trim();
  const labels = new Set(['إغلاق', 'اغلاق', 'طباعة المستند', 'طباعة']);
  const selector = 'button, [role="button"], input[type="button"], input[type="submit"]';
  let hiddenNodes = [];

  function hidePrintControls() {
    hiddenNodes = [];
    document.querySelectorAll(selector).forEach(node => {
      const label = normalize(node.innerText || node.value || node.getAttribute('aria-label') || node.title);
      const semantic = node.matches(
        '[data-bakry-print-control], .print-controls, .print-actions, .print-modal-actions, .print-action, .print-close, .btn-print, .btn-close'
      );
      const matchedLabel = labels.has(label) ||
        /^(إغلاق|اغلاق|طباعة المستند)$/.test(normalize(node.getAttribute('aria-label') || node.title));
      const inlineAction = /(?:print|closeReceipt|closeModal|closePreview)/i.test(node.getAttribute('onclick') || '');
      if (!semantic && !matchedLabel && !inlineAction) return;
      hiddenNodes.push({ node, display: node.style.getPropertyValue('display'), priority: node.style.getPropertyPriority('display') });
      node.style.setProperty('display', 'none', 'important');
    });
  }

  function restorePrintControls() {
    hiddenNodes.forEach(({ node, display, priority }) => {
      if (!node?.isConnected) return;
      if (display) node.style.setProperty('display', display, priority);
      else node.style.removeProperty('display');
    });
    hiddenNodes = [];
  }

  window.addEventListener('beforeprint', hidePrintControls);
  window.addEventListener('afterprint', restorePrintControls);
  window.addEventListener('pagehide', restorePrintControls);
})();
