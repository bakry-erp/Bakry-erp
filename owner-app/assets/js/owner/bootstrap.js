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
    owner.$('tenant-form')?.addEventListener('submit', window.BakryOwnerSubscriptions.createTenant);
    owner.$('refresh-btn')?.addEventListener('click', window.BakryOwnerSubscriptions.refresh);
    owner.$('logout-btn')?.addEventListener('click', window.BakryOwnerAuth.logout);
    owner.$('code-duration')?.addEventListener('change', window.BakryOwnerSubscriptions.updateCodeForm);
    owner.$('code-user-limit-mode')?.addEventListener('change', window.BakryOwnerSubscriptions.updateCodeForm);
    owner.$('tenant-duration')?.addEventListener('change', () => {
      owner.$('tenant-month-mode-wrap').classList.toggle('hidden', !owner.$('tenant-duration').value.startsWith('month_'));
    });
    owner.$('copy-code-btn')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(owner.$('new-code-value').textContent); owner.message('global-message', 'تم نسخ كود التفعيل.', 'success'); }
      catch { owner.message('global-message', 'تعذر النسخ التلقائي؛ حدّد الكود وانسخه يدويًا.'); }
    });
    window.BakryOwnerSubscriptions.updateCodeForm();
    owner.$('tenant-month-mode-wrap')?.classList.toggle('hidden', !owner.$('tenant-duration').value.startsWith('month_'));
    const savedToken = sessionStorage.getItem('bakry_license_manager_owner_token_v1');
    if (savedToken) {
      owner.state.token = savedToken;
      try { window.BakryOwnerApi.getBase(); owner.setAuthenticated(true); window.BakryOwnerSubscriptions.refresh(); }
      catch { window.BakryOwnerAuth.logout(); }
    }
  }
  window.BakryOwnerBootstrap = Object.freeze({ init });
})();
