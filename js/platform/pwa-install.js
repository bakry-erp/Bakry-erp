/* Desktop/mobile install UX for the Bakry ERP PWA — V9.4.21 R6.5 HF65.
 * Does not share state with the license-manager app.
 */
(() => {
  'use strict';
  const button = document.getElementById('bakry-install-app-btn');
  const panel = document.getElementById('bakry-install-help');
  if (!button || !panel) return;
  const closeButtons = [document.getElementById('bakry-install-close'), document.getElementById('bakry-install-ok')].filter(Boolean);
  let deferredPrompt = null;
  const standalone = () => {
    try { return ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(mode => matchMedia(`(display-mode:${mode})`).matches) || navigator.standalone === true; }
    catch (_) { return navigator.standalone === true; }
  };
  const safeText = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
  const setPanel = (open) => {
    panel.classList.toggle('hidden', !open);
    panel.setAttribute('aria-hidden', String(!open));
    document.body.classList.toggle('bakry-install-open', open);
    if (open) document.getElementById('bakry-install-ok')?.focus();
    else button.focus();
  };
  closeButtons.forEach(node => node.addEventListener('click', () => setPanel(false)));
  panel.addEventListener('click', event => { if (event.target === panel) setPanel(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.classList.contains('hidden')) setPanel(false); });
  const updateButton = () => {
    const installed = standalone();
    button.classList.toggle('hidden', installed);
    button.setAttribute('aria-label', installed ? 'معرض البكري مثبت بالفعل' : 'تثبيت معرض البكري على الكمبيوتر');
  };
  async function readPrecacheReport(registration) {
    const worker=registration?.waiting||registration?.installing||registration?.active;
    if(!worker || typeof MessageChannel!=='function') return null;
    return new Promise(resolve=>{
      const channel=new MessageChannel();
      const timer=setTimeout(()=>{ try{channel.port1.close();}catch(_){} resolve(null); },2500);
      channel.port1.onmessage=event=>{ clearTimeout(timer); try{channel.port1.close();}catch(_){} resolve(event.data||null); };
      try { worker.postMessage({type:'BAKRY_GET_PRECACHE_REPORT'},[channel.port2]); }
      catch(_) { clearTimeout(timer); resolve(null); }
    });
  }
  async function diagnose() {
    const secure = Boolean(window.isSecureContext);
    let manifestOk = false, swOk = false, swScope = 'غير مسجل', swError = '', precacheReport = null;
    try {
      const link = document.querySelector('link[rel="manifest"]');
      if (link) {
        const response = await fetch(link.href, { cache: 'no-store', credentials: 'same-origin' });
        if (response.ok) {
          const manifest = await response.json();
          const start = new URL(manifest.start_url || './', location.href);
          const scope = new URL(manifest.scope || './', location.href);
          manifestOk = start.origin === location.origin && scope.origin === location.origin && start.href.startsWith(scope.href) &&
            ['standalone','fullscreen','minimal-ui'].includes(manifest.display) && Array.isArray(manifest.icons) &&
            manifest.icons.some(icon => /192x192/.test(icon.sizes || '')) && manifest.icons.some(icon => /512x512/.test(icon.sizes || ''));
        }
      }
    } catch (error) { manifestOk = false; swError = String(error?.message || error); }

    try {
      if ('serviceWorker' in navigator) {
        const managerScope = new URL('./owner-app/', location.href).pathname;
        const erpScope = new URL('./', location.href).href;
        let registration = await navigator.serviceWorker.getRegistration(erpScope);
        if (!registration && window.BakryServiceWorkerRegistration) {
          const result = await window.BakryServiceWorkerRegistration.ready();
          registration = result.registration || null;
          if (!result.ok) swError = result.error || result.state?.error || swError;
        }
        if (registration && new URL(registration.scope).href === erpScope &&
            !new URL(registration.active?.scriptURL || registration.waiting?.scriptURL || registration.installing?.scriptURL || location.href).pathname.startsWith(managerScope)) {
          swOk = Boolean(registration.active || registration.waiting || registration.installing);
          swScope = new URL(registration.scope).pathname;
          precacheReport = await readPrecacheReport(registration);
        }
        if (!swOk && window.BakryServiceWorkerRegistration) {
          const state = window.BakryServiceWorkerRegistration.getState();
          swError = state.error || swError;
        }
      } else {
        swError = 'المتصفح لا يدعم Service Worker.';
      }
    } catch (error) { swOk = false; swError = String(error?.message || error); }

    safeText('bakry-install-secure-status', secure ? 'متاح' : 'غير متاح: افتح البرنامج عبر HTTPS أو localhost');
    safeText('bakry-install-manifest-status', manifestOk ? 'سليم' : 'غير مكتمل أو غير قابل للقراءة');
    safeText('bakry-install-sw-status', swOk ? `مسجل (${swScope})` : (swError ? `فشل التسجيل: ${swError}` : 'غير مسجل أو لم يكتمل التفعيل'));
    const notes = [];
    if (!secure) notes.push('الاتصال الحالي ليس سياقاً آمناً؛ يجب استخدام HTTPS أو localhost.');
    if (!manifestOk) notes.push('ملف Manifest أو أيقونات التطبيق تحتاج مراجعة.');
    if (!swOk) notes.push(swError ? `تفاصيل فشل عامل الخدمة: ${swError}` : 'عامل الخدمة لم يسجل بنجاح بعد؛ أعد الفحص بعد اكتمال التسجيل.');
    if (precacheReport) {
      safeText('bakry-install-precache-status', `${precacheReport.cached || 0}/${precacheReport.total || 0} · موارد أساسية فاشلة: ${precacheReport.requiredFailed || 0}`);
      if (precacheReport.readyForOffline !== true) {
        const failed = (precacheReport.failures || []).filter(item => item.required).slice(0, 4).map(item => `${item.url}: ${item.error}`).join('؛ ');
        notes.push(`التخزين المحلي غير مكتمل. ${failed || 'راجع تقرير Pre-cache.'}`);
      }
    } else safeText('bakry-install-precache-status', 'لم يصل تقرير التخزين بعد');
    if (!deferredPrompt && secure && manifestOk && swOk) notes.push('المتصفح لم يرسل نافذة التثبيت التلقائي لهذه الجلسة؛ استخدم قائمة المتصفح > تثبيت الصفحة كتطبيق.');
    safeText('bakry-install-diagnosis', notes.length ? notes.join(' ') : 'متطلبات التثبيت الأساسية متاحة.');
  }
  button.addEventListener('click', async () => {
    if (deferredPrompt) {
      const prompt = deferredPrompt; deferredPrompt = null;
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice?.outcome === 'accepted') { updateButton(); return; }
      } catch (_) {}
    }
    setPanel(true);
    diagnose();
  });
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferredPrompt = event; button.dataset.installPrompt = 'available'; });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; updateButton(); });
  window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', updateButton);
  updateButton();
  window.BakryPWAInstall = Object.freeze({ diagnose, isInstalled: standalone, readPrecacheReport });
})();
