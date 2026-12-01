/* Bakry ERP V9.3.8 — Customers business module. Load after js/app.js. */
App.Customers = {
        currentPage: 1,
        pageSize: 30,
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
                filtered = filtered.filter(c => 
                    c.code.toLowerCase().includes(term) ||
                    c.name.toLowerCase().includes(term) ||
                    App.Security.decrypt(c.phone).includes(term) ||
                    App.Security.decrypt(c.nid).includes(term)
                );
            }

            if (filterType === 'cash') {
                filtered = filtered.filter(c => c.type === 'cash');
            } else if (filterType === 'installment') {
                filtered = filtered.filter(c => c.type === 'installment');
            } else if (filterType === 'overdue') {
                const installments = await MotoDB.getAll('installments');
                const overdueCustIds = installments.filter(i => i.status === 'overdue').map(i => i.customerId);
                filtered = filtered.filter(c => overdueCustIds.includes(c.id));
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
                
                const decPhone = App.Security.decrypt(c.phone);
                const decNid = App.Security.decrypt(c.nid);
                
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
                            <button class="btn btn-secondary btn-icon-only" onclick="App.Customers.openCard(${c.id})" title="عرض كرت التفاصيل">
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

            if (nid.length !== 14 || isNaN(nid)) {
                alert("يجب إدخال الرقم القومي للبطاقة صحيحاً ومكوناً من 14 رقماً بالتمام.");
                return;
            }

            // Check if other active debts exist
            const dupReport = await App.DuplicateChecker.checkNid(nid);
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
                    await MotoDB.update('customers', customerObj);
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

            const sales = await MotoDB.getAll('sales');
            const custSales = sales.filter(s => Number(s.customerId) === customerId);
            
            const installments = await MotoDB.getAll('installments');
            const custInstallments = installments.filter(i => Number(i.customerId) === customerId);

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
                    const insts = custInstallments.filter(inst => inst.saleId === s.id);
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
                    const insts = custInstallments.filter(inst => inst.saleId === s.id).sort((a,b) => a.installmentNumber - b.installmentNumber);
                    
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
                    const hasG2 = !!(instSale.g2_name || (instSale.g2_nid && App.Security.decrypt(instSale.g2_nid) && App.Security.decrypt(instSale.g2_nid) !== '-'));
                    guaranteeCardHtml = `
                        <div class="details-section-title mt-4"><i class="fa-solid fa-people-arrows"></i> بيانات الضامنين المرفقة بالعقود</div>
                        <div class="guarantor-row mt-2">
                            <div class="guarantor-box" style="${hasG2 ? '' : 'grid-column: 1 / -1;'}">
                                <h4>${hasG2 ? 'الضامن الأول' : 'الضامن (الكفيل الوحيد)'}</h4>
                                <p class="text-xs">الاسم: <strong>${instSale.g1_name || 'غير متوفر'}</strong></p>
                                <p class="text-xs">الموبايل: <strong>${App.Security.decrypt(instSale.g1_phone) || 'غير متوفر'}</strong></p>
                                <p class="text-xs">البطاقة: <strong>${App.Security.decrypt(instSale.g1_nid) || 'غير متوفر'}</strong></p>
                                <p class="text-xs">السكن: <strong>${instSale.g1_address || 'غير متوفر'}</strong></p>
                                <p class="text-xs">القرابة: <strong>${instSale.g1_rel || 'غير متوفر'}</strong></p>
                                <button class="btn btn-secondary btn-xs btn-edit-row mt-2" onclick="App.closeDetailsViewer(); App.Guarantors.openEditModal(${instSale.id}, 1);" style="padding: 4px 8px; font-size: 10px; width: 100%; border-radius: 6px;" data-permission="edit">
                                    <i class="fa-solid fa-pen-to-square"></i> تعديل بيانات الضامن الأول
                                </button>
                            </div>
                            ${hasG2 ? `
                            <div class="guarantor-box">
                                <h4>الضامن الثاني</h4>
                                <p class="text-xs">الاسم: <strong>${instSale.g2_name || 'غير متوفر'}</strong></p>
                                <p class="text-xs">الموبايل: <strong>${App.Security.decrypt(instSale.g2_phone) || 'غير متوفر'}</strong></p>
                                <p class="text-xs">البطاقة: <strong>${App.Security.decrypt(instSale.g2_nid) || 'غير متوفر'}</strong></p>
                                <p class="text-xs">السكن: <strong>${instSale.g2_address || 'غير متوفر'}</strong></p>
                                <p class="text-xs">القرابة: <strong>${instSale.g2_rel || 'غير متوفر'}</strong></p>
                                <button class="btn btn-secondary btn-xs btn-edit-row mt-2" onclick="App.closeDetailsViewer(); App.Guarantors.openEditModal(${instSale.id}, 2);" style="padding: 4px 8px; font-size: 10px; width: 100%; border-radius: 6px;" data-permission="edit">
                                    <i class="fa-solid fa-pen-to-square"></i> تعديل بيانات الضامن الثاني
                                </button>
                            </div>
                            ` : ''}
                        </div>
                    `;
                }
            }

            const contentHtml = `
                <div class="details-summary-header" style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                    <div>
                        <h2>كرت العميل الشخصي: ${customer.name}</h2>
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

            App.openDetailsViewer("كرت بيانات العميل والضامنين", contentHtml);
        }
    };
