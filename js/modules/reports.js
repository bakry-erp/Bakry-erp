/* Bakry ERP V9.3.8 — Reports business module. Load after js/app.js. */
App.Reports = {
        activeReportTab: 'cashflow',

        switchReportTab: function(subTabId) {
            this.activeReportTab = subTabId;
            
            // Hide all subtab contents inside reports-page
            const contents = document.querySelectorAll('#reports-page .subtab-content');
            contents.forEach(c => {
                c.classList.add('hidden');
                c.classList.remove('active');
            });
            
            // Show selected subtab content
            const activeContent = document.getElementById(`rep-${subTabId}-content`);
            if (activeContent) {
                activeContent.classList.remove('hidden');
                activeContent.classList.add('active');
            }
            
            // Toggle active classes on tab buttons
            const buttons = document.querySelectorAll('#reports-page .sub-tab');
            buttons.forEach(btn => {
                btn.classList.remove('active');
            });
            const activeBtn = document.getElementById(`tab-rep-${subTabId}`);
            if (activeBtn) activeBtn.classList.add('active');

            this.calculateOnScreenReports();
        },

        render: function() {
            const today = new Date();
            const year = today.getFullYear();
            const monthStr = String(today.getMonth() + 1).padStart(2, '0');
            const firstDay = `${year}-${monthStr}-01`;
            const lastDay = new Date(year, today.getMonth() + 1, 0).toISOString().split('T')[0];

            // Set inputs
            document.getElementById('report-sales-from').value = firstDay;
            document.getElementById('report-sales-to').value = lastDay;
            document.getElementById('report-acc-from').value = firstDay;
            document.getElementById('report-acc-to').value = lastDay;

            // Set collector report date to today
            document.getElementById('rep-collector-date').value = getLocalDateISO(today);

            // Switch to the active subtab to trigger initial render
            this.switchReportTab(this.activeReportTab);
        },

        calculateOnScreenReports: async function() {
            const fromDate = document.getElementById('report-acc-from').value;
            const toDate = document.getElementById('report-acc-to').value;

            try {
                const sales = await (App.PageData?.get('sales') || MotoDB.getAll('sales'));
                const installments = await (App.PageData?.get('installments') || MotoDB.getAll('installments'));
                const rawUnits = await (App.PageData?.get('units') || MotoDB.getAll('units'));
                const savedLocalBranch = (window.BakryTenantStorage?.get('motomax_local_branch') || null) || '';
        const localBranch = BRANCHES.includes(savedLocalBranch) ? savedLocalBranch : (BRANCHES[0] || '');
        if (savedLocalBranch && !BRANCHES.includes(savedLocalBranch)) window.BakryTenantStorage?.remove('motomax_local_branch');
                const units = rawUnits.filter(u => u.branch === localBranch);
                const transactions = await (App.PageData?.get('transactions') || MotoDB.getAll('transactions'));
                const supplierDues = await (App.PageData?.get('supplier_dues') || MotoDB.getAll('supplier_dues'));
                const products = allProducts;
                const suppliers = allSuppliers;

                // 1. Profit & Loss calculation (filtered by date)
                let revenue = 0;
                let cogs = 0;
                let opExpenses = 0;

                // Cash sales in date range
                const cashSales = sales.filter(s => s.type === 'cash' && s.saleDate >= fromDate && s.saleDate <= toDate);
                cashSales.forEach(s => {
                    revenue += s.salePrice;
                });

                // Downpayments of installment sales in date range
                const instSales = sales.filter(s => s.type === 'installment' && s.saleDate >= fromDate && s.saleDate <= toDate);
                instSales.forEach(s => {
                    revenue += s.downpayment;
                });

                // Collected installments in date range
                const paidInsts = installments.filter(i => i.status === 'paid' && i.paidDate >= fromDate && i.paidDate <= toDate);
                paidInsts.forEach(i => {
                    revenue += i.paidAmount || i.amount;
                });

                // Other revenues
                const otherRevenues = transactions.filter(t => t.type === 'قبض' && t.category === 'إيرادات أخرى');
                otherRevenues.forEach(t => {
                    const txDateOnly = t.date.split(' ')[0];
                    if (txDateOnly >= fromDate && txDateOnly <= toDate) {
                        revenue += t.amount;
                    }
                });

                // COGS (Cost of sold units) in date range
                const salesInRange = sales.filter(s => s.saleDate >= fromDate && s.saleDate <= toDate);
                salesInRange.forEach(s => {
                    const u = units.find(unit => unit.id === s.unitId);
                    if (u) {
                        cogs += u.cost || 0;
                    }
                });

                // Operating Expenses
                const opTxs = transactions.filter(t => t.type === 'صرف' && ['مصاريف تشغيلية', 'رواتب وأجور', 'خدمات وصيانة', 'مصاريف أخرى'].includes(t.category));
                opTxs.forEach(t => {
                    const txDateOnly = t.date.split(' ')[0];
                    if (txDateOnly >= fromDate && txDateOnly <= toDate) {
                        opExpenses += t.amount;
                    }
                });

                const netProfit = revenue - cogs - opExpenses;

                // Update UI Financial summaries
                document.getElementById('report-pnl-revenue').textContent = revenue.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('report-pnl-cogs').textContent = cogs.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('report-pnl-expenses').textContent = opExpenses.toLocaleString('ar-EG') + " ج.م";
                
                const netEl = document.getElementById('report-pnl-net');
                netEl.textContent = netProfit.toLocaleString('ar-EG') + " ج.م";
                if (netProfit >= 0) {
                    netEl.className = "val text-emerald";
                } else {
                    netEl.className = "val text-crimson";
                }

                // Balance Sheet Card (Payables vs Receivables)
                let receivables = 0;
                let payables = 0;

                // Unpaid installments
                const unpaidInsts = installments.filter(i => i.status !== 'paid');
                unpaidInsts.forEach(i => {
                    receivables += i.amount;
                });

                // Unpaid supplier dues
                const unpaidDues = supplierDues.filter(d => d.status !== 'paid');
                unpaidDues.forEach(d => {
                    const remaining = d.totalAmount - d.paidAmount;
                    if (remaining > 0) {
                        payables += remaining;
                    }
                });

                const netBalance = receivables - payables;

                document.getElementById('report-bal-receivables').textContent = receivables.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('report-bal-payables').textContent = payables.toLocaleString('ar-EG') + " ج.م";
                
                const balNetEl = document.getElementById('report-bal-net');
                balNetEl.textContent = netBalance.toLocaleString('ar-EG') + " ج.م";
                if (netBalance >= 0) {
                    balNetEl.className = "val text-emerald";
                } else {
                    balNetEl.className = "val text-crimson";
                }

                // 2. Compute selected report content
                const today = new Date();
                const nowYear = today.getFullYear();
                const nowMonth = today.getMonth() + 1; // 1-indexed

                if (this.activeReportTab === 'cashflow') {
                    const monthsArabic = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
                    let cashFlowHtml = '';
                    
                    // Monthly average for expenses is disabled (set to 0)
                    const avgExpenses = 0;

                    for (let i = 0; i < 6; i++) {
                        const d = new Date();
                        d.setMonth(today.getMonth() + i);
                        const monthIndex = d.getMonth();
                        const yearVal = d.getFullYear();
                        const monthStr = `${yearVal}-${String(monthIndex + 1).padStart(2, '0')}`;
                        
                        // Expected collection: pending installments due in this month
                        const expectedCollection = installments
                            .filter(inst => inst.status !== 'paid' && inst.dueDate.startsWith(monthStr))
                            .reduce((sum, inst) => sum + inst.amount, 0);
                            
                        // Expected supplier payments: pending supplier dues in this month
                        const expectedSupplierPayments = supplierDues
                            .filter(sd => sd.status !== 'paid' && sd.dueDate.startsWith(monthStr))
                            .reduce((sum, sd) => sum + (sd.totalAmount - sd.paidAmount), 0);
                            
                        const net = expectedCollection - expectedSupplierPayments - avgExpenses;
                        const netClass = net >= 0 ? 'text-emerald' : 'text-crimson';
                        const netLabel = net >= 0 ? `فائض: ${net.toLocaleString('ar-EG')} ج.م` : `عجز: ${Math.abs(net).toLocaleString('ar-EG')} ج.م`;

                        cashFlowHtml += `
                            <tr>
                                <td><strong>${monthsArabic[monthIndex]} ${yearVal}</strong></td>
                                <td class="text-cyan font-bold">${expectedCollection.toLocaleString('ar-EG')} ج.م</td>
                                <td class="text-orange font-bold">${expectedSupplierPayments.toLocaleString('ar-EG')} ج.م</td>
                                <td class="text-muted">${avgExpenses.toLocaleString('ar-EG')} ج.م</td>
                                <td class="${netClass} font-bold">${netLabel}</td>
                            </tr>
                        `;
                    }
                    document.getElementById('rep-cashflow-table-body').innerHTML = cashFlowHtml;

                } else if (this.activeReportTab === 'collector') {
                    // Populate collector user list if empty
                    const selectEl = document.getElementById('rep-collector-user');
                    if (selectEl.options.length === 0) {
                        const users = [...new Set(installments.filter(i => i.paidDate).map(i => i.user || 'موظف حسابات'))];
                        if (!users.includes('Admin')) users.push('Admin');
                        if (!users.includes('موظف حسابات')) users.push('موظف حسابات');
                        
                        users.forEach(u => {
                            const opt = document.createElement('option');
                            opt.value = u;
                            opt.textContent = u;
                            selectEl.appendChild(opt);
                        });
                        selectEl.value = currentRole === 'admin' ? 'Admin' : 'موظف حسابات';
                    }

                    this.calculateCollectorReport();

                } else if (this.activeReportTab === 'profitability') {
                    let profitabilityHtml = '';
                    let periodTotalProfit = 0;

                    // Group sold units in date range by product brand
                    products.forEach(p => {
                        const soldUnits = units.filter(u => u.productId === p.id && u.status === 'مباع' && u.soldDate >= fromDate && u.soldDate <= toDate);
                        if (soldUnits.length > 0) {
                            let totalCost = 0;
                            let totalSalesVal = 0;
                            soldUnits.forEach(u => {
                                totalCost += u.cost || 0;
                                totalSalesVal += u.soldPrice || p.price;
                            });
                            const profit = totalSalesVal - totalCost;
                            periodTotalProfit += profit;
                            const margin = totalSalesVal > 0 ? ((profit / totalSalesVal) * 100).toFixed(1) : 0;

                            profitabilityHtml += `
                                <tr>
                                    <td><strong>${p.brand}</strong></td>
                                    <td>${soldUnits.length} وحدة</td>
                                    <td>${totalCost.toLocaleString('ar-EG')} ج.م</td>
                                    <td class="text-cyan font-bold">${totalSalesVal.toLocaleString('ar-EG')} ج.م</td>
                                    <td class="text-emerald font-bold">${profit.toLocaleString('ar-EG')} ج.م</td>
                                    <td class="text-orange font-bold">${margin}%</td>
                                </tr>
                            `;
                        }
                    });

                    if (profitabilityHtml === '') {
                        profitabilityHtml = `<tr><td colspan="6" class="text-center text-muted">لا يوجد مبيعات دراجات نارية مسجلة خلال الفترة المحددة.</td></tr>`;
                    }
                    document.getElementById('rep-profitability-table-body').innerHTML = profitabilityHtml;
                    document.getElementById('rep-profit-month-total').textContent = periodTotalProfit.toLocaleString('ar-EG') + " ج.م";

                } else if (this.activeReportTab === 'inventory') {
                    let inventoryHtml = '';
                    products.forEach(p => {
                        const available = units.filter(u => u.productId === p.id && u.status === 'متاح');
                        const count = available.length;
                        const totalCostVal = available.reduce((sum, u) => sum + (u.cost || 0), 0);
                        
                        let statusClass = 'success';
                        let statusLabel = 'ممتاز';
                        let alertBadge = '<span class="badge-status success"><i class="fa-solid fa-check"></i> مخزون كافٍ</span>';

                        if (count === 0) {
                            statusClass = 'danger';
                            statusLabel = 'نفذ بالكامل';
                            alertBadge = '<span class="badge-status danger"><i class="fa-solid fa-triangle-exclamation"></i> نفذ المخزون!</span>';
                        } else if (count < 3) {
                            statusClass = 'warning';
                            statusLabel = 'قرب النفاد';
                            alertBadge = '<span class="badge-status danger"><i class="fa-solid fa-bell"></i> أعد الطلب (أقل من 3)</span>';
                        }

                        inventoryHtml += `
                            <tr>
                                <td><strong>${p.brand}</strong></td>
                                <td class="font-bold text-cyan">${count} قطعة</td>
                                <td>${totalCostVal.toLocaleString('ar-EG')} ج.م</td>
                                <td><span class="badge-status ${statusClass}">${statusLabel}</span></td>
                                <td>${alertBadge}</td>
                            </tr>
                        `;
                    });

                    document.getElementById('rep-inventory-table-body').innerHTML = inventoryHtml;

                } else if (this.activeReportTab === 'inventoryage') {
                    const available = units.filter(u => u.status === 'متاح');
                    const totalAvailableCount = available.length || 1;
                    
                    let age0to90Count = 0;
                    let age91to180Count = 0;
                    let age180PlusCount = 0;
                    
                    let age0to90Cost = 0;
                    let age91to180Cost = 0;
                    let age180PlusCost = 0;

                    const todayTime = today.getTime();

                    available.forEach(u => {
                        const pDate = u.purchaseDate ? new Date(u.purchaseDate) : new Date('2026-04-01');
                        const ageInDays = Math.floor((todayTime - pDate.getTime()) / (1000 * 60 * 60 * 24));
                        
                        if (ageInDays > 180) {
                            age180PlusCount++;
                            age180PlusCost += u.cost || 0;
                        } else if (ageInDays > 90) {
                            age91to180Count++;
                            age91to180Cost += u.cost || 0;
                        } else {
                            age0to90Count++;
                            age0to90Cost += u.cost || 0;
                        }
                    });

                    const ageHtml = `
                        <tr>
                            <td><strong>بضاعة حديثة (أقل من 90 يوم)</strong></td>
                            <td class="font-bold text-emerald">${age0to90Count} دراجات</td>
                            <td>${age0to90Cost.toLocaleString('ar-EG')} ج.م</td>
                            <td class="text-cyan font-bold">${Math.round((age0to90Count / totalAvailableCount) * 100)}%</td>
                        </tr>
                        <tr>
                            <td><strong>بضاعة راكدة نسبياً (91 - 180 يوم)</strong></td>
                            <td class="font-bold text-orange">${age91to180Count} دراجات</td>
                            <td class="text-orange font-bold">${age91to180Cost.toLocaleString('ar-EG')} ج.م</td>
                            <td class="text-orange font-bold">${Math.round((age91to180Count / totalAvailableCount) * 100)}%</td>
                        </tr>
                        <tr>
                            <td><strong>بضاعة راكدة جداً (أكثر من 180 يوم)</strong></td>
                            <td class="font-bold text-crimson">${age180PlusCount} دراجات</td>
                            <td class="text-crimson font-bold">${age180PlusCost.toLocaleString('ar-EG')} ج.م</td>
                            <td class="text-crimson font-bold">${Math.round((age180PlusCount / totalAvailableCount) * 100)}%</td>
                        </tr>
                    `;
                    document.getElementById('rep-inventoryage-table-body').innerHTML = ageHtml;

                } else if (this.activeReportTab === 'suppliers') {
                    let suppliersHtml = '';
                    for (let s of suppliers) {
                        const dues = supplierDues.filter(d => d.supplierId === s.id);
                        
                        let totalPurchased = 0;
                        let totalPaid = 0;
                        dues.forEach(d => {
                            totalPurchased += d.totalAmount;
                            totalPaid += d.paidAmount;
                        });
                        const remaining = totalPurchased - totalPaid;

                        // Find latest payment transaction details
                        const supTx = transactions
                            .filter(t => t.type === 'صرف' && t.refId && dues.some(d => d.id === t.refId))
                            .sort((a, b) => b.id - a.id)[0];
                            
                        let lastPayStr = 'لا يوجد دفعات.';
                        if (supTx) {
                            lastPayStr = `${window.BakryDateFields?.formatDate(supTx.date) || supTx.date} بقيمة (${supTx.amount.toLocaleString('ar-EG')} ج.م)`;
                        }

                        suppliersHtml += `
                            <tr>
                                <td><strong>${s.code}</strong></td>
                                <td><strong>${s.name}</strong></td>
                                <td>${totalPurchased.toLocaleString('ar-EG')} ج.م</td>
                                <td class="text-emerald font-bold">${totalPaid.toLocaleString('ar-EG')} ج.م</td>
                                <td class="font-bold text-${remaining > 0 ? 'crimson' : 'emerald'}">${remaining.toLocaleString('ar-EG')} ج.م</td>
                                <td><span class="text-muted text-xs">${lastPayStr}</span></td>
                            </tr>
                        `;
                    }
                    document.getElementById('rep-suppliers-table-body').innerHTML = suppliersHtml;
                }

            } catch (err) {
                console.error("Error calculating on-screen reports:", err);
            }
        },

        calculateCollectorReport: async function() {
            try {
                const selectedCollector = document.getElementById('rep-collector-user').value;
                const selectedDate = document.getElementById('rep-collector-date').value;
                const tableBody = document.getElementById('rep-collector-table-body');
                tableBody.innerHTML = '';

                const sales = await (App.PageData?.get('sales') || MotoDB.getAll('sales'));
                const installments = await (App.PageData?.get('installments') || MotoDB.getAll('installments'));
                const transactions = await (App.PageData?.get('transactions') || MotoDB.getAll('transactions'));

                // Filter installments collected by this collector on this date
                const filteredInsts = installments.filter(i => 
                    i.status === 'paid' && 
                    i.paidDate === selectedDate && 
                    (i.user === selectedCollector || (!i.user && selectedCollector === 'موظف حسابات'))
                );

                let totalCollected = 0;
                const uniqueCustIds = new Set();
                let tableHtml = '';

                for (let inst of filteredInsts) {
                    const cust = allCustomers.find(c => c.id === inst.customerId);
                    const sale = sales.find(s => s.id === inst.saleId);
                    
                    totalCollected += (inst.paidAmount || inst.amount);
                    uniqueCustIds.add(inst.customerId);

                    // Try to find if transaction has a specific paymentMethod (e.g. Cash vs Bank)
                    const tx = transactions.find(t => t.type === 'قبض' && t.category === 'قسط شهري' && !t.reversedAt && !t.reversedByTransactionId && t.refId === sale?.id && t.description.includes(`القسط رقم (${inst.installmentNumber})`));
                    const method = tx ? tx.paymentMethod : 'نقدي';

                    tableHtml += `
                        <tr>
                            <td><strong>${cust ? cust.name : 'عميل غير مسجل'}</strong></td>
                            <td><strong class="text-cyan">${sale ? sale.invoiceNo : '-'}</strong></td>
                            <td>قسط ${inst.installmentNumber}</td>
                            <td><span class="badge-status ${method === 'بنك' ? 'success' : 'cyan'}">${method}</span></td>
                            <td class="font-bold text-emerald">${(inst.paidAmount || inst.amount).toLocaleString('ar-EG')} ج.م</td>
                            <td>${window.BakryDateFields?.formatDate(inst.paidDate) || inst.paidDate}</td>
                        </tr>
                    `;
                }

                if (filteredInsts.length === 0) {
                    tableHtml = `<tr><td colspan="6" class="text-center text-muted">لا يوجد أي تحصيلات مسجلة لهذا المحصل في هذا اليوم.</td></tr>`;
                }
                tableBody.innerHTML = tableHtml;

                // Deliveries to treasury (Sum of transactions of category 'قسط شهري' and type 'قبض' by this user on this day)
                const deliveredSum = transactions
                    .filter(t => t.type === 'قبض' && t.category === 'قسط شهري' && !t.reversedAt && !t.reversedByTransactionId && t.user === selectedCollector && t.date.startsWith(selectedDate))
                    .reduce((sum, t) => sum + t.amount, 0);

                document.getElementById('rep-collector-total-collected').textContent = totalCollected.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('rep-collector-cust-count').textContent = uniqueCustIds.size + " عملاء";
                document.getElementById('rep-collector-delivered').textContent = deliveredSum.toLocaleString('ar-EG') + " ج.م";

            } catch (err) {
                console.error("Collector Report Calculation Error:", err);
            }
        },

        triggerExcelDownload: function(sheetJsonData, sheetName, fileName) {
            if (sheetJsonData.length === 0) {
                alert("تنبيه: لا توجد بيانات مسجلة لتصديرها حالياً!");
                return;
            }
            const ws = XLSX.utils.json_to_sheet(sheetJsonData);
            ws['!dir'] = 'rtl';
            
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, sheetName);
            XLSX.writeFile(wb, `${fileName}_${getLocalDateISO()}.xlsx`);
        },

        exportCustomers: async function() {
            const data = allCustomers.map(c => ({
                'كود العميل': c.code,
                'الاسم الكامل': c.name,
                'رقم الموبايل': c.phone,
                'الرقم القومي (البطاقة)': c.nid,
                'محل الإقامة والسكن': c.address,
                'نوع المعاملة المبرمة': c.type === 'cash' ? 'كاش نقدي' : 'تقسيط أقساط',
                'ملاحظات': c.notes || 'لا يوجد'
            }));
            this.triggerExcelDownload(data, "العملاء والضامنين", "تقرير_العملاء");
        },

        exportSuppliers: async function() {
            const data = allSuppliers.map(s => ({
                'كود المورد': s.code,
                'اسم المورد/الشركة': s.name,
                'رقم الهاتف': s.phone,
                'السجل التجاري/البطاقة': s.nid,
                'العنوان بالتفصيل': s.address,
                'نوع المورد': s.type,
                'ملاحظات': s.notes || 'لا يوجد'
            }));
            this.triggerExcelDownload(data, "الموردين والشركات", "تقرير_الموردين");
        },

        exportSales: async function() {
            const fromDate = document.getElementById('report-sales-from').value;
            const toDate = document.getElementById('report-sales-to').value;

            const sales = await (App.PageData?.get('sales') || MotoDB.getAll('sales'));
            const filtered = sales.filter(s => s.saleDate >= fromDate && s.saleDate <= toDate);

            const data = [];
            for (let s of filtered) {
                const cust = allCustomers.find(c => c.id === s.customerId);
                const unit = allUnits.find(u => u.id === s.unitId);
                const prod = unit ? allProducts.find(p => p.id === unit.productId) : null;

                data.push({
                    'رقم الفاتورة': s.invoiceNo,
                    'تاريخ البيع': s.saleDate,
                    'الفرع المباع منه': s.branch || '-',
                    'اسم العميل المشتري': cust ? cust.name : 'عميل غير مسجل',
                    'رقم هاتف العميل': cust ? cust.phone : '-',
                    'نوع البيع': s.type === 'cash' ? 'كاش' : 'تقسيط',
                    'الماركة والنوع': prod ? prod.brand : '-',
                    'رقم الشاسيه': unit ? unit.chassis : '-',
                    'رقم الموتور': unit ? unit.motor : '-',
                    'سعر الفاتورة الفعلي': s.salePrice,
                    'المقدم المدفوع': s.type === 'installment' ? s.downpayment : 0,
                    'عدد أشهر القسط': s.type === 'installment' ? s.months : 0,
                    'القسط الشهري': s.type === 'installment' ? s.monthlyPayment : 0,
                    'المتبقي بالأقساط': s.type === 'installment' ? s.remainingAmount : 0,
                    'الضامن الأول': s.type === 'installment' ? s.g1_name : '-',
                    'الضامن الثاني': s.type === 'installment' ? s.g2_name : '-',
                    'ملاحظات': s.notes || 'لا يوجد'
                });
            }
            this.triggerExcelDownload(data, "حركة المبيعات بالفروع", "تقرير_المبيعات_التاريخي");
        },

        exportStock: async function() {
            const data = [];
            for (let u of allUnits) {
                const prod = allProducts.find(p => p.id === u.productId);
                const unitSupId = u.supplierId || (prod ? prod.supplierId : null);
                const sup = unitSupId ? allSuppliers.find(s => s.id === unitSupId) : null;

                data.push({
                    'كود الموديل': prod ? prod.code : '-',
                    'الماركة والنوع': prod ? prod.brand : '-',
                    'رقم الشاسيه': u.chassis,
                    'رقم الموتور': u.motor,
                    'اللون الخارجي': u.color,
                    'الفرع المستودع': u.branch || '-',
                    'تكلفة الشراء': u.cost,
                    'حالة القطعة': u.status,
                    'سعر البيع الفعلي': u.soldPrice || 'لم تبع',
                    'تاريخ البيع': u.soldDate || 'غير مباع',
                    'المورد المعتمد للقطعة': sup ? sup.name : '-'
                });
            }
            this.triggerExcelDownload(data, "المخزون والقطع بالفروع", "تقرير_المخزون_الكامل");
        },

        exportInstallments: async function() {
            const installments = await (App.PageData?.get('installments') || MotoDB.getAll('installments'));
            installments.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '') || (a.installmentNumber || 0) - (b.installmentNumber || 0));
            const data = [];

            for (let inst of installments) {
                const cust = allCustomers.find(c => c.id === inst.customerId);
                const sale = await MotoDB.getById('sales', inst.saleId);
                const unit = allUnits.find(u => u.id === sale.unitId);

                data.push({
                    'رقم العقد الفاتورة': sale ? sale.invoiceNo : '-',
                    'اسم العميل المشتري': cust ? cust.name : '-',
                    'رقم هاتف العميل': cust ? cust.phone : '-',
                    'الفرع': sale ? sale.branch : '-',
                    'شاسيه الدراجة': unit ? unit.chassis : '-',
                    'رقم القسط': inst.installmentNumber,
                    'قيمة القسط': inst.amount,
                    'تاريخ استحقاق القسط': inst.dueDate,
                    'حالة القسط': inst.status === 'paid' ? 'مسدد' : inst.status === 'overdue' ? 'متأخر ومستحق فورا' : 'مستحق قادماً',
                    'تاريخ التحصيل الفعلي': inst.paidDate || '-',
                    'مبلغ السداد الفعلي': inst.paidAmount || 0,
                    'الضامن الأول': sale ? sale.g1_name : '-',
                    'ملاحظات': inst.notes || '-'
                });
            }
            this.triggerExcelDownload(data, "الأقساط والمتابعة", "تقرير_الأقساط_الكامل");
        },

        exportAccounting: async function() {
            const fromDate = document.getElementById('report-acc-from').value;
            const toDate = document.getElementById('report-acc-to').value;

            const txs = await (App.PageData?.get('transactions') || MotoDB.getAll('transactions'));
            const filtered = txs.filter(t => {
                const txDateOnly = t.date.split(' ')[0];
                return txDateOnly >= fromDate && txDateOnly <= toDate;
            });

            const data = filtered.map(t => ({
                'رقم السند': t.code,
                'التاريخ والوقت': t.date,
                'نوع السند (قبض/صرف)': t.type,
                'بند وتصنيف المعاملة': t.category,
                'قيمة المبلغ': t.amount,
                'البيان والتفاصيل': t.description,
                'الموظف': t.user
            }));

            this.triggerExcelDownload(data, "حركة الخزينة التفصيلية", "تقرير_الخزينة");
        }
    };
