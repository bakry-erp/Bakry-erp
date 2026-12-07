/* Owner-only authentication. The username belongs to the system owner, not a tenant admin. */
(() => {
  'use strict';
  const owner = window.BakryOwner;
  async function login(event) {
    event.preventDefault();
    owner.message('login-message', '');
    const button = document.querySelector('#owner-login-form button[type="submit"]');
    if (button) { button.disabled = true; button.dataset.originalText ||= button.textContent; button.textContent = 'جارٍ الاتصال بالخادم...'; }
    try {
      const username = 'admin'; // System-owner identity; never read from the tenant login form or browser autofill.
      const password = owner.$('owner-password')?.value || '';
      if (!password) throw new Error('أدخل كلمة مرور مالك النظام.');
      const { response, body } = await window.BakryOwnerApi.login(username, password);
      if (!response.ok) {
        const errors = {
          invalid_credentials: 'اسم المستخدم أو كلمة مرور مالك النظام غير صحيحين.',
          too_many_attempts: 'محاولات دخول مالك النظام كثيرة؛ انتظر قليلًا قبل المحاولة مرة أخرى.'
        };
        throw new Error(errors[body.error] || body.error || `فشل دخول مالك النظام (HTTP ${response.status}).`);
      }
      if (!body.token || body.role !== 'owner') throw new Error('استجاب الخادم دون جلسة مالك نظام صالحة. لم يتم تسجيل الدخول.');
      owner.state.token = body.token;
      sessionStorage.setItem('bakry_license_manager_owner_token_v1', body.token);
      // The owner token is never stored in the tenant session key or localStorage.
      owner.$('owner-password').value = '';
      owner.message('login-message', 'تم تسجيل دخول مالك النظام بنجاح.', 'success');
      owner.setAuthenticated(true);
      await window.BakryOwnerSubscriptions.refresh();
    } catch (error) {
      owner.message('login-message', error.message || 'تعذر تسجيل دخول مالك النظام.');
    } finally {
      if (button) { button.disabled = false; button.textContent = button.dataset.originalText || 'دخول آمن'; }
    }
  }
  function logout() {
    owner.state.token = '';
    sessionStorage.removeItem('bakry_license_manager_owner_token_v1');
    owner.setAuthenticated(false);
    owner.$('owner-password').value = '';
  }
  window.BakryOwnerAuth = Object.freeze({ login, logout });
})();
