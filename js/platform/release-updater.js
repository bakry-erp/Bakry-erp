/* Bakry ERP manual updater + optional isolated version discovery — V9.4.4 R4.8. */
(() => {
  'use strict';
  const MANIFEST_URL = new URL('./release.json', document.baseURI || location.href);
  const BACKGROUND_KEY = 'bakry_release_background_check_enabled_v1';
  const BACKGROUND_LAST_KEY = 'bakry_release_background_check_last_at_v1';
  const BACKGROUND_INTERVAL_MS = 24 * 60 * 60 * 1000;
  const state = {
    manifest: null, updateAvailable: false, checked: false, checking: false,
    applying: false, error: null, progress: 0, backgroundEnabled: false
  };
  let modal = null;
  let versionControl = null;
  let backgroundTimer = null;
  let visibilityBound = false;

  function currentVersion() {
    return String(window.BakryAppRelease?.version || document.documentElement.dataset.releaseVersion || 'V0.0.0').replace(/^V/i, '');
  }
  function parseVersion(value) {
    const match = String(value || '').trim().replace(/^V/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
    return match ? match.slice(1, 4).map(Number) : null;
  }
  function compareVersions(left, right) {
    const a = parseVersion(left), b = parseVersion(right);
    if (!a || !b) return 0;
    for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
    return 0;
  }
  function readBackgroundFlag() {
    try { return localStorage.getItem(BACKGROUND_KEY) === '1'; } catch (_) { return false; }
  }
  function setBadge(available) {
    state.updateAvailable = Boolean(available);
    if (!versionControl) return;
    versionControl.classList.toggle('has-update', state.updateAvailable);
    versionControl.setAttribute('role', 'button');
    versionControl.setAttribute('tabindex', '0');
    versionControl.setAttribute('aria-label', state.updateAvailable
      ? `يتوفر تحديث ${state.manifest?.displayVersion || `V${state.manifest?.version || ''}`}؛ افتح تفاصيل التحديث`
      : 'عرض الإصدار وفحص التحديثات عند الطلب');
  }
  function status(message) {
    if (modal) modal.querySelector('[data-release-status]').textContent = String(message || '');
  }
  function createModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'bakry-release-backdrop';
    modal.id = 'bakry-release-updater';
    modal.innerHTML = `
      <section class="bakry-release-dialog" role="dialog" aria-modal="true" aria-labelledby="bakry-release-title">
        <header class="bakry-release-head">
          <h3 id="bakry-release-title">تحديث Bakry ERP</h3>
          <button class="bakry-release-close" type="button" aria-label="إغلاق">×</button>
        </header>
        <div class="bakry-release-body">
          <div class="bakry-release-versions">
            <div class="bakry-release-version"><small>الإصدار المثبت</small><strong data-current-version>—</strong></div>
            <div class="bakry-release-version"><small>أحدث إصدار بعد الفحص</small><strong data-latest-version>لم يتم الفحص</strong></div>
          </div>
          <div class="bakry-release-badge" data-release-badge hidden>يتوفر تحديث جديد</div>
          <label class="bakry-release-background-option"><input type="checkbox" data-background-toggle> <span>فحص خلفي اختياري بعد استقرار البرنامج (اكتشاف رقم الإصدار فقط، دون تنزيل)</span></label>
          <ul class="bakry-release-notes" data-release-notes></ul>
          <div class="bakry-release-progress-wrap" data-progress-wrap>
            <div class="bakry-release-progress-meta"><span data-progress-label>بانتظار طلب التحديث…</span><strong data-progress-value>0%</strong></div>
            <div class="bakry-release-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-progress-bar></span></div>
          </div>
          <div class="bakry-release-status" data-release-status aria-live="polite">
            يعمل البرنامج من الإصدار المحلي المثبت. لا يتصل بخادم التحديثات عند الفتح أو Reload.
          </div>
          <div class="bakry-release-actions">
            <button class="bakry-release-button primary" type="button" data-check-button>فحص التحديثات</button>
            <button class="bakry-release-button primary" type="button" data-update-button hidden>تنزيل وتحديث</button>
            <button class="bakry-release-button secondary" type="button" data-close-button>إغلاق</button>
          </div>
        </div>
      </section>`;
    document.body.appendChild(modal);
    modal.querySelector('.bakry-release-close').addEventListener('click', closeModal);
    modal.querySelector('[data-close-button]').addEventListener('click', closeModal);
    modal.addEventListener('click', event => { if (event.target === modal && !state.applying) closeModal(); });
    modal.querySelector('[data-check-button]').addEventListener('click', () => checkForUpdate({ manual: true }));
    modal.querySelector('[data-update-button]').addEventListener('click', applyUpdate);
    const toggle = modal.querySelector('[data-background-toggle]');
    toggle.checked = state.backgroundEnabled;
    toggle.addEventListener('change', () => {
      state.backgroundEnabled = toggle.checked;
      try { localStorage.setItem(BACKGROUND_KEY, state.backgroundEnabled ? '1' : '0'); } catch (_) {}
      if (state.backgroundEnabled) scheduleBackgroundCheck(180000);
      else { clearTimeout(backgroundTimer); backgroundTimer = null; }
      status(state.backgroundEnabled
        ? 'تم تفعيل الفحص الخلفي الاختياري. سيعمل بعد استقرار البرنامج، ويقرأ بيان الإصدار فقط دون تنزيل أو تغيير أي ملف.'
        : 'الفحص الخلفي متوقف. يمكنك فحص التحديثات يدويًا من هذه النافذة في أي وقت.');
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && modal?.classList.contains('is-open') && !state.applying) closeModal();
    });
    return modal;
  }
  function openModal() {
    const element = createModal();
    element.querySelector('[data-current-version]').textContent = `V${currentVersion()}`;
    element.querySelector('[data-background-toggle]').checked = state.backgroundEnabled;
    renderModal();
    element.classList.add('is-open');
    element.querySelector('.bakry-release-close').focus();
    // Opening the version panel is local-only; the user must press Check.
  }
  function closeModal() { if (!state.applying) modal?.classList.remove('is-open'); }
  function setProgress(percent, label) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    state.progress = value;
    if (!modal) return;
    modal.querySelector('[data-progress-wrap]').classList.add('is-visible');
    modal.querySelector('[data-progress-value]').textContent = `${Math.round(value)}%`;
    modal.querySelector('[data-progress-label]').textContent = label || 'جارٍ تنزيل ملفات التحديث…';
    modal.querySelector('[data-progress-bar]').style.width = `${value}%`;
    modal.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(Math.round(value)));
  }
  function renderModal() {
    if (!modal) return;
    modal.querySelector('[data-current-version]').textContent = `V${currentVersion()}`;
    modal.querySelector('[data-latest-version]').textContent = state.checked
      ? (state.manifest?.displayVersion || `V${state.manifest?.version || currentVersion()}`) : 'لم يتم الفحص';
    modal.querySelector('[data-release-badge]').hidden = !state.updateAvailable;
    modal.querySelector('[data-background-toggle]').checked = state.backgroundEnabled;
    const notes = modal.querySelector('[data-release-notes]');
    notes.replaceChildren();
    (state.updateAvailable ? (state.manifest?.notes || []) : []).forEach(note => {
      const item = document.createElement('li'); item.textContent = String(note); notes.appendChild(item);
    });
    const check = modal.querySelector('[data-check-button]');
    check.disabled = state.checking || state.applying;
    check.hidden = state.updateAvailable;
    check.textContent = state.checking ? 'جارٍ الفحص…' : 'فحص التحديثات';
    const update = modal.querySelector('[data-update-button]');
    update.hidden = !state.updateAvailable;
    update.disabled = state.applying || state.checking;
    update.textContent = state.applying ? 'جارٍ تنزيل وتحديث الملفات…' : 'تنزيل وتحديث';
    if (state.error) status(state.error);
  }
  function validateManifestForUpdate(manifest) {
    if (!manifest || !parseVersion(manifest.version) || !manifest.workerBuild
      || !Number.isInteger(Number(manifest.workerProtocol)) || !Array.isArray(manifest.assets?.resources)) {
      throw new Error('بيان الإصدار لا يحتوي هوية أو قائمة موارد صالحة.');
    }
    const resources = manifest.assets.resources;
    if (resources.length < 20 || Number(manifest.assets.resourceCount) !== resources.length) {
      throw new Error('قائمة موارد التحديث غير مكتملة أو أن عدد الموارد لا يطابق البيان. لم يبدأ التنزيل.');
    }
    const seen = new Set();
    for (const entry of resources) {
      const url = String(entry?.url || '');
      if (!url.startsWith('./') || url.startsWith('/') || url.includes('..') || url.includes('\\')) {
        throw new Error(`مسار مورد غير صالح: ${url || '(فارغ)'}. لم يبدأ التنزيل.`);
      }
      if (seen.has(url)) throw new Error(`بيان التحديث يحتوي مسار مورد مكررًا: ${url}. لم يبدأ التنزيل؛ الإصدار الحالي ما زال آمنًا.`);
      seen.add(url);
      if (!/^[a-f0-9]{64}$/i.test(String(entry.sha256 || ''))) throw new Error(`بصمة SHA-256 غير صالحة للمورد: ${url}.`);
    }
    if (manifest.displayVersion !== `V${manifest.version}` || manifest.invoiceVersion !== manifest.displayVersion) {
      throw new Error('رقم الإصدار المركزي أو إصدار الفاتورة غير متطابق في بيان التحديث.');
    }
    return manifest;
  }
  async function fetchManifestManually(headerName = 'X-Bakry-Manual-Release-Check') {
    if (navigator.onLine === false) throw new Error('لا يوجد اتصال بالإنترنت. الإصدار الحالي يستمر في العمل محليًا.');
    const response = await fetch(MANIFEST_URL.href, {
      method: 'GET', cache: 'no-store', credentials: 'same-origin',
      headers: { Accept: 'application/json', [headerName]: '1' }
    });
    if (!response.ok) throw new Error(`تعذر فحص التحديثات (HTTP ${response.status}).`);
    return validateManifestForUpdate(await response.json());
  }
  async function checkForUpdate(options = {}) {
    if (state.checking || state.applying || options.manual !== true) return state.manifest;
    state.checking = true; state.error = null; renderModal();
    status('جارٍ تنفيذ الفحص اليدوي الذي طلبته الآن فقط. لم يبدأ تنزيل أي ملف.');
    try {
      const manifest = await fetchManifestManually();
      state.manifest = manifest; state.checked = true;
      const comparison = compareVersions(manifest.version, currentVersion());
      state.updateAvailable = comparison > 0;
      setBadge(state.updateAvailable);
      status(state.updateAvailable
        ? `يوجد إصدار أحدث (${manifest.displayVersion || `V${manifest.version}`}). لم يتم تنزيل أي ملف؛ اضغط «تنزيل وتحديث» عند استعدادك.`
        : comparison === 0
          ? `البرنامج محدث بالفعل. الإصدار المثبت والمتاح هو ${manifest.displayVersion || `V${manifest.version}`}.`
          : `الإصدار الموجود على الخادم أقدم من الإصدار المثبت (${currentVersion()})؛ لن يتم الرجوع إلى إصدار أقدم.`);
      renderModal();
      return manifest;
    } catch (error) {
      state.error = String(error?.message || error); state.checked = false; state.updateAvailable = false; setBadge(false);
      status(`${state.error} لم يتم تنزيل أو تفعيل أي ملف. سيستمر الإصدار المثبت في العمل.`);
      return null;
    } finally { state.checking = false; renderModal(); }
  }
  function sendWithPort(worker, message, onProgress = null, timeoutMs = 15 * 60 * 1000) {
    return new Promise((resolve, reject) => {
      if (!worker || typeof MessageChannel !== 'function') return reject(new Error('لا يوجد Service Worker نشط يدعم التحديث اليدوي.'));
      const channel = new MessageChannel();
      const timer = setTimeout(() => { channel.port1.close(); reject(new Error('انتهت مهلة تجهيز التحديث؛ سيظل الإصدار السابق نشطًا.')); }, timeoutMs);
      channel.port1.onmessage = event => {
        const data = event.data || {};
        if (data.type === 'progress') { try { onProgress?.(data); } catch (_) {} return; }
        clearTimeout(timer); channel.port1.close();
        if (data.type === 'error') reject(new Error(data.message || 'فشل تحديث الموارد.'));
        else resolve(data);
      };
      try { worker.postMessage(message, [channel.port2]); }
      catch (error) { clearTimeout(timer); channel.port1.close(); reject(error); }
    });
  }
  async function applyUpdate() {
    if (state.applying || !state.updateAvailable || !state.checked || !state.manifest) return;
    if (!window.confirm('سيتم تنزيل الإصدار الجديد بعد موافقتك، والتحقق من جميع موارده قبل التبديل. سيظل الإصدار الحالي نشطًا عند أي فشل. هل تريد المتابعة؟')) return;
    if (navigator.onLine === false) { status('يلزم اتصال بالإنترنت لتنزيل التحديث. الإصدار الحالي يعمل دون اتصال.'); return; }
    const registration = await navigator.serviceWorker?.getRegistration(new URL('./', document.baseURI).href).catch(() => null);
    const worker = navigator.serviceWorker?.controller || registration?.active || null;
    if (!worker) { status('لم يتم العثور على Service Worker نشط. افتح التطبيق باتصال آمن ثم أعد المحاولة.'); return; }
    state.applying = true; state.error = null; state.progress = 0; renderModal();
    setProgress(1, 'جارٍ طلب تنزيل الإصدار الجديد بعد موافقتك…');
    try {
      const manifest = state.manifest;
      const ready = await sendWithPort(worker, { type: 'BAKRY_PREPARE_UPDATE', manifest }, progress => {
        const label = progress.url ? `تنزيل والتحقق من ${progress.url}` : 'تنزيل والتحقق من موارد الإصدار الجديد';
        setProgress(Math.min(99, Number(progress.percent) || 0), `${label} (${progress.processed || 0}/${progress.total || manifest.assets.resources.length})`);
      });
      if (ready.type !== 'ready' || !ready.report?.readyForOffline || Number(ready.report.requiredFailed || 0) > 0) {
        throw new Error('لم يكتمل تنزيل والتحقق من كل الموارد المطلوبة. الإصدار السابق ما زال نشطًا.');
      }
      setProgress(100, 'اكتمل تنزيل والتحقق من جميع الملفات.');
      status('تم التحقق من الإصدار الجديد. جارٍ تحويل cache النشط بعد اكتمال التنزيل.');
      const activated = await sendWithPort(worker, { type: 'BAKRY_ACTIVATE_PREPARED', manifest }, null, 30000);
      if (activated.type !== 'activated' || !activated.activated) throw new Error('تعذر اعتماد الإصدار الجديد؛ سيظل الإصدار السابق محفوظًا.');
      setBadge(false);
      status('تم تفعيل الإصدار الجديد. جارٍ إعادة فتح الواجهة من النسخة المحلية الجديدة…');
      setTimeout(() => location.reload(), 650);
    } catch (error) {
      state.error = String(error?.message || error); state.applying = false; renderModal();
      status(`${state.error} لم يتم تغيير الكاش النشط أو قاعدة SQLite أو النسخ الاحتياطية. الإصدار السابق ما زال هو الإصدار المستخدم.`);
    }
  }

  function backgroundCheckDue() {
    try { const last = Number(localStorage.getItem(BACKGROUND_LAST_KEY) || 0); return !last || Date.now() - last >= BACKGROUND_INTERVAL_MS; }
    catch (_) { return true; }
  }
  function backgroundNetworkSuitable() {
    if (navigator.onLine === false || document.visibilityState === 'hidden') return false;
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const type = String(connection?.effectiveType || '').toLowerCase();
    return connection?.saveData !== true && !['slow-2g', '2g'].includes(type);
  }
  function runBackgroundCheck() {
    if (!state.backgroundEnabled || !backgroundCheckDue() || !backgroundNetworkSuitable()) return;
    try { localStorage.setItem(BACKGROUND_LAST_KEY, String(Date.now())); } catch (_) {}
    let worker;
    try {
      worker = new Worker(new URL('./js/platform/release-check.worker.js', document.baseURI), { type: 'module', name: 'bakry-release-discovery' });
    } catch (_) { return; }
    const timer = setTimeout(() => { try { worker.terminate(); } catch (_) {} }, 4500);
    worker.onmessage = event => {
      clearTimeout(timer);
      try { worker.terminate(); } catch (_) {}
      const result = event.data || {};
      if (!result.ok || !result.manifest) return;
      const manifest = result.manifest;
      if (compareVersions(manifest.version, currentVersion()) > 0) {
        state.manifest = manifest; state.checked = true; setBadge(true); renderModal();
      }
    };
    worker.onerror = () => { clearTimeout(timer); try { worker.terminate(); } catch (_) {} };
    worker.postMessage({ url: MANIFEST_URL.href, timeoutMs: 3500 });
  }
  function scheduleBackgroundCheck(delay = 180000) {
    clearTimeout(backgroundTimer); backgroundTimer = null;
    if (!state.backgroundEnabled || !backgroundCheckDue()) return;
    backgroundTimer = setTimeout(() => {
      backgroundTimer = null;
      if (!backgroundNetworkSuitable()) {
        if (!visibilityBound) {
          visibilityBound = true;
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && state.backgroundEnabled) scheduleBackgroundCheck(30000);
          });
        }
        return;
      }
      runBackgroundCheck();
    }, Math.max(30000, delay));
  }
  function bindVersionControl() {
    versionControl = document.querySelector('.sidebar-build-version');
    if (!versionControl) return;
    versionControl.addEventListener('click', openModal);
    versionControl.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openModal(); }
    });
    setBadge(false);
  }
  function init() {
    state.backgroundEnabled = readBackgroundFlag();
    bindVersionControl();
    window.addEventListener('bakry:app-booted', () => {
      // Optional background discovery starts only after the local app is already
      // running. It is disabled by default and never downloads/activates assets.
      if (state.backgroundEnabled) scheduleBackgroundCheck(180000);
    }, { once: true });
    window.addEventListener('online', () => {
      // Reconnect only schedules a quiet one-shot check when the user explicitly
      // enabled discovery; it never touches business data or the SQLite worker.
      if (state.backgroundEnabled) scheduleBackgroundCheck(30000);
    });
  }
  window.BakryReleaseUpdater = Object.freeze({ checkForUpdate, open: openModal, compareVersions, state });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
