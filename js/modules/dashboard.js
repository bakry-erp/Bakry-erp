/* Bakry ERP V9.4.21 R6.5 HF65 — Dashboard business module. Load after js/app.js. */
App.Dashboard = {
        _renderSequence: 0,
        render: async function() {
            const renderSequence = ++this._renderSequence;
            const snapshot = await MotoDB.getSnapshot(['sales', 'transactions', 'installments', 'supplier_dues', 'customers']);
            if (renderSequence !== this._renderSequence || !document.getElementById('dashboard-page')?.classList.contains('active')) return;
            const { sales, transactions: txs, installments, supplier_dues: supplierDues, customers } = snapshot;
            
            const customerStats = window.BakryCustomerInstallmentStatus?.summarizeCustomers(customers, sales, installments);
            if (customerStats) {
                const formatCount = value => Number(value || 0).toLocaleString('ar-EG');
                const total = document.getElementById('dashboard-customer-total');
                const remaining = document.getElementById('dashboard-customer-remaining');
                const paid = document.getElementById('dashboard-customer-paid');
                const cashOnly = document.getElementById('dashboard-customer-cash-only');
                if (total) total.textContent = formatCount(customerStats.totalCustomers);
                if (remaining) remaining.textContent = formatCount(customerStats.customersWithRemaining);
                if (paid) paid.textContent = formatCount(customerStats.customersWithCompletedContracts ?? customerStats.customersFullyPaid);
                if (cashOnly) cashOnly.textContent = formatCount(customerStats.customersCashOnly);
                const stamp = document.getElementById('dashboard-customer-stats-status');
                if (stamp) {
                    const gap = customerStats.customersUnclassified;
                    const gapText = gap
                        ? ` — غير مصنف: <button type="button" class="hf9-dashboard-status-link" onclick="App.HF9Features.openUnclassified('all')">${formatCount(gap)}</button> (بدون مبيعات: <button type="button" class="hf9-dashboard-status-link" onclick="App.HF9Features.openUnclassified('no-sales')">${formatCount(customerStats.customersWithoutSales)}</button>، عقود تحتاج مراجعة: <button type="button" class="hf9-dashboard-status-link" onclick="App.HF9Features.openUnclassified('unresolved-installment-contract')">${formatCount(customerStats.customersWithUnresolvedInstallments)}</button>، اختلاف تطابق الرصيد: <button type="button" class="hf9-dashboard-status-link" onclick="App.HF9Features.openUnclassified('balance-mismatch')">${formatCount(customerStats.customersWithBalanceMismatch)}</button>، نوع بيع غير معروف: <button type="button" class="hf9-dashboard-status-link" onclick="App.HF9Features.openUnclassified('unknown-sale-type')">${formatCount(customerStats.customersWithUnknownSaleType)}</button>)`
                        : ' — كل العملاء مصنفون دون تداخل';
                    const integrityText = customerStats.classificationIsDisjoint && customerStats.classificationDifference === 0
                        ? ' — إجمالي التصنيفات مطابق للإجمالي'
                        : ` — يلزم مراجعة المطابقة (فرق ${formatCount(customerStats.classificationDifference)})`;
                    stamp.innerHTML = `إحصائيات مباشرة من SQLite${gapText}${integrityText}`;
                    stamp.title = `مبيعات يتيمة غير مرتبطة بعميل: ${customerStats.orphanSalesCount}`;
                }
            }

            const now = new Date();
            const currentYear = now.getFullYear();
            const currentMonth = now.getMonth() + 1; // 1-indexed
            const monthPrefix = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
            const todayStr = getLocalDateISO(now);

            // 1-4. Live dashboard KPIs (computed from the same SQLite snapshot).
            // Keep these calculations local to this render to avoid a second database read.
            const liveMetrics = window.BakryLiveMetrics;
            const salesMetrics = liveMetrics?.calculateSales?.(sales, now);
            if (salesMetrics) {
                document.getElementById('metric-sales-month-count').textContent = salesMetrics.monthCount.toLocaleString('ar-EG') + " قطعة";
                document.getElementById('metric-sales-year-count').textContent = salesMetrics.yearCount.toLocaleString('ar-EG') + " قطعة";
                document.getElementById('metric-sales-total-value').textContent = liveMetrics.formatMoney(salesMetrics.totalValue);
                document.getElementById('metric-sales-monthly-avg').textContent = liveMetrics.formatMoney(salesMetrics.monthlyAverage);
                const branchCount = document.getElementById('metric-sales-branches');
                const branchDetails = document.getElementById('metric-sales-branches-detail');
                if (branchCount) branchCount.textContent = `${salesMetrics.branchCount.toLocaleString('ar-EG')} فرع`;
                if (branchDetails) {
                    branchDetails.textContent = salesMetrics.branches.slice(0, 4).map(item => `${item.name}: ${liveMetrics.formatMoney(item.value)} (${item.count.toLocaleString('ar-EG')} عملية)`).join(' • ') || 'لا توجد مبيعات مسجلة حسب الفرع';
                    branchDetails.title = salesMetrics.branches.map(item => `${item.name}: ${liveMetrics.formatMoney(item.value)} — ${item.count.toLocaleString('ar-EG')} عملية`).join('\n');
                }
            } else {
                const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                const monthSales = sales.filter(s => String(s.saleDate || '').startsWith(monthPrefix));
                const yearSales = sales.filter(s => String(s.saleDate || '').startsWith(String(now.getFullYear())));
                const totalSalesSum = sales.reduce((sum, sale) => sum + (Number(sale.salePrice) || 0), 0);
                const distinctMonths = [...new Set(sales.map(s => String(s.saleDate || '').substring(0, 7)).filter(Boolean))].length || 1;
                document.getElementById('metric-sales-month-count').textContent = monthSales.length.toLocaleString('ar-EG') + " قطعة";
                document.getElementById('metric-sales-year-count').textContent = yearSales.length.toLocaleString('ar-EG') + " قطعة";
                document.getElementById('metric-sales-total-value').textContent = totalSalesSum.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('metric-sales-monthly-avg').textContent = (totalSalesSum / distinctMonths).toLocaleString('ar-EG') + " ج.م";
            }

            const installmentMetrics = liveMetrics?.calculateInstallments?.(installments);
            if (installmentMetrics) {
                document.getElementById('metric-inst-total-due').textContent = liveMetrics.formatMoney(installmentMetrics.totalDue);
                document.getElementById('metric-inst-collected').textContent = liveMetrics.formatMoney(installmentMetrics.collected);
                document.getElementById('metric-inst-remaining').textContent = liveMetrics.formatMoney(installmentMetrics.remaining);
            } else {
                const instTotalDue = installments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
                const instCollected = installments.reduce((sum, item) => {
                    const amount = Math.max(0, Number(item.amount) || 0);
                    const paid = item.paidAmount == null
                        ? (String(item.status || '').toLowerCase() === 'paid' ? amount : 0)
                        : Math.min(amount, Math.max(0, Number(item.paidAmount) || 0));
                    return sum + paid;
                }, 0);
                document.getElementById('metric-inst-total-due').textContent = instTotalDue.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('metric-inst-collected').textContent = instCollected.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('metric-inst-remaining').textContent = Math.max(0, instTotalDue - instCollected).toLocaleString('ar-EG') + " ج.م";
            }

            const treasuryMetrics = liveMetrics?.calculateTreasury?.(txs);
            if (treasuryMetrics) {
                document.getElementById('metric-treasury-balance').textContent = liveMetrics.formatMoney(treasuryMetrics.safeBalance);
                document.getElementById('metric-treasury-cash').textContent = liveMetrics.formatMoney(treasuryMetrics.cashBalance);
                document.getElementById('metric-treasury-bank').textContent = liveMetrics.formatMoney(treasuryMetrics.bankBalance);
            } else {
                let treasuryBalance = 0, treasuryCash = 0, treasuryBank = 0;
                txs.forEach(t => {
                    const amount = Number(t.amount) || 0;
                    const isBank = /بنك|بنكي|فيزا|visa|bank|card/i.test(String(t.paymentMethod || ''));
                    const direction = String(t.type || '') === 'قبض' ? 1 : -1;
                    treasuryBalance += direction * amount;
                    if (isBank) treasuryBank += direction * amount; else treasuryCash += direction * amount;
                });
                document.getElementById('metric-treasury-balance').textContent = treasuryBalance.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('metric-treasury-cash').textContent = treasuryCash.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('metric-treasury-bank').textContent = treasuryBank.toLocaleString('ar-EG') + " ج.م";
            }

            const supplierMetrics = liveMetrics?.calculateSupplierDues?.(supplierDues, now);
            if (supplierMetrics) {
                document.getElementById('metric-suppliers-total-due').textContent = liveMetrics.formatMoney(supplierMetrics.totalDue);
                document.getElementById('metric-suppliers-due-month').textContent = liveMetrics.formatMoney(supplierMetrics.dueThisMonth);
            } else {
                const suppliersTotalDue = supplierDues.reduce((sum, due) => sum + Math.max(0, (Number(due.totalAmount) || 0) - (Number(due.paidAmount) || 0)), 0);
                const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                const suppliersDueMonth = supplierDues.reduce((sum, due) => String(due.dueDate || '').startsWith(monthPrefix)
                    ? sum + Math.max(0, (Number(due.totalAmount) || 0) - (Number(due.paidAmount) || 0)) : sum, 0);
                document.getElementById('metric-suppliers-total-due').textContent = suppliersTotalDue.toLocaleString('ar-EG') + " ج.م";
                document.getElementById('metric-suppliers-due-month').textContent = suppliersDueMonth.toLocaleString('ar-EG') + " ج.م";
            }

            // 5. Showroom Health Indicator
            const overdueData = installments.reduce((acc, inst) => {
                if (inst.status === 'overdue' || (inst.status === 'pending' && inst.dueDate < todayStr)) {
                    acc.overdueCount++; acc.overdueSum += Number(inst.amount) || 0;
                }
                return acc;
            }, { overdueCount: 0, overdueSum: 0 });
            
            // 6. Smart Alerts Calculations & Rendering
            const alertContainer = document.getElementById('smart-alerts-container');
            const alertBadge = document.getElementById('dashboard-alerts-count-badge');
            if (alertContainer) {
                alertContainer.innerHTML = '';
            }
            
            const alertsHtml = [];
            let activeAlertCount = 0;

            // Traffic Letters & Licensing Alerts (Critical: 12+ business days, Approaching: 9-11 business days)
            const allSalesData = sales;
            const criticalTrafficLetters = [];
            const approachingTrafficLetters = [];

            allSalesData.forEach(sale => {
                if (sale.traffic_letter_status !== 'received' && sale.saleDate) {
                    const busDays = App.Traffic.calculateBusinessDays(sale.saleDate, todayStr);
                    const cust = allCustomers.find(c => c.id === sale.customerId);
                    const unit = allUnits.find(u => u.id === sale.unitId);
                    const prod = unit ? allProducts.find(p => p.id === unit.productId) : null;
                    const itemInfo = {
                        sale,
                        customerName: cust ? cust.name : 'عميل',
                        customerPhone: cust ? cust.phone : '',
                        vehicleName: prod ? `${prod.brand || ''} (${prod.year || ''})` : 'مركبة',
                        chassis: unit ? (unit.chassis || '-') : '-',
                        busDays: busDays,
                        remainingDays: Math.max(0, 12 - busDays)
                    };
                    if (busDays >= 12) {
                        criticalTrafficLetters.push(itemInfo);
                    } else if (busDays >= 9) {
                        approachingTrafficLetters.push(itemInfo);
                    }
                }
            });

            // Update sidebar traffic badge
            const sidebarTrafficBadge = document.getElementById('sidebar-traffic-badge');
            if (sidebarTrafficBadge) {
                if (criticalTrafficLetters.length > 0) {
                    sidebarTrafficBadge.textContent = criticalTrafficLetters.length;
                    sidebarTrafficBadge.style.display = 'inline-block';
                } else {
                    sidebarTrafficBadge.style.display = 'none';
                }
            }

            // Critical Traffic Letters Alert Card
            if (criticalTrafficLetters.length > 0) {
                activeAlertCount++;
                const letterChips = criticalTrafficLetters.slice(0, 4).map(item => `
                    <div class="smart-alert-chip" onclick="App.switchTab('traffic'); App.Traffic.openModal(${item.sale.id});" style="cursor: pointer;" title="اضغط لتسجيل استلام الجواب">
                        <span class="model-name"><strong>${item.customerName}</strong> (${item.vehicleName} - شاسيه: ${item.chassis})</span>
                        <span class="stock-pill out" style="background: rgba(239, 68, 68, 0.2); color: #f87171;">مر ${item.busDays} يوم عمل (حرج)</span>
                    </div>
                `).join('');

                alertsHtml.push(`
                    <div class="smart-alert-card danger" style="border-right: 4px solid var(--crimson);">
                        <div class="smart-alert-header">
                            <div class="smart-alert-title" onclick="App.switchTab('traffic'); App.Traffic.setFilter('critical');" style="cursor: pointer;">
                                <i class="fa-solid fa-id-card-clip text-crimson animate-pulse"></i>
                                <span>جوابات وإخطارات مرور متأخرة (تجاوزت 12 يوم عمل)</span>
                            </div>
                            <span class="smart-alert-badge badge-danger-soft">${criticalTrafficLetters.length} جواب حرج</span>
                        </div>
                        <div style="font-size: 11.5px; margin-bottom: 6px; color: var(--text-secondary);">
                            حان موعد مطالبة الشركة المصنعة واستلام أوراق الترخيص للعملاء:
                        </div>
                        <div class="smart-alert-chips">
                            ${letterChips}
                        </div>
                        ${criticalTrafficLetters.length > 4 ? `<div style="text-align: left; margin-top: 6px;"><a href="#traffic" onclick="App.switchTab('traffic'); App.Traffic.setFilter('critical');" class="text-orange text-xs" style="text-decoration: underline;">عرض باقي الجوابات الحرجة (${criticalTrafficLetters.length})...</a></div>` : ''}
                    </div>
                `);
            }

            // Approaching Traffic Letters Alert Card
            if (approachingTrafficLetters.length > 0) {
                activeAlertCount++;
                alertsHtml.push(`
                    <div class="smart-alert-card warning" style="border-right: 4px solid var(--amber);">
                        <div class="smart-alert-header">
                            <div class="smart-alert-title" onclick="App.switchTab('traffic'); App.Traffic.setFilter('approaching');" style="cursor: pointer;">
                                <i class="fa-solid fa-hourglass-half text-orange"></i>
                                <span>جوابات وإخطارات مرور تقترب من موعد الإصدار (باقي 1 - 3 أيام)</span>
                            </div>
                            <span class="smart-alert-badge badge-warning-soft">${approachingTrafficLetters.length} جواب قيد المتابعة</span>
                        </div>
                        <div style="font-size: 11.5px; opacity: 0.9;">
                            مطلوب تجهيز بيانات ومتابعة المصانع بالجوابات فور اكتمال الـ 12 يوم عمل.
                        </div>
                    </div>
                `);
            }

            // Overdue Installments (Urgent)
            if (overdueData.overdueCount > 0) {
                activeAlertCount++;
                alertsHtml.push(`
                    <div class="smart-alert-card danger">
                        <div class="smart-alert-header">
                            <div class="smart-alert-title">
                                <i class="fa-solid fa-circle-exclamation text-crimson"></i>
                                <span>أقساط متأخرة واجبة التحصيل فوراً</span>
                            </div>
                            <span class="smart-alert-badge badge-danger-soft">${overdueData.overdueCount} قسط متأخر</span>
                        </div>
                        <div style="font-size: 11.5px; opacity: 0.9;">
                            إجمالي المبالغ المتأخرة: <strong style="color: #f87171;">${overdueData.overdueSum.toLocaleString('ar-EG')} ج.م</strong>
                        </div>
                    </div>
                `);
            }

            // Installments Due Today
            const dueTodayCount = installments.filter(i => i.status === 'pending' && i.dueDate === todayStr).length;
            if (dueTodayCount > 0) {
                activeAlertCount++;
                alertsHtml.push(`
                    <div class="smart-alert-card danger">
                        <div class="smart-alert-header">
                            <div class="smart-alert-title">
                                <i class="fa-solid fa-file-invoice-dollar text-crimson"></i>
                                <span>أقساط وإيصالات مستحقة السداد اليوم</span>
                            </div>
                            <span class="smart-alert-badge badge-danger-soft">${dueTodayCount} مستحق اليوم</span>
                        </div>
                    </div>
                `);
            }

            // Installments Due Soon (within 3 days)
            const threeDaysLaterDate = new Date(now);
            threeDaysLaterDate.setDate(threeDaysLaterDate.getDate() + 3);
            const threeDaysLater = getLocalDateISO(threeDaysLaterDate);
            const dueSoonInsts = installments.filter(i => i.status === 'pending' && i.dueDate > todayStr && i.dueDate <= threeDaysLater);
            if (dueSoonInsts.length > 0) {
                activeAlertCount++;
                alertsHtml.push(`
                    <div class="smart-alert-card warning">
                        <div class="smart-alert-header">
                            <div class="smart-alert-title">
                                <i class="fa-solid fa-triangle-exclamation text-orange"></i>
                                <span>أقساط تقترب من موعد الاستحقاق (خلال 3 أيام)</span>
                            </div>
                            <span class="smart-alert-badge badge-warning-soft">${dueSoonInsts.length} عميل</span>
                        </div>
                    </div>
                `);
            }

            // Supplier dues in 7 days
            const sevenDaysLaterDate = new Date(now);
            sevenDaysLaterDate.setDate(sevenDaysLaterDate.getDate() + 7);
            const sevenDaysLater = getLocalDateISO(sevenDaysLaterDate);
            const dueSoonSuppliers = supplierDues.filter(d => d.status !== 'paid' && d.dueDate >= todayStr && d.dueDate <= sevenDaysLater);
            if (dueSoonSuppliers.length > 0) {
                activeAlertCount++;
                const totalDueSoonSupAmount = dueSoonSuppliers.reduce((sum, d) => sum + (d.totalAmount - d.paidAmount), 0);
                alertsHtml.push(`
                    <div class="smart-alert-card warning">
                        <div class="smart-alert-header">
                            <div class="smart-alert-title">
                                <i class="fa-solid fa-truck-field text-orange"></i>
                                <span>مستحقات للموردين تقترب من الاستحقاق (خلال أسبوع)</span>
                            </div>
                            <span class="smart-alert-badge badge-warning-soft">${totalDueSoonSupAmount.toLocaleString('ar-EG')} ج.م</span>
                        </div>
                        <div style="font-size: 11.5px; opacity: 0.9;">
                            عدد الفواتير المستحقة قريباً: <strong>${dueSoonSuppliers.length} فاتورة</strong>
                        </div>
                    </div>
                `);
            }

            // Stock Alerts: Out of Stock (0) vs Critical Low Stock (1)
            const outOfStockProducts = [];
            const criticalLowStockProducts = [];
            
            allProducts.forEach(p => {
                const count = allUnits.filter(u => u.productId === p.id && u.status === 'متاح').length;
                const modelLabel = `${p.brand || ''} (${p.year || ''}) - ${p.cc || ''}`.trim();
                if (count === 0) {
                    outOfStockProducts.push({ name: modelLabel, count: 0 });
                } else if (count === 1) {
                    criticalLowStockProducts.push({ name: modelLabel, count: 1 });
                }
            });

            // Out of stock alert
            if (outOfStockProducts.length > 0) {
                activeAlertCount++;
                const chips = outOfStockProducts.map(p => `
                    <div class="smart-alert-chip">
                        <span class="model-name">${p.name}</span>
                        <span class="stock-pill out">نفد (0)</span>
                    </div>
                `).join('');

                alertsHtml.push(`
                    <div class="smart-alert-card danger">
                        <div class="smart-alert-header">
                            <div class="smart-alert-title">
                                <i class="fa-solid fa-boxes-stacked text-crimson"></i>
                                <span>أصناف نفدت بالكامل من المعرض</span>
                            </div>
                            <span class="smart-alert-badge badge-danger-soft">${outOfStockProducts.length} صنف نفد</span>
                        </div>
                        <div class="smart-alert-chips">
                            ${chips}
                        </div>
                    </div>
                `);
            }

            // Critical low stock alert (1 item left)
            if (criticalLowStockProducts.length > 0) {
                activeAlertCount++;
                const chips = criticalLowStockProducts.map(p => `
                    <div class="smart-alert-chip">
                        <span class="model-name">${p.name}</span>
                        <span class="stock-pill low">متبقي 1 فقط</span>
                    </div>
                `).join('');

                alertsHtml.push(`
                    <div class="smart-alert-card warning">
                        <div class="smart-alert-header">
                            <div class="smart-alert-title">
                                <i class="fa-solid fa-triangle-exclamation text-orange"></i>
                                <span>أصناف في المخزون الحرج (متبقي قطعة واحدة)</span>
                            </div>
                            <span class="smart-alert-badge badge-warning-soft">${criticalLowStockProducts.length} صنف</span>
                        </div>
                        <div class="smart-alert-chips">
                            ${chips}
                        </div>
                    </div>
                `);
            }

            if (renderSequence !== this._renderSequence || !document.getElementById('dashboard-page')?.classList.contains('active')) return;
            if (alertContainer) {
                if (alertsHtml.length === 0) {
                    alertContainer.innerHTML = '<div class="smart-alert-card success" style="text-align: center; padding: 25px 15px;"><div class="smart-alert-header" style="justify-content: center; font-size: 14px;"><i class="fa-solid fa-circle-check text-emerald" style="font-size: 20px;"></i> <span>لا توجد أي تنبيهات أو متأخرات حالياً، المعرض بحالة ممتازة!</span></div></div>';
                } else {
                    alertContainer.innerHTML = alertsHtml.join('');
                }
            }

            if (alertBadge) {
                if (activeAlertCount > 0) {
                    alertBadge.className = 'badge-status danger';
                    alertBadge.textContent = `${activeAlertCount} تنبيه نشط`;
                } else {
                    alertBadge.className = 'badge-status success';
                    alertBadge.textContent = 'المعرض بحالة ممتازة';
                }
            }

            this.renderStockChart();
            this.updateCloudStatusBadge();
        },

        renderStockChart: function() {
            const stockGroups = {};
            let totalAvailableUnits = 0;

            allUnits.forEach(u => {
                if (u.status === 'متاح') {
                    totalAvailableUnits++;
                    const prod = allProducts.find(p => p.id === u.productId);
                    if (prod) {
                        const modelName = `${prod.brand || ''} (${prod.year || ''}) - ${prod.cc || ''}`.trim();
                        const key = `${modelName}_${u.color || 'عام'}`;
                        if (!stockGroups[key]) {
                            stockGroups[key] = {
                                model: modelName,
                                color: u.color || 'عام',
                                count: 0
                            };
                        }
                        stockGroups[key].count++;
                    }
                }
            });

            const groups = Object.values(stockGroups).sort((a, b) => b.count - a.count);
            
            // Calculate Out of stock products count
            let outOfStockCount = 0;
            allProducts.forEach(p => {
                const count = allUnits.filter(u => u.productId === p.id && u.status === 'متاح').length;
                if (count === 0) outOfStockCount++;
            });

            // Update KPI elements
            const kpiTotalEl = document.getElementById('stock-kpi-total-units');
            const kpiModelsEl = document.getElementById('stock-kpi-models-count');
            const kpiOutEl = document.getElementById('stock-kpi-out-count');
            const totalBadgeEl = document.getElementById('dashboard-stock-total-badge');

            if (kpiTotalEl) kpiTotalEl.textContent = totalAvailableUnits;
            if (kpiModelsEl) kpiModelsEl.textContent = groups.length;
            if (kpiOutEl) kpiOutEl.textContent = outOfStockCount;
            if (totalBadgeEl) totalBadgeEl.textContent = `${totalAvailableUnits} متاح بالمخزن`;

            const legendEl = document.getElementById('dashboard-stock-legend');
            if (!legendEl) return;
            legendEl.innerHTML = '';

            if (groups.length === 0) {
                legendEl.innerHTML = `
                    <div style="text-align: center; padding: 40px 15px; color: var(--text-secondary);">
                        <i class="fa-solid fa-box-open" style="font-size: 32px; color: rgba(255,255,255,0.2); margin-bottom: 10px;"></i>
                        <p style="margin: 0; font-size: 13px;">لا توجد أي وحدات بضاعة متاحة في المخزن حالياً.</p>
                    </div>
                `;
                return;
            }

            groups.forEach(g => {
                const itemDiv = document.createElement('div');
                itemDiv.className = 'stock-list-item';
                itemDiv.style.display = 'flex';
                itemDiv.style.justifyContent = 'space-between';
                itemDiv.style.alignItems = 'center';
                itemDiv.style.width = '100%';
                itemDiv.style.boxSizing = 'border-box';
                itemDiv.style.padding = '10px 14px';
                itemDiv.style.background = 'rgba(15, 23, 42, 0.45)';
                itemDiv.style.border = '1px solid rgba(255, 255, 255, 0.06)';
                itemDiv.style.borderRadius = '10px';
                itemDiv.style.transition = 'all 0.2s ease';
                
                itemDiv.onmouseover = () => {
                    itemDiv.style.background = 'rgba(15, 23, 42, 0.75)';
                    itemDiv.style.borderColor = 'rgba(0, 229, 255, 0.25)';
                    itemDiv.style.transform = 'translateX(-3px)';
                };
                itemDiv.onmouseout = () => {
                    itemDiv.style.background = 'rgba(15, 23, 42, 0.45)';
                    itemDiv.style.borderColor = 'rgba(255, 255, 255, 0.06)';
                    itemDiv.style.transform = 'translateX(0)';
                };

                itemDiv.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1;">
                        <div style="width: 36px; height: 36px; border-radius: 8px; background: rgba(0, 229, 255, 0.1); border: 1px solid rgba(0, 229, 255, 0.2); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                            <i class="fa-solid fa-motorcycle" style="color: #00e5ff; font-size: 15px;"></i>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 3px; min-width: 0;">
                            <span style="font-weight: 700; color: #ffffff; font-size: 13px; direction: ltr; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${g.model}</span>
                            <div style="display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--text-secondary);">
                                <span>اللون: <strong style="color: #00e5ff;">${g.color}</strong></span>
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                        <span style="padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 800; background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3);">
                            متاح: ${g.count} قطعة
                        </span>
                    </div>
                `;
                legendEl.appendChild(itemDiv);
            });
        },

        updateCloudStatusBadge: function() {
            const badge=document.getElementById('dashboard-cloud-status');
            if(window.CloudSync) window.CloudSync.updateBadge();
            else if(badge) badge.innerHTML='<span class="badge-status"><i class="fa-solid fa-hard-drive"></i> وضع محلي على هذا الجهاز</span>';
        }
    };
