/* Native Windows multi-tab host. All child routes remain same-origin inside this window. */
(() => {
  'use strict';
  const list = document.getElementById('desktop-tab-list');
  const stack = document.getElementById('desktop-view-stack');
  const tabs = new Map();
  const closedTabs = [];
  let activeId = null;
  let sequence = 0;
  let clockTimer = null;
  let activeThemeObserver = null;
  const clockSettings = (() => { try { return { format: '24h', showDate: true, ...JSON.parse(localStorage.getItem('bakry-desktop-clock-settings-v1') || '{}') }; } catch (_) { return { format: '24h', showDate: true }; } })();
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
  function applyHostTheme(theme) {
    const value = ['light','dark','bluegold'].includes(String(theme)) ? String(theme) : 'light';
    document.documentElement.dataset.theme = value;
    document.body.dataset.theme = value;
  }
  function syncThemeFromTab(tab) {
    try { applyHostTheme(tab?.frame?.contentDocument?.documentElement?.getAttribute('data-theme') || 'light'); } catch (_) { applyHostTheme('light'); }
  }
  function observeTabTheme(tab) {
    try {
      if (activeThemeObserver) activeThemeObserver.disconnect();
      const root = tab.frame.contentDocument?.documentElement;
      if (!root) return;
      syncThemeFromTab(tab);
      activeThemeObserver = new MutationObserver(() => { if (activeId === tab.id) syncThemeFromTab(tab); });
      activeThemeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    } catch (_) { /* Same-origin pages normally permit observation; fallback is light theme. */ }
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
    observeTabTheme(tab);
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
        if (activeId === id) observeTabTheme(tab);
      } catch (_) {}
    });
    activate(id);
    return tab;
  }
  function persistClockSettings() {
    try { localStorage.setItem('bakry-desktop-clock-settings-v1', JSON.stringify(clockSettings)); } catch (_) {}
  }
  function renderClock() {
    const now = new Date();
    const format = clockSettings.format === '12h' ? '12h' : '24h';
    const time = document.getElementById('desktop-clock-time');
    const date = document.getElementById('desktop-clock-date');
    if (time) time.textContent = new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: format === '12h' }).format(now);
    if (date) { date.hidden = !clockSettings.showDate; date.textContent = clockSettings.showDate ? new Intl.DateTimeFormat('ar-EG', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(now) : ''; }
    const secondHand = document.getElementById('desktop-clock-second');
    if (secondHand) secondHand.setAttribute('transform', `rotate(${now.getSeconds()*6} 20 20)`);
  }
  function initClock() {
    const format = document.getElementById('desktop-clock-format');
    const showDate = document.getElementById('desktop-clock-show-date');
    const popover = document.getElementById('desktop-clock-popover');
    const toggle = document.getElementById('desktop-clock-settings');
    if (format) { format.value = clockSettings.format; format.addEventListener('change', () => { clockSettings.format = format.value === '12h' ? '12h' : '24h'; persistClockSettings(); renderClock(); }); }
    if (showDate) { showDate.checked = Boolean(clockSettings.showDate); showDate.addEventListener('change', () => { clockSettings.showDate = showDate.checked; persistClockSettings(); renderClock(); }); }
    toggle?.addEventListener('click', event => { event.stopPropagation(); if (popover) popover.hidden = !popover.hidden; });
    document.addEventListener('click', event => { if (popover && !popover.hidden && !popover.contains(event.target) && !toggle?.contains(event.target)) popover.hidden = true; });
    renderClock();
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(renderClock, 1000);
  }

  function closeTab(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    if (tabs.size === 1) {
      if (!window.confirm('ده آخر تبويب مفتوح. هل تريد إغلاق برنامج Bakry ERP بالكامل؟')) return;
      const native = tab.frame.contentWindow?.BakryDesktopBridge;
      if (typeof native?.closeApp === 'function') Promise.resolve(native.closeApp()).catch(error => window.alert(error?.message || 'تعذر إغلاق البرنامج.'));
      else window.alert('خدمة Windows المحلية غير جاهزة لإغلاق البرنامج.');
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
    if (data.type === 'BAKRY_DESKTOP_NEW_TAB') routeNewTab(data.url, data.title);
    else if (data.type === 'BAKRY_DESKTOP_CYCLE_TAB') { const ids=[...tabs.keys()]; const index=ids.indexOf(activeId); const delta=data.reverse?-1:1; activate(ids[(index+delta+ids.length)%ids.length]); }
    else if (data.type === 'BAKRY_DESKTOP_REOPEN_TAB') { const last=closedTabs.pop(); if(last)createTab(last.href,last.title); }
    else if (data.type === 'BAKRY_DESKTOP_UPDATE_TITLE') { sourceTab.title = String(data.title || 'Bakry ERP'); renderButton(sourceTab); }
    else if (data.type === 'BAKRY_DESKTOP_CLOSE_TAB') closeTab(sourceTab.id);
    else if (data.type === 'BAKRY_DESKTOP_EXTERNAL_BLOCKED') {
      sourceTab.frame.contentWindow?.BakryDesktopBridge?.notify?.(String(data.message || 'تم منع فتح رابط خارجي خارج البرنامج.'));
    }
  }
  window.addEventListener('message', onMessage);
  document.getElementById('desktop-new-tab')?.addEventListener('click', () => routeNewTab('index.html#dashboard', 'لوحة التحكم'));
  document.addEventListener('keydown', event => {
    if (event.key === 'F11') { event.preventDefault(); const active=tabs.get(activeId); const native=active?.frame.contentWindow?.BakryDesktopBridge; if (typeof native?.toggleFullscreen==='function') Promise.resolve(native.toggleFullscreen()).catch(error=>window.alert(error.message||error)); return; }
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
  initClock();
  applyHostTheme('light');
  createTab('index.html#dashboard', 'لوحة التحكم');
})();
