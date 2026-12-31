/* Bakry ERP V9.4.21 R6.5 HF65 — Accounting business module. Load after js/app.js. */
function accountingTransactionTimestamp(row) {
    const candidates = [row?.date, row?.occurredAt, row?.createdAt, row?.timestamp];
    for (const rawValue of candidates) {
        if (rawValue === null || rawValue === undefined || rawValue === '') continue;
        const raw = String(rawValue).trim();
        let match = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
        if (match) return new Date(Number(match[1]), Number(match[2])-1, Number(match[3]), Number(match[4]||0), Number(match[5]||0), Number(match[6]||0)).getTime();
        match = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
        if (match) return new Date(Number(match[3]), Number(match[2])-1, Number(match[1]), Number(match[4]||0), Number(match[5]||0), Number(match[6]||0)).getTime();
        const parsed = Date.parse(raw);
        if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
}

App.Accounting = {
        _transactionTimestamp: accountingTransactionTimestamp,
        currentPage: 1,
        pageSize: 10,
        totalPages: 1,
        activeSubTab: 'transactions',

        prevPage: function() {
            if (this.activeSubTab === 'transactions') {
                if (this.currentPage > 1) {
                    this.currentPage--;
                    this.renderTransactions(true);
                }
            }
        },
        nextPage: function() {
            if (this.activeSubTab === 'transactions') {
                if (this.currentPage < this.totalPages) {
                    this.currentPage++;
                    this.renderTransactions(true);
                }
            }
        },

        render: async function() {
            await this.updateSafeMetrics();
            this.switchSubTab(this.activeSubTab);
        },

        updateSafeMetrics: async function() {
            const [txs, purchases, supplierDues] = await Promise.all([
                App.PageData?.get ? App.PageData.get('transactions') : MotoDB.getAll('transactions'),
                App.PageData?.get ? App.PageData.get('purchases') : MotoDB.getAll('purchases'),
                App.PageData?.get ? App.PageData.get('supplier_dues') : MotoDB.getAll('supplier_dues')
            ]);
            const metrics = window.BakryLiveMetrics?.calculateTreasury
                ? window.BakryLiveMetrics.calculateTreasury(txs, purchases, supplierDues)
                : (() => {
                    let income = 0, outflow = 0, operatingOutflow = 0, reversals = 0, reversalCount = 0;
                    const reversalCategories = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة']);
                    txs.forEach(tx => {
                        const amount = Math.max(0, Number(tx.amount) || 0);
                        const type = String(tx.type || tx.transactionType || '');
                        if (type === 'قبض') {
                            income += amount;
                            if (String(tx.category || '') === 'عكس سداد مورد') { reversals += amount; reversalCount += 1; }
                        } else if (type === 'صرف') {
                            outflow += amount;
                            if (reversalCategories.has(String(tx.category || ''))) { reversals += amount; reversalCount += 1; }
                            else operatingOutflow += Math.max(0, amount - Math.min(amount, Math.max(0, Number(tx.reversedAmount) || 0)));
                        }
                    });
                    return { safeBalance: income - outflow, income, cashOutflow: outflow, operatingOutflow, reversals, reversalCount, netMovement: income - outflow, transactionCount: txs.length };
                })();
            const money = value => window.BakryLiveMetrics?.formatMoney
                ? window.BakryLiveMetrics.formatMoney(value)
                : Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج.م';
            const nodes = {
                balance: document.getElementById('acc-safe-balance'),
                count: document.getElementById('acc-safe-transactions-count'),
                income: document.getElementById('acc-total-income'),
                incomeNote: document.getElementById('acc-total-income-note'),
                expense: document.getElementById('acc-total-expense'),
                expenseNote: document.getElementById('acc-total-expense-note'),
                reversals: document.getElementById('acc-total-reversals'),
                reversalsNote: document.getElementById('acc-total-reversals-note'),
                net: document.getElementById('acc-net-profit'),
                netNote: document.getElementById('acc-net-note')
            };
            if (nodes.balance) nodes.balance.textContent = money(metrics.safeBalance);
            if (nodes.count) nodes.count.textContent = `${Number(metrics.transactionCount || 0).toLocaleString('ar-EG')} عمليات مسجلة بالخزينة`;
            if (nodes.income) nodes.income.textContent = money(metrics.safeBalance);
            if (nodes.incomeNote) nodes.incomeNote.textContent = 'إجمالي الإيرادات المعروض مطابق لرصيد صندوق المعرض / الخزينة الرئيسية.';
            if (nodes.expense) nodes.expense.textContent = money(metrics.actualExpenseAndPurchases ?? metrics.operatingOutflow);
            if (nodes.expenseNote) nodes.expenseNote.textContent = 'يشمل المصروفات التشغيلية وصافي فواتير الشراء والمدفوعات المستقلة للموردين، دون تكرار دفعات فواتير الشراء.';
            if (nodes.reversals) nodes.reversals.textContent = money(metrics.reversals);
            if (nodes.reversalsNote) nodes.reversalsNote.textContent = `${Number(metrics.reversalCount || 0).toLocaleString('ar-EG')} حركة/تسوية منذ 25/12/2026 — تشمل تسويات الموردين غير النقدية؛ هذه التسويات لا تغير رصيد الخزنة. الحركات الأقدم محفوظة ضمن الصرف التاريخي.`;
            if (nodes.net) nodes.net.textContent = money(metrics.safeBalance);
            if (nodes.netNote) nodes.netNote.textContent = 'صافي حركات الخزينة مطابق لرصيد صندوق المعرض / الخزينة الرئيسية.';
            this._expenseMetrics = { ...metrics };
            return metrics;
        },

        showExpenseBreakdown: async function() {
            try {
                const txs = await MotoDB.getAll('transactions');
                const classify = tx => App.FinancialLedgerTools?.classifyExpense?.(tx) || window.BakryLiveMetrics?.isOperatingExpense?.(tx) || false;
                const rows = txs.filter(classify);
                const groups = new Map();
                let gross = 0, reversed = 0;
                for (const tx of rows) {
                    const category = String(tx.category || '').trim() || 'مصروف قديم غير محدد';
                    const amount = Math.max(0, Number(tx.amount) || 0);
                    const returned = Math.min(amount, Math.max(0, Number(tx.reversedAmount) || 0));
                    const group = groups.get(category) || { category, count: 0, total: 0, returned: 0 };
                    group.count++; group.total += amount; group.returned += returned;
                    groups.set(category, group); gross += amount; reversed += returned;
                }
                const fmt = value => Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج.م';
                const lines = [...groups.values()].sort((a,b) => b.total-a.total).map(item =>
                    `${item.category}: ${item.count.toLocaleString('ar-EG')} حركة — ${fmt(item.total)} — المعاد ${fmt(item.returned)} — الصافي ${fmt(item.total-item.returned)}`
                );
                const message = [
                    `عدد المصروفات فقط: ${rows.length.toLocaleString('ar-EG')}`,
                    `إجمالي المصروفات: ${fmt(gross)}`,
                    `المبالغ المعادة فعليًا للخزينة: ${fmt(reversed)}`,
                    `صافي المصروفات: ${fmt(gross-reversed)}`,
                    '', 'التفصيل حسب التصنيف:', ...(lines.length ? lines : ['لا توجد مصروفات تشغيلية مستقلة مسجلة في SQLite الحالية.']),
                    '', 'تم استبعاد ردود العملاء وعكوسات الأقساط ومرتجعات المبيعات والمشتريات وسداد الموردين؛ لأنها ليست مصروفات تشغيلية.'
                ].join('\n');
                await BakryDialogs.alert(message);
            } catch (error) {
                alert(`تعذر استخراج سجل المصروفات: ${error?.message || error}`);
            }
        },

        switchSubTab: function(subTabId) {
            this.activeSubTab = subTabId;
            
            document.querySelectorAll('#accounting-page .sub-tab').forEach(btn => {
                btn.classList.remove('active');
                const btnSubtab = btn.getAttribute('data-subtab');
                if (btnSubtab === `acc-${subTabId}` || btnSubtab === subTabId) {
                    btn.classList.add('active');
                }
            });

            document.querySelectorAll('#accounting-page .subtab-content').forEach(div => div.classList.remove('active'));
            const subtabDiv = document.getElementById(`${subTabId}-subtab`) || document.getElementById(`acc-${subTabId}-subtab`);
            if (subtabDiv) subtabDiv.classList.add('active');

            if (subTabId === 'transactions') {
                this.renderTransactions();
            } else if (subTabId === 'supplier-dues') {
                this.renderSupplierDues();
            } else if (subTabId === 'treasury-audit') {
                App.TreasuryReconciliation?.render();
            }
        },

        renderTransactions: async function(keepPage = false) {
            if (!keepPage) this.currentPage = 1;
            
            const txs = await MotoDB.getAll('transactions');
            const tableBody = document.getElementById('accounting-transactions-body');
            tableBody.innerHTML = '';

            const sortedTxs = [...txs].sort((a,b) => accountingTransactionTimestamp(b)-accountingTransactionTimestamp(a) || Number(b.id||0)-Number(a.id||0));

            const totalMatches = sortedTxs.length;
            const totalPages = Math.ceil(totalMatches / this.pageSize) || 1;
            this.totalPages = totalPages;
            if (this.currentPage > totalPages) this.currentPage = totalPages;
            
            const start = (this.currentPage - 1) * this.pageSize;
            const end = start + this.pageSize;
            const pageItems = sortedTxs.slice(start, end);

            if (pageItems.length === 0) {
                tableBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">لا يوجد حركات قيود مسجلة في الخزينة بعد.</td></tr>`;
                document.getElementById('acc-pagination-info').textContent = 'عرض 0 من 0 حركة';
                document.getElementById('acc-btn-prev').disabled = true;
                document.getElementById('acc-btn-next').disabled = true;
                return;
            }

            pageItems.forEach(t => {
                const tr = document.createElement('tr');
                const badgeColor = t.type === 'قبض' ? 'success' : 'danger';
                
                tr.innerHTML = `
                    <td><strong>${t.code}</strong></td>
                    <td>${window.BakryDateFields?.formatDate(t.date) || t.date}</td>
                    <td><span class="badge-status ${badgeColor}">${t.type}</span></td>
                    <td><strong>${t.category}</strong></td>
                    <td class="font-bold text-${t.type === 'قبض' ? 'emerald' : 'crimson'}">${t.amount.toLocaleString('ar-EG')} ج.م</td>
                    <td><span class="text-xs text-secondary">${t.description}</span></td>
                    <td><span class="text-muted text-xs">${t.user}</span></td>
                    <td class="actions-col">
                        <div class="action-buttons">
                            <button class="btn btn-secondary btn-icon-only btn-edit-row allow-acc-edit" onclick="App.Accounting.openEditTransactionModal(${t.id})" title="تعديل السند">
                                <i class="fa-solid fa-edit text-orange"></i>
                            </button>
                            <button class="btn btn-danger btn-icon-only btn-delete-row allow-acc-delete" onclick="App.Accounting.deleteTransaction(${t.id})" title="حذف السند">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </div>
                    </td>
                `;
                tableBody.appendChild(tr);
            });

            document.getElementById('acc-pagination-info').textContent = `عرض ${start + 1}-${Math.min(end, totalMatches)} من ${totalMatches} حركة`;
            document.getElementById('acc-btn-prev').disabled = (this.currentPage === 1);
            document.getElementById('acc-btn-next').disabled = (this.currentPage === totalPages);
        },

        openTransactionModal: function() {
            document.getElementById('trans-id').value = '';
            document.getElementById('transaction-form').reset();
            this.onTransTypeChange('قبض');
            document.getElementById('trans-modal-title').textContent = "تسجيل مستند مالي (قبض / صرف من الخزينة)";
            // تعيين تاريخ اليوم كقيمة افتراضية
            const today = new Date();
            const yyyy = today.getFullYear();
            const mm = String(today.getMonth() + 1).padStart(2, '0');
            const dd = String(today.getDate()).padStart(2, '0');
            document.getElementById('trans-date').value = `${yyyy}-${mm}-${dd}`;
            document.getElementById('transaction-modal').classList.remove('hidden');
        },

        closeTransactionModal: function() {
            document.getElementById('transaction-modal').classList.add('hidden');
        },

        onTransTypeChange: function(type) {
            const catSelect = document.getElementById('trans-category');
            catSelect.innerHTML = '';

            if (type === 'قبض') {
                catSelect.innerHTML = `
                    <option value="رأس مال إضافي">رأس مال إضافي (حقن نقدي)</option>
                    <option value="مبيعات كاش">إيراد مبيعات كاش</option>
                    <option value="مقدم قسط">إيراد مقدم قسط</option>
                    <option value="قسط شهري">إيراد قسط شهري</option>
                    <option value="إيرادات أخرى">إيرادات أخرى متنوعة</option>
                `;
            } else {
                catSelect.innerHTML = `
                    <option value="شراء بضاعة">شراء بضاعة (دراجات وشاسيهات)</option>
                    <option value="مصاريف تشغيلية">مصاريف تشغيلية (إيجار، كهرباء...)</option>
                    <option value="رواتب وأجور">رواتب وأجور موظفين</option>
                    <option value="خدمات وصيانة">مصاريف صيانة وخدمات شحن</option>
                    <option value="مصاريف أخرى">مصاريف أخرى متنوعة</option>
                `;
            }
            this.onTransCategoryChange(catSelect.value);
        },

        onTransCategoryChange: function(category) {
            const group = document.getElementById('expense-destination-group');
            const input = document.getElementById('trans-expense-destination');
            const isExpense = document.getElementById('trans-type')?.value === 'صرف' && ['مصاريف تشغيلية','رواتب وأجور','خدمات وصيانة','مصاريف أخرى'].includes(String(category || ''));
            if (group) group.hidden = !isExpense;
            if (input) { input.required = isExpense; if (!isExpense) input.value = ''; }
        },

        saveTransaction: async function(e) {
            e.preventDefault();

            const transIdVal = document.getElementById('trans-id').value;
            if (App.isDemoMode && !transIdVal) {
                const txs = await MotoDB.getAll('transactions');
                if (txs.length >= 3) {
                    alert("عذراً، هذه نسخة تجريبية محدودة بـ 3 معاملات مالية فقط. لتفعيل النسخة الكاملة يرجى التواصل مع Hossam Hamaki.");
                    return;
                }
            }
            const type = document.getElementById('trans-type').value;
            const category = document.getElementById('trans-category').value;
            const amount = Number(document.getElementById('trans-amount').value);
            const description = document.getElementById('trans-description').value.trim();
            const expenseDestination = document.getElementById('trans-expense-destination')?.value.trim() || '';
            const isOperatingExpense = type === 'صرف' && ['مصاريف تشغيلية','رواتب وأجور','خدمات وصيانة','مصاريف أخرى'].includes(category);
            const manualDate = document.getElementById('trans-date').value;
            if (isOperatingExpense && !expenseDestination) { alert('حدد الجهة أو المكان أو المستفيد من المصروف حتى يظهر بوضوح في سجل المصروفات.'); return; }

            if (!manualDate) {
                alert("يرجى تحديد تاريخ السند المالي.");
                return;
            }

            if (amount < 0) {
                alert("يجب كتابة مبلغ مالي صحيح.");
                return;
            }

            if (currentRole !== 'admin' && currentRole !== 'accounting') {
                alert("خطأ: غير مسموح بإجراء العمليات المالية إلا للمدير العام أو المحاسب فقط.");
                return;
            }

            const now = new Date();
            const timeStr = String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
            const dateStr = manualDate + ' ' + timeStr;

            try {
                if (transIdVal) {
                    const txId = Number(transIdVal);
                    const txObj = await MotoDB.getById('transactions', txId);
                    if (txObj) {
                        txObj.type = type;
                        txObj.category = category;
                        txObj.amount = amount;
                        txObj.description = description;
                        txObj.expenseDestination = isOperatingExpense ? expenseDestination : '';
                        txObj.date = dateStr;
                        await MotoDB.update('transactions', txObj);
                        
                        App.logActivity("تعديل حركة خزينة", `تعديل حركة الخزينة رقم (${txObj.code}) لتصبح بقيمة (${amount.toLocaleString('ar-EG')} ج.م) تحت تصنيف (${category})`);
                    }
                } else {
                    const txCode = await MotoDB.generateNextTxCode();
                    const txObj = {
                        code: txCode,
                        date: dateStr,
                        type,
                        category,
                        amount,
                        description,
                        user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات',
                        paymentMethod: document.getElementById('trans-payment-method').value || 'نقدي',
                        expenseDestination: isOperatingExpense ? expenseDestination : ''
                    };
                    await MotoDB.add('transactions', txObj);

                    App.logActivity("حركة خزينة يدوية", `تسجيل حركة (${type}) بقيمة (${amount.toLocaleString('ar-EG')} ج.م) تحت تصنيف (${category}) - البيان: ${description}`);
                }
                
                await App.saveAutoBackup();
                App.showDesktopToast?.(transIdVal ? 'تم تعديل حركة الخزينة' : 'تم تسجيل حركة خزينة', `${type} — ${amount.toLocaleString('ar-EG')} ج.م`, { kind: 'success', category: 'treasury' });
                this.closeTransactionModal();
                this.render();
            } catch (err) {
                alert(err);
            }
        },

        openEditTransactionModal: async function(id) {
            const tx = await MotoDB.getById('transactions', id);
            if (!tx) return;
            const protectedFinancialLink = ['expense_reversal','purchase_return_cash_refund'].includes(String(tx.sourceKind || '')) || Number(tx.reversalOfTransactionId || 0) > 0;
            if (protectedFinancialLink || (App.FinancialLedgerTools?.classifyExpense?.(tx) && Number(tx.reversedAmount || 0) > 0)) {
                await BakryDialogs.alert('هذا السند مرتبط بإلغاء مصروف أو مرتجع مشتريات موثق، أو سبق عكس جزء من المصروف؛ لا يمكن تعديله منفردًا حتى لا يختل رصيد الخزينة وسجل التدقيق.');
                return;
            }

            if (currentRole !== 'admin' && currentRole !== 'accounting') {
                alert("خطأ: غير مسموح بتعديل السندات إلا للمدير العام أو المحاسب فقط.");
                return;
            }

            document.getElementById('trans-id').value = tx.id;
            document.getElementById('trans-type').value = tx.type;
            this.onTransTypeChange(tx.type);
            document.getElementById('trans-category').value = tx.category;
            document.getElementById('trans-expense-destination').value = tx.expenseDestination || '';
            this.onTransCategoryChange(tx.category);
            document.getElementById('trans-amount').value = tx.amount;
            document.getElementById('trans-description').value = tx.description;

            // تعبئة حقل التاريخ من بيانات السند المسجل
            if (tx.date) {
                // التاريخ مخزن بصيغة "YYYY-MM-DD HH:MM" أو "YYYY-MM-DD"
                document.getElementById('trans-date').value = tx.date.substring(0, 10);
            } else {
                const today = new Date();
                const yyyy = today.getFullYear();
                const mm = String(today.getMonth() + 1).padStart(2, '0');
                const dd = String(today.getDate()).padStart(2, '0');
                document.getElementById('trans-date').value = `${yyyy}-${mm}-${dd}`;
            }

            document.getElementById('trans-modal-title').textContent = `تعديل المستند المالي (${tx.code})`;
            document.getElementById('transaction-modal').classList.remove('hidden');
        },

        reverseSupplierPaymentVoucher: async function(transactionId, adminPassword) {
            if (currentRole !== 'admin' && currentRole !== 'accounting') {
                await BakryDialogs.alert('غير مسموح بعكس سند سداد المورد.');
                return false;
            }
            if (!App.Auth?.checkPasswordMatch?.('admin', adminPassword)) {
                await BakryDialogs.alert('كلمة مرور المدير غير صحيحة. لم يتم تغيير أي بيانات.');
                return false;
            }
            let committed = false;
            let result = null;
            try {
                const previewTx = await MotoDB.getById('transactions', transactionId);
                if (!previewTx || String(previewTx.category || '') !== 'شراء بضاعة' ||
                    String(previewTx.type || previewTx.transactionType || '') !== 'صرف' ||
                    !/سداد دفعة مالية للمورد/.test(String(previewTx.description || ''))) {
                    throw new Error('هذا السند ليس دفعة مورد موثقة من شاشة مستحقات الموردين.');
                }
                const previewDueId = Number(previewTx.supplierDueId || previewTx.supplier_due_id || previewTx.refId || previewTx.ref_id);
                const previewDue = await MotoDB.getById('supplier_dues', previewDueId);
                if (!previewDue || Number(previewDue.id) !== previewDueId) {
                    throw new Error('تعذر مطابقة السند مع سجل مديونية المورد.');
                }
                const previewPurchaseId = Number(previewDue.purchaseId || previewDue.purchase_id || 0);
                const previewPurchase = previewPurchaseId > 0
                    ? await MotoDB.getById('purchases', previewPurchaseId)
                    : null;
                if (previewPurchaseId > 0 && !previewPurchase) {
                    throw new Error('مديونية المورد مرتبطة بفاتورة شراء غير موجودة؛ أوقفنا العكس لحماية المخزون والحسابات.');
                }
                if (previewPurchase) {
                    const purchaseSupplierId = Number(previewPurchase.supplierId || previewPurchase.supplier_id);
                    const invoiceCandidates = [previewPurchase.invoiceNo, previewPurchase.purchaseNumber, previewPurchase.code]
                        .map(value => String(value || '').trim()).filter(Boolean);
                    if (purchaseSupplierId !== Number(previewDue.supplierId || previewDue.supplier_id) ||
                        (previewDue.invoiceNo && invoiceCandidates.length && !invoiceCandidates.includes(String(previewDue.invoiceNo).trim()))) {
                        throw new Error('بيانات المورد أو رقم فاتورة الشراء لا تطابق سجل المديونية؛ لم نغيّر أي بيانات.');
                    }
                }
                if (!await BakryDialogs.confirm(
                    `عكس سند سداد مورد واحد: ${previewTx.code || previewTx.id}\nالمورد: ${previewDue.supplierName || 'مورد رقم ' + previewDue.supplierId}\nالفاتورة: ${previewDue.invoiceNo || previewDue.id}${previewPurchase ? ' — فاتورة شراء مرتبطة' : ' — مديونية مستقلة'}\nالمبلغ: ${Number(previewTx.amount || 0).toLocaleString('ar-EG')} ج.م\nسيُعاد المبلغ للخزنة وتُخفض دفعات المورد بنفس القيمة، مع الاحتفاظ بالسند الأصلي. إذا كانت هناك مرتجعات مشتريات، ستتم مطابقة ردودها النقدية وتخفيضاتها قبل العكس.\nهل تريد المتابعة؟`
                )) return false;
                const verifiedBackup = App.TreasuryReconciliation?._createVerifiedCleanupBackup;
                if (typeof verifiedBackup !== 'function') throw new Error('آلية النسخ الاحتياطي المالي الموثق غير متاحة؛ لم نعكس السند.');
                await MotoDB._withUserMutationLock(async () => {
                    MotoDB._assertUserWriteAllowed();
                    const tx = await MotoDB.getById('transactions', transactionId);
                    if (!tx || String(tx.category || '') !== 'شراء بضاعة' ||
                        String(tx.type || tx.transactionType || '') !== 'صرف' ||
                        !/سداد دفعة مالية للمورد/.test(String(tx.description || ''))) {
                        throw new Error('هذا السند ليس دفعة مورد موثقة من شاشة مستحقات الموردين.');
                    }
                    const dueId = Number(tx.supplierDueId || tx.supplier_due_id || tx.refId || tx.ref_id);
                    if (!Number.isSafeInteger(dueId) || dueId <= 0) {
                        throw new Error('السند لا يحمل مرجع مديونية مورد صالحًا.');
                    }
                    const due = await MotoDB.getById('supplier_dues', dueId);
                    if (!due || Number(due.id) !== dueId) throw new Error('مديونية المورد المرتبطة بالسند غير موجودة.');
                    const dueSupplierId = Number(due.supplierId || due.supplier_id);
                    const txSupplierId = Number(tx.supplierId || tx.supplier_id);
                    if (!Number.isSafeInteger(dueSupplierId) || dueSupplierId <= 0 ||
                        (txSupplierId > 0 && txSupplierId !== dueSupplierId)) {
                        throw new Error('هوية المورد في السند لا تطابق سجل المديونية؛ أوقفنا العكس لحماية حساب مورد آخر.');
                    }
                    const purchaseId = Number(due.purchaseId || due.purchase_id || 0);
                    const purchase = purchaseId > 0 ? await MotoDB.getById('purchases', purchaseId) : null;
                    if (purchaseId > 0 && !purchase) {
                        throw new Error('فاتورة الشراء المرتبطة بالمديونية غير موجودة؛ أوقفنا العكس دون تغيير المخزون أو الخزنة.');
                    }
                    if (purchase) {
                        const purchaseSupplierId = Number(purchase.supplierId || purchase.supplier_id);
                        const invoiceCandidates = [purchase.invoiceNo, purchase.purchaseNumber, purchase.code]
                            .map(value => String(value || '').trim()).filter(Boolean);
                        if (purchaseSupplierId !== dueSupplierId ||
                            (due.invoiceNo && invoiceCandidates.length && !invoiceCandidates.includes(String(due.invoiceNo).trim())) ||
                            Number(purchase._cloudRevision || 0) !== Number(previewPurchase?._cloudRevision || 0)) {
                            throw new Error('تغيرت هوية المورد أو فاتورة الشراء منذ المعاينة؛ أعد فتح السند قبل العكس.');
                        }
                    } else if (previewPurchaseId > 0) {
                        throw new Error('تغير ارتباط المديونية بفاتورة الشراء منذ المعاينة؛ أوقفنا العكس.');
                    }
                    const invoiceMatch = String(tx.description || '').match(/فاتورة رقم\s*\(([^)]*)\)/);
                    if (invoiceMatch && String(invoiceMatch[1]).trim() !== String(due.invoiceNo || '').trim()) {
                        throw new Error('رقم فاتورة المورد في السند لا يطابق سجل المديونية.');
                    }
                    if (tx.reversedAt || tx.reversedByTransactionId) throw new Error('تم عكس هذا السند بالفعل.');
                    const allTransactions = await MotoDB.getAll('transactions');
                    if (allTransactions.some(row => Number(row.reversalOfTransactionId) === Number(tx.id))) {
                        throw new Error('يوجد سند عكسي سابق مرتبط بهذا السند؛ لا يمكن تكرار العكس.');
                    }
                    const payments = allTransactions.filter(row =>
                        String(row.category || '') === 'شراء بضاعة' &&
                        String(row.type || row.transactionType || '') === 'صرف' &&
                        Number(row.supplierDueId || row.supplier_due_id || row.refId || row.ref_id) === dueId &&
                        /سداد دفعة مالية للمورد/.test(String(row.description || ''))
                    );
                    const reversedIds = new Set(allTransactions
                        .filter(row => Number(row.reversalOfTransactionId) > 0)
                        .map(row => Number(row.reversalOfTransactionId)));
                    const activePayments = payments.filter(row =>
                        !row.reversedAt && !row.reversedByTransactionId && !reversedIds.has(Number(row.id))
                    );
                    if (!activePayments.some(row => Number(row.id) === Number(tx.id))) {
                        throw new Error('السند غير موجود ضمن دفعات المورد النشطة.');
                    }
                    const toMinor = value => {
                        const number = Number(value);
                        if (!Number.isFinite(number) || number < 0) throw new Error('توجد قيمة مالية غير صالحة في سجل المورد.');
                        return Math.round((number + Number.EPSILON) * 100);
                    };
                    const dueTotalCents = toMinor(due.totalAmount);
                    const paidCents = toMinor(due.paidAmount);
                    const activePaymentsCents = activePayments.reduce((sum, row) => sum + toMinor(row.amount), 0);
                    let purchaseReturnCashCents = 0;
                    let purchaseReturnTotalCents = 0;
                    if (purchase) {
                        const committedReturns = (Array.isArray(purchase.returnHistory) ? purchase.returnHistory : [])
                            .filter(row => String(row.returnStatus || '') === 'committed');
                        const returnIds = committedReturns.map(row => String(row.id ?? row.returnNumber ?? ''));
                        if (returnIds.some(id => !id) || new Set(returnIds).size !== returnIds.length) {
                            throw new Error('سجل مرتجعات فاتورة الشراء يحتوي معرفات ناقصة أو مكررة؛ أوقفنا العكس للمراجعة اليدوية.');
                        }
                        let purchaseReturnDueOffsetCents = 0;
                        for (const returnRow of committedReturns) {
                            const returnAmount = toMinor(returnRow.amount || 0);
                            const cashRefund = toMinor(returnRow.cashRefund || 0);
                            const dueOffset = toMinor(returnRow.dueOffset || 0);
                            if (cashRefund + dueOffset !== returnAmount) {
                                throw new Error('تقسيم أحد مرتجعات فاتورة الشراء بين النقدي وتخفيض المديونية غير متزن؛ أوقفنا العكس.');
                            }
                            purchaseReturnCashCents += cashRefund;
                            purchaseReturnDueOffsetCents += dueOffset;
                            purchaseReturnTotalCents += returnAmount;
                        }
                        const expectedRefunds = committedReturns.filter(row => toMinor(row.cashRefund || 0) > 0);
                        const refundTransactions = allTransactions.filter(row =>
                            String(row.sourceKind || row.source_kind || '') === 'purchase_return_cash_refund' &&
                            Number(row.purchaseId || row.purchase_id) === purchaseId
                        );
                        if (purchase.returnedAmount != null && toMinor(purchase.returnedAmount) !== purchaseReturnTotalCents) {
                            throw new Error('إجمالي المرتجعات في فاتورة الشراء لا يطابق تفاصيل سجل المرتجعات.');
                        }
                        if (purchase.returnedPaidRefund != null && toMinor(purchase.returnedPaidRefund) !== purchaseReturnCashCents) {
                            throw new Error('إجمالي الرد النقدي في فاتورة الشراء لا يطابق تفاصيل سجل المرتجعات.');
                        }
                        if (purchase.returnedDueOffset != null && toMinor(purchase.returnedDueOffset) !== purchaseReturnDueOffsetCents) {
                            throw new Error('إجمالي تخفيض مديونية المورد لا يطابق تفاصيل سجل المرتجعات.');
                        }
                        if (refundTransactions.length !== expectedRefunds.length) {
                            throw new Error('عدد سندات رد مرتجعات فاتورة الشراء لا يطابق سجل المرتجعات؛ أوقفنا العكس للمراجعة اليدوية.');
                        }
                        for (const returnRow of expectedRefunds) {
                            const refundMatches = refundTransactions.filter(row =>
                                String(row.sourceId || row.source_id || '') === String(returnRow.id)
                            );
                            if (refundMatches.length !== 1 ||
                                String(refundMatches[0].category || '') !== 'مرتجع مشتريات' ||
                                String(refundMatches[0].type || refundMatches[0].transactionType || '') !== 'قبض' ||
                                toMinor(refundMatches[0].amount || 0) !== toMinor(returnRow.cashRefund || 0) ||
                                (Number(refundMatches[0].supplierDueId || refundMatches[0].supplier_due_id || dueId) !== dueId)) {
                                throw new Error('سند الرد النقدي لمرتجع مشتريات لا يطابق سجل المرتجع؛ أوقفنا عكس دفعة المورد.');
                            }
                        }
                        const expectedDueTotalCents = toMinor(purchase.totalAmount) - purchaseReturnTotalCents;
                        if (expectedDueTotalCents < 0 || dueTotalCents !== expectedDueTotalCents ||
                            (purchase.netTotalAmount != null && toMinor(purchase.netTotalAmount) !== dueTotalCents)) {
                            throw new Error('إجمالي مديونية فاتورة الشراء لا يطابق صافي الفاتورة بعد المرتجعات؛ أوقفنا العكس.');
                        }
                    }
                    const netPaymentLedgerCents = activePaymentsCents - purchaseReturnCashCents;
                    if (paidCents > dueTotalCents || netPaymentLedgerCents !== paidCents) {
                        throw new Error('صافي دفعات الخزنة بعد خصم ردود مرتجعات الشراء لا يطابق المدفوع المسجل على المورد؛ أوقفنا العملية للمراجعة اليدوية.');
                    }
                    // Snapshot while the shared mutation lock is held, so the verified
                    // backup is the exact financial state immediately before this commit.
                    await verifiedBackup.call(App.TreasuryReconciliation);
                    const selectedAmountCents = toMinor(tx.amount);
                    if (selectedAmountCents <= 0 || selectedAmountCents > paidCents) {
                        throw new Error('قيمة السند المحدد غير صالحة للعكس.');
                    }
                    const remainingPaidCents = paidCents - selectedAmountCents;
                    const remainingDueCents = dueTotalCents - remainingPaidCents;
                    const updatedDue = {
                        ...due,
                        paidAmount: remainingPaidCents / 100,
                        remainingAmount: remainingDueCents / 100,
                        status: remainingDueCents <= 0 ? 'paid' : remainingPaidCents > 0 ? 'partial' : 'pending',
                        dueStatus: remainingDueCents <= 0 ? 'paid' : remainingPaidCents > 0 ? 'partial' : 'unpaid',
                        updatedAt: new Date().toISOString()
                    };
                    const updatedPurchase = purchase ? {
                        ...purchase,
                        paidAmount: remainingPaidCents / 100,
                        remainingAmount: remainingDueCents / 100,
                        updatedAt: new Date().toISOString()
                    } : null;
                    const reversalId = MotoDB.makeCloudLocalId();
                    const now = new Date().toISOString();
                    const updatedOriginal = {
                        ...tx,
                        reversedAt: now,
                        reversedByTransactionId: Number(reversalId),
                        reversalReason: 'عكس سند سداد مورد منفرد بكلمة مرور المدير',
                        reversedByRole: currentRole || 'admin'
                    };
                    const reversal = {
                        id: Number(reversalId),
                        code: await MotoDB.generateNextTxCode(),
                        date: now,
                        type: 'قبض',
                        category: 'عكس سداد مورد',
                        amount: selectedAmountCents / 100,
                        description: `عكس سند سداد المورد ${tx.code || tx.id} — فاتورة ${due.invoiceNo || due.id}`,
                        refId: dueId,
                        supplierDueId: dueId,
                        supplierId: Number(due.supplierId),
                        reversalOfTransactionId: Number(tx.id),
                        sourceKind: 'supplier-payment-reversal',
                        sourceId: String(tx.id),
                        user: currentRole || 'admin',
                        paymentMethod: tx.paymentMethod || 'نقدي',
                        _cloudUuid: MotoDB.makeRecordUuid(),
                        _cloudRevision: 0
                    };
                    const audit = MotoDB._createAutomaticAudit('supplier_dues', 'put', updatedDue, {
                        action: 'عكس سند سداد مورد منفرد',
                        details: `عكس السند ${tx.code || tx.id} بمبلغ ${selectedAmountCents / 100} ج.م للفاتورة ${due.invoiceNo || due.id}. تم الاحتفاظ بالسند الأصلي وربط حركة قبض عكسية به.`
                    });
                    if (!audit) throw new Error('تعذر إنشاء سجل التدقيق؛ لم نعكس السند.');
                    audit.supplierPaymentReversalSnapshot = {
                        originalTransaction: tx, updatedOriginal, reversal,
                        dueBefore: due, dueAfter: updatedDue,
                        purchaseBefore: purchase, purchaseAfter: updatedPurchase,
                        purchaseReturnCashCents, purchaseReturnTotalCents, changedAt: now
                    };
                    const writes = [
                        { store: 'supplier_dues', method: 'put', value: updatedDue },
                        ...(updatedPurchase ? [{ store: 'purchases', method: 'put', value: updatedPurchase }] : []),
                        { store: 'transactions', method: 'put', value: updatedOriginal },
                        { store: 'transactions', method: 'add', value: reversal },
                        MotoDB._auditWrite(audit)
                    ];
                    const cloud = Boolean(window.CloudSync?.isActive?.());
                    const changes = [
                        { store: 'supplier_dues', row: updatedDue, action: 'put' },
                        ...(updatedPurchase ? [{ store: 'purchases', row: updatedPurchase, action: 'put' }] : []),
                        { store: 'transactions', row: updatedOriginal, action: 'put' },
                        { store: 'transactions', row: reversal, action: 'put' },
                        { store: 'audit_logs', row: audit, action: 'put' }
                    ];
                    await MotoDB.getStorageDriver().commitBatch({
                        writes,
                        ...(cloud ? {
                            outbox: {
                                changes: changes.map(change => ({ ...change, operationUuid: MotoDB.makeRecordUuid() })),
                                owner: await MotoDB._cloudOperationDeviceMeta(),
                                inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
                                now
                            }
                        } : {})
                    });
                    MotoDB._rememberAutomaticAudit?.(audit);
                    for (const store of ['supplier_dues', ...(updatedPurchase ? ['purchases'] : []), 'transactions', 'audit_logs']) App.invalidateDataSnapshot?.(store);
                    if (cloud) Promise.resolve(MotoDB.getOutbox()).then(rows => {
                        window.__bakryPendingCount = rows.length;
                        window.CloudSync?.updateBadge?.();
                        window.CloudSync?.schedule?.(250);
                    }).catch(() => {});
                    result = { due: updatedDue, purchase: updatedPurchase, original: updatedOriginal, reversal };
                    committed = true;
                });
            } catch (error) {
                await BakryDialogs.alert(committed
                    ? 'تم عكس سند المورد، لكن حدث خطأ بعد الحفظ: ' + (error?.message || error)
                    : 'تعذر عكس سند المورد: ' + (error?.message || error) + '\nلم يتم اعتماد أي تغيير مالي.');
                return committed;
            }
            if (!committed || !result) return false;
            try { App.logActivity('عكس سند سداد مورد', `تم عكس السند ${result.original.code || result.original.id} وتسجيل قبض عكسي للخزنة بقيمة ${result.reversal.amount} ج.م.`); }
            catch (error) { console.warn('تعذر تسجيل ملخص نشاط عكس سند المورد بعد الحفظ:', error); }
            try { await App.saveAutoBackup(); }
            catch (error) { console.warn('تم عكس سند المورد، لكن تعذر تحديث النسخة الاحتياطية اللاحقة:', error); }
            try {
                await this.updateSafeMetrics();
                await this.renderTransactions(true);
                if (result.purchase) await App.HF9Features?.renderPurchases?.();
            } catch (error) { console.warn('تم عكس سند المورد، لكن تعذر تحديث العرض فورًا:', error); }
            await BakryDialogs.alert('تم عكس سند المورد المحدد بنجاح. تم تحديث مديونية المورد' +
                (result.purchase ? ' وفاتورة الشراء' : '') +
                ' ورصيد الخزنة مع الاحتفاظ بالسند الأصلي.');
            return true;
        },

        deleteTransaction: async function(id) {
            const tx = await MotoDB.getById('transactions', id);
            if (!tx) return;

            if (currentRole !== 'admin' && currentRole !== 'accounting') {
                alert("خطأ: غير مسموح بحذف السندات إلا للمدير العام أو المحاسب فقط.");
                return;
            }
            const adminPassword = window.prompt('تأكيد أمني: أدخل كلمة مرور المدير لإتمام عملية حذف السند.');
            if (adminPassword === null) return;
            const adminPasswordValid = Boolean(App.Auth?.checkPasswordMatch?.('admin', adminPassword));
            if (!adminPasswordValid) {
                await BakryDialogs.alert('كلمة مرور المدير غير صحيحة. لم يتم حذف السند أو تغيير أي رصيد.');
                return;
            }
            if (String(tx.category || '') === 'شراء بضاعة' &&
                String(tx.type || tx.transactionType || '') === 'صرف' &&
                /سداد دفعة مالية للمورد/.test(String(tx.description || ''))) {
                await this.reverseSupplierPaymentVoucher(id, adminPassword);
                return;
            }
            if (String(tx.category || '') === 'مرتجع مشتريات' &&
                String(tx.type || tx.transactionType || '') === 'قبض' &&
                String(tx.sourceKind || tx.source_kind || '') === 'purchase_return_cash_refund') {
                if (typeof App.PurchaseReturns?.reverseReturnVoucher !== 'function') {
                    await BakryDialogs.alert('مسار عكس مرتجع المشتريات الآمن غير متاح؛ لم يتم حذف سند القبض.');
                    return;
                }
                await App.PurchaseReturns.reverseReturnVoucher(id, adminPassword);
                return;
            }
            if (String(tx.category || '') === 'مقدم قسط' && String(tx.type || tx.transactionType || '') === 'قبض') {
                if (typeof App.Sales?.reverseDownpaymentVoucher !== 'function') {
                    await BakryDialogs.alert('مسار عكس المقدم الآمن غير متاح؛ لم يتم حذف السند.');
                    return;
                }
                await App.Sales.reverseDownpaymentVoucher(id, adminPassword);
                return;
            }
            if (String(tx.category || '') === 'مبيعات كاش' && String(tx.type || tx.transactionType || '') === 'قبض') {
                const saleRefs = [tx.saleId, tx.refId]
                    .filter(value => value !== undefined && value !== null && value !== '' && Number(value) > 0)
                    .map(Number);
                const uniqueSaleRefs = [...new Set(saleRefs)];
                if (uniqueSaleRefs.length > 1) {
                    await BakryDialogs.alert('إيصال المبيعات النقدية يحمل أكثر من مرجع فاتورة متعارض؛ أوقفنا العملية للمراجعة اليدوية.');
                    return;
                }
                let saleId = uniqueSaleRefs[0] || 0;
                let invoiceNo = String(tx.invoiceNo || tx.invoice_no || '').trim().toUpperCase();
                if (!invoiceNo) {
                    const invoiceMatch = String(tx.description || '').match(/\b(INV-[A-Z0-9-]+)\b/i);
                    invoiceNo = invoiceMatch ? invoiceMatch[1].toUpperCase() : '';
                }
                let sale = saleId ? await MotoDB.getById('sales', saleId) : null;
                if (!sale && !saleId && invoiceNo) {
                    const matches = (await MotoDB.getAll('sales')).filter(row =>
                        String(row.invoiceNo || '').trim().toUpperCase() === invoiceNo
                    );
                    if (matches.length === 1) { sale = matches[0]; saleId = Number(sale.id); }
                    else if (matches.length > 1) {
                        await BakryDialogs.alert('رقم الفاتورة النقدية غير فريد؛ أوقفنا المرتجع حتى تتم مراجعة الفواتير المتشابهة.');
                        return;
                    }
                }
                if (!sale || !Number.isSafeInteger(Number(saleId)) || Number(saleId) <= 0 ||
                    String(sale.type || '') !== 'cash' ||
                    (invoiceNo && String(sale.invoiceNo || '').trim().toUpperCase() !== invoiceNo)) {
                    await BakryDialogs.alert('لم نتمكن من مطابقة إيصال القبض مع فاتورة بيع نقدية واحدة مؤكدة؛ لم يتم تغيير أي بيانات.');
                    return;
                }
                if (typeof App.Sales?.deleteInvoice !== 'function') {
                    await BakryDialogs.alert('مسار مرتجع الفاتورة النقدية غير متاح؛ لم يتم حذف السند.');
                    return;
                }
                // A cash-sale receipt cannot be reversed alone: the linked sale,
                // inventory and all related receipts must be returned atomically.
                await App.Sales.deleteInvoice(saleId, {
                    fromTreasuryReview: true,
                    requiredTransactionId: Number(id),
                    adminPassword
                });
                return;
            }
            if (String(tx.category || '') === 'قسط شهري' && String(tx.type || tx.transactionType || '') === 'قبض') {
                if (typeof App.Installments?.deletePaymentVoucher !== 'function') {
                    await BakryDialogs.alert('مسار عكس إيصال القسط المنفرد غير متاح؛ لم يتم حذف السند.');
                    return;
                }
                await App.Installments.deletePaymentVoucher(id, adminPassword);
                return;
            }
            if (App.FinancialLedgerTools?.classifyExpense?.(tx)) {
                if (typeof App.FinancialLedgerTools.reverseExpense !== 'function') {
                    await BakryDialogs.alert('مسار عكس المصروف الآمن غير متاح؛ لم يتم حذف السند.');
                    return;
                }
                await App.FinancialLedgerTools.reverseExpense(id, adminPassword);
                return;
            }

            const linkedCategories = new Set([
                'مبيعات كاش', 'مقدم قسط', 'قسط شهري',
                'عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل',
                'استرداد عميل', 'مرتجع فاتورة', 'شراء بضاعة', 'سداد مشتريات',
                'مرتجع مشتريات', 'سداد مورد', 'دفعة مورد', 'سداد فاتورة مورد',
                'تحويل بين الخزائن', 'تحويل خزينة'
            ]);
            const linkedFields = [
                'saleId', 'sale_id', 'installmentId', 'installment_id',
                'purchaseId', 'purchase_id', 'supplierDueId', 'supplier_due_id',
                'supplierId', 'supplier_id', 'customerId', 'customer_id',
                'unitId', 'unit_id', 'guarantorId', 'guarantor_id',
                'reversalOfTransactionId', 'refId', 'ref_id'
            ];
            const hasLinkedRecord = linkedFields.some(key =>
                tx[key] !== undefined && tx[key] !== null && tx[key] !== '' && Number(tx[key]) > 0
            ) || Boolean(String(tx.invoiceNo || tx.invoice_no || '').trim())
              || Boolean(String(tx.sourceKind || tx.source_kind || '').trim())
              || linkedCategories.has(String(tx.category || '').trim());
            if (hasLinkedRecord) {
                await BakryDialogs.alert('هذا السند مرتبط بعميل أو فاتورة أو قسط أو مشتريات أو حركة عكس موثقة. لا يُحذف منفردًا من شاشة الخزينة حتى لا ينفصل رصيد الفاتورة عن الخزينة. استخدم مسار المرتجع أو تصحيح الحركة المرتبط بها.');
                return;
            }

            if (!await BakryDialogs.confirm(`هل أنت متأكد من حذف السند اليدوي المستقل (${tx.code}) من الخزينة؟\nسيؤثر هذا الحذف على رصيد الخزينة بحسب قيمة السند واتجاهه.\\nلن يمكن التراجع عن العملية من داخل الشاشة بعد اعتمادها؛ وسيحفظ البرنامج نسخة SQLite موثقة قبل الحذف ويسجل العملية في سجل التدقيق.`)) {
                return;
            }

            let committed = false;
            try {
                await MotoDB._withUserMutationLock(async () => {
                    MotoDB._assertUserWriteAllowed();
                    const current = await MotoDB.getById('transactions', id);
                    if (!current || Number(current.id) !== Number(tx.id) ||
                        String(current.code || '') !== String(tx.code || '') ||
                        String(current.type || current.transactionType || '') !== String(tx.type || tx.transactionType || '') ||
                        String(current.category || '') !== String(tx.category || '') ||
                        Math.round(Number(current.amount || 0) * 100) !== Math.round(Number(tx.amount || 0) * 100)) {
                        throw new Error('تغير السند منذ فتح شاشة الحذف؛ أعد فحص الخزنة قبل المحاولة.');
                    }
                    const currentLinked = linkedFields.some(key =>
                        current[key] !== undefined && current[key] !== null && current[key] !== '' && Number(current[key]) > 0
                    ) || Boolean(String(current.invoiceNo || current.invoice_no || '').trim())
                      || Boolean(String(current.sourceKind || current.source_kind || '').trim())
                      || linkedCategories.has(String(current.category || '').trim());
                    if (currentLinked) {
                        throw new Error('أصبح السند مرتبطًا بحركة أو فاتورة؛ أوقفنا الحذف المنفرد لحماية الأرصدة.');
                    }
                    const verifiedBackup = App.TreasuryReconciliation?._createVerifiedCleanupBackup;
                    if (typeof verifiedBackup !== 'function') {
                        throw new Error('آلية النسخ الاحتياطي المالي الموثق غير متاحة؛ لم نحذف السند.');
                    }
                    const backup = await verifiedBackup.call(App.TreasuryReconciliation);
                    if (!backup?.sqlite_snapshot?.saved) {
                        throw new Error('لم يتم حفظ نسخة SQLite احتياطية موثقة؛ لم نحذف السند.');
                    }
                    await MotoDB._deleteUnlocked('transactions', id);
                    committed = true;
                });
            } catch (err) {
                await BakryDialogs.alert('تعذر حذف السند قبل اعتماد العملية: ' + (err?.message || err) + '\nلم يتم تغيير أي حركة مالية.');
                return;
            }
            if (!committed) return;
            const warnings = [];
            try { await App.saveAutoBackup(); }
            catch (err) {
                console.warn('تم حذف السند يدويًا وتسجيل التدقيق، لكن تعذر تحديث النسخة الاحتياطية اللاحقة:', err);
                warnings.push('تعذر تحديث النسخة الاحتياطية اللاحقة؛ نسخة ما قبل الحذف الموثقة محفوظة.');
            }
            try {
                this.render();
                await this.updateSafeMetrics();
            } catch (err) {
                console.warn('تم حذف السند، لكن تعذر تحديث شاشة الخزنة فورًا:', err);
                warnings.push('تعذر تحديث العرض فورًا؛ أعد فتح تبويب الخزنة.');
            }
            await BakryDialogs.alert('تم حذف السند اليدوي المستقل وتسجيل التدقيق بنجاح.' +
                (warnings.length ? '\n\nتنبيه: ' + warnings.join(' ') : ''));
        },

        renderSupplierDues: async function() {
            const searchVal = document.getElementById('supplier-dues-search').value.trim().toLowerCase();
            const tableBody = document.getElementById('supplier-dues-table-body');
            tableBody.innerHTML = '';

            try {
                const dues = await MotoDB.getAll('supplier_dues');
                const suppliers = await MotoDB.getAll('suppliers');

                let filtered = [];
                dues.forEach(d => {
                    const sup = suppliers.find(s => s.id === d.supplierId);
                    const supName = sup ? sup.name : 'مورد غير معروف';
                    
                    if (searchVal) {
                        if (!supName.toLowerCase().includes(searchVal) && !d.invoiceNo.toLowerCase().includes(searchVal)) {
                            return;
                        }
                    }
                    filtered.push({ d, supName });
                });

                if (filtered.length === 0) {
                    tableBody.innerHTML = `<tr><td colspan="9" class="text-center text-muted">لا يوجد مديونيات أو أقساط موردين مسجلة.</td></tr>`;
                    return;
                }

                filtered.sort((a,b) => b.d.id - a.d.id);

                filtered.forEach(item => {
                    const d = item.d;
                    const remaining = d.totalAmount - d.paidAmount;
                    
                    let statusClass = 'warning';
                    let statusLbl = 'قيد الانتظار';
                    if (d.status === 'paid' || remaining <= 0) {
                        statusClass = 'success';
                        statusLbl = 'مسدد بالكامل';
                    } else {
                        const todayStr = getLocalDateISO();
                        if (d.dueDate < todayStr) {
                            statusClass = 'danger';
                            statusLbl = 'متأخر ومستحق';
                        } else {
                            statusClass = 'warning';
                            statusLbl = 'مستمر (غير مسدد)';
                        }
                    }

                    const actionBtn = remaining > 0 ? 
                        `<button class="btn btn-primary btn-icon-only" onclick="App.Accounting.openPaySupplierModal(${d.id})" title="تسديد دفعة للمورد" data-permission="write">
                            <i class="fa-solid fa-hand-holding-dollar"></i>
                        </button>` : 
                        `<span class="text-emerald text-xs font-bold"><i class="fa-solid fa-circle-check"></i> تم السداد</span>`;

                    const tr = document.createElement('tr');
                    tr.innerHTML = `
                        <td><strong>${item.supName}</strong></td>
                        <td><span class="text-cyan font-bold">${d.invoiceNo}</span></td>
                        <td>${window.BakryDateFields?.formatDate(d.dueDate) || d.dueDate}</td>
                        <td class="font-bold text-orange">${d.totalAmount.toLocaleString('ar-EG')} ج.م</td>
                        <td class="font-bold text-emerald">${d.paidAmount.toLocaleString('ar-EG')} ج.م</td>
                        <td class="font-bold text-crimson">${remaining.toLocaleString('ar-EG')} ج.م</td>
                        <td><span class="badge-status ${statusClass}">${statusLbl}</span></td>
                        <td><span class="text-xs text-muted">${d.notes || '-'}</span></td>
                        <td class="actions-col">
                            <div class="action-buttons">
                                ${actionBtn}
                                <button class="btn btn-danger btn-icon-only btn-delete-row allow-acc-delete" onclick="App.Accounting.deleteSupplierDue(${d.id})" title="حذف المديونية" data-permission="delete">
                                    <i class="fa-solid fa-trash"></i>
                                </button>
                            </div>
                        </td>
                    `;
                    tableBody.appendChild(tr);
                });

                App.applyPermissions();
            } catch (err) {
                console.error("Error rendering supplier dues:", err);
            }
        },

        searchSupplierDues: function() {
            this.renderSupplierDues();
        },

        openAddSupplierDueModal: async function() {
            const selectEl = document.getElementById('sup-due-supplier-id');
            selectEl.innerHTML = '';
            
            const suppliers = await MotoDB.getAll('suppliers');
            if (suppliers.length === 0) {
                alert("تنبيه: يجب تسجيل مورد واحد على الأقل أولاً لتتمكن من إنشاء مديونيات!");
                App.switchTab('suppliers');
                return;
            }

            suppliers.forEach(s => {
                const opt = document.createElement('option');
                opt.value = s.id;
                opt.textContent = `${s.name} (كود: ${s.code})`;
                selectEl.appendChild(opt);
            });

            document.getElementById('supplier-due-form').reset();
            const todayStr = getLocalDateISO();
            document.getElementById('sup-due-date').value = todayStr;

            document.getElementById('supplier-due-modal').classList.remove('hidden');
        },

        closeAddSupplierDueModal: function() {
            document.getElementById('supplier-due-modal').classList.add('hidden');
        },

        saveSupplierDue: async function(e) {
            e.preventDefault();

            const supplierId = Number(document.getElementById('sup-due-supplier-id').value);
            const invoiceNo = document.getElementById('sup-due-invoice').value.trim();
            const dueDate = document.getElementById('sup-due-date').value;
            const totalAmount = Number(document.getElementById('sup-due-total').value);
            const notes = document.getElementById('sup-due-notes').value.trim();

            if (totalAmount < 0) {
                alert("يرجى إدخال قيمة صحيحة للفاتورة.");
                return;
            }

            const dueObj = {
                supplierId,
                invoiceNo,
                dueDate,
                totalAmount,
                paidAmount: 0,
                status: 'pending',
                notes
            };

            try {
                await MotoDB.add('supplier_dues', dueObj);
                
                const suppliers = await MotoDB.getAll('suppliers');
                const sup = suppliers.find(s => s.id === supplierId);
                const supName = sup ? sup.name : 'مورد';

                App.logActivity("تسجيل مديونية مورد", `تسجيل فاتورة بالآجل للمورد (${supName}) برقم (${invoiceNo}) وقيمة (${totalAmount.toLocaleString('ar-EG')} ج.م)`);
                App.showDesktopToast?.('تم تسجيل مستحقات مورد', `${supName} — ${totalAmount.toLocaleString('ar-EG')} ج.م`, { kind: 'success', category: 'supplier' });
                await App.saveAutoBackup();
                
                this.closeAddSupplierDueModal();
                this.switchSubTab('supplier-dues');
            } catch (err) {
                alert("فشل الحفظ: " + err);
            }
        },

        openPaySupplierModal: async function(dueId) {
            const d = await MotoDB.getById('supplier_dues', dueId);
            if (!d) return;

            const suppliers = await MotoDB.getAll('suppliers');
            const sup = suppliers.find(s => s.id === d.supplierId);
            const supName = sup ? sup.name : 'مورد غير معروف';

            document.getElementById('pay-sup-due-id').value = dueId;
            document.getElementById('pay-sup-name').textContent = supName;
            document.getElementById('pay-sup-invoice').textContent = d.invoiceNo;
            document.getElementById('pay-sup-due-date-lbl').textContent = d.dueDate;
            
            const remaining = d.totalAmount - d.paidAmount;
            document.getElementById('pay-sup-remaining-lbl').textContent = remaining.toLocaleString('ar-EG') + " ج.م";
            document.getElementById('pay-sup-actual-amount').value = remaining;
            document.getElementById('pay-sup-actual-amount').max = remaining;
            document.getElementById('pay-sup-notes').value = '';

            document.getElementById('pay-supplier-modal').classList.remove('hidden');
        },

        closePaySupplierModal: function() {
            document.getElementById('pay-supplier-modal').classList.add('hidden');
        },

        submitSupplierPayment: async function(e) {
            e.preventDefault();
            const dueId = Number(document.getElementById('pay-sup-due-id').value);
            const amountToPay = Number(document.getElementById('pay-sup-actual-amount').value);
            const payNotes = document.getElementById('pay-sup-notes').value.trim();
            const paymentMethod = document.getElementById('pay-sup-payment-method').value || 'نقدي';
            if (!Number.isSafeInteger(dueId) || dueId <= 0 || !Number.isFinite(amountToPay) || amountToPay <= 0) {
                await BakryDialogs.alert('أدخل مديونية ومبلغ سداد صحيحين.');
                return;
            }
            const amountCents = Math.round((amountToPay + Number.EPSILON) * 100);
            let committed = false;
            let result = null;
            try {
                await MotoDB._withUserMutationLock(async () => {
                    MotoDB._assertUserWriteAllowed();
                    const due = await MotoDB.getById('supplier_dues', dueId);
                    if (!due) throw new Error('مديونية المورد غير موجودة؛ لم يتم تسجيل السداد.');
                    const totalCents = Math.round((Number(due.totalAmount) + Number.EPSILON) * 100);
                    const paidCents = Math.round((Number(due.paidAmount || 0) + Number.EPSILON) * 100);
                    if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(paidCents) ||
                        totalCents < 0 || paidCents < 0 || paidCents > totalCents ||
                        amountCents <= 0 || amountCents > totalCents - paidCents) {
                        throw new Error('مبلغ السداد يتجاوز المتبقي أو أن رصيد المورد غير متزن.');
                    }
                    const suppliers = await MotoDB.getAll('suppliers');
                    const supplier = suppliers.find(row => Number(row.id) === Number(due.supplierId));
                    const supplierName = supplier?.name || 'مورد';
                    const nextPaid = paidCents + amountCents;
                    const nextRemaining = totalCents - nextPaid;
                    const updatedDue = {
                        ...due,
                        paidAmount: nextPaid / 100,
                        remainingAmount: nextRemaining / 100,
                        status: nextRemaining <= 0 ? 'paid' : 'partial',
                        dueStatus: nextRemaining <= 0 ? 'paid' : 'partial',
                        updatedAt: new Date().toISOString()
                    };
                    const now = new Date();
                    const dateStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' +
                        String(now.getDate()).padStart(2,'0') + ' ' + String(now.getHours()).padStart(2,'0') + ':' +
                        String(now.getMinutes()).padStart(2,'0');
                    const txObj = {
                        id: Number(MotoDB.makeCloudLocalId()),
                        code: await MotoDB.generateNextTxCode(),
                        date: dateStr,
                        type: 'صرف',
                        category: 'شراء بضاعة',
                        amount: amountCents / 100,
                        description: `سداد دفعة مالية للمورد (${supplierName}) - فاتورة رقم (${due.invoiceNo}) - ملاحظات: ${payNotes}`,
                        refId: dueId,
                        supplierDueId: dueId,
                        supplierId: Number(due.supplierId),
                        sourceKind: 'supplier-due-payment',
                        sourceId: String(dueId),
                        user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات',
                        paymentMethod,
                        _cloudUuid: MotoDB.makeRecordUuid(),
                        _cloudRevision: 0
                    };
                    const audit = MotoDB._createAutomaticAudit('supplier_dues', 'put', updatedDue, {
                        action: 'سداد دفعة مورد',
                        details: `سداد ${amountCents / 100} ج.م للمورد ${supplierName} عن الفاتورة ${due.invoiceNo || dueId}. تم حفظ المديونية وحركة الخزنة ذريًا.`
                    });
                    if (!audit) throw new Error('تعذر إنشاء سجل التدقيق؛ لم يتم تسجيل السداد.');
                    audit.supplierPaymentSnapshot = { dueBefore: due, dueAfter: updatedDue, transaction: txObj };
                    const writes = [
                        { store: 'supplier_dues', method: 'put', value: updatedDue },
                        { store: 'transactions', method: 'add', value: txObj },
                        MotoDB._auditWrite(audit)
                    ];
                    const cloud = Boolean(window.CloudSync?.isActive?.());
                    const changes = [
                        { store: 'supplier_dues', row: updatedDue, action: 'put' },
                        { store: 'transactions', row: txObj, action: 'put' },
                        { store: 'audit_logs', row: audit, action: 'put' }
                    ];
                    await MotoDB.getStorageDriver().commitBatch({
                        writes,
                        ...(cloud ? {
                            outbox: {
                                changes: changes.map(change => ({ ...change, operationUuid: MotoDB.makeRecordUuid() })),
                                owner: await MotoDB._cloudOperationDeviceMeta(),
                                inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
                                now: new Date().toISOString()
                            }
                        } : {})
                    });
                    MotoDB._rememberAutomaticAudit?.(audit);
                    for (const store of ['supplier_dues', 'transactions', 'audit_logs']) App.invalidateDataSnapshot?.(store);
                    if (cloud) Promise.resolve(MotoDB.getOutbox()).then(rows => {
                        window.__bakryPendingCount = rows.length;
                        window.CloudSync?.updateBadge?.();
                        window.CloudSync?.schedule?.(250);
                    }).catch(() => {});
                    result = { due: updatedDue, transaction: txObj, supplierName };
                    committed = true;
                });
            } catch (error) {
                await BakryDialogs.alert(committed
                    ? 'تم تسجيل سداد المورد، لكن حدث خطأ بعد الحفظ: ' + (error?.message || error)
                    : 'فشل تسجيل دفعة المورد: ' + (error?.message || error) + '\nلم يتم اعتماد أي تغيير مالي.');
                return;
            }
            if (!committed || !result) return;
            try { App.logActivity('تسديد قسط مورد', `سداد ${amountCents / 100} ج.م للمورد ${result.supplierName} عن الفاتورة ${result.due.invoiceNo}.`); }
            catch (error) { console.warn('تعذر تسجيل ملخص نشاط سداد المورد بعد الحفظ:', error); }
            App.showDesktopToast?.('تم سداد مستحقات مورد', `${result.supplierName} — ${(amountCents / 100).toLocaleString('ar-EG')} ج.م`, { kind: 'success', category: 'supplier' });
            try { await App.saveAutoBackup(); }
            catch (error) { console.warn('تم تسجيل دفعة المورد ذريًا، لكن تعذر تحديث النسخة الاحتياطية اللاحقة:', error); }
            try {
                this.closePaySupplierModal();
                await this.render();
            } catch (error) { console.warn('تم تسجيل دفعة المورد، لكن تعذر تحديث الشاشة فورًا:', error); }
            await BakryDialogs.alert('تم تسجيل دفعة المورد وتحديث حركة الخزنة والمديونية في عملية واحدة.');
        },

        deleteSupplierDue: async function(dueId) {
            if (await BakryDialogs.confirm("هل أنت متأكد من رغبتك في حذف مديونية المورد هذه؟ (سيؤدي ذلك لإلغاء القيد دون التأثير على عمليات الصرف السابقة)")) {
                try {
                    await MotoDB.delete('supplier_dues', dueId);
                    App.logActivity("حذف مديونية مورد", `حذف مديونية مورد بالمعرف رقم ${dueId}`);
                    await App.saveAutoBackup();
                    this.switchSubTab('supplier-dues');
                } catch (err) {
                    alert("فشل الحذف: " + err);
                }
            }
        }
    };
