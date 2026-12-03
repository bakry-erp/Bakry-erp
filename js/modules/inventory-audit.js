/* Bakry ERP V9.3.44 — Read-only showroom-wide inventory and operations audit. */
App.InventoryAudit = {
  currentReport: null,
  activeSection: 'units',
  searchTerm: '',
  branchFilter: 'all',
  _busy: false,
  _stores: ['products','units','suppliers','customers','guarantors','sales','installments','transactions','supplier_dues','branches','defaults','traffic','notifications','collection_notes','audit_logs'],

  async render() {
    const branchSelect = document.getElementById('inventory-audit-branch');
    if (branchSelect) {
      const branches = [...new Set([...(Array.isArray(BRANCHES) ? BRANCHES : []), ...(Array.isArray(allUnits) ? allUnits.map(unit => unit.branch) : [])].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ar'));
      const selected = this.branchFilter;
      branchSelect.innerHTML = '<option value="all">كل الفروع</option>' + branches.map(name => `<option value="${this._escape(name)}">${this._escape(name)}</option>`).join('');
      branchSelect.value = branches.includes(selected) ? selected : 'all';
      this.branchFilter = branchSelect.value;
    }
    if (!this.currentReport) await this.generate(true);
    else this._renderCurrentSection();
  },

  _escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  },
  _num(value) { const n = Number(value); return Number.isFinite(n) ? n : 0; },
  _money(value) { return this._num(value).toLocaleString('ar-EG', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' ج.م'; },
  _date() { return new Date().toLocaleString('ar-EG'); },
  _download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = filename; link.style.display = 'none';
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500);
  },

  async generate(silent = false) {
    if (this._busy) return;
    this._busy = true;
    const status = document.getElementById('inventory-audit-status');
    if (status) status.textContent = 'جارٍ قراءة بيانات المعرض دون تعديل أي سجل…';
    try {
      const snapshot = await MotoDB.getSnapshot(this._stores);
      this.currentReport = this._buildReport(snapshot);
      this._renderSummary();
      this._renderCurrentSection();
      if (status) status.textContent = `آخر تحديث: ${this.currentReport.createdAt} — تمت قراءة البيانات بنجاح (قراءة فقط).`;
      if (!silent) {
        const count = Object.values(this.currentReport.tables).reduce((sum, table) => sum + table.rows.length, 0);
        if (status) status.textContent += ` إجمالي السجلات المعروضة في التقرير: ${count.toLocaleString('ar-EG')}.`;
      }
    } catch (error) {
      console.error('Inventory audit generation failed:', error);
      if (status) status.textContent = 'تعذر إنشاء الجرد: ' + (error?.message || error);
      if (!silent) alert('تعذر إنشاء الجرد الشامل: ' + (error?.message || error));
      throw error;
    } finally {
      this._busy = false;
    }
  },

  _buildReport(data) {
    const products = data.products || [], units = data.units || [], suppliers = data.suppliers || [];
    const customers = data.customers || [], guarantors = data.guarantors || [], sales = data.sales || [];
    const installments = data.installments || [], transactions = data.transactions || [], supplierDues = data.supplier_dues || [];
    const branches = [...new Set([...(Array.isArray(BRANCHES) ? BRANCHES : []), ...(data.branches || []).map(item => item.branchName || item.name || item.branch), ...units.map(item => item.branch), ...sales.map(item => item.branch)].filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),'ar'));
    const productsById = new Map(products.map(row => [Number(row.id), row]));
    const unitsById = new Map(units.map(row => [Number(row.id), row]));
    const suppliersById = new Map(suppliers.map(row => [Number(row.id), row]));
    const customersById = new Map(customers.map(row => [Number(row.id), row]));
    const salesById = new Map(sales.map(row => [Number(row.id), row]));
    const installmentSales = sales.filter(row => row.type === 'installment');
    const salesByUnitId = new Map(sales.filter(row => row.unitId != null).map(row => [Number(row.unitId), row]));
    const unitsByProductId = new Map();
    units.forEach(unit => { const key=Number(unit.productId); if(!unitsByProductId.has(key))unitsByProductId.set(key,[]); unitsByProductId.get(key).push(unit); });
    const installmentSalesByCustomerId = new Map();
    const unitsForBranch = this.branchFilter === 'all' ? units : units.filter(row => String(row.branch || '') === this.branchFilter);
    const salesForBranch = this.branchFilter === 'all' ? sales : sales.filter(row => String(row.branch || '') === this.branchFilter);
    const installmentSalesForBranch = salesForBranch.filter(row => row.type === 'installment');
    installmentSalesForBranch.forEach(sale => { const key=Number(sale.customerId); if(!installmentSalesByCustomerId.has(key))installmentSalesByCustomerId.set(key,[]); installmentSalesByCustomerId.get(key).push(sale); });
    const supplierDuesForBranch = this.branchFilter === 'all' ? supplierDues : supplierDues.filter(row => !row.branch || String(row.branch) === this.branchFilter);
    const duesBySupplierId = new Map();
    supplierDuesForBranch.forEach(due => { const key=Number(due.supplierId); if(!duesBySupplierId.has(key))duesBySupplierId.set(key,[]); duesBySupplierId.get(key).push(due); });
    const transactionsForBranch = this.branchFilter === 'all' ? transactions : transactions.filter(row => !row.branch || String(row.branch) === this.branchFilter);
    const available = unitsForBranch.filter(row => row.status === 'متاح');
    const sold = unitsForBranch.filter(row => row.status === 'مباع');
    const stockCost = available.reduce((sum,row)=>sum+this._num(row.cost),0);
    const customerReceivables = installmentSalesForBranch.reduce((sum,row)=>sum+Math.max(0,this._num(row.remainingAmount)),0);
    const supplierOutstanding = supplierDuesForBranch.reduce((sum,row)=>sum+Math.max(0,this._num(row.totalAmount)-this._num(row.paidAmount)),0);
    const receipts = transactionsForBranch.filter(row => String(row.type || '').includes('قبض')).reduce((sum,row)=>sum+this._num(row.amount),0);
    const payments = transactionsForBranch.filter(row => String(row.type || '').includes('صرف')).reduce((sum,row)=>sum+this._num(row.amount),0);
    const branchesForReport = this.branchFilter === 'all' ? branches : branches.filter(branch => String(branch) === this.branchFilter);
    const branchStats = branchesForReport.map(branch => {
      const rows = units.filter(unit => String(unit.branch || '') === String(branch));
      return { 'الفرع': branch, 'إجمالي الوحدات': rows.length, 'متاح': rows.filter(row=>row.status==='متاح').length, 'مباع': rows.filter(row=>row.status==='مباع').length, 'حالات أخرى': rows.filter(row=>!['متاح','مباع'].includes(row.status)).length, 'قيمة تكلفة المتاح': rows.filter(row=>row.status==='متاح').reduce((sum,row)=>sum+this._num(row.cost),0) };
    });
    const productRows = products.map(product => {
      const rows = (unitsByProductId.get(Number(product.id)) || []).filter(unit => this.branchFilter === 'all' || String(unit.branch || '') === this.branchFilter);
      return { 'كود الموديل': product.code || '', 'الماركة / الموديل': product.brand || '', 'سنة الصنع': product.year || '', 'السعة': product.cc || '', 'المورد': suppliersById.get(Number(product.supplierId))?.name || '', 'سعر الموديل': this._num(product.price), 'إجمالي الوحدات': rows.length, 'المتاح': rows.filter(row=>row.status==='متاح').length, 'المباع': rows.filter(row=>row.status==='مباع').length };
    });
    const unitRows = unitsForBranch.map(unit => {
      const product = productsById.get(Number(unit.productId));
      const supplier = suppliersById.get(Number(unit.supplierId));
      const linkedSale = salesByUnitId.get(Number(unit.id));
      return { 'كود الوحدة': unit.id, 'الماركة / الموديل': product?.brand || '', 'سنة الصنع': product?.year || '', 'السعة': product?.cc || '', 'رقم الشاسيه': unit.chassis || '', 'رقم الموتور': unit.motor || '', 'اللون': unit.color || '', 'الفرع': unit.branch || '', 'المورد': supplier?.name || '', 'التكلفة المسجلة': this._num(unit.cost), 'الحالة': unit.status || '', 'رقم الفاتورة': linkedSale?.invoiceNo || '', 'تاريخ البيع': linkedSale?.saleDate || unit.soldDate || '' };
    });
    const saleRows = salesForBranch.map(sale => {
      const unit = unitsById.get(Number(sale.unitId));
      const product = unit ? productsById.get(Number(unit.productId)) : null;
      const customer = customersById.get(Number(sale.customerId));
      return { 'رقم الفاتورة': sale.invoiceNo || '', 'التاريخ': sale.saleDate || '', 'العميل': customer?.name || '', 'نوع البيع': sale.type === 'installment' ? 'تقسيط' : 'نقدي', 'الموديل': product?.brand || '', 'الشاسيه': unit?.chassis || '', 'الموتور': unit?.motor || '', 'الفرع': sale.branch || '', 'سعر البيع': this._num(sale.salePrice), 'المقدم': this._num(sale.downpayment), 'المتبقي': this._num(sale.remainingAmount) };
    });
    const installmentRows = installments.map(inst => {
      const sale = salesById.get(Number(inst.saleId));
      if (this.branchFilter !== 'all' && sale && String(sale.branch || '') !== this.branchFilter) return null;
      const customer = customersById.get(Number(inst.customerId || sale?.customerId));
      const paid = inst.paidAmount == null && inst.status === 'paid' ? this._num(inst.amount) : this._num(inst.paidAmount);
      return { 'رقم الفاتورة': sale?.invoiceNo || '', 'العميل': customer?.name || '', 'رقم القسط': this._num(inst.installmentNumber), 'قيمة القسط': this._num(inst.amount), 'المحصل': paid, 'المتبقي': Math.max(0,this._num(inst.amount)-paid), 'تاريخ الاستحقاق': inst.dueDate || '', 'تاريخ التحصيل': inst.paidDate || '', 'الحالة': inst.status || '' };
    }).filter(Boolean);
    const customerRows = customers.map(customer => {
      const customerSales = installmentSalesByCustomerId.get(Number(customer.id)) || [];
      return { 'كود العميل': customer.code || customer.id, 'اسم العميل': customer.name || '', 'النوع': customer.type || '', 'عدد عقود التقسيط': customerSales.length, 'إجمالي المديونية': customerSales.reduce((sum,sale)=>sum+Math.max(0,this._num(sale.remainingAmount)),0) };
    });
    const supplierRows = suppliers.map(supplier => {
      const dues = duesBySupplierId.get(Number(supplier.id)) || [];
      return { 'كود المورد': supplier.code || supplier.id, 'اسم المورد': supplier.name || '', 'النوع': supplier.type || '', 'عدد الفواتير الآجلة': dues.length, 'إجمالي المستحق': dues.reduce((sum,due)=>sum+Math.max(0,this._num(due.totalAmount)-this._num(due.paidAmount)),0) };
    });
    const transactionRows = transactionsForBranch.map(tx => ({ 'كود الحركة': tx.code || tx.id, 'التاريخ': tx.date || '', 'النوع': tx.type || '', 'التصنيف': tx.category || '', 'القيمة': this._num(tx.amount), 'طريقة الدفع': tx.paymentMethod || '', 'البيان': tx.description || '', 'المستخدم': tx.user || '' }));
    const trafficRows = salesForBranch.filter(sale => sale.traffic_letter_status || sale.traffic_letter_date || sale.traffic_letter_notes).map(sale => ({ 'رقم الفاتورة':sale.invoiceNo || '', 'العميل':customersById.get(Number(sale.customerId))?.name || '', 'حالة خطاب المرور':sale.traffic_letter_status === 'received' ? 'تم الاستلام' : 'قيد الانتظار', 'تاريخ الاستلام':sale.traffic_letter_date || '', 'ملاحظات':sale.traffic_letter_notes || '' }));
    const supplierDueRows = supplierDuesForBranch.map(due => ({ 'المورد': suppliersById.get(Number(due.supplierId))?.name || '', 'رقم الفاتورة': due.invoiceNo || '', 'تاريخ الاستحقاق': due.dueDate || '', 'إجمالي الفاتورة': this._num(due.totalAmount), 'المدفوع': this._num(due.paidAmount), 'المتبقي': Math.max(0,this._num(due.totalAmount)-this._num(due.paidAmount)), 'الحالة': due.status || '' }));
    // Guarantor identity data is intentionally excluded from the export; only business linkage is included.
    const guarantorRows = sales.flatMap(sale => {
      const customer = customersById.get(Number(sale.customerId));
      return [1,2].map(number => ({ number, name:sale[`g${number}_name`], relation:sale[`g${number}_rel`] || (number===1?'ضامن أول':'ضامن ثان') }))
        .filter(row => row.name && row.name !== '-')
        .map(row => ({ 'اسم الضامن':row.name, 'صلة القرابة':row.relation, 'العميل':customer?.name || '', 'رقم الفاتورة':sale.invoiceNo || '', 'الفرع':sale.branch || '' }));
    }).filter(row => this.branchFilter === 'all' || row['الفرع'] === this.branchFilter);
    const collectionNoteRows = (data.collection_notes || []).map(note => {
      const sale = salesById.get(Number(note.saleId));
      return { 'رقم العقد':sale?.invoiceNo || note.saleId || '', 'العميل':customersById.get(Number(sale?.customerId))?.name || '', 'التاريخ':note.date || '', 'المستخدم':note.user || '', 'الملاحظة':note.note || '' };
    }).filter(row => this.branchFilter === 'all' || sales.some(sale => String(sale.invoiceNo || sale.id) === String(row['رقم العقد']) && String(sale.branch || '') === this.branchFilter));
    const activityRows = (data.audit_logs || []).map(log => ({ 'رقم الحركة':log.id || '', 'التاريخ والوقت':log.timestamp || log.date || '', 'المستخدم':log.user || '', 'العملية':log.action || '', 'التفاصيل':log.details || '' }));
    const summary = {
      products: products.length, units: unitsForBranch.length, available: available.length, sold: sold.length,
      stockCost, salesCount: salesForBranch.length, salesValue: salesForBranch.reduce((sum,row)=>sum+this._num(row.salePrice),0),
      customers: customers.length, suppliers: suppliers.length, guarantors: guarantorRows.length,
      installmentCount: installmentRows.length, customerReceivables, supplierOutstanding,
      receipts, payments, treasuryNet: receipts-payments, branches: branchesForReport.length,
      otherRecords: (data.notifications||[]).length+(data.defaults||[]).length
    };
    const tables = {
      units: { title:'جرد الوحدات والشاسيهات', columns:['كود الوحدة','الماركة / الموديل','سنة الصنع','السعة','رقم الشاسيه','رقم الموتور','اللون','الفرع','المورد','التكلفة المسجلة','الحالة','رقم الفاتورة','تاريخ البيع'], rows:unitRows },
      products: { title:'جرد الموديلات والمنتجات', columns:['كود الموديل','الماركة / الموديل','سنة الصنع','السعة','المورد','سعر الموديل','إجمالي الوحدات','المتاح','المباع'], rows:productRows },
      branches: { title:'جرد الفروع', columns:['الفرع','إجمالي الوحدات','متاح','مباع','حالات أخرى','قيمة تكلفة المتاح'], rows:branchStats },
      sales: { title:'سجل المبيعات', columns:['رقم الفاتورة','التاريخ','العميل','نوع البيع','الموديل','الشاسيه','الموتور','الفرع','سعر البيع','المقدم','المتبقي'], rows:saleRows },
      installments: { title:'سجل الأقساط والتحصيل', columns:['رقم الفاتورة','العميل','رقم القسط','قيمة القسط','المحصل','المتبقي','تاريخ الاستحقاق','تاريخ التحصيل','الحالة'], rows:installmentRows },
      customers: { title:'سجل العملاء', columns:['كود العميل','اسم العميل','النوع','عدد عقود التقسيط','إجمالي المديونية'], rows:customerRows },
      suppliers: { title:'سجل الموردين', columns:['كود المورد','اسم المورد','النوع','عدد الفواتير الآجلة','إجمالي المستحق'], rows:supplierRows },
      supplierDues: { title:'مستحقات الموردين', columns:['المورد','رقم الفاتورة','تاريخ الاستحقاق','إجمالي الفاتورة','المدفوع','المتبقي','الحالة'], rows:supplierDueRows },
      transactions: { title:'حركات الخزينة والمحاسبة', columns:['كود الحركة','التاريخ','النوع','التصنيف','القيمة','طريقة الدفع','البيان','المستخدم'], rows:transactionRows },
      traffic: { title:'متابعة خطابات المرور', columns:['رقم الفاتورة','العميل','حالة خطاب المرور','تاريخ الاستلام','ملاحظات'], rows:trafficRows },
      guarantors: { title:'سجل الضامنين', columns:['اسم الضامن','صلة القرابة','العميل','رقم الفاتورة','الفرع'], rows:guarantorRows },
      collectionNotes: { title:'ملاحظات متابعة التحصيل', columns:['رقم العقد','العميل','التاريخ','المستخدم','الملاحظة'], rows:collectionNoteRows },
      activity: { title:'سجل العمليات الإدارية', columns:['رقم الحركة','التاريخ والوقت','المستخدم','العملية','التفاصيل'], rows:activityRows }
    };
    return { title:'تقرير الجرد الشامل والتفصيلي', showroom:BRANDING?.name || 'معرض البكري', createdAt:this._date(), branchFilter:this.branchFilter, summary, tables,
      recordCounts:{ 'العملاء':customers.length,'الضامنون':guarantorRows.length,'الموردون':suppliers.length,'الموديلات':products.length,'الوحدات':unitsForBranch.length,'المبيعات':salesForBranch.length,'الأقساط':installmentRows.length,'حركات الخزينة':transactionsForBranch.length,'مستحقات الموردين':supplierDuesForBranch.length,'الفروع':branchesForReport.length,'خطابات المرور':trafficRows.length,'الإشعارات':(data.notifications||[]).length,'ملاحظات التحصيل':(data.collection_notes||[]).length,'الإعدادات':(data.defaults||[]).length,'سجل العمليات':(data.audit_logs||[]).length },
      note:'تقرير قراءة فقط مبني على البيانات المحلية المتاحة وقت الإنشاء. لم يتم تعديل أو تسوية أي رصيد أو مخزون.' };
  },

  _renderSummary() {
    const report = this.currentReport; if (!report) return;
    const s = report.summary;
    const cards = [
      ['إجمالي الوحدات',s.units,'fa-motorcycle'],['المتاح بالمخزون',s.available,'fa-boxes-stacked'],['الوحدات المباعة',s.sold,'fa-cart-shopping'],['قيمة تكلفة المخزون المتاح',this._money(s.stockCost),'fa-coins'],
      ['إجمالي المبيعات',this._money(s.salesValue),'fa-receipt'],['مديونية العملاء',this._money(s.customerReceivables),'fa-users'],['مستحقات الموردين',this._money(s.supplierOutstanding),'fa-truck-field'],['صافي حركة الخزينة',this._money(s.treasuryNet),'fa-wallet']
    ];
    const host = document.getElementById('inventory-audit-summary'); if (!host) return;
    host.innerHTML = cards.map(([label,value,icon])=>`<article class="inventory-audit-stat"><span class="inventory-audit-stat-icon"><i class="fa-solid ${icon}"></i></span><div><small>${this._escape(label)}</small><strong>${this._escape(value)}</strong></div></article>`).join('');
    const detail = document.getElementById('inventory-audit-meta');
    if (detail) detail.innerHTML = `<span>الموديلات: <b>${s.products.toLocaleString('ar-EG')}</b></span><span>العملاء: <b>${s.customers.toLocaleString('ar-EG')}</b></span><span>الموردون: <b>${s.suppliers.toLocaleString('ar-EG')}</b></span><span>الفروع: <b>${s.branches.toLocaleString('ar-EG')}</b></span><span>حركات الخزينة: <b>${(report.tables.transactions.rows.length).toLocaleString('ar-EG')}</b></span>`;
  },

  setSection(section) {
    if (!this.currentReport?.tables?.[section]) return;
    this.activeSection = section;
    document.querySelectorAll('[data-inventory-section]').forEach(button => button.classList.toggle('active', button.dataset.inventorySection === section));
    this._renderCurrentSection();
  },
  setBranch(value) { this.branchFilter = value || 'all'; this.currentReport = null; this.generate(true).catch(()=>{}); },
  setSearch(value) { this.searchTerm = String(value || '').trim().toLocaleLowerCase('ar'); this._renderCurrentSection(); },

  _renderCurrentSection() {
    const report = this.currentReport, host = document.getElementById('inventory-audit-table');
    if (!report || !host) return;
    const table = report.tables[this.activeSection] || report.tables.units;
    const rows = this.searchTerm ? table.rows.filter(row => Object.values(row).some(value => String(value ?? '').toLocaleLowerCase('ar').includes(this.searchTerm))) : table.rows;
    const head = table.columns.map(column=>`<th>${this._escape(column)}</th>`).join('');
    const body = rows.length ? rows.map(row=>`<tr>${table.columns.map(column=>`<td>${this._escape(row[column] ?? '')}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${table.columns.length}" class="inventory-audit-empty">لا توجد سجلات مطابقة.</td></tr>`;
    host.innerHTML = `<div class="inventory-audit-table-heading"><h3>${this._escape(table.title)}</h3><span>عدد السجلات: ${rows.length.toLocaleString('ar-EG')}</span></div><div class="table-responsive"><table class="data-table inventory-audit-data"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  },

  _allReportTables() {
    return Object.entries(this.currentReport.tables).map(([key,table])=>({key,...table}));
  },
  _summaryRows() {
    const s=this.currentReport.summary;
    return [
      {'المؤشر':'تاريخ إعداد التقرير','القيمة':this.currentReport.createdAt},
      {'المؤشر':'الفرع المحدد','القيمة':this.currentReport.branchFilter==='all'?'كل الفروع':this.currentReport.branchFilter},
      {'المؤشر':'عدد المنتجات والموديلات','القيمة':s.products},{'المؤشر':'إجمالي الوحدات','القيمة':s.units},
      {'المؤشر':'الوحدات المتاحة','القيمة':s.available},{'المؤشر':'الوحدات المباعة','القيمة':s.sold},
      {'المؤشر':'تكلفة المخزون المتاح','القيمة':s.stockCost},{'المؤشر':'إجمالي المبيعات','القيمة':s.salesValue},
      {'المؤشر':'عدد العملاء','القيمة':s.customers},{'المؤشر':'عدد الموردين','القيمة':s.suppliers},
      {'المؤشر':'مديونية العملاء','القيمة':s.customerReceivables},{'المؤشر':'مستحقات الموردين','القيمة':s.supplierOutstanding},
      {'المؤشر':'إجمالي المقبوضات','القيمة':s.receipts},{'المؤشر':'إجمالي المصروفات','القيمة':s.payments},{'المؤشر':'صافي حركة الخزينة','القيمة':s.treasuryNet}
    ];
  },
  exportExcel() {
    if (!this.currentReport) { alert('أنشئ الجرد أولاً.'); return; }
    if (!window.XLSX?.utils) { alert('مكتبة تصدير Excel غير جاهزة. أعد تحميل الصفحة.'); return; }
    const wb = XLSX.utils.book_new();
    wb.Workbook = wb.Workbook || {};
    wb.Workbook.Views = [{ RTL: true }];
    const addSheet=(name,title,rows,columns)=>{
      const keys=columns || (rows.length?Object.keys(rows[0]):[]);
      const lastCol=Math.max(0,keys.length-1);
      const matrix=[[this.currentReport.showroom],[title],[`تاريخ إعداد التقرير: ${this.currentReport.createdAt} — النطاق: ${this.currentReport.branchFilter==='all'?'كل الفروع':this.currentReport.branchFilter}`],[],keys,...rows.map(row=>keys.map(key=>row[key] ?? ''))];
      const ws=XLSX.utils.aoa_to_sheet(matrix);
      ws['!cols']=keys.map(key=>({wch:Math.max(14,Math.min(36,String(key).length+8))}));
      ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:lastCol}},{s:{r:1,c:0},e:{r:1,c:lastCol}},{s:{r:2,c:0},e:{r:2,c:lastCol}}];
      ws['!freeze']={xSplit:0,ySplit:5,topLeftCell:'A6',activePane:'bottomLeft',state:'frozen'};
      const endCell=XLSX.utils.encode_cell({r:Math.max(4,matrix.length-1),c:lastCol});
      ws['!autofilter']={ref:`A5:${endCell}`};
      XLSX.utils.book_append_sheet(wb,ws,name);
    };
    addSheet('ملخص الجرد','الملخص التنفيذي',this._summaryRows(),['المؤشر','القيمة']);
    for (const table of this._allReportTables()) addSheet(table.title.slice(0,31),table.title,table.rows,table.columns);
    const counts=Object.entries(this.currentReport.recordCounts).map(([name,count])=>({'قسم البيانات':name,'عدد السجلات':count}));
    addSheet('عدد السجلات','إجمالي السجلات حسب القسم',counts,['قسم البيانات','عدد السجلات']);
    XLSX.writeFile(wb,`جرد_شامل_معرض_البكري_${new Date().toISOString().slice(0,10)}.xlsx`);
  },

  _reportHtml() {
    const report=this.currentReport;
    const summary=this._summaryRows().map(row=>`<tr><th>${this._escape(row['المؤشر'])}</th><td>${this._escape(row['القيمة'])}</td></tr>`).join('');
    const tables=this._allReportTables().map(table=>{
      const head=table.columns.map(c=>`<th>${this._escape(c)}</th>`).join('');
      const body=table.rows.length?table.rows.map(row=>`<tr>${table.columns.map(c=>`<td>${this._escape(row[c]??'')}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${table.columns.length}">لا توجد سجلات.</td></tr>`;
      return `<section class="report-section"><h2>${this._escape(table.title)}</h2><p class="table-count">عدد السجلات: ${table.rows.length.toLocaleString('ar-EG')}</p><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`;
    }).join('');
    const counts=Object.entries(report.recordCounts).map(([key,value])=>`<tr><td>${this._escape(key)}</td><td>${value.toLocaleString('ar-EG')}</td></tr>`).join('');
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${this._escape(report.title)}</title><style>
      @page{size:A4 landscape;margin:14mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;color:#172033;direction:rtl;margin:0;font-size:10pt;line-height:1.7}
      header{border-top:5px solid #d8b65a;border-bottom:1px solid #d9e1ea;padding:14px 4px;margin-bottom:18px}h1{font-size:22pt;margin:0 0 5px;color:#14243a}header p{margin:0;color:#526176}h2{font-size:15pt;color:#19365b;margin:16px 0 5px;border-right:4px solid #d8b65a;padding-right:9px}
      table{width:100%;border-collapse:collapse;margin:8px 0 18px;table-layout:auto}th,td{border:1px solid #d7e0ea;padding:6px 7px;text-align:right;vertical-align:top;overflow-wrap:anywhere}thead th{background:#eaf0f7;color:#172033;font-weight:700}tbody tr:nth-child(even){background:#f7f9fc}.table-count{color:#63738a;margin:0 0 4px}.report-note{padding:10px;border:1px solid #d8e1eb;border-radius:7px;background:#f8fafc;margin:14px 0}.report-section{page-break-inside:auto}.report-section table tr{page-break-inside:avoid}
      .summary-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.summary-grid table{margin:0 0 12px}.page-break{page-break-before:always}@media print{.no-print{display:none!important}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
      </style></head><body><header><h1>${this._escape(report.showroom)}</h1><h2 style="border:0;padding:0;margin:0">${this._escape(report.title)}</h2><p>تاريخ ووقت الجرد: ${this._escape(report.createdAt)} — النطاق: ${this._escape(report.branchFilter==='all'?'كل الفروع':report.branchFilter)}</p></header>
      <h2>الملخص العام</h2><div class="summary-grid"><table><tbody>${summary}</tbody></table><table><thead><tr><th>قسم البيانات</th><th>عدد السجلات</th></tr></thead><tbody>${counts}</tbody></table></div>
      <p class="report-note">${this._escape(report.note)}</p>${tables}<footer>معرض البكري — تقرير مُنشأ آلياً من Bakry ERP</footer><script>window.addEventListener('load',()=>{document.title='تقرير الجرد الشامل - معرض البكري'});</script></body></html>`;
  },
  exportWord() {
    if (!this.currentReport) { alert('أنشئ الجرد أولاً.'); return; }
    const html=this._reportHtml();
    this._download(new Blob(['\ufeff',html],{type:'application/msword;charset=utf-8'}),`تقرير_الجرد_الشامل_معرض_البكري_${new Date().toISOString().slice(0,10)}.doc`);
  },
  exportPdf() {
    if (!this.currentReport) { alert('أنشئ الجرد أولاً.'); return; }
    const win=window.open('','_blank');
    if (!win) { alert('اسمح بفتح النوافذ المنبثقة من الموقع ثم اضغط تصدير PDF مرة أخرى.'); return; }
    try { win.opener = null; } catch (_) {}
    win.document.open(); win.document.write(this._reportHtml()); win.document.close();
    let printed=false;
    const printWhenReady=()=>{ if(printed || win.closed) return; printed=true; try { win.focus(); win.print(); } catch(error) { console.warn('Print dialog was not available:',error); } };
    win.addEventListener('load',()=>setTimeout(printWhenReady,350),{once:true});
    setTimeout(()=>{ if (!win.closed && win.document.readyState==='complete') printWhenReady(); },900);
  }
};
