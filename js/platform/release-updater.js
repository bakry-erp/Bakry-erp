/* Bakry ERP strictly manual release updater — V9.4.1 R4.5. */
(() => {
  'use strict';

  const MANIFEST_URL = new URL('./release.json', document.baseURI || location.href);
  const MANIFEST_CACHE_KEY = 'bakry_release_manifest_v1';
  const state = {
    manifest: null,
    updateAvailable: false,
    checked: false,
    checking: false,
    applying: false,
    error: null,
    progress: 0
  };
  let modal = null;
  let versionControl = null;

  function currentVersion() {
    return String(window.BakryAppRelease?.version || document.documentElement.dataset.releaseVersion || 'V0.0.0').replace(/^V/i, '');
  }

  function parseVersion(value) {
    const match = String(value || '').trim().replace(/^V/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
    return match ? match.slice(1, 4).map(Number) : null;
  }

  function compareVersions(left, right) {
    const a = parseVersion(left);
    const b = parseVersion(right);
    if (!a || !b) return 0;
    for (let index = 0; index < 3; index += 1) {
      if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
    }
    return 0;
  }

  function setBadge(available) {
    state.updateAvailable = Boolean(available);
    if (!versionControl) return;
    versionControl.classList.toggle('has-update', state.updateAvailable);
    versionControl.setAttribute('role', 'button');
    versionControl.setAttribute('tabindex', '0');
    versionControl.setAttribute('aria-label', state.updateAvailable
      ? 'يوجد تحديث أحدث بعد الفحص اليدوي. افتح نافذة التحديث'
      : 'عرض إصدار البرنامج وفتح فحص التحديثات اليدوي');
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
            <div class="bakry-release-version"><small>أحدث إصدار بعد الفحص اليدوي</small><strong data-latest-version>لم يتم الفحص</strong></div>
          </div>
          <div class="bakry-release-badge" data-release-badge hidden>يتوفر تحديث جديد</div>
          <ul class="bakry-release-notes" data-release-notes></ul>
          <div class="bakry-release-progress-wrap" data-progress-wrap>
            <div class="bakry-release-progress-meta"><span data-progress-label>جارٍ تجهيز التحديث…</span><strong data-progress-value>0%</strong></div>
            <div class="bakry-release-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-progress-bar></span></div>
          </div>
          <div class="bakry-release-status" data-release-status aria-live="polite">
            يعمل البرنامج حاليًا بالإصدار المثبت دون فحص الشبكة. لا يتم الاتصال بمصدر التحديثات إلا عند ضغط «فحص التحديثات».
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
    modal.addEventListener('click', event => {
      if (event.target === modal && !state.applying) closeModal();
    });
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
    element.querySelector('[data-latest-version]').textContent = state.checked
      ? (state.manifest?.displayVersion || `V${state.manifest?.version || currentVersion()}`)
      : 'لم يتم الفحص';
    renderModal();
    element.classList.add('is-open');
    element.querySelector('.bakry-release-close').focus();
    // Opening the panel is local-only. It must never trigger a fetch or SW update.
  }

  function closeModal() {
    if (state.applying) return;
    modal?.classList.remove('is-open');
  }

  function setProgress(percent, label) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    state.progress = value;
    if (!modal) return;
    const wrap = modal.querySelector('[data-progress-wrap]');
    wrap.classList.add('is-visible');
    modal.querySelector('[data-progress-value]').textContent = `${Math.round(value)}%`;
    modal.querySelector('[data-progress-label]').textContent = label || 'جارٍ تنزيل ملفات التحديث…';
    modal.querySelector('[data-progress-bar]').style.width = `${value}%`;
    modal.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(Math.round(value)));
  }

  function status(message) {
    if (modal) modal.querySelector('[data-release-status]').textContent = String(message || '');
  }

  function renderModal() {
    if (!modal) return;
    const current = `V${currentVersion()}`;
    const latest = state.checked
      ? (state.manifest?.displayVersion || `V${state.manifest?.version || currentVersion()}`)
      : 'لم يتم الفحص';
    modal.querySelector('[data-current-version]').textContent = current;
    modal.querySelector('[data-latest-version]').textContent = latest;
    modal.querySelector('[data-release-badge]').hidden = !state.updateAvailable;
    const notes = modal.querySelector('[data-release-notes]');
    notes.replaceChildren();
    (state.updateAvailable ? (state.manifest?.notes || []) : []).forEach(note => {
      const item = document.createElement('li');
      item.textContent = String(note);
      notes.appendChild(item);
    });
    const checkButton = modal.querySelector('[data-check-button]');
    checkButton.disabled = state.checking || state.applying;
    checkButton.hidden = state.updateAvailable;
    checkButton.textContent = state.checking ? 'جارٍ الفحص…' : 'فحص التحديثات';
    const updateButton = modal.querySelector('[data-update-button]');
    updateButton.hidden = !state.updateAvailable;
    updateButton.disabled = state.applying || state.checking;
    updateButton.textContent = state.applying ? 'جارٍ تنزيل وتطبيق التحديث…' : 'تنزيل وتحديث';
    if (state.error) status(state.error);
  }

  async function fetchManifestManually() {
    if (navigator.onLine === false) throw new Error('لا يوجد اتصال بالإنترنت. الإصدار الحالي يعمل محليًا، ولم يتم إجراء أي تنزيل.');
    const response = await fetch(MANIFEST_URL.href, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Bakry-Manual-Release-Check': '1'
      }
    });
    if (!response.ok) throw new Error(`تعذر فحص التحديثات (HTTP ${response.status}).`);
    const data = await response.json();
    if (!data || !parseVersion(data.version) || !data.workerBuild || !Number.isInteger(Number(data.workerProtocol))) {
      throw new Error('ملف release.json لا يحتوي بيانات إصدار صالحة.');
    }
    return data;
  }

  async function checkForUpdate(options = {}) {
    if (state.checking || state.applying) return state.manifest;
    if (options.manual !== true) return state.manifest;
    state.checking = true;
    state.error = null;
    renderModal();
    status('جارٍ تنفيذ الفحص الذي طلبته الآن فقط…');
    try {
      const manifest = await fetchManifestManually();
      state.manifest = manifest;
      state.checked = true;
      try { localStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify(manifest)); } catch (_) {}
      const comparison = compareVersions(manifest.version, currentVersion());
      state.updateAvailable = comparison > 0;
      setBadge(state.updateAvailable);
      if (state.updateAvailable) {
        status(`تم العثور على إصدار أحدث (${manifest.displayVersion || `V${manifest.version}`}). لم يتم تنزيل أي ملف بعد. اضغط «تنزيل وتحديث» عندما تكون مستعدًا.`);
      } else {
        // Equal installed/latest versions are always a current state, never a false update.
        state.updateAvailable = false;
        setBadge(false);
        status(comparison === 0
          ? `البرنامج محدث بالفعل. الإصدار المثبت والمتاح هو ${manifest.displayVersion || `V${manifest.version}`}.`
          : `الإصدار الموجود على الخادم أقدم من الإصدار المثبت (${currentVersion()})؛ لن يتم الرجوع إلى إصدار أقدم.`);
      }
      return manifest;
    } catch (error) {
      state.error = String(error?.message || error);
      state.checked = false;
      state.updateAvailable = false;
      setBadge(false);
      status(`${state.error} لم يتم تنزيل أو تفعيل أي ملف، وسيستمر الإصدار الحالي في العمل.`);
      return null;
    } finally {
      state.checking = false;
      renderModal();
    }
  }

  function sendWorkerMessage(worker, message, transfer = []) {
    try { worker?.postMessage(message, transfer); } catch (_) {}
  }

  function queryPrecacheReport(worker, timeout = 8000) {
    return new Promise(resolve => {
      if (!worker || typeof MessageChannel !== 'function') return resolve(null);
      const channel = new MessageChannel();
      const timer = setTimeout(() => { channel.port1.close(); resolve(null); }, timeout);
      channel.port1.onmessage = event => {
        clearTimeout(timer);
        channel.port1.close();
        resolve(event.data || null);
      };
      sendWorkerMessage(worker, { type: 'BAKRY_GET_PRECACHE_REPORT' }, [channel.port2]);
    });
  }

  function waitForWorkerInstall(registration, timeout = 120000) {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      let lastState = '';
      const poll = () => {
        if (registration.waiting) { resolve(registration.waiting); return; }
        const installing = registration.installing;
        if (installing && installing.state !== lastState) {
          lastState = installing.state;
          status(`حالة تجهيز ملفات الإصدار الجديد: ${lastState}`);
        }
        if (!installing && registration.active && Date.now() - started > 3000) {
          reject(new Error('لم ينشئ الخادم عامل Service Worker جديدًا. لم يتم تغيير الإصدار المثبت.'));
          return;
        }
        if (Date.now() - started > timeout) {
          reject(new Error('انتهت مهلة تنزيل ملفات الإصدار. الإصدار الحالي ما زال محفوظًا.'));
          return;
        }
        setTimeout(poll, 300);
      };
      poll();
    });
  }

  async function applyUpdate() {
    if (state.applying || !state.updateAvailable || !state.checked) return;
    if (!window.confirm('سيتم الآن تنزيل ملفات الإصدار الجديد والتحقق منها قبل التفعيل. لا تبدأ أثناء حفظ فاتورة أو تحصيل. هل تريد المتابعة؟')) return;
    if (navigator.onLine === false) {
      status('يلزم اتصال بالإنترنت لتنزيل التحديث. سيظل الإصدار الحالي متاحًا دون اتصال.');
      return;
    }
    const registration = await navigator.serviceWorker?.getRegistration(new URL('./', document.baseURI).href).catch(() => null);
    if (!registration) {
      status('لم يتم العثور على Service Worker لهذا التطبيق. افتح التطبيق باتصال آمن ثم أعد الفحص يدويًا.');
      return;
    }

    state.applying = true;
    state.error = null;
    state.progress = 0;
    renderModal();
    setProgress(1, 'جارٍ طلب تنزيل الإصدار الجديد…');
    const expectedRelease = state.manifest?.displayVersion || `V${state.manifest?.version || ''}`;
    const messageHandler = event => {
      const data = event.data || {};
      if (data.type === 'BAKRY_UPDATE_PROGRESS' && String(data.release || '') === String(expectedRelease)) {
        setProgress(data.percent, `تنزيل والتحقق من الموارد ${data.processed} من ${data.total}`);
      } else if (data.type === 'BAKRY_UPDATE_READY' && String(data.release || '') === String(expectedRelease)) {
        status('اكتمل تنزيل الموارد المطلوبة والتحقق منها.');
      } else if (data.type === 'BAKRY_UPDATE_FAILED' && String(data.release || '') === String(expectedRelease)) {
        status(data.message || 'فشل تجهيز الموارد المطلوبة.');
      }
    };
    navigator.serviceWorker.addEventListener('message', messageHandler);

    try {
      // This is the only point where a browser update check is allowed.
      status('جارٍ الاتصال بالخادم لطلب الإصدار الذي اخترته…');
      await registration.update();
      const waiting = registration.waiting || await waitForWorkerInstall(registration);
      const report = await queryPrecacheReport(waiting, 12000);
      if (!report?.readyForOffline || Number(report.requiredFailed || 0) > 0) {
        const failed = report?.requiredFailed ?? 'غير معروف';
        throw new Error(`لم تكتمل جميع الملفات الأساسية (${failed} ملف فشل). لم يتم تفعيل الإصدار الجديد، والإصدار الحالي محفوظ.`);
      }
      if (String(report.release || '').replace(/^V/i, '') !== String(state.manifest?.version || '')) {
        throw new Error('رقم الإصدار الذي جرى تنزيله لا يطابق بيان الإصدار الذي فحصته. لم يتم التفعيل. أعد الفحص يدويًا.');
      }
      setProgress(100, 'اكتمل تنزيل جميع الملفات المطلوبة والتحقق منها.');
      status('تم التحقق من ملفات الإصدار بالكامل. جارٍ تفعيل الإصدار الذي وافقت على تنزيله.');
      const previousActive = registration.active;
      const controllerChanged = new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), 30000);
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          clearTimeout(timer);
          resolve(true);
        }, { once: true });
      });
      sendWorkerMessage(waiting, { type: 'BAKRY_ACTIVATE_UPDATE', expectedRelease });
      status('جارٍ تفعيل الإصدار الجديد بعد اكتمال فحص الموارد…');
      const activated = await controllerChanged;
      if (!activated || (previousActive && registration.active === previousActive)) {
        throw new Error('لم يكتمل انتقال المتصفح إلى العامل الجديد. الإصدار السابق ما زال نشطًا؛ أعد المحاولة.');
      }
      setBadge(false);
    } catch (error) {
      state.error = String(error?.message || error);
      state.applying = false;
      renderModal();
      status(`${state.error} لم يتم حذف قاعدة SQLite أو النسخ الاحتياطية.`);
    } finally {
      navigator.serviceWorker.removeEventListener('message', messageHandler);
    }
  }

  function bindVersionControl() {
    versionControl = document.querySelector('.sidebar-build-version');
    if (!versionControl) return;
    versionControl.addEventListener('click', openModal);
    versionControl.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openModal();
      }
    });
    setBadge(false);
  }

  function init() {
    bindVersionControl();
    // Deliberately no request on startup, login, reload, online, visibility or timer.
  }

  window.BakryReleaseUpdater = Object.freeze({
    checkForUpdate,
    open: openModal,
    compareVersions,
    state
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
