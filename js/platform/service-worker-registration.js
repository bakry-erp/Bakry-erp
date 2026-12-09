/* ERP-only service worker registration — V9.4.8 R5.2.
 * Existing active workers are reused offline; first-time installation still requires
 * a secure online visit so the complete application shell can be cached.
 */
(() => {
  'use strict';
  if (window.__BAKRY_LOCAL_DESKTOP__ === true) {
    window.BakryServiceWorkerState = Object.freeze({ status: 'disabled-native-desktop', reason: 'يستضيف برنامج Windows موارده محليًا ولا يحتاج Service Worker.' });
    return;
  }
  const host = location.hostname;
  const secureLocalhost = location.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(host);
  const state = { status:'not-started', error:null, scope:null, scriptURL:null, registration:null, startedAt:null, completedAt:null };
  let registrationPromise = null;
  // If an updated worker takes control after this document already loaded,
  // reload once so HTML and versioned JS/CSS are served by the same cache generation.
  if ('serviceWorker' in navigator && typeof navigator.serviceWorker.addEventListener === 'function') {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (window.__bakrySwControllerReloadedForR47) return;
      window.__bakrySwControllerReloadedForR47 = true;
      window.location.reload();
    }, { once: true });
  }
  const isSecureOrigin = () => Boolean(window.isSecureContext || secureLocalhost);
  const withTimeout = (promise, ms, message) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    Promise.resolve(promise).then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });

  function waitForInstallState(registration) {
    if (registration.active || registration.waiting) return Promise.resolve(registration);
    const worker = registration.installing;
    if (!worker) return Promise.resolve(registration);
    return withTimeout(new Promise((resolve,reject)=>{
      const finish=()=>{
        if (worker.state==='activated' || worker.state==='installed') { worker.removeEventListener('statechange',onChange); resolve(registration); }
        else if (worker.state==='redundant') { worker.removeEventListener('statechange',onChange); reject(new Error('فشل تثبيت Service Worker. راجع تقرير Pre-cache وأخطاء تحميل الموارد.')); }
      };
      const onChange=()=>finish(); worker.addEventListener('statechange',onChange); finish();
    }),20000,'انتهت مهلة تثبيت Service Worker بعد 20 ثانية.');
  }

  async function preflight(scriptURL) {
    const response=await fetch(scriptURL.href,{method:'GET',cache:'no-store',credentials:'same-origin',headers:{'X-Bakry-SW-Preflight':'1'}});
    if(!response.ok) throw new Error(`ملف sw.js غير متاح: HTTP ${response.status}.`);
    const type=String(response.headers.get('content-type')||'').toLowerCase();
    if(!type || !/(javascript|ecmascript)/i.test(type)) throw new Error(`نوع محتوى sw.js مفقود أو غير صالح (${type || 'غير محدد'}).`);
  }

  function register() {
    if(registrationPromise) return registrationPromise;
    registrationPromise=(async()=>{
      if(!('serviceWorker' in navigator)) throw new Error('هذا المتصفح لا يدعم Service Worker.');
      if(!isSecureOrigin()) throw new Error('التسجيل يتطلب HTTPS أو localhost آمن.');
      const appBase=new URL('./',document.baseURI||location.href);
      const scriptURL=new URL('sw.js',appBase);
      const scopeURL=appBase.href;
      if(scriptURL.origin!==location.origin || !scriptURL.pathname.startsWith(new URL(scopeURL).pathname)) throw new Error('مسار Service Worker خارج نطاق التطبيق أو من مصدر مختلف.');
      state.scriptURL=scriptURL.href; state.scope=scopeURL; state.startedAt=new Date().toISOString();
      state.status='checking-existing-registration';
      let existing=await navigator.serviceWorker.getRegistration(scopeURL).catch(()=>null);
      if(existing) state.registration=existing;
      const hasExpectedWorker=registration=>{
        const worker=registration?.active||registration?.waiting||registration?.installing;
        return Boolean(worker && new URL(worker.scriptURL).pathname===scriptURL.pathname);
      };
      if(existing && existing.active && hasExpectedWorker(existing)) {
        state.status=navigator.onLine===false?'active-offline-reused':'active-existing-reused';
        state.error=null; state.completedAt=new Date().toISOString();
        // An active worker already supplies the installed shell. Never block app startup
        // on a script preflight; an update is best-effort and cannot displace this worker
        // unless its own required pre-cache completes successfully.
        // ReleaseUpdater performs explicit update checks; do not activate or download silently here.
        return existing;
      }
      if(!existing || !hasExpectedWorker(existing)) {
        state.status='checking-script';
        await preflight(scriptURL);
      }
      state.status='registering';
      let registration;
      try {
        registration=await navigator.serviceWorker.register(scriptURL.href,{scope:scopeURL,updateViaCache:'imports'});
      } catch(error) {
        if(existing?.active && hasExpectedWorker(existing)) {
          state.registration=existing; state.status='active-existing-update-unavailable'; state.error=String(error?.message||error); state.completedAt=new Date().toISOString(); return existing;
        }
        throw error;
      }
      state.registration=registration;
      await waitForInstallState(registration);
      state.status=registration.waiting?'waiting-for-complete-precache':registration.active?'active':'registered';
      state.completedAt=new Date().toISOString(); state.error=null;
      // Updates are checked by the version panel and are activated only after user approval.
      return registration;
    })().catch(error=>{
      state.status='failed'; state.error=String(error?.message||error||'خطأ غير معروف'); state.completedAt=new Date().toISOString(); registrationPromise=null; throw error;
    });
    return registrationPromise;
  }

  const api=Object.freeze({
    register,
    getState:()=>Object.freeze({...state}),
    async ready(){
      if(!registrationPromise && state.status!=='failed') register();
      try {
        const registration=await withTimeout(registrationPromise||Promise.reject(new Error(state.error||'لم يبدأ التسجيل.')),22000,'لم يكتمل تسجيل Service Worker في الوقت المحدد.');
        return {ok:Boolean(registration.active||registration.waiting||registration.installing),registration,state:Object.freeze({...state})};
      } catch(error) { return {ok:false,registration:state.registration,error:String(error?.message||error),state:Object.freeze({...state})}; }
    }
  });
  window.BakryServiceWorkerRegistration=api;
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>{register().catch(()=>{});},{once:true});
  else register().catch(()=>{});
})();
