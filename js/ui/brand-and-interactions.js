(function(){
  function applyBakryBrand(){
    const side=document.getElementById('sidebar-brand-name');
    if(side) { side.replaceChildren(document.createTextNode('معرض ')); const surname=document.createElement('span'); surname.className='bakry-brand-surname'; surname.textContent='البكري'; side.append(surname); }
    document.title='معرض البكري - نظام إدارة المعرض';
  }
  // Keep the fixed showroom name even when the saved branding settings are applied at startup.

  function setupBakryUI(){
    applyBakryBrand();
    const header=document.querySelector('.top-header');
    const sidebar=document.getElementById('bakry-sidebar') || document.querySelector('.sidebar');
    if(!header || !sidebar) return;

    let btn=document.getElementById('bakry-menu-toggle');
    if(!btn){
      btn=document.createElement('button');
      btn.id='bakry-menu-toggle';
      btn.type='button';
      btn.setAttribute('aria-label','فتح القائمة الجانبية');
      btn.setAttribute('aria-controls','bakry-sidebar');
      btn.innerHTML='<i class="fa-solid fa-bars" aria-hidden="true"></i>';
      header.insertBefore(btn,header.firstChild);
    }

    function closeMenu(){
      sidebar.classList.remove('open');
      document.body.classList.remove('sidebar-open');
      btn.setAttribute('aria-expanded','false');
      btn.setAttribute('aria-label','فتح القائمة الجانبية');
    }
    function toggleMenu(){
      const willOpen=!sidebar.classList.contains('open');
      sidebar.classList.toggle('open',willOpen);
      document.body.classList.toggle('sidebar-open',willOpen);
      btn.setAttribute('aria-expanded',String(willOpen));
      btn.setAttribute('aria-label',willOpen?'إغلاق القائمة الجانبية':'فتح القائمة الجانبية');
    }

    if(!btn.dataset.bound){
      btn.addEventListener('click',function(event){event.preventDefault();event.stopPropagation();toggleMenu();});
      btn.dataset.bound='1';
    }
    document.querySelectorAll('.menu-item').forEach(function(link){
      if(!link.dataset.drawerBound){link.addEventListener('click',closeMenu);link.dataset.drawerBound='1';}
    });
    if(!document.body.dataset.drawerBound){
      document.addEventListener('click',function(event){
        if(!document.body.classList.contains('sidebar-open')) return;
        if(!sidebar.contains(event.target) && !btn.contains(event.target)) closeMenu();
      });
      document.addEventListener('keydown',function(event){if(event.key==='Escape') closeMenu();});
      document.body.dataset.drawerBound='1';
    }

    // Enter/Go submits search forms or activates the nearest matching search/filter button.
    if(!document.body.dataset.enterSearchBound){
      document.addEventListener('keydown',function(event){
        if(event.key!=='Enter') return;
        const input=event.target;
        if(!(input instanceof HTMLInputElement) || ['checkbox','radio','submit','button'].includes(input.type)) return;
        const marker=[input.id,input.name,input.placeholder,input.getAttribute('aria-label'),input.className].join(' ');
        const isSearch=input.type==='search' || /search|find|filter|بحث|فلتر|تصفية|query/i.test(marker);
        if(!isSearch) return;
        const form=input.closest('form');
        if(form){event.preventDefault();if(form.requestSubmit) form.requestSubmit();else form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return;}
        const scope=input.closest('.section-header,.card,.glass-card,.page,.search-container,.table-container,.filters-row') || input.parentElement?.parentElement || document;
        const button=Array.from(scope.querySelectorAll('button')).find(function(item){return /بحث|فلتر|تصفية|search|filter/i.test((item.innerText||'')+' '+(item.title||''));});
        if(button){event.preventDefault();button.click();}
      },true);
      document.body.dataset.enterSearchBound='1';
    }

    // Initial route restoration is handled once by the head bootstrap and App.Auth.init().
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',setupBakryUI);
  else setupBakryUI();
})();
