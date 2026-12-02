/* Bakry ERP V9.3.8 — Traffic business module. Load after js/app.js. */
App.Traffic = {
        currentFilter: 'all',
        _allRows: [],
        _renderSequence: 0,
        _cacheRevision: -1,
        _cacheDay: '',
        _filteredRows: [],
        _renderCursor: 0,

        calculateBusinessDays: function(startDateStr, endDateStr) {
            if (!startDateStr) return 0;
            const start = parseLocalDateISO(startDateStr);
            const end = endDateStr ? parseLocalDateISO(endDateStr) : new Date();
            if (!start || !end) return 0;
            start.setHours(0, 0, 0, 0);
            end.setHours(0, 0, 0, 0);
            if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 0;
            // Count days after the sale through the end date in O(1), skipping
            // Friday/Saturday without a per-day loop for every historical sale.
            const totalDays = Math.floor((end.getTime() - start.getTime()) / 86400000);
            const fullWeeks = Math.floor(totalDays / 7);
            const remainder = totalDays % 7;
            let count = fullWeeks * 5;
            const firstDay = (start.getDay() + 1) % 7;
            for (let offset = 0; offset < remainder; offset++) {
                const day = (firstDay + offset) % 7;
                if (day !== 5 && day !== 6) count++;
            }
            return count;
        },

        render: async function() {
            const renderSequence = ++this._renderSequence;
            const tableBody = document.getElementById('traffic-table-body');
            if (!tableBody) return;
            const todayKey = getLocalDateISO();
            const revisionKey = Number(App._dataRevision) || 0;
            if (this._cacheRevision === revisionKey && this._cacheDay === todayKey && this._allRows.length) {
                this.applyCurrentFilterAndSearch();
                return;
            }
            tableBody.innerHTML = '<tr><td colspan="13" class="text-center text-muted" style="padding: 20px;">جاري تحميل بيانات جوابات المرور...</td></tr>';

            const snapshot = await MotoDB.getSnapshot(['sales']);
            if (renderSequence !== this._renderSequence || !document.getElementById('traffic-page')?.classList.contains('active')) return;
            const sales = snapshot.sales;
            const customersById = new Map(allCustomers.map(customer => [Number(customer.id), customer]));
            const unitsById = new Map(allUnits.map(unit => [Number(unit.id), unit]));
            const productsById = new Map(allProducts.map(product => [Number(product.id), product]));
            const todayStr = todayKey;

            let criticalCount = 0;
            let approachingCount = 0;
            let pendingCount = 0;
            let receivedCount = 0;
            const totalCount = sales.length;

            const rowsData = [];

            sales.forEach(sale => {
                const cust = customersById.get(Number(sale.customerId));
                const unit = unitsById.get(Number(sale.unitId));
                const prod = unit ? productsById.get(Number(unit.productId)) : null;
                
                const isReceived = sale.traffic_letter_status === 'received';
                const busDays = App.Traffic.calculateBusinessDays(sale.saleDate, todayStr);
                const remainingDays = Math.max(0, 12 - busDays);

                let statusType = 'pending';
                let statusLabel = '';
                let badgeClass = 'cyan';

                if (isReceived) {
                    statusType = 'received';
                    statusLabel = 'تم الاستلام';
                    badgeClass = 'success';
                    receivedCount++;
                } else if (busDays >= 12) {
                    statusType = 'critical';
                    statusLabel = `حرج (مر ${busDays} يوم عمل)`;
                    badgeClass = 'danger';
                    criticalCount++;
                } else if (busDays >= 9) {
                    statusType = 'approaching';
                    statusLabel = `اقترب الموعد (باقي ${remainingDays} يوم)`;
                    badgeClass = 'warning';
                    approachingCount++;
                } else {
                    statusType = 'pending';
                    statusLabel = `قيد الانتظار (مر ${busDays} يوم)`;
                    badgeClass = 'cyan';
                    pendingCount++;
                }

                rowsData.push({
                    sale,
                    cust,
                    unit,
                    prod,
                    isReceived,
                    busDays,
                    remainingDays,
                    statusType,
                    statusLabel,
                    badgeClass,
                    customerName: cust ? cust.name : 'عميل غير مسجل',
                    customerPhone: cust ? cust.phone : '-',
                    vehicleName: prod ? `${prod.brand || ''} (${prod.year || ''}) - ${prod.cc || ''}` : '-',
                    chassis: unit ? (unit.chassis || '-') : '-',
                    motor: unit ? (unit.motor || '-') : '-',
                    saleDate: sale.saleDate || '-',
                    receiveDate: sale.traffic_letter_date || '-',
                    notes: sale.traffic_letter_notes || '-'
                });
            });

            // Update metrics cards
            const elCrit = document.getElementById('metric-traffic-critical-count');
            const elAppr = document.getElementById('metric-traffic-approaching-count');
            const elPend = document.getElementById('metric-traffic-pending-count');
            const elRecv = document.getElementById('metric-traffic-received-count');
            const elTot = document.getElementById('metric-traffic-total-count');
            if (elCrit) elCrit.textContent = criticalCount;
            if (elAppr) elAppr.textContent = approachingCount;
            if (elPend) elPend.textContent = pendingCount;
            if (elRecv) elRecv.textContent = receivedCount;
            if (elTot) elTot.textContent = totalCount;

            // Update filter tabs counters
            const tabAll = document.getElementById('count-tab-all');
            const tabCrit = document.getElementById('count-tab-critical');
            const tabAppr = document.getElementById('count-tab-approaching');
            const tabPend = document.getElementById('count-tab-pending');
            const tabRecv = document.getElementById('count-tab-received');
            if (tabAll) tabAll.textContent = totalCount;
            if (tabCrit) tabCrit.textContent = criticalCount;
            if (tabAppr) tabAppr.textContent = approachingCount;
            if (tabPend) tabPend.textContent = pendingCount;
            if (tabRecv) tabRecv.textContent = receivedCount;

            // Update sidebar badge
            const sidebarBadge = document.getElementById('sidebar-traffic-badge');
            if (sidebarBadge) {
                if (criticalCount > 0) {
                    sidebarBadge.textContent = criticalCount;
                    sidebarBadge.style.display = 'inline-block';
                } else {
                    sidebarBadge.style.display = 'none';
                }
            }

            // Sort rows: Critical first (highest busDays), then Approaching, then Pending, then Received
            rowsData.sort((a, b) => {
                const order = { critical: 1, approaching: 2, pending: 3, received: 4 };
                if (order[a.statusType] !== order[b.statusType]) {
                    return order[a.statusType] - order[b.statusType];
                }
                return (b.busDays - a.busDays);
            });

            // Ignore an older load if another render/navigation has started.
            if (renderSequence !== this._renderSequence || !document.getElementById('traffic-page')?.classList.contains('active')) return;
            // Store current rows for search/filter
            this._allRows = rowsData;
            this._cacheRevision = revisionKey;
            this._cacheDay = todayStr;
            this.applyCurrentFilterAndSearch();
            App.applyPermissions();
        },

        setFilter: function(filterType) {
            this.currentFilter = filterType;
            
            // Update active tab UI
            const filterButtons = ['all', 'critical', 'approaching', 'pending', 'received'];
            filterButtons.forEach(f => {
                const btn = document.getElementById(`filter-traffic-${f}`);
                if (btn) {
                    if (f === filterType) {
                        btn.classList.add('active');
                    } else {
                        btn.classList.remove('active');
                    }
                }
            });

            this.applyCurrentFilterAndSearch();
        },

        search: function() {
            this.applyCurrentFilterAndSearch();
        },

        applyCurrentFilterAndSearch: function() {
            const tableBody = document.getElementById('traffic-table-body');
            if (!tableBody || !this._allRows) return;
            const searchTerm = (document.getElementById('traffic-search-term')?.value || '').trim().toLowerCase();
            let filtered = this._allRows;
            if (this.currentFilter !== 'all') filtered = filtered.filter(row => row.statusType === this.currentFilter);
            if (searchTerm) filtered = filtered.filter(row =>
                String(row.customerName || '').toLowerCase().includes(searchTerm) ||
                String(row.customerPhone || '').includes(searchTerm) ||
                String(row.vehicleName || '').toLowerCase().includes(searchTerm) ||
                String(row.chassis || '').toLowerCase().includes(searchTerm) ||
                String(row.motor || '').toLowerCase().includes(searchTerm) ||
                String(row.sale.invoiceNo || '').toLowerCase().includes(searchTerm) ||
                String(row.notes || '').toLowerCase().includes(searchTerm)
            );
            this._filteredRows = filtered;
            this._renderCursor = 0;
            tableBody.replaceChildren();
            if (!filtered.length) {
                tableBody.innerHTML = '<tr><td colspan="13" class="text-center text-muted" style="padding:30px;">لا توجد جوابات تطابق البحث أو الفلتر المختار.</td></tr>';
                return;
            }
            this.renderMore();
        },

        renderMore: function() {
            const tableBody = document.getElementById('traffic-table-body');
            if (!tableBody) return;
            tableBody.querySelector('.bakry-lazy-more-row')?.remove();
            const start = this._renderCursor || 0;
            const end = Math.min(start + 70, this._filteredRows.length);
            const rows = this._filteredRows.slice(start, end).map(r => {
                let elapsedBadge = r.isReceived
                    ? `<span class="badge-status success">${r.busDays} يوم عمل</span>`
                    : (r.busDays >= 12
                        ? `<span class="badge-status danger font-bold">${r.busDays} يوم عمل (حرج)</span>`
                        : (r.busDays >= 9
                            ? `<span class="badge-status warning font-bold">${r.busDays} يوم عمل</span>`
                            : `<span class="badge-status cyan">${r.busDays} يوم عمل</span>`));
                let remainingBadge = r.isReceived
                    ? '<span class="text-emerald text-xs font-bold"><i class="fa-solid fa-check"></i> مكتمل</span>'
                    : (r.remainingDays === 0
                        ? '<span class="text-crimson font-bold text-xs"><i class="fa-solid fa-circle-exclamation"></i> 0 يوم (مستحق الآن)</span>'
                        : `<strong style="color:#fbbf24;">${r.remainingDays} يوم عمل</strong>`);
                return `<tr style="${r.statusType === 'critical' ? 'background:rgba(239,68,68,0.04);' : ''}">
                    <td><strong class="text-orange">${r.sale.invoiceNo || `SALE-${r.sale.id}`}</strong></td>
                    <td><strong>${r.customerName}</strong></td>
                    <td class="font-bold text-cyan" dir="ltr">${r.customerPhone}</td>
                    <td>${window.BakryDateFields?.formatDate(r.saleDate) || r.saleDate}</td>
                    <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${r.vehicleName}">${r.vehicleName}</td>
                    <td><code style="background:rgba(0,0,0,.25);padding:3px 6px;border-radius:6px;font-weight:bold;color:#38bdf8;">${r.chassis}</code></td>
                    <td><code style="background:rgba(0,0,0,.25);padding:3px 6px;border-radius:6px;color:var(--text-secondary);">${r.motor}</code></td>
                    <td>${elapsedBadge}</td>
                    <td>${remainingBadge}</td>
                    <td><span class="badge-status ${r.badgeClass}">${r.statusLabel}</span></td>
                    <td>${window.BakryDateFields?.formatDate(r.receiveDate) || r.receiveDate}</td>
                    <td>${r.notes}</td>
                    <td><button class="btn btn-secondary btn-icon-only" onclick="App.Traffic.openModal(${r.sale.id})" title="تعديل حالة الجواب" data-permission="write"><i class="fa-solid fa-pen"></i></button></td>
                </tr>`;
            }).join('');
            tableBody.insertAdjacentHTML('beforeend', rows);
            this._renderCursor = end;
            if (end < this._filteredRows.length) {
                const more = document.createElement('tr');
                more.className = 'bakry-lazy-more-row';
                more.innerHTML = `<td colspan="13"><button type="button" class="btn btn-secondary" onclick="App.Traffic.renderMore()">عرض المزيد (${this._filteredRows.length - end} جواب)</button></td>`;
                tableBody.appendChild(more);
            }
            App.applyPermissions();
        },

        openModal: async function(saleId) {
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) {
                alert("لم يتم العثور على بيانات الفاتورة المحددة.");
                return;
            }

            const cust = allCustomers.find(c => c.id === sale.customerId);
            const unit = allUnits.find(u => u.id === sale.unitId);
            const prod = unit ? allProducts.find(p => p.id === unit.productId) : null;
            const todayStr = getLocalDateISO();
            const busDays = App.Traffic.calculateBusinessDays(sale.saleDate, todayStr);

            document.getElementById('traffic-sale-id').value = sale.id;
            document.getElementById('traffic-modal-customer-name').textContent = cust ? cust.name : 'عميل غير مسجل';
            document.getElementById('traffic-modal-customer-phone').textContent = cust ? cust.phone : '-';
            document.getElementById('traffic-modal-vehicle').textContent = prod ? `${prod.brand || ''} (${prod.year || ''}) - ${prod.cc || ''}` : '-';
            document.getElementById('traffic-modal-chassis').textContent = unit ? (unit.chassis || '-') : '-';
            document.getElementById('traffic-modal-sale-date').textContent = sale.saleDate || '-';
            
            const busBadge = document.getElementById('traffic-modal-business-days');
            if (busDays >= 12) {
                busBadge.className = 'badge-status danger font-bold';
                busBadge.textContent = `${busDays} يوم عمل (تجاوز مهلة الـ 12 يوم عمل)`;
            } else if (busDays >= 9) {
                busBadge.className = 'badge-status warning font-bold';
                busBadge.textContent = `${busDays} يوم عمل (متبقي ${12 - busDays} يوم)`;
            } else {
                busBadge.className = 'badge-status cyan';
                busBadge.textContent = `${busDays} يوم عمل (أقل من مهلة الـ 12 يوم)`;
            }

            const isReceived = sale.traffic_letter_status === 'received';
            const radioPending = document.getElementById('traffic-status-pending');
            const radioReceived = document.getElementById('traffic-status-received');
            if (isReceived) {
                radioReceived.checked = true;
            } else {
                radioPending.checked = true;
            }

            const dateInput = document.getElementById('traffic-receive-date');
            dateInput.value = sale.traffic_letter_date || todayStr;

            const notesInput = document.getElementById('traffic-notes');
            notesInput.value = sale.traffic_letter_notes || '';

            this.onStatusRadioChange();

            const modal = document.getElementById('traffic-letter-modal');
            if (modal) modal.classList.remove('hidden');
        },

        closeModal: function() {
            const modal = document.getElementById('traffic-letter-modal');
            if (modal) modal.classList.add('hidden');
        },

        onStatusRadioChange: function() {
            const isReceived = document.getElementById('traffic-status-received')?.checked;
            const dateGroup = document.getElementById('traffic-date-group');
            if (dateGroup) {
                dateGroup.style.display = isReceived ? 'block' : 'none';
            }
        },

        saveStatus: async function(e) {
            if (e) e.preventDefault();

            const saleId = Number(document.getElementById('traffic-sale-id').value);
            if (!saleId) return;

            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) {
                alert("تعذر العثور على الفاتورة لحفظ البيانات.");
                return;
            }

            const isReceived = document.getElementById('traffic-status-received').checked;
            const receiveDate = document.getElementById('traffic-receive-date').value;
            const notes = document.getElementById('traffic-notes').value.trim();

            sale.traffic_letter_status = isReceived ? 'received' : 'pending';
            sale.traffic_letter_date = isReceived ? (receiveDate || getLocalDateISO()) : '';
            sale.traffic_letter_notes = notes;

            try {
                await MotoDB.update('sales', sale);
                
                const cust = allCustomers.find(c => c.id === sale.customerId);
                const custName = cust ? cust.name : 'عميل';
                App.logActivity("جوابات المرور والترخيص", `${isReceived ? 'تم استلام وتأكيد تسليم' : 'تحديث حالة'} جواب المرور للعميل: ${custName} (فاتورة: ${sale.invoiceNo || sale.id})`);
                
                await App.saveAutoBackup();
                this.closeModal();
                alert("تم حفظ وتحديث بيان جواب المرور بنجاح!");
                
                await App.loadAllData();
                this.render();
            } catch (err) {
                console.error("Failed to save traffic status:", err);
                alert("خطأ أثناء حفظ البيانات: " + err);
            }
        },

        exportExcel: async function() {
            if (typeof XLSX === 'undefined') {
                alert("مكتبة التصدير إلى Excel غير متوفرة.");
                return;
            }

            if (!this._allRows || this._allRows.length === 0) {
                alert("لا توجد بيانات جوابات لتصديرها.");
                return;
            }

            const exportData = this._allRows.map((r, i) => ({
                'م': i + 1,
                'رقم الفاتورة': r.sale.invoiceNo || `SALE-${r.sale.id}`,
                'اسم العميل': r.customerName,
                'رقم الهاتف': r.customerPhone,
                'تاريخ البيع': r.saleDate,
                'نوع وموديل المركبة': r.vehicleName,
                'رقم الشاسيه': r.chassis,
                'رقم الموتور': r.motor,
                'أيام العمل المنقضية (بدون جمعة وسبت)': r.busDays,
                'الأيام المتبقية من المهلة (12 يوم)': r.isReceived ? 'مكتمل' : r.remainingDays,
                'حالة جواب المرور': r.statusLabel,
                'تاريخ استلام الجواب': r.receiveDate,
                'الملاحظات وبيان الجواب': r.notes
            }));

            const ws = XLSX.utils.json_to_sheet(exportData);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "جوابات وإخطارات المرور");
            
            const now = new Date();
            const dateStr = now.toISOString().split('T')[0];
            XLSX.writeFile(wb, `تقرير_جوابات_المرور_${dateStr}.xlsx`);
        }
    };
