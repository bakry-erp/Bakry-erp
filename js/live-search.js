/* Bakry ERP — instant local section search and unified global search.
 * The global search reads business records through MotoDB backed by SQLite and never uploads records.
 */
(function installBakryLiveSearch() {
  'use strict';

  const inputHandlers = {
    'cust-search-term': () => App.Customers.search(),
    'guar-search-term': () => App.Guarantors.search(),
    'sup-search-term': () => App.Suppliers.search(),
    'prod-search-term': () => App.Products.searchModels(),
    'unit-search-term': () => App.Products.searchUnits(),
    'sale-cust-search': input => App.Sales.searchCustomers(input.value),
    'sales-log-search-term': () => App.Sales.searchSalesLog(),
    'traffic-search-term': () => App.Traffic.search(),
    'inst-plan-search': () => App.Installments.searchPlans(),
    'supplier-dues-search': () => App.Accounting.searchSupplierDues(),
    'audit-search-term': () => App.Audit.search()
  };

  const selectHandlers = {
    'cust-filter-type': () => App.Customers.search(),
    'sup-filter-type': () => App.Suppliers.search(),
    'unit-filter-status': () => App.Products.searchUnits(),
    'sales-log-filter-branch': () => App.Sales.searchSalesLog(),
    'audit-filter-role': () => App.Audit.search()
  };

  const timers = new WeakMap();
  function runSafely(handler, control) {
    try {
      const result = handler();
      if (result && typeof result.catch === 'function') {
        result.catch(error => console.error('Bakry live search failed:', control?.id, error));
      }
    } catch (error) {
      console.error('Bakry live search failed:', control?.id, error);
    }
  }

  function bindSectionSearch() {
    document.addEventListener('input', event => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      const handler = inputHandlers[input.id];
      if (!handler) return;
      const oldTimer = timers.get(input);
      if (oldTimer) clearTimeout(oldTimer);
      timers.set(input, setTimeout(() => runSafely(() => handler(input), input), 90));
    }, true);

    document.addEventListener('change', event => {
      const select = event.target;
      if (!(select instanceof HTMLSelectElement)) return;
      const handler = selectHandlers[select.id];
      if (handler) runSafely(handler, select);
    }, true);
  }

  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  function normalize(value) {
    return String(value ?? '')
      .replace(/[٠-٩]/g, ch => String(arabicDigits.indexOf(ch)))
      .replace(/[۰-۹]/g, ch => String(persianDigits.indexOf(ch)))
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
      .toLocaleLowerCase('ar-EG')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function safeText(value) {
    return String(value ?? '').trim();
  }

  function decrypt(value) {
    try { return App.Security.decrypt(value) || value || ''; }
    catch { return value || ''; }
  }

  function makePanel() {
    const wrapper = document.querySelector('.header-search');
    const input = document.getElementById('global-search');
    if (!wrapper || !input) return null;

    let panel = document.getElementById('bakry-global-search-results');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'bakry-global-search-results';
      panel.className = 'bakry-global-search-results hidden';
      panel.setAttribute('role', 'listbox');
      panel.setAttribute('aria-label', 'نتيجة البحث الموحدة');
      wrapper.appendChild(panel);
    }

    input.setAttribute('aria-controls', panel.id);
    input.setAttribute('aria-autocomplete', 'list');
    return panel;
  }

  function matchingField(query, fields) {
    for (const field of fields) {
      if (normalize(field.value).includes(query)) return field;
    }
    return null;
  }

  function matchRank(query, value) {
    const candidate = normalize(value);
    if (!candidate) return 99;
    if (candidate === query) return 0;
    if (candidate.startsWith(query)) return 1;
    return 2;
  }

  function findUnitForSale(sale, units) {
    return units.find(unit => Number(unit.id) === Number(sale.unitId)) || null;
  }

  let globalSearchSnapshot = null;
  let globalSearchSnapshotPromise = null;
  let globalSearchRevision = 0;

  function matchesNormalized(query, fields) {
    for (const field of fields) {
      if (field.value && field.value.includes(query)) return field;
    }
    return null;
  }

  function normalizedRank(query, value) {
    if (!value) return 99;
    if (value === query) return 0;
    if (value.startsWith(query)) return 1;
    return 2;
  }

  async function loadGlobalSearchSnapshot() {
    if (globalSearchSnapshot) return globalSearchSnapshot;
    if (globalSearchSnapshotPromise) return globalSearchSnapshotPromise;
    const buildRevision = globalSearchRevision;
    const task = (async () => {
      const [customersRaw, unitsRaw, salesRaw] = await Promise.all([
        App.PageData?.get('customers') || MotoDB.getAll('customers'),
        App.PageData?.get('units') || MotoDB.getAll('units'),
        App.PageData?.get('sales') || MotoDB.getAll('sales')
      ]);
      const customers = Array.isArray(customersRaw) ? customersRaw : [];
      const units = Array.isArray(unitsRaw) ? unitsRaw : [];
      const salesNewestFirst = [...(Array.isArray(salesRaw) ? salesRaw : [])]
        .sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
      const customerById = new Map(customers.map(customer => [Number(customer.id), customer]));
      const unitById = new Map(units.map(unit => [Number(unit.id), unit]));
      const latestSaleByCustomer = new Map();
      for (const sale of salesNewestFirst) {
        const key = Number(sale.customerId);
        if (!latestSaleByCustomer.has(key)) latestSaleByCustomer.set(key, sale);
      }

      const customerIndex = customers.map(customer => ({
        id: customer.id,
        title: safeText(customer.name || 'عميل'),
        phone: safeText(decrypt(customer.phone)),
        nid: safeText(decrypt(customer.nid)),
        fields: [
          { label: 'الاسم', value: normalize(customer.name) },
          { label: 'رقم الهاتف', value: normalize(decrypt(customer.phone)) },
          { label: 'الرقم القومي', value: normalize(decrypt(customer.nid)) }
        ]
      }));

      const guarantorIndex = [];
      const saleIndex = [];
      const linkedUnitIds = new Set();
      for (const sale of salesNewestFirst) {
        const customer = customerById.get(Number(sale.customerId));
        const customerName = customer?.name || sale.customerName || 'عميل غير معروف';
        const unit = unitById.get(Number(sale.unitId)) || null;
        if (unit) linkedUnitIds.add(Number(unit.id));

        if (sale.type === 'installment') {
          const guarantors = [
            { number: 1, name: sale.g1_name, phone: decrypt(sale.g1_phone), nid: decrypt(sale.g1_nid) },
            { number: 2, name: sale.g2_name, phone: decrypt(sale.g2_phone), nid: decrypt(sale.g2_nid) },
            { number: 3, name: sale.g3_name, phone: decrypt(sale.g3_phone), nid: decrypt(sale.g3_nid) }
          ];
          for (const guarantor of guarantors) {
            if (!guarantor.name || guarantor.name === '-') continue;
            guarantorIndex.push({
              saleId: sale.id, number: guarantor.number, name: safeText(guarantor.name),
              phone: safeText(guarantor.phone), nid: safeText(guarantor.nid),
              customerName, invoiceNo: safeText(sale.invoiceNo),
              fields: [
                { label: 'اسم الضامن', value: normalize(guarantor.name) },
                { label: 'رقم هاتف الضامن', value: normalize(guarantor.phone) },
                { label: 'الرقم القومي للضامن', value: normalize(guarantor.nid) }
              ]
            });
          }
        }

        saleIndex.push({
          id: sale.id, invoiceNo: safeText(sale.invoiceNo), customerName,
          chassis: safeText(unit?.chassis), motor: safeText(unit?.motor),
          fields: [
            { label: 'رقم الفاتورة', value: normalize(sale.invoiceNo) },
            { label: 'رقم الشاسيه', value: normalize(unit?.chassis) },
            { label: 'رقم الموتور', value: normalize(unit?.motor) }
          ]
        });
      }

      const unlinkedUnitIndex = units.filter(unit => !linkedUnitIds.has(Number(unit.id))).map(unit => ({
        id: unit.id, chassis: safeText(unit.chassis), motor: safeText(unit.motor),
        fields: [
          { label: 'رقم الشاسيه', value: normalize(unit.chassis) },
          { label: 'رقم الموتور', value: normalize(unit.motor) }
        ]
      }));

      const latestSaleDetails = new Map();
      for (const [customerId, sale] of latestSaleByCustomer) {
        latestSaleDetails.set(customerId, {
          invoiceNo: safeText(sale.invoiceNo),
          unit: unitById.get(Number(sale.unitId)) || null
        });
      }
      return { customerIndex, guarantorIndex, saleIndex, unlinkedUnitIndex, latestSaleDetails };
    })();
    globalSearchSnapshotPromise = task;
    try {
      const snapshot = await task;
      // A write may finish while the snapshot is being assembled. Never cache or
      // return an index built from a mixture of pre-write and post-write records.
      if (buildRevision !== globalSearchRevision) {
        if (globalSearchSnapshotPromise === task) globalSearchSnapshotPromise = null;
        return loadGlobalSearchSnapshot();
      }
      globalSearchSnapshot = snapshot;
      return snapshot;
    } finally {
      if (globalSearchSnapshotPromise === task) globalSearchSnapshotPromise = null;
    }
  }

  // Build normalized/decrypted search fields once, then discard the index only when
  // customers, units or sales actually change. Keystrokes no longer re-read SQLite,
  // sort full tables or decrypt the same values repeatedly.
  window.addEventListener('bakry:sqlite-change', event => {
    const stores = event?.detail?.stores || [];
    if (!stores.length || stores.some(store => ['customers', 'units', 'sales'].includes(String(store)))) {
      globalSearchRevision += 1;
      globalSearchSnapshot = null;
      globalSearchSnapshotPromise = null;
    }
  });

  async function collectGlobalResults(rawQuery) {
    const query = normalize(rawQuery);
    if (query.length < 2) return [];
    const snapshot = await loadGlobalSearchSnapshot();
    const results = [];
    const addResult = (item, kind, title, subtitle, route, targetId, term, field) => {
      if (!field) return;
      results.push({ kind, title, subtitle, route, targetId, term, _rank: normalizedRank(query, field.value) });
    };

    for (const customer of snapshot.customerIndex) {
      const matchedBy = matchesNormalized(query, customer.fields);
      if (!matchedBy) continue;
      const latest = snapshot.latestSaleDetails.get(Number(customer.id));
      const details = [`مطابقة بـ${matchedBy.label}`];
      if (customer.phone) details.push(`هاتف: ${customer.phone}`);
      if (latest?.invoiceNo) details.push(`آخر فاتورة: ${latest.invoiceNo}`);
      if (latest?.unit?.chassis) details.push(`شاسيه: ${latest.unit.chassis}`);
      addResult(customer, 'عميل', customer.title, details.join(' · '), 'customers', 'cust-search-term', customer.title, matchedBy);
    }

    for (const guarantor of snapshot.guarantorIndex) {
      const matchedBy = matchesNormalized(query, guarantor.fields);
      if (!matchedBy) continue;
      const details = [`مطابقة بـ${matchedBy.label}`, `العميل: ${guarantor.customerName}`];
      if (guarantor.phone) details.push(`هاتف: ${guarantor.phone}`);
      if (guarantor.invoiceNo) details.push(`فاتورة: ${guarantor.invoiceNo}`);
      addResult(guarantor, 'ضامن', guarantor.name, details.join(' · '), 'guarantors', 'guar-search-term', guarantor.name, matchedBy);
    }

    for (const sale of snapshot.saleIndex) {
      const matchedBy = matchesNormalized(query, sale.fields);
      if (!matchedBy) continue;
      const details = [`مطابقة بـ${matchedBy.label}`, `العميل: ${sale.customerName}`];
      if (sale.invoiceNo) details.push(`فاتورة: ${sale.invoiceNo}`);
      if (sale.chassis) details.push(`شاسيه: ${sale.chassis}`);
      if (sale.motor) details.push(`موتور: ${sale.motor}`);
      addResult(sale, 'فاتورة / مركبة', sale.customerName || sale.invoiceNo || 'نتيجة بيع', details.join(' · '), 'sales-log', 'sales-log-search-term', sale.invoiceNo, matchedBy);
    }

    for (const unit of snapshot.unlinkedUnitIndex) {
      const matchedBy = matchesNormalized(query, unit.fields);
      if (!matchedBy) continue;
      addResult(unit, 'مخزون', unit.chassis || unit.motor || 'قطعة بالمخزون', [
        `مطابقة بـ${matchedBy.label}`,
        unit.chassis ? `شاسيه: ${unit.chassis}` : '',
        unit.motor ? `موتور: ${unit.motor}` : ''
      ].filter(Boolean).join(' · '), 'product-units', 'unit-search-term', matchedBy.value, matchedBy);
    }

    if (!results.length) return [];
    let best = results[0];
    for (let index = 1; index < results.length; index += 1) {
      if (results[index]._rank < best._rank) best = results[index];
      if (best._rank === 0) break;
    }
    const result = { ...best };
    delete result._rank;
    return [result];
  }

  function navigateToResult(result) {
    if (result.route === 'product-units') {
      App.switchTab('products');
      App.Products.switchSubTab('units');
    } else if (result.route === 'sales-log') {
      App.switchTab('sales');
      App.Sales.switchSubTab('log');
    } else {
      App.switchTab(result.route);
    }

    const field = document.getElementById(result.targetId);
    if (field) {
      field.value = result.term || '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }

    hideGlobalPanel();
    const globalInput = document.getElementById('global-search');
    if (globalInput) globalInput.blur();
  }

  let activeIndex = -1;
  let currentResults = [];

  function hideGlobalPanel() {
    const panel = document.getElementById('bakry-global-search-results');
    if (panel) panel.classList.add('hidden');
    activeIndex = -1;
  }

  function paintGlobalResults(panel, results, query) {
    panel.replaceChildren();
    currentResults = results;
    activeIndex = -1;

    const card = document.createElement('div');
    card.className = 'bakry-global-search-card';

    const heading = document.createElement('div');
    heading.className = 'bakry-global-search-heading';
    heading.textContent = normalize(query).length < 2
      ? 'اكتب حرفين على الأقل للبحث.'
      : results.length
        ? 'نتيجة البحث'
        : 'لا توجد نتائج مطابقة.';
    card.appendChild(heading);

    if (results.length) {
      const list = document.createElement('div');
      list.className = 'bakry-global-search-list';
      results.forEach((result, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'bakry-global-search-item';
        button.setAttribute('role', 'option');
        button.dataset.index = String(index);

        const top = document.createElement('span');
        top.className = 'bakry-global-search-item-title';
        const title = document.createElement('strong');
        title.textContent = result.title;
        const kind = document.createElement('small');
        kind.textContent = result.kind;
        top.append(title, kind);

        const subtitle = document.createElement('span');
        subtitle.className = 'bakry-global-search-item-details';
        subtitle.textContent = result.subtitle;
        button.append(top, subtitle);
        button.addEventListener('click', () => navigateToResult(result));
        list.appendChild(button);
      });
      card.appendChild(list);
    }

    panel.appendChild(card);
    panel.classList.remove('hidden');
  }

  function setActiveResult(nextIndex) {
    const panel = document.getElementById('bakry-global-search-results');
    if (!panel || !currentResults.length) return;
    activeIndex = (nextIndex + currentResults.length) % currentResults.length;
    panel.querySelectorAll('.bakry-global-search-item').forEach((item, index) => {
      item.classList.toggle('active', index === activeIndex);
      if (index === activeIndex) item.scrollIntoView({ block: 'nearest' });
    });
  }

  function bindGlobalSearch() {
    const input = document.getElementById('global-search');
    const panel = makePanel();
    if (!input || !panel) return;

    let requestId = 0;
    let timer = null;

    input.addEventListener('input', () => {
      clearTimeout(timer);
      const query = input.value;
      const thisRequest = ++requestId;
      if (!normalize(query)) {
        hideGlobalPanel();
        currentResults = [];
        return;
      }
      if (normalize(query).length < 2) {
        paintGlobalResults(panel, [], query);
        return;
      }

      timer = setTimeout(async () => {
        try {
          const results = await collectGlobalResults(query);
          if (thisRequest !== requestId || input.value !== query) return;
          paintGlobalResults(panel, results, query);
        } catch (error) {
          console.error('Bakry global search failed:', error);
        }
      }, 100);
    });

    input.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' && !panel.classList.contains('hidden')) {
        event.preventDefault();
        setActiveResult(activeIndex + 1);
      } else if (event.key === 'ArrowUp' && !panel.classList.contains('hidden')) {
        event.preventDefault();
        setActiveResult(activeIndex < 0 ? currentResults.length - 1 : activeIndex - 1);
      } else if (event.key === 'Enter' && !panel.classList.contains('hidden') && currentResults.length) {
        event.preventDefault();
        const chosen = currentResults[activeIndex >= 0 ? activeIndex : 0];
        navigateToResult(chosen);
      } else if (event.key === 'Escape') {
        hideGlobalPanel();
      }
    });

    document.addEventListener('click', event => {
      if (!event.target.closest('.header-search')) hideGlobalPanel();
    });
  }

  function start() {
    bindSectionSearch();
    bindGlobalSearch();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
