/* Bakry ERP V9.3.8 — DuplicateChecker business module. Load after js/app.js. */
const duplicateNidInputSequences = new WeakMap();
App.DuplicateChecker = {
        async checkNid(nid, options = {}) {
            if (!nid || typeof nid !== 'string') return null;
            const cleanNid = nid.trim();
            if (cleanNid.length !== 14 || isNaN(cleanNid)) return null;

            let customers = allCustomers || [];
            let sales = [];
            let installments = [];

            try {
                // The local sales form and its credit review share one SQLite read snapshot
                // when the additive HF10 provider is available. Older screens keep the fallback.
                const shared = typeof window !== 'undefined' && typeof window.BakryHF10NidDataProvider === 'function'
                    ? await window.BakryHF10NidDataProvider()
                    : null;
                if (shared && Array.isArray(shared.customers) && Array.isArray(shared.sales) && Array.isArray(shared.installments)) {
                    customers = shared.customers;
                    sales = shared.sales;
                    installments = shared.installments;
                } else {
                    const [custsRes, salesRes, instsRes] = await Promise.all([
                        MotoDB.getAll('customers').catch(() => allCustomers || []),
                        MotoDB.getAll('sales').catch(() => []),
                        MotoDB.getAll('installments').catch(() => [])
                    ]);
                    customers = custsRes && custsRes.length ? custsRes : customers;
                    sales = salesRes || [];
                    installments = instsRes || [];
                }
            } catch (err) {
                console.error("Duplicate check fetch error:", err);
            }

            // Find customer records matching this NID
            const excludedCustomerId = Number(options.excludeCustomerId || 0);
            const matchingCustomers = customers.filter(c => {
                const decNid = (App.Security.decrypt(c.nid) || c.nid || '').trim();
                return decNid === cleanNid && Number(c.id) !== excludedCustomerId && options.excludeMatchingCustomerIdentity !== true;
            });
            const customerIds = matchingCustomers.map(c => c.id);

            // Buyer sales
            const buyerSales = sales.filter(s => customerIds.some(id => Number(id) === Number(s.customerId)));
            
            // Guarantor 1 sales
            const excludedGuarantorNid = String(options.excludeGuarantorNid || '').trim();
            const skipSameGuarantorIdentity = excludedGuarantorNid && cleanNid === excludedGuarantorNid;
            const guarantorSalesForSlot = slot => sales.filter(s => {
                const raw = s[`g${slot}_nid`];
                const dec = (App.Security.decrypt(raw) || raw || '').trim();
                return dec === cleanNid && !skipSameGuarantorIdentity;
            });
            const g1Sales = guarantorSalesForSlot(1);
            const g2Sales = guarantorSalesForSlot(2);
            const g3Sales = guarantorSalesForSlot(3);

            const today = getLocalDateISO();

            function analyzeSale(sale, role) {
                const cust = customers.find(c => c.id === sale.customerId);
                const custName = cust ? cust.name : (sale.customerName || 'عميل مسجل');
                const saleInsts = installments.filter(inst => inst.saleId === sale.id);
                
                let isFinished = false;
                let unpaidAmount = 0;
                let unpaidCount = 0;
                let overdueCount = 0;
                let totalInstCount = saleInsts.length;

                if (sale.type === 'cash') {
                    isFinished = true;
                    unpaidAmount = 0;
                } else {
                    if (saleInsts.length > 0) {
                        const unpaidInsts = saleInsts.filter(inst => inst.status !== 'paid');
                        unpaidCount = unpaidInsts.length;
                        unpaidAmount = unpaidInsts.reduce((sum, inst) => sum + (Number(inst.amount) || 0) - (Number(inst.paidAmount) || 0), 0);
                        overdueCount = unpaidInsts.filter(inst => inst.dueDate && inst.dueDate < today).length;
                        isFinished = (unpaidCount === 0 || unpaidAmount <= 0);
                    } else {
                        isFinished = (sale.remainingAmount === 0 || !sale.remainingAmount);
                        unpaidAmount = Number(sale.remainingAmount) || 0;
                    }
                }

                return {
                    saleId: sale.id,
                    invoiceNo: sale.invoiceNo,
                    saleDate: sale.saleDate || '-',
                    branch: sale.branch || '-',
                    type: sale.type,
                    salePrice: Number(sale.salePrice) || 0,
                    role: role,
                    buyerName: custName,
                    isFinished: isFinished,
                    unpaidAmount: Math.max(0, unpaidAmount),
                    unpaidCount: unpaidCount,
                    overdueCount: overdueCount,
                    totalInstCount: totalInstCount
                };
            }

            const buyerRecords = buyerSales.map(s => analyzeSale(s, 'مشتري'));
            const g1Records = g1Sales.map(s => analyzeSale(s, 'ضامن أول'));
            const g2Records = g2Sales.map(s => analyzeSale(s, 'ضامن ثاني'));
            const g3Records = g3Sales.map(s => analyzeSale(s, 'ضامن ثالث'));
            const allRecords = [...buyerRecords, ...g1Records, ...g2Records, ...g3Records];

            const activeRecords = allRecords.filter(r => !r.isFinished);
            const finishedRecords = allRecords.filter(r => r.isFinished);

            return {
                nid: cleanNid,
                hasHistory: allRecords.length > 0,
                hasActiveDebts: activeRecords.length > 0,
                activeCount: activeRecords.length,
                finishedCount: finishedRecords.length,
                totalCount: allRecords.length,
                buyerRecords,
                g1Records,
                g2Records,
                g3Records,
                allRecords,
                activeRecords,
                finishedRecords
            };
        },

        renderAlertHtml(result, personTitle = 'هذا الشخص') {
            if (!result || !result.hasHistory) {
                return `
                    <div class="dup-alert-box dup-alert-clean">
                        <i class="fa-solid fa-circle-check text-success"></i>
                        <span><strong>سجل نظيف:</strong> هذا الرقم القومي جديد (${result ? result.nid : ''}) ولم يسجل له أي معاملات شراء أو ضمان سابقة.</span>
                    </div>
                `;
            }

            const isDanger = result.hasActiveDebts;
            const alertClass = isDanger ? 'dup-alert-danger' : 'dup-alert-warning-soft';
            const headerIcon = isDanger ? 'fa-triangle-exclamation' : 'fa-circle-info';
            const headerColor = isDanger ? '#ef4444' : '#10b981';

            let rowsHtml = '';
            result.allRecords.forEach(rec => {
                const statusBadge = rec.isFinished 
                    ? `<span class="dup-badge dup-badge-success"><i class="fa-solid fa-check"></i> منتهية (مسددة بالكامل)</span>`
                    : `<span class="dup-badge dup-badge-danger"><i class="fa-solid fa-clock"></i> فعالة (متبقي ${rec.unpaidAmount.toLocaleString('ar-EG')} ج.م${rec.overdueCount > 0 ? ` - ${rec.overdueCount} قسط متأخر ⚠️` : ''})</span>`;
                
                const roleBadge = rec.role === 'مشتري' 
                    ? `<span class="dup-badge dup-badge-buyer"><i class="fa-solid fa-user"></i> مشتري</span>`
                    : `<span class="dup-badge dup-badge-guar"><i class="fa-solid fa-shield-halved"></i> ${rec.role} للعميل (${rec.buyerName})</span>`;

                rowsHtml += `
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 11px;">
                        <td style="padding: 6px 8px;">${roleBadge}</td>
                        <td style="padding: 6px 8px; font-weight: bold; color: var(--text-cyan);">${rec.invoiceNo}</td>
                        <td style="padding: 6px 8px;">${window.BakryDateFields?.formatDate(rec.saleDate) || rec.saleDate}</td>
                        <td style="padding: 6px 8px;">${rec.branch}</td>
                        <td style="padding: 6px 8px;">${statusBadge}</td>
                    </tr>
                `;
            });

            return `
                <div class="dup-alert-box ${alertClass}">
                    <div class="dup-alert-header">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <i class="fa-solid ${headerIcon}" style="color: ${headerColor}; font-size: 16px;"></i>
                            <strong style="color: ${headerColor}; font-size: 13px;">
                                ${isDanger ? '⚠️ تنبيه: تم العثور على معاملات سابقة نشطة (فعالة)!' : 'ℹ️ إشعار: تم العثور على سجل معاملات سابقة (مسددة بالكامل):'}
                            </strong>
                        </div>
                        <div class="dup-stats-pills">
                            ${result.activeCount > 0 ? `<span class="dup-pill-danger">${result.activeCount} عملية فعالة/جارية</span>` : ''}
                            ${result.finishedCount > 0 ? `<span class="dup-pill-success">${result.finishedCount} عملية منتهية</span>` : ''}
                        </div>
                    </div>
                    <div class="dup-alert-body mt-2">
                        <table style="width: 100%; border-collapse: collapse; text-align: right; background: rgba(0,0,0,0.2); border-radius: 6px; overflow: hidden;">
                            <thead>
                                <tr style="background: rgba(255,255,255,0.05); font-size: 10px; color: var(--text-secondary);">
                                    <th style="padding: 6px 8px;">الدور السابق</th>
                                    <th style="padding: 6px 8px;">رقم الفاتورة</th>
                                    <th style="padding: 6px 8px;">التاريخ</th>
                                    <th style="padding: 6px 8px;">الفرع</th>
                                    <th style="padding: 6px 8px;">حالة المعاملة</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rowsHtml}
                            </tbody>
                        </table>
                    </div>
                </div>
            `;
        },

        async onNidInput(inputElem, alertContainerId, roleTitle, conflictCheckFn, checkOptions = {}) {
            if (!inputElem) return;
            const nid = (inputElem.value || '').trim();
            const sequence = (duplicateNidInputSequences.get(inputElem) || 0) + 1;
            duplicateNidInputSequences.set(inputElem, sequence);
            const isCurrent = () => duplicateNidInputSequences.get(inputElem) === sequence && (inputElem.value || '').trim() === nid;
            const container = document.getElementById(alertContainerId);
            if (!container) return;

            if (nid.length !== 14 || isNaN(nid)) {
                container.innerHTML = '';
                container.classList.add('hidden');
                return;
            }

            if (conflictCheckFn) {
                const conflictMsg = conflictCheckFn(nid);
                if (conflictMsg) {
                    container.innerHTML = `
                        <div class="dup-alert-box dup-alert-danger">
                            <i class="fa-solid fa-circle-xmark text-danger" style="font-size: 16px;"></i>
                            <span><strong style="color: #ef4444;">خطأ تعارض في نفس العملية:</strong> ${conflictMsg}</span>
                        </div>
                    `;
                    container.classList.remove('hidden');
                    return;
                }
            }

            container.innerHTML = `<div style="font-size: 11px; color: var(--text-cyan); padding: 6px;"><i class="fa-solid fa-spinner fa-spin"></i> جاري فحص سجل المعاملات للرقم القومي (${nid})...</div>`;
            container.classList.remove('hidden');

            try {
                const resolvedOptions = typeof checkOptions === 'function' ? await checkOptions(nid) : checkOptions;
                if (!isCurrent()) return;
                const result = await this.checkNid(nid, resolvedOptions || {});
                if (!isCurrent()) return; // Ignore stale answers after the national ID changes.
                container.innerHTML = this.renderAlertHtml(result, roleTitle);
                container.classList.remove('hidden');
            } catch (e) {
                if (!isCurrent()) return;
                console.error("onNidInput error:", e);
                container.innerHTML = '';
                container.classList.add('hidden');
            }
        }
    };
