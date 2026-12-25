/* Local-only signed subscription licensing — V9.4.17 R6.1.
 * SQLite OPFS is authoritative for active licenses and the monotonic usage clock.
 * A non-extractable WebCrypto HMAC key in a separate IndexedDB vault detects
 * offline edits/rollback of the SQLite clock record. No private signing key ships here.
 */
(() => {
  'use strict';

  const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEmtqcYgRviY5AQDO32qshyoUVdjpD
/u/hbMuxigINQCIFOeCxPS3jMdxwYuq2KD3/EuXjyPk4h6Ckq8MIo5kr2w==
-----END PUBLIC KEY-----`;
  const LEGACY_LICENSE_KEY = 'bakry_local_license_v1';
  const INSTALL_KEY = 'bakry_local_installation_id_v1';
  const LEGACY_HISTORY_KEY = 'bakry_local_license_history_v1';
  const CLOCK_KEY = 'bakry_local_license_clock_v1';
  const CLOCK_COOKIE = 'bakry_local_license_clock';
  const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;
  const INTEGRITY_DB_NAME = 'bakry-license-device-integrity-v1';
  const INTEGRITY_DB_VERSION = 1;
  const INTEGRITY_STORE = 'keys';
  const INTEGRITY_KEY_ID = 'license-clock-hmac-v1';
  const HMAC_DOMAIN = 'BakryERP.LocalLicense.Clock.v1';
  const encoder = new TextEncoder();
  let verificationKeyPromise = null;
  let lastStatus = Object.freeze({ state: 'uninitialized', active: false, canWrite: false, reason: 'لم يتم التحقق بعد.' });
  let refreshTimer = null;
  let retryTimer = null;
  let refreshInFlight = null;
  const TRANSIENT_ERROR_NAMES = new Set(['LockNotGrantedError','OwnerLostError','OwnerUnavailableError','OwnerTimeoutError','TimeoutError','AbortError','VersionError','InvalidStateError','NotReadableError']);

  function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
  function isTransientStorageError(error) {
    const name = String(error?.name || 'Error');
    const message = String(error?.message || error || '');
    return TRANSIENT_ERROR_NAMES.has(name) || /LockNotGrantedError|OwnerLostError|OwnerUnavailable|OwnerTimeout|OPFS|Web Lock|DedicatedWorker|هوية عامل SQLite غير مطابقة|تعذر الوصول إلى التبويب المالك|انقطع تبويب إدارة SQLite|database is locked|SQLITE_BUSY|not ready|لم تكتمل التهيئة|غير جاهز/i.test(message);
  }
  function hasRecentVerifiedLicense(status = lastStatus) {
    if (!status?.active || !status?.canWrite) return false;
    const verifiedAt = Number(status.verifiedAt || 0);
    if (!verifiedAt || Date.now() - verifiedAt > 120000) return false;
    return !status.expiresAt || Date.parse(status.expiresAt) > Date.now();
  }
  async function validateWithRecovery() {
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        // Wait for the existing local DB/OPFS ready handshake before reading
        // the license repository during the first application launch.
        await window.MotoDB?.ensureReady?.();
        await window.BakrySQLiteBridge?.connect?.();
        if (!window.BakrySQLiteLicenseRepository) {
          const unavailable = new Error('مستودع SQLite للتراخيص لم يكتمل تحميله بعد.');
          unavailable.name = 'OwnerUnavailableError';
          throw unavailable;
        }
        return await validateStoredLicense();
      } catch (error) {
        lastError = error;
        if (!isTransientStorageError(error) || attempt === 3) break;
        await delay([250, 600, 1200][attempt] || 1200);
      }
    }
    throw lastError || new Error('تعذر التحقق من الترخيص المحلي داخل SQLite.');
  }

  const api = {
    version: '2.0.0',
    get installationId() { return getInstallationId(); },
    get sqliteRepository() { return window.BakrySQLiteLicenseRepository || null; },
    shouldEnforceLocalMode() {
      try { return (localStorage.getItem('bakry_login_mode') || 'local') !== 'cloud'; }
      catch (_) { return true; }
    },
    canWriteSync() {
      if (!this.shouldEnforceLocalMode()) return true;
      if (lastStatus.state === 'verification-unavailable') return hasRecentVerifiedLicense(lastStatus);
      return Boolean(lastStatus.active && lastStatus.canWrite);
    },
    getStatus() { return { ...lastStatus, installationId: getInstallationId(), storage: 'SQLite-OPFS' }; },

    async initialize() {
      if (!this.shouldEnforceLocalMode()) {
        lastStatus = Object.freeze({ state: 'cloud-mode', active: true, canWrite: true, reason: 'التحقق من اشتراك الوضع السحابي يتم عبر نظامه الحالي.' });
        this.applyUi();
        return this.getStatus();
      }
      if (refreshInFlight) return refreshInFlight;
      refreshInFlight = validateWithRecovery().then(status => {
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        lastStatus = Object.freeze({ ...status, verifiedAt: Date.now(), verificationPending: false });
        this.applyUi();
        this.renderManagementCard();
        scheduleRefresh();
        return this.getStatus();
      }).catch(error => {
        const reason = String(error?.message || error || 'تعذر التحقق من الترخيص المحلي.');
        if (isTransientStorageError(error)) {
          const recent = hasRecentVerifiedLicense(lastStatus);
          lastStatus = Object.freeze({
            ...lastStatus,
            state: 'verification-unavailable',
            active: recent,
            canWrite: recent,
            verificationPending: true,
            reason: `تعذر التحقق مؤقتًا من قاعدة التراخيص SQLite. لم يتم اعتبار الاشتراك منتهيًا أو غير مفعل؛ ستتم إعادة المحاولة تلقائيًا. ${reason}`
          });
          // Startup/OPFS races are usually short. Retry in seconds rather than
          // waiting for the normal one-minute foreground refresh interval.
          if (!retryTimer) {
            retryTimer = setTimeout(() => {
              retryTimer = null;
              api.initialize().catch(() => {});
            }, 2500);
          }
        } else {
          lastStatus = Object.freeze({ state: 'storage-unavailable', active: false, canWrite: false, verificationPending: false, reason: `تعذر التحقق من الترخيص داخل SQLite. لم يتم تعديل بيانات الترخيص. ${reason}` });
        }
        this.applyUi();
        this.renderManagementCard();
        scheduleRefresh();
        return this.getStatus();
      }).finally(() => { refreshInFlight = null; });
      return refreshInFlight;
    },

    openActivationPage() {
      if (!this.shouldEnforceLocalMode()) { alert('تفعيل الاشتراك المحلي متاح فقط عند اختيار تشغيل محلي على هذا الجهاز.'); return; }
      const overlay = document.getElementById('local-license-screen');
      if (!overlay) { alert('صفحة تفعيل الاشتراك المحلي غير محملة. حدّث البرنامج ثم حاول مرة أخرى.'); return; }
      const id = document.getElementById('local-license-installation-id');
      if (id) id.value = getInstallationId();
      refreshDeviceFingerprint();
      const error = document.getElementById('local-license-error');
      if (error) { error.textContent = ''; error.style.display = 'none'; }
      const code = document.getElementById('local-license-code');
      if (code) code.value = '';
      overlay.style.display = 'flex';
      overlay.setAttribute('aria-hidden', 'false');
      setTimeout(() => code?.focus(), 40);
    },

    closeActivationPage() {
      const overlay = document.getElementById('local-license-screen');
      if (overlay) { overlay.style.display = 'none'; overlay.setAttribute('aria-hidden', 'true'); }
      this.renderManagementCard();
    },

    async copyInstallationId() {
      const value = getInstallationId();
      try {
        await navigator.clipboard.writeText(value);
        const status = document.getElementById('local-license-copy-status');
        if (status) status.textContent = 'تم نسخ معرف التثبيت.';
      } catch (_) {
        const input = document.getElementById('local-license-installation-id');
        if (input) { input.value = value; input.select(); }
        alert('تعذر النسخ التلقائي. تم تحديد معرف التثبيت؛ انسخه يدوياً.');
      }
    },
    async copyDeviceFingerprint() {
      let value = '';
      try { value = await getCurrentDeviceFingerprint(); }
      catch (error) { await BakryDialogs.alert(error?.message || 'تعذر قراءة بصمة الجهاز.'); return; }
      try {
        await navigator.clipboard.writeText(value);
        const status = document.getElementById('local-license-device-status');
        if (status) status.textContent = 'تم نسخ بصمة جهاز Windows. أرسلها مع معرف التثبيت لإصدار الترخيص.';
      } catch (_) {
        const input = document.getElementById('local-license-device-fingerprint');
        if (input) { input.value = value; input.select(); }
        await BakryDialogs.alert('تم تحديد بصمة الجهاز؛ انسخها يدوياً.');
      }
    },

    async activateFromForm(event) {
      event?.preventDefault?.();
      const errorEl = document.getElementById('local-license-error');
      const code = String(document.getElementById('local-license-code')?.value || '').trim();
      if (errorEl) { errorEl.style.display = 'none'; errorEl.textContent = ''; }
      try {
        if (!this.shouldEnforceLocalMode()) throw new Error('التفعيل المحلي متاح فقط عند اختيار تشغيل محلي على هذا الجهاز.');
        if (!code) throw new Error('أدخل كود الاشتراك المحلي أولاً.');
        const verified = await verifyToken(code);
        const payload = verified.payload;
        const installationId = getInstallationId();
        if (payload.installationId !== installationId) throw new Error('هذا الكود صادر لتثبيت آخر. أرسل معرف التثبيت الصحيح لإصدار كود مطابق.');
        if (payload.deviceFingerprint) {
          const actualFingerprint = await getCurrentDeviceFingerprint();
          if (payload.deviceFingerprint.toLowerCase() !== actualFingerprint) throw new Error('هذا الترخيص مرتبط بجهاز Windows آخر. انسخ بصمة الجهاز الحالية واطلب كودًا جديدًا.');
        }
        const now = Date.now();
        const issuedAt = Date.parse(payload.issuedAt || '');
        if (!Number.isFinite(issuedAt) || issuedAt > now + 24 * 60 * 60 * 1000) throw new Error('تاريخ إصدار الترخيص غير صالح.');
        if (payload.expiresAt !== null && Date.parse(payload.expiresAt) <= now) throw new Error('انتهت صلاحية كود الاشتراك قبل تفعيله.');
        if (payload.expiresAt !== null && !Number.isFinite(Date.parse(payload.expiresAt))) throw new Error('تاريخ انتهاء الترخيص غير صالح.');

        const repository = window.BakrySQLiteLicenseRepository;
        if (!repository) throw new Error('مستودع SQLite الخاص بالتراخيص غير محمّل.');
        await getIntegrityKey(true);
        await repository.activate({
          licenseId: payload.licenseId,
          installationId,
          token: verified.token,
          tokenFingerprint: verified.fingerprint,
          plan: payload.plan,
          planLabel: payload.planLabel || payload.plan,
          issuedAt: payload.issuedAt,
          expiresAt: payload.expiresAt,
          activatedAt: new Date(now).toISOString(),
          customerName: String(payload.customerName || '').slice(0,160),
          issuerKeyId: String(payload.issuerKeyId || 'bakry-issuer-p256-v1')
        });
        const status = await validateStoredLicense();
        if (!status.active) throw new Error(status.reason || 'تعذر اعتماد الترخيص بعد تسجيله في SQLite.');
        lastStatus = Object.freeze(status);
        writeLocalClock(now);
        this.applyUi();
        this.closeActivationPage();
        this.renderManagementCard();
        alert(`تم تفعيل الاشتراك المحلي بنجاح داخل SQLite.\nنوع الاشتراك: ${payload.planLabel || payload.plan}\n${payload.expiresAt ? `تاريخ الانتهاء: ${new Date(payload.expiresAt).toLocaleDateString('ar-EG')}` : 'الصلاحية: دائم'}`);
      } catch (error) {
        if (errorEl) { errorEl.textContent = error.message || 'تعذر تفعيل الترخيص.'; errorEl.style.display = 'block'; }
        else alert(error.message || 'تعذر تفعيل الترخيص.');
      }
      return false;
    },

    applyUi() {
      if (!document.documentElement) return;
      const local = this.shouldEnforceLocalMode();
      const allowed = !local || Boolean(lastStatus.active && lastStatus.canWrite);
      const clockLocked = local && ['clock-rollback', 'clock-tampered', 'clock-integrity-failed'].includes(String(lastStatus.state || ''));
      let clockOverlay = document.getElementById('local-license-clock-lock');
      if (clockLocked) {
        if (!clockOverlay) {
          clockOverlay = document.createElement('section');
          clockOverlay.id = 'local-license-clock-lock';
          clockOverlay.setAttribute('role', 'alertdialog');
          clockOverlay.setAttribute('aria-modal', 'true');
          clockOverlay.setAttribute('aria-labelledby', 'local-license-clock-lock-title');
          Object.assign(clockOverlay.style, {
            position: 'fixed', inset: '0', zIndex: '2147483647',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '24px', background: '#10141b', color: '#ffffff',
            direction: 'rtl', textAlign: 'center', fontFamily: 'Tahoma, Arial, sans-serif'
          });
          const panel = document.createElement('div');
          Object.assign(panel.style, {
            width: 'min(100%, 560px)', padding: '28px', borderRadius: '18px',
            border: '1px solid rgba(255,255,255,.18)', background: '#1b2430',
            boxShadow: '0 20px 70px rgba(0,0,0,.5)'
          });
          const title = document.createElement('h2');
          title.id = 'local-license-clock-lock-title';
          title.textContent = 'تم إيقاف البرنامج لحماية الترخيص';
          Object.assign(title.style, { margin: '0 0 16px', fontSize: '22px', color: '#ffb36b' });
          const message = document.createElement('p');
          message.textContent = 'اكتشف البرنامج أن ساعة Windows أُرجعت إلى وقت أقدم أو أن سجل الوقت المحمي قد تم تعديله. اضبط التاريخ والوقت والمنطقة الزمنية إلى القيم الصحيحة، وفعّل المزامنة التلقائية للوقت، ثم أعد التحقق. لم يتم حذف الترخيص أو بيانات SQLite.';
          Object.assign(message.style, { margin: '0 0 22px', lineHeight: '1.9', fontSize: '15px' });
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.textContent = 'إعادة التحقق بعد ضبط الساعة';
          Object.assign(retry.style, {
            border: '0', borderRadius: '10px', padding: '12px 22px',
            background: '#f97316', color: '#111827', fontWeight: '700',
            fontSize: '15px', cursor: 'pointer'
          });
          retry.addEventListener('click', async () => {
            retry.disabled = true;
            retry.textContent = 'جارٍ التحقق من الوقت والترخيص...';
            try { await this.initialize(); } catch (_) {}
            if (document.getElementById('local-license-clock-lock')) {
              retry.disabled = false;
              retry.textContent = 'إعادة التحقق بعد ضبط الساعة';
            }
          });
          panel.append(title, message, retry);
          clockOverlay.appendChild(panel);
        }
        const overlayHost = document.body || document.documentElement;
        if (overlayHost && !clockOverlay.isConnected) overlayHost.appendChild(clockOverlay);
      } else if (clockOverlay) {
        clockOverlay.remove();
      }
      document.documentElement.classList.toggle('bakry-local-unlicensed', local && !allowed);
      document.documentElement.classList.toggle('bakry-local-licensed', local && allowed);
      const trial = local && lastStatus.state === 'missing' && !lastStatus.active;
      for (const id of ['trial-mode-login-banner', 'trial-mode-banner']) {
        const trialBanner = document.getElementById(id);
        if (!trialBanner) continue;
        trialBanner.classList.toggle('hidden', !trial);
        trialBanner.setAttribute('aria-hidden', trial ? 'false' : 'true');
        trialBanner.style.display = trial ? 'flex' : 'none';
      }
      const banner = document.getElementById('local-license-readonly-banner');
      if (banner) {
        // Only a genuinely missing local activation is a trial. Storage faults,
        // expired licenses and integrity failures retain their separate messages.
        banner.style.display = local && !allowed && !trial && lastStatus.state !== 'verification-unavailable' ? 'block' : 'none';
        if (local && lastStatus.state === 'storage-unavailable') {
          banner.textContent = 'تعذر التحقق مؤقتًا من قاعدة التراخيص SQLite. هذا لا يعني أن اشتراكك منتهي أو غير مفعل؛ أعد المحاولة بعد استعادة اتصال قاعدة البيانات. لم يتم تغيير الترخيص أو حذف أي بيانات.';
        } else if (local && lastStatus.state === 'missing') {
          banner.textContent = 'هذه نسخة تجريبية محلية من معرض البكري. فعّل النسخة الكاملة من زر التفعيل الظاهر أعلى الشاشة.';
        } else if (local && lastStatus.state === 'verification-unavailable') {
          banner.textContent = 'تعذر التحقق من الترخيص مؤقتًا. نحتفظ بآخر تحقق صالح لفترة قصيرة ونعيد الاتصال بمحرك SQLite تلقائيًا.';
        } else if (local) {
          banner.textContent = 'وضع القراءة فقط: لم يتم التحقق من وجود اشتراك محلي صالح. يمكنك الاطلاع على البيانات، لكن الإضافة والتعديل والحذف متوقفة.';
        }
      }
      const selfPassword = document.getElementById('sidebar-change-password-btn');
      if (selfPassword) selfPassword.style.display = local && allowed ? 'inline-flex' : 'none';
      this.renderManagementCard();
    },

    renderManagementCard() {
      const card = document.getElementById('local-license-management-card');
      if (!card) return;
      const cloud = !this.shouldEnforceLocalMode();
      card.style.display = cloud ? 'none' : '';
      const status = cloud ? null : lastStatus;
      const stateEl = document.getElementById('local-license-management-status');
      const expiryEl = document.getElementById('local-license-management-expiry');
      const idEl = document.getElementById('local-license-management-installation');
      const activateBtn = document.getElementById('local-license-management-activate');
      if (idEl) idEl.textContent = getInstallationId();
      if (stateEl) {
        if (!status || status.state === 'uninitialized') stateEl.textContent = 'جارٍ التحقق من الترخيص...';
        else if (status.state === 'storage-unavailable') stateEl.textContent = 'تعذر التحقق مؤقتًا — لم يتم الحكم على صلاحية الاشتراك';
        else if (status.state === 'verification-unavailable') stateEl.textContent = status.active ? 'آخر تحقق صالح — جارٍ إعادة الاتصال' : 'جارٍ استعادة اتصال قاعدة الترخيص تلقائيًا';
        else if (status.active) stateEl.textContent = `فعال — ${status.planLabel || 'اشتراك محلي'}`;
        else if (status.state === 'missing') stateEl.textContent = 'لا يوجد تفعيل محلي في مساحة هذا المتصفح';
        else stateEl.textContent = `غير فعال — ${status.reason}`;
      }
      if (expiryEl) expiryEl.textContent = status?.active ? (status.expiresAt ? new Date(status.expiresAt).toLocaleDateString('ar-EG') : 'دائم') : '—';
      if (activateBtn) activateBtn.textContent = status?.active ? 'تجديد / استبدال كود الاشتراك' : 'تفعيل اشتراك محلي';
    },

    openSelfPasswordModal() {
      if (!this.shouldEnforceLocalMode() || !this.canWriteSync()) { alert('تغيير كلمة المرور متاح بعد تفعيل اشتراك محلي صالح.'); return; }
      const modal = document.getElementById('local-self-password-modal');
      if (modal) { modal.style.display = 'flex'; modal.setAttribute('aria-hidden', 'false'); }
    },
    closeSelfPasswordModal() {
      const modal = document.getElementById('local-self-password-modal');
      if (modal) { modal.style.display = 'none'; modal.setAttribute('aria-hidden', 'true'); }
      ['local-self-current-password', 'local-self-new-password', 'local-self-repeat-password'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    },
    saveOwnPassword(event) {
      event?.preventDefault?.();
      if (!this.shouldEnforceLocalMode() || !this.canWriteSync()) { alert('تغيير كلمة المرور متاح بعد تفعيل اشتراك محلي صالح.'); return false; }
      const role = String(typeof currentRole !== 'undefined' ? currentRole : (document.getElementById('login-role')?.value || 'admin'));
      const current = String(document.getElementById('local-self-current-password')?.value || '');
      const next = String(document.getElementById('local-self-new-password')?.value || '');
      const repeated = String(document.getElementById('local-self-repeat-password')?.value || '');
      if (!window.App?.Auth?.checkPasswordMatch?.(role, current)) { alert('كلمة المرور الحالية غير صحيحة.'); return false; }
      if (next.length < 6) { alert('كلمة المرور الجديدة يجب ألا تقل عن 6 أحرف.'); return false; }
      if (next !== repeated) { alert('تأكيد كلمة المرور غير مطابق.'); return false; }
      if (next === current) { alert('اختر كلمة مرور مختلفة عن الحالية.'); return false; }
      PWD_CONFIG[role] = next;
      localStorage.setItem('motomax_passwords', JSON.stringify(PWD_CONFIG));
      window.App?.logActivity?.('تغيير كلمة المرور الشخصية', `تم تغيير كلمة مرور دور ${role} محلياً.`);
      this.closeSelfPasswordModal();
      alert('تم تغيير كلمة المرور المحلية بنجاح.');
      return true;
    }
  };

  function uuid() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().toLowerCase();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, value => value.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  function getInstallationId() {
    let id = '';
    try { id = String(localStorage.getItem(INSTALL_KEY) || '').toLowerCase(); } catch (_) {}
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) return id;
    id = uuid();
    try { localStorage.setItem(INSTALL_KEY, id); } catch (_) {}
    return id;
  }
  function decodeBase64Url(text) {
    const normalized = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  }
  function toHex(bytes) { return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2,'0')).join(''); }
  async function getCurrentDeviceFingerprint() {
    const bridge = window.BakrySQLiteBridge;
    if (!bridge || typeof bridge.getDeviceIdentity !== 'function') {
      throw new Error('ربط الترخيص ببصمة الجهاز متاح داخل نسخة Windows EXE فقط.');
    }
    await bridge.connect?.();
    const identity = await bridge.getDeviceIdentity();
    const fingerprint = String(identity?.fingerprint || '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error('بصمة جهاز Windows غير صالحة.');
    return fingerprint;
  }
  async function refreshDeviceFingerprint() {
    const input = document.getElementById('local-license-device-fingerprint');
    const status = document.getElementById('local-license-device-status');
    if (!input) return null;
    input.value = 'جارٍ فحص جهاز Windows…';
    try {
      const fingerprint = await getCurrentDeviceFingerprint();
      input.value = fingerprint;
      if (status) status.textContent = 'هذا الترخيص سيعمل على نسخة Windows الحالية فقط عند إصدار كود مرتبط بهذه البصمة.';
      return fingerprint;
    } catch (error) {
      input.value = '';
      if (status) status.textContent = error?.message || 'تعذر قراءة بصمة الجهاز.';
      return null;
    }
  }
  function getVerificationKey() {
    if (!verificationKeyPromise) {
      const base64 = PUBLIC_KEY_PEM.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
      const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
      verificationKeyPromise = crypto.subtle.importKey('spki', bytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    }
    return verificationKeyPromise;
  }
  async function verifyToken(token) {
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'BKRY1' || parts[1].length > 8192 || parts[2].length > 256) throw new Error('صيغة كود الاشتراك غير صحيحة.');
    let payload;
    try { payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1]))); }
    catch (_) { throw new Error('بيانات كود الاشتراك غير قابلة للقراءة.'); }
    const allowedPlans = new Set(['permanent','annual','semiannual','quarterly','custom']);
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const issuedAt = Date.parse(payload.issuedAt || '');
    const expiry = payload.expiresAt === null ? null : Date.parse(payload.expiresAt || '');
    if (payload.app !== 'bakry-erp-local' || payload.version !== 1 || !uuidPattern.test(String(payload.licenseId || ''))
      || !uuidPattern.test(String(payload.installationId || '')) || !allowedPlans.has(payload.plan)
      || (payload.deviceFingerprint !== undefined && !/^[a-f0-9]{64}$/i.test(String(payload.deviceFingerprint || '')))
      || !Number.isFinite(issuedAt) || (payload.expiresAt !== null && (!Number.isFinite(expiry) || expiry <= issuedAt))
      || (payload.plan === 'permanent' && payload.expiresAt !== null) || (payload.plan !== 'permanent' && payload.expiresAt === null)) {
      throw new Error('بيانات الترخيص لا تخص إصدار Bakry المحلي أو تحتوي على تواريخ/حقول غير صالحة.');
    }
    let valid = false;
    try { valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await getVerificationKey(), decodeBase64Url(parts[2]), encoder.encode(parts[1])); }
    catch (_) { throw new Error('تعذر التحقق التشفيري من الكود. افتح البرنامج عبر HTTPS في متصفح حديث.'); }
    if (!valid) throw new Error('توقيع كود الاشتراك غير صحيح أو تم العبث به.');
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(token).trim()));
    return { payload, token: String(token).trim(), fingerprint: toHex(digest) };
  }

  function openIntegrityDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(INTEGRITY_DB_NAME, INTEGRITY_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(INTEGRITY_STORE)) db.createObjectStore(INTEGRITY_STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => { const db = request.result; db.onversionchange = () => db.close(); resolve(db); };
      request.onerror = () => reject(request.error || new Error('تعذر فتح خزنة سلامة الترخيص المحلية.'));
      request.onblocked = () => reject(new Error('خزنة سلامة الترخيص مستخدمة في تبويب آخر؛ أغلق التبويبات الإضافية.'));
    });
  }
  async function getIntegrityKey(allowCreate) {
    const db = await openIntegrityDatabase();
    try {
      const existing = await new Promise((resolve,reject) => {
        const tx = db.transaction(INTEGRITY_STORE,'readonly');
        const request = tx.objectStore(INTEGRITY_STORE).get(INTEGRITY_KEY_ID);
        request.onsuccess = () => resolve(request.result?.key || null);
        request.onerror = () => reject(request.error || new Error('تعذرت قراءة مفتاح سلامة الترخيص.'));
      });
      if (existing) {
        if (existing.extractable !== false || existing.algorithm?.name !== 'HMAC') throw new Error('مفتاح سلامة الترخيص غير مطابق للسياسة الأمنية.');
        return existing;
      }
      if (!allowCreate) throw new Error('مفتاح سلامة ساعة الترخيص غير موجود؛ لا يمكن الوثوق بسجل SQLite.');
      const key = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign','verify']);
      await new Promise((resolve,reject) => {
        const tx = db.transaction(INTEGRITY_STORE,'readwrite');
        tx.objectStore(INTEGRITY_STORE).put({ id: INTEGRITY_KEY_ID, key, createdAt: new Date().toISOString() });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('تعذر حفظ مفتاح سلامة الترخيص.'));
        tx.onabort = () => reject(tx.error || new Error('تم إلغاء حفظ مفتاح سلامة الترخيص.'));
      });
      return key;
    } finally { db.close(); }
  }
  function clockMessage(installationId, licenseId, lastSeenUtc) {
    return encoder.encode([HMAC_DOMAIN, installationId, licenseId, lastSeenUtc].join('|'));
  }
  async function signClock(key, installationId, licenseId, lastSeenUtc) {
    return toHex(await crypto.subtle.sign('HMAC', key, clockMessage(installationId, licenseId, lastSeenUtc)));
  }
  async function verifyClock(key, installationId, licenseId, lastSeenUtc, storedMac) {
    const expected = await signClock(key, installationId, licenseId, lastSeenUtc);
    if (expected.length !== String(storedMac || '').length) return false;
    let diff = 0;
    for (let i=0;i<expected.length;i+=1) diff |= expected.charCodeAt(i) ^ String(storedMac).toLowerCase().charCodeAt(i);
    return diff === 0;
  }
  function readLocalClock() {
    let local = 0, cookie = 0;
    try { local = Number(localStorage.getItem(CLOCK_KEY) || 0); } catch (_) {}
    try {
      const match = document.cookie.match(new RegExp(`(?:^|; )${CLOCK_COOKIE}=([^;]+)`));
      cookie = match ? Number(decodeURIComponent(match[1])) : 0;
    } catch (_) {}
    return Math.max(Number.isFinite(local) ? local : 0, Number.isFinite(cookie) ? cookie : 0);
  }
  function writeLocalClock(now) {
    const high = Math.max(readLocalClock(), Number(now) || 0);
    try { localStorage.setItem(CLOCK_KEY, String(high)); } catch (_) {}
    try { document.cookie = `${CLOCK_COOKIE}=${encodeURIComponent(String(high))}; Max-Age=31536000; Path=/; SameSite=Strict`; } catch (_) {}
  }
  function readLegacyLicense() {
    try { return JSON.parse(localStorage.getItem(LEGACY_LICENSE_KEY) || 'null'); }
    catch (_) { return null; }
  }
  async function migrateLegacyLicense(installationId) {
    const legacy = readLegacyLicense();
    if (!legacy?.token || legacy.installationId !== installationId) return false;
    const verified = await verifyToken(legacy.token);
    if (verified.payload.installationId !== installationId || verified.payload.licenseId !== legacy.licenseId) return false;
    await getIntegrityKey(true);
    await window.BakrySQLiteLicenseRepository.activate({
      licenseId: verified.payload.licenseId, installationId, token: verified.token,
      tokenFingerprint: verified.fingerprint, plan: verified.payload.plan,
      planLabel: verified.payload.planLabel || verified.payload.plan,
      issuedAt: verified.payload.issuedAt, expiresAt: verified.payload.expiresAt,
      activatedAt: legacy.activatedAt || verified.payload.issuedAt,
      customerName: String(verified.payload.customerName || ''),
      issuerKeyId: String(verified.payload.issuerKeyId || 'bakry-issuer-p256-v1')
    });
    return true;
  }
  async function validateStoredLicense() {
    const repository = window.BakrySQLiteLicenseRepository;
    if (!repository) throw new Error('مستودع SQLite للتراخيص غير محمّل.');
    const installationId = getInstallationId();
    let snapshot = await repository.read(installationId);
    if (!snapshot.current) {
      const migrated = await migrateLegacyLicense(installationId).catch(error => {
        if (/already|مسجل بالفعل/.test(String(error?.message || ''))) return false;
        throw error;
      });
      if (migrated) snapshot = await repository.read(installationId);
    }
    if (!snapshot.current) return { state: 'missing', active: false, canWrite: false, reason: 'لا يوجد اشتراك محلي مسجل داخل SQLite.' };

    const stored = snapshot.current;
    const { payload } = await verifyToken(stored.token);
    if (payload.installationId !== installationId || stored.installationId !== installationId || snapshot.state.installationId !== installationId) {
      return { state: 'device-mismatch', active: false, canWrite: false, reason: 'الترخيص أو قاعدة SQLite لا يطابق هوية هذا التثبيت.' };
    }
    if (payload.deviceFingerprint) {
      let actualFingerprint = '';
      try { actualFingerprint = await getCurrentDeviceFingerprint(); }
      catch (error) { return { state: 'device-identity-unavailable', active: false, canWrite: false, reason: error?.message || 'تعذر قراءة بصمة جهاز Windows.' }; }
      if (payload.deviceFingerprint.toLowerCase() !== actualFingerprint) {
        return { state: 'device-mismatch', active: false, canWrite: false, reason: 'تم نقل الترخيص أو قاعدة البيانات إلى جهاز Windows مختلف؛ يلزم إصدار ترخيص لهذا الجهاز.' };
      }
    }
    if (payload.licenseId !== stored.licenseId || payload.plan !== stored.plan || payload.issuedAt !== stored.issuedAt
      || (payload.expiresAt || null) !== (stored.expiresAt || null) || stored.tokenFingerprint !== toHex(await crypto.subtle.digest('SHA-256', encoder.encode(stored.token)))) {
      return { state: 'tampered', active: false, canWrite: false, reason: 'بيانات سجل الترخيص داخل SQLite لا تطابق الكود الموقّع.' };
    }

    const now = Date.now();
    const dbClock = snapshot.state.lastSeenUtc ? Date.parse(snapshot.state.lastSeenUtc) : 0;
    if (snapshot.state.lastSeenUtc) {
      if (!Number.isFinite(dbClock) || !snapshot.state.lastSeenHmac) return { state: 'clock-integrity-failed', active: false, canWrite: false, reason: 'سجل وقت الاستخدام في SQLite غير مكتمل؛ تم إيقاف الكتابة للحماية.' };
      const key = await getIntegrityKey(false).catch(() => null);
      if (!key) return { state: 'integrity-key-missing', active: false, canWrite: false, reason: 'مفتاح سلامة وقت الاستخدام مفقود؛ لا يمكن الوثوق بمدة الاشتراك. يلزم فحص الجهاز دون حذف البيانات.' };
      const clockValid = await verifyClock(key, installationId, stored.licenseId, snapshot.state.lastSeenUtc, snapshot.state.lastSeenHmac);
      if (!clockValid) return { state: 'clock-tampered', active: false, canWrite: false, reason: 'تم اكتشاف تعديل في سجل وقت استخدام SQLite؛ تم تفعيل القراءة فقط.' };
    }
    const high = Math.max(dbClock, readLocalClock());
    if (high && now + CLOCK_TOLERANCE_MS < high) return { state: 'clock-rollback', active: false, canWrite: false, reason: 'تم رصد إرجاع ساعة الجهاز إلى وقت أقدم من آخر استخدام موثق.' };
    const issuedAt = Date.parse(payload.issuedAt || '');
    if (!Number.isFinite(issuedAt) || issuedAt > now + 24 * 60 * 60 * 1000) return { state: 'invalid-date', active: false, canWrite: false, reason: 'تاريخ إصدار الترخيص غير صحيح.' };
    if (payload.expiresAt && Date.parse(payload.expiresAt) <= now) return { state: 'expired', active: false, canWrite: false, reason: 'انتهت مدة الاشتراك المحلي.', plan: payload.plan, planLabel: payload.planLabel, expiresAt: payload.expiresAt };

    const key = await getIntegrityKey(true);
    if (!dbClock || now > dbClock) {
      const lastSeenUtc = new Date(now).toISOString();
      const lastSeenHmac = await signClock(key, installationId, stored.licenseId, lastSeenUtc);
      const touched = await repository.touch({ installationId, licenseId: stored.licenseId, lastSeenUtc, lastSeenHmac });
      if (touched.clockRollback) return { state: 'clock-rollback', active: false, canWrite: false, reason: 'قاعدة SQLite تحتوي وقت استخدام أحدث من ساعة الجهاز؛ تم منع الكتابة.' };
    }
    writeLocalClock(now);
    return {
      state: 'active', active: true, canWrite: true, licenseId: stored.licenseId,
      plan: payload.plan, planLabel: payload.planLabel || payload.plan,
      expiresAt: payload.expiresAt || null, issuedAt: payload.issuedAt,
      activatedAt: stored.activatedAt, reason: 'الترخيص المحلي صالح ومتحقق منه داخل SQLite.'
    };
  }

  function scheduleRefresh() {
    if (refreshTimer) clearInterval(refreshTimer);
    if (api.shouldEnforceLocalMode()) refreshTimer = setInterval(() => {
      if (document.visibilityState !== 'hidden') api.initialize().catch(() => {});
    }, 60 * 1000);
  }

  window.BakryLocalLicense = api;
  window.App = window.App || {};
  window.App.LocalLicense = api;
  window.addEventListener('storage', event => {
    if ([LEGACY_LICENSE_KEY, CLOCK_KEY, INSTALL_KEY].includes(event.key)) api.initialize().catch(error => console.warn('Local license refresh:', error));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !api.shouldEnforceLocalMode()) return;
    // Returning to a tab a few seconds after switching does not require a second
    // license-db round trip. The regular 60s refresh remains active, and an old or
    // pending verification is still refreshed immediately on foreground return.
    const verifiedAt = Number(lastStatus.verifiedAt || 0);
    const verificationPending = lastStatus.verificationPending === true || lastStatus.state === 'verification-unavailable';
    if (!verifiedAt || Date.now() - verifiedAt >= 60 * 1000 || verificationPending) {
      api.initialize().catch(() => {});
    }
  });
})();
