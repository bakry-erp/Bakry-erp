/* Prevent browser password managers from crossing tenant and owner credential scopes. */
(() => {
  'use strict';
  const fields = [
    'login-tenant-slug',
    'login-cloud-username',
    'login-password',
    'activation-admin-username',
    'activation-admin-password'
  ];
  function prepare() {
    for (const id of fields) {
      const input = document.getElementById(id);
      if (!input) continue;
      input.setAttribute('autocomplete', id.endsWith('password') || id === 'login-password' ? 'new-password' : 'off');
      input.setAttribute('readonly', 'readonly');
      input.addEventListener('focus', () => input.removeAttribute('readonly'), { once: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', prepare, { once: true });
  else prepare();
  window.BakryCredentialIsolation = Object.freeze({ prepare });
})();
