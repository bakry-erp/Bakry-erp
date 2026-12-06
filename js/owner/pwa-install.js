/* Independent PWA installation UX for the owner subscriptions console. */
(() => {
  'use strict';

  const button = document.getElementById('install-owner-app-btn');
  const panel = document.getElementById('owner-install-help');
  const closeButtons = [
    document.getElementById('owner-install-help-close'),
    document.getElementById('owner-install-help-ok')
  ].filter(Boolean);
  if (!button) return;

  let deferredPrompt = null;
  const isStandalone = () => {
    try {
      return window.matchMedia('(display-mode: standalone)').matches
        || window.matchMedia('(display-mode: window-controls-overlay)').matches
        || window.navigator.standalone === true;
    } catch (_) { return window.navigator.standalone === true; }
  };
  const isIOS = () => /iphone|ipad|ipod/i.test(window.navigator.userAgent || '');

  function showHelp() {
    if (!panel) return;
    panel.classList.remove('hidden');
    panel.setAttribute('aria-hidden', 'false');
    document.body.classList.add('owner-install-open');
    closeButtons[0]?.focus();
  }
  function hideHelp() {
    if (!panel) return;
    panel.classList.add('hidden');
    panel.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('owner-install-open');
    button.focus();
  }
  closeButtons.forEach(control => control.addEventListener('click', hideHelp));
  panel?.addEventListener('click', event => { if (event.target === panel) hideHelp(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && panel && !panel.classList.contains('hidden')) hideHelp();
  });

  function syncButton() {
    const installed = isStandalone();
    button.classList.toggle('hidden', installed);
    button.setAttribute('aria-label', installed ? 'التطبيق مثبت بالفعل' : 'تثبيت تطبيق إدارة الاشتراكات');
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPrompt = event;
    syncButton();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    syncButton();
  });
  window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', syncButton);

  button.addEventListener('click', async () => {
    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === 'accepted') syncButton();
        else showHelp();
      } catch (_) {
        showHelp();
      }
      return;
    }
    // iOS Safari uses the browser's Share > Add to Home Screen flow.
    // Other browsers can still expose the manual install menu when no prompt is available.
    showHelp();
  });

  if (isIOS()) {
    const firstStep = document.querySelector('#owner-install-steps > div:nth-child(2)');
    firstStep?.classList.add('recommended');
  } else {
    document.querySelector('#owner-install-steps > div:nth-child(1)')?.classList.add('recommended');
  }
  syncButton();
})();
