/* EXE-only visual behavior. Browser and installed PWA surfaces remain unchanged. */
(() => {
  'use strict';
  if (window.BakryDesktopRuntime?.isDesktop !== true) return;
  const apply = () => {
    document.body.classList.add('bakry-desktop-exe');
    const install = document.getElementById('bakry-install-app-btn');
    if (install) { install.hidden = true; install.style.display = 'none'; install.setAttribute('aria-hidden', 'true'); }
    const help = document.getElementById('bakry-install-help');
    if (help) { help.hidden = true; help.style.display = 'none'; help.setAttribute('aria-hidden', 'true'); }
    const menu = document.getElementById('menu-cases');
    if (menu && currentRole === 'admin') menu.style.display = 'flex';
    const license = document.getElementById('outgoing-license');
    if (license) { license.removeAttribute('pattern'); license.removeAttribute('title'); license.removeAttribute('data-format'); }
    document.querySelectorAll('[data-outgoing-license-help], #outgoing-license-help').forEach(node => { node.textContent = 'اكتب رقم الرخصة كما هو، ويمكن استخدام الحروف والأرقام والمسافات والرموز.'; });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply, { once: true }); else apply();
  window.addEventListener('bakry:auth-ready', apply);
  window.addEventListener('bakry:role-changed', apply);
  const originalSwitchRole = window.App?.switchUserRole;
  if (typeof originalSwitchRole === 'function' && !originalSwitchRole.__desktopCasesGate) {
    const wrapped = function(...args) { const result = originalSwitchRole.apply(this,args); setTimeout(apply,0); return result; };
    wrapped.__desktopCasesGate = true; window.App.switchUserRole = wrapped;
  }
})();
