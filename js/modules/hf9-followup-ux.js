/* Bakry ERP V9.4.17 R6.1 — additive HF9 follow-up UX and pagination. */
(() => {
  'use strict';
  const PAGE_SIZE = 40;
  const ROUTES = [
    ['purchases', 'المشتريات'],
    ['customer-credit', 'الملف الائتماني'],
    ['payment-promises', 'وعود السداد'],
    ['guarantor-risk', 'مخاطر الضامنين'],
    ['unclassified-customers', 'غير المصنفين']
  ];
  const pageStates = new WeakMap();
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

  function buildPager(container, state, label) {
    let pager = container.querySelector(':scope > .hf10-pager');
    if (!pager) {
      pager = document.createElement('div');
      pager.className = 'hf10-pager';
      pager.innerHTML = '<span class="hf10-pager-info"></span><div class="hf10-pager-actions"><button type="button" class="btn btn-secondary btn-sm" data-hf10-prev>السابق</button><button type="button" class="btn btn-secondary btn-sm" data-hf10-next>التالي</button></div>';
      container.appendChild(pager);
      pager.querySelector('[data-hf10-prev]').addEventListener('click', () => { state.page = Math.max(0, state.page - 1); state.apply(); });
      pager.querySelector('[data-hf10-next]').addEventListener('click', () => { state.page = Math.min(state.pages - 1, state.page + 1); state.apply(); });
    }
    pager.querySelector('.hf10-pager-info').textContent = label;
    pager.querySelector('[data-hf10-prev]').disabled = state.page <= 0;
    pager.querySelector('[data-hf10-next]').disabled = state.page >= state.pages - 1;
    pager.hidden = state.total <= PAGE_SIZE;
  }

  function decorateTable(table, pageLabel) {
    const tbody = table?.tBodies?.[0];
    if (!tbody) return;
    let state = pageStates.get(tbody);
    const rows = Array.from(tbody.rows || []);
    if (state && state.rows.length === rows.length && state.rows.every((row, index) => row === rows[index])) return state.apply();
    state = { rows, rowsRef: rows.map(row => row).join('|'), page: 0, pages: 1, total: 0, filtered: rows, apply: null };
    pageStates.set(tbody, state);

    const shell = table.closest('.table-responsive') || table.parentElement;
    if (!shell) return;
    let toolbar = shell.querySelector(':scope > .hf10-table-toolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.className = 'hf10-table-toolbar';
      toolbar.innerHTML = `<label><span>${esc(pageLabel || 'بحث داخل السجلات')}</span><input type="search" class="hf10-table-search" autocomplete="off" placeholder="ابحث في السجلات الظاهرة…"></label><small class="hf10-table-hint">عرض 40 سجلًا في كل صفحة</small>`;
      shell.insertBefore(toolbar, table);
    }
    const search = toolbar.querySelector('input');
    state.apply = () => {
      const query = String(search?.value || '').trim().toLocaleLowerCase();
      state.filtered = state.rows.filter(row => !query || String(row.textContent || '').toLocaleLowerCase().includes(query));
      state.total = state.filtered.length;
      state.pages = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
      state.page = Math.min(state.page, state.pages - 1);
      const first = state.page * PAGE_SIZE;
      const visible = new Set(state.filtered.slice(first, first + PAGE_SIZE));
      state.rows.forEach(row => { row.hidden = !visible.has(row); row.setAttribute('aria-hidden', visible.has(row) ? 'false' : 'true'); });
      const from = state.total ? first + 1 : 0;
      const to = Math.min(first + PAGE_SIZE, state.total);
      buildPager(shell, state, `عرض ${from}–${to} من ${state.total} سجل`);
    };
    if (search && !search.dataset.hf10Bound) {
      search.dataset.hf10Bound = '1';
      search.addEventListener('input', () => { state.page = 0; state.apply(); });
    }
    state.apply();
  }

  function decorateCustomerOptions() {
    const host = document.getElementById('hf9-credit-results');
    if (!host) return;
    const rows = Array.from(host.querySelectorAll('.hf9-customer-option'));
    let state = pageStates.get(host);
    if (!state || state.rows.length !== rows.length || !state.rows.every((row, index) => row === rows[index])) {
      state = { rows, rowsRef: rows.join('|'), page: 0, pages: 1, total: rows.length, apply: null };
      pageStates.set(host, state);
    }
    state.apply = () => {
      state.pages = Math.max(1, Math.ceil(state.rows.length / PAGE_SIZE));
      state.page = Math.min(state.page, state.pages - 1);
      const first = state.page * PAGE_SIZE;
      const visible = new Set(state.rows.slice(first, first + PAGE_SIZE));
      state.rows.forEach(row => { row.hidden = !visible.has(row); });
      let pager = host.parentElement?.querySelector(':scope > .hf10-credit-pager');
      if (!pager && host.parentElement) {
        pager = document.createElement('div'); pager.className = 'hf10-pager hf10-credit-pager';
        pager.innerHTML = '<span class="hf10-pager-info"></span><div class="hf10-pager-actions"><button type="button" class="btn btn-secondary btn-sm" data-hf10-prev>السابق</button><button type="button" class="btn btn-secondary btn-sm" data-hf10-next>التالي</button></div>';
        host.insertAdjacentElement('afterend', pager);
        pager.querySelector('[data-hf10-prev]').addEventListener('click', () => { state.page=Math.max(0,state.page-1);state.apply(); });
        pager.querySelector('[data-hf10-next]').addEventListener('click', () => { state.page=Math.min(state.pages-1,state.page+1);state.apply(); });
      }
      if (pager) {
        pager.querySelector('.hf10-pager-info').textContent = `عرض ${state.rows.length ? first + 1 : 0}–${Math.min(first + PAGE_SIZE, state.rows.length)} من ${state.rows.length} عميل`;
        pager.querySelector('[data-hf10-prev]').disabled = state.page <= 0;
        pager.querySelector('[data-hf10-next]').disabled = state.page >= state.pages - 1;
        pager.hidden = state.rows.length <= PAGE_SIZE;
      }
    };
    state.apply();
  }

  function decorateTables(route) {
    const page = document.getElementById(`${route}-page`);
    if (!page) return;
    page.querySelectorAll('table.hf9-table').forEach((table, index) => { if (table.dataset.hf10Managed !== 'true') decorateTable(table, `بحث داخل ${index === 0 ? 'السجلات' : 'الملخص'}`); });
  }

  function normalizeCustomerSearch(value) {
    return String(value ?? '')
      .toLocaleLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
      .replace(/\s+/g, ' ')
      .trim();
  }

  function decoratePromiseCustomerPicker() {
    const select = document.getElementById('hf9-promise-customer');
    if (!select || select.dataset.hf13SearchReady) return;
    const context = window.__hf9PromisePickerData || {};
    const customerRows = Array.isArray(context.customers) ? context.customers : (window.__hf9PromiseCustomers || []);
    const sales = Array.isArray(context.sales) ? context.sales : [];
    const installments = Array.isArray(context.installments) ? context.installments : [];
    const decrypt = value => window.App?.Security?.decrypt?.(value) || value || '';

    const installmentsBySale = new Map();
    for (const item of installments) {
      const key = Number(item.saleId);
      if (!installmentsBySale.has(key)) installmentsBySale.set(key, []);
      installmentsBySale.get(key).push(item);
    }
    const hasOutstandingCustomerIds = new Set();
    for (const sale of sales) {
      if (String(sale.type || '').toLowerCase() !== 'installment') continue;
      const rows = installmentsBySale.get(Number(sale.id)) || [];
      const outstanding = rows.length
        ? rows.reduce((sum, item) => sum + Math.max(0, (Number(item.amount) || 0) - Number(item.paidAmount ?? (item.status === 'paid' ? item.amount : 0))), 0)
        : Math.max(0, Number(sale.remainingAmount) || 0);
      if (outstanding > 0.009) hasOutstandingCustomerIds.add(Number(sale.customerId));
    }

    const options = customerRows.map(customer => {
      const name = String(customer.name || `عميل ${customer.id}`);
      const phone = String(decrypt(customer.phone));
      const nid = String(decrypt(customer.nid));
      const code = String(customer.code || '');
      return {
        value: String(customer.id), name, phone, nid, code,
        outstanding: hasOutstandingCustomerIds.has(Number(customer.id)),
        searchable: normalizeCustomerSearch(`${name} ${phone} ${nid} ${code}`)
      };
    });
    const byId = new Map(options.map(option => [option.value, option]));

    const oldLabel = select.closest('label');
    if (!oldLabel) return;
    const picker = document.createElement('div');
    picker.className = 'hf13-promise-picker';
    picker.dataset.hf13PromisePicker = '1';

    const searchLabel = document.createElement('label');
    searchLabel.className = 'hf13-picker-search-label';
    searchLabel.textContent = 'بحث سريع عن العميل';

    const searchShell = document.createElement('div');
    searchShell.className = 'hf13-picker-search-shell';
    const search = document.createElement('input');
    search.type = 'search';
    search.id = 'hf13-promise-customer-search';
    search.autocomplete = 'off';
    search.spellcheck = false;
    search.placeholder = 'ابحث باسم العميل أو رقم الهاتف أو الرقم القومي…';
    search.className = 'hf13-picker-search-input';
    search.setAttribute('role', 'combobox');
    search.setAttribute('aria-autocomplete', 'list');
    search.setAttribute('aria-expanded', 'false');
    search.setAttribute('aria-controls', 'hf13-promise-customer-results');

    const results = document.createElement('div');
    results.id = 'hf13-promise-customer-results';
    results.className = 'hf13-picker-results';
    results.setAttribute('role', 'listbox');
    results.hidden = true;
    searchShell.append(search, results);
    searchLabel.appendChild(searchShell);
    const searchHint = document.createElement('small');
    searchHint.className = 'hf13-picker-search-hint';
    searchHint.textContent = 'تظهر الاقتراحات أثناء الكتابة؛ البحث متاح لجميع العملاء، حتى المسددين بالكامل.';

    const selectLabel = document.createElement('label');
    selectLabel.className = 'hf13-picker-select-label';
    selectLabel.htmlFor = select.id;
    selectLabel.textContent = 'اختار عميل';

    const selectedMeta = document.createElement('div');
    selectedMeta.className = 'hf13-picker-selected-meta';
    selectedMeta.setAttribute('aria-live', 'polite');
    const selectedText = document.createElement('span');
    selectedText.className = 'hf13-picker-selected-text';
    const clearButton = document.createElement('button');
    clearButton.type = 'button';
    clearButton.className = 'hf13-picker-clear';
    clearButton.textContent = 'مسح الاختيار';
    clearButton.hidden = true;
    selectedMeta.append(selectedText, clearButton);

    // Preserve HF12's useful default: the native list starts with customers who
    // have outstanding installments. Typing searches every customer, including
    // fully-paid customers, and the chosen customer remains visible in the select.
    const previousValue = String(select.value || '');
    const populateSelect = (query = '', selectedId = '') => {
      const normalized = normalizeCustomerSearch(query);
      const matches = normalized
        ? options.filter(option => option.searchable.includes(normalized))
        : options.filter(option => option.outstanding);
      const selected = byId.get(String(selectedId || ''));
      if (selected && !matches.some(option => option.value === selected.value)) matches.unshift(selected);
      select.innerHTML = '<option value="">اختر العميل</option>';
      matches.forEach(option => {
        const node = document.createElement('option');
        node.value = option.value;
        node.textContent = option.outstanding ? option.name : `${option.name} — لا توجد أقساط متبقية`;
        select.appendChild(node);
      });
      select.value = selected && matches.some(option => option.value === selected.value) ? selected.value : '';
    };
    populateSelect('', byId.has(previousValue) ? previousValue : '');
    select.classList.add('hf13-picker-native-select');

    oldLabel.replaceWith(picker);
    picker.append(searchLabel, searchHint, selectLabel, selectedMeta);
    selectLabel.appendChild(select);
    select.dataset.hf13SearchReady = '1';

    let visibleOptions = [];
    let activeIndex = -1;
    let preserveSearchOnSelectChange = false;
    const hideResults = () => {
      results.hidden = true;
      results.replaceChildren();
      search.setAttribute('aria-expanded', 'false');
      search.removeAttribute('aria-activedescendant');
      activeIndex = -1;
    };
    const syncSelected = () => {
      const option = byId.get(String(select.value || ''));
      selectedText.textContent = option
        ? `العميل المختار: ${option.name}${option.outstanding ? ' — لديه أقساط متبقية' : ' — لا توجد أقساط متبقية'}`
        : 'ابحث عن العميل ثم اضغط على اسمه لاختياره مباشرة.';
      clearButton.hidden = !option;
    };
    const choose = option => {
      if (!option) return;
      populateSelect('', option.value);
      select.value = option.value;
      search.value = '';
      hideResults();
      syncSelected();
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const activate = index => {
      if (!visibleOptions.length) return;
      activeIndex = (index + visibleOptions.length) % visibleOptions.length;
      const buttons = results.querySelectorAll('[data-hf13-customer-id]');
      buttons.forEach((button, buttonIndex) => {
        const active = buttonIndex === activeIndex;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      const activeButton = buttons[activeIndex];
      if (activeButton) search.setAttribute('aria-activedescendant', activeButton.id);
    };
    const renderResults = query => {
      const normalized = normalizeCustomerSearch(query);
      hideResults();
      if (!normalized) return;
      visibleOptions = options.filter(option => option.searchable.includes(normalized));
      if (!visibleOptions.length) {
        const empty = document.createElement('div');
        empty.className = 'hf13-picker-empty';
        empty.textContent = 'لا توجد نتائج مطابقة. راجع الاسم أو رقم الهاتف أو الرقم القومي.';
        results.appendChild(empty);
        results.hidden = false;
        search.setAttribute('aria-expanded', 'true');
        return;
      }
      const shown = visibleOptions.slice(0, 8);
      shown.forEach((option, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.id = `hf13-promise-customer-option-${index}`;
        button.className = 'hf13-picker-result';
        button.dataset.hf13CustomerId = option.value;
        button.setAttribute('role', 'option');
        button.setAttribute('aria-selected', 'false');
        const main = document.createElement('span');
        main.className = 'hf13-picker-result-main';
        main.textContent = option.name;
        const details = document.createElement('small');
        details.className = 'hf13-picker-result-details';
        const identifiers = [option.phone, option.code].filter(Boolean).join(' · ');
        details.textContent = [identifiers, option.outstanding ? 'عليه أقساط متبقية' : 'لا توجد أقساط متبقية'].filter(Boolean).join(' — ');
        button.append(main, details);
        results.appendChild(button);
      });
      if (visibleOptions.length > shown.length) {
        const more = document.createElement('small');
        more.className = 'hf13-picker-more';
        more.textContent = 'اكتب مزيدًا من الاسم لتضييق النتائج.';
        results.appendChild(more);
      }
      results.hidden = false;
      search.setAttribute('aria-expanded', 'true');
      activeIndex = -1;
    };

    search.addEventListener('input', () => {
      const query = search.value;
      if (select.value) {
        select.value = '';
        syncSelected();
        preserveSearchOnSelectChange = true;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        preserveSearchOnSelectChange = false;
      }
      populateSelect(query, '');
      renderResults(query);
    });
    search.addEventListener('keydown', event => {
      if (results.hidden) return;
      if (event.key === 'ArrowDown') { event.preventDefault(); activate(activeIndex + 1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); activate(activeIndex <= 0 ? visibleOptions.slice(0, 8).length - 1 : activeIndex - 1); }
      else if (event.key === 'Enter') {
        event.preventDefault();
        if (activeIndex >= 0) choose(visibleOptions[activeIndex]);
        else if (visibleOptions.length === 1) choose(visibleOptions[0]);
      } else if (event.key === 'Escape') { hideResults(); }
    });
    results.addEventListener('mousedown', event => {
      if (event.target.closest('[data-hf13-customer-id]')) event.preventDefault();
    });
    results.addEventListener('click', event => {
      const button = event.target.closest('[data-hf13-customer-id]');
      if (button) choose(byId.get(String(button.dataset.hf13CustomerId)));
    });
    search.addEventListener('blur', () => window.setTimeout(() => {
      if (!picker.contains(document.activeElement)) hideResults();
    }, 100));
    clearButton.addEventListener('click', () => {
      select.value = '';
      populateSelect('', '');
      search.value = '';
      hideResults();
      syncSelected();
      select.dispatchEvent(new Event('change', { bubbles: true }));
      search.focus();
    });
    select.addEventListener('change', () => {
      const selectedId = String(select.value || '');
      if (!preserveSearchOnSelectChange) search.value = '';
      populateSelect(preserveSearchOnSelectChange ? search.value : '', selectedId);
      hideResults();
      syncSelected();
      window.App?.HF9Features?.loadPromiseContracts?.(selectedId);
    });
    syncSelected();
  }

  function decorateBreadcrumbs(route) {
    const page = document.getElementById(`${route}-page`);
    if (!page || page.querySelector('.hf10-page-nav')) return;
    const nav = document.createElement('nav'); nav.className = 'hf10-page-nav'; nav.setAttribute('aria-label', 'التنقل بين صفحات الإدارة');
    nav.innerHTML = `<button type="button" data-hf10-route="dashboard"><i class="fa-solid fa-house"></i> لوحة التحكم</button><span class="hf10-nav-separator">›</span>${ROUTES.map(([key,title])=>`<button type="button" data-hf10-route="${key}" ${key===route?'aria-current="page"':''}>${esc(title)}</button>`).join('<span class="hf10-nav-separator">›</span>')}`;
    page.insertBefore(nav, page.firstChild);
    nav.addEventListener('click', event => {
      const button = event.target.closest('[data-hf10-route]');
      const next = button?.dataset.hf10Route;
      if (next && window.App?.switchTab) window.App.switchTab(next);
    });
  }

  function enhance(route) {
    decorateBreadcrumbs(route);
    if (route === 'payment-promises') decoratePromiseCustomerPicker();
    if (route === 'customer-credit') decorateCustomerOptions();
    decorateTables(route);
  }

  function wrapAfter(target, method, callback) {
    if (!target || typeof target[method] !== 'function' || target[method][`__hf10Wrapped_${method}`]) return;
    const original = target[method];
    const wrapped = async function(...args) {
      const result = await original.apply(this, args);
      callback(...args);
      return result;
    };
    wrapped[`__hf10Wrapped_${method}`] = true;
    target[method] = wrapped;
  }

  function init() {
    const app = window.App;
    if (!app?.HF9Features) return;
    wrapAfter(app, 'switchTab', route => { if (ROUTES.some(item => item[0] === route)) enhance(route); });
    const promiseHost = document.getElementById('hf9-promises-content');
    if (promiseHost) {
      const promiseObserver = new MutationObserver(() => decoratePromiseCustomerPicker());
      promiseObserver.observe(promiseHost, { childList: true });
    }
    const profileHost = document.getElementById('hf9-credit-profile');
    if (profileHost) {
      const observer = new MutationObserver(() => decorateTables('customer-credit'));
      observer.observe(profileHost, { childList: true, subtree: true });
    }
    const initial = ROUTES.map(item => item[0]).find(route => document.getElementById(`${route}-page`)?.classList.contains('active'));
    if (initial) enhance(initial);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
