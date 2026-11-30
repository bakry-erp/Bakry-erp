/* Owner page composition root. Auth, provisioning, dashboard and API remain separate modules. */
(() => {
  'use strict';
  let initialized = false;
  function prepareOwnerCredentials() {
    // The owner username is displayed as fixed text, so browser autofill cannot replace it with a tenant name.
    const password = document.getElementById('owner-password');
    if (password) {
      password.value = '';
      password.setAttribute('autocomplete', 'new-password');
      password.setAttribute('readonly', 'readonly');
      password.addEventListener('focus', () => password.removeAttribute('readonly'), { once: true });
    }
  }
  function init() {
    if (initialized) return;
    initialized = true;
    const owner = window.BakryOwner;
    prepareOwnerCredentials();
    owner.$('owner-login-form')?.addEventListener('submit', window.BakryOwnerAuth.login);
    owner.$('code-form')?.addEventListener('submit', window.BakryOwnerSubscriptions.createCode);
    owner.$('initial-tenant-form')?.addEventListener('submit', window.BakryOwnerProvisioning.provision);
    owner.$('refresh-btn')?.addEventListener('click', window.BakryOwnerSubscriptions.refresh);
    owner.$('logout-btn')?.addEventListener('click', window.BakryOwnerAuth.logout);
    owner.$('code-duration')?.addEventListener('change', window.BakryOwnerSubscriptions.updateCodeForm);
    owner.$('code-user-limit-mode')?.addEventListener('change', window.BakryOwnerSubscriptions.updateCodeForm);
    owner.$('initial-tenant-duration')?.addEventListener('change', () => {
      owner.$('initial-month-mode-wrap').classList.toggle('hidden', !owner.$('initial-tenant-duration').value.startsWith('month_'));
    });
    owner.$('copy-code-btn')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(owner.$('new-code-value').textContent); owner.message('global-message', 'تم نسخ كود التفعيل.', 'success'); }
      catch { owner.message('global-message', 'تعذر النسخ التلقائي؛ حدّد الكود وانسخه يدويًا.'); }
    });
    owner.$('copy-initial-tenant-id')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(owner.$('initial-tenant-id').textContent); owner.message('global-message', 'تم نسخ معرّف المنشأة.', 'success'); }
      catch { owner.message('global-message', 'تعذر النسخ التلقائي؛ حدّد المعرّف وانسخه يدويًا.'); }
    });
    window.BakryOwnerSubscriptions.updateCodeForm();
    owner.$('initial-month-mode-wrap').classList.toggle('hidden', !owner.$('initial-tenant-duration').value.startsWith('month_'));
    const lastTenantId = localStorage.getItem('bakry_initial_tenant_id');
    if (lastTenantId) {
      owner.$('initial-tenant-id').textContent = lastTenantId;
      owner.$('initial-tenant-result-panel').classList.remove('hidden');
    }
    const savedToken = sessionStorage.getItem('bakry_owner_token');
    if (savedToken) {
      owner.state.token = savedToken;
      try { window.BakryOwnerApi.getBase(); owner.setAuthenticated(true); window.BakryOwnerSubscriptions.refresh(); }
      catch { window.BakryOwnerAuth.logout(); }
    }
  }
  window.BakryOwnerBootstrap = Object.freeze({ init });
})();
