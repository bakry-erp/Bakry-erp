/* Runs only inside the embedded native EXE child frame. */
(() => {
  'use strict';
  if (window.__BAKRY_LOCAL_DESKTOP__ !== true) return;
  const parentOrigin = location.origin;
  window.__BAKRY_DESKTOP_TAB_ACTIVE = true;
  const send = (type, extra = {}) => { try { parent.postMessage({ type, ...extra }, parentOrigin); } catch (_) {} };
  const safeUrl = value => {
    const url = new URL(String(value || location.href), location.href);
    return url.origin === parentOrigin && !url.pathname.startsWith('/api/') ? url.href : null;
  };
  let titleTimer = null;
  const publishTitle = () => send('BAKRY_DESKTOP_UPDATE_TITLE', { title: document.title || 'Bakry ERP' });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', publishTitle, { once: true }); else publishTitle();
  new MutationObserver(() => { clearTimeout(titleTimer); titleTimer = setTimeout(publishTitle, 120); }).observe(document.querySelector('title') || document.head, { childList: true, subtree: true, characterData: true });
  window.addEventListener('hashchange', publishTitle);
  window.addEventListener('message', event => {
    if (event.origin !== parentOrigin || event.source !== parent) return;
    if (event.data?.type === 'BAKRY_DESKTOP_TAB_ACTIVE') {
      window.__BAKRY_DESKTOP_TAB_ACTIVE = event.data.active === true;
      window.dispatchEvent(new CustomEvent('bakry:desktop-tab-active', { detail: { active: window.__BAKRY_DESKTOP_TAB_ACTIVE } }));
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'F5' || (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'r')) {
      event.preventDefault(); event.stopPropagation(); location.reload(); return;
    }
    if (event.key === 'F11') { event.preventDefault(); event.stopPropagation(); window.BakryDesktopBridge?.toggleFullscreen?.(); return; }
    if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'p') { event.preventDefault(); event.stopPropagation(); window.print(); return; }
    if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
      event.preventDefault(); event.stopPropagation();
      const focusedForm = document.activeElement?.form || document.activeElement?.closest?.('form');
      if (focusedForm?.requestSubmit) focusedForm.requestSubmit();
      else window.App?.showDesktopToast?.('الحفظ التلقائي', 'عمليات البرنامج تُحفظ مباشرة في SQLite عند تأكيدها.');
      return;
    }
    if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault(); event.stopPropagation();
      const activePage = document.querySelector('.page.active');
      const search = activePage?.querySelector('input[type="search"], input[placeholder*="بحث"], input[aria-label*="بحث"]');
      if (search) { search.focus(); search.select?.(); }
      else window.App?.showDesktopToast?.('البحث', 'لا يوجد حقل بحث في الصفحة المفتوحة حاليًا.');
      return;
    }
    if (event.ctrlKey && !event.altKey && event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); send('BAKRY_DESKTOP_CYCLE_TAB', { reverse: event.shiftKey === true }); return; }
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 't') { event.preventDefault(); event.stopPropagation(); send('BAKRY_DESKTOP_REOPEN_TAB'); return; }
    if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 't') { event.preventDefault(); send('BAKRY_DESKTOP_NEW_TAB', { url: location.href, title: 'تبويب جديد' }); }
    if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'w') { event.preventDefault(); send('BAKRY_DESKTOP_CLOSE_TAB'); }
  }, true);
  document.addEventListener('click', event => {
    const anchor = event.target?.closest?.('a[href]');
    if (!anchor) return;
    if (!(event.ctrlKey || event.metaKey || event.button === 1 || anchor.target === '_blank')) return;
    const href = safeUrl(anchor.href);
    event.preventDefault(); event.stopPropagation();
    if (href) send('BAKRY_DESKTOP_NEW_TAB', { url: href, title: anchor.textContent?.trim() || 'تبويب جديد' });
    else send('BAKRY_DESKTOP_EXTERNAL_BLOCKED', { message: 'الروابط الخارجية لا تفتح متصفحًا خارج Bakry ERP.' });
  }, true);
  const nativeWindowOpen = window.open.bind(window);
  window.open = function(url, target, features) {
    const href = safeUrl(url);
    if (href) { send('BAKRY_DESKTOP_NEW_TAB', { url: href, title: 'تبويب جديد' }); return null; }
    send('BAKRY_DESKTOP_EXTERNAL_BLOCKED', { message: 'تم منع فتح نافذة خارجية من داخل EXE.' });
    return null;
  };
  window.BakryDesktopTabs = Object.freeze({ open: (url, title) => { const href = safeUrl(url); if (href) send('BAKRY_DESKTOP_NEW_TAB', { url: href, title }); } });
})();
