/* Bakry ERP V9.3.8 — Guarantors business module. Load after js/app.js. */
App.Guarantors = {
        render: async function() {
            this.search();
        },

        _sourceRevision: -1,
        _guarantorRows: [],
        _filteredRows: [],
        currentPage: 1,
        pageSize: 40,
        _searchSequence: 0,

        search: async function() {
            const sequence = ++this._searchSequence;
            const term = (document.getElementById('guar-search-term')?.value || '').trim().toLowerCase();
            const tableBody = document.getElementById('guarantors-table-body');
            if (!tableBody) return;
            if (this._sourceRevision !== (Number(App._dataRevision) || 0)) {
                const [sales, installments, units] = await Promise.all([MotoDB.getAll('sales'), MotoDB.getAll('installments'), MotoDB.getAll('units')]);
                if (sequence !== this._searchSequence) return;
                const customersById = new Map(allCustomers.map(customer => [Number(customer.id), customer]));
                const unitsById = new Map(units.map(unit => [Number(unit.id), unit]));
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
                    const motor = unitsById.get(Number(sale.unitId))?.motor || '';
                    for (const number of [1, 2, 3]) {
                        const name = sale[`g${number}_name`] || '';
                        const phone = App.Security.decrypt(sale[`g${number}_phone`]) || '';
                        const nid = App.Security.decrypt(sale[`g${number}_nid`]) || '';
                        const address = sale[`g${number}_address`] || '-';
                        if (name || phone || nid || (address && address !== '-')) {
                            rows.push({ name: name || `ضامن ${number}`, phone, nid, address, motor,
                                rel: sale[`g${number}_rel`] || `ضامن ${number}`,
                                custName: customerName, custId: sale.customerId, invoiceNo: sale.invoiceNo || '',
                                saleId: sale.id, guarNum: number, payStatusHtml });
                        }
                    }
                }
                this._guarantorRows = rows;
                this._sourceRevision = Number(App._dataRevision) || 0;
            }

            this._filteredRows = term ? this._guarantorRows.filter(row =>
                String(row.name || '').toLowerCase().includes(term) ||
                String(row.phone || '').includes(term) ||
                String(row.nid || '').includes(term) ||
                String(row.custName || '').toLowerCase().includes(term) ||
                String(row.invoiceNo || '').toLowerCase().includes(term) ||
                String(row.motor || '').toLowerCase().includes(term)
            ) : this._guarantorRows;
            this.currentPage = 1;
            tableBody.replaceChildren();
            this.renderPage();
        },

        prevPage: function() { if (this.currentPage > 1) { this.currentPage--; this.renderPage(); } },
        nextPage: function() { if (this.currentPage < Math.ceil(this._filteredRows.length / this.pageSize)) { this.currentPage++; this.renderPage(); } },
        renderPage: function() {
            const tableBody = document.getElementById('guarantors-table-body');
            if (!tableBody) return;
            const totalPages = Math.max(1, Math.ceil(this._filteredRows.length / this.pageSize));
            this.currentPage = Math.min(Math.max(1, this.currentPage), totalPages);
            const start = (this.currentPage - 1) * this.pageSize;
            const end = Math.min(start + this.pageSize, this._filteredRows.length);
            tableBody.replaceChildren();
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
            const info=document.getElementById('guar-pagination-info'); if(info) info.textContent=`عرض ${start+1}-${end} من ${this._filteredRows.length} ضامن — صفحة ${this.currentPage} من ${totalPages}`;
            const prev=document.getElementById('guar-btn-prev'), next=document.getElementById('guar-btn-next'); if(prev)prev.disabled=this.currentPage===1; if(next)next.disabled=this.currentPage===totalPages;
            App.applyPermissions();
        },

        openEditModal: async function(saleId, guarNum) {
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;

            document.getElementById('edit-guar-sale-id').value = saleId;
            document.getElementById('edit-guar-num').value = guarNum;

            for (const field of ['name','phone','nid','rel','address']) {
                const raw = field === 'phone' || field === 'nid' ? (App.Security.decrypt(sale[`g${guarNum}_${field}`]) || '') : (sale[`g${guarNum}_${field}`] || '');
                const target = document.getElementById(`edit-guar-${field}`);
                if (target) target.value = raw;
            }

            const alertBox = document.getElementById('edit-guar-nid-alert');
            if (alertBox) { alertBox.innerHTML = ''; alertBox.classList.add('hidden'); }

            document.getElementById('edit-guarantor-modal').classList.remove('hidden');

            this.onNidInput();
        },

        closeEditModal: function() {
            document.getElementById('edit-guarantor-modal').classList.add('hidden');
            const nidInput = document.getElementById('edit-guar-nid');
            if (App.DuplicateChecker?.clearInput) App.DuplicateChecker.clearInput(nidInput, 'edit-guar-nid-alert');
            const alertBox = document.getElementById('edit-guar-nid-alert');
            if (alertBox) { alertBox.innerHTML = ''; alertBox.classList.add('hidden'); }
        },

        onNidInput: function() {
            const input = document.getElementById('edit-guar-nid');
            if (!input) return;
            App.DuplicateChecker.onNidInput(input, 'edit-guar-nid-alert', 'الضامن', null, async currentNid => {
                const saleId = Number(document.getElementById('edit-guar-sale-id')?.value || 0);
                const slot = Number(document.getElementById('edit-guar-num')?.value || 0);
                const sale = saleId ? await MotoDB.getById('sales', saleId) : null;
                const raw = sale?.[`g${slot}_nid`];
                const oldNid = String(App.Security.decrypt(raw) || raw || '').trim();
                return oldNid && oldNid === currentNid
                    ? { excludeGuarantorNid: oldNid, excludeMatchingCustomerIdentity: true }
                    : {};
            });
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

            if (nid && !/^\d{14}$/.test(nid)) {
                alert("الرقم القومي للضامن يجب أن يكون 14 رقماً، أو اتركه فارغاً.");
                return;
            }

            const selectedSaleBefore = await MotoDB.getById('sales', saleId);
            if (!selectedSaleBefore || ![1,2,3].includes(guarNum)) throw new Error('سجل الضامن المطلوب تعديله غير موجود.');
            const oldNidRaw = selectedSaleBefore[`g${guarNum}_nid`];
            const oldNid = (App.Security.decrypt(oldNidRaw) || oldNidRaw || '').trim();
            // When the ID is unchanged, exclude this existing guarantor identity; other people remain subject to duplicate checks.
            const dupReport = nid ? await App.DuplicateChecker.checkNid(nid, nid === oldNid
                ? { excludeGuarantorNid: oldNid, excludeMatchingCustomerIdentity: true } : {}) : null;
            if (dupReport && dupReport.hasActiveDebts) {
                const msg = `تنبيه سجل المعاملات:\nتم العثور على (${dupReport.activeCount}) معاملة سارية وفعالة مسجلة بهذا الرقم القومي بمبالغ متبقية!\nهل ترغب في الاستمرار وتعديل بيانات الضامن؟`;
                if (!await BakryDialogs.confirm(msg)) {
                    return;
                }
            }

            try {
                const sale = await MotoDB.getById('sales', saleId);
                if (!sale) return;
                const allSales = await MotoDB.getAll('sales');
                if (nid && nid !== oldNid) {
                    const customerRows = await MotoDB.getAll('customers');
                    const customerCollision = customerRows.some(row => String(App.Security.decrypt(row.nid) || row.nid || '').trim() === nid);
                    const otherGuarantorCollision = allSales.some(row => [1,2,3].some(slot => {
                        const raw = row[`g${slot}_nid`];
                        const candidate = (App.Security.decrypt(raw) || raw || '').trim();
                        return candidate === nid && candidate !== oldNid;
                    }));
                    if (customerCollision || otherGuarantorCollision) {
                        throw new Error('لا يمكن حفظ الرقم القومي؛ فهو مستخدم بالفعل في ملف عميل أو ضامن آخر.');
                    }
                }
                const matchingSlots = [];
                if (oldNid) {
                    for (const row of allSales) for (const slot of [1,2,3]) {
                        const raw = row[`g${slot}_nid`];
                        const currentNid = (App.Security.decrypt(raw) || raw || '').trim();
                        if (currentNid === oldNid) matchingSlots.push({ row, slot });
                    }
                }
                if (!matchingSlots.length) matchingSlots.push({ row: sale, slot: guarNum });
                const updates = [];
                const updatedRefs = new Set();
                for (const match of matchingSlots) {
                    const row = { ...match.row };
                    row[`g${match.slot}_name`] = name;
                    row[`g${match.slot}_phone`] = phone ? App.Security.encrypt(phone) : '';
                    row[`g${match.slot}_nid`] = nid ? App.Security.encrypt(nid) : '';
                    row[`g${match.slot}_address`] = address;
                    if (Number(row.id) === saleId && match.slot === guarNum) row[`g${match.slot}_rel`] = rel;
                    updates.push({ store: 'sales', row, expectedCloudRevision: Number(match.row._cloudRevision || 0) });
                    updatedRefs.add(`${Number(row.id)}:${match.slot}`);
                }
                const cases = await MotoDB.getAll('cases_records');
                for (const caseRow of cases) {
                    if (caseRow.partyType !== 'guarantor') continue;
                    const ref = `${Number(caseRow.linkedSaleId)}:${Number(caseRow.guarantorSlot)}`;
                    if (!updatedRefs.has(ref)) continue;
                    updates.push({ store: 'cases_records', row: { ...caseRow, personName: name, nationalId: nid } , expectedCloudRevision: Number(caseRow._cloudRevision || 0) });
                }
                await MotoDB.applyDataConsistencyBatch({
                    updates,
                    action: 'تعديل ملف ضامن مترابط',
                    details: `تحديث بيانات الضامن ${name} عبر ${matchingSlots.length} ارتباط فاتورة مع الحفاظ على صلات القرابة وتاريخ المعاملات.`
                });
                App.logActivity("تعديل ضامن", `تعديل ملف الضامن رقم ${guarNum} (${name}) للعقد رقم ${sale.invoiceNo}`);
                this.closeEditModal();
                await this.search();
                try { await App.saveAutoBackup(); }
                catch (backupError) {
                    console.warn('Guarantor was saved, but the follow-up local backup failed:', backupError);
                    alert('تم حفظ بيانات الضامن بنجاح، لكن تعذر إنشاء النسخة الاحتياطية التلقائية. يمكنك إعادة النسخ الاحتياطي من الإعدادات.');
                }
            } catch (err) {
                alert("فشل حفظ بيانات الضامن: " + (err?.message || String(err)));
            }
        }
    };
