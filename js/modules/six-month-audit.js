/* Bakry ERP — six-month actual unpaid-installment audit. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[char]));
  const parseDate = value => {
    if (!value) return null;
    const match = String(value).trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (match) {
      const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      return date.getFullYear() === Number(match[1]) &&
        date.getMonth() === Number(match[2]) - 1 &&
        date.getDate() === Number(match[3]) ? date : null;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
      ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  };
  const addMonths = (source, count) => {
    const date = new Date(source.getFullYear(), source.getMonth(), 1);
    const originalDay = source.getDate();
    date.setMonth(date.getMonth() + count);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(originalDay, lastDay));
    return date;
  };
  const monthAge = (from, to) => {
    let months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
    while (months > 0 && addMonths(from, months) > to) months -= 1;
    while (addMonths(from, months + 1) <= to) months += 1;
    return Math.max(0, months);
  };
  const amountMinor = value => {
    const amount = Number(value);
    return Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100)) : 0;
  };
  const paidMinor = installment => {
    const amount = amountMinor(installment?.amount);
    if (installment?.paidAmount === null || installment?.paidAmount === undefined) {
      return String(installment?.status || '').toLowerCase() === 'paid' ? amount : 0;
    }
    return Math.min(amount, amountMinor(installment.paidAmount));
  };
  const balanceMinor = installment => Math.max(0, amountMinor(installment?.amount) - paidMinor(installment));
  const dateLabel = value => window.BakryDateFields?.formatDate(value) || value || '—';
  const uniqueBy = (items, keyFn) => {
    const map = new Map();
    for (const item of items) {
      const key = keyFn(item);
      if (key !== null && key !== undefined && key !== '') map.set(String(key), item);
    }
    return [...map.values()];
  };
  const computeSixMonthAudit = (sales, installments, customers, units, products, asOf = new Date()) => {
    const today = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate());
    const customersById = new Map((customers || []).map(row => [Number(row.id), row]));
    const unitsById = new Map((units || []).map(row => [Number(row.id), row]));
    const productsById = new Map((products || []).map(row => [Number(row.id), row]));
    const installmentsBySale = new Map();
    for (const installment of installments || []) {
      const saleId = Number(installment.saleId ?? installment.sale_id);
      if (!Number.isFinite(saleId)) continue;
      if (!installmentsBySale.has(saleId)) installmentsBySale.set(saleId, []);
      installmentsBySale.get(saleId).push(installment);
    }
    const grouped = new Map();
    for (const sale of sales || []) {
      if (sale.type !== 'installment') continue;
      const saleId = Number(sale.id);
      const schedule = (installmentsBySale.get(saleId) || []).slice().sort((a, b) => {
        const aDate = parseDate(a.dueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const bDate = parseDate(b.dueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return aDate - bDate || Number(a.installmentNumber || 0) - Number(b.installmentNumber || 0);
      });
      if (!schedule.length) continue;
      const outstanding = schedule
        .map(row => ({ row, balance: balanceMinor(row), due: parseDate(row.dueDate) }))
        .filter(item => item.balance > 0 && item.due);
      if (!outstanding.length) continue;
      // The clock starts at the oldest installment that still has an unpaid balance,
      // not at contract creation or the first installment of the original schedule.
      const firstUnpaid = outstanding[0];
      if (addMonths(firstUnpaid.due, 6) > today) continue;
      const customer = customersById.get(Number(sale.customerId ?? sale.customer_id));
      if (!customer) continue;
      const unit = unitsById.get(Number(sale.unitId ?? sale.unit_id));
      const product = unit ? productsById.get(Number(unit.productId ?? unit.product_id)) : null;
      const guarantors = [];
      for (let slot = 1; slot <= 3; slot++) {
        const name = sale['g' + slot + '_name'];
        const phone = App.Security.decrypt(sale['g' + slot + '_phone']) || '';
        const nid = App.Security.decrypt(sale['g' + slot + '_nid']) || '';
        const address = sale['g' + slot + '_address'] || '';
        const relation = sale['g' + slot + '_rel'] || '';
        if (name || phone || nid || address || relation) guarantors.push({ name: name || 'ضامن ' + slot, phone, nid, address, relation });
      }
      const contractBalanceMinor = outstanding.reduce((sum, item) => sum + item.balance, 0);
      const contract = {
        saleId, invoiceNo: sale.invoiceNo || String(sale.id),
        branch: sale.branch || '', product: product?.brand || product?.name || '',
        chassis: unit?.chassis || unit?.chassisNumber || '',
        motor: unit?.motor || unit?.motorNumber || '',
        firstDue: saleDateKey(firstUnpaid.due),
        months: monthAge(firstUnpaid.due, today),
        remaining: contractBalanceMinor / 100,
        unpaidCount: outstanding.length,
        guarantors
      };
      const customerId = Number(customer.id);
      if (!grouped.has(customerId)) {
        grouped.set(customerId, {
          customerId, customerCode: customer.code || '', customerName: customer.name || '',
          phone: App.Security.decrypt(customer.phone) || customer.phone || '',
          nid: App.Security.decrypt(customer.nid) || customer.nid || '',
          address: customer.address || '', contracts: [], guarantors: []
        });
      }
      const row = grouped.get(customerId);
      row.contracts.push(contract);
      row.guarantors.push(...guarantors);
    }
    return [...grouped.values()].map(row => {
      row.contracts.sort((a, b) => String(a.firstDue).localeCompare(String(b.firstDue)));
      row.guarantors = uniqueBy(row.guarantors, item => item.nid || item.phone || item.name);
      const earliest = row.contracts[0];
      row.firstDue = earliest.firstDue;
      row.months = Math.max(...row.contracts.map(item => item.months));
      row.remaining = row.contracts.reduce((sum, item) => sum + item.remaining, 0);
      row.invoiceNo = row.contracts.map(item => item.invoiceNo).join('، ');
      row.branch = uniqueBy(row.contracts, item => item.branch).map(item => item.branch).join('، ');
      row.product = uniqueBy(row.contracts, item => item.product).map(item => item.product).join('، ');
      row.chassis = row.contracts.map(item => item.chassis).filter(Boolean).join('، ');
      row.motor = row.contracts.map(item => item.motor).filter(Boolean).join('، ');
      row.installmentCount = row.contracts.reduce((sum, item) => sum + item.unpaidCount, 0);
      row.contractCount = row.contracts.length;
      return row;
    }).sort((a, b) => String(a.firstDue).localeCompare(String(b.firstDue)));
  };
  const saleDateKey = date => [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');

  App.SixMonthAudit = {
    rows: [], filtered: [], page: 1, pageSize: 10, asOf: new Date(), loading: false, _seq: 0,
    async render(force = false) {
      const seq = ++this._seq;
      if (this.loading && !force) return;
      this.loading = true;
      const body = document.getElementById('six-month-table-body');
      if (body) body.innerHTML = '<tr><td colspan="15" class="text-center">جارٍ حساب التأخير الفعلي من الأقساط غير المسددة…</td></tr>';
      try {
        await MotoDB.ensureReady();
        const [sales, installments, customers, units, products] = await Promise.all([
          App.PageData?.get('sales') || MotoDB.getAll('sales'),
          App.PageData?.get('installments') || MotoDB.getAll('installments'),
          App.PageData?.get('customers') || MotoDB.getAll('customers'),
          App.PageData?.get('units') || MotoDB.getAll('units'),
          App.PageData?.get('products') || MotoDB.getAll('products')
        ]);
        if (seq !== this._seq) return;
        this.asOf = new Date();
        this.rows = computeSixMonthAudit(sales, installments, customers, units, products, this.asOf);
        this.search();
        const summary = document.getElementById('six-month-summary');
        if (summary) {
          const totalDebt = this.rows.reduce((sum, row) => sum + row.remaining, 0);
          const contracts = this.rows.reduce((sum, row) => sum + row.contractCount, 0);
          summary.innerHTML =
            '<article class="inventory-audit-stat"><div><small>عدد العملاء المتجاوزين 6 شهور فأكثر</small><strong>' +
            this.rows.length.toLocaleString('ar-EG') + '</strong></div></article>' +
            '<article class="inventory-audit-stat"><div><small>إجمالي المتبقي على العقود المؤهلة</small><strong>' +
            totalDebt.toLocaleString('ar-EG') + ' ج.م</strong></div></article>' +
            '<article class="inventory-audit-stat"><div><small>عدد العقود المؤهلة</small><strong>' +
            contracts.toLocaleString('ar-EG') + '</strong></div></article>';
        }
        const asof = document.getElementById('six-month-asof');
        if (asof) asof.textContent = 'تاريخ الاحتساب: ' + this.asOf.toLocaleDateString('ar-EG');
      } catch (error) {
        console.error('Six month audit failed', error);
        if (body) body.innerHTML = '<tr><td colspan="15" class="text-center text-crimson">تعذر حساب التقرير: ' +
          esc(error.message || error) + '</td></tr>';
      } finally {
        if (seq === this._seq) this.loading = false;
      }
    },
    search() {
      const term = String(document.getElementById('six-month-search')?.value || '').trim().toLocaleLowerCase('ar');
      this.filtered = term ? this.rows.filter(row => [
        row.customerName, row.phone, row.nid, row.invoiceNo, row.chassis, row.motor, row.branch, row.product
      ].some(value => String(value || '').toLocaleLowerCase('ar').includes(term))) : this.rows.slice();
      this.page = 1;
      this.renderPage();
    },
    prevPage() { if (this.page > 1) { this.page--; this.renderPage(); } },
    nextPage() { if (this.page < Math.ceil(this.filtered.length / this.pageSize)) { this.page++; this.renderPage(); } },
    renderPage() {
      const body = document.getElementById('six-month-table-body');
      if (!body) return;
      const total = this.filtered.length;
      const pages = Math.max(1, Math.ceil(total / this.pageSize));
      this.page = Math.min(Math.max(1, this.page), pages);
      const start = (this.page - 1) * this.pageSize;
      const items = this.filtered.slice(start, start + this.pageSize);
      body.replaceChildren();
      if (!items.length) body.innerHTML = '<tr><td colspan="15" class="text-center text-muted">لا يوجد عملاء لديهم قسط غير مسدد بلغ تأخيره ستة أشهر أو أكثر.</td></tr>';
      items.forEach(row => {
        const guarantors = row.guarantors.length
          ? row.guarantors.map(item => [item.name, item.phone, item.nid, item.address, item.relation].filter(Boolean).join(' — ')).join(' | ')
          : 'لا يوجد';
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td>' + esc(row.customerCode) + '</td><td><strong>' + esc(row.customerName) + '</strong></td>' +
          '<td dir="ltr">' + esc(row.phone) + '</td><td dir="ltr">' + esc(row.nid) + '</td>' +
          '<td>' + esc(row.address) + '</td><td>' + esc(row.branch) + '</td><td>' + esc(row.invoiceNo) + '</td>' +
          '<td>' + esc(row.product) + '</td><td dir="ltr">' + esc(row.chassis) + '</td><td dir="ltr">' + esc(row.motor) + '</td>' +
          '<td>' + esc(dateLabel(row.firstDue)) + '</td><td><span class="badge-status danger">' +
          row.months.toLocaleString('ar-EG') + ' شهر</span></td><td class="text-crimson font-bold">' +
          row.remaining.toLocaleString('ar-EG') + ' ج.م</td><td>' + esc(guarantors) +
          '</td><td><button class="btn btn-secondary btn-icon-only" onclick="App.Customers.openCard(' +
          Number(row.customerId) + ')" title="عرض ملف العميل"><i class="fa-solid fa-address-card"></i></button></td>';
        body.appendChild(tr);
      });
      const info = document.getElementById('six-month-pagination-info');
      if (info) info.textContent = total
        ? 'عرض ' + (start + 1) + '-' + Math.min(start + items.length, total) + ' من ' + total +
          ' عميل — صفحة ' + this.page + ' من ' + pages
        : 'عرض 0 من 0 عميل';
      const previous = document.getElementById('six-month-prev');
      const next = document.getElementById('six-month-next');
      if (previous) previous.disabled = this.page === 1;
      if (next) next.disabled = this.page === pages;
    },
    exportRows() {
      return this.rows.map(row => ({
        'كود العميل': row.customerCode, 'اسم العميل': row.customerName, 'الهاتف': row.phone,
        'الرقم القومي': row.nid, 'العنوان': row.address, 'عدد العقود المؤهلة': row.contractCount,
        'الفواتير المؤهلة': row.invoiceNo, 'الفروع': row.branch, 'الموديلات': row.product,
        'الشاسيه': row.chassis, 'الموتور': row.motor, 'تاريخ أول قسط غير مسدد': row.firstDue,
        'مدة التأخير بالشهور': row.months, 'عدد الأقساط غير المسددة': row.installmentCount,
        'المتبقي على العقود المؤهلة': row.remaining,
        'الضامنون': row.guarantors.map(item => item.name).join('، '),
        'هواتف الضامنين': row.guarantors.map(item => item.phone).join('، '),
        'أرقام الضامنين القومية': row.guarantors.map(item => item.nid).join('، '),
        'عناوين الضامنين': row.guarantors.map(item => item.address).join('، '),
        'صلة القرابة': row.guarantors.map(item => item.relation).join('، ')
      }));
    },
    exportExcel() {
      const rows = this.exportRows();
      if (!window.XLSX) { alert('مكتبة Excel غير متاحة.'); return; }
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!views'] = [{ rightToLeft: true }];
      ws['!cols'] = Object.keys(rows[0] || {'اسم العميل':''}).map(key => ({wch:Math.max(16,key.length+4)}));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'تجاوز 6 شهور');
      XLSX.writeFile(wb, 'جرد_تجاوز_6_شهور_' + new Date().toISOString().slice(0,10) + '.xlsx');
    },
    exportWord() {
      const rows = this.exportRows();
      const keys = Object.keys(rows[0] || {'اسم العميل':''});
      const header = keys.map(key => '<th>' + esc(key) + '</th>').join('');
      const body = rows.map(row => '<tr>' + keys.map(key => '<td>' + esc(row[key]) + '</td>').join('') + '</tr>').join('');
      const html = '<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><style>' +
        'body{font-family:Arial;direction:rtl}h1{text-align:center;color:#17365d}' +
        'table{border-collapse:collapse;width:100%;font-size:10pt}th,td{border:1px solid #ccd5df;padding:6px;text-align:right}' +
        'th{background:#17365d;color:white}</style><h1>' + esc(BRANDING.name || 'معرض البكري') +
        '</h1><h2>تقرير العملاء المتجاوزين 6 شهور دون سداد</h2><p>تاريخ التقرير: ' +
        esc(new Date().toLocaleDateString('ar-EG')) + ' — عدد العملاء: ' + rows.length +
        '</p><table><thead><tr>' + header + '</tr></thead><tbody>' + body + '</tbody></table></html>';
      const blob = new Blob(['\ufeff', html], {type:'application/msword;charset=utf-8'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = 'جرد_تجاوز_6_شهور.doc'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    },
    async exportPdf() {
      const rows = this.exportRows();
      const columns = Object.keys(rows[0] || {'اسم العميل':''});
      try {
        await window.BakryInventoryAuditPDF.downloadTableReport({
          showroom: BRANDING.name || 'معرض البكري',
          title: 'جرد العملاء المتجاوزين 6 شهور دون سداد',
          createdAt: new Date().toLocaleDateString('ar-EG'), branchFilter: 'كل الفروع'
        }, {title:'العملاء المتجاوزون 6 شهور',columns,rows},
        'جرد_تجاوز_6_شهور_' + new Date().toISOString().slice(0,10) + '.pdf');
      } catch (error) { alert('تعذر إنشاء PDF: ' + (error.message || error)); }
    },
    // Pure calculation surface used by the regression suite; no database writes.
    compute: computeSixMonthAudit
  };
})();