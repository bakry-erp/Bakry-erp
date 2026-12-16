/* Bakry ERP V9.4.17 R6.1 — HF9 additive business pages. */
(() => {
  'use strict';
  const App = window.App;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const money = value => `${(Number(value)||0).toLocaleString('ar-EG',{maximumFractionDigits:2})} ج.م`;
  const today = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const dateLabel = value => window.BakryDateFields?.formatDate?.(value) || value || '—';
  const all = name => window.MotoDB.getAll(name);
  const dec = value => window.App?.Security?.decrypt?.(value) || value || '';
  const id = () => window.MotoDB.makeCloudLocalId();
  const uuid = () => window.MotoDB.makeRecordUuid();
  const invalidate = stores => stores.forEach(name => App?.invalidateDataSnapshot?.(name));
  const reasonLabel = reason => ({'no-sales':'عميل بدون أي فاتورة بيع','unresolved-installment-contract':'عقد تقسيط يحتاج مراجعة؛ لا يتطابق مع حالة السداد','unknown-sale-type':'نوع عملية البيع غير معروف'}[reason] || 'سبب غير محدد');
  let activeUnclassifiedReason = 'all';
  let returnToUnclassifiedAfterEdit = false;
  let savingUnclassifiedEdit = false;

  function registerPageModules() {
    const registry = window.BakrySQLiteModuleRegistry;
    const bindings = window.BakrySQLitePageBindings;
    if (!registry || !bindings) return;
    const defs = [
      {id:'hf9-customer-credit',title:'الملف الائتماني للعملاء',kind:'derived',stores:['customers','sales','installments'],dependencies:['customers','sales','installments'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'قراءة مشتقة للملف الائتماني من العملاء والعقود والأقساط الأصلية.'},
      {id:'hf9-payment-promises',title:'وعود السداد',kind:'aggregate',stores:['collection_notes','customers','sales','installments'],dependencies:['collections','customers','sales','installments'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'وعود السداد تحفظ كملاحظات تحصيل مرتبطة بالعميل والعقد دون جدول مكرر.'},
      {id:'hf9-guarantor-risk',title:'تحليل مخاطر الضامنين',kind:'derived',stores:['sales','installments','customers'],dependencies:['sales','installments','customers'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'تحليل مشتق لالتزامات الضامنين من سجلات الفواتير والأقساط.'},
      {id:'hf9-unclassified',title:'العملاء غير المصنفين',kind:'derived',stores:['customers','sales','installments'],dependencies:['customers','sales','installments'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'عرض مشتق لمؤشرات تصنيف العملاء دون تخزين نسخة مكررة.'}
    ];
    for (const def of defs) if (!registry.has(def.id)) registry.register(def);
    const pages = [
      {key:'purchases',title:'إدارة المشتريات',pageId:'purchases-page',component:'HF9Purchases',modules:['purchases','units','supplier-dues','treasury','suppliers','products','branches']},
      {key:'customer-credit',title:'الملف الائتماني للعملاء',pageId:'customer-credit-page',component:'HF9CustomerCredit',modules:['hf9-customer-credit']},
      {key:'payment-promises',title:'وعود السداد',pageId:'payment-promises-page',component:'HF9PaymentPromises',modules:['hf9-payment-promises']},
      {key:'guarantor-risk',title:'تحليل مخاطر الضامنين',pageId:'guarantor-risk-page',component:'HF9GuarantorRisk',modules:['hf9-guarantor-risk']},
      {key:'unclassified-customers',title:'العملاء غير المصنفين',pageId:'unclassified-customers-page',component:'HF9Unclassified',modules:['hf9-unclassified']}
    ];
    for (const page of pages) {
      try { bindings.get(page.key); } catch (_) { bindings.registerPage(page); }
    }
    window.BakryHF9SQLiteRegistration = Object.freeze({modules:defs.map(x=>x.id),pages:pages.map(x=>x.key),registered:true});
  }

  async function customerProfile(customerId, data) {
    const customer=(data.customers||[]).find(c=>Number(c.id)===Number(customerId));
    if(!customer) return null;
    const sales=(data.sales||[]).filter(s=>Number(s.customerId)===Number(customerId));
    const installments=data.installments||[];
    let paid=0, late=0, debt=0, completed=0, installmentCount=0, financedValue=0;
    for(const sale of sales){
      if(String(sale.type||'').toLowerCase()!=='installment') continue;
      financedValue += Math.max(0, Number(sale.salePrice)||0);
      const rows=installments.filter(i=>Number(i.saleId)===Number(sale.id));
      if(!rows.length){debt+=Math.max(0,Number(sale.remainingAmount)||0); if((Number(sale.remainingAmount)||0)<=0)completed++; continue;}
      let contractDebt=0, allPaid=true;
      for(const inst of rows){
        installmentCount++;
        const amount=Math.max(0,Number(inst.amount)||0);
        const paidAmount=Math.min(amount,Math.max(0,Number(inst.paidAmount??(inst.status==='paid'?amount:0))||0));
        const remaining=Math.max(0,amount-paidAmount);
        if(remaining<=0.009) paid++; else {allPaid=false;contractDebt+=remaining;}
        const due=String(inst.dueDate||'').slice(0,10), paidDate=String(inst.paidDate||'').slice(0,10);
        if((paidDate && due && paidDate>due) || (remaining>0.009 && due && due<today())) late++;
      }
      debt+=contractDebt;
      if(allPaid && contractDebt<=0.009) completed++;
    }
    const score=Math.max(0,Math.min(100,Math.round(100-(late*9)-(debt>0?Math.min(35,debt/Math.max(1,financedValue)*40):0))));
    const rating=score>=90?'ممتاز':score>=75?'جيد':score>=60?'متوسط':'يحتاج مراجعة';
    return {customer,sales,contracts:sales.filter(s=>String(s.type||'').toLowerCase()==='installment').length,paid,late,debt,completed,installmentCount,score,rating};
  }

  function creditCard(profile, compact=false, title='الملف الائتماني') {
    if(!profile) return '';
    const status=profile.score>=75?'good':profile.score>=60?'mid':'risk';
    return `<section class="hf9-credit-card ${compact?'is-compact':''}" aria-label="${title}"><div class="hf9-credit-head"><strong><i class="fa-solid fa-shield-halved"></i> ${title}</strong><span class="hf9-credit-score ${status}">${profile.rating} · ${profile.score}/100</span></div><div class="hf9-credit-grid"><div><small>العقود السابقة</small><b>${profile.contracts}</b></div><div><small>الأقساط المسددة</small><b>${profile.paid}</b></div><div><small>مرات التأخير</small><b>${profile.late}</b></div><div><small>المديونية الحالية</small><b>${money(profile.debt)}</b></div><div><small>العقود المنتهية</small><b>${profile.completed}</b></div></div><small class="hf9-disclaimer">مؤشر استرشادي مبني على السجل المسجل داخل البرنامج، وليس قرار موافقة تلقائيًا.</small></section>`;
  }

  async function getData() {
    await MotoDB.ensureReady();
    const [customers,sales,installments,products,units,suppliers,branches,purchases,purchaseItems,dues,transactions,notes]=await Promise.all([
      all('customers'),all('sales'),all('installments'),all('products'),all('units'),all('suppliers'),all('branches'),all('purchases'),all('purchase_items'),all('supplier_dues'),all('transactions'),all('collection_notes')
    ]);
    return {customers,sales,installments,products,units,suppliers,branches,purchases,purchaseItems,dues,transactions,notes};
  }

  function renderPurchaseLine() {
    const products=window.__hf9Products||[];
    return `<div class="hf9-purchase-line"><label>المنتج<select class="hf9-line-product"><option value="">اختر المنتج</option>${products.map(p=>`<option value="${Number(p.id)}">${esc(p.name||p.productName||p.brand||`منتج ${p.id}`)}</option>`).join('')}</select></label><label>الكمية<input class="hf9-line-qty" type="number" min="1" step="1" value="1"></label><label>سعر شراء القطعة<input class="hf9-line-cost" type="number" min="0" step="0.01" placeholder="0.00"></label><label>اللون<input class="hf9-line-color" type="text" placeholder="اللون"></label><label class="hf9-line-serials">أرقام الشاسيه (كل رقم في سطر)<textarea class="hf9-line-chassis" rows="2" placeholder="رقم لكل قطعة"></textarea></label><label class="hf9-line-serials">أرقام الموتور (كل رقم في سطر)<textarea class="hf9-line-motor" rows="2" placeholder="رقم لكل قطعة"></textarea></label><button class="btn btn-danger hf9-remove-line" type="button" onclick="this.closest('.hf9-purchase-line').remove()" title="حذف البند"><i class="fa-solid fa-trash"></i></button></div>`;
  }

  function renderPurchaseForm(data) {
    window.__hf9Products=data.products;
    return `<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-file-circle-plus"></i> تسجيل فاتورة شراء</h2><span>يتم إنشاء وحدات مخزون فعلية وفق أرقام الشاسيه والموتور لمنع زيادة المخزون الوهمي.</span></div><div class="hf9-form-grid"><label>المورد<select id="hf9-purchase-supplier"><option value="">اختر المورد</option>${data.suppliers.map(s=>`<option value="${Number(s.id)}">${esc(s.name||s.displayName||s.code||`مورد ${s.id}`)}</option>`).join('')}</select></label><label>الفرع<select id="hf9-purchase-branch"><option value="">اختر الفرع</option>${data.branches.map(b=>`<option value="${Number(b.id)}">${esc(b.name||b.branchName||b.branch||`فرع ${b.id}`)}</option>`).join('')}</select></label><label>تاريخ الشراء<input id="hf9-purchase-date" type="date" value="${today()}"></label><label>رقم فاتورة المورد<input id="hf9-purchase-invoice" type="text" placeholder="رقم الفاتورة"></label></div><div class="hf9-lines-head"><h3>الأصناف والكميات</h3><button class="btn btn-secondary btn-sm" type="button" onclick="App.HF9Features.addPurchaseLine()"><i class="fa-solid fa-plus"></i> إضافة صنف</button></div><div id="hf9-purchase-lines">${renderPurchaseLine()}</div><div class="hf9-form-grid hf9-purchase-totals"><label>الخصم الإجمالي<input id="hf9-purchase-discount" type="number" min="0" step="0.01" value="0"></label><label>المدفوع الآن<input id="hf9-purchase-paid" type="number" min="0" step="0.01" value="0"></label><label>تاريخ استحقاق المتبقي<input id="hf9-purchase-due-date" type="date"></label><label>ملاحظات<input id="hf9-purchase-notes" type="text" placeholder="ملاحظات الفاتورة"></label></div><div class="hf9-form-actions"><button class="btn btn-primary" type="button" onclick="App.HF9Features.savePurchase()"><i class="fa-solid fa-floppy-disk"></i> حفظ فاتورة الشراء</button><span id="hf9-purchase-status" role="status"></span></div></section>`;
  }

  async function renderPurchases() {
    const host=$('hf9-purchases-content'); if(!host) return;
    const data=await getData();
    host.innerHTML=renderPurchaseForm(data)+`<section class="hf9-panel mt-3"><div class="hf9-panel-title"><h2><i class="fa-solid fa-clock-rotate-left"></i> سجل المشتريات</h2><button type="button" class="btn btn-secondary btn-sm" onclick="App.HF9Features.renderPurchases()">تحديث</button></div><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>رقم الفاتورة</th><th>المورد</th><th>التاريخ</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>طباعة</th></tr></thead><tbody>${data.purchases.slice().sort((a,b)=>String(b.purchaseDate||'').localeCompare(String(a.purchaseDate||''))).map(p=>{const sup=data.suppliers.find(s=>Number(s.id)===Number(p.supplierId));return `<tr><td>${esc(p.purchaseNumber||p.supplierInvoiceNo||p.id)}</td><td>${esc(sup?.name||sup?.displayName||'—')}</td><td>${dateLabel(p.purchaseDate)}</td><td>${money(p.totalAmount)}</td><td>${money(p.paidAmount)}</td><td>${money(Math.max(0,(Number(p.totalAmount)||0)-(Number(p.paidAmount)||0)))}</td><td><button class="btn btn-secondary btn-xs" onclick="App.HF9Features.printPurchase(${Number(p.id)})"><i class="fa-solid fa-print"></i> طباعة</button></td></tr>`;}).join('')||'<tr><td colspan="7" class="text-center">لا توجد فواتير مشتريات بعد.</td></tr>'}</tbody></table></div></section>`;
  }

  async function savePurchase() {
    const status=$('hf9-purchase-status');
    const fail=msg=>{if(status)status.textContent=msg;throw new Error(msg);};
    try {
      const data=await getData();
      const supplierId=Number($('hf9-purchase-supplier')?.value), branchId=Number($('hf9-purchase-branch')?.value);
      if(!data.suppliers.some(s=>Number(s.id)===supplierId)) fail('اختر موردًا صحيحًا.');
      if(!data.branches.some(b=>Number(b.id)===branchId)) fail('اختر فرعًا صحيحًا.');
      const lineEls=[...document.querySelectorAll('#hf9-purchase-lines .hf9-purchase-line')];
      if(!lineEls.length) fail('أضف صنفًا واحدًا على الأقل.');
      const units=[], items=[]; let subtotal=0, lineNo=0;
      const chassisKnown=new Set(data.units.map(u=>String(u.chassis||'').trim().toLowerCase()).filter(Boolean));
      const motorKnown=new Set(data.units.map(u=>String(u.motor||'').trim().toLowerCase()).filter(Boolean));
      for(const line of lineEls){
        const productId=Number(line.querySelector('.hf9-line-product')?.value), qty=Number(line.querySelector('.hf9-line-qty')?.value), cost=Number(line.querySelector('.hf9-line-cost')?.value), color=line.querySelector('.hf9-line-color')?.value?.trim()||'';
        if(!data.products.some(p=>Number(p.id)===productId)) fail('يوجد صنف غير محدد أو منتج غير صحيح.');
        if(!Number.isSafeInteger(qty)||qty<1||qty>500) fail('الكمية يجب أن تكون عددًا صحيحًا من 1 إلى 500.');
        if(!Number.isFinite(cost)||cost<0) fail('سعر الشراء غير صحيح.');
        const split=el=>el.value.split(/[\n,؛;]+/).map(x=>x.trim()).filter(Boolean);
        const chassis=split(line.querySelector('.hf9-line-chassis')), motors=split(line.querySelector('.hf9-line-motor'));
        if(chassis.length!==qty||motors.length!==qty) fail(`يجب إدخال ${qty} رقم شاسيه و${qty} رقم موتور لهذا الصنف.`);
        for(let i=0;i<qty;i++){
          const c=chassis[i].toLowerCase(), m=motors[i].toLowerCase();
          if(chassisKnown.has(c)||motorKnown.has(m)) fail('يوجد رقم شاسيه أو موتور مكرر في المخزون أو الفاتورة.');
          chassisKnown.add(c);motorKnown.add(m);
          const unitId=id();
          const unit={id:unitId,productId,branch:(data.branches.find(b=>Number(b.id)===branchId)?.name||data.branches.find(b=>Number(b.id)===branchId)?.branchName||''),branchId,branchUuid:data.branches.find(b=>Number(b.id)===branchId)?.branchUuid||'',chassis:chassis[i],motor:motors[i],color,cost,supplierId,status:'متاح',_cloudUuid:uuid(),_cloudRevision:0};
          units.push(unit); lineNo++;
          items.push({id:id(),productId,unitId,lineNumber:lineNo,quantity:1,unitCost:cost,lineTotal:cost,_cloudUuid:uuid(),_cloudRevision:0});
        }
        subtotal+=qty*cost;
      }
      const discount=Math.max(0,Number($('hf9-purchase-discount')?.value)||0), paid=Math.max(0,Number($('hf9-purchase-paid')?.value)||0), total=Math.max(0,subtotal-discount);
      if(discount>subtotal) fail('الخصم لا يمكن أن يتجاوز إجمالي الشراء.');
      if(paid>total) fail('المدفوع لا يمكن أن يتجاوز إجمالي الفاتورة.');
      const remain=total-paid, purchaseId=id(), now=new Date().toISOString();
      const discountFactor=subtotal>0?total/subtotal:1;
      if(units.length){
        const allocations=units.map((unit,index)=>{const rawCents=Number(unit.cost)*discountFactor*100;const cents=Math.floor(rawCents+1e-8);return {index,cents,fraction:rawCents-cents};});
        const targetCents=Math.round(total*100);let difference=targetCents-allocations.reduce((sum,item)=>sum+item.cents,0);
        const order=allocations.slice().sort((a,b)=>difference>=0?b.fraction-a.fraction:a.fraction-b.fraction);
        let cursor=0;while(difference!==0&&order.length){const item=order[cursor%order.length];const delta=difference>0?1:-1;if(item.cents+delta>=0){item.cents+=delta;difference-=delta;}cursor++;if(cursor>order.length*3&&difference!==0)break;}
        for(const allocation of allocations)units[allocation.index].cost=allocation.cents/100;
      }
      const unitsById=new Map(units.map(unit=>[Number(unit.id),unit]));items.forEach(item=>{const unit=unitsById.get(Number(item.unitId));if(unit){item.unitCost=unit.cost;item.lineTotal=unit.cost;}});
      const purchase={id:purchaseId,supplierId,branchId,purchaseNumber:`PUR-${purchaseId}`,supplierInvoiceNo:$('hf9-purchase-invoice')?.value?.trim()||'',purchaseDate:$('hf9-purchase-date')?.value||today(),status:'received',subtotal,discountAmount:discount,totalAmount:total,paidAmount:paid,remainingAmount:remain,dueDate:$('hf9-purchase-due-date')?.value||'',notes:$('hf9-purchase-notes')?.value?.trim()||'',createdAt:now,_cloudUuid:uuid(),_cloudRevision:0};
      items.forEach(item=>item.purchaseId=purchaseId);
      const writes=[{store:'purchases',method:'add',value:purchase},...units.map(value=>({store:'units',method:'add',value})),...items.map(value=>({store:'purchase_items',method:'add',value}))];
      let due=null, transaction=null;
      if(remain>0.009){due={id:id(),supplierId,purchaseId,invoiceNo:purchase.supplierInvoiceNo||purchase.purchaseNumber,totalAmount:total,paidAmount:paid,remainingAmount:remain,dueDate:purchase.dueDate||purchase.purchaseDate,dueStatus:'unpaid',status:'unpaid',_cloudUuid:uuid(),_cloudRevision:0};writes.push({store:'supplier_dues',method:'add',value:due});}
      if(paid>0.009){const txCode=await MotoDB.generateNextTxCode();transaction={id:id(),code:txCode,date:`${purchase.purchaseDate} 12:00`,type:'صرف',category:'شراء بضاعة',amount:paid,paymentMethod:'نقدي',purchaseId,supplierDueId:due?.id||null,description:`سداد مشتريات ${purchase.purchaseNumber}`,user:currentRole==='admin'?'Admin':currentRole==='accounting'?'موظف حسابات':'موظف مبيعات',_cloudUuid:uuid(),_cloudRevision:0};writes.push({store:'transactions',method:'add',value:transaction});}
      const audit=MotoDB._createAutomaticAudit('purchases','add',purchase,{details:`تسجيل فاتورة مشتريات ${purchase.purchaseNumber} بقيمة ${total} ج.م، المورد ${supplierId}، ${units.length} وحدة.`});
      if(audit) writes.push(MotoDB._auditWrite(audit));
      const cloud=Boolean(window.CloudSync?.isActive?.());
      const outboxChanges=writes.filter(w=>w.store!=='audit_logs').map(w=>({store:w.store,row:w.value,action:'put',operationUuid:uuid()}));
      if(cloud&&audit)outboxChanges.push({store:'audit_logs',row:audit,action:'put',operationUuid:uuid()});
      await MotoDB._withUserMutationLock(async()=>{
        MotoDB._assertUserWriteAllowed();
        await MotoDB.getStorageDriver().commitBatch({writes,...(cloud?{outbox:{changes:outboxChanges,owner:await MotoDB._cloudOperationDeviceMeta(),inFlightOperationUuids:[...(window.CloudSync?.inFlight||[])],now}}:{})});
      });
      MotoDB._rememberAutomaticAudit(audit); invalidate(['purchases','purchase_items','units','supplier_dues','transactions','audit_logs']);
      if(cloud){Promise.resolve(MotoDB.getOutbox()).then(list=>{window.__bakryPendingCount=list.length;window.CloudSync?.updateBadge?.();window.CloudSync?.schedule?.(250);}).catch(()=>{});}
      if(status)status.textContent='تم حفظ فاتورة الشراء وتحديث المخزون والخزينة/المستحقات داخل معاملة SQLite واحدة.';
      await renderPurchases();
    } catch(error) { if(status)status.textContent=`تعذر حفظ الفاتورة: ${error.message||error}`; else console.error(error); }
  }

  async function printPurchase(purchaseId){
    const data=await getData(), p=data.purchases.find(x=>Number(x.id)===Number(purchaseId)); if(!p)return;
    const supplier=data.suppliers.find(x=>Number(x.id)===Number(p.supplierId));
    const items=data.purchaseItems.filter(x=>Number(x.purchaseId)===Number(purchaseId));
    const rows=items.map(it=>{const u=data.units.find(x=>Number(x.id)===Number(it.unitId));const prod=data.products.find(x=>Number(x.id)===Number(it.productId));return `<tr><td>${esc(prod?.name||prod?.productName||'منتج')}</td><td>${esc(u?.chassis||'—')}</td><td>${esc(u?.motor||'—')}</td><td>${money(it.unitCost)}</td></tr>`}).join('');
    const w=window.open('','_blank','width=900,height=700'); if(!w){alert('اسمح بالنوافذ المنبثقة لطباعة الفاتورة.');return;}
    w.document.write(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>فاتورة مشتريات ${esc(p.purchaseNumber)}</title><style>body{font:15px Arial;padding:32px;color:#111}h1{text-align:center}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border:1px solid #aaa;padding:9px;text-align:right}.total{margin-top:22px;line-height:2}</style><h1>معرض البكري — فاتورة مشتريات</h1><p>رقم الفاتورة: ${esc(p.purchaseNumber)} | التاريخ: ${esc(p.purchaseDate)}</p><p>المورد: ${esc(supplier?.name||supplier?.displayName||'')}</p><table><thead><tr><th>المنتج</th><th>الشاسيه</th><th>الموتور</th><th>تكلفة الوحدة</th></tr></thead><tbody>${rows}</tbody></table><div class="total">الإجمالي: ${money(p.subtotal)}<br>الخصم: ${money(p.discountAmount)}<br>الصافي: ${money(p.totalAmount)}<br>المدفوع: ${money(p.paidAmount)}<br>المتبقي: ${money((Number(p.totalAmount)||0)-(Number(p.paidAmount)||0))}</div><script>window.onload=()=>window.print()<\/script></html>`);w.document.close();
  }

  function renderCreditCustomerOptions(query=''){
    const host=$('hf9-credit-results');if(!host)return;
    const q=String(query||'').toLowerCase().trim();
    const customers=window.__hf9CreditCustomers||[];
    const matches=customers.filter(c=>[c?.name,c?.code,dec(c?.phone),dec(c?.nid)].join(' ').toLowerCase().includes(q));
    const visible=matches.slice(0,50);
    host.innerHTML=visible.map(c=>`<button type="button" class="hf9-customer-option" data-customer="${Number(c.id)}" onclick="App.HF9Features.showCustomerCredit(${Number(c.id)})"><strong>${esc(c.name)}</strong><small>${esc(c.code||'')} · ${esc(dec(c.phone)||'')}</small></button>`).join('')||'<p class="hf9-inline-notice">لا توجد نتائج مطابقة.</p>';
    const count=$('hf9-credit-result-count');if(count)count.textContent=`${visible.length} من ${matches.length} نتيجة${matches.length>50?' — اكتب مزيدًا من البيانات لتضييق البحث':''}`;
  }
  async function renderCreditPage(){
    const host=$('hf9-credit-content');if(!host)return;const data=await getData();window.__hf9CreditCustomers=data.customers;
    host.innerHTML=`<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-address-card"></i> الملف الائتماني</h2><span>اختر عميلاً لعرض تاريخه المالي وسلوكه في السداد.</span></div><label class="hf9-search-label">بحث باسم العميل أو الهاتف أو الرقم القومي<input id="hf9-credit-search" type="search" placeholder="اكتب اسم العميل أو رقم الهاتف..." oninput="App.HF9Features.filterCreditCustomers()"></label><small id="hf9-credit-result-count" class="hf9-result-count"></small><div id="hf9-credit-results" class="hf9-customer-results"></div><div id="hf9-credit-profile"></div></section>`;
    renderCreditCustomerOptions('');
  }
  function filterCreditCustomers(){renderCreditCustomerOptions($('hf9-credit-search')?.value||'');}
  async function showCustomerCredit(customerId){const data=await getData();window.__hf9CreditCustomers=data.customers;const profile=await customerProfile(customerId,data);const host=$('hf9-credit-profile');if(!host||!profile)return;host.innerHTML=creditCard(profile,false,`الملف الائتماني — ${esc(profile.customer.name)}`)+`<div class="hf9-panel-sub"><h3>العقود السابقة</h3><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>النوع</th><th>قيمة البيع</th><th>المتبقي</th></tr></thead><tbody>${profile.sales.map(s=>`<tr><td>${esc(s.invoiceNo||s.id)}</td><td>${dateLabel(s.saleDate)}</td><td>${esc(s.type||'غير محدد')}</td><td>${money(s.salePrice)}</td><td>${money(s.remainingAmount)}</td></tr>`).join('')||'<tr><td colspan="5">لا توجد عقود سابقة.</td></tr>'}</tbody></table></div></div>`;}

  async function renderPromises(){const host=$('hf9-promises-content');if(!host)return;const data=await getData();
    const pending=data.notes.filter(n=>n.noteType==='payment-promise'&&n.status!=='fulfilled'&&n.status!=='cancelled');const overdue=pending.filter(n=>String(n.promisedDate||'')<today());const dueToday=pending.filter(n=>String(n.promisedDate||'')===today());
    host.innerHTML=`<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-calendar-check"></i> تسجيل وعد سداد</h2><span class="hf9-alert-count">${overdue.length} وعدًا متأخرًا · ${dueToday.length} موعد اليوم</span></div>${(overdue.length||dueToday.length)?`<div class="hf9-promise-alerts" role="status" aria-live="polite"><strong><i class="fa-solid fa-bell"></i> تنبيهات مواعيد السداد</strong><span>${dueToday.length?`${dueToday.length} وعد مستحق اليوم`:''}${dueToday.length&&overdue.length?' — ':''}${overdue.length?`${overdue.length} وعد تجاوز موعده`:''}</span></div>`:''}<div class="hf9-form-grid"><label>العميل<select id="hf9-promise-customer" onchange="App.HF9Features.loadPromiseContracts()"><option value="">اختر العميل</option>${data.customers.map(c=>`<option value="${Number(c.id)}">${esc(c.name)}</option>`).join('')}</select></label><label>العقد<select id="hf9-promise-sale"><option value="">اختر العميل أولاً</option></select></label><label>المبلغ المتعهد به<input id="hf9-promise-amount" type="number" min="0.01" step="0.01"></label><label>تاريخ السداد المتفق عليه<input id="hf9-promise-date" type="date" value="${today()}"></label><label class="hf9-wide">ملاحظات<input id="hf9-promise-note" type="text" placeholder="ملاحظات اختيارية"></label></div><div class="hf9-form-actions"><button class="btn btn-primary" onclick="App.HF9Features.savePromise()"><i class="fa-solid fa-plus"></i> تسجيل الوعد</button></div></section><section class="hf9-panel mt-3"><div class="hf9-panel-title"><h2>سجل وعود السداد</h2><span>${pending.length} وعد غير منفذ</span></div><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>العميل</th><th>العقد</th><th>المبلغ</th><th>الموعد</th><th>الحالة</th><th>إجراء</th></tr></thead><tbody>${data.notes.filter(n=>n.noteType==='payment-promise').sort((a,b)=>String(b.promisedDate||'').localeCompare(String(a.promisedDate||''))).map(n=>{const c=data.customers.find(x=>Number(x.id)===Number(n.customerId)),s=data.sales.find(x=>Number(x.id)===Number(n.saleId));const isOver=n.status!=='fulfilled'&&n.status!=='cancelled'&&String(n.promisedDate||'')<today();return `<tr><td>${esc(c?.name||n.customerName||'—')}</td><td>${esc(s?.invoiceNo||s?.id||'—')}</td><td>${money(n.amount)}</td><td>${dateLabel(n.promisedDate)}</td><td><span class="hf9-status ${n.status==='fulfilled'?'good':isOver?'risk':'mid'}">${n.status==='fulfilled'?'تم السداد':n.status==='cancelled'?'ملغي':isOver?'لم يتم في الموعد':'بانتظار السداد'}</span></td><td>${n.status==='fulfilled'||n.status==='cancelled'?'—':`<button class="btn btn-success btn-xs" onclick="App.HF9Features.fulfillPromise(${Number(n.id)})">تأكيد السداد</button> <button class="btn btn-secondary btn-xs" onclick="App.HF9Features.cancelPromise(${Number(n.id)})">إلغاء الوعد</button>`}</td></tr>`}).join('')||'<tr><td colspan="6">لا توجد وعود مسجلة.</td></tr>'}</tbody></table></div><div class="hf9-panel-sub"><h3>الوعود غير المنفذة لكل عميل</h3><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>العميل</th><th>عدد الوعود المفتوحة</th><th>عدد الوعود المتأخرة</th></tr></thead><tbody>${data.customers.map(c=>{const open=pending.filter(n=>Number(n.customerId)===Number(c.id));const lateRows=open.filter(n=>String(n.promisedDate||'')<today());return open.length?`<tr><td>${esc(c.name)}</td><td>${open.length}</td><td>${lateRows.length}</td></tr>`:''}).join('')||'<tr><td colspan="3">لا توجد وعود مفتوحة لأي عميل.</td></tr>'}</tbody></table></div></div></section>`;
  }
  async function loadPromiseContracts(){const customerId=Number($('hf9-promise-customer')?.value);const select=$('hf9-promise-sale');if(!select)return;const [sales,installments]=await Promise.all([all('sales'),all('installments')]);const eligible=sales.filter(s=>Number(s.customerId)===customerId&&String(s.type||'').toLowerCase()==='installment'&&debtBySale(s,installments)>0.009);select.innerHTML='<option value="">اختر العقد</option>'+eligible.map(s=>`<option value="${Number(s.id)}">${esc(s.invoiceNo||`فاتورة ${s.id}`)} — ${dateLabel(s.saleDate)} — متبقي ${money(debtBySale(s,installments))}</option>`).join('');}
  async function savePromise(){const customerId=Number($('hf9-promise-customer')?.value),saleId=Number($('hf9-promise-sale')?.value),amount=Number($('hf9-promise-amount')?.value),promisedDate=$('hf9-promise-date')?.value;if(!customerId||!saleId||!Number.isFinite(amount)||amount<=0||!promisedDate){alert('أكمل العميل والعقد والمبلغ وتاريخ السداد بصورة صحيحة.');return;}const customer=await MotoDB.getById('customers',customerId),sale=await MotoDB.getById('sales',saleId);if(!customer||!sale||Number(sale.customerId)!==customerId||String(sale.type||'').toLowerCase()!=='installment'){alert('العقد لا يرتبط بالعميل المحدد أو ليس عقد تقسيط.');return;}const outstanding=debtBySale(sale,await all('installments'));if(outstanding<=0.009||amount>outstanding+0.009){alert(`مبلغ الوعد يجب ألا يتجاوز المديونية الحالية (${money(outstanding)}).`);return;}await MotoDB.add('collection_notes',{noteType:'payment-promise',customerId,saleId,amount,promisedDate,status:'pending',customerName:customer.name,invoiceNo:sale.invoiceNo||'',note:$('hf9-promise-note')?.value?.trim()||'',createdAt:new Date().toISOString(),notedAt:new Date().toISOString()});await renderPromises();}
  async function updatePromise(noteId,status){const note=await MotoDB.getById('collection_notes',noteId);if(!note||note.noteType!=='payment-promise')return;await MotoDB.update('collection_notes',{...note,status,updatedAt:new Date().toISOString()});await renderPromises();}
  async function fulfillPromise(noteId){if(!confirm('تأكيد أن العميل نفّذ وعد السداد؟ تأكد من تسجيل التحصيل الفعلي في صفحة الأقساط أولاً.'))return;await updatePromise(noteId,'fulfilled');}
  async function cancelPromise(noteId){if(!confirm('إلغاء هذا الوعد دون حذف السجل التاريخي؟'))return;await updatePromise(noteId,'cancelled');}

  function debtBySale(sale,installments){const rows=installments.filter(i=>Number(i.saleId)===Number(sale.id));if(!rows.length)return Math.max(0,Number(sale.remainingAmount)||0);return rows.reduce((sum,i)=>sum+Math.max(0,(Number(i.amount)||0)-Number(i.paidAmount ?? (i.status==='paid' ? i.amount : 0)) || 0),0);}
  async function renderGuarantorRisk(){const host=$('hf9-guarantor-risk-content');if(!host)return;const data=await getData(), groups=new Map();
    for(const sale of data.sales){for(let n=1;n<=3;n++){const raw=sale[`g${n}_nid`];const nid=String(dec(raw)||raw||'').trim();if(!nid)continue;let item=groups.get(nid);if(!item){item={nid,name:sale[`g${n}_name`]||'ضامن غير مسمى',sales:new Map(),customers:new Set(),debt:0,commitment:0,late:0};groups.set(nid,item);}if(item.sales.has(Number(sale.id)))continue;item.sales.set(Number(sale.id),sale);if(sale.customerId)item.customers.add(Number(sale.customerId));item.debt+=debtBySale(sale,data.installments);item.commitment+=Number(sale.salePrice)||0;for(const inst of data.installments.filter(i=>Number(i.saleId)===Number(sale.id))){const rem=Math.max(0,(Number(inst.amount)||0)-Number(inst.paidAmount ?? (inst.status==='paid' ? inst.amount : 0)) || 0);if(rem>0&&String(inst.dueDate||'')<today())item.late++;}}}
    const items=[...groups.values()].map(g=>({...g,sales:[...g.sales.values()]})).sort((a,b)=>b.debt-a.debt);host.innerHTML=`<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-shield-halved"></i> سجل مخاطر الضامنين</h2><span>${items.length} ضامنًا مرتبطًا بعقود</span></div><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>الضامن</th><th>عملاء يضمنهم</th><th>العقود</th><th>إجمالي الالتزامات</th><th>المديونية الحالية</th><th>حالات التأخير</th><th>المؤشر</th><th>العقود المرتبطة</th></tr></thead><tbody>${items.map(g=>{const level=g.late>=3||g.debt>100000?'مرتفع':g.late>0?'متوسط':'منخفض';return `<tr><td>${esc(g.name)}</td><td>${g.customers.size}</td><td>${g.sales.length}</td><td>${money(g.commitment)}</td><td>${money(g.debt)}</td><td>${g.late}</td><td><span class="hf9-status ${level==='مرتفع'?'risk':level==='متوسط'?'mid':'good'}">${level}</span></td><td><details><summary>عرض ${g.sales.length}</summary>${g.sales.map(s=>`<div class="hf9-linked-sale">${esc(s.invoiceNo||s.id)} — ${esc(s.customerName||'')} — ${money(debtBySale(s,data.installments))}</div>`).join('')}</details></td></tr>`}).join('')||'<tr><td colspan="8">لا توجد سجلات ضامنين مرتبطة بعقود.</td></tr>'}</tbody></table></div><p class="hf9-disclaimer">المؤشر استرشادي، يعتمد على عدد العقود والرصيد والأقساط المتأخرة المسجلة، ولا يمثل ضمانًا قانونيًا أو قرارًا آليًا.</p></section>`;
  }

  async function renderUnclassified(){
    const host=$('hf9-unclassified-content');if(!host)return;const data=await getData();const stats=window.BakryCustomerInstallmentStatus.summarizeCustomers(data.customers,data.sales,data.installments);const reasonMap=new Map(stats.unclassifiedReasons.map(x=>[Number(x.customerId),x.reason]));
    const allRows=stats.unclassifiedCustomerIds.map(customerId=>{const c=data.customers.find(x=>Number(x.id)===Number(customerId));return c?{customer:c,reason:reasonMap.get(Number(customerId))}:null}).filter(Boolean);
    const rows=activeUnclassifiedReason==='all'?allRows:allRows.filter(r=>r.reason===activeUnclassifiedReason);
    host.innerHTML=`<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-triangle-exclamation"></i> العملاء غير المصنفين</h2><span>${rows.length} سجلًا من أصل ${allRows.length} يحتاج المراجعة</span></div><div class="hf9-form-grid hf9-unclassified-tools"><label>تصفية حسب سبب عدم التصنيف<select id="hf9-unclassified-filter" onchange="App.HF9Features.filterUnclassified(this.value)"><option value="all" ${activeUnclassifiedReason==='all'?'selected':''}>كل غير المصنفين (${allRows.length})</option><option value="no-sales" ${activeUnclassifiedReason==='no-sales'?'selected':''}>بدون مبيعات</option><option value="unresolved-installment-contract" ${activeUnclassifiedReason==='unresolved-installment-contract'?'selected':''}>عقود تحتاج مراجعة</option><option value="unknown-sale-type" ${activeUnclassifiedReason==='unknown-sale-type'?'selected':''}>نوع بيع غير معروف</option></select></label><div class="hf9-unclassified-actions"><button class="btn btn-secondary" type="button" onclick="App.HF9Features.openUnclassified('all')">عرض الكل</button></div></div><p class="hf9-inline-notice">سبب عدم التصنيف موضح أمام كل عميل. التعديل يفتح نموذج العميل الأصلي. الحذف متاح فقط إذا لم توجد فواتير أو أقساط أو ارتباطات مالية.</p><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>كود العميل</th><th>الاسم</th><th>الهاتف</th><th>سبب عدم التصنيف</th><th>إجراءات</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.customer.code||r.customer.id)}</td><td>${esc(r.customer.name)}</td><td>${esc(dec(r.customer.phone)||'—')}</td><td>${esc(reasonLabel(r.reason))}</td><td><button class="btn btn-secondary btn-xs allow-acc-edit" data-permission="edit" onclick="App.HF9Features.editUnclassified(${Number(r.customer.id)})">تعديل</button> <button class="btn btn-danger btn-xs" data-permission="delete" onclick="App.HF9Features.deleteUnclassified(${Number(r.customer.id)})">حذف</button></td></tr>`).join('')||'<tr><td colspan="5">لا توجد سجلات ضمن سبب التصنيف المحدد.</td></tr>'}</tbody></table></div></section>`;App.applyPermissions?.();
  }
  function filterUnclassified(reason){activeUnclassifiedReason=['all','no-sales','unresolved-installment-contract','unknown-sale-type'].includes(reason)?reason:'all';return renderUnclassified();}
  async function openUnclassified(reason='all'){activeUnclassifiedReason=['all','no-sales','unresolved-installment-contract','unknown-sale-type'].includes(reason)?reason:'all';await App.switchTab('unclassified-customers');}
  async function editUnclassified(customerId){returnToUnclassifiedAfterEdit=true;await App.Customers.openEditModal(customerId);}
  function hookUnclassifiedEditor(){
    if(!App.Customers||App.Customers.__hf9UnclassifiedEditHook)return;
    const originalSave=App.Customers.save;
    const originalClose=App.Customers.closeModal;
    if(typeof originalSave==='function')App.Customers.save=async function(event){
      const shouldReturn=returnToUnclassifiedAfterEdit;
      savingUnclassifiedEdit=shouldReturn;
      try{
        const result=await originalSave.call(this,event);
        const modal=$('customer-modal');
        if(shouldReturn&&modal?.classList?.contains('hidden')){
          returnToUnclassifiedAfterEdit=false;
          await App.switchTab('unclassified-customers');
        }
        return result;
      }finally{savingUnclassifiedEdit=false;}
    };
    if(typeof originalClose==='function')App.Customers.closeModal=function(...args){
      if(!savingUnclassifiedEdit)returnToUnclassifiedAfterEdit=false;
      return originalClose.apply(this,args);
    };
    App.Customers.__hf9UnclassifiedEditHook=true;
  }
  async function deleteUnclassified(customerId){try{const c=await MotoDB.getById('customers',customerId);if(!c)return;const stores=['sales','installments','cases_records','traffic','collection_notes','sale_guarantors'];const linked=await Promise.all(stores.map(all));const nid=String(dec(c.nid)||c.nid||'').trim();const linkedAsBuyer=linked.some(rows=>rows.some(row=>Number(row.customerId)===Number(customerId)||Number(row.guarantorId)===Number(customerId)));const linkedAsGuarantor=(linked[0]||[]).some(s=>[1,2,3].some(n=>nid&&String(dec(s[`g${n}_nid`])||s[`g${n}_nid`]||'').trim()===nid));if(linkedAsBuyer||linkedAsGuarantor){alert('لا يمكن حذف هذا العميل بأمان لوجود فاتورة أو قسط أو ارتباط كضامن. استخدم تعديل البيانات بدلًا من الحذف.');return;}if(!confirm('حذف العميل المحدد نهائيًا؟ لا يمكن التراجع عن الحذف.'))return;await MotoDB.delete('customers',customerId);await renderUnclassified();invalidate(['customers','audit_logs']);}catch(error){alert(`تعذر حذف العميل: ${error?.message||error}`);}}

  async function renderCreditForNid(nid,targetId){const target=$(targetId);if(!target)return;const normalized=String(nid||'').trim();if(normalized.length!==14){target.innerHTML='';return;}try{const data=await getData();const c=data.customers.find(x=>String(dec(x.nid)||x.nid||'').trim()===normalized);if(c){target.innerHTML=creditCard(await customerProfile(c.id,data),true,'التقييم الائتماني السابق');return;}const exposure=data.sales.filter(s=>[1,2,3].some(n=>String(dec(s[`g${n}_nid`])||s[`g${n}_nid`]||'').trim()===normalized));const debt=exposure.reduce((sum,s)=>sum+debtBySale(s,data.installments),0);target.innerHTML=exposure.length?`<div class="hf9-credit-card is-compact"><div class="hf9-credit-head"><strong>التزامات الضامن المسجلة</strong><span class="hf9-credit-score ${debt?'mid':'good'}">${exposure.length} عقد</span></div><div class="hf9-credit-grid"><div><small>العقود التي يضمنها</small><b>${exposure.length}</b></div><div><small>إجمالي المديونية</small><b>${money(debt)}</b></div></div></div>`:'<div class="hf9-inline-notice">لا يوجد سجل مشتري أو التزامات ضمان سابقة بهذا الرقم القومي في قاعدة البيانات.</div>';}catch(error){target.textContent='تعذر تحميل التقييم الائتماني حاليًا.';}}

  function hookCreditCards(){
    if(App.Sales && !App.Sales.__hf9CreditHook){
      const original=App.Sales.selectCustomer.bind(App.Sales);
      App.Sales.selectCustomer=async function(customer){await original(customer);const node=$('selected-customer-details');if(!node)return;let slot=$('hf9-selected-credit');if(!slot){slot=document.createElement('div');slot.id='hf9-selected-credit';node.appendChild(slot);}const data=await getData();slot.innerHTML=creditCard(await customerProfile(customer.id,data),true,'ملخص ائتمان المشتري');};App.Sales.__hf9CreditHook=true;
    }
    if(App.Sales){
      for(const [method,prefix] of [['onGuarNidInput','g'],['onEditGuarNidInput','edit-sale-g']]){
        if(App.Sales[`__hf9_${method}`])continue;const original=App.Sales[method];if(typeof original!=='function')continue;
        App.Sales[method]=function(number){const result=original.call(this,number);const n=Number(number),input=$(prefix==='g'?`g${n}-nid`:`edit-sale-g${n}-nid`),alertId=prefix==='g'?`g${n}-nid-alert`:`edit-sale-g${n}-nid-alert`;if(input){let slot=$(`${alertId}-hf9-credit`);const anchor=$(alertId);if(anchor){if(!slot){slot=document.createElement('div');slot.id=`${alertId}-hf9-credit`;anchor.insertAdjacentElement('afterend',slot);}}setTimeout(()=>renderCreditForNid(input.value,`${alertId}-hf9-credit`),250);}return result;};App.Sales[`__hf9_${method}`]=true;
      }
    }
  }

  async function init(){
    App.HF9Purchases={render:renderPurchases};
    App.HF9CustomerCredit={render:renderCreditPage};
    App.HF9PaymentPromises={render:renderPromises};
    App.HF9GuarantorRisk={render:renderGuarantorRisk};
    App.HF9Unclassified={render:renderUnclassified};
    registerPageModules();
    hookCreditCards();
    hookUnclassifiedEditor();
    const routeMap={purchases:renderPurchases,'customer-credit':renderCreditPage,'payment-promises':renderPromises,'guarantor-risk':renderGuarantorRisk,'unclassified-customers':renderUnclassified};
    App.HF9Features=Object.freeze({renderPurchases,addPurchaseLine:()=>{$('hf9-purchase-lines')?.insertAdjacentHTML('beforeend',renderPurchaseLine());},savePurchase,printPurchase,renderCreditPage,filterCreditCustomers,showCustomerCredit,renderPromises,loadPromiseContracts,savePromise,fulfillPromise,cancelPromise,renderGuarantorRisk,renderUnclassified,filterUnclassified,openUnclassified,editUnclassified,deleteUnclassified,renderCreditForNid,renderRoute:async route=>{await routeMap[route]?.();}});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
