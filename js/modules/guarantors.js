/* Bakry ERP V9.3.8 — Guarantors business module. Load after js/app.js. */
App.Guarantors = {
        render: async function() {
            this.search();
        },

        _sourceRevision: -1,
        _guarantorRows: [],
        _filteredRows: [],
        _renderCursor: 0,
        _pageSize: 90,
        _searchSequence: 0,

        search: async function() {
            const sequence = ++this._searchSequence;
            const term = (document.getElementById('guar-search-term')?.value || '').trim().toLowerCase();
            const tableBody = document.getElementById('guarantors-table-body');
            if (!tableBody) return;
            if (this._sourceRevision !== (Number(App._dataRevision) || 0)) {
                const [sales, installments] = await Promise.all([MotoDB.getAll('sales'), MotoDB.getAll('installments')]);
                if (sequence !== this._searchSequence) return;
                const customersById = new Map(allCustomers.map(customer => [Number(customer.id), customer]));
                const installmentsBySale = new Map();
                for (const inst of installments) {
                    const key = Number(inst.saleId);
                    if (!installmentsBySale.has(key)) installmentsBySale.set(key, []);
                    installmentsBySale.get(key).push(inst);
                }
                const rows = [];
                for (const sale of sales) {
                    if (sale.type !== 'installment') continue;
                    const customer = customersById.get(Number(sale.customerId));
                    const customerName = customer?.name || 'عميل غير معروف';
                    const installmentsForSale = installmentsBySale.get(Number(sale.id)) || [];
                    const hasOverdue = installmentsForSale.some(item => item.status === 'overdue');
                    const paidCount = installmentsForSale.filter(item => item.status === 'paid').length;
                    const totalCount = installmentsForSale.length;
                    const payStatusHtml = hasOverdue
                        ? '<span class="badge-status danger"><i class="fa-solid fa-circle-exclamation"></i> متأخر ومطالب</span>'
                        : (paidCount === totalCount && totalCount > 0
                            ? '<span class="badge-status success"><i class="fa-solid fa-circle-check"></i> منتهي مسدد</span>'
                            : '<span class="badge-status warning">مستمر بالدفع</span>');
                    if (sale.g1_name && sale.g1_name !== '-') rows.push({ name: sale.g1_name, phone: App.Security.decrypt(sale.g1_phone), nid: App.Security.decrypt(sale.g1_nid), address: sale.g1_address || '-', rel: sale.g1_rel || 'ضامن أول', custName: customerName, custId: sale.customerId, invoiceNo: sale.invoiceNo || '', saleId: sale.id, guarNum: 1, payStatusHtml });
                    if (sale.g2_name && sale.g2_name !== '-') rows.push({ name: sale.g2_name, phone: App.Security.decrypt(sale.g2_phone), nid: App.Security.decrypt(sale.g2_nid), address: sale.g2_address || '-', rel: sale.g2_rel || 'ضامن ثان', custName: customerName, custId: sale.customerId, invoiceNo: sale.invoiceNo || '', saleId: sale.id, guarNum: 2, payStatusHtml });
                }
                this._guarantorRows = rows;
                this._sourceRevision = Number(App._dataRevision) || 0;
            }

            this._filteredRows = term ? this._guarantorRows.filter(row =>
                String(row.name || '').toLowerCase().includes(term) ||
                String(row.phone || '').includes(term) ||
                String(row.nid || '').includes(term) ||
                String(row.custName || '').toLowerCase().includes(term) ||
                String(row.invoiceNo || '').toLowerCase().includes(term)
            ) : this._guarantorRows;
            this._renderCursor = 0;
            tableBody.replaceChildren();
            if (!this._filteredRows.length) {
                tableBody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">لا يوجد ضامنين مطابقين لخيارات البحث.</td></tr>';
                return;
            }
            this.renderMore();
        },

        renderMore: function() {
            const tableBody = document.getElementById('guarantors-table-body');
            if (!tableBody) return;
            tableBody.querySelector('.bakry-lazy-more-row')?.remove();
            const start = this._renderCursor;
            const end = Math.min(start + this._pageSize, this._filteredRows.length);
            const fragment = document.createDocumentFragment();
            for (let index = start; index < end; index++) {
                const row = this._filteredRows[index];
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td><strong>${row.name}</strong></td>
                    <td>${row.phone}</td>
                    <td>${row.nid}</td>
                    <td>${row.address}</td>
                    <td><span class="badge-status cyan">${row.rel}</span></td>
                    <td>${row.custName}</td>
                    <td><strong>${row.invoiceNo}</strong></td>
                    <td>${row.payStatusHtml}</td>
                    <td class="actions-col"><div class="action-buttons">
                        <button class="btn btn-secondary btn-icon-only" onclick="App.Customers.openCard(${row.custId})" title="عرض كرت المشتري والضمانات"><i class="fa-solid fa-address-card text-cyan"></i></button>
                        <button class="btn btn-secondary btn-icon-only btn-edit-row" onclick="App.Guarantors.openEditModal(${row.saleId}, ${row.guarNum})" title="تعديل بيانات الضامن" data-permission="write"><i class="fa-solid fa-pen-to-square text-orange"></i></button>
                    </div></td>`;
                fragment.appendChild(tr);
            }
            tableBody.appendChild(fragment);
            this._renderCursor = end;
            if (end < this._filteredRows.length) {
                const more = document.createElement('tr');
                more.className = 'bakry-lazy-more-row';
                more.innerHTML = `<td colspan="9"><button type="button" class="btn btn-secondary" onclick="App.Guarantors.renderMore()">عرض المزيد (${this._filteredRows.length - end} ضامن)</button></td>`;
                tableBody.appendChild(more);
            }
            App.applyPermissions();
        },

        openEditModal: async function(saleId, guarNum) {
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;

            document.getElementById('edit-guar-sale-id').value = saleId;
            document.getElementById('edit-guar-num').value = guarNum;

            if (guarNum === 1) {
                document.getElementById('edit-guar-name').value = sale.g1_name || '';
                document.getElementById('edit-guar-phone').value = App.Security.decrypt(sale.g1_phone) || '';
                document.getElementById('edit-guar-nid').value = App.Security.decrypt(sale.g1_nid) || '';
                document.getElementById('edit-guar-rel').value = sale.g1_rel || 'ضامن أول';
                document.getElementById('edit-guar-address').value = sale.g1_address || '';
            } else {
                document.getElementById('edit-guar-name').value = sale.g2_name || '';
                document.getElementById('edit-guar-phone').value = App.Security.decrypt(sale.g2_phone) || '';
                document.getElementById('edit-guar-nid').value = App.Security.decrypt(sale.g2_nid) || '';
                document.getElementById('edit-guar-rel').value = sale.g2_rel || 'ضامن ثان';
                document.getElementById('edit-guar-address').value = sale.g2_address || '';
            }

            const alertBox = document.getElementById('edit-guar-nid-alert');
            if (alertBox) { alertBox.innerHTML = ''; alertBox.classList.add('hidden'); }

            document.getElementById('edit-guarantor-modal').classList.remove('hidden');

            this.onNidInput();
        },

        closeEditModal: function() {
            document.getElementById('edit-guarantor-modal').classList.add('hidden');
            const alertBox = document.getElementById('edit-guar-nid-alert');
            if (alertBox) { alertBox.innerHTML = ''; alertBox.classList.add('hidden'); }
        },

        onNidInput: function() {
            const input = document.getElementById('edit-guar-nid');
            if (!input) return;
            App.DuplicateChecker.onNidInput(input, 'edit-guar-nid-alert', 'الضامن');
        },

        saveGuarantor: async function(e) {
            e.preventDefault();

            const saleId = Number(document.getElementById('edit-guar-sale-id').value);
            const guarNum = Number(document.getElementById('edit-guar-num').value);

            const name = document.getElementById('edit-guar-name').value.trim();
            const phone = document.getElementById('edit-guar-phone').value.trim();
            const nid = document.getElementById('edit-guar-nid').value.trim();
            const rel = document.getElementById('edit-guar-rel').value.trim();
            const address = document.getElementById('edit-guar-address').value.trim();

            if (nid.length !== 14 || isNaN(nid)) {
                alert("يجب إدخال الرقم القومي للضامن صحيحاً ومكوناً من 14 رقماً.");
                return;
            }

            // Check if other active debts exist
            const dupReport = await App.DuplicateChecker.checkNid(nid);
            if (dupReport && dupReport.hasActiveDebts) {
                const msg = `تنبيه سجل المعاملات:\nتم العثور على (${dupReport.activeCount}) معاملة سارية وفعالة مسجلة بهذا الرقم القومي بمبالغ متبقية!\nهل ترغب في الاستمرار وتعديل بيانات الضامن؟`;
                if (!await BakryDialogs.confirm(msg)) {
                    return;
                }
            }

            try {
                const sale = await MotoDB.getById('sales', saleId);
                if (!sale) return;

                const encPhone = App.Security.encrypt(phone);
                const encNid = App.Security.encrypt(nid);

                if (guarNum === 1) {
                    sale.g1_name = name;
                    sale.g1_phone = encPhone;
                    sale.g1_nid = encNid;
                    sale.g1_rel = rel;
                    sale.g1_address = address;
                } else {
                    sale.g2_name = name;
                    sale.g2_phone = encPhone;
                    sale.g2_nid = encNid;
                    sale.g2_rel = rel;
                    sale.g2_address = address;
                }

                await MotoDB.update('sales', sale);
                App.logActivity("تعديل ضامن", `تعديل بيانات الضامن رقم ${guarNum} (${name}) للعقد رقم ${sale.invoiceNo}`);
                await App.saveAutoBackup();
                
                this.closeEditModal();
                this.search();
            } catch (err) {
                alert("فشل التعديل: " + err);
            }
        }
    };
