/* Bakry ERP V9.3.8 — Defaults business module. Load after js/app.js. */
App.Defaults = {
        render: async function() {
            const tableBody = document.getElementById('defaults-table-body');
            if (!tableBody) {
                console.error('تقرير التعثر غير جاهز: العنصر defaults-table-body غير موجود.');
                return;
            }
            tableBody.innerHTML = '';

            const sales = await MotoDB.getAll('sales');
            const installments = await MotoDB.getAll('installments');
            const collectionNotes = await MotoDB.getAll('collection_notes');
            
            // Group overdue installments by customer
            const overdueByCustomer = {};
            const todayStr = getLocalDateISO();

            installments.forEach(inst => {
                const isOverdue = inst.status === 'overdue' || (inst.status === 'pending' && inst.dueDate < todayStr);
                if (isOverdue) {
                    const custId = inst.customerId;
                    if (!overdueByCustomer[custId]) {
                        overdueByCustomer[custId] = {
                            installments: [],
                            amountSum: 0,
                            saleId: inst.saleId
                        };
                    }
                    overdueByCustomer[custId].installments.push(inst);
                    overdueByCustomer[custId].amountSum += inst.amount;
                }
            });

            const customerIds = Object.keys(overdueByCustomer);
            if (customerIds.length === 0) {
                tableBody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">لا يوجد عملاء متعثرون حالياً في النظام. المعرض بصحة جيدة!</td></tr>`;
                return;
            }

            for (let custIdStr of customerIds) {
                const custId = Number(custIdStr);
                const cust = allCustomers.find(c => c.id === custId);
                if (!cust) continue;

                const data = overdueByCustomer[custIdStr];
                const sale = sales.find(s => s.id === data.saleId);
                const invoiceNo = sale ? sale.invoiceNo : '-';

                // Find latest contact note for this customer/sale
                const custNotes = collectionNotes.filter(n => n.saleId === data.saleId);
                let latestNote = 'لا يوجد سجل تواصل.';
                if (custNotes.length > 0) {
                    custNotes.sort((a, b) => b.id - a.id);
                    latestNote = `[${window.BakryDateFields?.formatDate(custNotes[0].date) || custNotes[0].date}] ${custNotes[0].user}: ${custNotes[0].note}`;
                }

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td><strong>${cust.code}</strong></td>
                    <td><strong>${cust.name}</strong></td>
                    <td class="font-bold text-cyan">${cust.phone}</td>
                    <td><strong class="text-orange">${invoiceNo}</strong></td>
                    <td><span class="badge-status danger">متأخر ${data.installments.length} أقساط</span></td>
                    <td class="font-bold text-crimson">${data.amountSum.toLocaleString('ar-EG')} ج.م</td>
                    <td style="max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${latestNote}">
                        <span class="text-muted text-xs">${latestNote}</span>
                    </td>
                    <td class="actions-col">
                        <div class="action-buttons">
                            <button class="btn btn-secondary btn-icon-only" onclick="App.Customers.openCard(${cust.id})" title="عرض الكرت">
                                <i class="fa-solid fa-address-card text-cyan"></i>
                            </button>
                            <button class="btn btn-primary btn-icon-only" onclick="App.Defaults.addContactNoteModal(${data.saleId}, '${cust.name}')" title="تسجيل تواصل / ملاحظة">
                                <i class="fa-solid fa-comment-medical"></i>
                            </button>
                        </div>
                    </td>
                `;
                tableBody.appendChild(tr);
            }

            App.applyPermissions();
        },

        addContactNoteModal: function(saleId, customerName) {
            const noteText = prompt(`تسجيل تواصل جديد مع العميل (${customerName}):\nيرجى كتابة تفاصيل التواصل الهاتفي أو الزيارة الميدانية:`);
            if (noteText === null) return;
            if (!noteText.trim()) {
                alert("يجب كتابة نص الملاحظة لحفظها!");
                return;
            }

            const now = new Date();
            const dateStr = now.toISOString().split('T')[0];
            const noteObj = {
                saleId: saleId,
                date: dateStr,
                user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات',
                note: noteText.trim()
            };

            MotoDB.add('collection_notes', noteObj)
                .then(async () => {
                    await App.saveAutoBackup();
                    alert("تم حفظ ملاحظة التواصل والمتابعة بنجاح!");
                    App.Defaults.render();
                })
                .catch(err => {
                    alert("فشل الحفظ: " + err);
                });
        }
    };
