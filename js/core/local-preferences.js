/* Stable per-device preferences for the standalone local workspace. */
(() => {
  'use strict';

  const DEFAULT_BRANCH_KEY = 'default-branch';
  const BRANDING_KEY = 'local-branding-v1';
  let persistRequest = null;

  function isTenantPartition() {
    return Boolean(window.BakryTenantStorage?.isTenantPartition?.());
  }

  async function getDefaultBranch(availableBranches = []) {
    const allowed = Array.isArray(availableBranches) ? availableBranches.map(value => String(value || '').trim()).filter(Boolean) : [];
    if (isTenantPartition()) {
      return String(window.BakryTenantStorage?.get('motomax_local_branch') || '').trim();
    }

    await window.MotoDB?.ensureReady?.();
    let saved = String(await window.MotoDB.getLocalPreference(DEFAULT_BRANCH_KEY).catch(() => '') || '').trim();
    if (!saved) {
      // One-time, non-destructive migration from the old browser preference.
      saved = String(window.BakryTenantStorage?.get('motomax_local_branch') || localStorage.getItem('motomax_local_branch') || '').trim();
      if (saved) await window.MotoDB.saveLocalPreference(DEFAULT_BRANCH_KEY, saved).catch(() => {});
    }

    // Keep a temporarily unmatched name rather than deleting it. A branch list
    // may still be loading or the saved branch may have been renamed.
    if (saved && allowed.length) {
      const normalized = saved.replace(/\s+/g, ' ');
      const match = allowed.find(name => name.replace(/\s+/g, ' ') === normalized);
      if (match) saved = match;
    }
    return saved;
  }

  async function setDefaultBranch(name, availableBranches = []) {
    const clean = String(name || '').trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('اختر الفرع الافتراضي أولاً.');
    const allowed = Array.isArray(availableBranches) ? availableBranches.map(value => String(value || '').trim()) : [];
    if (allowed.length && !allowed.includes(clean)) throw new Error('الفرع المحدد غير موجود في دليل الفروع المحفوظ.');

    if (isTenantPartition()) {
      const ok = window.BakryTenantStorage?.set('motomax_local_branch', clean);
      if (ok === false) throw new Error('تعذر حفظ الفرع الافتراضي على هذا الجهاز.');
      return true;
    }

    await window.MotoDB.ensureReady();
    await window.MotoDB.saveLocalPreference(DEFAULT_BRANCH_KEY, clean);
    // Keep a legacy mirror for older modules; SQLite local preferences are canonical.
    try { localStorage.setItem('motomax_local_branch', clean); } catch (_) {}
    return true;
  }

  async function clearDefaultBranch() {
    if (isTenantPartition()) {
      window.BakryTenantStorage?.remove('motomax_local_branch');
      return true;
    }
    await window.MotoDB.ensureReady();
    await window.MotoDB.deleteLocalPreference(DEFAULT_BRANCH_KEY);
    try { localStorage.removeItem('motomax_local_branch'); } catch (_) {}
    return true;
  }


  async function getBranding() {
    // Device-local branding is available in standalone local mode and in an
    // offline primary-device partition, but never overrides an active cloud session.
    if (window.CloudSync?.isActive?.()) return null;
    await window.MotoDB?.ensureReady?.();
    const raw = await window.MotoDB.getLocalPreference(BRANDING_KEY).catch(() => '');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && String(parsed.name || '').trim()) return parsed;
      } catch (_) {}
    }
    if (isTenantPartition()) return null;
    try {
      const legacy = JSON.parse(localStorage.getItem('motomax_branding') || 'null');
      return legacy && typeof legacy === 'object' ? legacy : null;
    } catch (_) { return null; }
  }

  async function setBranding(value) {
    if (window.CloudSync?.isActive?.()) return false;
    if (!value || typeof value !== 'object' || !String(value.name || '').trim()) {
      throw new Error('اسم المعرض غير صالح للحفظ المحلي.');
    }
    await window.MotoDB.ensureReady();
    const safe = { ...value };
    delete safe.theme;
    delete safe.logo;
    await window.MotoDB.saveLocalPreference(BRANDING_KEY, JSON.stringify(safe));
    if (!isTenantPartition()) {
      try { localStorage.setItem('motomax_branding', JSON.stringify(safe)); } catch (_) {}
    }
    return true;
  }

  function requestPersistentStorage() {
    if (persistRequest) return persistRequest;
    persistRequest = (async () => {
      try {
        if (!navigator.storage?.persist) return { supported: false, persisted: false };
        const current = await navigator.storage.persisted?.().catch(() => false);
        const persisted = current || await navigator.storage.persist();
        return { supported: true, persisted: Boolean(persisted) };
      } catch (error) {
        return { supported: true, persisted: false, error: String(error?.message || error) };
      }
    })().finally(() => { persistRequest = null; });
    return persistRequest;
  }

  window.BakryLocalPreferences = Object.freeze({
    getDefaultBranch,
    setDefaultBranch,
    clearDefaultBranch,
    requestPersistentStorage,
    defaultBranchKey: DEFAULT_BRANCH_KEY,
    getBranding,
    setBranding
  });
})();
