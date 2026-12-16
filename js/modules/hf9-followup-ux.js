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

  function decoratePromiseCustomerPicker() {
    const select = document.getElementById('hf9-promise-customer');
    if (!select || select.dataset.hf11SearchReady) return;
    select.dataset.hf11SearchReady = '1';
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
      let amount = 0;
      if (!rows.length) {
        if (sale.remainingAmount === undefined || sale.remainingAmount === null || sale.remainingAmount === '') continue;
        amount = Math.max(0, Number(sale.remainingAmount) || 0);
      } else {
        amount = rows.reduce((sum, item) => sum + Math.max(0,
          (Number(item.amount) || 0) - Number(item.paidAmount ?? (item.status === 'paid' ? item.amount : 0)) || 0), 0);
      }
      if (amount > 0.009) hasOutstandingCustomerIds.add(Number(sale.customerId));
    }
    const allOptions = customerRows.map(customer => ({
      value: String(customer.id),
      text: String(customer.name || `عميل ${customer.id}`),
      searchable: `${customer.name || ''} ${decrypt(customer.phone)} ${decrypt(customer.nid)} ${customer.code || ''}`.toLocaleLowerCase(),
      hasOutstanding: hasOutstandingCustomerIds.has(Number(customer.id))
    }));
    const search = document.createElement('input');
    search.type = 'search'; search.id = 'hf10-promise-customer-search'; search.autocomplete = 'off';
    search.placeholder = 'ابحث باسم العميل أو رقم الهاتف أو الرقم القومي…'; search.className = 'hf10-inline-search'; search.setAttribute('aria-label', 'البحث عن عميل لوعد السداد');
    const label = document.createElement('label'); label.className = 'hf10-search-label';
    label.textContent = 'بحث سريع داخل قائمة العملاء'; label.appendChild(search);
    const hint = document.createElement('small'); hint.className = 'hf12-picker-hint';
    hint.textContent = 'القائمة تعرض افتراضيًا العملاء الذين لديهم أقساط متبقية؛ البحث يتيح الوصول إلى أي عميل بما في ذلك المسدد بالكامل.';
    select.parentElement.insertBefore(label, select);
    select.parentElement.insertBefore(hint, select);
    const pager = document.createElement('div'); pager.className = 'hf10-pager hf10-customer-picker-pager';
    pager.innerHTML = '<span class="hf10-pager-info"></span><div class="hf10-pager-actions"><button type="button" class="btn btn-secondary btn-sm" data-hf10-prev>السابق</button><button type="button" class="btn btn-secondary btn-sm" data-hf10-next>التالي</button></div>';
    select.insertAdjacentElement('afterend', pager);
    const state = { page: 0, matches: [], apply: null };
    state.apply = () => {
      const selected = String(select.value || '');
      const query = search.value.trim().toLocaleLowerCase();
      state.matches = query
        ? allOptions.filter(option => `${option.text} ${option.searchable}`.toLocaleLowerCase().includes(query))
        : allOptions.filter(option => option.hasOutstanding);
      const selectedOption = allOptions.find(option => option.value === selected);
      if (selectedOption && !state.matches.some(option => option.value === selected)) {
        state.matches = [selectedOption, ...state.matches];
      }
      const pages = Math.max(1, Math.ceil(state.matches.length / PAGE_SIZE));
      state.page = Math.min(state.page, pages - 1);
      const start = state.page * PAGE_SIZE;
      const pageOptions = state.matches.slice(start, start + PAGE_SIZE);
      if (selectedOption && !pageOptions.some(option => option.value === selectedOption.value)) pageOptions.unshift(selectedOption);
      select.innerHTML = '<option value="">اختر العميل</option>';
      pageOptions.forEach(option => {
        const node = document.createElement('option');
        node.value = option.value;
        node.textContent = `${option.text}${option.hasOutstanding ? '' : ' — مسدد بالكامل / لا توجد أقساط متبقية'}`;
        select.appendChild(node);
      });
      if (selectedOption) select.value = selected;
      pager.querySelector('.hf10-pager-info').textContent = `عرض ${state.matches.length ? start + 1 : 0}–${Math.min(start + PAGE_SIZE, state.matches.length)} من ${state.matches.length} عميل`;
      pager.querySelector('[data-hf10-prev]').disabled = state.page <= 0;
      pager.querySelector('[data-hf10-next]').disabled = state.page >= pages - 1;
      pager.hidden = state.matches.length <= PAGE_SIZE;
      if (!query && !state.matches.length) hint.textContent = 'لا يوجد عملاء عليهم أقساط متبقية حاليًا. استخدم البحث للوصول إلى أي عميل أو عقد سابق.';
      else hint.textContent = 'القائمة تعرض افتراضيًا العملاء الذين لديهم أقساط متبقية؛ البحث يتيح الوصول إلى أي عميل بما في ذلك المسدد بالكامل.';
    };
    search.addEventListener('input', () => { state.page = 0; state.apply(); });
    select.addEventListener('change', () => {
      const selected = String(select.value || '');
      // Clear the search as soon as a customer is selected, keep the selected
      // customer visible even if fully paid, then load only that customer's contracts.
      search.value = '';
      state.page = 0;
      state.apply();
      window.App?.HF9Features?.loadPromiseContracts?.(selected);
    });
    pager.querySelector('[data-hf10-prev]').addEventListener('click', () => { state.page=Math.max(0,state.page-1);state.apply(); });
    pager.querySelector('[data-hf10-next]').addEventListener('click', () => { state.page++;state.apply(); });
    state.apply();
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
