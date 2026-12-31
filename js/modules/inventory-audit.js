/* Bakry ERP V9.4.21 R6.5 HF65 — Read-only showroom-wide inventory and operations audit. */
App.InventoryAudit = {
  currentReport: null,
  _sourceSnapshot: null,
  _builtSections: new Set(),
  _sectionBuilds: new Map(),
  activeSection: 'units',
  searchTerm: '',
  branchFilter: 'all',
  dateFrom: '', dateTo: '',
  _busy: false,
  pageSize: 10,
  currentPage: 1,
  _searchTimer: null,
  _searchGeneration: 0,
  _renderGeneration: 0,
  _generateQueued: false,
  _searchIndexes: new WeakMap(),
  _stores: ['products','units','suppliers','customers','sales','installments','transactions','supplier_dues','purchases','purchase_items','branches','defaults','traffic','notifications','collection_notes','audit_logs'],

  async render() {
    const generation = this._renderGeneration;
    const branchSelect = document.getElementById('inventory-audit-branch');
    if (branchSelect) {
      // Branch directory is already maintained by the branch identity module.
      // Avoid scanning the entire in-memory inventory merely to populate this selector.
      const branchSet = new Set((Array.isArray(BRANCHES) ? BRANCHES : []).filter(Boolean));
      const branches = [...branchSet].sort((a,b)=>a.localeCompare(b,'ar'));
      const selected = this.branchFilter;
      branchSelect.innerHTML = '<option value="all">كل الفروع</option>' + branches.map(name => `<option value="${this._escape(name)}">${this._escape(name)}</option>`).join('');
      branchSelect.value = branches.includes(selected) ? selected : 'all';
      this.branchFilter = branchSelect.value;
    }
    if (!this.currentReport) {
      if (this._busy) this._generateQueued = true;
      else await this.generate(true);
    } else this._renderCurrentSection();
  },

  _escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  },
  async _forEachInChunks(rows, callback, generation = this._renderGeneration, chunkSize = 240, isCurrent = null) {
    const source = Array.isArray(rows) ? rows : [];
    for (let offset = 0; offset < source.length; offset += chunkSize) {
      const end = Math.min(source.length, offset + chunkSize);
      for (let index = offset; index < end; index += 1) callback(source[index], index);
      if (end < source.length) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (generation !== this._renderGeneration || (typeof isCurrent === 'function' && !isCurrent())) {
          const error = new Error('تم إيقاف تجهيز الجرد بعد مغادرة الصفحة.');
          error.name = 'AbortError';
          throw error;
        }
      }
    }
  },
  async _mapInChunks(rows, mapper, generation = this._renderGeneration, chunkSize = 240, isCurrent = null) {
    const output = [];
    await this._forEachInChunks(rows, (row, index) => output.push(mapper(row, index)), generation, chunkSize, isCurrent);
    return output;
  },
  async _filterInChunks(rows, predicate, generation = this._renderGeneration, chunkSize = 240, isCurrent = null) {
    const output = [];
    await this._forEachInChunks(rows, (row, index) => { if (predicate(row, index)) output.push(row); }, generation, chunkSize, isCurrent);
    return output;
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
    const generation = this._renderGeneration;
    const status = document.getElementById('inventory-audit-status');
    if (status) status.textContent = 'جارٍ قراءة بيانات المعرض دون تعديل أي سجل…';
    try {
      const snapshot = await MotoDB.getSnapshot(this._stores);
      if (generation !== this._renderGeneration) return;
      this._sourceSnapshot = snapshot;
      this._builtSections = new Set();
      this._sectionBuilds.clear();
      this.currentReport = await this._buildReport(snapshot, generation, this.activeSection);
      this._builtSections.add(this.activeSection);
      if (generation !== this._renderGeneration) return;
      this._renderSummary();
      this._renderCurrentSection();
      if (status) status.textContent = `آخر تحديث: ${this.currentReport.createdAt} — تمت قراءة البيانات بنجاح (قراءة فقط).`;
      if (!silent) {
        const count = Object.values(this.currentReport.tables).reduce((sum, table) => sum + table.rows.length, 0);
        if (status) status.textContent += ` إجمالي السجلات المعروضة في التقرير: ${count.toLocaleString('ar-EG')}.`;
      }
    } catch (error) {
      if (error?.name === 'AbortError') return;
      console.error('Inventory audit generation failed:', error);
      if (status) status.textContent = 'تعذر إنشاء الجرد: ' + (error?.message || error);
      if (!silent) alert('تعذر إنشاء الجرد الشامل: ' + (error?.message || error));
      throw error;
    } finally {
      this._busy = false;
      if (this._generateQueued) {
        this._generateQueued = false;
        if (document.getElementById('inventory-audit-page')?.classList.contains('active')) {
          Promise.resolve().then(() => this.generate(true).catch(() => {}));
        }
      }
    }
  },

  async _buildReport(data, generation = this._renderGeneration, onlySection = null) {
    const wants = section => !onlySection || onlySection === section;
    const products = data.products || [], units = data.units || [], suppliers = data.suppliers || [];
    const customers = data.customers || [], guarantors = data.guarantors || [], sales = data.sales || [];
    const installments = data.installments || [], transactions = data.transactions || [], supplierDues = data.supplier_dues || [];
    const rangeDate = value => { if (!value) return ''; const match=String(value).match(/^(\d{4})-(\d{2})-(\d{2})/); if(match)return `${match[1]}-${match[2]}-${match[3]}`; const d=new Date(value); return Number.isNaN(d.getTime())?'':`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
    const dateMatches = date => Boolean(date) && (!this.dateFrom||date>=this.dateFrom)&&(!this.dateTo||date<=this.dateTo);
    const inRange = (row, fields) => { const date=fields.map(key=>rangeDate(row?.[key])).find(Boolean); if(!date)return !this.dateFrom&&!this.dateTo; return dateMatches(date); };
    const inAnyRange = (row, fields) => { const dates=fields.map(key=>rangeDate(row?.[key])).filter(Boolean); return dates.length?dates.some(dateMatches):(!this.dateFrom&&!this.dateTo); };
    if (this.dateFrom && this.dateTo && this.dateFrom > this.dateTo) throw new Error('تاريخ بداية الجرد يجب أن يكون قبل تاريخ النهاية أو مساويًا له.');
    const hasInventoryPeriod = Boolean(this.dateFrom || this.dateTo);
    const periodStart = this.dateFrom || '0000-01-01';
    const localToday = (() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; })();
    const periodEnd = this.dateTo || localToday;
    const dateFilteredSales = await this._filterInChunks(sales, row => inRange(row,['saleDate','date','createdAt']), generation);
    const dateFilteredInstallments = await this._filterInChunks(installments, row => inRange(row,['dueDate','paidDate','date','createdAt']), generation);
    const dateFilteredTransactions = await this._filterInChunks(transactions, row => inRange(row,['date','createdAt','timestamp']), generation);
    const dateFilteredDues = await this._filterInChunks(supplierDues, row => inRange(row,['date','dueDate','createdAt']), generation);
    const salesInRangeIds = new Set(dateFilteredSales.map(row=>Number(row.id)));
    const salesByUnitId = new Map((sales||[]).filter(s=>s.unitId!=null).map(s=>[Number(s.unitId),s]));
    const purchasesById = new Map((data.purchases||[]).map(row=>[Number(row.id),row]));
    const purchasesByUnitId = new Map();
    for (const item of (data.purchase_items||[])) {
      const unitId=Number(item.unitId||item.unit_id||0);
      const purchase=purchasesById.get(Number(item.purchaseId||item.purchase_id||0));
      if(unitId && purchase) purchasesByUnitId.set(unitId,{...purchase,...item});
    }
    const inventoryHistory = new Map();
    let unknownAcquisitionDateCount = 0;
    let unknownSaleDateCount = 0;
    for (const unit of units) {
      const linked=salesByUnitId.get(Number(unit.id));
      const purchase=purchasesByUnitId.get(Number(unit.id));
      const acquisitionDate = [unit.receivedDate,unit.purchaseDate,unit.createdAt,unit.createdDate,purchase?.purchaseDate,purchase?.date,purchase?.createdAt]
        .map(rangeDate).find(Boolean) || '';
      const saleDate = [linked?.saleDate,linked?.date,unit.soldDate].map(rangeDate).find(Boolean) || '';
      const ambiguousSold = String(unit.status||'')==='مباع' && !saleDate;
      if(hasInventoryPeriod && !acquisitionDate) unknownAcquisitionDateCount += 1;
      if(hasInventoryPeriod && ambiguousSold) unknownSaleDateCount += 1;
      const acquiredByEnd = Boolean(acquisitionDate && acquisitionDate <= periodEnd);
      const soldBeforeStart = Boolean(saleDate && saleDate < periodStart);
      const overlapsPeriod = !hasInventoryPeriod || (acquiredByEnd && !soldBeforeStart && !(ambiguousSold));
      const opening = hasInventoryPeriod && Boolean(acquisitionDate && acquisitionDate < periodStart && !soldBeforeStart && !ambiguousSold);
      const receivedDuring = hasInventoryPeriod && Boolean(acquisitionDate && acquisitionDate >= periodStart && acquisitionDate <= periodEnd);
      const soldDuring = hasInventoryPeriod && Boolean(saleDate && saleDate >= periodStart && saleDate <= periodEnd);
      const soldByEnd = Boolean(saleDate && saleDate <= periodEnd);
      const closing = !hasInventoryPeriod ? String(unit.status||'')==='متاح' : Boolean(acquiredByEnd && !soldByEnd && !ambiguousSold);
      inventoryHistory.set(Number(unit.id), { acquisitionDate, saleDate, opening, receivedDuring, soldDuring, closing,
        statusAtEnd: !hasInventoryPeriod ? String(unit.status||'غير محدد') : !acquisitionDate ? 'غير محسوم — تاريخ دخول المخزون غير مسجل' : ambiguousSold ? 'غير محسوم — تاريخ البيع غير مسجل' : soldByEnd ? 'مباع بنهاية الفترة' : closing ? 'متاح بنهاية الفترة' : 'خارج الفترة المحددة' });
    }
    const dateFilteredUnits = await this._filterInChunks(units, row => { const history=inventoryHistory.get(Number(row.id)); return !hasInventoryPeriod || !history?.acquisitionDate || (history.opening || history.receivedDuring || history.soldDuring); }, generation);
    const activeUnits = dateFilteredUnits;
    const activeSales = dateFilteredSales;
    const activeInstallments = dateFilteredInstallments;
    const activeTransactions = dateFilteredTransactions;
    const activeSupplierDues = dateFilteredDues;
    const branchSet = new Set((Array.isArray(BRANCHES) ? BRANCHES : []).filter(Boolean));
    await this._forEachInChunks(data.branches || [], item => { const name = item.branchName || item.name || item.branch; if (name) branchSet.add(name); }, generation);
    await this._forEachInChunks(units, item => { if (item.branch) branchSet.add(item.branch); }, generation);
    await this._forEachInChunks(sales, item => { if (item.branch) branchSet.add(item.branch); }, generation);
    const branches = [...branchSet].sort((a,b)=>String(a).localeCompare(String(b),'ar'));
    const productsById = new Map(), unitsById = new Map(), suppliersById = new Map(), customersById = new Map(), salesById = new Map();
    await this._forEachInChunks(products, row => productsById.set(Number(row.id), row), generation);
    await this._forEachInChunks(units, row => unitsById.set(Number(row.id), row), generation);
    await this._forEachInChunks(suppliers, row => suppliersById.set(Number(row.id), row), generation);
    await this._forEachInChunks(customers, row => customersById.set(Number(row.id), row), generation);
    await this._forEachInChunks(sales, row => salesById.set(Number(row.id), row), generation);
    const installmentSales = await this._filterInChunks(activeSales, row => row.type === 'installment', generation);
    const unitsByProductId = new Map();
    await this._forEachInChunks(activeUnits, unit => { const key=Number(unit.productId); if(!unitsByProductId.has(key))unitsByProductId.set(key,[]); unitsByProductId.get(key).push(unit); }, generation);
    const installmentSalesByCustomerId = new Map();
    const activeCustomerIds = new Set(activeSales.map(sale=>Number(sale.customerId)));
    const customersForPeriod = (this.dateFrom || this.dateTo) ? customers.filter(customer=>activeCustomerIds.has(Number(customer.id)) || inRange(customer,['createdAt','createdDate'])) : customers;
    const unitsForBranch = this.branchFilter === 'all' ? activeUnits : await this._filterInChunks(activeUnits, row => String(row.branch || '') === this.branchFilter, generation);
    const salesForBranch = this.branchFilter === 'all' ? activeSales : await this._filterInChunks(activeSales, row => String(row.branch || '') === this.branchFilter, generation);
    const installmentSalesForBranch = this.branchFilter === 'all' ? installmentSales : await this._filterInChunks(salesForBranch, row => row.type === 'installment', generation);
    await this._forEachInChunks(installmentSalesForBranch, sale => { const key=Number(sale.customerId); if(!installmentSalesByCustomerId.has(key))installmentSalesByCustomerId.set(key,[]); installmentSalesByCustomerId.get(key).push(sale); }, generation);
    const supplierDuesForBranch = this.branchFilter === 'all' ? activeSupplierDues : await this._filterInChunks(activeSupplierDues, row => !row.branch || String(row.branch) === this.branchFilter, generation);
    const activeSupplierIds = new Set([...activeUnits.map(unit=>Number(unit.supplierId)), ...supplierDuesForBranch.map(due=>Number(due.supplierId))]);
    const suppliersForPeriod = (this.dateFrom || this.dateTo) ? suppliers.filter(supplier=>activeSupplierIds.has(Number(supplier.id)) || inRange(supplier,['createdAt','createdDate'])) : suppliers;
    const duesBySupplierId = new Map();
    await this._forEachInChunks(supplierDuesForBranch, due => { const key=Number(due.supplierId); if(!duesBySupplierId.has(key))duesBySupplierId.set(key,[]); duesBySupplierId.get(key).push(due); }, generation);
    const transactionsForBranch = this.branchFilter === 'all' ? activeTransactions : await this._filterInChunks(activeTransactions, row => !row.branch || String(row.branch) === this.branchFilter, generation);
    const available = await this._filterInChunks(unitsForBranch, row => hasInventoryPeriod ? Boolean(inventoryHistory.get(Number(row.id))?.closing) : row.status === 'متاح', generation);
    const sold = await this._filterInChunks(unitsForBranch, row => hasInventoryPeriod ? Boolean(inventoryHistory.get(Number(row.id))?.soldDuring) : row.status === 'مباع', generation);
    const openingStock = hasInventoryPeriod ? unitsForBranch.filter(row=>inventoryHistory.get(Number(row.id))?.opening).length : 0;
    const receivedDuring = hasInventoryPeriod ? unitsForBranch.filter(row=>inventoryHistory.get(Number(row.id))?.receivedDuring).length : 0;
    const soldDuring = hasInventoryPeriod ? unitsForBranch.filter(row=>inventoryHistory.get(Number(row.id))?.soldDuring).length : 0;
    const closingStock = available.length;
    let stockCost = 0, customerReceivables = 0, supplierOutstanding = 0, receipts = 0, payments = 0, salesValue = 0;
    await this._forEachInChunks(available, row => { stockCost += this._num(row.cost); }, generation);
    await this._forEachInChunks(installmentSalesForBranch, row => { customerReceivables += Math.max(0, this._num(row.remainingAmount)); }, generation);
    await this._forEachInChunks(supplierDuesForBranch, row => { supplierOutstanding += Math.max(0, this._num(row.totalAmount) - this._num(row.paidAmount)); }, generation);
    await this._forEachInChunks(transactionsForBranch, row => {
      const type = String(row.type || '');
      if (type.includes('قبض')) receipts += this._num(row.amount);
      if (type.includes('صرف')) payments += this._num(row.amount);
    }, generation);
    await this._forEachInChunks(salesForBranch, row => { salesValue += this._num(row.salePrice); }, generation);
    const branchesForReport = this.branchFilter === 'all' ? branches : branches.filter(branch => String(branch) === this.branchFilter);
    let branchStats = [];
    if (wants('branches')) {
      const branchTotals = new Map();
      await this._forEachInChunks(activeUnits, unit => {
        const name = String(unit.branch || ''); if (!name) return;
        const stats = branchTotals.get(name) || { total: 0, available: 0, sold: 0, other: 0, cost: 0 };
        stats.total += 1;
        const history=inventoryHistory.get(Number(unit.id));
        const isAvailable=hasInventoryPeriod ? Boolean(history?.closing) : unit.status === 'متاح';
        const isSold=hasInventoryPeriod ? Boolean(history?.soldDuring) : unit.status === 'مباع';
        if (isAvailable) { stats.available += 1; stats.cost += this._num(unit.cost); }
        else if (isSold) stats.sold += 1;
        else stats.other += 1;
        branchTotals.set(name, stats);
      }, generation);
      branchStats = await this._mapInChunks(branchesForReport, branch => {
        const stats = branchTotals.get(String(branch)) || { total: 0, available: 0, sold: 0, other: 0, cost: 0 };
        return { 'الفرع': branch, 'إجمالي الوحدات': stats.total, 'متاح': stats.available, 'مباع': stats.sold, 'حالات أخرى': stats.other, 'قيمة تكلفة المتاح': stats.cost };
      }, generation);
    }
    let productRows = [];
    if (wants('products')) productRows = await this._mapInChunks(products, product => {
      const rows = unitsByProductId.get(Number(product.id)) || [];
      let total = 0, availableCount = 0, soldCount = 0;
      for (const unit of rows) {
        if (this.branchFilter !== 'all' && String(unit.branch || '') !== this.branchFilter) continue;
        total += 1;
        const history=inventoryHistory.get(Number(unit.id));
        if (hasInventoryPeriod ? Boolean(history?.closing) : unit.status === 'متاح') availableCount += 1;
        else if (hasInventoryPeriod ? Boolean(history?.soldDuring) : unit.status === 'مباع') soldCount += 1;
      }
      return { 'كود الموديل': product.code || '', 'الماركة / الموديل': product.brand || '', 'سنة الصنع': product.year || '', 'السعة': product.cc || '', 'المورد': suppliersById.get(Number(product.supplierId))?.name || '', 'سعر الموديل': this._num(product.price), 'إجمالي الوحدات': total, 'المتاح': availableCount, 'المباع': soldCount };
    }, generation);
    let unitRows = [];
    if (wants('units')) unitRows = await this._mapInChunks(unitsForBranch, unit => {
      const product = productsById.get(Number(unit.productId));
      const supplier = suppliersById.get(Number(unit.supplierId));
      const linkedSale = salesByUnitId.get(Number(unit.id));
      const history=inventoryHistory.get(Number(unit.id))||{};
      const movement=hasInventoryPeriod ? (history.opening?'رصيد أول المدة':history.receivedDuring&&history.soldDuring?'وارد ومباع خلال الفترة':history.receivedDuring?'وارد خلال الفترة':history.soldDuring?'مباع خلال الفترة':'ضمن الفترة') : 'الرصيد الحالي';
      return { 'كود الوحدة': unit.id, 'الماركة / الموديل': product?.brand || '', 'سنة الصنع': product?.year || '', 'السعة': product?.cc || '', 'رقم الشاسيه': unit.chassis || '', 'رقم الموتور': unit.motor || '', 'اللون': unit.color || '', 'الفرع الحالي المسجل': unit.branch || '', 'المورد': supplier?.name || '', 'التكلفة المسجلة': this._num(unit.cost), 'تاريخ دخول المخزون': history.acquisitionDate || 'غير مسجل', 'الحالة بنهاية الفترة': history.statusAtEnd || unit.status || '', 'حركة الفترة': movement, 'رقم الفاتورة': linkedSale?.invoiceNo || '', 'تاريخ البيع': history.saleDate || linkedSale?.saleDate || unit.soldDate || '' };
    }, generation);
    let saleRows = [];
    if (wants('sales')) saleRows = await this._mapInChunks(salesForBranch, sale => {
      const unit = unitsById.get(Number(sale.unitId));
      const product = unit ? productsById.get(Number(unit.productId)) : null;
      const customer = customersById.get(Number(sale.customerId));
      return { 'رقم الفاتورة': sale.invoiceNo || '', 'التاريخ': sale.saleDate || '', 'العميل': customer?.name || '', 'نوع البيع': sale.type === 'installment' ? 'تقسيط' : 'نقدي', 'الموديل': product?.brand || '', 'الشاسيه': unit?.chassis || '', 'الموتور': unit?.motor || '', 'الفرع': sale.branch || '', 'سعر البيع': this._num(sale.salePrice), 'المقدم': this._num(sale.downpayment), 'المتبقي': this._num(sale.remainingAmount) };
    }, generation);
    let installmentRows = [];
    if (wants('installments')) installmentRows = (await this._mapInChunks(activeInstallments, inst => {
      const sale = salesById.get(Number(inst.saleId));
      if (this.branchFilter !== 'all' && sale && String(sale.branch || '') !== this.branchFilter) return null;
      const customer = customersById.get(Number(inst.customerId || sale?.customerId));
      const paid = inst.paidAmount == null && inst.status === 'paid' ? this._num(inst.amount) : this._num(inst.paidAmount);
      return { 'رقم الفاتورة': sale?.invoiceNo || '', 'العميل': customer?.name || '', 'رقم القسط': this._num(inst.installmentNumber), 'قيمة القسط': this._num(inst.amount), 'المحصل': paid, 'المتبقي': Math.max(0,this._num(inst.amount)-paid), 'تاريخ الاستحقاق': inst.dueDate || '', 'تاريخ التحصيل': inst.paidDate || '', 'الحالة': inst.status || '' };
    }, generation)).filter(Boolean);
    let customerRows = [];
    if (wants('customers')) {
      const customerDebtById = new Map();
      await this._forEachInChunks(installmentSalesForBranch, sale => {
        const key = Number(sale.customerId);
        customerDebtById.set(key, (customerDebtById.get(key) || 0) + Math.max(0, this._num(sale.remainingAmount)));
      }, generation);
      customerRows = await this._mapInChunks(customersForPeriod, customer => {
      const customerSales = installmentSalesByCustomerId.get(Number(customer.id)) || [];
      return { 'كود العميل': customer.code || customer.id, 'اسم العميل': customer.name || '', 'النوع': customer.type || '', 'عدد عقود التقسيط': customerSales.length, 'إجمالي المديونية': customerDebtById.get(Number(customer.id)) || 0 };
      }, generation);
    }
    let supplierRows = [];
    if (wants('suppliers')) {
    const supplierDueTotals = new Map();
    await this._forEachInChunks(supplierDuesForBranch, due => {
      const key = Number(due.supplierId);
      const current = supplierDueTotals.get(key) || { count: 0, amount: 0 };
      current.count += 1;
      current.amount += Math.max(0, this._num(due.totalAmount) - this._num(due.paidAmount));
      supplierDueTotals.set(key, current);
    }, generation);
    supplierRows = await this._mapInChunks(suppliersForPeriod, supplier => {
      const dues = supplierDueTotals.get(Number(supplier.id)) || { count: 0, amount: 0 };
      return { 'كود المورد': supplier.code || supplier.id, 'اسم المورد': supplier.name || '', 'النوع': supplier.type || '', 'عدد الفواتير الآجلة': dues.count, 'إجمالي المستحق': dues.amount };
    }, generation);
    }
    let transactionRows = [];
    if (wants('transactions')) transactionRows = await this._mapInChunks(transactionsForBranch, tx => ({ 'كود الحركة': tx.code || tx.id, 'التاريخ': tx.date || '', 'النوع': tx.type || '', 'التصنيف': tx.category || '', 'القيمة': this._num(tx.amount), 'طريقة الدفع': tx.paymentMethod || '', 'البيان': tx.description || '', 'المستخدم': tx.user || '' }), generation);
    let trafficRows = [];
    if (wants('traffic')) trafficRows = (await this._mapInChunks(salesForBranch, sale => sale.traffic_letter_status || sale.traffic_letter_date || sale.traffic_letter_notes ? ({ 'رقم الفاتورة':sale.invoiceNo || '', 'العميل':customersById.get(Number(sale.customerId))?.name || '', 'حالة خطاب المرور':sale.traffic_letter_status === 'received' ? 'تم الاستلام' : 'قيد الانتظار', 'تاريخ الاستلام':sale.traffic_letter_date || '', 'ملاحظات':sale.traffic_letter_notes || '' }) : null, generation)).filter(Boolean);
    let supplierDueRows = [];
    if (wants('supplierDues')) supplierDueRows = await this._mapInChunks(supplierDuesForBranch, due => ({ 'المورد': suppliersById.get(Number(due.supplierId))?.name || '', 'رقم الفاتورة': due.invoiceNo || '', 'تاريخ الاستحقاق': due.dueDate || '', 'إجمالي الفاتورة': this._num(due.totalAmount), 'المدفوع': this._num(due.paidAmount), 'المتبقي': Math.max(0,this._num(due.totalAmount)-this._num(due.paidAmount)), 'الحالة': due.status || '' }), generation);
    // Guarantor identity data is intentionally excluded from the export; only business linkage is included.
    let guarantorRows = [];
    if (wants('guarantors')) await this._forEachInChunks(activeSales, sale => {
      if (this.branchFilter !== 'all' && String(sale.branch || '') !== this.branchFilter) return;
      const customer = customersById.get(Number(sale.customerId));
      for (const number of [1, 2, 3]) {
        const hasDetails = ['name','phone','nid','address','rel'].some(field => {
          const value = sale[`g${number}_${field}`];
          return value != null && String(value).trim() !== '' && String(value).trim() !== '-';
        });
        if (hasDetails) guarantorRows.push({
          'اسم الضامن': sale[`g${number}_name`] || 'بيانات ضامن',
          'صلة القرابة': sale[`g${number}_rel`] || (['ضامن أول','ضامن ثان','ضامن ثالث'][number-1]),
          'العميل': customer?.name || '', 'رقم الفاتورة': sale.invoiceNo || '', 'الفرع': sale.branch || ''
        });
      }
    }, generation);
    let collectionNoteRows = [];
    if (wants('collectionNotes')) collectionNoteRows = await this._mapInChunks((data.collection_notes || []).filter(note => note.noteType !== 'credit-rating-history' && inRange(note,['date','createdAt'])), note => {
      const sale = salesById.get(Number(note.saleId));
      if (this.branchFilter !== 'all' && (!sale || String(sale.branch || '') !== this.branchFilter)) return null;
      return { 'رقم العقد':sale?.invoiceNo || note.saleId || '', 'العميل':customersById.get(Number(sale?.customerId))?.name || '', 'التاريخ':note.date || '', 'المستخدم':note.user || '', 'الملاحظة':note.note || '' };
    }, generation).then(rows => rows.filter(Boolean));
    let activityRows = [];
    if (wants('activity')) activityRows = await this._mapInChunks((data.audit_logs || []).filter(log => inRange(log,['timestamp','date','createdAt'])), log => ({ 'رقم الحركة':log.id || '', 'التاريخ والوقت':log.timestamp || log.date || '', 'المستخدم':log.user || '', 'العملية':log.action || '', 'التفاصيل':log.details || '' }), generation);
    let guarantorCount = 0, installmentCount = 0, trafficCount = 0, collectionNoteCount = 0;
    await this._forEachInChunks(salesForBranch, sale => {
      for (const number of [1,2,3]) if (['name','phone','nid','address','rel'].some(field => sale[`g${number}_${field}`] != null && String(sale[`g${number}_${field}`]).trim() !== '' && String(sale[`g${number}_${field}`]).trim() !== '-')) guarantorCount += 1;
      if (sale.traffic_letter_status || sale.traffic_letter_date || sale.traffic_letter_notes) trafficCount += 1;
    }, generation);
    await this._forEachInChunks(installments, inst => {
      const sale = salesById.get(Number(inst.saleId));
      if (this.branchFilter === 'all' || (sale && String(sale.branch || '') === this.branchFilter)) installmentCount += 1;
    }, generation);
    await this._forEachInChunks((data.collection_notes || []).filter(note => note.noteType !== 'credit-rating-history' && inRange(note,['date','createdAt'])), note => {
      const sale = salesById.get(Number(note.saleId));
      if (this.branchFilter === 'all' || (sale && String(sale.branch || '') === this.branchFilter)) collectionNoteCount += 1;
    }, generation);
    const summary = {
      products: new Set(activeUnits.map(unit=>Number(unit.productId))).size, units: unitsForBranch.length, available: available.length, sold: sold.length,
      openingStock, receivedDuring, soldDuring, closingStock, unknownAcquisitionDateCount, unknownSaleDateCount,
      stockCost, salesCount: salesForBranch.length, salesValue,
      customers: customersForPeriod.length, suppliers: suppliersForPeriod.length, guarantors: guarantorCount,
      installmentCount, customerReceivables, supplierOutstanding,
      receipts, payments, treasuryNet: receipts-payments, branches: branchesForReport.length,
      otherRecords: (data.notifications||[]).length+(data.defaults||[]).length
    };
    const tables = {
      units: { title:'جرد الوحدات والشاسيهات', columns:['كود الوحدة','الماركة / الموديل','سنة الصنع','السعة','رقم الشاسيه','رقم الموتور','اللون','الفرع الحالي المسجل','المورد','التكلفة المسجلة','تاريخ دخول المخزون','الحالة بنهاية الفترة','حركة الفترة','رقم الفاتورة','تاريخ البيع'], rows:unitRows },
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
    return { title:'تقرير الجرد الشامل والتفصيلي', showroom:BRANDING?.name || 'معرض البكري', createdAt:this._date(), branchFilter:this.branchFilter, dateFrom:this.dateFrom, dateTo:this.dateTo, summary, tables, builtSections: onlySection ? [onlySection] : Object.keys(tables),
      recordCounts:{ 'العملاء':customers.length,'الضامنون':guarantorCount,'الموردون':suppliers.length,'الموديلات':products.length,'الوحدات':unitsForBranch.length,'المبيعات':salesForBranch.length,'الأقساط':installmentCount,'حركات الخزينة':transactionsForBranch.length,'مستحقات الموردين':supplierDuesForBranch.length,'الفروع':branchesForReport.length,'خطابات المرور':trafficCount,'الإشعارات':(data.notifications||[]).length,'ملاحظات التحصيل':collectionNoteCount,'الإعدادات':(data.defaults||[]).length,'سجل العمليات':(data.audit_logs||[]).length },
      note: hasInventoryPeriod ? 'تقرير قراءة فقط للفترة المحددة. يُحسب رصيد أول ونهاية الفترة من تاريخ دخول الوحدة وتاريخ البيع المسجلين. السجلات التي ينقصها أحد التاريخين تظهر كغير محسومة ولا تدخل في الأرصدة التاريخية. قاعدة البيانات الحالية لا تحتفظ بسجل تاريخي مستقل لتحويلات الفروع؛ لذلك عمود الفرع يعرض الفرع المسجل حاليًا ولا يمثل فرع الوحدة في تاريخ قديم. لا يتم تعديل الأرصدة أو إجراء تسويات.' : 'تقرير قراءة فقط مبني على البيانات المحلية المتاحة وقت الإنشاء ويعرض الرصيد الحالي. لم يتم تعديل أو تسوية أي رصيد أو مخزون.' };
  },

  _renderSummary() {
    const report = this.currentReport; if (!report) return;
    const s = report.summary;
    const cards = [
      ...(this.dateFrom || this.dateTo ? [['رصيد أول المدة',s.openingStock,'fa-boxes-stacked'],['الوارد خلال الفترة',s.receivedDuring,'fa-truck-ramp-box'],['المباع خلال الفترة',s.soldDuring,'fa-cart-shopping'],['رصيد نهاية الفترة',s.closingStock,'fa-warehouse']] : []),
      ['إجمالي الوحدات',s.units,'fa-motorcycle'],['المتاح بالمخزون',s.available,'fa-boxes-stacked'],['الوحدات المباعة',s.sold,'fa-cart-shopping'],['قيمة تكلفة المخزون المتاح',this._money(s.stockCost),'fa-coins'],
      ['إجمالي المبيعات',this._money(s.salesValue),'fa-receipt'],['مديونية العملاء',this._money(s.customerReceivables),'fa-users'],['مستحقات الموردين',this._money(s.supplierOutstanding),'fa-truck-field'],['صافي حركة الخزينة',this._money(s.treasuryNet),'fa-wallet']
    ];
    const host = document.getElementById('inventory-audit-summary'); if (!host) return;
    host.innerHTML = cards.map(([label,value,icon])=>`<article class="inventory-audit-stat"><span class="inventory-audit-stat-icon"><i class="fa-solid ${icon}"></i></span><div><small>${this._escape(label)}</small><strong>${this._escape(value)}</strong></div></article>`).join('');
    const detail = document.getElementById('inventory-audit-meta');
    if (detail) detail.innerHTML = `${this.dateFrom || this.dateTo ? `<span>وحدات دون تاريخ دخول موثوق (مستبعدة من رصيد الفترة): <b>${s.unknownAcquisitionDateCount.toLocaleString('ar-EG')}</b></span><span>وحدات مباعة دون تاريخ بيع موثوق (مستبعدة من الرصيد): <b>${s.unknownSaleDateCount.toLocaleString('ar-EG')}</b></span>` : ''}<span>الموديلات: <b>${s.products.toLocaleString('ar-EG')}</b></span><span>العملاء: <b>${s.customers.toLocaleString('ar-EG')}</b></span><span>الموردون: <b>${s.suppliers.toLocaleString('ar-EG')}</b></span><span>الفروع: <b>${s.branches.toLocaleString('ar-EG')}</b></span><span>حركات الخزينة: <b>${(report.recordCounts['حركات الخزينة'] || 0).toLocaleString('ar-EG')}</b></span>`;
    const readonlyNote = document.querySelector('#inventory-audit-page .inventory-audit-readonly');
    if (readonlyNote) readonlyNote.innerHTML = this.dateFrom || this.dateTo
      ? '<i class="fa-solid fa-shield-halved"></i><span>جرد تاريخي للقراءة فقط: الأرصدة محسوبة من تواريخ دخول الوحدات وبيعها المسجلة. الوحدات التي لا تحمل تاريخًا موثوقًا مستبعدة من أرصدة الفترة. لا يوجد في البيانات الحالية سجل مستقل لتحويلات الفروع؛ لذلك يعرض التقرير الفرع الحالي المسجل وليس الفرع التاريخي.</span>'
      : '<i class="fa-solid fa-shield-halved"></i><span>الجرد للقراءة والمراجعة فقط؛ لا يغيّر أرصدة المخزون أو القيود المالية أو بيانات العملاء تلقائيًا.</span>';
  },

  async setSection(section) {
    if (!this.currentReport?.tables?.[section]) return;
    this.activeSection = section;
    this.currentPage = 1;
    this._searchGeneration += 1;
    document.querySelectorAll('[data-inventory-section]').forEach(button => button.classList.toggle('active', button.dataset.inventorySection === section));
    if (!this._builtSections.has(section)) {
      const host = document.getElementById('inventory-audit-table');
      if (host) host.innerHTML = '<div class="inventory-audit-empty">جارٍ تحميل هذا القسم فقط…</div>';
      try { await this.ensureSection(section); }
      catch (error) { if (error?.name !== 'AbortError') console.warn('Inventory audit section failed:', error); return; }
    }
    this._renderCurrentSection();
  },

  async ensureSection(section) {
    if (this._builtSections.has(section)) return true;
    if (!this._sourceSnapshot || !this.currentReport) throw new Error('بيانات الجرد لم تعد متاحة؛ أعد تحديث الجرد.');
    if (this._sectionBuilds.has(section)) return this._sectionBuilds.get(section);
    const generation = this._renderGeneration;
    const task = this._buildReport(this._sourceSnapshot, generation, section).then(partial => {
      if (generation !== this._renderGeneration || !this.currentReport) return false;
      this.currentReport.tables[section] = partial.tables[section];
      this._builtSections.add(section);
      return true;
    }).finally(() => this._sectionBuilds.delete(section));
    this._sectionBuilds.set(section, task);
    return task;
  },

  async ensureAllSections() {
    if (!this.currentReport) throw new Error('أنشئ الجرد أولاً.');
    if (this._builtSections.size === Object.keys(this.currentReport.tables || {}).length) return true;
    if (!this._sourceSnapshot) throw new Error('مصدر بيانات الجرد غير متاح؛ أعد تحديث الجرد.');
    const generation = this._renderGeneration;
    const complete = await this._buildReport(this._sourceSnapshot, generation, null);
    if (generation !== this._renderGeneration || !this.currentReport) throw new Error('تم إيقاف تجهيز التصدير بسبب مغادرة صفحة الجرد.');
    this.currentReport = complete;
    this._builtSections = new Set(Object.keys(complete.tables));
    return true;
  },
  setDateRange() {
    const from=document.getElementById('inventory-audit-date-from')?.value||'';
    const to=document.getElementById('inventory-audit-date-to')?.value||'';
    if(from&&to&&from>to){alert('تاريخ البداية يجب أن يكون قبل تاريخ النهاية.');const fromInput=document.getElementById('inventory-audit-date-from');const toInput=document.getElementById('inventory-audit-date-to');if(fromInput)fromInput.value=this.dateFrom;if(toInput)toInput.value=this.dateTo;return;}
    this.dateFrom=from; this.dateTo=to; this.invalidateCache(); if(this._busy)this._generateQueued=true; else this.generate(true).catch(error=>console.error(error));
  },
  setBranch(value) {
    this._renderGeneration += 1;
    this._searchGeneration += 1;
    this.branchFilter = value || 'all';
    this.currentReport = null;
    this.currentPage = 1;
    if (this._busy) this._generateQueued = true;
    else this.generate(true).catch(() => {});
  },
  setSearch(value) {
    this.searchTerm = String(value || '').trim().toLocaleLowerCase('ar');
    this.currentPage = 1;
    this._searchGeneration += 1;
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => this._renderCurrentSection(), 140);
  },
  goToPage(page) {
    this.currentPage = Math.max(1, Number(page) || 1);
    this._renderCurrentSection();
  },
  invalidateCache() {
    this._renderGeneration += 1;
    this._searchGeneration += 1;
    this.currentReport = null;
    this._sourceSnapshot = null;
    this._builtSections.clear();
    this._sectionBuilds.clear();
    this.currentPage = 1;
    this._searchIndexes = new WeakMap();
  },
  onLeave() {
    // Release the table DOM before navigating to another feature. The report data
    // remains cached in memory so returning to this page is immediate.
    clearTimeout(this._searchTimer);
    this._searchTimer = null;
    this._searchGeneration += 1;
    this._generateQueued = false;
    const host = document.getElementById('inventory-audit-table');
    if (host) host.innerHTML = '<div class="inventory-audit-empty">سيتم تجهيز بيانات الجرد عند العودة إلى الصفحة.</div>';
    // Drop the transformed report and its search indexes when the user leaves.
    // This prevents a large audit dataset from occupying memory used by other pages.
    this.currentReport = null;
    this._sourceSnapshot = null;
    this._builtSections.clear();
    this._sectionBuilds.clear();
    this._searchIndexes = new WeakMap();
    this._generateQueued = false;
    this._renderGeneration += 1;
  },

  _renderCurrentSection() {
    const report = this.currentReport, host = document.getElementById('inventory-audit-table');
    if (!report || !host) return;
    const table = report.tables[this.activeSection] || report.tables.units;
    if (this.searchTerm) {
      const searchGeneration = ++this._searchGeneration;
      const renderGeneration = this._renderGeneration;
      host.querySelector('.inventory-audit-table-heading + .table-responsive')?.setAttribute('aria-busy', 'true');
      this._renderSearchResults(table, searchGeneration, renderGeneration).catch(error => {
        if (error?.name !== 'AbortError') console.warn('Inventory audit search failed:', error);
      });
      return;
    }
    this._renderRows(table, table.rows);
  },
  async _renderSearchResults(table, searchGeneration, renderGeneration) {
    const term = this.searchTerm;
    let index = this._searchIndexes.get(table);
    if (!index || index.length !== table.rows.length) {
      index = await this._mapInChunks(table.rows, row => table.columns.map(column => String(row[column] ?? '')).join(' ').toLocaleLowerCase('ar'), renderGeneration, 500, () => searchGeneration === this._searchGeneration && term === this.searchTerm);
      if (searchGeneration !== this._searchGeneration || renderGeneration !== this._renderGeneration || term !== this.searchTerm) return;
      this._searchIndexes.set(table, index);
    }
    const rows = await this._filterInChunks(table.rows, (row, rowIndex) => index[rowIndex].includes(term), renderGeneration, 700, () => searchGeneration === this._searchGeneration && term === this.searchTerm);
    if (searchGeneration !== this._searchGeneration || renderGeneration !== this._renderGeneration || term !== this.searchTerm) return;
    this._renderRows(table, rows);
  },
  _renderRows(table, rows) {
    const host = document.getElementById('inventory-audit-table');
    if (!host) return;
    const pageCount = Math.max(1, Math.ceil(rows.length / this.pageSize));
    this.currentPage = Math.min(Math.max(1, this.currentPage), pageCount);
    const start = (this.currentPage - 1) * this.pageSize;
    const visibleRows = rows.slice(start, start + this.pageSize);
    const head = table.columns.map(column => `<th>${this._escape(column)}</th>`).join('');
    const body = visibleRows.length
      ? visibleRows.map(row => `<tr>${table.columns.map(column => `<td>${this._escape(row[column] ?? '')}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${table.columns.length}" class="inventory-audit-empty">لا توجد سجلات مطابقة.</td></tr>`;
    const from = rows.length ? start + 1 : 0;
    const to = Math.min(start + visibleRows.length, rows.length);
    const pagination = pageCount > 1 ? `
      <nav class="inventory-audit-pagination" aria-label="صفحات بيانات الجرد">
        <button type="button" ${this.currentPage <= 1 ? 'disabled' : ''} onclick="App.InventoryAudit.goToPage(${this.currentPage - 1})">السابق</button>
        <span>صفحة ${this.currentPage.toLocaleString('ar-EG')} من ${pageCount.toLocaleString('ar-EG')} — عرض ${from.toLocaleString('ar-EG')} إلى ${to.toLocaleString('ar-EG')} من ${rows.length.toLocaleString('ar-EG')}</span>
        <button type="button" ${this.currentPage >= pageCount ? 'disabled' : ''} onclick="App.InventoryAudit.goToPage(${this.currentPage + 1})">التالي</button>
      </nav>` : `<div class="inventory-audit-pagination"><span>عرض ${rows.length.toLocaleString('ar-EG')} سجل</span></div>`;
    host.innerHTML = `<div class="inventory-audit-table-heading"><h3>${this._escape(table.title)}</h3><span>إجمالي السجلات: ${rows.length.toLocaleString('ar-EG')}</span></div><div class="table-responsive"><table class="data-table inventory-audit-data"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${pagination}`;
  },

  _allReportTables() {
    return Object.entries(this.currentReport.tables).map(([key,table])=>({key,...table}));
  },
  _summaryRows() {
    const s=this.currentReport.summary;
    return [
      {'المؤشر':'تاريخ إعداد التقرير','القيمة':this.currentReport.createdAt},
      {'المؤشر':'الفرع المحدد','القيمة':this.currentReport.branchFilter==='all'?'كل الفروع':this.currentReport.branchFilter},
      {'المؤشر':'فترة الجرد','القيمة':`${this.currentReport.dateFrom||'بداية البيانات'} إلى ${this.currentReport.dateTo||'حتى اليوم'}`},
      ...(this.dateFrom || this.dateTo ? [{'المؤشر':'رصيد أول المدة','القيمة':this.currentReport.summary.openingStock},{'المؤشر':'الوارد خلال الفترة','القيمة':this.currentReport.summary.receivedDuring},{'المؤشر':'المباع خلال الفترة','القيمة':this.currentReport.summary.soldDuring},{'المؤشر':'رصيد نهاية الفترة','القيمة':this.currentReport.summary.closingStock}] : []),
      {'المؤشر':'عدد المنتجات والموديلات','القيمة':s.products},{'المؤشر':'إجمالي الوحدات','القيمة':s.units},
      {'المؤشر':'الوحدات المتاحة','القيمة':s.available},{'المؤشر':'الوحدات المباعة','القيمة':s.sold},
      {'المؤشر':'تكلفة المخزون المتاح','القيمة':s.stockCost},{'المؤشر':'إجمالي المبيعات','القيمة':s.salesValue},
      {'المؤشر':'عدد العملاء','القيمة':s.customers},{'المؤشر':'عدد الموردين','القيمة':s.suppliers},
      {'المؤشر':'مديونية العملاء','القيمة':s.customerReceivables},{'المؤشر':'مستحقات الموردين','القيمة':s.supplierOutstanding},
      {'المؤشر':'إجمالي المقبوضات','القيمة':s.receipts},{'المؤشر':'إجمالي المصروفات','القيمة':s.payments},{'المؤشر':'صافي حركة الخزينة','القيمة':s.treasuryNet}
    ];
  },
  async exportExcel() {
    if (!this.currentReport) { alert('أنشئ الجرد أولاً.'); return; }
    if (!window.XLSX?.utils) { alert('مكتبة تصدير Excel غير جاهزة. أعد تحميل الصفحة.'); return; }
    try { await this.ensureAllSections(); }
    catch (error) { alert('تعذر تجهيز بيانات الجرد للتصدير: ' + (error?.message || error)); return; }
    const wb = XLSX.utils.book_new();
    wb.Workbook = wb.Workbook || {};
    wb.Workbook.Views = [{ RTL: true }];
    const addSheet=(name,title,rows,columns)=>{
      const keys=columns || (rows.length?Object.keys(rows[0]):[]);
      const lastCol=Math.max(0,keys.length-1);
      const matrix=[[this.currentReport.showroom],[title],[`تاريخ إعداد التقرير: ${this.currentReport.createdAt} — النطاق: ${this.currentReport.branchFilter==='all'?'كل الفروع':this.currentReport.branchFilter} — الفترة: ${this.currentReport.dateFrom||'بداية البيانات'} إلى ${this.currentReport.dateTo||'حتى اليوم'}`],[],keys,...rows.map(row=>keys.map(key=>row[key] ?? ''))];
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
      </style></head><body><header><h1>${this._escape(report.showroom)}</h1><h2 style="border:0;padding:0;margin:0">${this._escape(report.title)}</h2><p>تاريخ ووقت الجرد: ${this._escape(report.createdAt)} — النطاق: ${this._escape(report.branchFilter==='all'?'كل الفروع':report.branchFilter)} — الفترة: ${this._escape(report.dateFrom||'بداية البيانات')} إلى ${this._escape(report.dateTo||'حتى اليوم')}</p></header>
      <h2>الملخص العام</h2><div class="summary-grid"><table><tbody>${summary}</tbody></table><table><thead><tr><th>قسم البيانات</th><th>عدد السجلات</th></tr></thead><tbody>${counts}</tbody></table></div>
      <p class="report-note">${this._escape(report.note)}</p>${tables}<footer>معرض البكري — تقرير مُنشأ آلياً من Bakry ERP</footer><script>window.addEventListener('load',()=>{document.title='تقرير الجرد الشامل - معرض البكري'});</script></body></html>`;
  },
  async _reportHtmlAsync() {
    const report = this.currentReport;
    if (!report) throw new Error('لا توجد بيانات جرد للتصدير.');
    const summary = this._summaryRows().map(row => `<tr><th>${this._escape(row['المؤشر'])}</th><td>${this._escape(row['القيمة'])}</td></tr>`).join('');
    const sections = [];
    const yieldToUI = () => new Promise(resolve => setTimeout(resolve, 0));
    for (const table of this._allReportTables()) {
      const head = table.columns.map(column => `<th>${this._escape(column)}</th>`).join('');
      const chunks = [];
      const chunkSize = 300;
      if (!table.rows.length) chunks.push(`<tr><td colspan="${table.columns.length}">لا توجد سجلات.</td></tr>`);
      for (let offset = 0; offset < table.rows.length; offset += chunkSize) {
        const slice = table.rows.slice(offset, offset + chunkSize);
        chunks.push(slice.map(row => `<tr>${table.columns.map(column => `<td>${this._escape(row[column] ?? '')}</td>`).join('')}</tr>`).join(''));
        await yieldToUI();
      }
      sections.push(`<section class="report-section"><h2>${this._escape(table.title)}</h2><p class="table-count">عدد السجلات: ${table.rows.length.toLocaleString('ar-EG')}</p><table><thead><tr>${head}</tr></thead><tbody>${chunks.join('')}</tbody></table></section>`);
    }
    const counts = Object.entries(report.recordCounts).map(([key,value]) => `<tr><td>${this._escape(key)}</td><td>${value.toLocaleString('ar-EG')}</td></tr>`).join('');
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${this._escape(report.title)}</title><style>
      @page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;color:#172033;direction:rtl;margin:0;font-size:10pt;line-height:1.7}
      header{border-top:5px solid #d8b65a;border-bottom:1px solid #d9e1ea;padding:14px 4px;margin-bottom:18px}h1{font-size:22pt;margin:0 0 5px;color:#14243a}header p{margin:0;color:#526176}h2{font-size:15pt;color:#19365b;margin:16px 0 5px;border-right:4px solid #d8b65a;padding-right:9px}
      table{width:100%;border-collapse:collapse;margin:8px 0 18px;table-layout:auto}th,td{border:1px solid #d7e0ea;padding:6px 7px;text-align:right;vertical-align:top;overflow-wrap:anywhere}thead th{background:#eaf0f7;color:#172033;font-weight:700}tbody tr:nth-child(even){background:#f7f9fc}.table-count{color:#63738a;margin:0 0 4px}.report-note{padding:10px;border:1px solid #d8e1eb;border-radius:7px;background:#f8fafc;margin:14px 0}.report-section{page-break-inside:auto}.report-section table tr{page-break-inside:avoid}
      @media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
      </style></head><body><header><h1>${this._escape(report.showroom)}</h1><h2 style="border:0;padding:0;margin:0">${this._escape(report.title)}</h2><p>تاريخ ووقت الجرد: ${this._escape(report.createdAt)} — النطاق: ${this._escape(report.branchFilter==='all'?'كل الفروع':report.branchFilter)} — الفترة: ${this._escape(report.dateFrom||'بداية البيانات')} إلى ${this._escape(report.dateTo||'حتى اليوم')}</p></header>
      <h2>الملخص العام</h2><div class="summary-grid"><table><tbody>${summary}</tbody></table><table><thead><tr><th>قسم البيانات</th><th>عدد السجلات</th></tr></thead><tbody>${counts}</tbody></table></div><p class="report-note">${this._escape(report.note)}</p>${sections.join('')}<footer>معرض البكري — تقرير مُنشأ آلياً من Bakry ERP</footer></body></html>`;
  },

  async exportWord() {
    if (!this.currentReport) { alert('أنشئ الجرد أولاً.'); return; }
    try {
      await this.ensureAllSections();
      const html = await this._reportHtmlAsync();
      const filename=`تقرير_الجرد_الشامل_معرض_البكري_${new Date().toISOString().slice(0,10)}.doc`;
      if(window.BakryDocumentExport?.downloadWord)window.BakryDocumentExport.downloadWord({html,filename,orientation:'landscape'});
      else this._download(new Blob(['\ufeff',html],{type:'application/msword;charset=utf-8'}),filename);
    } catch (error) { alert('تعذر تجهيز ملف Word: ' + (error?.message || error)); }
  },
  async exportPdf() {
    if (!this.currentReport) { alert('أنشئ الجرد أولاً.'); return; }
    if (!window.BakryInventoryAuditPDF?.download) {
      alert('مكوّن تنزيل PDF غير جاهز. حدّث الصفحة مرة واحدة ثم حاول مجدداً.');
      return;
    }
    const status = document.getElementById('inventory-audit-status');
    const button = document.querySelector('[data-inventory-export="pdf"], #inventory-audit-export-pdf');
    const oldText = button?.textContent;
    if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    try {
      if (status) status.textContent = 'جارٍ تجهيز أقسام التقرير المطلوبة للتصدير…';
      await this.ensureAllSections();
      if (status) status.textContent = 'جارٍ إنشاء ملف PDF عربي للتنزيل مباشرة…';
      const result = await window.BakryInventoryAuditPDF.download(this.currentReport, status);
      if (status) status.textContent = `تم تنزيل تقرير PDF بنجاح — ${result.pages.toLocaleString('ar-EG')} صفحة.`;
    } catch (error) {
      console.error('Inventory PDF download failed:', error);
      if (status) status.textContent = 'تعذر تنزيل تقرير PDF: ' + (error?.message || error);
      alert('تعذر إنشاء ملف PDF: ' + (error?.message || error));
    } finally {
      if (button) { button.disabled = false; button.removeAttribute('aria-busy'); if (oldText) button.textContent = oldText; }
    }
  }
};
