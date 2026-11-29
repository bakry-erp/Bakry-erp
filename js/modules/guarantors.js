/* Bakry ERP V9.3.8 — Guarantors business module. Load after js/app.js. */
App.Guarantors = {
        render: async function() {
            this.search();
        },

        search: async function() {
            const term = document.getElementById('guar-search-term').value.trim().toLowerCase();
            const tableBody = document.getElementById('guarantors-table-body');
            tableBody.innerHTML = '';

            const [sales, installments] = await Promise.all([
                MotoDB.getAll('sales'),
                MotoDB.getAll('installments')
            ]);
            const instSales = sales.filter(s => s.type === 'installment');
            const installmentsBySale = new Map();
            installments.forEach(inst => {
                const key = Number(inst.saleId);
                if (!installmentsBySale.has(key)) installmentsBySale.set(key, []);
                installmentsBySale.get(key).push(inst);
            });

            const guarantorsList = [];

            for (let s of instSales) {
                const cust = allCustomers.find(c => c.id === s.customerId);
                const custName = cust ? cust.name : 'عميل غير معروف';

                const insts = installmentsBySale.get(Number(s.id)) || [];
                const hasOverdue = insts.some(i => i.status === 'overdue');
                const paidCount = insts.filter(i => i.status === 'paid').length;
                const totalCount = insts.length;
                
                let payStatusHtml = '';
                if (hasOverdue) {
                    payStatusHtml = '<span class="badge-status danger"><i class="fa-solid fa-circle-exclamation"></i> متأخر ومطالب</span>';
                } else if (paidCount === totalCount && totalCount > 0) {
                    payStatusHtml = '<span class="badge-status success"><i class="fa-solid fa-circle-check"></i> منتهي مسدد</span>';
                } else {
                    payStatusHtml = '<span class="badge-status warning">مستمر بالدفع</span>';
                }

                // Add Guarantor 1
                if (s.g1_name && s.g1_name !== '-') {
                    guarantorsList.push({
                        name: s.g1_name,
                        phone: App.Security.decrypt(s.g1_phone),
                        nid: App.Security.decrypt(s.g1_nid),
                        address: s.g1_address,
                        rel: s.g1_rel || 'ضامن أول',
                        custName: custName,
                        custId: s.customerId,
                        invoiceNo: s.invoiceNo,
                        saleId: s.id,
                        guarNum: 1,
                        payStatusHtml: payStatusHtml
                    });
                }

                // Add Guarantor 2
                if (s.g2_name && s.g2_name !== '-') {
                    guarantorsList.push({
                        name: s.g2_name,
                        phone: App.Security.decrypt(s.g2_phone),
                        nid: App.Security.decrypt(s.g2_nid),
                        address: s.g2_address,
                        rel: s.g2_rel || 'ضامن ثان',
                        custName: custName,
                        custId: s.customerId,
                        invoiceNo: s.invoiceNo,
                        saleId: s.id,
                        guarNum: 2,
                        payStatusHtml: payStatusHtml
                    });
                }
            }

            let filtered = guarantorsList;
            if (term) {
                filtered = guarantorsList.filter(g => 
                    g.name.toLowerCase().includes(term) ||
                    g.phone.includes(term) ||
                    g.nid.includes(term) ||
                    g.custName.toLowerCase().includes(term) ||
                    g.invoiceNo.toLowerCase().includes(term)
                );
            }

            if (filtered.length === 0) {
                tableBody.innerHTML = `<tr><td colspan="9" class="text-center text-muted">لا يوجد ضامنين مطابقين لخيارات البحث.</td></tr>`;
                return;
            }

            filtered.forEach(g => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td><strong>${g.name}</strong></td>
                    <td>${g.phone}</td>
                    <td>${g.nid}</td>
                    <td>${g.address}</td>
                    <td><span class="badge-status cyan">${g.rel}</span></td>
                    <td>${g.custName}</td>
                    <td><strong>${g.invoiceNo}</strong></td>
                    <td>${g.payStatusHtml}</td>
                    <td class="actions-col">
                        <div class="action-buttons">
                            <button class="btn btn-secondary btn-icon-only" onclick="App.Customers.openCard(${g.custId})" title="عرض كرت المشتري والضمانات">
                                <i class="fa-solid fa-address-card text-cyan"></i>
                            </button>
                            <button class="btn btn-secondary btn-icon-only btn-edit-row" onclick="App.Guarantors.openEditModal(${g.saleId}, ${g.guarNum})" title="تعديل بيانات الضامن" data-permission="write">
                                <i class="fa-solid fa-pen-to-square text-orange"></i>
                            </button>
                        </div>
                    </td>
                `;
                tableBody.appendChild(tr);
            });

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
