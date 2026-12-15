/* EXE-only non-blocking notification surface; does not replace browser/PWA dialogs. */
(() => {
  'use strict';
  if (window.BakryDesktopRuntime?.isDesktop !== true) return;
  let container = null;
  let nextId = 0;
  function ensureContainer() {
    if (container?.isConnected) return container;
    container = document.getElementById('bakry-desktop-toast-container');
    if (!container) {
      container = document.createElement('div'); container.id = 'bakry-desktop-toast-container';
      container.setAttribute('aria-live','polite'); container.setAttribute('aria-relevant','additions');
      document.body.appendChild(container);
    }
    return container;
  }
  function dismiss(card) {
    if (!card || card.dataset.closing === '1') return;
    card.dataset.closing = '1'; card.classList.remove('is-visible'); card.classList.add('is-leaving');
    const remove = () => card.remove();
    card.addEventListener('transitionend', remove, { once:true }); setTimeout(remove, 180);
  }
  function toast(title, message, options = {}) {
    const host = ensureContainer();
    while (host.children.length >= 6) dismiss(host.firstElementChild);
    const card = document.createElement('section'); card.className = 'bakry-desktop-toast'; card.dataset.toastId = String(++nextId);
    const icon = document.createElement('span'); icon.className = 'bakry-desktop-toast-icon'; icon.textContent = options.kind === 'success' ? '✓' : options.kind === 'error' ? '!' : '🔔';
    const content = document.createElement('div');
    const heading = document.createElement('h3'); heading.className='bakry-desktop-toast-title'; heading.textContent=String(title || 'Bakry ERP');
    const body = document.createElement('div'); body.className='bakry-desktop-toast-body'; body.textContent=String(message || '');
    content.append(heading,body);
    const close=document.createElement('button');close.type='button';close.className='bakry-desktop-toast-close';close.setAttribute('aria-label','إغلاق');close.textContent='×';close.addEventListener('click',()=>dismiss(card),{once:true});
    card.append(icon,content,close); host.appendChild(card);
    requestAnimationFrame(()=>card.classList.add('is-visible'));
    if (options.duration !== 0) setTimeout(()=>dismiss(card),Math.max(1800,Number(options.duration)||5200));
    return { close:()=>dismiss(card), element:card };
  }
  function idle(task) {
    if ('requestIdleCallback' in window) window.requestIdleCallback(task,{timeout:900}); else setTimeout(task,0);
  }
  function roleLabel(value) { return ({admin:'مدير النظام',sales:'موظف مبيعات',accounting:'موظف حسابات',viewer:'موظف إداري'})[value] || String(value || 'غير محدد'); }
  async function showNotifications() {
    const loading=toast('تنبيهات الأقساط','جارٍ تجهيز ملخص التنبيهات…',{duration:0});
    idle(async()=>{
      try {
        const today=new Date();
        const todayStr=window.BakryDateFields?.toISODate?.(today) || `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
        const limit=new Date(today);limit.setDate(limit.getDate()+7);
        const limitStr=`${limit.getFullYear()}-${String(limit.getMonth()+1).padStart(2,'0')}-${String(limit.getDate()).padStart(2,'0')}`;
        // The native SQLite service computes counts and a tiny sample off the UI thread.
        // This avoids materializing tens of thousands of installment rows in WebView2.
        const summary=await window.BakrySQLiteBridge.request('desktop-notification-summary',{today:todayStr,until:limitStr},45000);
        const overdue=Array.isArray(summary?.overdue)?summary.overdue:[];
        const soon=Array.isArray(summary?.soon)?summary.soon:[];
        const lines=[];
        lines.push(`المتأخر: ${Number(summary?.overdueCount||0)} قسط`);
        overdue.forEach(row=>lines.push(`${row.customerName||'عميل'} — قسط ${row.installmentNumber??'—'} — ${Number(row.amount||0).toLocaleString('ar-EG')} ج.م`));
        lines.push(`المستحق خلال 7 أيام: ${Number(summary?.soonCount||0)} قسط`);
        soon.forEach(row=>lines.push(`${row.customerName||'عميل'} — ${window.BakryDateFields?.formatDate?.(row.dueDate)||row.dueDate} — ${Number(row.amount||0).toLocaleString('ar-EG')} ج.م`));
        loading.close();
        const item=toast('تنبيهات ومتابعة الأقساط',lines.join('\n'),{duration:9000});
        if(Number(summary?.overdueCount||0)>0){const actions=document.createElement('div');actions.className='bakry-desktop-toast-actions';const button=document.createElement('button');button.type='button';button.textContent='فتح الأقساط المتأخرة';button.addEventListener('click',()=>{item.close();App.switchTab('installments').then(()=>App.Installments.switchSubTab('overdues'));});actions.appendChild(button);item.element.querySelector('.bakry-desktop-toast-body')?.appendChild(actions);}
      } catch(error) { loading.close(); toast('تعذر تحميل التنبيهات',String(error?.message||error),{kind:'error'}); }
    });
  }
  window.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelectorAll('.bakry-desktop-toast').forEach(dismiss);},true);
  window.App = window.App || {};
  window.App.showDesktopToast = toast;
  window.App.showNotifications = showNotifications;
})();
