/* Bakry ERP V9.4.21 R6.5 HF65 — Installments business module. Load after js/app.js. */
App.Installments = {
        receiptInstallmentId: tx => window.BakryCollectionLedgerUtils?.receiptInstallmentId?.(tx) ?? Number(tx?.installmentId ?? tx?.installment_id),
        activeSubTab: 'plans',
        plansPage: 1, plansPageSize: 10, _planRows: [], _planMaps: null,
        overduePage: 1, dueSoonPage: 1, listPageSize: 10, _overdueRows: [], _dueSoonRows: [],
        payingInstallmentId: null,
        payingSaleId: null,
        _paymentSubmitting: false,
        _lastPaymentNotice: null,
        _lastAuditReport: null,

        async _getSaleInstallmentState(saleId, overrides = []) {
            const rows = await MotoDB.getAllByIndex('installments', 'bySaleId', Number(saleId));
            const map = new Map((overrides || []).map(row => [Number(row.id), row]));
            const projected = rows.map(row => map.get(Number(row.id)) || row);
            for (const row of overrides || []) if (!projected.some(item => Number(item.id) === Number(row.id))) projected.push(row);
            return { rows, projected, outstanding: window.BakryInstallmentEngine.fromMinor(window.BakryInstallmentEngine.outstanding(projected)) };
        },

        _assertStoredBalanceMatchesSchedule(sale, rows, transactions = []) {
            if (!sale) throw new Error('عقد البيع غير موجود.');
            const engine = window.BakryInstallmentEngine;
            const paymentRows = (transactions || []).filter(tx => tx.category === 'قسط شهري' && !tx.reversedAt && !tx.reversedByTransactionId);
            for (const row of rows || []) {
                let linked = paymentRows.filter(tx => this.receiptInstallmentId(tx) === Number(row.id));
                if (!linked.length && sale.invoiceNo) {
                    linked = paymentRows.filter(tx => tx.description?.includes(`(${row.installmentNumber})`) && tx.description?.includes(`(${sale.invoiceNo})`));
                }
                const recordedCents = this._getInstallmentPaidMinor(row);
                if (!linked.length && recordedCents > 0) {
                    throw new Error(`تم إيقاف العملية لحماية السجل المحاسبي: القسط رقم ${row.installmentNumber} مسجل عليه تحصيل لكن لم نعثر على إيصال خزينة مرتبط به. شغّل تقرير تدقيق الأقساط أولًا؛ لم نغيّر أي بيانات.`);
                }
                if (!linked.length) continue;
                const receiptCents = linked.reduce((sum,tx)=>sum+engine.toMinor(tx.amount||0),0);
                if (receiptCents !== recordedCents) {
                    throw new Error(`تم إيقاف العملية لحماية الخزينة: مجموع إيصالات القسط رقم ${row.installmentNumber} هو ${engine.fromMinor(receiptCents).toLocaleString('ar-EG')} ج.م، بينما المسجل داخل القسط ${engine.fromMinor(recordedCents).toLocaleString('ar-EG')} ج.م. شغّل تقرير تدقيق الأقساط أولًا؛ لم نغيّر أي بيانات.`);
                }
            }
            const computed = engine.fromMinor(engine.outstanding(rows));
            const stored = engine.roundMoney(sale.remainingAmount || 0);
            if (Math.abs(computed - stored) > 0.01) {
                throw new Error(`تم إيقاف التحصيل لحماية الحسابات: المتبقي المسجل في الفاتورة ${stored.toLocaleString('ar-EG')} ج.م، بينما مجموع أرصدة الأقساط ${computed.toLocaleString('ar-EG')} ج.م. شغّل تقرير تدقيق الأقساط أولًا؛ لم نغيّر أي بيانات.`);
            }
            return computed;
        },

        _getInstallmentPaidMinor(inst) {
            const engine = window.BakryInstallmentEngine;
            const amount = engine.toMinor(inst?.amount || 0);
            if (inst?.status === 'paid' && (inst.paidAmount === null || inst.paidAmount === undefined)) return amount;
            return Math.max(0, Math.min(amount, engine.toMinor(inst?.paidAmount || 0)));
        },

        auditInstallmentData: async function() {
            try {
                const engine = window.BakryInstallmentEngine;
                const [sales, installments, transactions] = await Promise.all([
                    App.PageData?.get('sales') || MotoDB.getAll('sales'), App.PageData?.get('installments') || MotoDB.getAll('installments'), App.PageData?.get('transactions') || MotoDB.getAll('transactions')
                ]);
                const bySale = new Map();
                installments.forEach(row => { const key=Number(row.saleId); if(!bySale.has(key)) bySale.set(key,[]); bySale.get(key).push(row); });
                const byRef = new Map();
                transactions.filter(tx => tx.category === 'قسط شهري' && !tx.reversedAt && !tx.reversedByTransactionId).forEach(tx => {
                    const key=Number(tx.refId); if(!Number.isFinite(key)||key<=0)return;
                    if(!byRef.has(key))byRef.set(key,[]);byRef.get(key).push(tx);
                });
                const issues=[];
                let checked=0;
                for (const sale of sales.filter(item => item.type === 'installment')) {
                    const rows=(bySale.get(Number(sale.id))||[]).slice().sort((a,b)=>Number(a.installmentNumber)-Number(b.installmentNumber));
                    if(!rows.length){issues.push({saleId:sale.id,invoiceNo:sale.invoiceNo,issue:'missing_installment_schedule',message:'الفاتورة لا تحتوي على جدول أقساط.'});continue;}
                    checked++;
                    const linked=rows.flatMap(row=>byRef.get(Number(row.id))||[]);
                    const audit=engine.audit(sale,rows,linked);
                    const missingReceipts=rows.filter(row=>{
                        const paid=this._getInstallmentPaidMinor(row);
                        const receiptSum=(byRef.get(Number(row.id))||[]).filter(tx=>!tx.reversedAt&&!tx.reversedByTransactionId).reduce((sum,tx)=>sum+engine.toMinor(tx.amount||0),0);
                        return paid>0 && receiptSum===0;
                    }).map(row=>Number(row.id));
                    const overCollected=rows.filter(row=>{
                        const paid=(byRef.get(Number(row.id))||[]).filter(tx=>!tx.reversedAt&&!tx.reversedByTransactionId).reduce((sum,tx)=>sum+engine.toMinor(tx.amount||0),0);
                        return paid>engine.toMinor(row.amount||0);
                    }).map(row=>Number(row.id));
                    const problems=[];
                    if(audit.outstandingMismatch)problems.push('sale_remaining_mismatch');
                    if(audit.paidTransactionMismatch)problems.push('paid_amount_vs_treasury_mismatch');
                    if(audit.statusErrors.length)problems.push('installment_status_mismatch');
                    if(missingReceipts.length)problems.push('missing_treasury_receipt');
                    if(overCollected.length)problems.push('over_collected_installment');
                    if(problems.length)issues.push({saleId:sale.id,invoiceNo:sale.invoiceNo,customerId:sale.customerId,problems,details:audit,missingReceiptInstallmentIds:missingReceipts,overCollectedInstallmentIds:overCollected});
                }
                const report={
                    product:'Bakry ERP',report_type:'installment_integrity_audit',report_version:1,
                    created_at:new Date().toISOString(),tenant:window.CloudSync?.tenant?{id:CloudSync.tenant.id,slug:CloudSync.tenant.slug}:null,
                    policy:'قراءة فقط — لم يتم تعديل أو حذف أي فاتورة أو قسط أو إيصال أو حركة خزينة.',
                    summary:{installmentSalesChecked:checked,totalInstallmentSales:sales.filter(item=>item.type==='installment').length,issues:issues.length,clean:issues.length===0},
                    issues
                };
                this._lastAuditReport=report;
                const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json;charset=utf-8'});
                const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=`Bakry_Installment_Audit_${new Date().toISOString().replace(/[:.]/g,'-')}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
                alert(issues.length===0?`اكتمل التدقيق. تمت مراجعة ${checked} فاتورة تقسيط ولم يظهر اختلاف حسب البيانات المتاحة.`:`اكتمل التدقيق دون تعديل البيانات. تمت مراجعة ${checked} فاتورة، وظهر ${issues.length} ملف/ملفات تحتاج مراجعة. تم تنزيل تقرير تفصيلي.`);
                return report;
            } catch(error) {
                alert('تعذر إكمال تدقيق الأقساط: '+(error.message||error));
                throw error;
            }
        },

        render: async function() {
            this.switchSubTab(this.activeSubTab);
        },

        switchSubTab: async function(subTabId) {
            this.activeSubTab = subTabId;
            
            document.querySelectorAll('#installments-page .sub-tab').forEach(btn => {
                btn.classList.remove('active');
                if (btn.getAttribute('data-subtab') === subTabId) btn.classList.add('active');
            });

            document.querySelectorAll('#installments-page .subtab-content').forEach(div => div.classList.remove('active'));
            document.getElementById(`${subTabId}-subtab`).classList.add('active');

            if (subTabId === 'plans') {
                this.searchPlans();
            } else if (subTabId === 'overdues') {
                this.renderOverdues();
            } else if (subTabId === 'due-soon') {
                this.renderDueSoon();
            } else if (subTabId === 'promises') {
                await App.HF9Features?.renderPromises?.();
            } else if (subTabId === 'monthly-dues') {
                const period = document.getElementById('rep-monthly-dues-period');
                if (period && !/^\d{4}-\d{2}$/.test(period.value)) {
                    const now = new Date();
                    period.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                }
                await App.Reports?.calculateMonthlyDuesReport?.();
            }
        },

        searchPlans: async function() {
            const term = document.getElementById('inst-plan-search').value.trim().toLowerCase();
            const tableBody = document.getElementById('installment-plans-table-body');
            tableBody.innerHTML = '';

            const sales = await (App.PageData?.get('sales') || MotoDB.getAll('sales'));
            const instSales = sales.filter(s => s.type === 'installment');
            const [installments, customers, units, products] = await Promise.all([
                (App.PageData?.get('installments') || MotoDB.getAll('installments')), Promise.resolve(allCustomers), Promise.resolve(allUnits), Promise.resolve(allProducts)
            ]);
            const customersById = new Map(customers.map(customer => [Number(customer.id), customer]));
            const unitsById = new Map(units.map(unit => [Number(unit.id), unit]));
            const productsById = new Map(products.map(product => [Number(product.id), product]));
            const installmentsBySale = new Map();
            installments.forEach(inst => {
                const key = Number(inst.saleId);
                if (!installmentsBySale.has(key)) installmentsBySale.set(key, []);
                installmentsBySale.get(key).push(inst);
            });

            let filtered = [];

            for (let s of instSales) {
                const cust = customersById.get(Number(s.customerId));
                const unit = unitsById.get(Number(s.unitId));
                const prod = unit ? productsById.get(Number(unit.productId)) : null;
                
                const custName = cust ? cust.name : 'عميل مجهول';
                const prodBrand = prod ? prod.brand : 'دراجة نارية';
                const chassisNo = unit ? unit.chassis : '';
                const motorNo = unit ? String(unit.motor || '') : '';

                if (term) {
                    if (!custName.toLowerCase().includes(term) &&
                        !String(s.invoiceNo || '').toLowerCase().includes(term) &&
                        !String(chassisNo || '').toLowerCase().includes(term) &&
                        !motorNo.toLowerCase().includes(term)) {
                        continue;
                    }
                }

                filtered.push({ s, cust, prod, unit, custName, prodBrand, chassisNo, motorNo });
            }

            this._planRows=filtered;this._planMaps={installmentsBySale};this.plansPage=1;this.renderPlansPage();
        },

        prevPlansPage(){if(this.plansPage>1){this.plansPage--;this.renderPlansPage();}},
        nextPlansPage(){if(this.plansPage<Math.ceil(this._planRows.length/this.plansPageSize)){this.plansPage++;this.renderPlansPage();}},
        renderPlansPage(){const body=document.getElementById('installment-plans-table-body');if(!body)return;const total=this._planRows.length,pages=Math.max(1,Math.ceil(total/this.plansPageSize));this.plansPage=Math.min(Math.max(1,this.plansPage),pages);const start=(this.plansPage-1)*this.plansPageSize,items=this._planRows.slice(start,start+this.plansPageSize);body.replaceChildren();if(!items.length)body.innerHTML='<tr><td colspan="9" class="text-center text-muted">لا توجد خطط أقساط مطابقة.</td></tr>';items.forEach(item=>{const s=item.s,insts=this._planMaps.installmentsBySale.get(Number(s.id))||[],paidCount=insts.filter(i=>i.status==='paid'||i.status==='partial').length,totalCount=insts.length;const tr=document.createElement('tr');tr.dataset.saleId=String(s.id);tr.innerHTML=`<td><strong>${s.invoiceNo||''}</strong></td><td>${item.custName}</td><td>${item.prodBrand} <span class="text-muted text-xs">(${item.chassisNo})</span><br><small class="text-muted">الموتور: ${item.motorNo||'-'}</small></td><td class="font-bold text-orange">${Number(s.salePrice||0).toLocaleString('ar-EG')} ج.م</td><td>${Number(s.downpayment||0).toLocaleString('ar-EG')} ج.م</td><td class="font-bold text-cyan"><span data-plan-remaining>${Number(s.remainingAmount||0).toLocaleString('ar-EG')} ج.م</span></td><td><strong><span data-plan-paid-count>${paidCount}</span> / <span data-plan-total-count>${totalCount}</span> قسط</strong></td><td><span class="text-xs text-muted">1: ${s.g1_name||'-'}</span><br><span class="text-xs text-muted">2: ${s.g2_name||'-'}</span><br><span class="text-xs text-muted">3: ${s.g3_name||'-'}</span></td><td><button class="btn btn-secondary btn-icon-only" onclick="App.Installments.openPlanCard(${s.id})" title="عرض جدول الأقساط الكامل"><i class="fa-solid fa-list-ol text-cyan"></i></button></td>`;body.appendChild(tr);});const info=document.getElementById('installment-plans-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} خطة — صفحة ${this.plansPage} من ${pages}`:'عرض 0 من 0 خطة';const p=document.getElementById('installment-plans-prev'),n=document.getElementById('installment-plans-next');if(p)p.disabled=this.plansPage===1;if(n)n.disabled=this.plansPage===pages;App.applyPermissions();},

        renderOverdues: async function() {
            const tableBody = document.getElementById('overdue-installments-table-body');
            tableBody.innerHTML = '';

            const [allInstallments, sales] = await Promise.all([
                App.PageData?.get('installments') || MotoDB.getAll('installments'),
                App.PageData?.get('sales') || MotoDB.getAll('sales')
            ]);
            const overdueRows = allInstallments.filter(row => row.status === 'overdue');
            const pendingRows = allInstallments.filter(row => row.status === 'pending');
            const salesById = new Map(sales.map(sale => [Number(sale.id), sale]));
            const customersById = new Map(allCustomers.map(customer => [Number(customer.id), customer]));
            const todayStr = getLocalDateISO();
            const overdues = [...overdueRows, ...pendingRows.filter(i => i.dueDate < todayStr)];

            if (overdues.length === 0) { this._overdueRows=[]; this.overduePage=1; this.renderOverduePage(); return; }

            // Sort by due date ascending (earliest overdue first), then installment number
            overdues.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '') || (a.installmentNumber || 0) - (b.installmentNumber || 0));

            this._overdueRows=overdues.map(inst=>{const cust=customersById.get(Number(inst.customerId));const sale=salesById.get(Number(inst.saleId));const dueTime=new Date(inst.dueDate).getTime(),diffDays=Math.ceil(Math.abs(Date.now()-dueTime)/(1000*60*60*24));return {inst,cust,sale,diffDays,custName:cust?.name||'عميل مجهول',custPhone:cust?App.Security.decrypt(cust.phone):'مجهول',g1Label:sale?`${sale.g1_name||''} (${App.Security.decrypt(sale.g1_phone)||''})`:'غير مسجل',g2Label:sale?`${sale.g2_name||''} (${App.Security.decrypt(sale.g2_phone)||''})`:'غير مسجل'};});
            this.overduePage=1;this.renderOverduePage();
        },
        prevOverduePage(){if(this.overduePage>1){this.overduePage--;this.renderOverduePage();}},
        nextOverduePage(){if(this.overduePage<Math.ceil(this._overdueRows.length/this.listPageSize)){this.overduePage++;this.renderOverduePage();}},
        renderOverduePage(){const body=document.getElementById('overdue-installments-table-body');if(!body)return;const total=this._overdueRows.length,pages=Math.max(1,Math.ceil(total/this.listPageSize));this.overduePage=Math.min(Math.max(1,this.overduePage),pages);const start=(this.overduePage-1)*this.listPageSize,items=this._overdueRows.slice(start,start+this.listPageSize);body.replaceChildren();if(!items.length)body.innerHTML='<tr><td colspan="9" class="text-center text-emerald font-bold p-8">ممتاز! لا يوجد أي عملاء متأخرين عن السداد حالياً في المعرض.</td></tr>';items.forEach(({inst,sale,diffDays,custName,custPhone,g1Label,g2Label})=>{const tr=document.createElement('tr');tr.dataset.installmentId=String(inst.id);tr.innerHTML=`<td><a href="#" onclick="event.preventDefault(); App.Installments.openPlanCard(${inst.saleId})" class="text-cyan font-bold">${custName}</a></td><td class="font-bold text-cyan">${custPhone}</td><td>القسط رقم ${inst.installmentNumber}</td><td class="font-bold text-crimson">${Number(inst.amount||0).toLocaleString('ar-EG')} ج.م</td><td><span class="badge-status danger">${window.BakryDateFields?.formatDate(inst.dueDate)||inst.dueDate}</span></td><td class="font-bold text-crimson">${diffDays} يوم تأخير</td><td><span class="text-xs text-muted">${g1Label}</span></td><td><span class="text-xs text-muted">${g2Label}</span></td><td><button class="btn btn-primary btn-icon-only" onclick="App.Installments.openPayWizard(${inst.id})" title="تحصيل القسط فوراً" data-permission="write"><i class="fa-solid fa-hand-holding-dollar"></i></button></td>`;body.appendChild(tr);});const info=document.getElementById('overdue-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} قسط — صفحة ${this.overduePage} من ${pages}`:'عرض 0 من 0 قسط';const p=document.getElementById('overdue-prev'),n=document.getElementById('overdue-next');if(p)p.disabled=this.overduePage===1;if(n)n.disabled=this.overduePage===pages;App.applyPermissions();},

        renderDueSoon: async function() {
            const tableBody = document.getElementById('due-soon-installments-table-body');
            tableBody.innerHTML = '';

            const [allInstallments, sales] = await Promise.all([
                App.PageData?.get('installments') || MotoDB.getAll('installments'),
                App.PageData?.get('sales') || MotoDB.getAll('sales')
            ]);
            const pendingInstallments = allInstallments.filter(row => row.status === 'pending');
            const salesById = new Map(sales.map(sale => [Number(sale.id), sale]));
            const customersById = new Map(allCustomers.map(customer => [Number(customer.id), customer]));
            const today = new Date();
            const todayStr = getLocalDateISO(today);
            const in7Days = new Date();
            in7Days.setDate(today.getDate() + 7);
            const in7DaysStr = in7Days.toISOString().split('T')[0];

            const dueSoon = pendingInstallments.filter(i => i.dueDate >= todayStr && i.dueDate <= in7DaysStr);

            if (dueSoon.length === 0) { this._dueSoonRows=[]; this.dueSoonPage=1; this.renderDueSoonPage(); return; }

            // Sort by due date ascending (closest due date first), then installment number
            dueSoon.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '') || (a.installmentNumber || 0) - (b.installmentNumber || 0));

            this._dueSoonRows=dueSoon.map(inst=>{const cust=customersById.get(Number(inst.customerId));const sale=salesById.get(Number(inst.saleId));const dueTime=new Date(inst.dueDate).getTime(),nowTime=new Date(todayStr).getTime(),diffDays=Math.ceil((dueTime-nowTime)/(1000*60*60*24));return {inst,sale,diffDays,custName:cust?.name||'عميل مجهول',custPhone:cust?App.Security.decrypt(cust.phone):'مجهول',g1Label:sale?`${sale.g1_name||''} (${App.Security.decrypt(sale.g1_phone)||''})`:'غير مسجل',g2Label:sale?`${sale.g2_name||''} (${App.Security.decrypt(sale.g2_phone)||''})`:'غير مسجل'};});
            this.dueSoonPage=1;this.renderDueSoonPage();
        },
        prevDueSoonPage(){if(this.dueSoonPage>1){this.dueSoonPage--;this.renderDueSoonPage();}},
        nextDueSoonPage(){if(this.dueSoonPage<Math.ceil(this._dueSoonRows.length/this.listPageSize)){this.dueSoonPage++;this.renderDueSoonPage();}},
        renderDueSoonPage(){const body=document.getElementById('due-soon-installments-table-body');if(!body)return;const total=this._dueSoonRows.length,pages=Math.max(1,Math.ceil(total/this.listPageSize));this.dueSoonPage=Math.min(Math.max(1,this.dueSoonPage),pages);const start=(this.dueSoonPage-1)*this.listPageSize,items=this._dueSoonRows.slice(start,start+this.listPageSize);body.replaceChildren();if(!items.length)body.innerHTML='<tr><td colspan="9" class="text-center text-emerald font-bold p-8">لا يوجد أقساط تستحق اليوم أو خلال الـ 7 أيام القادمة.</td></tr>';items.forEach(({inst,diffDays,custName,custPhone,g1Label,g2Label})=>{const remainingLabel=diffDays===0?'<span class="badge-status danger">يستحق اليوم!</span>':`خلال ${diffDays} يوم`;const tr=document.createElement('tr');tr.dataset.installmentId=String(inst.id);tr.innerHTML=`<td><a href="#" onclick="event.preventDefault(); App.Installments.openPlanCard(${inst.saleId})" class="text-cyan font-bold">${custName}</a></td><td class="font-bold text-cyan">${custPhone}</td><td>القسط رقم ${inst.installmentNumber}</td><td class="font-bold text-orange">${Number(inst.amount||0).toLocaleString('ar-EG')} ج.م</td><td><span class="badge-status warning">${window.BakryDateFields?.formatDate(inst.dueDate)||inst.dueDate}</span></td><td><strong class="text-cyan">${remainingLabel}</strong></td><td><span class="text-xs text-muted">${g1Label}</span></td><td><span class="text-xs text-muted">${g2Label}</span></td><td><button class="btn btn-primary btn-icon-only" onclick="App.Installments.openPayWizard(${inst.id})" title="تحصيل القسط فوراً" data-permission="write"><i class="fa-solid fa-hand-holding-dollar"></i></button></td>`;body.appendChild(tr);});const info=document.getElementById('due-soon-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} قسط — صفحة ${this.dueSoonPage} من ${pages}`:'عرض 0 من 0 قسط';const p=document.getElementById('due-soon-prev'),n=document.getElementById('due-soon-next');if(p)p.disabled=this.dueSoonPage===1;if(n)n.disabled=this.dueSoonPage===pages;App.applyPermissions();},

        openPlanCard: async function(saleId) {
            const id = Number(saleId);
            const sale = await MotoDB.getById('sales', id);
            if (!sale) return;

            const cust = allCustomers.find(c => Number(c.id) === Number(sale.customerId));
            const unit = allUnits.find(u => Number(u.id) === Number(sale.unitId));
            const prod = unit ? allProducts.find(p => Number(p.id) === Number(unit.productId)) : null;
            
            const saleInsts = (await MotoDB.getAllByIndex('installments', 'bySaleId', id)).sort((a,b) => a.installmentNumber - b.installmentNumber);

            let tableRowsHtml = '';
            saleInsts.forEach(i => {
                const paidValue = Number(i.paidAmount || (i.status === 'paid' ? i.amount : 0));
                const dueBalance = Math.max(0, Number(i.amount || 0) - paidValue);
                const badgeColor = i.status === 'paid' ? 'success' : i.status === 'partial' ? 'info' : i.status === 'overdue' ? 'danger' : 'warning';
                const statusLbl = i.status === 'paid' ? 'مسدد بالكامل' : i.status === 'partial' ? `مسدد جزئيًا — المتبقي ${dueBalance.toLocaleString('ar-EG')} ج.م` : i.status === 'overdue' ? `متأخر — المتبقي ${dueBalance.toLocaleString('ar-EG')} ج.م` : 'مستحق قادماً';
                const actionBtn = i.status !== 'paid' ? 
                    `<div style="display:flex; gap:4px;">
                        <button class="btn btn-primary btn-icon-only" onclick="App.Installments.openPayWizard(${i.id})" title="تحصيل القسط" data-permission="write">
                            <i class="fa-solid fa-hand-holding-dollar"></i>
                        </button>
                        ${(currentRole !== 'viewer') ? `
                        <button class="btn btn-secondary btn-icon-only btn-edit-row allow-acc-edit" onclick="App.closeDetailsViewer(); App.Installments.openEditDueDate(${i.id})" title="تعديل تاريخ الاستحقاق/الملاحظات">
                            <i class="fa-solid fa-calendar-days text-orange"></i>
                        </button>
                        ` : ''}
                    </div>` : 
                    `<div style="display:flex; gap:4px;">
                        <button class="btn btn-secondary btn-icon-only" onclick="App.Installments.printReceipt(${i.id})" title="طباعة الإيصال">
                            <i class="fa-solid fa-print"></i>
                        </button>
                        <button class="btn btn-secondary btn-icon-only btn-edit-row allow-acc-edit" onclick="App.closeDetailsViewer(); App.Installments.openEditPayment(${i.id})" title="تعديل قيمة/تاريخ التحصيل">
                            <i class="fa-solid fa-pen text-orange"></i>
                        </button>
                        <button class="btn btn-danger btn-icon-only btn-delete-row allow-acc-delete" onclick="App.closeDetailsViewer(); App.Installments.deletePayment(${i.id})" title="إلغاء/حذف التحصيل">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>`;

                tableRowsHtml += `
                    <tr data-installment-id="${i.id}">
                        <td>${i.status !== 'paid' ? `<input type="checkbox" class="bulk-inst-check" value="${i.id}" aria-label="تحديد القسط ${i.installmentNumber}">` : '<span>—</span>'}</td>
                        <td>القسط ${i.installmentNumber}</td>
                        <td class="font-bold">${Number(i.amount).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2})} ج.م${paidValue>0?`<br><small class="text-emerald">محصل: ${paidValue.toLocaleString('ar-EG')} ج.م</small>`:''}</td>
                        <td>${window.BakryDateFields?.formatDate(i.dueDate) || i.dueDate}</td>
                        <td><span class="badge-status ${badgeColor}">${statusLbl}</span></td>
                        <td>${i.paidDate ? (window.BakryDateFields?.formatDate(i.paidDate) || i.paidDate) : '-'}</td>
                        <td>${i.notes || '-'}</td>
                        <td>${actionBtn}</td>
                    </tr>
                `;
            });

            // Load collection notes
            const saleNotes = (await MotoDB.getAllByIndex('collection_notes', 'bySaleId', id)).sort((a,b) => b.id - a.id);
            
            let notesRowsHtml = '';
            if (saleNotes.length === 0) {
                notesRowsHtml = '<p class="text-muted text-xs p-2 text-center">لا يوجد أي ملاحظات تحصيل مسجلة لهذا العقد بعد.</p>';
            } else {
                notesRowsHtml = `
                    <div style="max-height: 200px; overflow-y: auto; border: 1px solid var(--border-color); border-radius: 6px; padding: 10px; background: rgba(15,23,42,0.4);">
                `;
                saleNotes.forEach(n => {
                    const deleteBtn = (currentRole === 'admin' || n.user === currentRole) ? 
                        `<button class="btn btn-danger btn-icon-only text-xs btn-delete-row" style="padding:2px 6px; font-size:10px; height:24px; width:24px; min-width:24px;" onclick="App.Installments.deleteCollectionNote(${n.id}, ${saleId})" title="حذف"><i class="fa-solid fa-trash"></i></button>` : '';
                    
                    const editBtn = (currentRole === 'admin' || n.user === currentRole) ? 
                        `<button class="btn btn-secondary btn-icon-only text-xs btn-edit-row allow-sales-edit" style="padding:2px 6px; font-size:10px; height:24px; width:24px; min-width:24px;" onclick="App.Installments.openEditCollectionNote(${n.id}, ${saleId})" title="تعديل"><i class="fa-solid fa-pen"></i></button>` : '';

                    notesRowsHtml += `
                        <div style="border-bottom: 1px dashed var(--border-color); padding: 8px 0; display: flex; justify-content: space-between; align-items: flex-start;">
                            <div style="flex: 1;">
                                <div style="display: flex; gap: 10px; font-size: 11px; color: var(--text-muted);">
                                    <span><i class="fa-regular fa-clock"></i> ${window.BakryDateFields?.formatDate(n.date) || n.date}</span>
                                    <span><i class="fa-solid fa-user"></i> الكاتب: <strong class="text-cyan">${n.user === 'admin' ? 'Admin' : n.user}</strong></span>
                                </div>
                                <p style="font-size: 13px; color: var(--text-main); margin-top: 4px; white-space: pre-wrap;">${n.note}</p>
                            </div>
                            <div style="display:flex; gap:4px; align-items:center; margin-right:10px;">
                                ${editBtn}
                                ${deleteBtn}
                            </div>
                        </div>
                    `;
                });
                notesRowsHtml += '</div>';
            }

            const notesFormHtml = currentRole !== 'viewer' ? `
                <div class="form-group mt-3" data-permission="write">
                    <label style="font-size:13px; font-weight:600;"><i class="fa-solid fa-comment-dots"></i> إضافة ملاحظة متابعة جديدة:</label>
                    <div style="display:flex; gap:10px; margin-top:5px;">
                        <textarea id="new-collection-note-text" rows="2" placeholder="اكتب تفاصيل الاتصال، وعد السداد، أو موقف العميل..." class="flex-1" style="padding: 8px; border-radius: 6px; background: rgba(15,23,42,0.6); color: #fff; border: 1px solid var(--border-color); font-size: 13px; font-family:'Cairo';"></textarea>
                        <button type="button" class="btn btn-primary" onclick="App.Installments.saveCollectionNote(${saleId})" style="padding:0 20px; font-size:13px;"><i class="fa-solid fa-paper-plane"></i> إضافة</button>
                    </div>
                </div>
            ` : '';

            const contentHtml = `
                <div class="details-summary-header">
                    <h2>جدول أقساط العقد (${sale.invoiceNo}) - العميل: ${cust ? cust.name : 'مجهول'}</h2>
                    <span class="badge-status success">${sale.months} شهر تقسيط</span>
                </div>
                <div class="details-info-table">
                    <div class="info-cell"><span>المركبة المبيعة:</span><strong>${prod ? prod.brand : 'موتوسيكل'} | شاسيه: ${unit ? unit.chassis : '-'}</strong></div>
                    <div class="info-cell"><span>سعر بيع التقسيط:</span><strong>${sale.salePrice.toLocaleString('ar-EG')} ج.م</strong></div>
                    <div class="info-cell"><span>مقدم التعاقد:</span><strong>${sale.downpayment.toLocaleString('ar-EG')} ج.م</strong></div>
                    <div class="info-cell"><span>المتبقي بالأقساط:</span><strong data-plan-remaining>${sale.remainingAmount.toLocaleString('ar-EG')} ج.م</strong></div>
                    <div class="info-cell"><span>الأقساط المسددة:</span><strong><span data-plan-paid-count>${saleInsts.filter(row => row.status === 'paid' || row.status === 'partial').length}</span> / ${saleInsts.length}</strong></div>
                </div>

                <div class="details-section-title"><i class="fa-solid fa-list-ol"></i> دفعات الأقساط وجدول السداد المستحق</div>
                <div class="bulk-payment-toolbar"><span>حدد أكثر من قسط لتحصيلهم معاً بالقيمة الكاملة لكل قسط.</span><button type="button" class="btn btn-primary" onclick="App.Installments.paySelectedInstallments(${saleId})" data-permission="write"><i class="fa-solid fa-hand-holding-dollar"></i> تحصيل الأقساط المحددة</button></div>
                <table class="data-table small-table mt-2">
                    <thead>
                        <tr>
                            <th><input type="checkbox" id="bulk-inst-all" aria-label="تحديد كل الأقساط المستحقة" onchange="App.Installments.toggleBulkSelection(this)"></th>
                            <th>رقم الدفعة</th>
                            <th>قيمة القسط</th>
                            <th>تاريخ الاستحقاق</th>
                            <th>حالة السداد</th>
                            <th>تاريخ التحصيل</th>
                            <th>ملاحظات</th>
                            <th>إجراء</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tableRowsHtml}
                    </tbody>
                </table>

                <div class="details-section-title mt-4"><i class="fa-solid fa-comments"></i> سجل متابعة التحصيل والتواصل للعميل</div>
                ${notesRowsHtml}
                ${notesFormHtml}
            `;

            App.openDetailsViewer("خطة الأقساط وجدول السداد الفردي", contentHtml);
            const viewerBody = document.getElementById('viewer-modal-body');
            if (viewerBody) viewerBody.dataset.planSaleId = String(id);
            App.applyPermissions();
        },

        saveCollectionNote: async function(saleId) {
            const noteText = document.getElementById('new-collection-note-text').value.trim();
            if (!noteText) {
                alert("يرجى كتابة نص الملاحظة أولاً.");
                return;
            }

            const now = new Date();
            const dateStr = now.getFullYear() + '-' + 
                            String(now.getMonth()+1).padStart(2,'0') + '-' + 
                            String(now.getDate()).padStart(2,'0') + ' ' + 
                            String(now.getHours()).padStart(2,'0') + ':' + 
                            String(now.getMinutes()).padStart(2,'0');

            const noteObj = {
                saleId: saleId,
                date: dateStr,
                user: currentRole,
                note: noteText
            };

            try {
                await MotoDB.add('collection_notes', noteObj);
                App.logActivity("إضافة ملاحظة تحصيل", `إضافة ملاحظة متابعة جديدة للعقد رقم ${saleId}`);
                await App.saveAutoBackup();
                this.openPlanCard(saleId);
            } catch (err) {
                alert("فشل إضافة الملاحظة: " + err);
            }
        },

        deleteCollectionNote: async function(noteId, saleId) {
            if (await BakryDialogs.confirm("هل تريد بالتأكيد حذف ملاحظة المتابعة هذه؟")) {
                try {
                    await MotoDB.delete('collection_notes', noteId);
                    App.logActivity("حذف ملاحظة تحصيل", `حذف ملاحظة متابعة للبيع رقم ${saleId}`);
                    await App.saveAutoBackup();
                    this.openPlanCard(saleId);
                } catch (err) {
                    alert("فشل حذف الملاحظة: " + err);
                }
            }
        },

        openEditCollectionNote: async function(noteId, saleId) {
            try {
                const noteObj = await MotoDB.getById('collection_notes', noteId);
                if (!noteObj) return;

                const newText = prompt("تعديل ملاحظة المتابعة والتحصيل للعميل:", noteObj.note);
                if (newText !== null) {
                    const trimmed = newText.trim();
                    if (!trimmed) {
                        alert("لا يمكن حفظ ملاحظة فارغة.");
                        return;
                    }

                    const now = new Date();
                    const dateStr = now.getFullYear() + '-' + 
                                    String(now.getMonth()+1).padStart(2,'0') + '-' + 
                                    String(now.getDate()).padStart(2,'0') + ' ' + 
                                    String(now.getHours()).padStart(2,'0') + ':' + 
                                    String(now.getMinutes()).padStart(2,'0') + ' (معدل)';

                    noteObj.note = trimmed;
                    noteObj.date = dateStr;
                    noteObj.user = currentRole;

                    await MotoDB.update('collection_notes', noteObj);
                    App.logActivity("تعديل ملاحظة تحصيل", `تعديل ملاحظة متابعة للبيع رقم ${saleId}`);
                    await App.saveAutoBackup();
                    this.openPlanCard(saleId);
                }
            } catch (err) {
                alert("فشل تعديل الملاحظة: " + err);
            }
        },

        toggleBulkSelection: function(master) {
            document.querySelectorAll('#details-viewer-modal .bulk-inst-check').forEach(cb => { cb.checked = master.checked; });
        },

        paySelectedInstallments: async function(saleId) {
            const button = document.querySelector('#viewer-modal-body .bulk-payment-toolbar button');
            if (this._paymentSubmitting) return;
            const ids = [...document.querySelectorAll('#details-viewer-modal .bulk-inst-check:checked')].map(x => Number(x.value));
            if (new Set(ids).size !== ids.length) { alert('تم تحديد أحد الأقساط أكثر من مرة.'); return; }
            if (!ids.length) { alert('حدد قسطاً واحداً على الأقل.'); return; }
            if (!await BakryDialogs.confirm(`تأكيد تحصيل ${ids.length} قسط/أقساط بالقيمة الكاملة؟`)) return;
            const date = prompt('تاريخ التحصيل (YYYY-MM-DD):', getLocalDateISO());
            if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { alert('تاريخ التحصيل غير صحيح.'); return; }
            const method = prompt('طريقة الدفع (نقدي / تحويل / فودافون كاش):', 'نقدي') || 'نقدي';
            this._paymentSubmitting = true;
            this._setPaymentButtonBusy(button, true, 'جارٍ اعتماد التحصيل…');
            try {
                const all = await MotoDB.getAllByIndex('installments', 'bySaleId', Number(saleId));
                const byId = new Map(all.map(item => [Number(item.id), item]));
                const selected = ids.map(id => byId.get(id)).filter(x => x && x.status !== 'paid' && Number(x.saleId) === Number(saleId));
                if (selected.length !== ids.length) throw new Error('تغيرت حالة أحد الأقساط. لم نعتمد أي إيصال؛ أعد فتح الكارت وحاول مرة أخرى.');
                const sale = await MotoDB.getById('sales', Number(saleId));
                if (!sale) throw new Error('عقد البيع غير موجود.');
                const engine = window.BakryInstallmentEngine;
                const projectedBefore = all;
                const allTransactions = await MotoDB.getAll('transactions');
                const currentOutstanding = this._assertStoredBalanceMatchesSchedule(sale, projectedBefore, allTransactions);
                const dueById = new Map(selected.map(item => [Number(item.id), engine.fromMinor(Math.max(0, engine.toMinor(item.amount) - this._getInstallmentPaidMinor(item)))]));
                if ([...dueById.values()].some(value => value <= 0)) throw new Error('يوجد قسط محدد لا يوجد عليه مبلغ متبقٍ. حدّث الجدول ثم حاول مرة أخرى.');
                const total = engine.fromMinor([...dueById.values()].reduce((sum,value)=>sum+engine.toMinor(value),0));
                const firstCode = await MotoDB.generateNextTxCode();
                const match = /^(.*?)(\d+)$/.exec(String(firstCode));
                if (!match) throw new Error('تعذر إنشاء أرقام إيصالات التحصيل.');
                const firstNumber = Number(match[2]);
                const customerName = allCustomers.find(c => Number(c.id) === Number(sale.customerId))?.name || 'مجهول';
                const paidInstallments = selected.map(inst => ({
                    ...inst,
                    status: 'paid',
                    paidAmount: engine.fromMinor(engine.toMinor(inst.amount) - 0),
                    paidDate: date,
                    notes: (inst.notes ? inst.notes + ' | ' : '') + (this._getInstallmentPaidMinor(inst) > 0 ? 'استكمال تحصيل جزئي + تحصيل جماعي' : 'تحصيل جماعي')
                }));
                const transactions = paidInstallments.map((inst, index) => ({
                    code: `${match[1]}${firstNumber + index}`,
                    date,
                    type: 'قبض',
                    category: 'قسط شهري',
                    amount: dueById.get(Number(inst.id)),
                    description: `تحصيل جماعي للقسط رقم (${inst.installmentNumber}) للعميل (${customerName}) - فاتورة (${sale.invoiceNo || ''})`,
                    user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات',
                    paymentMethod: method,
                    refId: inst.id, installmentId: inst.id, saleId: Number(sale.id), customerId: Number(sale.customerId)
                }));
                const projectedAfter = all.map(item => paidInstallments.find(paid => Number(paid.id) === Number(item.id)) || item);
                const newOutstanding = engine.fromMinor(engine.outstanding(projectedAfter));
                const updatedSale = { ...sale, remainingAmount: newOutstanding };
                await MotoDB.applyInstallmentPaymentBatch({ installments: paidInstallments, sale: updatedSale, transactions, collectionOperation: { operationId: MotoDB.makeRecordUuid() } });

                App.logActivity('تحصيل جماعي للأقساط', `تحصيل ${paidInstallments.length} قسط بمبلغ إجمالي ${total} ج.م للعقد ${sale.invoiceNo || saleId}`);
                App.saveAutoBackup();
                this._lastPaymentNotice = `تم تحصيل ${paidInstallments.length} قسط بنجاح — إجمالي ${total.toLocaleString('ar-EG')} ج.م`;
                try {
                    await this._refreshInstallmentBackground(saleId);
                    this._showPlanPaymentSuccess(this._lastPaymentNotice);
                } catch (refreshError) {
                    console.warn('تم اعتماد الأقساط محليًا، وتعذر تحديث بعض مؤشرات الواجهة فورًا:', refreshError?.message || refreshError);
                }
                this._markInstallmentsCollected(paidInstallments);
            } catch (err) {
                alert('تعذر إتمام التحصيل الجماعي: ' + (err.message || err));
            } finally {
                this._paymentSubmitting = false;
                this._setPaymentButtonBusy(button, false);
            }
        },

        async _refreshInstallmentBackground(saleId) {
            const id = Number(saleId);
            if (!Number.isFinite(id) || id <= 0) return;
            const [sale, rows] = await Promise.all([
                MotoDB.getById('sales', id),
                MotoDB.getAllByIndex('installments', 'bySaleId', id)
            ]);
            if (!sale) return;
            const paidCount = rows.filter(row => row.status === 'paid' || row.status === 'partial').length;
            const planRow = document.querySelector(`#installment-plans-table-body tr[data-sale-id="${id}"]`);
            if (planRow) {
                const remaining = planRow.querySelector('[data-plan-remaining]');
                const paid = planRow.querySelector('[data-plan-paid-count]');
                const total = planRow.querySelector('[data-plan-total-count]');
                if (remaining) remaining.textContent = `${Number(sale.remainingAmount || 0).toLocaleString('ar-EG')} ج.م`;
                if (paid) paid.textContent = String(paidCount);
                if (total) total.textContent = String(rows.length);
            }

            // The detail card remains visible behind the payment dialog and is refreshed
            // only when it already belongs to this sale. Other pages are not navigated.
            const viewer = document.getElementById('details-viewer-modal');
            const viewerBody = document.getElementById('viewer-modal-body');
            const viewerIsOpen = viewer && !viewer.classList.contains('hidden') && Number(viewerBody?.dataset.planSaleId) === id;
            if (viewerIsOpen) {
                const scrollNodes = [...viewerBody.querySelectorAll('.table-responsive, [data-scroll-preserve]')];
                const scrollPositions = scrollNodes.map(node => ({ nodeKey: node.dataset.scrollPreserve || '', top: node.scrollTop, left: node.scrollLeft }));
                await this.openPlanCard(id);
                const updatedBody = document.getElementById('viewer-modal-body');
                const newScrollNodes = [...(updatedBody?.querySelectorAll('.table-responsive, [data-scroll-preserve]') || [])];
                newScrollNodes.forEach((node,index) => {
                    const previous = scrollPositions[index];
                    if (previous) { node.scrollTop = previous.top; node.scrollLeft = previous.left; }
                });
            }

            // Refresh currently visible reminder lists without a page reload.
            const installmentsPage = document.getElementById('installments-page');
            if (installmentsPage?.classList.contains('active')) {
                const overdueTab = document.getElementById('overdues-subtab');
                const dueSoonTab = document.getElementById('due-soon-subtab');
                if (overdueTab?.classList.contains('active')) await this.renderOverdues();
                else if (dueSoonTab?.classList.contains('active')) await this.renderDueSoon();
            }
        },

        _setPaymentButtonBusy: function(button, busy, label = 'جارٍ الحفظ…') {
            if (!button) return;
            if (busy) {
                button.dataset.originalHtml ||= button.innerHTML;
                button.disabled = true;
                button.setAttribute('aria-busy', 'true');
                button.innerHTML = `<span class="bakry-inline-spinner" aria-hidden="true"></span><span>${label}</span>`;
            } else {
                button.disabled = false;
                button.removeAttribute('aria-busy');
                if (button.dataset.originalHtml) {
                    button.innerHTML = button.dataset.originalHtml;
                    delete button.dataset.originalHtml;
                }
            }
        },

        _markInstallmentsCollected: function(items) {
            for (const item of items || []) {
                document.querySelectorAll(`[data-installment-id="${Number(item.id)}"]`).forEach(row => {
                    const cells = row.querySelectorAll('td');
                    const actionCell = cells[cells.length - 1];
                    if (actionCell) actionCell.innerHTML = this._successSvgMarkup('تم التحصيل');
                    row.classList.add('bakry-payment-confirmed-row');
                    row.setAttribute('aria-label', `تم تحصيل القسط رقم ${item.installmentNumber}`);
                    if (row.closest('#overdue-installments-table-body, #due-soon-installments-table-body')) {
                        setTimeout(() => row.remove(), 1800);
                    }
                });
            }
        },

        _successSvgMarkup: function(text = 'تم التحصيل بنجاح') {
            return `<span class="bakry-payment-success"><svg viewBox="0 0 24 24" role="img" aria-label="تم بنجاح" focusable="false"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="m7 12.5 3.2 3.1L17.5 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${text}</span></span>`;
        },

        _showPlanPaymentSuccess: function(text) {
            const body = document.getElementById('viewer-modal-body');
            if (!body) return;
            body.querySelector('[data-payment-success-banner]')?.remove();
            const banner = document.createElement('div');
            banner.dataset.paymentSuccessBanner = 'true';
            banner.className = 'bakry-payment-success-banner';
            banner.innerHTML = this._successSvgMarkup(text);
            body.prepend(banner);
        },

        openPayWizard: async function(instId) {
            if (this._paymentSubmitting) return;
            this.payingInstallmentId = Number(instId);
            const inst = await MotoDB.getById('installments', this.payingInstallmentId);
            if (!inst) return;
            this.payingSaleId = Number(inst.saleId) || null;
            if (inst.status === 'paid') { alert('هذا القسط مسدد بالكامل بالفعل.'); return; }
            const engine = window.BakryInstallmentEngine;
            const dueBalance = engine.fromMinor(Math.max(0, engine.toMinor(inst.amount) - this._getInstallmentPaidMinor(inst)));
            if (dueBalance <= 0) { alert('لا يوجد مبلغ متبقٍ على هذا القسط.'); return; }

            const cust = allCustomers.find(c => Number(c.id) === Number(inst.customerId));
            document.getElementById('pay-inst-cust-name').textContent = cust ? cust.name : 'مجهول';
            document.getElementById('pay-inst-number').textContent = `القسط رقم ${inst.installmentNumber}`;
            document.getElementById('pay-inst-due-date').textContent = inst.dueDate;
            document.getElementById('pay-inst-amount').textContent = `${Number(inst.amount).toLocaleString('ar-EG')} ج.م — المتبقي ${dueBalance.toLocaleString('ar-EG')} ج.م`;
            document.getElementById('pay-actual-amount').value = dueBalance.toFixed(2);
            document.getElementById('pay-actual-date').value = getLocalDateISO();
            document.getElementById('pay-notes').value = '';
            const button = document.querySelector('#installment-pay-modal .modal-footer .btn-primary');
            if (button) { button.disabled = false; button.removeAttribute('aria-busy'); button.innerHTML = '<i class="fa-solid fa-receipt"></i> تأكيد تحصيل القسط'; delete button.dataset.originalHtml; }
            const result = document.getElementById('pay-installment-result');
            if (result) { result.classList.add('hidden'); result.innerHTML = ''; }
            document.getElementById('installment-pay-modal').classList.remove('hidden');
        },

        closePayModal: function() {
            if (this._paymentSubmitting) return;
            document.getElementById('installment-pay-modal')?.classList.add('hidden');
        },

        submitPayment: async function() {
            if (this._paymentSubmitting) return;
            const instId = Number(this.payingInstallmentId);
            if (!instId) return;
            const button = document.querySelector('#installment-pay-modal .modal-footer .btn-primary');
            this._paymentSubmitting = true;
            this._setPaymentButtonBusy(button, true, 'جارٍ تسجيل التحصيل…');
            const resultEl = document.getElementById('pay-installment-result');
            try {
                const engine = window.BakryInstallmentEngine;
                const inst = await MotoDB.getById('installments', instId);
                if (!inst) throw new Error('القسط غير موجود.');
                if (inst.status === 'paid') throw new Error('هذا القسط مسدد بالكامل بالفعل؛ لم يتم إنشاء إيصال جديد.');
                const actualPaidCents = engine.toMinor(document.getElementById('pay-actual-amount').value);
                const notes = document.getElementById('pay-notes').value.trim();
                if (!Number.isSafeInteger(actualPaidCents) || actualPaidCents <= 0) throw new Error('يرجى إدخال مبلغ صحيح مدفوع.');
                const amountCents = engine.toMinor(inst.amount);
                const oldPaidCents = this._getInstallmentPaidMinor(inst);
                const dueCents = Math.max(0, amountCents - oldPaidCents);
                if (actualPaidCents > dueCents) throw new Error(`المبلغ المدفوع أكبر من المتبقي على القسط (${engine.fromMinor(dueCents).toLocaleString('ar-EG')} ج.م).`);
                const newPaidCents = oldPaidCents + actualPaidCents;
                const selectedDateStr = document.getElementById('pay-actual-date').value;
                if (!selectedDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(selectedDateStr)) throw new Error('يرجى إدخال تاريخ تحصيل صحيح (YYYY-MM-DD).');
                const sale = await MotoDB.getById('sales', inst.saleId);
                if (!sale) throw new Error('عقد البيع غير موجود.');
                const { projected } = await this._getSaleInstallmentState(inst.saleId);
                const currentTransactions = await MotoDB.getAll('transactions');
                this._assertStoredBalanceMatchesSchedule(sale, projected, currentTransactions);
                const updatedInstallment = {
                    ...inst,
                    status: newPaidCents >= amountCents ? 'paid' : 'partial',
                    paidAmount: engine.fromMinor(newPaidCents),
                    paidDate: selectedDateStr,
                    notes: notes || inst.notes || ''
                };
                const projectedAfter = projected.map(row => Number(row.id) === Number(inst.id) ? updatedInstallment : row);
                const newOutstanding = engine.fromMinor(engine.outstanding(projectedAfter));
                const cust = allCustomers.find(c => Number(c.id) === Number(inst.customerId));
                const firstCode = await MotoDB.generateNextTxCode();
                const timeNow = new Date();
                const timeStr = selectedDateStr + ' ' + String(timeNow.getHours()).padStart(2,'0') + ':' + String(timeNow.getMinutes()).padStart(2,'0');
                const txObj = {
                    code: firstCode,
                    date: timeStr,
                    type: 'قبض',
                    category: 'قسط شهري',
                    amount: engine.fromMinor(actualPaidCents),
                    description: `${newPaidCents >= amountCents ? 'استكمال تحصيل' : 'تحصيل جزئي'} للقسط رقم (${inst.installmentNumber}) للعميل (${cust ? cust.name : 'مجهول'}) - فاتورة (${sale.invoiceNo || ''})`,
                    user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات',
                    paymentMethod: document.getElementById('pay-inst-payment-method').value || 'نقدي',
                    refId: inst.id, installmentId: Number(inst.id), saleId: Number(sale.id), customerId: Number(inst.customerId || sale.customerId)
                };
                const updatedSale = { ...sale, remainingAmount: newOutstanding };
                await MotoDB.applyInstallmentPaymentBatch({ installments: [updatedInstallment], sale: updatedSale, transactions: [txObj], collectionOperation: { operationId: MotoDB.makeRecordUuid() } });

                App.logActivity('تحصيل قسط شهري', `${newPaidCents >= amountCents ? 'استكمال' : 'تحصيل جزئي'} القسط رقم (${inst.installmentNumber}) للعميل (${cust ? cust.name : 'مجهول'}) بمبلغ (${engine.fromMinor(actualPaidCents).toLocaleString('ar-EG')} ج.م)`);
                App.saveAutoBackup();
                if (updatedInstallment.status === 'paid') this._markInstallmentsCollected([updatedInstallment]);
                const successText = updatedInstallment.status === 'paid' ? 'تم تحصيل القسط بالكامل بنجاح' : `تم تسجيل دفعة جزئية بنجاح — المتبقي ${engine.fromMinor(amountCents-newPaidCents).toLocaleString('ar-EG')} ج.م`;
                App.showDesktopToast?.('نجاح تحصيل القسط', successText, { kind: 'success', category: 'payment_success' });
                if (resultEl) {
                    resultEl.classList.remove('hidden');
                    resultEl.innerHTML = this._successSvgMarkup(successText);
                }
                if (button) button.innerHTML = this._successSvgMarkup('تم الحفظ بنجاح');
                try {
                    await this._refreshInstallmentBackground(inst.saleId);
                    this._showPlanPaymentSuccess(successText);
                } catch (refreshError) {
                    console.warn('تم اعتماد التحصيل محليًا، وتعذر تحديث بعض مؤشرات الواجهة فورًا:', refreshError?.message || refreshError);
                }
                setTimeout(() => {
                    document.getElementById('installment-pay-modal')?.classList.add('hidden');
                    this._paymentSubmitting = false;
                    this.payingInstallmentId = null;
                    this.payingSaleId = null;
                    if (button) { button.disabled = false; button.removeAttribute('aria-busy'); button.innerHTML = '<i class="fa-solid fa-receipt"></i> تأكيد تحصيل القسط'; delete button.dataset.originalHtml; }
                }, 520);
            } catch (err) {
                if (resultEl) { resultEl.classList.add('hidden'); resultEl.innerHTML = ''; }
                this._paymentSubmitting = false;
                this._setPaymentButtonBusy(button, false);
                alert('حدث خطأ أثناء حفظ عملية التحصيل: ' + (err.message || err));
            }
        },

        tafqeet: function(amount) {
            const num = Number(amount) || 0;
            if (num === 0) return 'صفر جنيه مصري لا غير';

            const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة',
                          'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
            const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
            const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

            function convertGroup(n) {
                let parts = [];
                const h = Math.floor(n / 100);
                const rem = n % 100;
                if (h > 0) parts.push(hundreds[h]);
                if (rem > 0) {
                    if (rem < 20) {
                        parts.push(ones[rem]);
                    } else {
                        const u = rem % 10;
                        const t = Math.floor(rem / 10);
                        if (u > 0) parts.push(ones[u] + ' و' + tens[t]);
                        else parts.push(tens[t]);
                    }
                }
                return parts.join(' و');
            }

            const intPart = Math.floor(num);
            const decPart = Math.round((num - intPart) * 100);

            let parts = [];
            const millions = Math.floor((intPart % 1000000000) / 1000000);
            const thousands = Math.floor((intPart % 1000000) / 1000);
            const remainder = intPart % 1000;

            if (millions > 0) {
                if (millions === 1) parts.push('مليون');
                else if (millions === 2) parts.push('مليونان');
                else if (millions >= 3 && millions <= 10) parts.push(convertGroup(millions) + ' ملايين');
                else parts.push(convertGroup(millions) + ' مليون');
            }
            if (thousands > 0) {
                if (thousands === 1) parts.push('ألف');
                else if (thousands === 2) parts.push('ألفان');
                else if (thousands >= 3 && thousands <= 10) parts.push(convertGroup(thousands) + ' آلاف');
                else parts.push(convertGroup(thousands) + ' ألف');
            }
            if (remainder > 0) {
                parts.push(convertGroup(remainder));
            }

            let text = parts.join(' و');
            if (!text) text = 'صفر';
            let result = 'فقط وقدره ' + text + ' جنيهاً مصرياً';
            if (decPart > 0) {
                result += ' و' + convertGroup(decPart) + ' قرشاً';
            }
            result += ' لا غير';
            return result;
        },

        printReceipt: async function(instId) {
            const inst = await MotoDB.getById('installments', instId);
            if (!inst) return;

            const cust = allCustomers.find(c => Number(c.id) === Number(inst.customerId));
            const sale = await MotoDB.getById('sales', inst.saleId);
            const invoiceBranchName = sale
                ? await (window.BakryBranchIdentity?.resolveName(sale.branchUuid, sale.invoiceBranch, sale.branch) || Promise.resolve(sale.invoiceBranch || sale.branch || 'الفرع الرئيسي'))
                : '';
            const unit = sale ? allUnits.find(u => Number(u.id) === Number(sale.unitId)) : null;
            const prod = unit ? allProducts.find(p => Number(p.id) === Number(unit.productId)) : null;

            // Load all installments for this sale to compute accurate counts
            const saleInsts = (await MotoDB.getAllByIndex('installments', 'bySaleId', Number(inst.saleId))).sort((a,b) => a.installmentNumber - b.installmentNumber);
            const totalInsts = saleInsts.length || (sale ? sale.months : 0);
            const remainingCount = saleInsts.filter(i => i.status !== 'paid' && Number(i.id) !== Number(inst.id)).length;
            const paidVal = Number(inst.paidAmount || inst.amount || 0);
            const tafqeetText = this.tafqeet(paidVal);

            // Dynamic @page size for A4 printing (Receipt occupies half A4 height)
            let printStyle = document.getElementById('receipt-page-style');
            if (!printStyle) {
                printStyle = document.createElement('style');
                printStyle.id = 'receipt-page-style';
                document.head.appendChild(printStyle);
            }
            printStyle.innerHTML = '@media print { @page { size: A4 portrait; margin: 5mm 8mm 5mm 8mm; } }';

            const printBody = document.getElementById('receipt-print-body');
            printBody.innerHTML = `
                <div class="installment-receipt-a5 bakry-paper-invoice">
                    <!-- Receipt Header -->
                    <div class="a5-receipt-header">
                        <div class="a5-header-brand">
                            <div class="a5-brand-info">
                                <h2 style="font-family:'Cairo',sans-serif;font-weight:900;color:#17365d;border-bottom:3px double #b88726;padding-bottom:6px;">${BRANDING.name || 'معرض جديد'}</h2>
                                <p>${BRANDING.address ? `العنوان: ${BRANDING.address}` : 'المركز الرئيسي'} ${BRANDING.phone ? `| هاتف: ${BRANDING.phone}` : ''}</p>
                                ${invoiceBranchName ? `<p>فرع التحصيل: <strong>${invoiceBranchName}</strong></p>` : ''}
                            </div>
                        </div>
                        <div class="a5-header-badge">
                            <div class="a5-badge-title">إيصال سداد قسط شهري</div>
                            <div class="a5-badge-no">REC-${inst.id + 1000}</div>
                            <div class="a5-badge-date">تاريخ السداد: ${window.BakryDateFields?.formatDate(inst.paidDate || getLocalDateISO()) || (inst.paidDate || getLocalDateISO())}</div>
                        </div>
                    </div>

                    <!-- Customer & Vehicle Info Box -->
                    <div class="a5-box">
                        <div class="a5-box-title"><i class="fa-solid fa-user-check"></i> بيانات العميل والتعاقد والمركبة</div>
                        <div class="a5-grid">
                            <div class="a5-grid-item"><span class="a5-lbl">اسم العميل:</span><strong class="a5-val">${cust ? cust.name : 'غير مسجل'}</strong></div>
                            <div class="a5-grid-item"><span class="a5-lbl">رقم الفاتورة/العقد:</span><strong class="a5-val text-primary">${sale ? sale.invoiceNo : '-'}</strong></div>
                            <div class="a5-grid-item"><span class="a5-lbl">المركبة المباعة:</span><strong class="a5-val">${prod ? prod.brand : 'موتوسيكل'} ${prod && prod.model ? `(${prod.model})` : ''}</strong></div>
                            <div class="a5-grid-item"><span class="a5-lbl">رقم الهاتف:</span><strong class="a5-val" dir="ltr">${cust ? (cust.phone || '-') : '-'}</strong></div>
                            <div class="a5-grid-item"><span class="a5-lbl">الرقم القومي:</span><strong class="a5-val" style="font-family:monospace;">${cust ? (cust.nid || '-') : '-'}</strong></div>
                            <div class="a5-grid-item"><span class="a5-lbl">اللون والشاسيه:</span><strong class="a5-val">${unit ? unit.color : '-'} | <span style="font-family:monospace;">${unit ? unit.chassis : '-'}</span></strong></div>
                        </div>
                    </div>

                    <!-- Installment Details Table Box -->
                    <div class="a5-box">
                        <div class="a5-box-title"><i class="fa-solid fa-file-invoice-dollar"></i> تفاصيل القسط والمبلغ المحصل</div>
                        <table class="a5-table">
                            <thead>
                                <tr>
                                    <th>بيان الدفعة</th>
                                    <th>رقم القسط</th>
                                    <th>تاريخ الاستحقاق</th>
                                    <th>المبلغ المحصل</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td><strong>سداد دفعة قسط شهري</strong></td>
                                    <td>قسط (${inst.installmentNumber}) من أصل (${totalInsts})</td>
                                    <td>${window.BakryDateFields?.formatDate(inst.dueDate) || inst.dueDate || '-'}</td>
                                    <td class="a5-amount-cell">${paidVal.toLocaleString('ar-EG')} ج.م</td>
                                </tr>
                            </tbody>
                        </table>
                        <div class="a5-tafqeet">
                            <span class="a5-tafqeet-lbl">المبلغ بالحروف:</span>
                            <strong class="a5-tafqeet-val">${tafqeetText}</strong>
                        </div>
                    </div>

                    <!-- Financial Summary Matrix -->
                    <div class="a5-summary-grid">
                        <div class="a5-summary-cell">
                            <span class="s-lbl">إجمالي العقد</span>
                            <span class="s-val">${sale ? sale.salePrice.toLocaleString('ar-EG') : 0} ج.م</span>
                        </div>
                        <div class="a5-summary-cell highlight-paid">
                            <span class="s-lbl">المسدد بالإيصال</span>
                            <span class="s-val">${paidVal.toLocaleString('ar-EG')} ج.م</span>
                        </div>
                        <div class="a5-summary-cell highlight-rem">
                            <span class="s-lbl">المتبقي من العقد</span>
                            <span class="s-val">${sale ? sale.remainingAmount.toLocaleString('ar-EG') : 0} ج.م</span>
                        </div>
                        <div class="a5-summary-cell">
                            <span class="s-lbl">الأقساط المتبقية</span>
                            <span class="s-val">${remainingCount} قسط</span>
                        </div>
                    </div>

                    ${inst.notes ? `
                    <div class="a5-notes-box">
                        <strong>ملاحظات:</strong> ${inst.notes}
                    </div>` : ''}

                    <!-- Signatures -->
                    <div class="a5-signatures-row">
                        <div class="a5-sig-box">
                            <div class="a5-sig-title">توقيع المستلم (الخزينة)</div>
                            <div class="a5-sig-line">التوقيع والختم</div>
                        </div>
                        <div class="a5-sig-box">
                            <div class="a5-sig-title">توقيع العميل المسدد</div>
                            <div class="a5-sig-line">الاسم والتوقيع</div>
                        </div>
                    </div>

                    <!-- Receipt Footer Notes -->
                    <div class="a5-footer">
                        ${BRANDING.receiptFooter ? `<div class="a5-footer-custom">${BRANDING.receiptFooter}</div>` : ''}
                        <div class="a5-footer-sys">
                            <span>المستخدم: ${currentRole === 'admin' ? 'الإدارة' : currentRole}</span>
                            <span>وقت الطباعة: ${new Date().toLocaleTimeString('ar-EG', {hour:'2-digit', minute:'2-digit'})}</span>
                            <span>نظام Moto_ERP | Hossam Hamaki</span>
                        </div>
                    </div>

                    <!-- Cutting Guide Line for Half-A4 Page -->
                    <div class="a5-cut-guide">
                        <span>✂</span> <span>خط قص الورقة (منتصف صفحة A4)</span> <span>✂</span>
                    </div>
                </div>
            `;

            document.getElementById('receipt-modal-title-lbl').textContent = `عرض وطباعة إيصال سداد القسط المالي (REC-${inst.id + 1000})`;
            document.getElementById('receipt-print-modal').classList.remove('hidden');
        },

        deletePayment: async function(instId) {
            const inst = await MotoDB.getById('installments', instId);
            if (!inst) return;
            if (currentRole !== 'admin' && currentRole !== 'accounting') {
                alert('غير مسموح بإلغاء التحصيل.');
                return;
            }
            const adminPassword = await BakryDialogs.password('تأكيد عملية مالية حساسة: أدخل كلمة مرور مدير النظام (Admin) لإلغاء تحصيل هذا القسط.');
            if (adminPassword === null || adminPassword === undefined) return;
            if (typeof PWD_CONFIG === 'undefined' || String(adminPassword) !== String(PWD_CONFIG.admin || '')) {
                alert('كلمة مرور المدير غير صحيحة. لم يتم تغيير أي بيانات.');
                return;
            }
            if (!await BakryDialogs.confirm('تأكيد إلغاء التحصيل؟ سيتم إعادة قيمة الإيصالات إلى مديونية العميل وتسجيل حركات صرف عكسية في الخزينة، مع الاحتفاظ بالإيصالات الأصلية في سجل المراجعة.')) return;
            try {
                const engine = window.BakryInstallmentEngine;
                const sale = await MotoDB.getById('sales', inst.saleId);
                if (!sale) throw new Error('عقد البيع غير موجود.');
                const { projected } = await this._getSaleInstallmentState(inst.saleId);
                const txs = await MotoDB.getAll('transactions');
                this._assertStoredBalanceMatchesSchedule(sale, projected, txs);
                const cust = allCustomers.find(c => Number(c.id) === Number(inst.customerId));
                let linked = txs.filter(t => t.category === 'قسط شهري' && Number(t.refId) === Number(inst.id) && !t.reversedAt && !t.reversedByTransactionId);
                if (!linked.length) {
                    linked = txs.filter(t => t.category === 'قسط شهري' && !t.reversedAt && !t.reversedByTransactionId && t.description?.includes(`قسط شهري رقم (${inst.installmentNumber})`) && t.description?.includes(`فاتورة (${sale.invoiceNo || ''})`));
                }
                if (!linked.length) throw new Error('لم نعثر على إيصالات خزينة فعالة مرتبطة بالقسط؛ لم يتم تغيير أي بيانات. راجع تقرير تدقيق الأقساط.');
                if (linked.some(t => t.type !== 'قبض' || !(Number(t.amount) > 0))) throw new Error('توجد حركة غير متوقعة ضمن إيصالات القسط؛ أوقفنا العملية لحماية الخزينة.');
                const paidCents = linked.reduce((sum, row) => sum + engine.toMinor(row.amount || 0), 0);
                if (paidCents !== this._getInstallmentPaidMinor(inst)) throw new Error('إجمالي الإيصالات لا يطابق المبلغ المسجل على القسط؛ لم يتم تغيير أي بيانات. شغّل تقرير تدقيق الأقساط.');
                const stamp = new Date().toISOString();
                const updatedTransactions = linked.map(row => ({
                    ...row,
                    reversedAt: stamp,
                    reversalReason: 'إلغاء تحصيل القسط بكلمة مرور المدير',
                    reversedByRole: currentRole || 'admin'
                }));
                const reversals = linked.map(row => ({
                    code: `REV-${row.code || row.id}`,
                    type: 'صرف',
                    category: 'عكس تحصيل قسط',
                    amount: engine.fromMinor(engine.toMinor(row.amount || 0)),
                    date: stamp,
                    description: `عكس إيصال تحصيل ${row.code || row.id} للقسط رقم (${inst.installmentNumber}) — فاتورة (${sale.invoiceNo || sale.id})`,
                    refId: Number(inst.id),
                    saleId: Number(sale.id),
                    installmentId: Number(inst.id),
                    reversalOfTransactionId: Number(row.id),
                    user: currentRole || 'admin',
                    paymentMethod: row.paymentMethod || ''
                }));
                const resetInstallment = { ...inst, status: 'pending', paidAmount: 0, paidDate: null };
                const projectedAfter = projected.map(row => Number(row.id) === Number(inst.id) ? resetInstallment : row);
                const updatedSale = { ...sale, remainingAmount: engine.fromMinor(engine.outstanding(projectedAfter)) };
                await MotoDB.applyInstallmentPaymentBatch({ installments: [resetInstallment], sale: updatedSale, transactions: reversals, updatedTransactions });
                App.logActivity('إلغاء تحصيل قسط', `إلغاء ${linked.length} إيصال للقسط رقم (${inst.installmentNumber}) للعميل (${cust ? cust.name : 'مجهول'}) بقيمة ${engine.fromMinor(paidCents)} جنيه بعد تحقق كلمة مرور المدير. تم الاحتفاظ بالأصل وتسجيل عكس خزينة.`);
                try { await App.saveAutoBackup(); } catch (backupError) { console.warn('تم إلغاء التحصيل بنجاح لكن تعذر إنشاء النسخة الاحتياطية التلقائية:', backupError); }
                await this.openPlanCard(inst.saleId);
                if (typeof this.render === 'function') this.render();
            } catch (err) {
                alert('فشل إلغاء التحصيل: ' + (err.message || err));
            }
        },

        deletePaymentVoucher: async function(transactionId, adminPassword) {
            if (currentRole !== 'admin' && currentRole !== 'accounting') {
                await BakryDialogs.alert('غير مسموح بعكس إيصال التحصيل.');
                return false;
            }
            if (!App.Auth?.checkPasswordMatch?.('admin', adminPassword)) {
                await BakryDialogs.alert('كلمة مرور المدير غير صحيحة. لم يتم تغيير أي بيانات.');
                return false;
            }
            let committed = false;
            try {
                const engine = window.BakryInstallmentEngine;
                const tx = await MotoDB.getById('transactions', transactionId);
                if (!tx || String(tx.category || '') !== 'قسط شهري' || String(tx.type || tx.transactionType || '') !== 'قبض') {
                    throw new Error('هذا المسار مخصص لإلغاء إيصال قبض قسط شهري واحد فقط.');
                }
                if (tx.reversedAt || tx.reversedByTransactionId ||
                    (await MotoDB.getAll('transactions')).some(row => Number(row.reversalOfTransactionId) === Number(tx.id))) {
                    throw new Error('الإيصال سبق عكسه؛ لا يمكن عكسه مرة أخرى.');
                }
                const installmentId = this.receiptInstallmentId(tx);
                if (!Number.isSafeInteger(installmentId) || installmentId <= 0) {
                    throw new Error('الإيصال لا يحمل مرجع قسط ثابتًا. راجع تقرير تدقيق الأقساط قبل أي إجراء.');
                }
                const inst = await MotoDB.getById('installments', installmentId);
                if (!inst) throw new Error('القسط المرتبط بالإيصال غير موجود.');
                const sale = await MotoDB.getById('sales', inst.saleId);
                if (!sale || Number(tx.saleId || sale.id) !== Number(sale.id)) {
                    throw new Error('تعذر مطابقة إيصال التحصيل مع عقد القسط.');
                }
                const { projected } = await this._getSaleInstallmentState(inst.saleId);
                const transactions = await MotoDB.getAll('transactions');
                this._assertStoredBalanceMatchesSchedule(sale, projected, transactions);
                const activeReceipts = transactions.filter(row =>
                    row.category === 'قسط شهري' &&
                    this.receiptInstallmentId(row) === installmentId &&
                    !row.reversedAt && !row.reversedByTransactionId &&
                    !transactions.some(reversal => Number(reversal.reversalOfTransactionId) === Number(row.id))
                );
                const selected = activeReceipts.find(row => Number(row.id) === Number(tx.id));
                if (!selected) throw new Error('الإيصال غير موجود ضمن التحصيلات الفعالة لهذا القسط.');
                if (activeReceipts.some(row => row.type !== 'قبض' || !(Number(row.amount) > 0))) {
                    throw new Error('توجد إيصالات غير متوافقة؛ أوقفنا العملية لحماية رصيد العميل والخزينة.');
                }
                const paidCents = activeReceipts.reduce((sum, row) => sum + engine.toMinor(row.amount || 0), 0);
                if (paidCents !== this._getInstallmentPaidMinor(inst)) {
                    throw new Error('إجمالي الإيصالات لا يطابق السداد المسجل على القسط؛ لم يتم تغيير أي بيانات.');
                }
                const amountCents = engine.toMinor(selected.amount || 0);
                if (amountCents <= 0 || amountCents > paidCents) throw new Error('قيمة الإيصال غير صالحة للعكس.');
                const remainingPaidCents = paidCents - amountCents;
                const updatedInstallment = {
                    ...inst,
                    paidAmount: engine.fromMinor(remainingPaidCents),
                    status: remainingPaidCents >= engine.toMinor(inst.amount || 0)
                        ? 'paid' : remainingPaidCents > 0 ? 'partial' : 'pending',
                    paidDate: remainingPaidCents > 0 ? (inst.paidDate || null) : null
                };
                const reversalId = MotoDB.makeCloudLocalId();
                const stamp = new Date().toISOString();
                const updatedReceipt = {
                    ...selected,
                    reversedAt: stamp,
                    reversedByTransactionId: Number(reversalId),
                    reversalReason: 'عكس إيصال قسط منفرد بكلمة مرور المدير',
                    reversedByRole: currentRole || 'admin'
                };
                const reversal = {
                    id: Number(reversalId),
                    code: await MotoDB.generateNextTxCode(),
                    date: stamp,
                    type: 'صرف',
                    category: 'عكس تحصيل قسط',
                    amount: engine.fromMinor(amountCents),
                    description: `عكس إيصال القسط ${selected.code || selected.id} — القسط رقم (${inst.installmentNumber}) — فاتورة (${sale.invoiceNo || sale.id})`,
                    refId: Number(inst.id),
                    installmentId: Number(inst.id),
                    saleId: Number(sale.id),
                    customerId: Number(inst.customerId || sale.customerId),
                    reversalOfTransactionId: Number(selected.id),
                    user: currentRole || 'admin',
                    paymentMethod: selected.paymentMethod || ''
                };
                if (!await BakryDialogs.confirm(
                    `إلغاء إيصال واحد فقط: ${selected.code || selected.id}\\nقيمة الإيصال: ${engine.fromMinor(amountCents).toLocaleString('ar-EG')} ج.م\\nسيُخفض المسدد على القسط بهذا المبلغ، ويُعاد المبلغ إلى مديونية العميل، ويُسجل صرف عكسي بالخزينة. ستظل بقية إيصالات القسط كما هي.\\nهل تريد المتابعة؟`
                )) return false;
                const projectedAfter = projected.map(row => Number(row.id) === Number(inst.id) ? updatedInstallment : row);
                const updatedSale = { ...sale, remainingAmount: engine.fromMinor(engine.outstanding(projectedAfter)) };
                if (typeof App.TreasuryReconciliation?._createVerifiedCleanupBackup !== 'function') {
                    throw new Error('آلية النسخ الاحتياطي المالي الموثق غير متاحة؛ لم يتم عكس الإيصال.');
                }
                await App.TreasuryReconciliation._createVerifiedCleanupBackup();
                await MotoDB.applyInstallmentPaymentBatch({
                    installments: [updatedInstallment],
                    sale: updatedSale,
                    transactions: [reversal],
                    updatedTransactions: [updatedReceipt]
                });
                committed = true;
                try {
                    App.logActivity(
                        'عكس إيصال قسط منفرد',
                        `تم عكس الإيصال ${selected.code || selected.id} بقيمة ${engine.fromMinor(amountCents)} ج.م للقسط رقم (${inst.installmentNumber}) بعد التحقق من كلمة مرور المدير. تم الاحتفاظ بالأصل وتسجيل حركة خزينة عكسية.`
                    );
                } catch (auditError) { console.warn('تم حفظ عكس الإيصال ذريًا، وتعذر تسجيل رسالة النشاط الإضافية:', auditError); }
                try { await App.saveAutoBackup(); }
                catch (backupError) { console.warn('تم اعتماد عكس الإيصال ذريًا لكن تعذر تحديث النسخة الاحتياطية التلقائية:', backupError); }
                try {
                    await this.openPlanCard(inst.saleId);
                    if (typeof this.render === 'function') this.render();
                } catch (refreshError) { console.warn('تم عكس الإيصال، لكن تعذر تحديث بطاقة العقد فورًا:', refreshError); }
                await BakryDialogs.alert('تم عكس الإيصال المحدد فقط بنجاح. بقية إيصالات القسط لم تتغير.');
                return true;
            } catch (error) {
                await BakryDialogs.alert(committed
                    ? 'تم عكس الإيصال بنجاح، لكن حدث خطأ بعد الحفظ أثناء تحديث الشاشة: ' + (error?.message || error)
                    : 'تعذر عكس الإيصال: ' + (error?.message || error) + '\\nلم يتم اعتماد أي تعديل مالي.');
                return committed;
            }
        },

        openEditPayment: async function(instId) {
            const inst = await MotoDB.getById('installments', instId);
            if (!inst) return;
            if (currentRole !== 'admin' && currentRole !== 'accounting' && currentRole !== 'sales') {
                alert('غير مسموح بتعديل التحصيلات.');
                return;
            }
            const engine = window.BakryInstallmentEngine;
            const sale = await MotoDB.getById('sales', inst.saleId);
            if (!sale) return;
            const { projected } = await this._getSaleInstallmentState(inst.saleId);
            const txs = await MotoDB.getAll('transactions');
            try { this._assertStoredBalanceMatchesSchedule(sale, projected, txs); }
            catch (error) { alert(error.message); return; }
            let receipts = txs.filter(t => t.category === 'قسط شهري' && Number(t.refId) === Number(inst.id) && !t.reversedAt && !t.reversedByTransactionId);
            if (!receipts.length) receipts = txs.filter(t => t.category === 'قسط شهري' && !t.reversedAt && !t.reversedByTransactionId && t.description?.includes(`قسط شهري رقم (${inst.installmentNumber})`) && t.description?.includes(`فاتورة (${sale.invoiceNo || ''})`));
            receipts.sort((a,b) => String(a.date || '').localeCompare(String(b.date || '')) || Number(a.id) - Number(b.id));
            if (!receipts.length) {
                alert('لم يتم العثور على إيصال خزينة مرتبط بهذا القسط. لم نغير الرصيد أو حالة القسط حتى لا نفقد أثرًا محاسبيًا قديمًا. راجع تقرير تدقيق الأقساط.');
                return;
            }
            const targetReceipt = receipts[receipts.length - 1];
            const otherReceiptsCents = receipts.filter(tx => Number(tx.id) !== Number(targetReceipt.id)).reduce((sum, tx) => sum + engine.toMinor(tx.amount || 0), 0);
            const newAmountStr = prompt(`أدخل قيمة الإيصال المحدد (${targetReceipt.code || targetReceipt.id}) فقط. إجمالي الإيصالات الأخرى: ${engine.fromMinor(otherReceiptsCents).toLocaleString('ar-EG')} ج.م`, Number(targetReceipt.amount || 0).toFixed(2));
            if (newAmountStr === null) return;
            let newAmountCents;
            try { newAmountCents = engine.toMinor(newAmountStr); }
            catch (_) { alert('يرجى إدخال مبلغ صحيح.'); return; }
            if (newAmountCents <= 0 || otherReceiptsCents + newAmountCents > engine.toMinor(inst.amount)) {
                alert(`إجمالي التحصيلات لا يجوز أن يتجاوز قيمة القسط (${Number(inst.amount).toLocaleString('ar-EG')} ج.م).`);
                return;
            }
            const enteredDate = prompt('أدخل تاريخ هذا الإيصال الجديد (يوم/شهر/سنة):', window.BakryDateFields?.formatDate(targetReceipt.date) || getLocalDateISO());
            if (enteredDate === null) return;
            const newDate = window.BakryDateFields?.parseDate(enteredDate) || '';
            if (!newDate) { alert('التاريخ غير صحيح. استخدم يوم/شهر/سنة وتأكد من اليوم والشهر والسنة.'); return; }
            const newNotes = prompt('أدخل ملاحظات التحصيل الجديدة:', inst.notes || '');
            if (newNotes === null) return;
            try {
                const newPaidCents = otherReceiptsCents + newAmountCents;
                const installmentCents = engine.toMinor(inst.amount);
                const updatedInst = {
                    ...inst,
                    paidAmount: engine.fromMinor(newPaidCents),
                    status: newPaidCents >= installmentCents ? 'paid' : (newPaidCents > 0 ? 'partial' : 'pending'),
                    paidDate: newDate,
                    notes: newNotes
                };
                const updatedReceipt = {
                    ...targetReceipt,
                    amount: engine.fromMinor(newAmountCents),
                    date: newDate + ' ' + (String(targetReceipt.date || '').split(' ')[1] || '00:00')
                };
                const projectedAfter = projected.map(row => Number(row.id) === Number(inst.id) ? updatedInst : row);
                const updatedSale = { ...sale, remainingAmount: engine.fromMinor(engine.outstanding(projectedAfter)) };
                await MotoDB.applyInstallmentPaymentBatch({ installments: [updatedInst], sale: updatedSale, updatedTransactions: [updatedReceipt] });
                const cust = allCustomers.find(c => c.id === inst.customerId);
                App.logActivity('تعديل إيصال تحصيل قسط', `تعديل الإيصال ${targetReceipt.code || targetReceipt.id} للقسط رقم (${inst.installmentNumber}) للعميل (${cust ? cust.name : 'مجهول'})`);
                await App.saveAutoBackup();
                await this.openPlanCard(inst.saleId);
                if (typeof this.render === 'function') this.render();
            } catch (err) {
                alert('فشل تعديل التحصيل: ' + (err.message || err));
            }
        },

        openEditDueDate: async function(instId) {
            const inst = await MotoDB.getById('installments', instId);
            if (!inst) return;

            if (currentRole === 'viewer') {
                alert("خطأ: غير مسموح بتعديل تواريخ استحقاق الأقساط لصلاحية العرض فقط.");
                return;
            }

            const sale = await MotoDB.getById('sales', inst.saleId);
            const cust = allCustomers.find(c => c.id === inst.customerId);

            const enteredDate = prompt("أدخل تاريخ الاستحقاق الجديد للقسط (يوم/شهر/سنة):", window.BakryDateFields?.formatDate(inst.dueDate) || inst.dueDate);
            if (enteredDate === null) return;
            const newDate = window.BakryDateFields?.parseDate(enteredDate) || '';
            if (!newDate) {
                alert("التاريخ غير صحيح. استخدم يوم/شهر/سنة وتأكد من صحة التاريخ.");
                return;
            }

            const newNotes = prompt("أدخل ملاحظات الاستحقاق/التحصيل لهذا القسط (اختياري):", inst.notes || '');
            if (newNotes === null) return;

            try {
                // Fetch all installments for this sale
                const installments = await (App.PageData?.get('installments') || MotoDB.getAll('installments'));
                const saleInsts = installments.filter(i => i.saleId === inst.saleId).sort((a,b) => a.installmentNumber - b.installmentNumber);

                const modifiedInsts = [];
                const dateParts = newDate.split('-');
                const baseDate = new Date(Number(dateParts[0]), Number(dateParts[1]) - 1, Number(dateParts[2]));

                for (let other of saleInsts) {
                    if (other.id === inst.id) {
                        other.dueDate = newDate;
                        other.notes = newNotes;
                        modifiedInsts.push(other);
                    } else if (other.installmentNumber > inst.installmentNumber && other.status !== 'paid') {
                        const diffMonths = other.installmentNumber - inst.installmentNumber;
                        const targetMonth = baseDate.getMonth() + diffMonths;
                        
                        // Handle calendar differences between months safely
                        const testDate = new Date(baseDate.getFullYear(), targetMonth, 1);
                        const lastDayOfTargetMonth = new Date(testDate.getFullYear(), testDate.getMonth() + 1, 0).getDate();
                        const targetDay = Math.min(baseDate.getDate(), lastDayOfTargetMonth);
                        
                        const calculatedDate = new Date(baseDate.getFullYear(), targetMonth, targetDay);
                        const yyyy = calculatedDate.getFullYear();
                        const mm = String(calculatedDate.getMonth() + 1).padStart(2, '0');
                        const dd = String(calculatedDate.getDate()).padStart(2, '0');
                        other.dueDate = `${yyyy}-${mm}-${dd}`;
                        modifiedInsts.push(other);
                    }
                }

                // Batch update
                await MotoDB.updateBatch('installments', modifiedInsts);

                App.logActivity("تعديل تاريخ استحقاق أقساط", `تعديل تاريخ القسط رقم (${inst.installmentNumber}) وما يليه للعميل (${cust ? cust.name : 'مجهول'}) لتصبح من تاريخ (${newDate})`);
                await App.saveAutoBackup();

                this.openPlanCard(inst.saleId);
                if (typeof this.render === 'function') this.render();
            } catch (err) {
                alert("فشل تعديل التاريخ: " + err);
            }
        }
    };
