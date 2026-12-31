/* Bakry ERP V9.4.21 R6.5 HF65 — Customers business module. Load after js/app.js. */
App.Customers = {
        currentPage: 1,
        pageSize: 10,
        _motorSearchIndex: null,
        _motorSearchRevision: -1,
        _motorSearchPromise: null,
        _getMotorSearchIndex: async function() {
            const revision = Number(App._dataRevision) || 0;
            if (this._motorSearchIndex && this._motorSearchRevision === revision) return this._motorSearchIndex;
            if (this._motorSearchPromise) return this._motorSearchPromise;
            this._motorSearchPromise = (async () => {
                const [sales, units] = await Promise.all([App.PageData?.get('sales') || MotoDB.getAll('sales'), Promise.resolve(allUnits || [])]);
                const unitsById = new Map(units.map(unit => [Number(unit.id), unit]));
                const index = new Map();
                for (const sale of sales) {
                    const motor = String(unitsById.get(Number(sale.unitId))?.motor || '').toLowerCase();
                    if (!motor) continue;
                    const key = Number(sale.customerId);
                    const values = index.get(key) || [];
                    values.push(motor);
                    index.set(key, values);
                }
                this._motorSearchIndex = index;
                this._motorSearchRevision = revision;
                return index;
            })().finally(() => { this._motorSearchPromise = null; });
            return this._motorSearchPromise;
        },
        prevPage: function() {
            if (this.currentPage > 1) {
                this.currentPage--;
                this.search(true);
            }
        },
        nextPage: function() {
            this.currentPage++;
            this.search(true);
        },
        render: async function() {
            this.search();
        },

        search: async function(keepPage = false) {
            if (!keepPage) this.currentPage = 1;
            
            const term = document.getElementById('cust-search-term').value.trim().toLowerCase();
            const filterType = document.getElementById('cust-filter-type').value;
            
            const tableBody = document.getElementById('customers-table-body');
            tableBody.innerHTML = '';

            let filtered = [...allCustomers];

            if (term) {
                const motorIndex = await this._getMotorSearchIndex();
                filtered = filtered.filter(c =>
                    String(c.code || '').toLowerCase().includes(term) ||
                    String(c.name || '').toLowerCase().includes(term) ||
                    String(c.phone || '').toLocaleLowerCase('ar-EG').includes(term) ||
                    String(c.nid || '').toLocaleLowerCase('ar-EG').includes(term) ||
                    (motorIndex.get(Number(c.id)) || []).some(motor => motor.includes(term))
                );
            }

            if (filterType === 'cash') {
                filtered = filtered.filter(c => c.type === 'cash');
            } else if (filterType === 'installment') {
                filtered = filtered.filter(c => c.type === 'installment');
            } else if (filterType === 'overdue') {
                const installments = await (App.PageData?.get('installments') || MotoDB.getAll('installments'));
                const overdueCustIds = new Set(installments.filter(i => i.status === 'overdue').map(i => Number(i.customerId)));
                filtered = filtered.filter(c => overdueCustIds.has(Number(c.id)));
            } else if (filterType === 'installment-due' || filterType === 'cash-only-purchases') {
                const [sales, installments] = await Promise.all([
                    App.PageData?.get('sales') || MotoDB.getAll('sales'),
                    App.PageData?.get('installments') || MotoDB.getAll('installments')
                ]);
                const stats = window.BakryCustomerInstallmentStatus?.summarizeCustomers(allCustomers, sales, installments);
                const selectedIds = filterType === 'cash-only-purchases'
                    ? new Set(stats?.cashOnlyCustomerIds || [])
                    : new Set(stats?.remainingCustomerIds || []);
                filtered = filtered.filter(c => selectedIds.has(Number(c.id)));
            }

            const totalMatches = filtered.length;
            const totalPages = Math.ceil(totalMatches / this.pageSize) || 1;
            if (this.currentPage > totalPages) this.currentPage = totalPages;
            
            const start = (this.currentPage - 1) * this.pageSize;
            const end = start + this.pageSize;
            const pageItems = filtered.slice(start, end);

            if (pageItems.length === 0) {
                tableBody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">لا يوجد عملاء مطابقين لخيارات البحث.</td></tr>`;
                document.getElementById('cust-pagination-info').textContent = 'عرض 0 من 0 عميل';
                document.getElementById('cust-btn-prev').disabled = true;
                document.getElementById('cust-btn-next').disabled = true;
                return;
            }

            pageItems.forEach(c => {
                const tr = document.createElement('tr');
                const badgeClass = c.type === 'cash' ? 'cyan' : 'success';
                const badgeLabel = c.type === 'cash' ? 'كاش نقدي' : 'تقسيط أقساط';
                
                const decPhone = c.phone || '';
                const decNid = c.nid || '';
                
                tr.innerHTML = `
                    <td><strong>${c.code}</strong></td>
                    <td>${c.name}</td>
                    <td>${decPhone}</td>
                    <td>${decNid}</td>
                    <td>${c.address}</td>
                    <td><span class="badge-status ${badgeClass}">${badgeLabel}</span></td>
                    <td>
                        <span class="badge-status success"><i class="fa-solid fa-check"></i> نشط</span>
                    </td>
                    <td class="actions-col">
                        <div class="action-buttons">
                            <button class="btn btn-secondary btn-icon-only btn-edit-row" onclick="App.Customers.openEditModal(${c.id})" title="تعديل العميل" data-permission="edit">
                                <i class="fa-solid fa-edit text-orange"></i>
                            </button>
                            <button class="btn btn-secondary btn-icon-only" onclick="App.Customers.openCard(${c.id})" title="عرض كارت التفاصيل">
                                <i class="fa-solid fa-address-card text-cyan"></i>
                            </button>
                            <button class="btn btn-danger btn-icon-only btn-delete-row" onclick="App.Customers.delete(${c.id})" title="حذف العميل" data-permission="write">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </div>
                    </td>
                `;
                tableBody.appendChild(tr);
            });

            document.getElementById('cust-pagination-info').textContent = `عرض ${start + 1}-${Math.min(end, totalMatches)} من ${totalMatches} عميل`;
            document.getElementById('cust-btn-prev').disabled = (this.currentPage === 1);
            document.getElementById('cust-btn-next').disabled = (this.currentPage === totalPages);

            App.applyPermissions();
        },

        openAddModal: async function() {
            document.getElementById('customer-form').reset();
            document.getElementById('cust-id').value = '';
            document.getElementById('customer-modal-title').textContent = 'إضافة عميل جديد للمعرض';
            const alertBox = document.getElementById('cust-modal-nid-alert');
            App.DuplicateChecker?.clearInput?.(document.getElementById('cust-nid'), 'cust-modal-nid-alert');
            if (alertBox) { alertBox.innerHTML = ''; alertBox.classList.add('hidden'); }
            
            const nextCode = await MotoDB.generateNextCode('customers', 'C');
            document.getElementById('cust-code').value = nextCode;

            document.getElementById('customer-modal').classList.remove('hidden');
        },

        closeModal: function() {
            document.getElementById('customer-modal').classList.add('hidden');
            const alertBox = document.getElementById('cust-modal-nid-alert');
            if (alertBox) { alertBox.innerHTML = ''; alertBox.classList.add('hidden'); }
        },

        onNidInput: function() {
            const input = document.getElementById('cust-nid');
            if (!input) return;
            // Keep the complete history visible during edits; save() performs the
            // separate duplicate-identity check while excluding only this customer row.
            App.DuplicateChecker.onNidInput(input, 'cust-modal-nid-alert', 'العميل');
        },

        openEditModal: async function(id) {
            const customer = await MotoDB.getById('customers', id);
            if (!customer) return;

            document.getElementById('cust-id').value = customer.id;
            document.getElementById('cust-code').value = customer.code;
            document.getElementById('cust-name').value = customer.name;
            document.getElementById('cust-phone').value = App.Security.decrypt(customer.phone);
            document.getElementById('cust-nid').value = App.Security.decrypt(customer.nid);
            document.getElementById('cust-address').value = customer.address;
            document.getElementById('cust-type').value = customer.type;
            document.getElementById('cust-notes').value = customer.notes || '';

            document.getElementById('customer-modal-title').textContent = 'تعديل بيانات العميل';
            document.getElementById('customer-modal').classList.remove('hidden');

            this.onNidInput();
        },

        save: async function(e) {
            e.preventDefault();
            
            const id = document.getElementById('cust-id').value;
            if (App.isDemoMode && !id) {
                if (allCustomers.length >= 3) {
                    alert("عذراً، هذه نسخة تجريبية محدودة بـ 3 عملاء فقط. لتفعيل النسخة الكاملة يرجى التواصل مع Hossam Hamaki.");
                    return;
                }
            }
            const code = document.getElementById('cust-code').value;
            const name = document.getElementById('cust-name').value.trim();
            const phone = document.getElementById('cust-phone').value.trim();
            const nid = document.getElementById('cust-nid').value.trim();
            const address = document.getElementById('cust-address').value.trim();
            const type = document.getElementById('cust-type').value;
            const notes = document.getElementById('cust-notes').value.trim();

            if (!/^\d{14}$/.test(nid)) {
                alert("يجب إدخال الرقم القومي للبطاقة صحيحاً ومكوناً من 14 رقماً بالتمام.");
                return;
            }

            // Read one current SQLite snapshot and reuse it for both the identity conflict
            // check and the historical debt report. This avoids mismatched/stale reads.
            const nidSnapshot = await App.DuplicateChecker.getSnapshot();
            const identityConflict = nidSnapshot.customers.some(row => Number(row.id) !== Number(id || 0)
                && String(App.Security.decrypt(row.nid) || row.nid || '').trim() === nid);
            if (identityConflict) {
                alert('لا يمكن حفظ الرقم القومي؛ فهو مسجل بالفعل لعميل آخر. راجع ملف العميل الموجود بدل إنشاء هوية مكررة.');
                return;
            }
            // Include this customer's buyer and guarantor transactions in the history
            // report. Identity uniqueness is already checked independently above.
            const dupReport = await App.DuplicateChecker.checkNid(nid, { snapshot: nidSnapshot });
            if (dupReport && dupReport.hasActiveDebts) {
                const msg = `تنبيه سجل المعاملات:\nتم العثور على (${dupReport.activeCount}) معاملة سارية وفعالة مسجلة بهذا الرقم القومي بمبالغ متبقية!\nهل ترغب في الاستمرار وحفظ بيانات العميل؟`;
                if (!await BakryDialogs.confirm(msg)) {
                    return;
                }
            }

            const encryptedPhone = App.Security.encrypt(phone);
            const encryptedNid = App.Security.encrypt(nid);

            const customerObj = { code, name, phone: encryptedPhone, nid: encryptedNid, address, type, notes };
            if (id) customerObj.id = Number(id);

            try {
                if (id) {
                    if (!window.BakryGlobalDataConsistency?.saveMaster) throw new Error('نظام التعديل المترابط غير محمّل؛ لم يتم حفظ أي تغيير لحماية سجل العميل.');
                    const editResult = await BakryGlobalDataConsistency.saveMaster('customers', customerObj);
                    if (editResult?.cancelled) return;
                    App.logActivity("تعديل عميل", `تعديل بيانات العميل: ${name} (كود: ${code})`);
                } else {
                    await MotoDB.add('customers', customerObj);
                    App.logActivity("إضافة عميل", `إضافة عميل جديد: ${name} (كود: ${code})`);
                }
                await App.saveAutoBackup();
                this.closeModal();
                App.switchTab('customers');
            } catch (err) {
                alert(err);
            }
        },

        delete: async function(id) {
            if (await BakryDialogs.confirm("هل أنت متأكد من رغبتك في حذف هذا العميل؟")) {
                try {
                    const sales = await MotoDB.getAll('sales');
                    const hasSales = sales.some(s => s.customerId === id);
                    if (hasSales) {
                        alert("لا يمكن حذف هذا العميل لوجود فواتير مبيعات مسجلة باسمه.");
                        return;
                    }
                    const customer = await MotoDB.getById('customers', id);
                    const name = customer ? customer.name : '';
                    const code = customer ? customer.code : '';
                    await MotoDB.delete('customers', id);
                    App.logActivity("حذف عميل", `حذف العميل: ${name} (كود: ${code})`);
                    await App.saveAutoBackup();
                    App.switchTab('customers');
                } catch (err) {
                    alert("فشل الحذف: " + err);
                }
            }
        },

        openCard: async function(id) {
            const customerId = Number(id);
            const customer = await MotoDB.getById('customers', customerId);
            if (!customer) return;
            App.openDetailsViewer("كارت بيانات العميل والضامنين", '<div class="empty-state" role="status">جارٍ تحميل بيانات العميل والعقود والضامنين…</div>');
            const [sales, installments] = await Promise.all([
                App.PageData?.get ? App.PageData.get('sales') : MotoDB.getAll('sales'),
                App.PageData?.get ? App.PageData.get('installments') : MotoDB.getAll('installments')
            ]);
            const custSales = sales.filter(s => Number(s.customerId) === customerId);
            const custInstallments = installments.filter(i => Number(i.customerId) === customerId);
            const installmentsBySale = new Map();
            for (const installment of custInstallments) {
                const key = Number(installment.saleId);
                if (!installmentsBySale.has(key)) installmentsBySale.set(key, []);
                installmentsBySale.get(key).push(installment);
            }

            let salesListHtml = '';
            if (custSales.length === 0) {
                salesListHtml = `<p class="text-muted text-xs">لا يوجد مبيعات مسجلة لهذا العميل حتى الآن.</p>`;
            } else {
                salesListHtml = `
                    <table class="data-table small-table mt-2">
                        <thead>
                            <tr>
                                <th>رقم الفاتورة</th>
                                <th>تاريخ الشراء</th>
                                <th>الفرع</th>
                                <th>نوع البيع</th>
                                <th>قيمة البيع</th>
                                <th>حالة سداد الأقساط</th>
                            </tr>
                        </thead>
                        <tbody>
                `;
                
                custSales.forEach(s => {
                    const insts = (installmentsBySale.get(Number(s.id)) || []);
                    const paidInsts = insts.filter(inst => inst.status === 'paid').length;
                    const totalInsts = insts.length;
                    
                    const invoiceLink = s.type === 'cash' ? `<strong>${s.invoiceNo}</strong>` : `<a href="#" onclick="event.preventDefault(); App.closeDetailsViewer(); App.Installments.openPlanCard(${s.id})" class="text-cyan font-bold" style="text-decoration: underline; cursor: pointer;"><strong>${s.invoiceNo}</strong></a>`;
                    const installmentProgress = s.type === 'cash' ? 'مسدد كاش' : `<a href="#" onclick="event.preventDefault(); App.closeDetailsViewer(); App.Installments.openPlanCard(${s.id})" class="text-cyan font-bold" style="text-decoration: underline; cursor: pointer;">أقساط (${paidInsts}/${totalInsts})</a>`;
                    
                    salesListHtml += `
                        <tr>
                            <td>${invoiceLink}</td>
                            <td>${window.BakryDateFields?.formatDate(s.saleDate) || s.saleDate}</td>
                            <td><span class="text-xs">${s.branch || '-'}</span></td>
                            <td><span class="badge-status ${s.type === 'cash' ? 'cyan' : 'success'}">${s.type === 'cash' ? 'كاش' : 'تقسيط'}</span></td>
                            <td>${s.salePrice.toLocaleString('ar-EG')} ج.م</td>
                            <td>${installmentProgress}</td>
                        </tr>
                    `;
                });
                salesListHtml += `</tbody></table>`;
            }

            let installmentsListHtml = '';
            const installmentSales = custSales.filter(s => s.type === 'installment');
            if (installmentSales.length > 0) {
                installmentsListHtml = `
                    <div class="details-section-title mt-4"><i class="fa-solid fa-list-ol"></i> تفاصيل وجدول سداد الأقساط للعميل</div>
                `;
                
                installmentSales.forEach(s => {
                    const insts = (installmentsBySale.get(Number(s.id)) || []).sort((a,b) => a.installmentNumber - b.installmentNumber);
                    
                    installmentsListHtml += `
                        <h4 class="mt-3 text-cyan" style="font-size: 13px; font-weight: 600; display: flex; justify-content: space-between; align-items: center; width: 100%;">
                            <span><i class="fa-solid fa-file-invoice-dollar"></i> أقساط العقد (${s.invoiceNo}) - إجمالي الأقساط: ${insts.length}</span>
                            <button class="btn btn-secondary btn-xs" onclick="App.closeDetailsViewer(); App.Installments.openPlanCard(${s.id});" style="padding: 4px 8px; font-size: 10px; border-radius: 6px; cursor: pointer;">
                                <i class="fa-solid fa-calendar-days"></i> عرض جدول السداد التفصيلي
                            </button>
                        </h4>
                        <table class="data-table small-table mt-1">
                            <thead>
                                <tr>
                                    <th>رقم القسط</th>
                                    <th>قيمة القسط</th>
                                    <th>تاريخ الاستحقاق</th>
                                    <th>الحالة</th>
                                    <th>تاريخ السداد</th>
                                    <th>ملاحظات</th>
                                </tr>
                            </thead>
                            <tbody>
                    `;
                    
                    insts.forEach(i => {
                        const badgeColor = i.status === 'paid' ? 'success' : i.status === 'overdue' ? 'danger' : 'warning';
                        const statusLbl = i.status === 'paid' ? 'مسدد' : i.status === 'overdue' ? 'متأخر ومستحق' : 'مستحق قادماً';
                        installmentsListHtml += `
                            <tr>
                                <td>القسط ${i.installmentNumber}</td>
                                <td class="font-bold">${i.amount.toLocaleString('ar-EG')} ج.م</td>
                                <td><span class="badge-status warning">${window.BakryDateFields?.formatDate(i.dueDate) || i.dueDate}</span></td>
                                <td><span class="badge-status ${badgeColor}">${statusLbl}</span></td>
                                <td>${i.paidDate ? `<span class="badge-status success">${window.BakryDateFields?.formatDate(i.paidDate) || i.paidDate}</span>` : '-'}</td>
                                <td>${i.notes || '-'}</td>
                            </tr>
                        `;
                    });
                    
                    installmentsListHtml += `
                            </tbody>
                        </table>
                    `;
                });
            }

            let guaranteeCardHtml = '';
            if (customer.type === 'installment' && custSales.length > 0) {
                const instSale = custSales.find(s => s.type === 'installment');
                if (instSale) {
                    const cards = [1, 2, 3].map(number => {
                        const name = instSale[`g${number}_name`] || '';
                        const phone = App.Security.decrypt(instSale[`g${number}_phone`]) || '';
                        const nid = App.Security.decrypt(instSale[`g${number}_nid`]) || '';
                        const address = instSale[`g${number}_address`] || '';
                        const rel = instSale[`g${number}_rel`] || '';
                        if (!(name || phone || nid || address || rel)) return '';
                        return `
                            <div class="guarantor-box">
                                <h4>الضامن ${['الأول','الثاني','الثالث'][number - 1]}</h4>
                                <p class="text-xs">الاسم: <strong>${name || 'غير متوفر'}</strong></p>
                                <p class="text-xs">الموبايل: <strong>${phone || 'غير متوفر'}</strong></p>
                                <p class="text-xs">البطاقة: <strong>${nid || 'غير متوفر'}</strong></p>
                                <p class="text-xs">السكن: <strong>${address || 'غير متوفر'}</strong></p>
                                <p class="text-xs">القرابة: <strong>${rel || 'غير متوفر'}</strong></p>
                                <button class="btn btn-secondary btn-xs btn-edit-row mt-2" onclick="App.closeDetailsViewer(); App.Guarantors.openEditModal(${instSale.id}, ${number});" style="padding:4px 8px;font-size:10px;width:100%;border-radius:6px;" data-permission="edit">
                                    <i class="fa-solid fa-pen-to-square"></i> تعديل بيانات الضامن ${['الأول','الثاني','الثالث'][number - 1]}
                                </button>
                            </div>`;
                    }).filter(Boolean);
                    guaranteeCardHtml = `
                        <div class="details-section-title mt-4"><i class="fa-solid fa-people-arrows"></i> بيانات الضامنين الاختيارية المرفقة بالعقود</div>
                        <div class="guarantor-row mt-2">${cards.length ? cards.join('') : '<p class="text-muted">لا توجد بيانات ضامنين مسجلة لهذا العقد.</p>'}</div>`;
                }
            }

            const contentHtml = `
                <div class="details-summary-header" style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                    <div>
                        <h2>كارت العميل الشخصي: ${customer.name}</h2>
                        <span class="badge-status ${customer.type === 'cash' ? 'cyan' : 'success'}">${customer.type === 'cash' ? 'عميل كاش' : 'عميل تقسيط'}</span>
                    </div>
                    <button class="btn btn-secondary btn-xs btn-edit-row" onclick="App.closeDetailsViewer(); App.Customers.openEditModal(${customer.id});" style="padding: 6px 12px; font-size: 11px; margin-left: 10px; border-radius: 6px;" data-permission="edit">
                        <i class="fa-solid fa-edit"></i> تعديل بيانات العميل
                    </button>
                </div>
                <div class="details-info-table">
                    <div class="info-cell"><span>كود العميل:</span><strong>${customer.code}</strong></div>
                    <div class="info-cell"><span>الاسم الكامل:</span><strong>${customer.name}</strong></div>
                    <div class="info-cell"><span>رقم الموبايل:</span><strong>${App.Security.decrypt(customer.phone)}</strong></div>
                    <div class="info-cell"><span>الرقم القومي (البطاقة):</span><strong>${App.Security.decrypt(customer.nid)}</strong></div>
                    <div class="info-cell col-span-2"><span>محل الإقامة والسكن:</span><strong>${customer.address}</strong></div>
                    <div class="info-cell col-span-2"><span>ملاحظات مسجلة:</span><strong>${customer.notes || 'لا يوجد ملاحظات.'}</strong></div>
                </div>
                
                <div class="details-section-title"><i class="fa-solid fa-receipt"></i> سجل المشتريات والدراجات المبيعة للعميل</div>
                ${salesListHtml}
                
                ${installmentsListHtml}
                
                ${guaranteeCardHtml}
            `;

            App.openDetailsViewer("كارت بيانات العميل والضامنين", contentHtml);
        }
    };
