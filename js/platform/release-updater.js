/* Bakry ERP controlled release updater — V9.4.0 R4.4. */
(() => {
  'use strict';
  const MANIFEST_URL = new URL('./release.json', document.baseURI || location.href);
  const MANIFEST_CACHE_KEY = 'bakry_release_manifest_v1';
  const CHECK_INTERVAL_MS = 15 * 60 * 1000;
  const state = { manifest: null, updateAvailable: false, checking: false, applying: false, error: null, progress: 0 };
  let modal = null;
  let badge = null;
  let checkTimer = null;
  let updateProgress = null;

  function currentVersion() { return String(window.BakryAppRelease?.version || document.documentElement.dataset.releaseVersion || 'V0.0.0').replace(/^V/i, ''); }
  function parseVersion(value) {
    const m = String(value || '').replace(/^V/i, '').trim().match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
    return m ? m.slice(1,4).map(Number) : null;
  }
  function compareVersions(a,b) {
    const A=parseVersion(a), B=parseVersion(b); if(!A||!B) return 0;
    for(let i=0;i<3;i++){ if(A[i]!==B[i]) return A[i]>B[i]?1:-1; }
    return 0;
  }
  function setBadge(available) {
    state.updateAvailable = Boolean(available);
    const host=document.querySelector('.sidebar-build-version');
    if(host){ host.classList.toggle('has-update',state.updateAvailable); host.setAttribute('role','button'); host.setAttribute('tabindex','0'); host.setAttribute('aria-label',state.updateAvailable?'يوجد تحديث جديد للبرنامج. افتح نافذة التحديث':'عرض إصدار البرنامج'); }
  }
  function createModal() {
    if(modal) return modal;
    modal=document.createElement('div'); modal.className='bakry-release-backdrop'; modal.id='bakry-release-updater';
    modal.innerHTML=`<section class="bakry-release-dialog" role="dialog" aria-modal="true" aria-labelledby="bakry-release-title">
      <header class="bakry-release-head"><h3 id="bakry-release-title">تحديث Bakry ERP</h3><button class="bakry-release-close" type="button" aria-label="إغلاق">×</button></header>
      <div class="bakry-release-body">
        <div class="bakry-release-versions"><div class="bakry-release-version"><small>الإصدار المثبت</small><strong data-current-version>—</strong></div><div class="bakry-release-version"><small>أحدث إصدار متاح</small><strong data-latest-version>جارٍ الفحص…</strong></div></div>
        <div class="bakry-release-badge" data-release-badge hidden>يتوفر تحديث جديد</div>
        <ul class="bakry-release-notes" data-release-notes></ul>
        <div class="bakry-release-progress-wrap" data-progress-wrap><div class="bakry-release-progress-meta"><span data-progress-label>جارٍ تجهيز التحديث…</span><strong data-progress-value>0%</strong></div><div class="bakry-release-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-progress-bar></span></div></div>
        <div class="bakry-release-status" data-release-status aria-live="polite">يتم فحص التحديثات عند توفر اتصال بالإنترنت. يظل البرنامج قادرًا على العمل دون إنترنت.</div>
        <div class="bakry-release-actions"><button class="bakry-release-button primary" type="button" data-update-button>تحديث البرنامج الآن</button><button class="bakry-release-button secondary" type="button" data-close-button>إغلاق</button></div>
      </div></section>`;
    document.body.appendChild(modal);
    modal.querySelector('.bakry-release-close').addEventListener('click',closeModal);
    modal.querySelector('[data-close-button]').addEventListener('click',closeModal);
    modal.addEventListener('click',e=>{if(e.target===modal&&!state.applying)closeModal();});
    modal.querySelector('[data-update-button]').addEventListener('click',applyUpdate);
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&modal?.classList.contains('is-open')&&!state.applying)closeModal();});
    return modal;
  }
  function openModal() {
    const el=createModal();
    el.querySelector('[data-current-version]').textContent='V'+currentVersion();
    renderModal(); el.classList.add('is-open');
    checkForUpdate({silent:true}).then(renderModal);
    el.querySelector('.bakry-release-close').focus();
  }
  function closeModal(){ if(state.applying)return; modal?.classList.remove('is-open'); }
  function setProgress(percent,label) {
    const p=Math.max(0,Math.min(100,Number(percent)||0)); state.progress=p;
    if(!modal)return;
    const wrap=modal.querySelector('[data-progress-wrap]'); wrap.classList.add('is-visible');
    modal.querySelector('[data-progress-value]').textContent=`${Math.round(p)}%`;
    modal.querySelector('[data-progress-label]').textContent=label||'جارٍ تنزيل ملفات التحديث…';
    const bar=modal.querySelector('[data-progress-bar]'); bar.style.width=`${p}%`;
    modal.querySelector('[role="progressbar"]').setAttribute('aria-valuenow',String(Math.round(p)));
  }
  function status(message){ if(modal) modal.querySelector('[data-release-status]').textContent=String(message||''); }
  function renderModal(){
    if(!modal)return;
    const latest=state.manifest?.displayVersion || (state.manifest?.version?`V${state.manifest.version}`:'غير متاح');
    modal.querySelector('[data-current-version]').textContent=`V${currentVersion()}`;
    modal.querySelector('[data-latest-version]').textContent=latest;
    const badgeEl=modal.querySelector('[data-release-badge]'); badgeEl.hidden=!state.updateAvailable;
    const notes=modal.querySelector('[data-release-notes]'); notes.replaceChildren();
    (state.manifest?.notes||[]).forEach(note=>{const li=document.createElement('li');li.textContent=String(note);notes.appendChild(li);});
    const btn=modal.querySelector('[data-update-button]'); btn.disabled=state.applying || !state.updateAvailable;
    btn.textContent=state.applying?'جارٍ تطبيق التحديث…':state.updateAvailable?'تحديث البرنامج الآن':'البرنامج محدث';
    if(state.error) status(state.error);
  }
  async function fetchManifest() {
    const response=await fetch(MANIFEST_URL.href,{cache:'no-store',credentials:'same-origin',headers:{'Accept':'application/json','X-Bakry-Release-Check':'1'}});
    if(!response.ok) throw new Error(`تعذر فحص التحديثات (HTTP ${response.status}).`);
    const data=await response.json();
    if(!data || !parseVersion(data.version) || !data.workerBuild || !Number.isInteger(Number(data.workerProtocol))) throw new Error('ملف release.json لا يحتوي بيانات إصدار صالحة.');
    try{localStorage.setItem(MANIFEST_CACHE_KEY,JSON.stringify(data));}catch(_){}
    return data;
  }
  async function checkForUpdate({silent=false}={}) {
    if(state.checking)return state.manifest;
    state.checking=true; state.error=null;
    try {
      let manifest;
      if(navigator.onLine!==false) manifest=await fetchManifest();
      else { try{manifest=JSON.parse(localStorage.getItem(MANIFEST_CACHE_KEY)||'null');}catch(_){manifest=null;} }
      state.manifest=manifest;
      const newer=Boolean(manifest && compareVersions(manifest.version,currentVersion())>0);
      setBadge(newer);
      if(modal){ status(navigator.onLine===false?'أنت تعمل دون اتصال. سيتم استخدام آخر بيان تحديث محفوظ.':newer?'يوجد إصدار أحدث جاهز للفحص والتنزيل.':'لا يوجد إصدار أحدث من الإصدار المثبت.'); }
      return manifest;
    } catch(error) {
      state.error=String(error?.message||error);
      if(!silent && modal) status(`${state.error} سيستمر البرنامج بالعمل بالإصدار الحالي.`);
      return state.manifest;
    } finally {state.checking=false;renderModal();}
  }
  function sendWorkerMessage(worker,message,transfer=[]) { try{worker?.postMessage(message,transfer);}catch(_){} }
  function queryPrecacheReport(worker,timeout=5000) {
    return new Promise(resolve=>{
      if(!worker||typeof MessageChannel!=='function')return resolve(null);
      const channel=new MessageChannel(); const timer=setTimeout(()=>{channel.port1.close();resolve(null);},timeout);
      channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data||null);};
      sendWorkerMessage(worker,{type:'BAKRY_GET_PRECACHE_REPORT'},[channel.port2]);
    });
  }
  function waitForWorkerInstall(registration,timeout=90000) {
    return new Promise((resolve,reject)=>{
      const started=Date.now(); let lastState='';
      const poll=()=>{
        const waiting=registration.waiting;
        if(waiting){resolve(waiting);return;}
        const installing=registration.installing;
        const worker=installing||registration.active;
        if(installing && installing.state!==lastState){lastState=installing.state;status(`حالة تنزيل ملفات الإصدار: ${lastState}`);}
        if(!installing && registration.active){
          if(Date.now()-started>2500){reject(new Error('لم ينشئ الخادم إصدارًا جديدًا. تأكد من نشر release.json وملف sw.js وموارد الإصدار معًا.'));return;}
        }
        if(Date.now()-started>timeout){reject(new Error('انتهت مهلة تنزيل التحديث. الإصدار الحالي ما زال محفوظًا.'));return;}
        setTimeout(poll,250);
      };
      poll();
    });
  }
  async function applyUpdate() {
    if(state.applying || !state.updateAvailable)return;
    if(!window.confirm('سيتم تنزيل ملفات الإصدار الجديد ثم إعادة تحميل البرنامج. لا تبدأ التحديث أثناء حفظ فاتورة أو تحصيل أو عملية مالية. هل تريد المتابعة؟')) return;
    if(navigator.onLine===false){status('يلزم اتصال بالإنترنت لتنزيل التحديث. يمكنك الاستمرار في العمل دون اتصال بالإصدار الحالي.');return;}
    const registration=await navigator.serviceWorker?.getRegistration(new URL('./',document.baseURI).href).catch(()=>null);
    if(!registration){status('لم يتم العثور على Service Worker لهذا التطبيق. افتح الموقع مرة واحدة عبر HTTPS ثم أعد المحاولة.');return;}
    state.applying=true;state.progress=0;state.error=null;renderModal();setProgress(1,'جارٍ التحقق من ملفات التحديث…');
    const messageHandler=event=>{
      const data=event.data||{};
      if(data.type==='BAKRY_UPDATE_PROGRESS' && String(data.release||'')===String(state.manifest?.displayVersion||`V${state.manifest?.version||''}`)) {
        setProgress(data.percent,`تنزيل الموارد ${data.processed} من ${data.total}`);
      }
      if(data.type==='BAKRY_UPDATE_READY') {setProgress(100,'اكتمل تنزيل الملفات والتحقق منها.');status('تم تجهيز التحديث؛ جارٍ تفعيل الإصدار الجديد…');}
      if(data.type==='BAKRY_UPDATE_FAILED') status(`فشل تجهيز التحديث: ${data.message||'خطأ غير محدد'}`);
    };
    navigator.serviceWorker.addEventListener('message',messageHandler);
    try {
      await registration.update();
      let waiting=registration.waiting;
      if(!waiting) waiting=await waitForWorkerInstall(registration,120000);
      const report=await queryPrecacheReport(waiting,8000);
      if(!report?.readyForOffline || Number(report.requiredFailed||0)>0) throw new Error(`لم يكتمل تجهيز كل الملفات المطلوبة (${report?.requiredFailed??'غير معروف'} فشل). لم يتم تفعيل الإصدار الجديد.`);
      setProgress(100,'تم تنزيل الملفات والتحقق من متطلبات التشغيل.');
      status('تم التحقق من اكتمال ملفات الإصدار.');
      const previousActive=registration.active;
      const controllerChanged=new Promise(resolve=>{
        const timer=setTimeout(()=>resolve(false),30000);
        navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timer);resolve(true);},{once:true});
      });
      sendWorkerMessage(waiting,{type:'BAKRY_ACTIVATE_UPDATE',expectedRelease:state.manifest?.displayVersion||`V${state.manifest?.version}`});
      status('جارٍ تفعيل التحديث وإعادة تحميل البرنامج تلقائيًا…');
      // The active registration must change and the page must receive controllerchange.
      const activated=await controllerChanged;
      if(!activated || (previousActive && registration.active===previousActive)) throw new Error('لم يكتمل انتقال المتصفح إلى عامل التحديث الجديد. الإصدار السابق ما زال نشطًا؛ أعد المحاولة.');
      setBadge(false);
    } catch(error) {
      state.error=String(error?.message||error);
      state.applying=false;renderModal();status(`${state.error} لم يتم حذف قاعدة SQLite أو النسخ الاحتياطية.`);
    } finally {navigator.serviceWorker.removeEventListener('message',messageHandler);}
  }
  function bindVersionControl(){
    badge=document.querySelector('.sidebar-build-version'); if(!badge)return;
    badge.addEventListener('click',openModal);
    badge.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openModal();}});
    badge.setAttribute('role','button');badge.setAttribute('tabindex','0');
  }
  function init(){
    bindVersionControl();
    checkForUpdate({silent:true});
    window.addEventListener('online',()=>checkForUpdate({silent:true}));
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkForUpdate({silent:true});});
    checkTimer=setInterval(()=>{if(document.visibilityState==='visible')checkForUpdate({silent:true});},CHECK_INTERVAL_MS);
  }
  window.BakryReleaseUpdater=Object.freeze({checkForUpdate,open:openModal,compareVersions,state});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
