/* Bakry ERP V9.4.21 R6.5 HF65 — Defaults business module. Load after js/app.js. */
App.Defaults = {
        page: 1, pageSize: 10, _rows: [],
        render: async function() {
            const tableBody=document.getElementById('defaults-table-body');if(!tableBody)return;
            tableBody.innerHTML='<tr><td colspan="8" class="text-center text-muted">جارٍ تجهيز بيانات التعثر…</td></tr>';
            const [sales,installments,collectionNotes]=await Promise.all([
                App.PageData?.get?.('sales') || MotoDB.getAll('sales'),
                App.PageData?.get?.('installments') || MotoDB.getAll('installments'),
                App.PageData?.get?.('collection_notes') || MotoDB.getAll('collection_notes')
            ]);
            const overdueByCustomer=new Map(),salesById=new Map(sales.map(s=>[Number(s.id),s])),customersById=new Map((allCustomers||[]).map(c=>[Number(c.id),c])),notesBySale=new Map();for(const note of collectionNotes){const key=Number(note.saleId);if(!notesBySale.has(key))notesBySale.set(key,[]);notesBySale.get(key).push(note);}for(const rows of notesBySale.values())rows.sort((a,b)=>Number(b.id)-Number(a.id));
            const todayStr=getLocalDateISO();
            for(const inst of installments){const isOverdue=inst.status==='overdue'||(inst.status==='pending'&&inst.dueDate<todayStr);if(!isOverdue)continue;const key=Number(inst.customerId||salesById.get(Number(inst.saleId))?.customerId);if(!key)continue;let entry=overdueByCustomer.get(key);if(!entry){entry={installments:[],amountSum:0,saleId:inst.saleId};overdueByCustomer.set(key,entry);}entry.installments.push(inst);entry.amountSum+=Number(inst.amount||0);}
            this._rows=[];for(const [custId,data] of overdueByCustomer){const cust=customersById.get(custId);if(!cust)continue;const sale=salesById.get(Number(data.saleId));const latest=(notesBySale.get(Number(data.saleId))||[])[0];const latestNote=latest?`[${window.BakryDateFields?.formatDate(latest.date)||latest.date}] ${latest.user||''}: ${latest.note||''}`:'لا يوجد سجل تواصل.';this._rows.push({cust,data,sale,latestNote});}
            this._rows.sort((a,b)=>Number(b.data.amountSum)-Number(a.data.amountSum));this.page=1;this.renderPage();
        },
        prevPage(){if(this.page>1){this.page--;this.renderPage();}},
        nextPage(){if(this.page<Math.ceil(this._rows.length/this.pageSize)){this.page++;this.renderPage();}},
        renderPage(){const body=document.getElementById('defaults-table-body');if(!body)return;const total=this._rows.length,pages=Math.max(1,Math.ceil(total/this.pageSize));this.page=Math.min(Math.max(1,this.page),pages);const start=(this.page-1)*this.pageSize,items=this._rows.slice(start,start+this.pageSize);body.replaceChildren();if(!items.length)body.innerHTML='<tr><td colspan="8" class="text-center text-muted">لا يوجد عملاء متعثرون حالياً في النظام. المعرض بصحة جيدة!</td></tr>';for(const {cust,data,sale,latestNote} of items){const tr=document.createElement('tr');const safeName=String(cust.name||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const safeNote=String(latestNote).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const nameArg=JSON.stringify(String(cust.name||'')).replace(/"/g,'&quot;');tr.innerHTML=`<td><strong>${cust.code||cust.id}</strong></td><td><strong>${safeName}</strong></td><td class="font-bold text-cyan">${cust.phone||''}</td><td><strong class="text-orange">${sale?.invoiceNo||'-'}</strong></td><td><span class="badge-status danger">متأخر ${data.installments.length} أقساط</span></td><td class="font-bold text-crimson">${data.amountSum.toLocaleString('ar-EG')} ج.م</td><td style="max-width:250px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${safeNote}"><span class="text-muted text-xs">${safeNote}</span></td><td class="actions-col"><div class="action-buttons"><button class="btn btn-secondary btn-icon-only" onclick="App.Customers.openCard(${cust.id})" title="عرض الكارت"><i class="fa-solid fa-address-card text-cyan"></i></button><button class="btn btn-primary btn-icon-only" onclick="App.Defaults.addContactNoteModal(${data.saleId}, ${nameArg})" title="تسجيل تواصل / ملاحظة"><i class="fa-solid fa-comment-medical"></i></button></div></td>`;body.appendChild(tr);}const info=document.getElementById('defaults-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} عميل — صفحة ${this.page} من ${pages}`:'عرض 0 من 0 عميل';const prev=document.getElementById('defaults-prev'),next=document.getElementById('defaults-next');if(prev)prev.disabled=this.page===1;if(next)next.disabled=this.page===pages;App.applyPermissions();},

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
