/* Bakry ERP manual-only updater — V9.4.20 R6.4 HF64 with native Windows installer flow. */
(() => {
  'use strict';
  const MANIFEST_URL = new URL('./release.json', document.baseURI || location.href);
  const state = {
    manifest: null, updateAvailable: false, checked: false, checking: false,
    applying: false, error: null, progress: 0
  };
  let modal = null;
  let versionControl = null;

  function isDesktopInfoOnly() { return window.BakryDesktopRuntime?.isDesktop === true; }

  function currentVersion() {
    return String(window.BakryAppRelease?.version || document.documentElement.dataset.releaseVersion || 'V0.0.0').replace(/^V/i, '');
  }
  function currentHotfixRevision() {
    return Math.max(0, Number(window.BakryAppRelease?.hotfixRevision) || 0);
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
  function setBadge(available) {
    if (isDesktopInfoOnly()) available = false;
    state.updateAvailable = Boolean(available);
    if (!versionControl) return;
    versionControl.classList.toggle('has-update', state.updateAvailable);
    versionControl.setAttribute('role', 'button');
    versionControl.setAttribute('tabindex', '0');
    versionControl.setAttribute('aria-label', state.updateAvailable
      ? `يتوفر تحديث ${state.manifest?.displayVersion || `V${state.manifest?.version || ''}`}؛ افتح تفاصيل التحديث`
      : (isDesktopInfoOnly() ? 'عرض الإصدار وسجل التغييرات' : 'عرض الإصدار وفحص التحديثات عند الطلب'));
  }
  function status(message) {
    if (modal) modal.querySelector('[data-release-status]').textContent = String(message || '');
  }
  function createModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'bakry-release-backdrop';
    modal.id = 'bakry-release-updater';
    if (isDesktopInfoOnly()) {
      const notes = window.BakryAppRelease?.notes || [];
      modal.innerHTML = `
        <section class="bakry-release-dialog" role="dialog" aria-modal="true" aria-labelledby="bakry-release-title">
          <header class="bakry-release-head"><h3 id="bakry-release-title">معلومات إصدار Bakry ERP</h3><button class="bakry-release-close" type="button" aria-label="إغلاق">×</button></header>
          <div class="bakry-release-body">
            <div class="bakry-release-versions"><div class="bakry-release-version"><small>الإصدار المثبت</small><strong data-current-version>—</strong></div></div>
            <h4 class="bakry-release-notes-title">ما تم في هذا التحديث</h4>
            <ul class="bakry-release-notes" data-release-notes></ul>
            <div class="bakry-release-actions"><button class="bakry-release-button secondary" type="button" data-close-button>إغلاق</button></div>
          </div>
        </section>`;
      document.body.appendChild(modal);
      modal.querySelector('.bakry-release-close').addEventListener('click', closeModal);
      modal.querySelector('[data-close-button]').addEventListener('click', closeModal);
      modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });
      modal.querySelector('[data-current-version]').textContent = `V${currentVersion()}`;
      const list = modal.querySelector('[data-release-notes]');
      notes.forEach(note => { const item = document.createElement('li'); item.textContent = String(note); list.appendChild(item); });
      return modal;
    }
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
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && modal?.classList.contains('is-open') && !state.applying) closeModal();
    });
    return modal;
  }
  function openModal() {
    const element = createModal();
    element.querySelector('[data-current-version]').textContent = `V${currentVersion()}`;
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
    if (isDesktopInfoOnly()) {
      const current = modal.querySelector('[data-current-version]');
      if (current) current.textContent = `V${currentVersion()}`;
      return;
    }
    modal.querySelector('[data-current-version]').textContent = `V${currentVersion()}`;
    modal.querySelector('[data-latest-version]').textContent = state.checked
      ? (state.manifest?.displayVersion || `V${state.manifest?.version || currentVersion()}`) : 'لم يتم الفحص';
    modal.querySelector('[data-release-badge]').hidden = !state.updateAvailable;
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
    if (manifest.hotfixRevision !== undefined && (!Number.isInteger(Number(manifest.hotfixRevision)) || Number(manifest.hotfixRevision) < 0)) {
      throw new Error('رقم إصلاح Hotfix الداخلي غير صالح.');
    }
    return manifest;
  }
  async function fetchManifestManually(headerName = 'X-Bakry-Manual-Release-Check') {
    if (navigator.onLine === false) throw new Error('لا يوجد اتصال بالإنترنت. الإصدار الحالي يستمر في العمل محليًا.');
    if (window.BakryDesktopRuntime?.isDesktop === true) {
      return validateManifestForUpdate(await window.BakryDesktopRuntime.fetchUpdateManifest());
    }
    const response = await fetch(MANIFEST_URL.href, {
      method: 'GET', cache: 'no-store', credentials: 'same-origin',
      headers: { Accept: 'application/json', [headerName]: '1' }
    });
    if (!response.ok) throw new Error(`تعذر فحص التحديثات (HTTP ${response.status}).`);
    return validateManifestForUpdate(await response.json());
  }
  async function checkForUpdate(options = {}) {
    if (isDesktopInfoOnly()) return null;
    if (state.checking || state.applying || options.manual !== true) return state.manifest;
    state.checking = true; state.error = null; renderModal();
    status('جارٍ تنفيذ الفحص اليدوي الذي طلبته الآن فقط. لم يبدأ تنزيل أي ملف.');
    try {
      const manifest = await fetchManifestManually();
      state.manifest = manifest; state.checked = true;
      const comparison = compareVersions(manifest.version, currentVersion());
      const sameVersionHotfix = comparison === 0 && Number(manifest.hotfixRevision || 0) > currentHotfixRevision();
      state.updateAvailable = comparison > 0 || sameVersionHotfix;
      setBadge(state.updateAvailable);
      status(state.updateAvailable
        ? (sameVersionHotfix
          ? `يتوفر إصلاح داخلي جديد لنفس الإصدار ${manifest.displayVersion || `V${manifest.version}`} (Hotfix ${manifest.hotfixRevision}). لم يتغير رقم الإصدار؛ اضغط «تنزيل وتحديث» عند استعدادك.`
          : `يوجد إصدار أحدث (${manifest.displayVersion || `V${manifest.version}`}). لم يتم تنزيل أي ملف؛ اضغط «تنزيل وتحديث» عند استعدادك.`)
        : comparison === 0
          ? `البرنامج محدث بالفعل. الإصدار المثبت والمتاح هو ${manifest.displayVersion || `V${manifest.version}`} وإصلاحه الداخلي ${Math.max(currentHotfixRevision(), Number(manifest.hotfixRevision || 0))}.`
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
  function waitForWaitingWorker(registration, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      let lastInstalling = null;
      let timer = null;
      let settled = false;
      const finish = (error, worker) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        error ? reject(error) : resolve(worker || null);
      };
      const poll = () => {
        if (settled) return;
        if (registration.waiting) return finish(null, registration.waiting);
        const installing = registration.installing;
        if (installing && installing !== lastInstalling) {
          lastInstalling = installing;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'redundant') finish(new Error('فشل تثبيت جسر التحديث. لم يتم تغيير الإصدار أو البيانات الحالية.'));
          });
        }
        if (!installing && Date.now() - started >= 5000) return finish(null, null);
        if (Date.now() - started >= timeoutMs) return finish(new Error('انتهت مهلة تجهيز جسر التحديث القديم. الإصدار الحالي ما زال نشطًا.'));
        timer = setTimeout(poll, 250);
      };
      poll();
    });
  }
  function waitForLegacyUpdate(release, timeoutMs = 15 * 60 * 1000) {
    return new Promise((resolve, reject) => {
      const expected = String(release || '').replace(/^V/i, '');
      let settled = false;
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        navigator.serviceWorker.removeEventListener('message', onMessage);
        error ? reject(error) : resolve(result);
      };
      const timer = setTimeout(() => finish(new Error('انتهت مهلة تنزيل الإصدار عبر جسر التوافق. الإصدار السابق ما زال محفوظًا.')), timeoutMs);
      const onMessage = event => {
        const data = event.data || {};
        const received = String(data.release || '').replace(/^V/i, '');
        if (data.type === 'BAKRY_UPDATE_PROGRESS' && (!received || received === expected)) {
          const label = data.url ? `تنزيل والتحقق من ${data.url}` : 'تنزيل ملفات الإصدار القديم التوافق';
          setProgress(Math.min(99, Number(data.percent) || 0), `${label} (${data.processed || 0}/${data.total || 0})`);
        }
        if (data.type === 'BAKRY_UPDATE_FAILED' && (!received || received === expected)) {
          finish(new Error(data.message || 'فشل تنزيل ملفات الإصدار عبر جسر التوافق.'));
        }
        if (data.type === 'BAKRY_UPDATE_READY' && received === expected) finish(null, data);
      };
      navigator.serviceWorker.addEventListener('message', onMessage);
    });
  }
  function waitForControllerChange(timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        navigator.serviceWorker.removeEventListener('controllerchange', onChange);
        reject(new Error('اكتمل تجهيز الإصدار لكن المتصفح لم ينقل التحكم إلى عامل التحديث. أعد فتح التطبيق للتحقق من الإصدار.'));
      }, timeoutMs);
      const onChange = () => { clearTimeout(timer); resolve(true); };
      navigator.serviceWorker.addEventListener('controllerchange', onChange, { once: true });
    });
  }
  async function applyStableWorkerUpdate(worker, manifest) {
    const ready = await sendWithPort(worker, { type: 'BAKRY_PREPARE_UPDATE', manifest }, progress => {
      const label = progress.url ? `تنزيل والتحقق من ${progress.url}` : 'تنزيل والتحقق من موارد الإصدار الجديد';
      setProgress(Math.min(99, Number(progress.percent) || 0), `${label} (${progress.processed || 0}/${progress.total || manifest.assets.resources.length})`);
    });
    if (ready.type !== 'ready' || !ready.report?.readyForOffline || Number(ready.report.requiredFailed || 0) > 0) {
      throw new Error('لم يكتمل تنزيل والتحقق من كل الموارد المطلوبة. الإصدار السابق ما زال نشطًا.');
    }
    setProgress(100, 'اكتمل تنزيل والتحقق من جميع الملفات.');
    status('تم التحقق من الإصدار الجديد. جارٍ اعتماد مجموعة الملفات الجديدة.');
    const activated = await sendWithPort(worker, { type: 'BAKRY_ACTIVATE_PREPARED', manifest }, null, 30000);
    if (activated.type !== 'activated' || !activated.activated) throw new Error('تعذر اعتماد الإصدار الجديد؛ سيظل الإصدار السابق محفوظًا.');
    setBadge(false);
    status('تم تفعيل الإصدار الجديد. جارٍ إعادة فتح الواجهة من النسخة المحلية الجديدة…');
    setTimeout(() => location.reload(), 650);
  }
  async function applyLegacyWorkerUpdate(registration, waiting, manifest) {
    const report = await sendWithPort(waiting, { type: 'BAKRY_GET_PRECACHE_REPORT' }, null, 10000).catch(() => null);
    if (!report) throw new Error('عامل التحديث القديم لا يعلن تقرير التوافق المطلوب. لم يتم تغيير الإصدار الحالي.');
    if (report.migrationPending || report.legacyBridge) {
      const completed = waitForLegacyUpdate(manifest.displayVersion || `V${manifest.version}`);
      const controllerChanged = waitForControllerChange();
      // Preserve the legacy message contract: several installed releases send this
      // event without a MessagePort and wait for BAKRY_UPDATE_READY/controllerchange.
      waiting.postMessage({ type: 'BAKRY_ACTIVATE_UPDATE', expectedRelease: manifest.displayVersion || `V${manifest.version}` });
      const [ready] = await Promise.all([completed, controllerChanged]);
      setProgress(100, 'اكتمل تنزيل والتحقق من ملفات الإصدار عبر جسر التوافق.');
      status('تم تجهيز الإصدار القديم للانتقال المباشر. جارٍ تفعيل الإصدار الجديد…');
      setBadge(false);
      state.applying = false;
      setTimeout(() => location.reload(), 250);
      return ready;
    }
    if (report.readyForOffline) {
      const controllerChanged = waitForControllerChange();
      waiting.postMessage({ type: 'BAKRY_ACTIVATE_UPDATE', expectedRelease: manifest.displayVersion || `V${manifest.version}` });
      await controllerChanged;
      setBadge(false);
      state.applying = false;
      setTimeout(() => location.reload(), 250);
      return report;
    }
    throw new Error('عامل التحديث المثبت لم يكتمل تقريره. الإصدار الحالي لم يتغير.');
  }
  async function applyUpdate() {
    if (state.applying || !state.updateAvailable || !state.checked || !state.manifest) return;
    if (window.BakryDesktopRuntime?.isDesktop === true) {
      if (navigator.onLine === false) { status('يلزم اتصال بالإنترنت لتنزيل التحديث. الإصدار المثبت وبيانات SQLite يظلان كما هما.'); return; }
      const native = window.BakryDesktopBridge;
      if (!native?.getLatestInstallerInfo || !native?.downloadLatestInstaller || !native?.getDownloadProgress || !native?.launchDownloadedInstaller) {
        status('مكوّن تنزيل وتحديث Windows غير متاح داخل هذه الحزمة. لم يتم تغيير الإصدار المثبت.'); return;
      }
      if (!window.confirm('سيتم الآن جلب مثبت أحدث إصدار Windows المتوافق مع جهازك، ثم اختيار مكان حفظه والتحقق من SHA-256. بعد اكتمال التنزيل يمكنك تثبيته فورًا. تظل قاعدة SQLite والنسخ الاحتياطية والإعدادات وصور القضايا خارج مجلد البرنامج ولن يستبدلها التحديث. هل تريد المتابعة؟')) return;
      state.applying = true; state.error = null; state.progress = 0; renderModal();
      try {
        status('جارٍ التحقق من أحدث إصدار Windows المنشور ومن توافقه مع معمارية جهازك…');
        const info = await native.getLatestInstallerInfo();
        if (!info?.available || !info?.assetName || !/^[a-f0-9]{64}$/i.test(String(info.sha256 || ''))) {
          throw new Error('بيانات المثبت المنشور أو بصمة SHA-256 غير مكتملة. رفضنا التنزيل لحماية البرنامج الحالي.');
        }
        const expectedVersion = String(state.manifest.version || '');
        if (info.version && info.version !== expectedVersion) {
          throw new Error(`بيان الإصدار يشير إلى V${expectedVersion} لكن أحدث مثبت منشور هو V${info.version}. لن ننزل ملفًا لا يطابق بيان الإصدار؛ انشر المثبت الموافق أولًا.`);
        }
        status(`تم التحقق من توافق المثبت ${info.assetName}. اختر مكان حفظ الملف في النافذة التالية.`);
        setProgress(0, 'بانتظار اختيار مكان حفظ مثبت Windows…');
        const downloadPromise = native.downloadLatestInstaller();
        let downloadSettled = false;
        downloadPromise.finally(() => { downloadSettled = true; }).catch(() => {});
        while (!downloadSettled) {
          await new Promise(resolve => setTimeout(resolve, 450));
          const progress = await native.getDownloadProgress().catch(() => null);
          if (progress) {
            const label = progress.message || 'جارٍ تنزيل مثبت Windows والتحقق منه…';
            const percent = Number(progress.percent || 0);
            setProgress(percent, progress.total ? `${label} (${(Number(progress.received||0)/1048576).toFixed(1)} / ${(Number(progress.total||0)/1048576).toFixed(1)} MB)` : label);
          }
        }
        const downloaded = await downloadPromise;
        if (downloaded?.cancelled) {
          status('تم إلغاء اختيار مكان الحفظ. لم يتم تنزيل أو تثبيت أي تحديث، والإصدار الحالي يعمل دون تغيير.');
          return;
        }
        if (!downloaded?.downloaded || downloaded.verified !== true) throw new Error('لم يكتمل تنزيل المثبت أو التحقق من SHA-256. لم يتم تشغيل أي ملف.');
        setProgress(100, 'اكتمل التنزيل والتحقق من SHA-256.');
        status(`تم تنزيل ${downloaded.name} والتحقق من سلامته.
المكان: ${downloaded.path}
حجم الملف: ${(Number(downloaded.size||0)/1048576).toFixed(1)} MB
هل تريد تشغيل المثبت الآن؟`);
        const installNow = window.confirm(`اكتمل تنزيل المثبت والتحقق من SHA-256.

${downloaded.path}

هل تريد إغلاق Bakry ERP وتشغيل برنامج التثبيت الآن؟ يمكنك اختيار Cancel لتثبيته لاحقًا يدويًا.`);
        if (installNow) {
          const launched = await native.launchDownloadedInstaller();
          if (!launched?.started) throw new Error('تعذر تشغيل المثبت. ملف التنزيل ما زال محفوظًا ويمكن تشغيله يدويًا.');
          status('تم تشغيل مثبت Windows. سيغلق البرنامج لإتمام التحديث، وتظل بيانات المستخدم محفوظة خارج مجلد التثبيت.');
        } else {
          status('تم حفظ المثبت والتحقق منه. لم يتم إغلاق البرنامج أو تثبيت التحديث. يمكنك تشغيل ملف Setup لاحقًا من المكان الذي اخترته.');
          native.notify?.('تم تنزيل مثبت Bakry ERP والتحقق منه بنجاح.');
        }
        setBadge(false);
      } catch (error) {
        state.error = String(error?.message || error);
        status(`${state.error}
لم يتم استبدال البرنامج الحالي أو حذف بيانات SQLite أو النسخ الاحتياطية.`);
      } finally { state.applying = false; renderModal(); }
      return;
    }
    if (!window.confirm('سيتم تجهيز التحديث بعد موافقتك، والتحقق من جميع ملفاته قبل التبديل. سيظل الإصدار الحالي وبياناتك محفوظين عند أي فشل. هل تريد المتابعة؟')) return;
    if (navigator.onLine === false) { status('يلزم اتصال بالإنترنت لتنزيل التحديث. الإصدار الحالي يعمل دون اتصال.'); return; }
    if (!('serviceWorker' in navigator)) { status('المتصفح لا يدعم خدمة التحديث الآمن.'); return; }
    const registration = await navigator.serviceWorker.getRegistration(new URL('./', document.baseURI).href).catch(() => null);
    if (!registration) { status('لم يتم العثور على تسجيل Service Worker. افتح الموقع عبر HTTPS ثم أعد المحاولة.'); return; }
    state.applying = true; state.error = null; state.progress = 0; renderModal();
    setProgress(1, 'جارٍ تجهيز مسار التحديث المباشر…');
    try {
      const manifest = state.manifest;
      // This update check is deliberately inside the explicit, user-approved action.
      // Old installations may need a bridge worker before they can understand the new cache protocol.
      await registration.update();
      const waiting = await waitForWaitingWorker(registration);
      if (waiting) {
        await applyLegacyWorkerUpdate(registration, waiting, manifest);
        return;
      }
      const worker = navigator.serviceWorker.controller || registration.active;
      if (!worker) throw new Error('لم يتوفر عامل تحديث نشط أو منتظر. أعد فتح الموقع ثم كرر الفحص اليدوي.');
      await applyStableWorkerUpdate(worker, manifest);
    } catch (error) {
      state.error = String(error?.message || error); state.applying = false; renderModal();
      status(`${state.error} لم يتم حذف SQLite أو IndexedDB أو الاشتراكات أو النسخ الاحتياطية. الإصدار السابق ما زال محفوظًا.`);
    }
  }

  function bindVersionControl() {
    versionControl = document.querySelector('.sidebar-build-version');
    if (!versionControl) return;
    versionControl.setAttribute('aria-label', isDesktopInfoOnly() ? 'عرض الإصدار وسجل التغييرات' : (isDesktopInfoOnly() ? 'عرض الإصدار وسجل التغييرات' : 'عرض الإصدار وفحص التحديثات عند الطلب'));
    versionControl.addEventListener('click', openModal);
    versionControl.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openModal(); }
    });
    setBadge(false);
  }
  function init() {
    // Desktop opens a local release-information panel only; no GitHub or update check is invoked.
    // Browser/PWA retains the existing explicitly requested update flow.
    bindVersionControl();
  }
  window.BakryReleaseUpdater = Object.freeze({ checkForUpdate, open: openModal, compareVersions, state });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
