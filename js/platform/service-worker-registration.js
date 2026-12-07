/* ERP-only service worker registration — V9.3.93 R3.1.
 * Register as soon as the document is parsed (not after window.load), expose
 * a bounded readiness probe, and retain the real browser error for diagnostics.
 * License Manager has its own nested scope and worker/cache.
 */
(() => {
  'use strict';

  const host = location.hostname;
  const secureLocalhost = location.protocol === 'http:' &&
    (host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
  const state = {
    status: 'not-started',
    error: null,
    scope: null,
    scriptURL: null,
    registration: null,
    startedAt: null,
    completedAt: null
  };
  let registrationPromise = null;

  const isSecureOrigin = () => Boolean(window.isSecureContext || secureLocalhost);
  const timeout = (promise, ms, message) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))
  ]);

  function waitForInstallState(registration) {
    if (registration.active || registration.waiting) return Promise.resolve(registration);
    const worker = registration.installing;
    if (!worker) return Promise.resolve(registration);

    return timeout(new Promise((resolve, reject) => {
      const finish = () => {
        if (worker.state === 'activated' || worker.state === 'installed') {
          worker.removeEventListener('statechange', onChange);
          resolve(registration);
        } else if (worker.state === 'redundant') {
          worker.removeEventListener('statechange', onChange);
          reject(new Error('Service Worker أصبح redundant أثناء التثبيت؛ راجع أخطاء التثبيت وملفات Pre-cache.'));
        }
      };
      const onChange = () => finish();
      worker.addEventListener('statechange', onChange);
      finish();
    }), 20000, 'انتهت مهلة تفعيل Service Worker بعد 20 ثانية.');
  }

  function register() {
    if (registrationPromise) return registrationPromise;
    registrationPromise = (async () => {
      if (!('serviceWorker' in navigator)) {
        throw new Error('هذا المتصفح لا يدعم Service Worker.');
      }
      if (!isSecureOrigin()) {
        throw new Error('التسجيل يتطلب HTTPS أو localhost آمن.');
      }

      const appBase = new URL('./', document.baseURI || location.href);
      const scriptURL = new URL('sw.js', appBase);
      const scopeURL = appBase.href;
      if (scriptURL.origin !== location.origin || !scriptURL.pathname.startsWith(new URL(scopeURL).pathname)) {
        throw new Error('مسار Service Worker خارج نطاق التطبيق أو من مصدر مختلف.');
      }
      state.scriptURL = scriptURL.href;
      state.scope = scopeURL;
      state.status = 'checking-script';
      state.startedAt = new Date().toISOString();

      // Preflight surfaces 404, redirects, and wrong MIME responses before
      // asking the browser to install a worker that cannot be parsed.
      const scriptResponse = await fetch(scriptURL.href, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'X-Bakry-SW-Preflight': '1' }
      });
      if (!scriptResponse.ok) {
        throw new Error(`ملف sw.js غير متاح: HTTP ${scriptResponse.status}.`);
      }
      const contentType = String(scriptResponse.headers.get('content-type') || '').toLowerCase();
      if (contentType && !/(javascript|ecmascript)/i.test(contentType)) {
        throw new Error(`نوع محتوى sw.js غير صالح (${contentType}). يجب أن يقدمه الخادم كملف JavaScript.`);
      }

      state.status = 'registering';
      const registration = await navigator.serviceWorker.register(scriptURL.href, {
        scope: scopeURL,
        updateViaCache: 'none'
      });
      state.registration = registration;
      await waitForInstallState(registration);
      state.status = registration.active ? 'active' : registration.waiting ? 'waiting' : 'registered';
      state.completedAt = new Date().toISOString();
      state.error = null;
      try { await registration.update(); } catch (_) { /* An update check is best-effort only. */ }
      return registration;
    })().catch(error => {
      state.status = 'failed';
      state.error = String(error?.message || error || 'خطأ غير معروف');
      state.completedAt = new Date().toISOString();
      registrationPromise = null;
      throw error;
    });
    return registrationPromise;
  }

  const api = Object.freeze({
    register,
    getState: () => Object.freeze({ ...state }),
    async ready() {
      if (!registrationPromise && state.status !== 'failed') register();
      try {
        const registration = await timeout(
          registrationPromise || Promise.reject(new Error(state.error || 'لم يبدأ التسجيل.')),
          22000,
          'لم يكتمل تسجيل Service Worker في الوقت المحدد.'
        );
        return { ok: true, registration, state: Object.freeze({ ...state }) };
      } catch (error) {
        return { ok: false, registration: state.registration, error: String(error?.message || error), state: Object.freeze({ ...state }) };
      }
    }
  });

  window.BakryServiceWorkerRegistration = api;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { register().catch(() => {}); }, { once: true });
  } else {
    register().catch(() => {});
  }
})();
