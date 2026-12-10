/* Native Windows multi-tab host. All child routes remain same-origin inside this window. */
(() => {
  'use strict';
  const list = document.getElementById('desktop-tab-list');
  const stack = document.getElementById('desktop-view-stack');
  const tabs = new Map();
  const closedTabs = [];
  let activeId = null;
  let sequence = 0;
  const BASE = new URL('./', location.href);

  function localUrl(raw) {
    const value = new URL(String(raw || 'index.html'), BASE);
    if (value.origin !== location.origin || value.pathname.startsWith('/api/')) {
      throw new Error('فتح الصفحات الخارجية أو مسارات API مباشرة غير مسموح من تبويبات البرنامج.');
    }
    return value.href;
  }
  function titleFor(tab) {
    return String(tab.title || 'Bakry ERP').replace(/[\u0000-\u001f]/g, '').slice(0, 48) || 'Bakry ERP';
  }
  function activate(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    activeId = id;
    for (const item of tabs.values()) {
      const active = item.id === id;
      item.frame.classList.toggle('is-active', active);
      item.frame.setAttribute('aria-hidden', active ? 'false' : 'true');
      item.button.classList.toggle('is-active', active);
      item.button.setAttribute('aria-selected', active ? 'true' : 'false');
      item.frame.contentWindow?.postMessage({ type: 'BAKRY_DESKTOP_TAB_ACTIVE', active }, location.origin);
    }
    tab.frame.focus({ preventScroll: true });
  }
  function renderButton(tab) {
    tab.button.setAttribute('aria-label', titleFor(tab));
    tab.button.title = titleFor(tab);
    const label = tab.button.querySelector('.desktop-tab-title');
    if (label) label.textContent = titleFor(tab);
  }
  function createTab(rawUrl, title = 'Bakry ERP') {
    let href;
    try { href = localUrl(rawUrl); }
    catch (error) { window.alert(error.message); return null; }
    const id = `tab-${++sequence}`;
    const button = document.createElement('button');
    button.className = 'desktop-tab'; button.type = 'button'; button.role = 'tab';
    button.innerHTML = '<span class="desktop-tab-title"></span><span class="desktop-tab-close" aria-hidden="true">×</span>';
    button.addEventListener('click', event => {
      if (event.target.closest('.desktop-tab-close')) { closeTab(id); return; }
      activate(id);
    });
    const frame = document.createElement('iframe');
    frame.className = 'desktop-tab-frame'; frame.title = title; frame.name = id;
    frame.setAttribute('allow', 'clipboard-read; clipboard-write');
    frame.referrerPolicy = 'same-origin'; frame.src = href;
    const tab = { id, title, href, button, frame };
    tabs.set(id, tab); list.appendChild(button); stack.appendChild(frame); renderButton(tab);
    frame.addEventListener('load', () => {
      try {
        const childTitle = frame.contentDocument?.title;
        if (childTitle) { tab.title = childTitle; renderButton(tab); }
        frame.contentWindow?.postMessage({ type: 'BAKRY_DESKTOP_TAB_ACTIVE', active: activeId === id }, location.origin);
      } catch (_) {}
    });
    activate(id);
    return tab;
  }
  function closeTab(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    if (tabs.size === 1) {
      if (!window.confirm('ده آخر تبويب مفتوح. هل تريد إغلاق برنامج Bakry ERP بالكامل؟')) return;
      const native = window.pywebview?.api;
      if (typeof native?.close_app === 'function') Promise.resolve(native.close_app()).catch(error => window.alert(error?.message || 'تعذر إغلاق البرنامج.'));
      return;
    }
    const currentIds = [...tabs.keys()];
    const closedIndex = currentIds.indexOf(id);
    const remaining = currentIds.filter(key => key !== id);
    const next = remaining[Math.max(0, Math.min(closedIndex - 1, remaining.length - 1))] || remaining[0];
    closedTabs.push({ href: tab.frame.contentWindow?.location?.href || tab.href, title: tab.title });
    if (closedTabs.length > 10) closedTabs.shift();
    tab.frame.src = 'about:blank';
    tab.frame.remove(); tab.button.remove(); tabs.delete(id);
    if (activeId === id) activate(next);
  }
  function routeNewTab(url, title) { createTab(url || (tabs.get(activeId)?.frame.contentWindow?.location?.href || 'index.html'), title); }
  function onMessage(event) {
    if (event.origin !== location.origin || !event.data || typeof event.data !== 'object') return;
    const data = event.data;
    const sourceTab = [...tabs.values()].find(tab => tab.frame.contentWindow === event.source);
    if (!sourceTab) return;
    if (data.type === 'BAKRY_DESKTOP_NATIVE_RPC') {
      const allowed = new Set(['save_file','toggle_fullscreen','close_app','get_latest_installer_info','download_latest_installer','get_download_progress','launch_downloaded_installer','import_case_image','scan_case_image','read_case_image','get_app_data_location','choose_backup_directory','get_backup_directory_status','clear_backup_directory','mirror_backup_file','save_backup_file']);
      const method = String(data.method || '');
      if (!allowed.has(method)) {
        event.source.postMessage({ type:'BAKRY_DESKTOP_NATIVE_RPC_RESULT', requestId:data.requestId, error:'طلب Windows غير مسموح به.' }, location.origin);
        return;
      }
      const waitForNative = async () => {
        const started = Date.now();
        while (Date.now() - started < 10000) {
          const api = window.pywebview?.api;
          if (api && typeof api[method] === 'function') return api;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        throw new Error('خدمة Windows الأصلية لم تكتمل تهيئتها. أغلق البرنامج وافتحه مرة أخرى إذا استمر العطل.');
      };
      Promise.resolve().then(waitForNative).then(native => native[method](...(Array.isArray(data.args) ? data.args : []))).then(result => {
        event.source.postMessage({ type:'BAKRY_DESKTOP_NATIVE_RPC_RESULT', requestId:data.requestId, result }, location.origin);
      }).catch(error => {
        event.source.postMessage({ type:'BAKRY_DESKTOP_NATIVE_RPC_RESULT', requestId:data.requestId, error:String(error?.message || error || 'تعذر تنفيذ طلب Windows.') }, location.origin);
      });
      return;
    }
    if (data.type === 'BAKRY_DESKTOP_NEW_TAB') routeNewTab(data.url, data.title);
    else if (data.type === 'BAKRY_DESKTOP_CYCLE_TAB') { const ids=[...tabs.keys()]; const index=ids.indexOf(activeId); const delta=data.reverse?-1:1; activate(ids[(index+delta+ids.length)%ids.length]); }
    else if (data.type === 'BAKRY_DESKTOP_REOPEN_TAB') { const last=closedTabs.pop(); if(last)createTab(last.href,last.title); }
    else if (data.type === 'BAKRY_DESKTOP_UPDATE_TITLE') { sourceTab.title = String(data.title || 'Bakry ERP'); renderButton(sourceTab); }
    else if (data.type === 'BAKRY_DESKTOP_CLOSE_TAB') closeTab(sourceTab.id);
    else if (data.type === 'BAKRY_DESKTOP_EXTERNAL_BLOCKED') {
      window.BakryDesktopBridge?.notify?.(String(data.message || 'تم منع فتح رابط خارجي خارج البرنامج.'));
    }
  }
  window.addEventListener('message', onMessage);
  document.getElementById('desktop-new-tab')?.addEventListener('click', () => routeNewTab('index.html#dashboard', 'لوحة التحكم'));
  document.addEventListener('keydown', event => {
    if (event.key === 'F11') { event.preventDefault(); const api=window.pywebview?.api; if (typeof api?.toggle_fullscreen==='function') Promise.resolve(api.toggle_fullscreen()).catch(error=>window.alert(error.message||error)); return; }
    if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'p') { event.preventDefault(); const active=tabs.get(activeId); active?.frame.contentWindow?.focus(); active?.frame.contentWindow?.print?.(); return; }
    if (event.key === 'F5' || (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'r')) {
      event.preventDefault(); const active = tabs.get(activeId); if (active) active.frame.contentWindow?.location.reload(); return;
    }
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 't') {
      event.preventDefault(); const last = closedTabs.pop(); if (last) createTab(last.href, last.title); return;
    }
    if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 't') { event.preventDefault(); routeNewTab('index.html#dashboard', 'تبويب جديد'); return; }
    if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'w') { event.preventDefault(); if (activeId) closeTab(activeId); return; }
    if (event.ctrlKey && event.key === 'Tab') {
      event.preventDefault(); const ids = [...tabs.keys()]; const index = ids.indexOf(activeId); const delta = event.shiftKey ? -1 : 1; activate(ids[(index + delta + ids.length) % ids.length]);
    }
  }, true);
  window.BakryDesktopTabs = Object.freeze({ create: createTab, close: closeTab, activate, count: () => tabs.size, activeId: () => activeId });
  createTab('index.html#dashboard', 'لوحة التحكم');
})();
