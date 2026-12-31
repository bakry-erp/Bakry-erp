/* Bakry ERP V9.4.21 R6.5 HF65 — branded, compact right-click actions for the app surface. */
(() => {
  'use strict';
  const ACTIONS = [
    { key:'new-tab', label:'فتح تبويب جديد', icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></svg>' },
    { key:'copy', label:'نسخ', icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"/></svg>' },
    { key:'paste', label:'لصق', icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6a2 2 0 0 1 2 2v1h2a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2V6a2 2 0 0 1 2-2Z"/><path d="M9 4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2"/></svg>' },
    { key:'clear', label:'تنظيف الخانة', icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 7 4-4h12a2 2 0 0 1 2 2v3l-9 12H5l-3-3 9-12"/><path d="m8 10 6 6"/></svg>' }
  ];
  let menu = null, target = null, focused = null, selection = null;
  const isEditable = el => !!el && (el.matches?.('input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]),textarea,[contenteditable="true"]'));
  const editableTarget = () => isEditable(target) ? target : isEditable(focused) ? focused : null;
  const makeMenu = () => {
    if (menu) return menu;
    menu = document.createElement('div'); menu.className='bakry-context-menu'; menu.setAttribute('role','menu'); menu.setAttribute('aria-label','قائمة الإجراءات'); menu.dir='rtl';
    ACTIONS.forEach((action,index)=>{
      if (index===1 || index===2 || index===3) { const divider=document.createElement('div'); divider.className='bakry-context-divider'; divider.setAttribute('role','separator'); menu.appendChild(divider); }
      const button=document.createElement('button'); button.type='button'; button.dataset.action=action.key; button.setAttribute('role','menuitem'); button.innerHTML=action.icon+`<span>${action.label}</span>`;
      button.addEventListener('click',()=>run(action.key)); menu.appendChild(button);
    });
    document.body.appendChild(menu); return menu;
  };
  const updateAvailability = () => {
    const edit=editableTarget();
    menu.querySelector('[data-action="paste"]').disabled=!edit;
    menu.querySelector('[data-action="clear"]').disabled=!edit;
    const selected=!!(window.getSelection?.()?.toString() || (edit && typeof edit.selectionStart==='number' && edit.selectionEnd>edit.selectionStart));
    menu.querySelector('[data-action="copy"]').disabled=!selected && !(edit && String(edit.value || '').length);
  };
  const hide = () => { if (menu) menu.classList.remove('is-open'); target=null; selection=null; };
  const show = (event) => {
    const app=event.target.closest?.('#app-wrapper, .modal-overlay');
    if (!app) return;
    event.preventDefault();
    target=event.target; focused=document.activeElement;
    const edit=editableTarget();
    if (edit && typeof edit.selectionStart==='number') selection={start:edit.selectionStart,end:edit.selectionEnd};
    makeMenu(); updateAvailability();
    menu.classList.add('is-open');
    const rect=menu.getBoundingClientRect();
    const x=Math.min(event.clientX,window.innerWidth-rect.width-8), y=Math.min(event.clientY,window.innerHeight-rect.height-8);
    menu.style.left=Math.max(8,x)+'px'; menu.style.top=Math.max(8,y)+'px';
    menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
  };
  const copyText = async text => {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
    const helper=document.createElement('textarea'); helper.value=text; helper.style.position='fixed'; helper.style.opacity='0'; document.body.appendChild(helper); helper.select();
    const ok=document.execCommand('copy'); helper.remove(); if (!ok) throw new Error('تعذر النسخ من هذا المتصفح.');
  };
  const run = async action => {
    const edit=editableTarget();
    try {
      if (action==='new-tab') {
        const anchor=target?.closest?.('a[href]');
        const candidate=anchor ? new URL(anchor.href, window.location.href) : new URL(window.location.href);
        const url=['http:','https:'].includes(candidate.protocol) ? candidate.href : window.location.href;
        window.open(url,'_blank','noopener');
      } else if (action==='copy') {
        const selected=window.getSelection?.()?.toString();
        let text=selected;
        if (!text && edit) {
          if (typeof edit.selectionStart==='number' && edit.selectionEnd>edit.selectionStart) text=edit.value.slice(edit.selectionStart,edit.selectionEnd);
          else text=String(edit.value || '');
        }
        if (text) await copyText(text);
      } else if (action==='paste') {
        if (!edit) return;
        if (!navigator.clipboard?.readText) throw new Error('خاصية اللصق تحتاج إذن الحافظة من المتصفح.');
        const text=await navigator.clipboard.readText();
        if (typeof edit.setRangeText==='function' && typeof edit.selectionStart==='number') {
          const start=edit.selectionStart,end=edit.selectionEnd; edit.setRangeText(text,start,end,'end');
        } else if (edit.isContentEditable) edit.textContent=(edit.textContent||'')+text;
        else edit.value=(edit.value||'')+text;
        edit.dispatchEvent(new Event('input',{bubbles:true})); edit.dispatchEvent(new Event('change',{bubbles:true})); edit.focus();
      } else if (action==='clear') {
        if (!edit || edit.disabled || edit.readOnly) return;
        if (edit.isContentEditable) edit.textContent=''; else edit.value='';
        edit.dispatchEvent(new Event('input',{bubbles:true})); edit.dispatchEvent(new Event('change',{bubbles:true})); edit.focus();
      }
    } catch (error) { alert(error?.message || 'تعذر تنفيذ الإجراء.'); }
    finally { hide(); }
  };
  document.addEventListener('contextmenu',show,true);
  document.addEventListener('pointerdown',event=>{ if (menu?.classList.contains('is-open') && !menu.contains(event.target)) hide(); },true);
  document.addEventListener('keydown',event=>{ if (event.key==='Escape' && menu?.classList.contains('is-open')) hide(); });
  document.addEventListener('scroll',hide,true);
  window.addEventListener('resize',hide);
})();
