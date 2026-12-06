/* Local-only signed subscription licensing. Cloud authentication and cloud subscriptions are deliberately untouched. */
(() => {
  'use strict';

  const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEmtqcYgRviY5AQDO32qshyoUVdjpD
/u/hbMuxigINQCIFOeCxPS3jMdxwYuq2KD3/EuXjyPk4h6Ckq8MIo5kr2w==
-----END PUBLIC KEY-----`;
  const LICENSE_KEY = 'bakry_local_license_v1';
  const INSTALL_KEY = 'bakry_local_installation_id_v1';
  const HISTORY_KEY = 'bakry_local_license_history_v1';
  const CLOCK_KEY = 'bakry_local_license_clock_v1';
  const CLOCK_COOKIE = 'bakry_local_license_clock';
  const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;
  const DEFAULT_PASSWORD = '123456';
  const encoder = new TextEncoder();
  let verificationKeyPromise = null;
  let lastStatus = Object.freeze({ state: 'uninitialized', active: false, canWrite: false, reason: 'لم يتم التحقق بعد.' });

  const api = {
    version: '1.0.0',
    get installationId() { return getInstallationId(); },
    get sqliteRepository() { return this._sqliteRepository || null; },
    set sqliteRepository(value) { Object.defineProperty(this, '_sqliteRepository', { configurable: true, enumerable: false, writable: true, value }); },
    shouldEnforceLocalMode() {
      try {
        const mode = localStorage.getItem('bakry_login_mode') || 'local';
        return mode !== 'cloud';
      } catch (_) { return true; }
    },
    canWriteSync() { return !this.shouldEnforceLocalMode() || Boolean(lastStatus.active && lastStatus.canWrite); },
    getStatus() { return { ...lastStatus, installationId: getInstallationId() }; },

    async initialize() {
      if (!this.shouldEnforceLocalMode()) {
        lastStatus = Object.freeze({ state: 'cloud-mode', active: true, canWrite: true, reason: 'التحقق من اشتراك الوضع السحابي يتم عبر نظامه الحالي.' });
        this.applyUi();
        return this.getStatus();
      }
      lastStatus = await validateStoredLicense();
      this.applyUi();
      this.renderManagementCard();
      return this.getStatus();
    },

    openActivationPage() {
      if (!this.shouldEnforceLocalMode()) { alert('تفعيل الاشتراك المحلي متاح فقط عند اختيار تشغيل محلي على هذا الجهاز.'); return; }
      const overlay = document.getElementById('local-license-screen');
      if (!overlay) { alert('صفحة تفعيل الاشتراك المحلي غير محملة. حدّث البرنامج ثم حاول مرة أخرى.'); return; }
      const id = document.getElementById('local-license-installation-id');
      if (id) id.value = getInstallationId();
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
        if (status) status.textContent = 'تم نسخ معرف هذا الجهاز.';
      } catch (_) {
        const input = document.getElementById('local-license-installation-id');
        input?.select();
        alert('تعذر النسخ التلقائي. تم تحديد معرف الجهاز؛ انسخه يدوياً.');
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
        if (payload.installationId !== getInstallationId()) throw new Error('هذا الكود صادر لجهاز آخر. أرسل معرف جهازك الصحيح لإصدار كود مطابق.');
        const now = Date.now();
        const issuedAt = Date.parse(payload.issuedAt || '');
        if (!Number.isFinite(issuedAt) || issuedAt > now + 24 * 60 * 60 * 1000) throw new Error('تاريخ إصدار الترخيص غير صالح.');
        if (payload.expiresAt !== null && (!Number.isFinite(Date.parse(payload.expiresAt)) || Date.parse(payload.expiresAt) <= now)) throw new Error('انتهت صلاحية كود الاشتراك قبل تفعيله.');
        const history = readJson(HISTORY_KEY, []);
        if (Array.isArray(history) && history.some(item => item?.licenseId === payload.licenseId)) throw new Error('تم استخدام كود الترخيص هذا من قبل ولا يمكن تفعيله مرة أخرى.');
        const previousRecord = localStorage.getItem(LICENSE_KEY);
        const record = { token: code, licenseId: payload.licenseId, activatedAt: new Date(now).toISOString(), installationId: getInstallationId() };
        localStorage.setItem(LICENSE_KEY, JSON.stringify(record));
        lastStatus = await validateStoredLicense();
        if (!lastStatus.active) {
          if (previousRecord === null) {
            localStorage.removeItem(LICENSE_KEY);
            lastStatus = Object.freeze({ state: 'missing', active: false, canWrite: false, reason: 'لا يوجد اشتراك محلي مفعل.' });
          } else {
            localStorage.setItem(LICENSE_KEY, previousRecord);
            lastStatus = await validateStoredLicense();
          }
          throw new Error(lastStatus.reason || 'تعذر اعتماد الترخيص بعد حفظه.');
        }
        localStorage.setItem(HISTORY_KEY, JSON.stringify([...(Array.isArray(history) ? history : []), { licenseId: payload.licenseId, activatedAt: record.activatedAt }].slice(-100)));
        this.applyUi();
        this.closeActivationPage();
        this.renderManagementCard();
        alert(`تم تفعيل الاشتراك المحلي بنجاح.\nنوع الاشتراك: ${payload.planLabel || payload.plan}\n${payload.expiresAt ? `تاريخ الانتهاء: ${new Date(payload.expiresAt).toLocaleDateString('ar-EG')}` : 'الصلاحية: دائم'}`);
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
      document.documentElement.classList.toggle('bakry-local-unlicensed', local && !allowed);
      document.documentElement.classList.toggle('bakry-local-licensed', local && allowed);
      const banner = document.getElementById('local-license-readonly-banner');
      if (banner) banner.style.display = local && !allowed ? 'block' : 'none';
      const selfPassword = document.getElementById('sidebar-change-password-btn');
      if (selfPassword) selfPassword.style.display = local && allowed ? 'inline-flex' : 'none';
      // CSS hides local write controls in read-only mode; the MotoDB mutation guard
      // is the enforcement boundary. Do not mass-toggle disabled flags because a
      // legitimate disabled/loading state may belong to another feature.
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
      if (stateEl) stateEl.textContent = !status || status.state === 'uninitialized' ? 'جارٍ التحقق من الترخيص...' : status.active ? `فعال — ${status.planLabel || 'اشتراك محلي'}` : status.state === 'missing' ? 'غير مفعل — وضع القراءة فقط' : `غير فعال — ${status.reason}`;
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

  function readJson(key, fallback) { try { const value = JSON.parse(localStorage.getItem(key) || ''); return value ?? fallback; } catch (_) { return fallback; } }
  function getInstallationId() {
    let id = '';
    try { id = String(localStorage.getItem(INSTALL_KEY) || ''); } catch (_) {}
    if (/^[0-9a-f-]{36}$/i.test(id)) return id;
    id = globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
    try { localStorage.setItem(INSTALL_KEY, id); } catch (_) {}
    return id;
  }
  function decodeBase64Url(text) {
    const normalized = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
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
    const parts = String(token).trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'BKRY1') throw new Error('صيغة كود الاشتراك غير صحيحة.');
    let payload;
    try { payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1]))); } catch (_) { throw new Error('بيانات كود الاشتراك غير قابلة للقراءة.'); }
    const allowedPlans = new Set(['permanent', 'annual', 'semiannual', 'quarterly', 'custom']);
    const issuedAt = Date.parse(payload.issuedAt || '');
    const expiry = payload.expiresAt === null ? null : Date.parse(payload.expiresAt || '');
    if (payload.app !== 'bakry-erp-local' || payload.version !== 1 || !/^[0-9a-f-]{36}$/i.test(String(payload.licenseId || '')) || !/^[0-9a-f-]{36}$/i.test(String(payload.installationId || '')) || !allowedPlans.has(payload.plan) || !Number.isFinite(issuedAt) || (payload.expiresAt !== null && (!Number.isFinite(expiry) || expiry <= issuedAt)) || (payload.plan === 'permanent' && payload.expiresAt !== null) || (payload.plan !== 'permanent' && payload.expiresAt === null)) throw new Error('بيانات الترخيص لا تخص إصدار Bakry المحلي أو تحتوي على تواريخ/حقول غير صالحة.');
    let valid = false;
    try { valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await getVerificationKey(), decodeBase64Url(parts[2]), encoder.encode(parts[1])); }
    catch (_) { throw new Error('تعذر التحقق التشفيري من الكود. تأكد من تشغيل البرنامج في متصفح يدعم Web Crypto عبر اتصال آمن.'); }
    if (!valid) throw new Error('توقيع كود الاشتراك غير صحيح أو تم العبث به.');
    return { payload, token };
  }
  function readClock() {
    const local = Number(localStorage.getItem(CLOCK_KEY) || 0);
    const cookieMatch = document.cookie.match(new RegExp(`(?:^|; )${CLOCK_COOKIE}=([^;]+)`));
    const cookie = cookieMatch ? Number(decodeURIComponent(cookieMatch[1])) : 0;
    return Math.max(Number.isFinite(local) ? local : 0, Number.isFinite(cookie) ? cookie : 0);
  }
  function writeClock(now) {
    const high = Math.max(readClock(), now);
    localStorage.setItem(CLOCK_KEY, String(high));
    document.cookie = `${CLOCK_COOKIE}=${encodeURIComponent(String(high))}; Max-Age=31536000; Path=/; SameSite=Strict`;
  }
  async function validateStoredLicense() {
    const raw = localStorage.getItem(LICENSE_KEY);
    if (!raw) return Object.freeze({ state: 'missing', active: false, canWrite: false, reason: 'لا يوجد اشتراك محلي مفعل.' });
    let stored;
    try { stored = JSON.parse(raw); } catch (_) { return Object.freeze({ state: 'tampered', active: false, canWrite: false, reason: 'سجل الترخيص المحلي تالف أو تم العبث به.' }); }
    try {
      const { payload } = await verifyToken(stored.token);
      if (payload.installationId !== getInstallationId() || stored.installationId !== getInstallationId()) return Object.freeze({ state: 'device-mismatch', active: false, canWrite: false, reason: 'الترخيص لا يطابق هوية هذا الجهاز.' });
      const now = Date.now();
      const high = readClock();
      if (high && now + CLOCK_TOLERANCE_MS < high) return Object.freeze({ state: 'clock-rollback', active: false, canWrite: false, reason: 'تم رصد رجوع ساعة الجهاز إلى وقت أقدم من آخر وقت موثق؛ راجع ساعة الجهاز وأعد تشغيل البرنامج.' });
      if (payload.expiresAt && Date.parse(payload.expiresAt) <= now) return Object.freeze({ state: 'expired', active: false, canWrite: false, reason: 'انتهت مدة الاشتراك المحلي.' , plan: payload.plan, planLabel: payload.planLabel, expiresAt: payload.expiresAt });
      if (Date.parse(payload.issuedAt || '') > now + 24 * 60 * 60 * 1000) return Object.freeze({ state: 'invalid-date', active: false, canWrite: false, reason: 'تاريخ إصدار الترخيص غير صحيح.' });
      writeClock(now);
      return Object.freeze({ state: 'active', active: true, canWrite: true, licenseId: payload.licenseId, plan: payload.plan, planLabel: payload.planLabel, expiresAt: payload.expiresAt || null, issuedAt: payload.issuedAt, reason: 'الترخيص المحلي صالح.' });
    } catch (error) {
      return Object.freeze({ state: 'invalid', active: false, canWrite: false, reason: error.message || 'تعذر التحقق من الترخيص المحلي.' });
    }
  }

  window.BakryLocalLicense = api;
  window.App = window.App || {};
  window.App.LocalLicense = api;
  window.addEventListener('storage', event => {
    if ([LICENSE_KEY, CLOCK_KEY].includes(event.key)) api.initialize().catch(error => console.warn('Local license refresh:', error));
  });
})();
