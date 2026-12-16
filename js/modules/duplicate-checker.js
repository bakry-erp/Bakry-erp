/* Bakry ERP V9.3.8 — DuplicateChecker business module. Load after js/app.js. */
const duplicateNidInputSequences = new WeakMap();
App.DuplicateChecker = {
        async getSnapshot() {
            // Always prefer one fresh SQLite snapshot. Empty stores are valid and must
            // never fall back to stale in-memory globals from a previous transaction.
            const shared = typeof window !== 'undefined' && typeof window.BakryHF10NidDataProvider === 'function'
                ? await window.BakryHF10NidDataProvider()
                : null;
            if (shared && Array.isArray(shared.customers) && Array.isArray(shared.sales) && Array.isArray(shared.installments)) {
                return { customers: shared.customers, sales: shared.sales, installments: shared.installments };
            }
            const [customers, sales, installments] = await Promise.all([
                MotoDB.getAll('customers'), MotoDB.getAll('sales'), MotoDB.getAll('installments')
            ]);
            if (!Array.isArray(customers) || !Array.isArray(sales) || !Array.isArray(installments)) {
                throw new Error('تعذر تجهيز بيانات فحص الرقم القومي من SQLite.');
            }
            return { customers, sales, installments };
        },

        async checkNid(nid, options = {}) {
            if (!nid || typeof nid !== 'string') return null;
            const cleanNid = nid.trim();
            if (!/^\d{14}$/.test(cleanNid)) return null;

            const snapshot = options.snapshot || await this.getSnapshot();
            const customers = Array.isArray(snapshot.customers) ? snapshot.customers : [];
            const sales = Array.isArray(snapshot.sales) ? snapshot.sales : [];
            const installments = Array.isArray(snapshot.installments) ? snapshot.installments : [];
            const customersById = new Map(customers.map(customer => [Number(customer.id), customer]));
            const installmentsBySale = new Map();
            for (const installment of installments) {
                const saleKey = Number(installment.saleId);
                if (!installmentsBySale.has(saleKey)) installmentsBySale.set(saleKey, []);
                installmentsBySale.get(saleKey).push(installment);
            }

            const excludedCustomerId = Number(options.excludeCustomerId || 0);
            let matchingCustomers = customers.filter(customer => {
                const rawNid = App.Security.decrypt(customer.nid) || customer.nid || '';
                return String(rawNid).trim() === cleanNid && Number(customer.id) !== excludedCustomerId;
            });
            // When editing an unchanged guarantor, suppress only a single matching
            // identity record. Multiple matching customers remain visible as a real conflict.
            if (options.excludeMatchingCustomerIdentity === true && matchingCustomers.length === 1) matchingCustomers = [];
            const customerIds = new Set(matchingCustomers.map(customer => Number(customer.id)));
            const buyerSales = sales.filter(sale => customerIds.has(Number(sale.customerId)));

            const excludedGuarantorNid = String(options.excludeGuarantorNid || '').trim();
            const skipSameGuarantorIdentity = excludedGuarantorNid && cleanNid === excludedGuarantorNid;
            const guarantorSalesForSlot = slot => {
                if (skipSameGuarantorIdentity) return [];
                return sales.filter(sale => {
                    const raw = sale[`g${slot}_nid`];
                    return String(App.Security.decrypt(raw) || raw || '').trim() === cleanNid;
                });
            };
            const g1Sales = guarantorSalesForSlot(1);
            const g2Sales = guarantorSalesForSlot(2);
            const g3Sales = guarantorSalesForSlot(3);
            const today = getLocalDateISO();

            function analyzeSale(sale, role) {
                const cust = customersById.get(Number(sale.customerId));
                const custName = cust ? cust.name : (sale.customerName || 'عميل مسجل');
                const saleInsts = installmentsBySale.get(Number(sale.id)) || [];
                let isFinished = false, unpaidAmount = 0, unpaidCount = 0, overdueCount = 0;
                const totalInstCount = saleInsts.length;
                if (sale.type === 'cash') {
                    isFinished = true;
                } else if (saleInsts.length > 0) {
                    const unpaidInsts = saleInsts.filter(inst => inst.status !== 'paid');
                    unpaidCount = unpaidInsts.length;
                    unpaidAmount = unpaidInsts.reduce((sum, inst) => sum + (Number(inst.amount) || 0) - (Number(inst.paidAmount) || 0), 0);
                    overdueCount = unpaidInsts.filter(inst => inst.dueDate && inst.dueDate < today).length;
                    isFinished = unpaidCount === 0 || unpaidAmount <= 0;
                } else {
                    isFinished = sale.remainingAmount === 0 || !sale.remainingAmount;
                    unpaidAmount = Number(sale.remainingAmount) || 0;
                }
                return {
                    saleId: sale.id, invoiceNo: sale.invoiceNo, saleDate: sale.saleDate || '-',
                    branch: sale.branch || '-', type: sale.type, salePrice: Number(sale.salePrice) || 0,
                    role, buyerName: custName, isFinished, unpaidAmount: Math.max(0, unpaidAmount),
                    unpaidCount, overdueCount, totalInstCount
                };
            }

            const buyerRecords = buyerSales.map(sale => analyzeSale(sale, 'مشتري'));
            const g1Records = g1Sales.map(sale => analyzeSale(sale, 'ضامن أول'));
            const g2Records = g2Sales.map(sale => analyzeSale(sale, 'ضامن ثاني'));
            const g3Records = g3Sales.map(sale => analyzeSale(sale, 'ضامن ثالث'));
            const allRecords = [...buyerRecords, ...g1Records, ...g2Records, ...g3Records];
            const activeRecords = allRecords.filter(record => !record.isFinished);
            const finishedRecords = allRecords.filter(record => record.isFinished);
            return {
                nid: cleanNid, hasHistory: allRecords.length > 0, hasActiveDebts: activeRecords.length > 0,
                activeCount: activeRecords.length, finishedCount: finishedRecords.length, totalCount: allRecords.length,
                buyerRecords, g1Records, g2Records, g3Records, allRecords, activeRecords, finishedRecords
            };
        },

        clearInput(inputElem, alertContainerId) {
            if (inputElem) duplicateNidInputSequences.set(inputElem, (duplicateNidInputSequences.get(inputElem) || 0) + 1);
            const container = alertContainerId ? document.getElementById(alertContainerId) : null;
            if (container) { container.innerHTML = ''; container.classList.add('hidden'); }
            const credit = alertContainerId ? document.getElementById(`${alertContainerId}-hf9-credit`) : null;
            if (credit) { credit.innerHTML = ''; credit.classList.add('hidden'); }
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

            if (!/^\d{14}$/.test(nid)) {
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
