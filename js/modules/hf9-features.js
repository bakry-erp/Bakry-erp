/* Bakry ERP V9.4.21 R6.5 HF65 — HF9 additive business pages. */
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
  const reasonLabel = reason => ({'no-sales':'عميل بدون أي فاتورة بيع','unresolved-installment-contract':'عقد تقسيط يحتاج مراجعة؛ حالة السداد غير محسومة','balance-mismatch':'عقد به مشكلة في تطابق الرصيد','unknown-sale-type':'نوع عملية البيع غير معروف'}[reason] || 'سبب غير محدد');
  function pageControls(key,total,page,label='سجل'){
    const pages=Math.max(1,Math.ceil(total/PAGE_SIZE));
    return `<div class="hf10-pager" role="navigation" aria-label="التنقل بين صفحات النتائج"><span class="hf10-pager-info">عرض ${total?page*PAGE_SIZE+1:0}–${Math.min((page+1)*PAGE_SIZE,total)} من ${total} ${label}</span><div class="hf10-pager-actions"><button type="button" class="btn btn-secondary btn-sm" onclick="App.HF9Features.changePage('${key}',-1)" ${page<=0?'disabled':''}>السابق</button><button type="button" class="btn btn-secondary btn-sm" onclick="App.HF9Features.changePage('${key}',1)" ${page>=pages-1?'disabled':''}>التالي</button></div></div>`;
  }
  const pageSlice=(rows,page)=>rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  let activeUnclassifiedReason = 'all';
  let returnToUnclassifiedAfterEdit = false;
  let savingUnclassifiedEdit = false;
  let guarantorRiskSnapshot = null;
  const nidRenderState = new Map();
  let sharedNidDataPromise = null;
  const PAGE_SIZE = 10;
  const pageIndex = { purchases: 0, credit: 0, promises: 0, promiseCustomers: 0, risk: 0, unclassified: 0 };
  let purchasePageData = null, promisePageData = null, promisePageDataVersion = '', unclassifiedPageData = null;
  let creditContractProfile = null, creditContractPage = 0, creditContractQuery = '';
  let creditPageData = null, creditDetailDataPromise = null, creditPageRenderSequence = 0, creditProfileRenderSequence = 0;
  let promiseContractLoadSequence = 0;
  let purchaseQuery = '', promiseQuery = '', riskQuery = '', unclassifiedQuery = '';

  function registerPageModules() {
    const registry = window.BakrySQLiteModuleRegistry;
    const bindings = window.BakrySQLitePageBindings;
    if (!registry || !bindings) return;
    const defs = [
      {id:'hf9-customer-credit',title:'الملف الائتماني للعملاء',kind:'aggregate',stores:['customers','sales','installments','collection_notes'],dependencies:['customers','sales','installments','collections'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'ملف ائتماني مشتق من العقود والأقساط مع سجل تقييم يدوي إضافي محفوظ داخل ملاحظات SQLite الحالية.'},
      {id:'hf9-payment-promises',title:'وعود السداد',kind:'aggregate',stores:['collection_notes','customers','sales','installments'],dependencies:['collections','customers','sales','installments'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'وعود السداد تحفظ كملاحظات تحصيل مرتبطة بالعميل والعقد دون جدول مكرر.'},
      {id:'hf9-guarantor-risk',title:'تحليل مخاطر الضامنين',kind:'derived',stores:['sales','installments','customers'],dependencies:['sales','installments','customers'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'تحليل مشتق لالتزامات الضامنين من سجلات الفواتير والأقساط.'},
      {id:'hf9-unclassified',title:'العملاء غير المصنفين',kind:'derived',stores:['customers','sales','installments'],dependencies:['customers','sales','installments'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'عرض مشتق لمؤشرات تصنيف العملاء دون تخزين نسخة مكررة.'}
    ];
    for (const def of defs) if (!registry.has(def.id)) registry.register(def);
    const pages = [
      {key:'customer-credit',title:'الملف الائتماني للعملاء',pageId:'customer-credit-page',component:'HF9CustomerCredit',modules:['hf9-customer-credit']},
      {key:'guarantor-risk',title:'تحليل مخاطر الضامنين',pageId:'guarantor-risk-page',component:'HF9GuarantorRisk',modules:['hf9-guarantor-risk']},
      {key:'unclassified-customers',title:'العملاء غير المصنفين',pageId:'unclassified-customers-page',component:'HF9Unclassified',modules:['hf9-unclassified']}
    ];
    for (const page of pages) {
      try { bindings.get(page.key); } catch (_) { bindings.registerPage(page); }
    }
    window.BakryHF9SQLiteRegistration = Object.freeze({modules:defs.map(x=>x.id),pages:pages.map(x=>x.key),registered:true});
  }

  function ratingFromScore(score) {
    const value = Number(score);
    return value >= 90 ? 'ممتاز' : value >= 75 ? 'جيد' : value >= 60 ? 'متوسط' : 'يحتاج مراجعة';
  }

  function creditRatingEvents(data, customerId) {
    return (data.notes || [])
      .filter(row => row.noteType === 'credit-rating-history' && Number(row.customerId) === Number(customerId))
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || Number(a.id || 0) - Number(b.id || 0));
  }

  async function customerProfile(customerId, data) {
    const customer=(data.customers||[]).find(c=>Number(c.id)===Number(customerId));
    if(!customer) return null;
    const sales=(data.sales||[]).filter(s=>Number(s.customerId)===Number(customerId));
    const installments=data.installments||[];
    const installmentsBySale=installmentIndexFor(installments);
    let paid=0, late=0, debt=0, completed=0, installmentCount=0, financedValue=0, observedInstallments=0, scoredLatePayments=0;
    for(const sale of sales){
      if(String(sale.type||'').toLowerCase()!=='installment') continue;
      financedValue += Math.max(0, Number(sale.salePrice)||0);
      const rows=installmentsBySale.get(Number(sale.id))||[];
      if(!rows.length){debt+=Math.max(0,Number(sale.remainingAmount)||0); if((Number(sale.remainingAmount)||0)<=0)completed++; continue;}
      let contractDebt=0, allPaid=true;
      for(const inst of rows){
        installmentCount++;
        const amount=Math.max(0,Number(inst.amount)||0);
        const paidAmount=Math.min(amount,Math.max(0,Number(inst.paidAmount??(inst.status==='paid'?amount:0))||0));
        const remaining=Math.max(0,amount-paidAmount);
        const isPaid=remaining<=0.009;
        if(isPaid) paid++; else {allPaid=false;contractDebt+=remaining;}
        const due=String(inst.dueDate||'').slice(0,10), paidDate=String(inst.paidDate||'').slice(0,10);
        const isOverdue=!isPaid && Boolean(due) && due<today();
        if(isPaid && due && paidDate){observedInstallments++;if(paidDate>due)scoredLatePayments++;}
        if((paidDate && due && paidDate>due) || isOverdue) late++;
      }
      debt+=contractDebt;
      if(allPaid && contractDebt<=0.009) completed++;
    }

    // Outstanding debt and unpaid overdue records can predate application launch.
    // A numerical rating is based only on installments with explicit due and paid dates.
    const hasEnoughHistory=observedInstallments>=3;
    const automaticScore=hasEnoughHistory
      ? Math.max(0, Math.min(100, Math.round(100 - (scoredLatePayments / Math.max(1, observedInstallments)) * 70)))
      : null;
    const automaticRating=hasEnoughHistory ? ratingFromScore(automaticScore) : 'بيانات غير مكتملة';
    const ratingEvents=creditRatingEvents(data, customerId);
    const latestEvent=ratingEvents.length ? ratingEvents[ratingEvents.length-1] : null;
    const manualOverride=latestEvent?.ratingAction==='manual' && Number.isFinite(Number(latestEvent.score));
    const manualScore=manualOverride ? Math.max(0,Math.min(100,Math.round(Number(latestEvent.score)))) : null;
    const initialEvent=ratingEvents.filter(event=>['assessed','reassessed'].includes(event.ratingAction) && Number.isFinite(Number(event.score))).slice(-1)[0] || null;
    const initialScore=initialEvent ? Math.max(0,Math.min(100,Math.round(Number(initialEvent.score)))) : null;
    // Keep the established computed fields available to callers for compatibility,
    // but distinguish them from a saved assessment. The UI must not present or persist
    // the calculated score as an approved rating until the user explicitly requests it.
    const score=manualOverride ? manualScore : (initialEvent ? initialScore : automaticScore);
    const rating=manualOverride ? ratingFromScore(manualScore) : (initialEvent ? ratingFromScore(initialScore) : automaticRating);
    const customerSaleIds=new Set(sales.map(row=>Number(row.id)));
    const customerInstallments=installments.filter(row=>customerSaleIds.has(Number(row.saleId)));
    const paidAmountTotal=customerInstallments.reduce((sum,row)=>sum+Math.max(0,Number(row.paidAmount??(row.status==='paid'?row.amount:0))||0),0);
    const overdueInstallments=customerInstallments.filter(row=>{const due=String(row.dueDate||'').slice(0,10);const paidValue=Math.max(0,Number(row.paidAmount??(row.status==='paid'?row.amount:0))||0);return Boolean(due&&due<today()&&paidValue+0.009<Math.max(0,Number(row.amount)||0));});
    const customerTransactions=(data.transactions||[]).filter(row=>customerSaleIds.has(Number(row.saleId))||customerInstallments.some(inst=>Number(inst.id)===Number(row.installmentId??row.refId)));
    const relatedSaleIds=customerSaleIds;
    const customerGuarantees=(data.saleGuarantors||[]).filter(row=>relatedSaleIds.has(Number(row.saleId))).map(row=>({...row,guarantor:(data.guarantors||[]).find(person=>Number(person.id)===Number(row.guarantorId))||null}));
    const customerHistory=[...ratingEvents.map(event=>({...event,historyKind:'تقييم ائتماني'})),...customerTransactions.map(event=>({...event,historyKind:'حركة مالية'}))].sort((a,b)=>String(b.createdAt||b.date||'').localeCompare(String(a.createdAt||a.date||''))).slice(0,30);
    const recentPayments=customerTransactions.filter(row=>String(row.category||'')==='قسط شهري'&&String(row.type||row.transactionType||'')==='قبض').sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,8);
    return {
      customer,sales,contracts:sales.filter(s=>String(s.type||'').toLowerCase()==='installment').length,
      paid,late,debt,completed,installmentCount,observedInstallments,financedValue,paidAmountTotal,overdueInstallments,recentPayments,customerInstallments,customerTransactions,
      automaticScore,automaticRating,score,rating,manualScore,manualOverride,ratingEvents,customerGuarantees,customerHistory,
      ratingSource:manualOverride?'manual':(initialEvent?'assessed':'not-assessed'),
      hasAssessment:Boolean(initialEvent || manualOverride), assessmentEvent:initialEvent || null,
      historyComplete:hasEnoughHistory
    };
  }

  function creditCard(profile, compact=false, title='الملف الائتماني') {
    if(!profile) return '';
    const visibleScore=profile.hasAssessment?profile.score:null;
    const visibleRating=profile.hasAssessment?profile.rating:'لم يتم التقييم بعد';
    const status=visibleScore===null?'neutral':visibleScore>=75?'good':visibleScore>=60?'mid':'risk';
    const scoreLabel=visibleScore===null?'لم يتم التقييم':`${visibleScore}/100`;
    const sourceLabel=profile.manualOverride?'تقييم يدوي معتمد':'تقييم آلي استرشادي';
    const historyNotice=profile.historyComplete
      ? 'التقييم الآلي يعتمد فقط على أقساط لها تاريخ استحقاق وتاريخ سداد فعلي موثّقان؛ الرصيد القائم أو المتأخرات غير المسددة وحدها لا تخفض التقييم.'
      : 'يلزم وجود 3 أقساط على الأقل بتاريخ استحقاق وتاريخ سداد موثقين قبل إصدار رقم آلي. عدم اكتمال التاريخ لا يُعد تعثرًا ولا ينتج عنه تقييم سلبي.';
    return `<section class="hf9-credit-card ${compact?'is-compact':''}" aria-label="${title}"><div class="hf9-credit-head"><strong><i class="fa-solid fa-shield-halved"></i> ${title}</strong><span class="hf9-credit-score ${status}">${esc(visibleRating)} · ${scoreLabel}</span></div><div class="hf9-credit-grid"><div><small>العقود السابقة</small><b>${profile.contracts}</b></div><div><small>الأقساط المسددة</small><b>${profile.paid}</b></div><div><small>مرات التأخير المسجلة</small><b>${profile.late}</b></div><div><small>المديونية الحالية</small><b>${money(profile.debt)}</b></div><div><small>العقود المنتهية</small><b>${profile.completed}</b></div><div><small>الأقساط ذات التاريخ القابل للتقييم</small><b>${profile.observedInstallments}</b></div></div><small class="hf9-disclaimer">${sourceLabel}. ${historyNotice} المؤشر استرشادي وليس قرار موافقة تلقائيًا.</small></section>`;
  }

  function creditRatingEditor(profile) {
    if(!profile) return '';
    const events=[...(profile.ratingEvents||[])].reverse();
    const automaticSummary=profile.automaticScore===null?'التقييم الآلي الحالي: بيانات غير مكتملة':`التقييم الآلي الحالي: ${profile.automaticRating} — ${profile.automaticScore}/100`;
    const history=events.length?`<details class="hf11-rating-history"><summary>سجل تغييرات التقييم (${events.length})</summary><div class="hf11-rating-history-list">${events.map(event=>{
      const manual=event.ratingAction==='manual';
      const assessed=event.ratingAction==='assessed';
      const value=(manual||assessed)?`${Number(event.score)}/100 — ${ratingFromScore(Number(event.score))}`:'التقييم الآلي';
      const previous=event.previousScore===null||event.previousScore===undefined?'غير متاح':`${event.previousScore}/100`;
      return `<article><div><strong>${manual?'تعديل يدوي':assessed?'تقييم أولي معتمد':'استعادة التقييم الآلي'}</strong><span>${esc(dateLabel(event.createdAt||''))}</span></div><p>التقييم السابق: ${esc(previous)} · التقييم بعد الإجراء: ${esc(value)}</p><small>${esc(event.reason||'—')}</small></article>`;
    }).join('')}</div></details>`:'<p class="hf11-rating-empty">لا توجد تعديلات يدوية سابقة على تقييم هذا العميل.</p>';
    return `<section class="hf11-rating-editor"><div class="hf11-rating-editor-head"><div><strong>إدارة التقييم الائتماني</strong><small>لا يصدر تقييم عند فتح الملف. ${esc(automaticSummary)}. لا يتم اعتماد الدرجة إلا بطلب صريح، ويظل التقييم المحفوظ ثابتًا حتى تطلب إجراءً جديدًا.</small></div>${profile.manualOverride?'<span class="hf11-manual-badge">تقييم يدوي معتمد</span>':''}</div>${!profile.hasAssessment?`<button type="button" class="btn btn-primary" onclick="App.HF9Features.assessCustomerCredit(${Number(profile.customer.id)})" data-permission="edit"><i class="fa-solid fa-scale-balanced"></i> قيم العميل الآن</button>`:`<button type="button" class="btn btn-secondary" onclick="App.HF9Features.reassessCustomerCredit(${Number(profile.customer.id)})" data-permission="edit"><i class="fa-solid fa-rotate"></i> إعادة التقييم بطلب صريح</button>`}<details data-permission="edit"><summary>تعديل التقييم يدويًا</summary><form class="hf11-rating-form" onsubmit="return App.HF9Features.saveManualCreditRating(event,${Number(profile.customer.id)})"><label>درجة التقييم من 0 إلى 100<input name="score" type="number" min="0" max="100" step="1" value="${!profile.hasAssessment?'':profile.score}" required></label><label>سبب التعديل ومبرراته<textarea name="reason" rows="3" minlength="3" maxlength="1000" required placeholder="مثال: العميل منتظم في السداد قبل بدء استخدام البرنامج..."></textarea></label><div class="hf11-rating-actions"><button class="btn btn-primary" type="submit" data-permission="edit"><i class="fa-solid fa-check"></i> اعتماد التقييم اليدوي</button>${profile.manualOverride?`<button class="btn btn-secondary" type="button" onclick="App.HF9Features.restoreAutomaticCreditRating(${Number(profile.customer.id)})" data-permission="edit">استعادة التقييم الآلي</button>`:''}</div></form></details>${history}</section>`;
  }

  async function getData() {
    await MotoDB.ensureReady();
    const [customers,sales,installments,products,units,suppliers,branches,purchases,purchaseItems,dues,transactions,notes]=await Promise.all([
      ...['customers','sales','installments','products','units','suppliers','branches','purchases','purchase_items','supplier_dues','transactions','collection_notes'].map(name=>App.PageData?.get?.(name)||all(name))
    ]);
    const legacyBranchNames=new Set(['فرع طنطا (الرئيسي)','فرع القاهرة','فرع الجيزة','فرع الحفرية']);
    const activeBranches=branches.filter(row=>{const name=String(row?.name||'').trim().replace(/\s+/g,' ');return row?.configType==='operating_branch'&&row.active!==false&&name&&!legacyBranchNames.has(name)&&Number.isSafeInteger(Number(row.id));});
    return {customers,sales,installments,products,units,suppliers,branches,activeBranches,purchases,purchaseItems,dues,transactions,notes};
  }

  function renderPurchaseLine() {
    const products=window.__hf9Products||[];
    return `<div class="hf9-purchase-line"><div class="hf9-purchase-line-fields">
      <label>المنتج<select class="hf9-line-product" onchange="App.HF9Features.onPurchaseProductChange(this)"><option value="">اختر المنتج</option>${products.map(p=>`<option value="${Number(p.id)}">${esc(p.name||p.productName||p.brand||`منتج ${p.id}`)}</option>`).join('')}</select></label>
      <label>الكمية<input class="hf9-line-qty" type="number" min="1" max="500" step="1" value="1" inputmode="numeric" oninput="App.HF9Features.syncPurchaseSerialRows(this)"></label>
      <label>سعر شراء القطعة<input class="hf9-line-cost" type="number" min="0" step="0.01" placeholder="0.00"></label>
      <label>النوع<select class="hf9-line-type" required><option value="">اختر النوع</option><option value="موتوسيكل">موتوسيكل</option><option value="اسكوتر">اسكوتر</option><option value="اسكوتر كهرباء">اسكوتر كهرباء</option><option value="تروكسيل">تروكسيل</option><option value="فيسبا">فيسبا</option><option value="توك توك">توك توك</option><option value="سيارة">سيارة</option></select></label>
      <label>اللون<input class="hf9-line-color" type="text" placeholder="اللون"></label>
      <section class="hf9-line-serials" aria-label="أرقام الشاسيه والموتور">
        <div class="hf9-line-serials-heading"><strong>أرقام الشاسيه والموتور</strong><small>عدد الصفوف يساوي الكمية المحددة، وكل صف يخص قطعة واحدة.</small></div>
        <div class="hf9-line-serial-rows" aria-live="polite"></div>
      </section>
    </div><div class="hf9-line-summary" hidden><div class="hf9-line-summary-text"></div><div class="hf9-line-summary-actions"><button class="btn btn-secondary btn-xs" type="button" onclick="App.HF9Features.editPurchaseLine(this)">تعديل</button><button class="btn btn-danger btn-xs" type="button" onclick="App.HF9Features.removePurchaseLine(this)" title="حذف البند"><i class="fa-solid fa-trash"></i></button></div></div></div>`;
  }
  function updatePurchaseLinesEmptyState(){const host=$('hf9-purchase-lines'),empty=$('hf9-purchase-lines-empty');if(empty)empty.hidden=Boolean(host?.querySelector('.hf9-purchase-line'));}
  function makePurchaseSerialField(kind,index){
    const label=kind==='chassis'?'رقم الشاسيه':'رقم الموتور';
    const field=document.createElement('label');field.className='hf9-serial-field';
    const caption=document.createElement('span');caption.textContent=`${label} ${index+1}`;
    const input=document.createElement('input');input.type='text';input.className=kind==='chassis'?'hf9-line-chassis':'hf9-line-motor';input.required=true;input.maxLength=120;input.autocomplete='off';input.spellcheck=false;input.dir='ltr';input.inputMode='text';input.placeholder=kind==='chassis'?'أدخل رقم الشاسيه':'أدخل رقم الموتور';input.setAttribute('aria-label',`${label} للقطعة ${index+1}`);input.dataset.unitIndex=String(index);
    field.append(caption,input);return field;
  }
  function syncPurchaseSerialRows(target){
    const line=target?.matches?.('.hf9-purchase-line')?target:target?.closest?.('.hf9-purchase-line');
    if(!line)return 0;
    const quantityInput=line.querySelector('.hf9-line-qty');
    const raw=String(quantityInput?.value??'').trim();
    const requested=raw===''?1:Number(raw);
    const currentRows=[...line.querySelectorAll('.hf9-serial-row')];
    const visibleBefore=currentRows.filter(row=>!row.hidden).length;
    const count=Number.isSafeInteger(requested)&&requested>=0&&requested<=500?requested:visibleBefore;
    const host=line.querySelector('.hf9-line-serial-rows');if(!host)return 0;
    for(let index=0;index<count;index++){
      let row=currentRows[index];
      if(!row){row=document.createElement('div');row.className='hf9-serial-row';row.dataset.unitIndex=String(index);row.append(makePurchaseSerialField('chassis',index),makePurchaseSerialField('motor',index));host.appendChild(row);currentRows.push(row);}
      row.hidden=false;
    }
    currentRows.forEach((row,index)=>{row.hidden=index>=count;});
    return count;
  }
  function readPurchaseSerials(line,selector){
    return [...line.querySelectorAll('.hf9-serial-row:not([hidden]) '+selector)].map(input=>String(input.value||'').trim());
  }
  function openPurchaseLineEditor(line=null){
    const isNew=!line,original=line?line.cloneNode(true):null;
    if(!line){const holder=document.createElement('div');holder.innerHTML=renderPurchaseLine();line=holder.firstElementChild;}
    $('hf9-purchase-line-modal')?.remove();const overlay=document.createElement('div');overlay.id='hf9-purchase-line-modal';overlay.className='hf61-modal-overlay';
    overlay.innerHTML=`<section class="hf61-purchase-modal" role="dialog" aria-modal="true" aria-labelledby="hf61-purchase-modal-title" dir="rtl">
      <header class="hf61-purchase-modal-head"><div><h3 id="hf61-purchase-modal-title">${isNew?'إضافة صنف للمشتريات':'تعديل صنف المشتريات'}</h3><p>أدخل بيانات القطعة وأرقام الشاسيه والموتور بوضوح قبل اعتمادها في الفاتورة.</p></div><button type="button" class="hf61-modal-close" aria-label="إغلاق" onclick="App.HF9Features.cancelPurchaseLine()">×</button></header>
      <div class="hf61-purchase-modal-body" id="hf61-purchase-modal-body"></div><div class="hf61-purchase-modal-error" id="hf61-purchase-modal-error" role="alert" aria-live="polite"></div>
      <footer class="hf61-purchase-modal-actions"><button type="button" class="btn btn-secondary" onclick="App.HF9Features.cancelPurchaseLine()">إلغاء</button><button type="button" class="btn btn-primary" onclick="App.HF9Features.commitPurchaseLine()"><i class="fa-solid fa-check"></i> اعتماد الصنف</button></footer></section>`;
    overlay._line=line;overlay._original=original;overlay._isNew=isNew;line.classList.remove('is-committed');line.querySelector('.hf9-purchase-line-fields').hidden=false;line.querySelector('.hf9-line-summary').hidden=true;syncPurchaseSerialRows(line);overlay.querySelector('#hf61-purchase-modal-body').appendChild(line);
    overlay.addEventListener('click',event=>{if(event.target===overlay)cancelPurchaseLine();});document.body.appendChild(overlay);setTimeout(()=>line.querySelector('.hf9-line-product')?.focus(),0);
  }
  function purchaseLineValues(line){
    const product=line.querySelector('.hf9-line-product'),productRow=(window.__hf9Products||[]).find(row=>Number(row.id)===Number(product?.value));
    return {productName:productRow?.name||productRow?.productName||productRow?.brand||'منتج غير محدد',qty:Number(line.querySelector('.hf9-line-qty')?.value),cost:Number(line.querySelector('.hf9-line-cost')?.value),type:line.querySelector('.hf9-line-type')?.value||'',color:line.querySelector('.hf9-line-color')?.value?.trim()||'',chassis:readPurchaseSerials(line,'.hf9-line-chassis'),motors:readPurchaseSerials(line,'.hf9-line-motor')};
  }
  function commitPurchaseLine(){
    const overlay=$('hf9-purchase-line-modal'),line=overlay?._line;if(!overlay||!line)return;const value=purchaseLineValues(line),error=$('hf61-purchase-modal-error'),fail=message=>{if(error)error.textContent=message;};
    if(!line.querySelector('.hf9-line-product')?.value)return fail('اختر المنتج أولاً.');
    if(!Number.isSafeInteger(value.qty)||value.qty<1||value.qty>500)return fail('الكمية يجب أن تكون عددًا صحيحًا من 1 إلى 500.');
    if(!Number.isFinite(value.cost)||value.cost<0)return fail('أدخل سعر شراء صحيحًا.');
    if(!value.type)return fail('حدد نوع المركبة.');
    if(value.chassis.length!==value.qty||value.motors.length!==value.qty||value.chassis.some(value=>!value)||value.motors.some(value=>!value))return fail(`أكمل رقم الشاسيه ورقم الموتور في كل صف من الصفوف الـ ${value.qty} قبل اعتماد الصنف.`);
    const summary=line.querySelector('.hf9-line-summary-text');if(summary)summary.textContent=`${value.productName} · ${value.type} · الكمية ${value.qty} · سعر القطعة ${value.cost.toLocaleString('ar-EG')} ج.م · اللون ${value.color||'غير محدد'} · شاسيه ${value.chassis.length} · موتور ${value.motors.length}`;
    line.classList.add('is-committed');line.querySelector('.hf9-purchase-line-fields').hidden=true;line.querySelector('.hf9-line-summary').hidden=false;$('hf9-purchase-lines')?.appendChild(line);overlay.remove();updatePurchaseLinesEmptyState();
  }
  function cancelPurchaseLine(){const overlay=$('hf9-purchase-line-modal');if(!overlay)return;if(overlay._isNew)overlay._line?.remove();else if(overlay._original)$('hf9-purchase-lines')?.appendChild(overlay._original);overlay.remove();updatePurchaseLinesEmptyState();}
  function editPurchaseLine(button){const line=button?.closest('.hf9-purchase-line');if(line)openPurchaseLineEditor(line);}
  function removePurchaseLine(button){button?.closest('.hf9-purchase-line')?.remove();updatePurchaseLinesEmptyState();}
  function renderPurchaseForm(data) {
    window.__hf9Products=data.products;
    return `<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-file-circle-plus"></i> تسجيل فاتورة شراء</h2><span>يتم إنشاء وحدات مخزون فعلية وفق أرقام الشاسيه والموتور لمنع زيادة المخزون الوهمي.</span></div><div class="hf9-form-grid"><label>المورد<select id="hf9-purchase-supplier"><option value="">اختر المورد</option>${data.suppliers.map(s=>`<option value="${Number(s.id)}">${esc(s.name||s.displayName||s.code||`مورد ${s.id}`)}</option>`).join('')}</select></label><label>الفرع<select id="hf9-purchase-branch"><option value="">اختر الفرع</option>${data.activeBranches.map(b=>`<option value="${Number(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><label>تاريخ الشراء<input id="hf9-purchase-date" type="date" value="${today()}"></label><label>رقم فاتورة المورد<input id="hf9-purchase-invoice" type="text" placeholder="رقم الفاتورة"></label></div><div class="hf9-lines-head"><h3>الأصناف والكميات</h3><button class="btn btn-secondary btn-sm" type="button" onclick="App.HF9Features.addPurchaseLine()"><i class="fa-solid fa-plus"></i> إضافة صنف</button></div><div id="hf9-purchase-lines"><div id="hf9-purchase-lines-empty" class="hf61-empty-lines">لم تتم إضافة أصناف بعد. اضغط «إضافة صنف» لفتح نافذة إدخال منظمة.</div></div><div class="hf9-form-grid hf9-purchase-totals"><label>الخصم الإجمالي<input id="hf9-purchase-discount" type="number" min="0" step="0.01" value="0"></label><label>المدفوع الآن<input id="hf9-purchase-paid" type="number" min="0" step="0.01" value="0"></label><label>تاريخ استحقاق المتبقي<input id="hf9-purchase-due-date" type="date"></label><label>ملاحظات<input id="hf9-purchase-notes" type="text" placeholder="ملاحظات الفاتورة"></label></div><div class="hf9-form-actions"><button class="btn btn-primary" type="button" onclick="App.HF9Features.savePurchase()"><i class="fa-solid fa-floppy-disk"></i> حفظ فاتورة الشراء</button><span id="hf9-purchase-status" role="status"></span></div></section>`;
  }

  async function renderPurchases() {
    const host=$('hf9-purchases-content'); if(!host) return;
    const data=await getData(); purchasePageData=data; purchaseQuery=''; pageIndex.purchases=0;
    host.innerHTML=renderPurchaseForm(data)+`<section class="hf9-panel mt-3"><div class="hf9-panel-title"><h2><i class="fa-solid fa-clock-rotate-left"></i> سجل المشتريات</h2><button type="button" class="btn btn-secondary btn-sm" onclick="App.HF9Features.renderPurchases()">تحديث</button></div><div class="hf10-table-toolbar"><label>بحث في فواتير المشتريات<input id="hf9-purchase-history-search" type="search" placeholder="رقم الفاتورة أو اسم المورد أو التاريخ" oninput="App.HF9Features.searchPurchases(this.value)"></label><small class="hf10-table-hint">عرض 10 فواتير في الصفحة</small></div><div class="table-responsive"><table class="data-table hf9-table" data-hf10-managed="true"><thead><tr><th>رقم الفاتورة</th><th>المورد</th><th>التاريخ</th><th>الإجمالي</th><th>المرتجع</th><th>المدفوع</th><th>المتبقي</th><th>الإجراءات</th></tr></thead><tbody id="hf9-purchases-history-body"></tbody></table></div><div id="hf9-purchases-pagination"></div></section>`;
    paintPurchaseHistory();
    window.BakrySupplierSales?.attachPurchaseTabs?.(host,data);
  }
  function paintPurchaseHistory(){
    const body=$('hf9-purchases-history-body'),pager=$('hf9-purchases-pagination');if(!body||!pager||!purchasePageData)return;
    const data=purchasePageData;
    const suppliersById=new Map(data.suppliers.map(s=>[Number(s.id),s]));
    const sorted=data.purchases.slice().sort((a,b)=>String(b.purchaseDate||'').localeCompare(String(a.purchaseDate||'')));
    const matches=sorted.filter(p=>{const sup=suppliersById.get(Number(p.supplierId));return !purchaseQuery||[p.purchaseNumber,p.supplierInvoiceNo,p.id,p.purchaseDate,sup?.name,sup?.displayName].join(' ').toLocaleLowerCase().includes(purchaseQuery);});
    pageIndex.purchases=Math.min(pageIndex.purchases,Math.max(0,Math.ceil(matches.length/PAGE_SIZE)-1));
    body.innerHTML=pageSlice(matches,pageIndex.purchases).map(p=>{const sup=suppliersById.get(Number(p.supplierId));const returned=Math.max(0,Number(p.returnedAmount)||0);const netPaid=Math.max(0,Number(p.paidAmount)||0);const netRemaining=Math.max(0,Number(p.remainingAmount??((Number(p.totalAmount)||0)-netPaid))||0);return `<tr><td>${esc(p.purchaseNumber||p.supplierInvoiceNo||p.id)}</td><td>${esc(sup?.name||sup?.displayName||'—')}</td><td>${dateLabel(p.purchaseDate)}</td><td>${money(p.totalAmount)}</td><td>${money(returned)}</td><td>${money(netPaid)}</td><td>${money(netRemaining)}</td><td><button class="btn btn-secondary btn-xs" onclick="App.HF9Features.printPurchase(${Number(p.id)})"><i class="fa-solid fa-print"></i> طباعة</button> <button class="btn btn-warning btn-xs" onclick="App.PurchaseReturns.open(${Number(p.id)})"><i class="fa-solid fa-rotate-left"></i> مرتجع للمورد</button>${Array.isArray(p.returnHistory)&&p.returnHistory.length?` <button class="btn btn-secondary btn-xs" onclick="App.PurchaseReturns.showHistory(${Number(p.id)})">سجل المرتجعات (${p.returnHistory.length})</button>`:''}</td></tr>`;}).join('')||'<tr><td colspan="8" class="text-center">لا توجد فواتير مشتريات مطابقة.</td></tr>';
    pager.innerHTML=pageControls('purchases',matches.length,pageIndex.purchases,'فاتورة');
  }
  function searchPurchases(query){purchaseQuery=String(query||'').trim().toLocaleLowerCase();pageIndex.purchases=0;paintPurchaseHistory();}


  async function savePurchase() {
    const status=$('hf9-purchase-status');
    const fail=msg=>{if(status)status.textContent=msg;throw new Error(msg);};
    try {
      const data=await getData();
      const supplierId=Number($('hf9-purchase-supplier')?.value), branchId=Number($('hf9-purchase-branch')?.value);
      if(!data.suppliers.some(s=>Number(s.id)===supplierId)) fail('اختر موردًا صحيحًا.');
      const branchRow=data.activeBranches.find(b=>Number(b.id)===branchId);
      if(!branchRow) fail(data.activeBranches.length?'اختر فرعًا نشطًا من الفروع المسجلة في الإعدادات.':'لا توجد فروع تشغيل نشطة. أضف فرعًا من الإعدادات أولاً.');
      const lineEls=[...document.querySelectorAll('#hf9-purchase-lines .hf9-purchase-line')];
      if(!lineEls.length) fail('أضف صنفًا واحدًا على الأقل.');
      const units=[], items=[]; let subtotal=0, lineNo=0;
      const chassisKnown=new Set(data.units.map(u=>String(u.chassis||'').trim().toLowerCase()).filter(Boolean));
      const motorKnown=new Set(data.units.map(u=>String(u.motor||'').trim().toLowerCase()).filter(Boolean));
      for(const line of lineEls){
        const productId=Number(line.querySelector('.hf9-line-product')?.value), qty=Number(line.querySelector('.hf9-line-qty')?.value), cost=Number(line.querySelector('.hf9-line-cost')?.value), color=line.querySelector('.hf9-line-color')?.value?.trim()||'', type=line.querySelector('.hf9-line-type')?.value||data.products.find(p=>Number(p.id)===productId)?.type||'';
        if(!data.products.some(p=>Number(p.id)===productId)) fail('يوجد صنف غير محدد أو منتج غير صحيح.');
        if(!type) fail('حدد نوع المركبة لكل بند مشتريات.');
        if(!Number.isSafeInteger(qty)||qty<1||qty>500) fail('الكمية يجب أن تكون عددًا صحيحًا من 1 إلى 500.');
        if(!Number.isFinite(cost)||cost<0) fail('سعر الشراء غير صحيح.');
        const chassis=readPurchaseSerials(line,'.hf9-line-chassis'), motors=readPurchaseSerials(line,'.hf9-line-motor');
        if(chassis.length!==qty||motors.length!==qty||chassis.some(value=>!value)||motors.some(value=>!value)) fail(`أكمل رقم الشاسيه ورقم الموتور في كل صف من الصفوف الـ ${qty} لهذا الصنف.`);
        for(let i=0;i<qty;i++){
          const c=chassis[i].toLowerCase(), m=motors[i].toLowerCase();
          if(chassisKnown.has(c)||motorKnown.has(m)) fail('يوجد رقم شاسيه أو موتور مكرر في المخزون أو الفاتورة.');
          chassisKnown.add(c);motorKnown.add(m);
          const unitId=id();
          const unit={id:unitId,productId,type,branch:branchRow.name,branchId,branchUuid:branchRow.branchUuid||branchRow._cloudUuid||'',chassis:chassis[i],motor:motors[i],color,cost,supplierId,status:'متاح',_cloudUuid:uuid(),_cloudRevision:0};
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
      App.showDesktopToast?.('تم تسجيل فاتورة مشتريات', `${purchase.purchaseNumber} — ${total.toLocaleString('ar-EG')} ج.م`, { kind: 'success', category: 'supplier' });
      await renderPurchases();
    } catch(error) { if(status)status.textContent=`تعذر حفظ الفاتورة: ${error.message||error}`; else console.error(error); }
  }

  async function printPurchase(purchaseId){
    const data=await getData();
    const purchase=data.purchases.find(row=>Number(row.id)===Number(purchaseId));
    if(!purchase)return;
    const supplier=data.suppliers.find(row=>Number(row.id)===Number(purchase.supplierId));
    const branch=data.branches.find(row=>Number(row.id)===Number(purchase.branchId));
    const purchaseItems=data.purchaseItems.filter(row=>Number(row.purchaseId)===Number(purchaseId));
    const unitsById=new Map(data.units.map(row=>[Number(row.id),row]));
    const productsById=new Map(data.products.map(row=>[Number(row.id),row]));
    const grouped=new Map();
    for(const item of purchaseItems){
      const unit=unitsById.get(Number(item.unitId));
      const product=productsById.get(Number(item.productId));
      const unitCost=Number(item.unitCost ?? unit?.cost) || 0;
      const color=String(unit?.color||item.color||'').trim();
      const key=[Number(item.productId),color,unitCost.toFixed(2)].join('|');
      let line=grouped.get(key);
      if(!line){line={name:product?.name||product?.productName||product?.brand||'منتج',color,quantity:0,unitCost,lineTotal:0,chassis:[],motors:[]};grouped.set(key,line);}
      const quantity=Math.max(1,Number(item.quantity)||1);
      line.quantity+=quantity;
      line.lineTotal+=Number(item.lineTotal)||unitCost*quantity;
      if(unit?.chassis)line.chassis.push(String(unit.chassis));
      if(unit?.motor)line.motors.push(String(unit.motor));
    }
    const rows=[...grouped.values()].map((line,index)=>`<tr>
      <td class="purchase-center purchase-serial-number">${index+1}</td>
      <td class="purchase-product-name"><strong>${esc(line.name)}</strong>${line.color?`<small class="purchase-subline">اللون: ${esc(line.color)}</small>`:''}</td>
      <td class="purchase-center">${line.quantity.toLocaleString('ar-EG')}</td>
      <td class="purchase-number">${money(line.unitCost)}</td>
      <td class="purchase-number purchase-line-total">${money(line.lineTotal)}</td>
      <td class="purchase-serial">${line.chassis.length?line.chassis.map(esc).join('، '):'—'}</td>
      <td class="purchase-serial">${line.motors.length?line.motors.map(esc).join('، '):'—'}</td>
    </tr>`).join('');
    const unitsForInvoice=purchaseItems.map(item=>unitsById.get(Number(item.unitId))).filter(Boolean);
    const branchFallback=branch?.name||unitsForInvoice[0]?.branch||purchase.branch||'';
    const branchName=window.BakryBranchIdentity?.resolveName
      ? await window.BakryBranchIdentity.resolveName(branch?.branchUuid||branch?._cloudUuid||'',branchFallback)
      : branchFallback;
    const brand=typeof BRANDING!=='undefined'&&BRANDING?BRANDING:{};
    const showroomName=String(brand.name||'معرض جديد');
    const address=String(brand.address||'');
    const phone=String(brand.phone||'');
    const supplierName=supplier?.name||supplier?.displayName||supplier?.code||'—';
    const supplierPhone=window.App?.Security?.decrypt?.(supplier?.phone)||supplier?.phone||'';
    const supplierAddress=supplier?.address||'';
    const formatDate=value=>window.BakryDateFields?.formatDate?.(value)||String(value||'—');
    const remaining=Math.max(0,(Number(purchase.totalAmount)||0)-(Number(purchase.paidAmount)||0));
    const body=$('receipt-print-body'),modal=$('receipt-print-modal'),title=$('receipt-modal-title-lbl');
    if(!body||!modal){alert('نافذة عرض وطباعة المستند غير متاحة حاليًا.');return;}
    let printStyle=document.getElementById('receipt-page-style');
    if(!printStyle){printStyle=document.createElement('style');printStyle.id='receipt-page-style';document.head.appendChild(printStyle);}
    printStyle.textContent='@page { size: A4 portrait; margin: 7mm 8mm; }';
    body.innerHTML=`<article class="bakry-paper-invoice purchase-invoice" dir="rtl" lang="ar">
      <header class="purchase-invoice-header">
        <div class="purchase-showroom-identity"><h1>${esc(showroomName)}</h1>
          ${address?`<p>العنوان: ${esc(address)}</p>`:''}${phone?`<p>هاتف: <bdi dir="ltr">${esc(phone)}</bdi></p>`:''}
          ${branchName?`<p class="purchase-branch-line">الفرع: <strong>${esc(branchName)}</strong></p>`:''}
        </div>
        <div class="purchase-invoice-heading"><span>مستند مشتريات</span><strong>${esc(purchase.purchaseNumber||`PUR-${purchase.id}`)}</strong><small>تاريخ الشراء: ${esc(formatDate(purchase.purchaseDate))}</small></div>
      </header>
      <section class="purchase-parties-grid">
        <div><span>المورد</span><strong>${esc(supplierName)}</strong>${supplierPhone?`<small>الهاتف: <bdi dir="ltr">${esc(supplierPhone)}</bdi></small>`:''}${supplierAddress?`<small>العنوان: ${esc(supplierAddress)}</small>`:''}</div>
        <div><span>رقم فاتورة المورد</span><strong>${esc(purchase.supplierInvoiceNo||'—')}</strong></div>
        <div><span>الفرع</span><strong>${esc(branchName||'—')}</strong></div>
        <div><span>حالة الفاتورة</span><strong>${remaining>0.009?'متبقي مستحق':'مسددة بالكامل'}</strong></div>
      </section>
      <div class="purchase-table-wrap"><table class="purchase-invoice-table">
        <thead><tr><th class="purchase-serial-number">م.</th><th class="purchase-product-name">الصنف / الموديل</th><th>الكمية</th><th>سعر شراء القطعة</th><th>الإجمالي</th><th>أرقام الشاسيه</th><th>أرقام الموتور</th></tr></thead>
        <tbody>${rows||'<tr><td colspan="7" class="purchase-center">لا توجد بنود مسجلة لهذه الفاتورة.</td></tr>'}</tbody>
      </table></div>
      <section class="purchase-invoice-bottom">
        <div class="purchase-notes">${purchase.notes?`<strong>ملاحظات:</strong><p>${esc(purchase.notes)}</p>`:'<span>نشكر لكم ثقتكم.</span>'}${purchase.dueDate?`<small>تاريخ استحقاق المتبقي: ${esc(formatDate(purchase.dueDate))}</small>`:''}</div>
        <div class="purchase-totals"><div><span>إجمالي الأصناف</span><strong>${money(purchase.subtotal)}</strong></div><div><span>الخصم</span><strong>${money(purchase.discountAmount)}</strong></div><div class="purchase-grand-total"><span>صافي الفاتورة</span><strong>${money(purchase.totalAmount)}</strong></div><div><span>المدفوع</span><strong>${money(purchase.paidAmount)}</strong></div><div class="purchase-remaining"><span>المتبقي</span><strong>${money(remaining)}</strong></div></div>
      </section>
      <footer class="purchase-invoice-signatures"><div><span>توقيع المستلم</span><i></i></div><div><span>توقيع المورد</span><i></i></div></footer>
      <footer class="purchase-invoice-footer">${esc(showroomName)}${branchName?` — ${esc(branchName)}`:''} · ${esc(formatDate(purchase.purchaseDate))}</footer>
    </article>`;
    body.scrollTop=0;
    if(title)title.textContent=`عرض وطباعة فاتورة المشتريات (${purchase.purchaseNumber||purchase.id})`;
    modal.classList.add('purchase-print-active', 'hf16-invoice-layout-active');
    modal.classList.remove('hidden');
  }

  function renderCreditCustomerOptions(query=''){
    const host=$('hf9-credit-results');if(!host)return;
    const q=String(query||'').toLocaleLowerCase().trim();
    const count=$('hf9-credit-result-count');
    if(!q){host.innerHTML='<p class="hf9-inline-notice">اكتب اسم العميل أو رقم الهاتف أو الرقم القومي لعرض النتائج.</p>';if(count)count.textContent='';return;}
    const customers=window.__hf9CreditCustomers||[];
    const matches=customers.filter(c=>[c?.name,c?.code,dec(c?.phone),dec(c?.nid)].join(' ').toLocaleLowerCase().includes(q));
    pageIndex.credit=Math.min(pageIndex.credit,Math.max(0,Math.ceil(matches.length/PAGE_SIZE)-1));
    const visible=pageSlice(matches,pageIndex.credit);
    host.innerHTML=visible.map(c=>`<button type="button" class="hf9-customer-option" data-customer="${Number(c.id)}" onclick="App.HF9Features.showCustomerCredit(${Number(c.id)})"><strong>${esc(c.name)}</strong><small>${esc(c.code||'')} · ${esc(dec(c.phone)||'')}</small></button>`).join('')||'<p class="hf9-inline-notice">لا توجد نتائج مطابقة.</p>';
    host.insertAdjacentHTML('beforeend',pageControls('credit',matches.length,pageIndex.credit,'عميل'));
    if(count)count.textContent=`${matches.length.toLocaleString('ar-EG')} نتيجة — يتم عرض 10 عملاء في كل صفحة`;
  }


  function customerStatementData(profile, data) {
    const sales=[...(profile.sales||[])].sort((a,b)=>String(a.saleDate||'').localeCompare(String(b.saleDate||''))||Number(a.id)-Number(b.id));
    const installments=data.installments||[], transactions=data.transactions||[], links=data.saleGuarantors||[], directory=data.guarantors||[], todayKey=today();
    const amountOf=row=>Math.max(0,Number(row?.amount)||0);
    const paidOf=row=>{const amount=amountOf(row),raw=row?.paidAmount??(String(row?.status||row?.paymentStatus||'').toLowerCase()==='paid'?amount:0);return Math.min(amount,Math.max(0,Number(raw)||0));};
    const contracts=sales.map(sale=>{
      const saleId=Number(sale.id);
      const schedule=installments.filter(row=>Number(row.saleId??row.sale_id)===saleId)
        .sort((a,b)=>String(a.dueDate||a.due_date||'').localeCompare(String(b.dueDate||b.due_date||''))||Number(a.installmentNumber??a.installment_number??0)-Number(b.installmentNumber??b.installment_number??0));
      const installmentIds=new Set(schedule.map(row=>Number(row.id)).filter(Number.isFinite));
      const linkedReturnTokens=new Set(transactions.filter(tx=>String(tx.sourceKind||tx.source_kind||'')==='invoice_return'&&Number(tx.returnSaleId??tx.return_sale_id)===saleId)
        .map(tx=>String(tx.returnToken||tx.return_token||tx.sourceId||tx.source_id||'')).filter(Boolean));
      const payments=transactions.filter(tx=>{
        const category=String(tx.category||''),source=String(tx.sourceKind||tx.source_kind||''),txSaleId=Number(tx.saleId??tx.sale_id),returnSaleId=Number(tx.returnSaleId??tx.return_sale_id),originalSaleId=Number(tx.originalSaleId??tx.original_sale_id),installmentId=Number(tx.installmentId??tx.installment_id),refId=Number(tx.refId??tx.ref_id),token=String(tx.returnToken||tx.return_token||tx.sourceId||tx.source_id||'');
        return txSaleId===saleId||returnSaleId===saleId||originalSaleId===saleId||installmentIds.has(installmentId)||
          (['قسط شهري','عكس تحصيل قسط'].includes(category)&&installmentIds.has(refId))||
          (['مبيعات كاش','مقدم قسط','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل','مرتجع فاتورة'].includes(category)&&refId===saleId)||
          (source==='invoice_return_history'&&token&&linkedReturnTokens.has(token));
      }).filter((tx,index,rows)=>rows.findIndex(other=>String(other.id)===String(tx.id))===index)
        .sort((a,b)=>String(a.date||a.createdAt||a.occurredAt||'').localeCompare(String(b.date||b.createdAt||b.occurredAt||''))||Number(a.id||0)-Number(b.id||0));
      const paidInstallments=schedule.reduce((sum,row)=>sum+paidOf(row),0),remainingInstallments=schedule.reduce((sum,row)=>sum+Math.max(0,amountOf(row)-paidOf(row)),0);
      const dueNow=schedule.reduce((sum,row)=>{const due=String(row.dueDate||row.due_date||'').slice(0,10);return !due||due>todayKey?sum:sum+Math.max(0,amountOf(row)-paidOf(row));},0);
      const total=Math.max(0,Number(sale.salePrice??sale.totalAmount??sale.total_amount)||0),isInstallment=String(sale.type||'').toLowerCase()==='installment',downpayment=Math.max(0,Number(sale.downpayment??sale.downPayment)||0);
      const cashReceiptTotal=payments.filter(tx=>String(tx.type||tx.transactionType||tx.transaction_type||'')==='قبض'&&(String(tx.category||'')==='مبيعات كاش'||String(tx.sourceKind||tx.source_kind||'')==='sale-initial-payment')).reduce((sum,tx)=>sum+amountOf(tx),0);
      const cashCollected=isInstallment?0:(cashReceiptTotal>0?cashReceiptTotal:total);
      const remaining=isInstallment?(schedule.length?remainingInstallments:Math.max(0,Number(sale.remainingAmount??sale.remaining_amount)||0)):Math.max(0,Number(sale.remainingAmount??sale.remaining_amount)||0);
      let guarantors=links.filter(link=>Number(link.saleId??link.sale_id)===saleId).map(link=>{const person=directory.find(row=>Number(row.id)===Number(link.guarantorId??link.guarantor_id))||{};return {name:person.name||link.guarantorName||link.guarantor_name||link.name||'ضامن مرتبط',phone:dec(person.phone||link.phone||''),nid:dec(person.nid||link.nid||''),relation:link.relation||link.relationship||person.relation||'—'};});
      const legacySlots=[1,2,3].map(n=>({name:sale[`g${n}_name`],phone:dec(sale[`g${n}_phone`]),nid:dec(sale[`g${n}_nid`]),relation:sale[`g${n}_rel`]||'—'})).filter(row=>row.name||row.phone||row.nid);
      for(const legacy of legacySlots)if(!guarantors.some(row=>String(row.name||'').trim()===String(legacy.name||'').trim()&&String(row.phone||'').trim()===String(legacy.phone||'').trim()))guarantors.push(legacy);
      const isArchivedReturnHistory = tx => String(tx.sourceKind||tx.source_kind||'')==='invoice_return_history';
      const returnTransactions=payments.filter(tx=>!isArchivedReturnHistory(tx)&&(String(tx.sourceKind||tx.source_kind||'')==='invoice_return'||String(tx.category||'').includes('مرتجع')||String(tx.category||'').includes('استرداد عميل')));
      const historicalTransactions=payments.filter(isArchivedReturnHistory);
      const receiptTransactions=payments.filter(tx=>!isArchivedReturnHistory(tx)&&String(tx.type||tx.transactionType||tx.transaction_type||'')==='قبض');
      const reversalTransactions=payments.filter(tx=>!isArchivedReturnHistory(tx)&&String(tx.type||tx.transactionType||tx.transaction_type||'')==='صرف'&&!returnTransactions.includes(tx));
      return {sale,saleId,total,downpayment,paidInstallments,remaining,dueNow,futureRemaining:Math.max(0,remaining-dueNow),cashCollected,schedule,payments,returnTransactions,historicalTransactions,receiptTransactions,reversalTransactions,guarantors};
    });
    const sum=key=>contracts.reduce((total,row)=>total+(Number(row[key])||0),0);
    return {contracts,totals:{contractValue:sum('total'),downpayment:sum('downpayment'),paidInstallments:sum('paidInstallments'),cashCollected:sum('cashCollected'),paidTotal:sum('downpayment')+sum('paidInstallments')+sum('cashCollected'),remaining:sum('remaining'),dueNow:sum('dueNow'),futureRemaining:sum('futureRemaining'),
      receipts:contracts.reduce((total,row)=>total+row.receiptTransactions.reduce((s,tx)=>s+amountOf(tx),0),0),returns:contracts.reduce((total,row)=>total+row.returnTransactions.reduce((s,tx)=>s+amountOf(tx),0),0),reversals:contracts.reduce((total,row)=>total+row.reversalTransactions.reduce((s,tx)=>s+amountOf(tx),0),0)}};
  }

  function renderCustomerStatement(profile,data){
    const statement=customerStatementData(profile,data),totals=statement.totals;
    const customer=profile.customer;
    const contractMarkup=statement.contracts.map((contract,index)=>{
      const sale=contract.sale;
      const scheduleRows=contract.schedule.map(row=>{
        const amount=Math.max(0,Number(row.amount)||0);
        const paid=Math.min(amount,Math.max(0,Number(row.paidAmount??(String(row.status||row.paymentStatus||'').toLowerCase()==='paid'?amount:0))||0));
        const remaining=Math.max(0,amount-paid);
        const due=String(row.dueDate||row.due_date||'').slice(0,10);
        const status=remaining<=0.009?'مسدد':!due?'غير محدد الاستحقاق':due<today()?'متأخر':due===today()?'مستحق اليوم':'قادم';
        return `<tr><td>${esc(row.installmentNumber??row.installment_number??row.id)}</td><td>${dateLabel(due)}</td><td>${money(amount)}</td><td>${money(paid)}</td><td>${money(remaining)}</td><td>${esc(status)}</td></tr>`;
      }).join('')||'<tr><td colspan="6">لا يوجد جدول أقساط مسجل لهذا العقد.</td></tr>';
      const guarantorMarkup=contract.guarantors.map(person=>`<div class="hf9-statement-guarantor"><strong>${esc(person.name||'ضامن')}</strong><span>صلة القرابة: ${esc(person.relation||'—')}</span><span>الهاتف: ${esc(person.phone||'—')}</span><span>الرقم القومي: ${esc(person.nid||'—')}</span></div>`).join('')||'<p class="hf9-statement-muted">لا توجد بيانات ضامن مرتبطة بهذا العقد.</p>';
      const isInstallment=String(sale.type||'').toLowerCase()==='installment';
      return `<article class="hf9-statement-contract"><header><div><small>العقد ${index+1} من ${statement.contracts.length}</small><h3>فاتورة رقم ${esc(sale.invoiceNo||sale.id)}</h3><p>تاريخ العقد: ${dateLabel(sale.saleDate)} · النوع: ${isInstallment?'تقسيط':'نقدي'} · الفرع: ${esc(sale.branch||sale.invoiceBranch||'—')}</p></div><strong class="hf9-statement-contract-total">${money(contract.total)}</strong></header><div class="hf9-statement-contract-metrics"><div><small>المقدم المسجل</small><b>${money(contract.downpayment)}</b></div><div><small>الأقساط المسددة</small><b>${money(contract.paidInstallments)}</b></div><div><small>المدفوع النقدي</small><b>${money(contract.cashCollected)}</b></div><div><small>المستحق حتى اليوم</small><b>${money(contract.dueNow)}</b></div><div><small>الأقساط القادمة</small><b>${money(contract.futureRemaining)}</b></div><div><small>إجمالي المتبقي</small><b>${money(contract.remaining)}</b></div></div><h4>جدول الأقساط الكامل</h4><div class="table-responsive"><table class="hf9-statement-table"><thead><tr><th>القسط</th><th>الاستحقاق</th><th>القيمة</th><th>المسدد</th><th>المتبقي</th><th>الحالة</th></tr></thead><tbody>${scheduleRows}</tbody></table></div><h4>الضامن المرتبط بهذا العقد</h4><div class="hf9-statement-guarantors">${guarantorMarkup}</div></article>`;
    }).join('')||'<p class="hf9-statement-muted">لا توجد عقود مسجلة لهذا العميل.</p>';
    // Keep transaction details available in the on-screen statement preview,
    // but mark the explanatory note and movement ledger as no-print content.
    const allMovements=statement.contracts.flatMap(contract=>contract.payments.map(tx=>({...tx,_invoiceNo:contract.sale.invoiceNo||contract.sale.id,_contractId:contract.saleId}))).sort((a,b)=>String(b.date||b.createdAt||b.occurredAt||'').localeCompare(String(a.date||a.createdAt||a.occurredAt||'')));
    const movementRows=allMovements.map(tx=>{
      const category=String(tx.category||'—'),source=String(tx.sourceKind||tx.source_kind||''),type=String(tx.type||tx.transactionType||tx.transaction_type||''),archived=source==='invoice_return_history',isReturn=!archived&&(source==='invoice_return'||category.includes('مرتجع')||category.includes('استرداد عميل')),movementType=archived?'حركة تاريخية محفوظة مع المرتجع':isReturn?'مرتجع / استرداد':type==='قبض'?'سند قبض':type==='صرف'?'عكس تحصيل / صرف':type||category;
      return `<tr class="${archived?'is-historical-movement':''}"><td>${dateLabel(tx.date||tx.createdAt||tx.occurredAt)}</td><td>${esc(tx.code||tx.id||'—')}</td><td>${esc(tx._invoiceNo)}</td><td>${esc(movementType)}</td><td>${esc(category)}</td><td>${esc(tx.description||'—')}</td><td>${money(tx.amount)}</td><td>${esc(tx.paymentMethod||'—')}</td></tr>`;
    }).join('')||'<tr><td colspan="8">لا توجد حركات مالية مرتبطة بالعقود المسجلة.</td></tr>';
    const onScreenMovementSummary=`<div class="hf9-statement-summary no-print"><article><small>إجمالي سندات القبض النشطة</small><b>${money(totals.receipts)}</b></article><article><small>المرتجعات</small><b>${money(totals.returns)}</b></article><article><small>عكوسات التحصيل</small><b>${money(totals.reversals)}</b></article></div>`;
    const onScreenMovementNote=`<div class="hf9-statement-note no-print">المدفوع يُحسب من المقدم المسجل والأقساط المسددة وقيمة العقود النقدية. سندات القبض والمرتجعات والعكوسات معروضة كسجل حركات مستقل ولا تُضاف مرة أخرى إلى إجمالي المدفوع. الحركات التاريخية المحفوظة لا تدخل مرة أخرى في إجماليات القبض أو المرتجعات النشطة.</div>`;
    const onScreenMovementLedger=`<section class="hf9-statement-section no-print"><h3>سندات القبض والمرتجعات والحركات المرتبطة</h3><div class="table-responsive"><table class="hf9-statement-table"><thead><tr><th>التاريخ</th><th>رقم السند</th><th>العقد</th><th>نوع الحركة</th><th>التصنيف</th><th>البيان</th><th>المبلغ</th><th>طريقة السداد</th></tr></thead><tbody>${movementRows}</tbody></table></div></section>`;
    return `<section id="hf9-customer-statement-print" class="hf9-customer-statement" dir="rtl"><header class="hf9-statement-header"><div><small>معرض البكري ERP</small><h2>كشف الحساب الشامل للعميل</h2><p>${esc(customer.name)} · ${esc(customer.code||`عميل #${customer.id}`)} · ${esc(dec(customer.phone)||'بدون هاتف')}</p><p>تاريخ إصدار الكشف: ${new Date().toLocaleDateString('ar-EG')}</p></div><div class="hf9-statement-print-actions no-print"><button type="button" class="btn btn-primary" data-bakry-print-control onclick="App.HF9Features.printCustomerStatement()"><i class="fa-solid fa-print"></i> طباعة كشف الحساب</button></div></header><div class="hf9-statement-summary hf9-statement-summary-page"><article><small>إجمالي العقود</small><b>${statement.contracts.length.toLocaleString('ar-EG')}</b></article><article><small>إجمالي قيمة العقود</small><b>${money(totals.contractValue)}</b></article><article><small>المقدم المسجل</small><b>${money(totals.downpayment)}</b></article><article><small>الأقساط المسددة</small><b>${money(totals.paidInstallments)}</b></article><article><small>المدفوع النقدي</small><b>${money(totals.cashCollected)}</b></article><article><small>إجمالي المدفوع</small><b>${money(totals.paidTotal)}</b></article><article><small>المستحق حتى اليوم</small><b>${money(totals.dueNow)}</b></article><article><small>الأقساط القادمة</small><b>${money(totals.futureRemaining)}</b></article><article><small>إجمالي المتبقي</small><b>${money(totals.remaining)}</b></article></div>${onScreenMovementSummary}${onScreenMovementNote}<section class="hf9-statement-section hf9-statement-contracts-page"><h3>تفاصيل العقود والأقساط والضامنين</h3>${contractMarkup}</section>${onScreenMovementLedger}<footer class="hf9-statement-signatures"><span>توقيع العميل: ................................</span><span>توقيع المسؤول: ................................</span></footer></section>`;
  }
  async function getCreditPageData(){
    await MotoDB.ensureReady();
    const [customers,sales,installments,notes,transactions,saleGuarantors,guarantors]=await Promise.all([
      ...['customers','sales','installments','collection_notes','transactions','sale_guarantors','guarantors'].map(name=>App.PageData?.get?.(name)||all(name))
    ]);
    return {customers,sales,installments,notes,transactions,saleGuarantors,guarantors};
  }

  async function renderCreditPage(){
    const host=$('hf9-credit-content');if(!host)return;
    const sequence=++creditPageRenderSequence;
    creditProfileRenderSequence++;
    // Render the customer search immediately, then warm the full read-only profile
    // snapshot in the background. Selecting a customer reuses this shared promise.
    const customers=await (App.PageData?.get?.('customers')||all('customers'));if(sequence!==creditPageRenderSequence||host.isConnected===false)return;
    creditPageData={customers};window.__hf9CreditCustomers=customers;creditContractProfile=null;
    creditDetailDataPromise=getCreditPageData().then(data=>{if(sequence===creditPageRenderSequence){creditPageData=data;window.__hf9CreditCustomers=data.customers||[];}return data;})
      .catch(error=>{console.warn('Credit profile prefetch failed; selection will retry:',error);return null;});
    host.innerHTML=`<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-address-card"></i> الملف الائتماني</h2><span>اختر عميلاً لعرض تاريخه المالي وسلوكه في السداد.</span></div><label class="hf9-search-label">بحث باسم العميل أو الهاتف أو الرقم القومي<input id="hf9-credit-search" type="search" placeholder="اكتب اسم العميل أو رقم الهاتف..." oninput="App.HF9Features.filterCreditCustomers()"></label><small id="hf9-credit-result-count" class="hf9-result-count"></small><div id="hf9-credit-results" class="hf9-customer-results"></div><div id="hf9-credit-profile"></div></section>`;
    renderCreditCustomerOptions('');
  }
  function collapseCustomerCreditProfile(){
    const host=$('hf9-credit-profile');if(!host)return;
    const sequence=++creditProfileRenderSequence;
    host.classList.add('is-collapsing');
    host.setAttribute('aria-hidden','true');
    window.setTimeout(()=>{if(sequence!==creditProfileRenderSequence)return;host.innerHTML='';host.classList.remove('is-collapsing');host.removeAttribute('aria-hidden');},180);
    creditContractProfile=null;creditContractPage=0;creditContractQuery='';
  }
  function filterCreditCustomers(){
    pageIndex.credit=0;
    const query=$('hf9-credit-search')?.value||'';
    if(!String(query).trim())collapseCustomerCreditProfile();
    else if(creditContractProfile)collapseCustomerCreditProfile();
    renderCreditCustomerOptions(query);
  }
  function hideCustomerCredit(){
    collapseCustomerCreditProfile();
    const search=$('hf9-credit-search');if(search){search.value='';search.focus?.();}
    pageIndex.credit=0;
    renderCreditCustomerOptions('');
  }
  function setCustomerCreditTab(tab){
    const statement=tab==='statement';
    const profilePanel=$('hf9-credit-profile-tab'),statementPanel=$('hf9-credit-statement-tab');
    const buttons=document.querySelectorAll('.hf9-credit-tabs-nav [role="tab"]');
    if(profilePanel)profilePanel.hidden=statement;
    if(statementPanel)statementPanel.hidden=!statement;
    buttons.forEach((button,index)=>{const active=statement?index===1:index===0;button.setAttribute('aria-selected',active?'true':'false');button.classList.toggle('is-active',active);});
  }
  function printCustomerStatement(){
    const target=$('hf9-customer-statement-print');
    if(!target){alert('افتح تبويب كشف الحساب الشامل أولاً.');return;}
    try{window.BakryPrintManager?.printElement(target,{orientation:'landscape',title:'كشف الحساب الشامل للعميل'});}
    catch(error){console.error('Customer statement print failed:',error);alert('تعذرت طباعة كشف الحساب: '+(error?.message||error));}
  }
  async function showCustomerCredit(customerId){
    const sequence=++creditProfileRenderSequence;
    const profileHost=$('hf9-credit-profile');profileHost?.classList.remove('is-collapsing','is-opening');profileHost?.removeAttribute('aria-hidden');
    let data=creditPageData;
    if(!Array.isArray(data?.sales)){
      data=await (creditDetailDataPromise||getCreditPageData());
      if(sequence!==creditProfileRenderSequence)return;
      if(!data)data=await getCreditPageData();
      if(sequence!==creditProfileRenderSequence)return;
      creditPageData=data;window.__hf9CreditCustomers=data.customers||[];
    }
    const profile=await customerProfile(customerId,data),host=$('hf9-credit-profile');
    if(sequence!==creditProfileRenderSequence||host?.isConnected===false||!host||!profile)return;
    creditContractProfile=profile;creditContractPage=0;creditContractQuery='';
    const gender=String(profile.customer.gender||profile.customer.sex||'').toLowerCase();
    const avatar=/(female|woman|أنثى|انثى|مؤنث)/.test(gender)?'fa-person-dress':/(male|man|ذكر|مذكر)/.test(gender)?'fa-person':'fa-user';
    const latestPayment=profile.recentPayments?.[0];
    const debtPercent=profile.financedValue>0?Math.max(0,Math.min(100,(profile.debt/profile.financedValue)*100)):0;
    const paymentRows=(profile.recentPayments||[]).map(tx=>`<tr><td>${dateLabel(tx.date)}</td><td>${esc(tx.code||tx.id||'—')}</td><td>${esc(tx.description||'تحصيل قسط')}</td><td>${money(tx.amount)}</td></tr>`).join('')||'<tr><td colspan="4">لا توجد إيصالات مرتبطة يمكن عرضها.</td></tr>';
    const installmentsSorted=[...(profile.customerInstallments||[])].sort((a,b)=>String(a.dueDate||'').localeCompare(String(b.dueDate||'')));
    const monthBuckets=new Map();(profile.recentPayments||[]).forEach(tx=>{const key=String(tx.date||'').slice(0,7);if(key)monthBuckets.set(key,(monthBuckets.get(key)||0)+Math.max(0,Number(tx.amount)||0));});
    const chartMonths=[...monthBuckets.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-6),chartMax=Math.max(1,...chartMonths.map(item=>item[1]));
    const chartMarkup=chartMonths.length?`<div class="hf31-credit-chart">${chartMonths.map(([month,value])=>`<div><span title="${money(value)}" style="height:${Math.max(4,value/chartMax*100)}%"></span><small>${esc(month.slice(5))}</small></div>`).join('')}</div>`:'<p class="text-muted">لا تتوفر إيصالات مؤرخة كفاية لرسم الحركة الشهرية.</p>';
    const guaranteeRows=(profile.customerGuarantees||[]).map(row=>`<tr><td>${esc(row.guarantor?.name||row.guarantorName||row.name||'ضامن مرتبط')}</td><td>${esc(row.relation||row.relationship||'—')}</td><td>${esc(row.phone||row.guarantor?.phone||'—')}</td><td>${esc(row.saleId||'—')}</td></tr>`).join('')||'<tr><td colspan="4">لا توجد ضمانات مرتبطة مسجلة.</td></tr>';
    const historyRows=(profile.customerHistory||[]).map(row=>`<tr><td>${dateLabel(row.createdAt||row.date)}</td><td>${esc(row.historyKind||'سجل')}</td><td>${esc(row.description||row.reason||row.category||row.action||'—')}</td><td>${row.amount!=null?money(row.amount):row.score!=null?`${Number(row.score)}/100`:'—'}</td></tr>`).join('')||'<tr><td colspan="4">لا يوجد سجل إضافي موثق.</td></tr>';
    const scheduleRows=installmentsSorted.slice(0,12).map(row=>{const paidValue=Math.max(0,Number(row.paidAmount)||0),remaining=Math.max(0,(Number(row.amount)||0)-paidValue);return `<tr><td>${esc(row.installmentNumber??row.id)}</td><td>${dateLabel(row.dueDate)}</td><td>${money(row.amount)}</td><td>${money(paidValue)}</td><td>${money(remaining)}</td><td>${remaining<=0.009?'مسدد':String(row.dueDate||'')<today()?'متأخر':'مستحق'}</td></tr>`;}).join('')||'<tr><td colspan="6">لا يوجد جدول أقساط مسجل.</td></tr>';
    const statementMarkup=renderCustomerStatement(profile,data);
    host.classList.remove('is-collapsing');
    host.innerHTML=`<div class="hf9-credit-tabs-shell" dir="rtl"><div class="hf9-credit-tabs-nav" role="tablist" aria-label="أقسام ملف العميل"><button type="button" role="tab" aria-selected="true" class="is-active" onclick="App.HF9Features.setCustomerCreditTab('profile')">الملف الائتماني</button><button type="button" role="tab" aria-selected="false" onclick="App.HF9Features.setCustomerCreditTab('statement')">كشف الحساب الشامل للعميل</button></div><section id="hf9-credit-profile-tab" class="hf9-credit-tab-panel"><div class="hf31-credit-dashboard" dir="rtl"><header class="hf31-credit-header"><div class="hf31-credit-person"><span class="hf31-credit-avatar"><i class="fa-solid ${avatar}"></i></span><div><small>الملف الائتماني للعميل</small><h2>${esc(profile.customer.name)}</h2><p>${esc(profile.customer.code||`عميل #${profile.customer.id}`)} · ${esc(dec(profile.customer.phone)||'بدون هاتف مسجل')}</p></div></div><button type="button" class="btn btn-secondary btn-sm" onclick="App.HF9Features.hideCustomerCredit()">إخفاء الملف ×</button></header><div class="hf31-credit-metrics"><article><small>إجمالي قيمة العقود</small><b>${money(profile.financedValue)}</b></article><article><small>إجمالي المسدد</small><b>${money(profile.paidAmountTotal)}</b></article><article><small>إجمالي المتبقي</small><b>${money(profile.debt)}</b></article><article><small>الأقساط المتأخرة</small><b>${profile.overdueInstallments?.length||0}</b></article><article><small>آخر عملية سداد</small><b>${latestPayment?dateLabel(latestPayment.date):'لا يوجد'}</b></article></div><section class="hf31-credit-overview"><div class="hf31-credit-overview-head"><h3>مؤشر الالتزام المالي</h3><span>${profile.hasAssessment?`${profile.score}/100 · ${esc(profile.rating)}`:'لم يتم تقييم العميل بعد'}</span></div><div class="hf31-credit-progress"><span style="width:${Math.max(0,Math.min(100,profile.financedValue>0?profile.paidAmountTotal/profile.financedValue*100:0))}%"></span></div><small>نسبة ما تم سداده من إجمالي العقود المسجلة · رصيد قائم يعادل ${debtPercent.toFixed(1)}% من القيمة الممولة.</small></section><nav class="hf31-credit-tabs"><a href="#hf31-credit-rating">التقييم الائتماني</a><a href="#hf31-credit-contracts">العمليات</a><a href="#hf31-credit-schedule">جدول الأقساط</a><a href="#hf31-credit-receipts">الإيصالات</a><a href="#hf31-credit-guarantees">الضمانات</a><a href="#hf31-credit-history">السجل</a></nav><div id="hf31-credit-rating">${creditCard(profile,false,'ملخص التقييم الائتماني')}${creditRatingEditor(profile)}</div><section class="hf9-panel hf31-credit-section"><h3>حركة السداد</h3>${chartMarkup}</section><section class="hf9-panel hf31-credit-section" id="hf31-credit-contracts"><h3>العمليات والعقود</h3><div class="hf10-table-toolbar"><label>بحث في عقود العميل<input id="hf9-credit-contract-search" type="search" placeholder="رقم الفاتورة أو التاريخ أو نوع البيع" oninput="App.HF9Features.searchCreditContracts(this.value)"></label></div><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>النوع</th><th>قيمة البيع</th><th>المتبقي</th></tr></thead><tbody id="hf9-credit-contract-body"></tbody></table></div><div id="hf9-credit-contract-pagination"></div></section><section class="hf9-panel hf31-credit-section" id="hf31-credit-schedule"><h3>جدول الأقساط</h3><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>القسط</th><th>الاستحقاق</th><th>القيمة</th><th>المسدد</th><th>المتبقي</th><th>الحالة</th></tr></thead><tbody>${scheduleRows}</tbody></table></div></section><section class="hf9-panel hf31-credit-section" id="hf31-credit-receipts"><h3>آخر الإيصالات المرتبطة</h3><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>التاريخ</th><th>رقم الإيصال</th><th>البيان</th><th>المبلغ</th></tr></thead><tbody>${paymentRows}</tbody></table></div><small class="text-muted">يتم عرض الإيصالات المرتبطة بمعرفات العقود والأقساط؛ البيانات التاريخية غير المرتبطة تظل للمراجعة ولا يتم نسبتها بالتخمين.</small></section><section class="hf9-panel hf31-credit-section" id="hf31-credit-guarantees"><h3>الضمانات والمرفقات المرتبطة</h3><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>الضامن</th><th>صلة القرابة</th><th>الهاتف</th><th>مرجع العقد</th></tr></thead><tbody>${guaranteeRows}</tbody></table></div><small class="text-muted">المرفقات الثنائية أو صور المستندات لا تظهر إلا إذا كانت مرتبطة بسجل قابل للقراءة من النظام. لم يتم إنشاء مرفقات أو صور افتراضية.</small></section><section class="hf9-panel hf31-credit-section" id="hf31-credit-history"><h3>السجل التاريخي</h3><div class="table-responsive"><table class="data-table hf9-table"><thead><tr><th>التاريخ</th><th>النوع</th><th>البيان</th><th>القيمة</th></tr></thead><tbody>${historyRows}</tbody></table></div></section></div></section><section id="hf9-credit-statement-tab" class="hf9-credit-tab-panel" hidden>${statementMarkup}</section></div>`;
    host.classList.add('is-opening');
    window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{if(sequence===creditProfileRenderSequence&&host.isConnected)host.classList.remove('is-opening');}));
    paintCustomerContracts();App.applyPermissions?.();
  }

  async function assessCustomerCredit(customerId){
    const data=await getData(),profile=await customerProfile(customerId,data);
    if(!profile){alert('لم يتم العثور على العميل المطلوب.');return;}
    if(profile.hasAssessment){alert('تم تقييم هذا العميل من قبل. استخدم زر إعادة التقييم الصريح.');return;}
    const score=profile.automaticScore;
    if(!Number.isFinite(Number(score))){alert('لا توجد بيانات سداد موثقة كافية لإصدار تقييم رقمي آمن. أضف سجلًا موثقًا ثم أعد المحاولة.');return;}
    const accepted=await Promise.resolve(window.BakryDialogs?.confirm?.(`سيتم اعتماد تقييم ${score}/100 بناءً على ${profile.observedInstallments} قسطًا موثقًا. هل تريد المتابعة؟`) ?? confirm(`سيتم اعتماد تقييم ${score}/100 بناءً على ${profile.observedInstallments} قسطًا موثقًا. هل تريد المتابعة؟`));
    if(!accepted)return;
    await MotoDB.add('collection_notes',{noteType:'credit-rating-history',ratingAction:'assessed',customerId:Number(customerId),score:Number(score),rating:ratingFromScore(score),reason:'تقييم أولي تم بطلب صريح من المستخدم اعتمادًا على تواريخ السداد الموثقة.',observedInstallments:profile.observedInstallments,scoredLatePayments:profile.late,createdAt:new Date().toISOString(),notedAt:new Date().toISOString()});
    invalidate(['collection_notes','audit_logs']);creditPageData=null;await showCustomerCredit(customerId);
  }

  async function reassessCustomerCredit(customerId){
    const data=await getData(),profile=await customerProfile(customerId,data);
    if(!profile?.hasAssessment){alert('لم يصدر تقييم سابق لهذا العميل. استخدم التقييم الأول.');return;}
    const score=profile.automaticScore;
    if(!Number.isFinite(Number(score))){alert('لا توجد بيانات موثقة كافية لإعادة التقييم.');return;}
    const accepted=await Promise.resolve(window.BakryDialogs?.confirm?.(`سيتم تحديث التقييم المحفوظ إلى ${score}/100 بناءً على ${profile.observedInstallments} قسطًا موثقًا. هل توافق؟`) ?? confirm(`سيتم تحديث التقييم المحفوظ إلى ${score}/100 بناءً على ${profile.observedInstallments} قسطًا موثقًا. هل توافق؟`));
    if(!accepted)return;
    await MotoDB.add('collection_notes',{noteType:'credit-rating-history',ratingAction:'reassessed',customerId:Number(customerId),score:Number(score),rating:ratingFromScore(score),previousScore:profile.score,previousRating:profile.rating,reason:'إعادة تقييم تمت بطلب صريح من المستخدم.',observedInstallments:profile.observedInstallments,scoredLatePayments:profile.late,createdAt:new Date().toISOString(),notedAt:new Date().toISOString()});
    invalidate(['collection_notes','audit_logs']);creditPageData=null;await showCustomerCredit(customerId);
  }
  async function saveManualCreditRating(event, customerId){
    event?.preventDefault?.();
    const form=event?.currentTarget||event?.target?.closest?.('form');
    const scoreInput=form?.querySelector?.('[name="score"]'),reasonInput=form?.querySelector?.('[name="reason"]');
    const score=Number(scoreInput?.value),reason=String(reasonInput?.value||'').trim();
    if(!Number.isInteger(score)||score<0||score>100||reason.length<3){alert('أدخل درجة صحيحة من 0 إلى 100 واكتب سببًا واضحًا للتعديل.');return false;}
    const data=await getData(),profile=await customerProfile(customerId,data);
    if(!profile){alert('لم يتم العثور على العميل المطلوب.');return false;}
    const record={noteType:'credit-rating-history',ratingAction:'manual',customerId:Number(customerId),score,rating:ratingFromScore(score),previousScore:profile.score,previousRating:profile.rating,previousSource:profile.ratingSource,reason,createdAt:new Date().toISOString(),notedAt:new Date().toISOString()};
    await MotoDB.add('collection_notes',record);invalidate(['collection_notes','audit_logs']);
    creditPageData=null;await showCustomerCredit(customerId);return false;
  }

  async function restoreAutomaticCreditRating(customerId){
    const data=await getData(),profile=await customerProfile(customerId,data);
    if(!profile?.manualOverride)return;
    const accepted=await Promise.resolve(window.BakryDialogs?.confirm?.('استعادة التقييم الآلي لهذا العميل؟ سيظل التعديل اليدوي محفوظًا في سجل التغييرات.') ?? confirm('استعادة التقييم الآلي لهذا العميل؟ سيظل التعديل اليدوي محفوظًا في سجل التغييرات.'));
    if(!accepted)return;
    await MotoDB.add('collection_notes',{noteType:'credit-rating-history',ratingAction:'automatic',customerId:Number(customerId),score:null,rating:null,previousScore:profile.score,previousRating:profile.rating,previousSource:'manual',reason:'استعادة التقييم الآلي بناءً على السجل المسجل داخل البرنامج.',createdAt:new Date().toISOString(),notedAt:new Date().toISOString()});
    invalidate(['collection_notes','audit_logs']);creditPageData=null;await showCustomerCredit(customerId);
  }
  function paintCustomerContracts(){const profile=creditContractProfile,body=$('hf9-credit-contract-body'),pager=$('hf9-credit-contract-pagination');if(!profile||!body||!pager)return;const rows=profile.sales.filter(s=>[s.invoiceNo,s.saleDate,s.type,s.salePrice,s.remainingAmount].join(' ').toLocaleLowerCase().includes(creditContractQuery));creditContractPage=Math.min(creditContractPage,Math.max(0,Math.ceil(rows.length/PAGE_SIZE)-1));body.innerHTML=pageSlice(rows,creditContractPage).map(s=>`<tr><td>${esc(s.invoiceNo||s.id)}</td><td>${dateLabel(s.saleDate)}</td><td>${esc(s.type||'غير محدد')}</td><td>${money(s.salePrice)}</td><td>${money(s.remainingAmount)}</td></tr>`).join('')||'<tr><td colspan="5">لا توجد عقود مطابقة.</td></tr>';pager.innerHTML=pageControls('creditContracts',rows.length,creditContractPage,'عقد');}
  function searchCreditContracts(query){creditContractQuery=String(query||'').trim().toLocaleLowerCase();creditContractPage=0;paintCustomerContracts();}

  async function getPromiseData(){
    await MotoDB.ensureReady();
    const [customers,sales,installments,notes]=await Promise.all([
      App.PageData?.get?.('customers')||all('customers'),
      App.PageData?.get?.('sales')||all('sales'),
      App.PageData?.get?.('installments')||all('installments'),
      App.PageData?.get?.('collection_notes')||all('collection_notes')
    ]);
    return {customers,sales,installments,notes};
  }
  function promiseStoresVersion(){return ['customers','sales','installments','collection_notes'].map(name=>`${name}:${App.PageData?.version?.(name)??-1}`).join('|');}
  async function renderPromises(forceRefresh=false){
    const host=$('hf9-promises-content');if(!host)return;
    const currentVersion=promiseStoresVersion();
    if(!forceRefresh&&promisePageData&&promisePageDataVersion===currentVersion&&host.dataset?.snapshotVersion===currentVersion)return;
    if(forceRefresh||!promisePageData||promisePageDataVersion!==currentVersion){
      promisePageData=await getPromiseData();
      promisePageDataVersion=promiseStoresVersion();
      promiseQuery='';pageIndex.promises=0;pageIndex.promiseCustomers=0;
    }
    const data=promisePageData;
    window.__hf9PromiseCustomers=data.customers;
    installmentIndexFor(data.installments);
    window.__hf9PromisePickerData={customers:data.customers,sales:data.sales,installments:data.installments};
    const pending=data.notes.filter(n=>n.noteType==='payment-promise'&&n.status!=='fulfilled'&&n.status!=='cancelled');
    const overdue=pending.filter(n=>String(n.promisedDate||'')<today()),dueToday=pending.filter(n=>String(n.promisedDate||'')===today());
    host.innerHTML=`<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-calendar-check"></i> تسجيل وعد سداد</h2><button type="button" class="btn btn-secondary btn-sm" onclick="App.HF9Features.renderPromises(true)"><i class="fa-solid fa-rotate"></i> تحديث البيانات</button><span class="hf9-alert-count">${overdue.length} وعدًا متأخرًا · ${dueToday.length} موعد اليوم</span></div>${(overdue.length||dueToday.length)?`<div class="hf9-promise-alerts" role="status" aria-live="polite"><strong><i class="fa-solid fa-bell"></i> تنبيهات مواعيد السداد</strong><span>${dueToday.length?`${dueToday.length} وعد مستحق اليوم`:''}${dueToday.length&&overdue.length?' — ':''}${overdue.length?`${overdue.length} وعد تجاوز موعده`:''}</span></div>`:''}<div class="hf14-promise-layout"><div class="hf14-promise-search-slot"></div><div class="hf14-promise-fields-row"><label><span class="hf14-promise-field-caption">العميل</span><select id="hf9-promise-customer" aria-label="اختيار عميل لوعد السداد"><option value="">اختر العميل</option></select></label><label><span class="hf14-promise-field-caption">العقد</span><select id="hf9-promise-sale"><option value="">اختر العميل أولاً</option></select></label><label><span class="hf14-promise-field-caption">المبلغ المتعهد به</span><input id="hf9-promise-amount" type="number" min="0.01" step="0.01"></label></div><div class="hf14-promise-extra-row"><label>تاريخ السداد المتفق عليه<input id="hf9-promise-date" type="date" value="${today()}"></label><label>ساعة السداد<input id="hf9-promise-time" type="time" value="09:00"></label><label>ملاحظات<input id="hf9-promise-note" type="text" placeholder="ملاحظات اختيارية"></label></div></div><div class="hf9-form-actions"><button class="btn btn-primary" onclick="App.HF9Features.savePromise()"><i class="fa-solid fa-plus"></i> تسجيل الوعد</button></div></section><section class="hf9-panel mt-3"><div class="hf9-panel-title"><h2>سجل وعود السداد</h2><span id="hf9-promise-open-count">${pending.length} وعد غير منفذ</span></div><div class="hf10-table-toolbar"><label>بحث في وعود السداد<input id="hf9-promise-history-search" type="search" placeholder="اسم العميل أو رقم الفاتورة أو الحالة" oninput="App.HF9Features.searchPromises(this.value)"></label><small class="hf10-table-hint">عرض 10 وعود في الصفحة</small></div><div class="table-responsive"><table class="data-table hf9-table" data-hf10-managed="true"><thead><tr><th>العميل</th><th>العقد</th><th>المبلغ</th><th>الموعد</th><th>الحالة</th><th>إجراء</th></tr></thead><tbody id="hf9-promises-history-body"></tbody></table></div><div id="hf9-promises-history-pagination"></div><div class="hf9-panel-sub"><h3>الوعود غير المنفذة لكل عميل</h3><div class="table-responsive"><table class="data-table hf9-table" data-hf10-managed="true"><thead><tr><th>العميل</th><th>عدد الوعود المفتوحة</th><th>عدد الوعود المتأخرة</th></tr></thead><tbody id="hf9-promises-customer-body"></tbody></table></div><div id="hf9-promises-customer-pagination"></div></div></section>`;
    if(host.dataset)host.dataset.snapshotVersion=promisePageDataVersion;
    paintPromises();
  }
  function paintPromises(){
    if(!promisePageData)return;const data=promisePageData;
    const customersById=new Map(data.customers.map(c=>[Number(c.id),c]));
    const salesById=new Map(data.sales.map(s=>[Number(s.id),s]));
    const promiseRows=data.notes.filter(n=>n.noteType==='payment-promise').sort((a,b)=>String(b.promisedDate||'').localeCompare(String(a.promisedDate||'')));
    const filtered=promiseRows.filter(n=>{const c=customersById.get(Number(n.customerId)),s=salesById.get(Number(n.saleId));return !promiseQuery||[c?.name,n.customerName,s?.invoiceNo,n.invoiceNo,n.promisedDate,n.status].join(' ').toLocaleLowerCase().includes(promiseQuery);});
    pageIndex.promises=Math.min(pageIndex.promises,Math.max(0,Math.ceil(filtered.length/PAGE_SIZE)-1));
    const body=$('hf9-promises-history-body');if(body)body.innerHTML=pageSlice(filtered,pageIndex.promises).map(n=>{const c=customersById.get(Number(n.customerId)),s=salesById.get(Number(n.saleId));const isOver=n.status!=='fulfilled'&&n.status!=='cancelled'&&String(n.promisedDate||'')<today();return `<tr><td>${esc(c?.name||n.customerName||'—')}</td><td>${esc(s?.invoiceNo||s?.id||'—')}</td><td>${money(n.amount)}</td><td>${dateLabel(n.promisedDate)}${n.promisedTime?` — ${esc(n.promisedTime)}`:''}</td><td><span class="hf9-status ${n.status==='fulfilled'?'good':isOver?'risk':'mid'}">${n.status==='fulfilled'?'تم السداد':n.status==='cancelled'?'ملغي':isOver?'لم يتم في الموعد':'بانتظار السداد'}</span></td><td>${n.status==='fulfilled'||n.status==='cancelled'?'—':`<button class="btn btn-success btn-xs" onclick="App.HF9Features.fulfillPromise(${Number(n.id)})">تأكيد السداد</button> <button class="btn btn-secondary btn-xs" onclick="App.HF9Features.cancelPromise(${Number(n.id)})">إلغاء الوعد</button>`}</td></tr>`;}).join('')||'<tr><td colspan="6">لا توجد وعود مطابقة.</td></tr>';
    const historyPager=$('hf9-promises-history-pagination');if(historyPager)historyPager.innerHTML=pageControls('promises',filtered.length,pageIndex.promises,'وعد');
    const pending=data.notes.filter(n=>n.noteType==='payment-promise'&&n.status!=='fulfilled'&&n.status!=='cancelled');
    const promiseTotalsByCustomer=new Map();
    for(const note of pending){const key=Number(note.customerId);let total=promiseTotalsByCustomer.get(key);if(!total){total={open:0,late:0};promiseTotalsByCustomer.set(key,total);}total.open++;if(String(note.promisedDate||'')<today())total.late++;}
    const summaries=data.customers.map(c=>{const total=promiseTotalsByCustomer.get(Number(c.id));return total?{customer:c,open:total.open,late:total.late}:null;}).filter(Boolean);
    pageIndex.promiseCustomers=Math.min(pageIndex.promiseCustomers,Math.max(0,Math.ceil(summaries.length/PAGE_SIZE)-1));
    const summaryBody=$('hf9-promises-customer-body');if(summaryBody)summaryBody.innerHTML=pageSlice(summaries,pageIndex.promiseCustomers).map(r=>`<tr><td>${esc(r.customer.name)}</td><td>${r.open}</td><td>${r.late}</td></tr>`).join('')||'<tr><td colspan="3">لا توجد وعود مفتوحة لأي عميل.</td></tr>';
    const summaryPager=$('hf9-promises-customer-pagination');if(summaryPager)summaryPager.innerHTML=pageControls('promiseCustomers',summaries.length,pageIndex.promiseCustomers,'عميل');
    const count=$('hf9-promise-open-count');if(count)count.textContent=`${pending.length} وعد غير منفذ`;
  }
  function searchPromises(query){promiseQuery=String(query||'').trim().toLocaleLowerCase();pageIndex.promises=0;paintPromises();}

  function saleDebtState(sale, installments){
    const index=installmentIndexFor(installments||[]);
    const rows=index.get(Number(sale.id))||[];
    if(!rows.length&&(sale.remainingAmount===undefined||sale.remainingAmount===null||sale.remainingAmount===''))return {known:false,amount:null};
    return {known:true,amount:debtBySale(sale,installments||[])};
  }

  async function loadPromiseContracts(selectedCustomerId){
    const selectCustomer=$('hf9-promise-customer'),select=$('hf9-promise-sale');
    if(!select)return;
    const customerId=Number(selectedCustomerId??selectCustomer?.value);
    const sequence=++promiseContractLoadSequence;
    if(!customerId){select.innerHTML='<option value="">اختر العميل أولاً</option>';return;}
    const data=promisePageData||await getPromiseData();
    const eligible=(data.sales||[]).filter(s=>Number(s.customerId)===customerId&&String(s.type||'').toLowerCase()==='installment');
    if(sequence!==promiseContractLoadSequence||Number(selectCustomer?.value)!==customerId)return;
    select.innerHTML='<option value="">اختر العقد</option>'+eligible.map(s=>{
      const debt=saleDebtState(s,data.installments||[]);
      const state=!debt.known?'حالة السداد غير مكتملة':debt.amount<=0.009?'مسدد بالكامل':`عليه أقساط — متبقي ${money(debt.amount)}`;
      const status=!debt.known?'unknown':debt.amount<=0.009?'paid':'open';
      const disabled=status!=='open'?' disabled':'';
      return `<option value="${Number(s.id)}" data-contract-status="${status}"${disabled}>${esc(s.invoiceNo||`فاتورة ${s.id}`)} — ${dateLabel(s.saleDate)} — ${state}</option>`;
    }).join('');
    if(!eligible.length)select.innerHTML='<option value="">لا توجد عقود تقسيط مسجلة لهذا العميل</option>';
  }
  async function savePromise(){const customerId=Number($('hf9-promise-customer')?.value),saleId=Number($('hf9-promise-sale')?.value),amount=Number($('hf9-promise-amount')?.value),promisedDate=$('hf9-promise-date')?.value,promisedTime=$('hf9-promise-time')?.value||'09:00';if(!customerId||!saleId||!Number.isFinite(amount)||amount<=0||!promisedDate||!/^([01]\d|2[0-3]):[0-5]\d$/.test(promisedTime)){alert('أكمل العميل والعقد والمبلغ وتاريخ السداد بصورة صحيحة.');return;}const customer=await MotoDB.getById('customers',customerId),sale=await MotoDB.getById('sales',saleId);if(!customer||!sale||Number(sale.customerId)!==customerId||String(sale.type||'').toLowerCase()!=='installment'){alert('العقد لا يرتبط بالعميل المحدد أو ليس عقد تقسيط.');return;}const outstanding=debtBySale(sale,promisePageData?.installments||await all('installments'));if(outstanding<=0.009||amount>outstanding+0.009){alert(`مبلغ الوعد يجب ألا يتجاوز المديونية الحالية (${money(outstanding)}).`);return;}await MotoDB.add('collection_notes',{noteType:'payment-promise',customerId,saleId,amount,promisedDate,promisedTime,status:'pending',customerName:customer.name,invoiceNo:sale.invoiceNo||'',note:$('hf9-promise-note')?.value?.trim()||'',createdAt:new Date().toISOString(),notedAt:new Date().toISOString()});await renderPromises(true);}
  async function updatePromise(noteId,status){const note=await MotoDB.getById('collection_notes',noteId);if(!note||note.noteType!=='payment-promise')return;await MotoDB.update('collection_notes',{...note,status,updatedAt:new Date().toISOString()});await renderPromises(true);}
  async function fulfillPromise(noteId){if(!confirm('تأكيد أن العميل نفّذ وعد السداد؟ تأكد من تسجيل التحصيل الفعلي في صفحة الأقساط أولاً.'))return;await updatePromise(noteId,'fulfilled');}
  async function cancelPromise(noteId){if(!confirm('إلغاء هذا الوعد دون حذف السجل التاريخي؟'))return;await updatePromise(noteId,'cancelled');}

  let promiseInstallmentsBySale=null, promiseInstallmentsSource=null;
  function installmentIndexFor(rows){if(promiseInstallmentsSource!==rows){promiseInstallmentsSource=rows;promiseInstallmentsBySale=new Map();for(const row of rows||[]){const key=Number(row.saleId);if(!promiseInstallmentsBySale.has(key))promiseInstallmentsBySale.set(key,[]);promiseInstallmentsBySale.get(key).push(row);}}return promiseInstallmentsBySale;}
  function debtBySale(sale,installments){const rows=(installmentIndexFor(installments||[])).get(Number(sale.id))||[];if(!rows.length)return Math.max(0,Number(sale.remainingAmount)||0);return rows.reduce((sum,i)=>sum+Math.max(0,(Number(i.amount)||0)-Number(i.paidAmount ?? (i.status==='paid' ? i.amount : 0)) || 0),0);}
  function guarantorRiskIdentity(sale, slot) {
    const rawNid=sale[`g${slot}_nid`],rawPhone=sale[`g${slot}_phone`];
    const nid=String(dec(rawNid)||rawNid||'').trim(),phone=String(dec(rawPhone)||rawPhone||'').trim(),name=String(sale[`g${slot}_name`]||'').trim();
    const identity=nid?`nid:${nid}`:phone?`phone:${phone}`:`sale:${Number(sale.id)}:slot:${slot}`;
    let hashA=2166136261,hashB=2246822519;for(let i=0;i<identity.length;i++){const code=identity.charCodeAt(i);hashA=Math.imul(hashA^code,16777619);hashB=Math.imul(hashB^((code+i)&0xffff),3266489917);}
    return {nid,phone,name,riskKey:`g-${(hashA>>>0).toString(16)}${(hashB>>>0).toString(16)}`};
  }
  function calculateGuarantorRisk(input={}) {
    const debt=Math.max(0,Number(input.debt)||0),limit=Math.max(0,Number(input.limit)||0),overdueBalance=Math.max(0,Number(input.overdueBalance)||0);
    const contractCount=Math.max(0,Number(input.contractCount)||0),totalInstallmentAmount=Math.max(0,Number(input.totalInstallmentAmount)||0);
    const paidAmount=Math.min(totalInstallmentAmount,Math.max(0,Number(input.paidAmount)||0));
    const utilization=limit>0?Math.min(1,debt/limit):(debt>0?1:0),overdueRatio=debt>0?Math.min(1,overdueBalance/debt):0;
    const contractLoad=Math.min(1,Math.max(0,contractCount-1)/4),unpaidRatio=totalInstallmentAmount>0?Math.max(0,1-paidAmount/totalInstallmentAmount):(debt>0?1:0);
    const score=Math.round((utilization*30+overdueRatio*45+contractLoad*15+unpaidRatio*10)*10)/10;
    return {score,level:score>=75?'حرج':score>=50?'مرتفع':score>=30?'متوسط':'منخفض',utilization,overdueRatio,contractLoad,unpaidRatio};
  }
  window.BakryGuarantorRiskMath=Object.freeze({calculate:calculateGuarantorRisk});
  function renderGuarantorRiskRow(g,data){
    const risk=calculateGuarantorRisk({debt:g.debt,limit:g.limitAmount,overdueBalance:g.overdueBalance,contractCount:g.sales.length,totalInstallmentAmount:g.totalInstallmentAmount,paidAmount:g.paidAmount});
    const tone=risk.level==='حرج'||risk.level==='مرتفع'?'risk':risk.level==='متوسط'?'mid':'good';
    const reason=`استخدام الحد ${Math.round(risk.utilization*100)}% · المتأخر ${Math.round(risk.overdueRatio*100)}% من المديونية · ${g.late} قسط متأخر · ${g.sales.length} عقد`;
    const linked=g.sales.map(s=>{const customer=data.customersById.get(Number(s.customerId))?.name||'';const link=g.nid?`<button type="button" class="hf9-risk-invoice-link" onclick="App.HF9Features.openGuarantorContract('${esc(g.nid)}',${Number(s.id)})">${esc(s.invoiceNo||s.id)}</button>`:`<strong>${esc(s.invoiceNo||s.id)}</strong>`;return `<div class="hf9-linked-sale">${link} — ${esc(customer)} — ${money(g.saleDebts.get(Number(s.id))||0)}</div>`;}).join('');
    return `<tr data-hf9-risk-nid="${esc(g.nid)}" data-hf9-risk-key="${esc(g.riskKey)}"><td><strong>${esc(g.name||'ضامن غير مسمى')}</strong><small class="hf9-risk-meta">${esc(g.phone||g.nid||'')}</small></td><td>${g.customers.size}</td><td>${g.sales.length}</td><td>${money(g.commitment)}</td><td>${money(g.debt)}</td><td>${g.late}</td><td title="${esc(reason)}"><span class="hf9-status ${tone}">${risk.level} · ${risk.score}%</span><small class="hf9-risk-meta">${esc(reason)}</small></td><td><div class="hf9-risk-limit-control"><input class="hf9-risk-limit-input" type="number" min="1" step="1000" inputmode="decimal" aria-label="حد التحمل للضامن ${esc(g.name)}" value="${Number(g.limitAmount||0)}"><button type="button" class="btn btn-secondary btn-xs" onclick="App.HF9Features.saveGuarantorRiskLimit('${esc(g.riskKey)}',this.parentElement.querySelector('input').value)">حفظ</button><small>${g.limitConfigured?'حد محفوظ':'حد مقترح قابل للتعديل'}</small></div></td><td><details><summary>عرض ${g.sales.length}</summary>${linked}</details></td></tr>`;
  }
  async function saveGuarantorRiskLimit(riskKey,rawValue){
    const key=String(riskKey||'').trim(),limit=Math.round((Number(rawValue)||0)*100)/100;
    if(currentRole!=='admin'){await BakryDialogs.alert('تعديل حد التحمل متاح لمدير النظام فقط.');return;}
    if(!/^g-[a-f0-9]+$/.test(key)||!Number.isFinite(limit)||limit<=0){await BakryDialogs.alert('أدخل حد تحمل صحيحًا أكبر من صفر.');return;}
    const rows=await all('defaults'),current=rows.find(row=>row.type==='guarantor-risk-limit'&&row.riskKey===key);
    if(current)await MotoDB.update('defaults',{...current,limitAmount:limit,updatedAt:new Date().toISOString()});
    else await MotoDB.add('defaults',{type:'guarantor-risk-limit',riskKey:key,limitAmount:limit,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
    invalidate(['defaults']);await renderGuarantorRisk();
  }
  async function renderGuarantorRisk(){
    const host=$('hf9-guarantor-risk-content');if(!host)return;
    const data=await getData(),groups=new Map(),installmentsBySale=new Map(),limitRows=await (App.PageData?.get?.('defaults')||all('defaults'));
    const riskLimits=new Map(limitRows.filter(row=>row.type==='guarantor-risk-limit'&&row.riskKey).map(row=>[row.riskKey,Number(row.limitAmount)||0]));
    data.customersById=new Map(data.customers.map(c=>[Number(c.id),c]));riskQuery='';pageIndex.risk=0;
    for(const inst of data.installments){const key=Number(inst.saleId);if(!installmentsBySale.has(key))installmentsBySale.set(key,[]);installmentsBySale.get(key).push(inst);}
    for(const sale of data.sales){for(let n=1;n<=3;n++){
      const identity=guarantorRiskIdentity(sale,n);if(!identity.name&&!identity.nid&&!identity.phone)continue;
      let item=groups.get(identity.riskKey);if(!item)item={...identity,sales:new Map(),saleDebts:new Map(),customers:new Set(),debt:0,commitment:0,late:0,overdueBalance:0,totalInstallmentAmount:0,paidAmount:0};
      if(item.sales.has(Number(sale.id)))continue;item.sales.set(Number(sale.id),sale);if(sale.customerId)item.customers.add(Number(sale.customerId));
      const rows=installmentsBySale.get(Number(sale.id))||[],contractDebt=rows.length?rows.reduce((sum,i)=>sum+Math.max(0,(Number(i.amount)||0)-Number(i.paidAmount??(i.status==='paid'?i.amount:0))||0),0):Math.max(0,Number(sale.remainingAmount)||0);
      item.saleDebts.set(Number(sale.id),contractDebt);item.debt+=contractDebt;item.commitment+=Number(sale.salePrice)||0;
      for(const inst of rows){const amount=Math.max(0,Number(inst.amount)||0),paid=Math.min(amount,Math.max(0,Number(inst.paidAmount??(inst.status==='paid'?amount:0))||0)),remaining=Math.max(0,amount-paid);item.totalInstallmentAmount+=amount;item.paidAmount+=paid;if(remaining>0&&String(inst.dueDate||'')<today()){item.late++;item.overdueBalance+=remaining;}}
      groups.set(identity.riskKey,item);
    }}
    const items=[...groups.values()].map(g=>{const saved=riskLimits.get(g.riskKey),suggested=Math.max(1,Math.round((g.commitment>0?g.commitment*1.5:g.debt)*100)/100);return {...g,sales:[...g.sales.values()],limitConfigured:Number.isFinite(saved)&&saved>0,limitAmount:Number.isFinite(saved)&&saved>0?saved:suggested};}).sort((a,b)=>b.debt-a.debt);
    guarantorRiskSnapshot={data,items};const initialRows=pageSlice(items,0).map(g=>renderGuarantorRiskRow(g,data)).join('');
    host.innerHTML=`<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-shield-halved"></i> سجل مخاطر الضامنين</h2><span id="hf9-risk-count">${items.length} ضامنًا مرتبطًا بعقود</span></div><div class="hf10-table-toolbar"><label>بحث مستقل في مخاطر الضامنين<input id="hf9-risk-search" type="search" placeholder="اسم الضامن أو رقمه القومي أو العميل أو الفاتورة" oninput="App.HF9Features.searchGuarantorRisk(this.value)"></label><small class="hf10-table-hint">عرض 10 ضامنين في الصفحة</small></div><div class="table-responsive"><table class="data-table hf9-table" data-hf10-managed="true"><thead><tr><th>الضامن</th><th>عملاء يضمنهم</th><th>العقود</th><th>إجمالي الالتزامات</th><th>المديونية الحالية</th><th>حالات التأخير</th><th>المؤشر الذكي</th><th>حد التحمل</th><th>العقود المرتبطة</th></tr></thead><tbody id="hf9-risk-table-body">${initialRows}</tbody></table></div><div id="hf9-risk-pagination"></div><p class="hf9-disclaimer">المؤشر استرشادي ومتدرج؛ يعتمد على نسبة استخدام حد التحمل والرصيد والأقساط المتأخرة وانتظام السداد وعدد العقود. الحد المقترح قابل للتعديل ويحفظ محليًا لكل ضامن.</p><div id="hf9-guarantor-contract-card" class="hf9-risk-detail-host" aria-live="polite"></div></section>`;
    paintGuarantorRisk();
  }
  function paintGuarantorRisk(){
    if(!guarantorRiskSnapshot)return;const {data,items}=guarantorRiskSnapshot;
    const matches=items.filter(g=>{const customerNames=[...g.customers].map(id=>data.customersById.get(Number(id))?.name||'').join(' ');const invoices=g.sales.map(s=>s.invoiceNo||s.id).join(' ');return !riskQuery||[g.name,g.nid,g.phone,customerNames,invoices].join(' ').toLocaleLowerCase().includes(riskQuery);});
    pageIndex.risk=Math.min(pageIndex.risk,Math.max(0,Math.ceil(matches.length/PAGE_SIZE)-1));
    const body=$('hf9-risk-table-body');if(body)body.innerHTML=pageSlice(matches,pageIndex.risk).map(g=>renderGuarantorRiskRow(g,data)).join('')||'<tr><td colspan="9">لا توجد سجلات مطابقة.</td></tr>';
    const pager=$('hf9-risk-pagination');if(pager)pager.innerHTML=pageControls('risk',matches.length,pageIndex.risk,'ضامن');
    const count=$('hf9-risk-count');if(count)count.textContent=`${matches.length} ضامنًا من أصل ${items.length}`;
  }
  function searchGuarantorRisk(query){riskQuery=String(query||'').trim().toLocaleLowerCase();pageIndex.risk=0;paintGuarantorRisk();}


  function openGuarantorContract(nid,saleId){
    const snapshot=guarantorRiskSnapshot; if(!snapshot)return;
    const sale=snapshot.data.sales.find(s=>Number(s.id)===Number(saleId)); if(!sale)return;
    const guarantorSlots=[1,2,3].filter(n=>String(dec(sale[`g${n}_nid`])||sale[`g${n}_nid`]||'').trim()===String(nid));
    if(!guarantorSlots.length)return;
    const customer=snapshot.data.customers.find(c=>Number(c.id)===Number(sale.customerId))||{};
    const phone=value=>dec(value)||value||'—';
    const field=(label,value)=>`<div class="hf10-detail-field"><small>${label}</small><strong>${esc(value||'—')}</strong></div>`;
    const guarantors=guarantorSlots.map(n=>`<div class="hf10-detail-section"><h4>بيانات الضامن${guarantorSlots.length>1?` — خانة ${n}`:''}</h4><div class="hf10-detail-grid">${field('الاسم',sale[`g${n}_name`])}${field('رقم الهاتف',phone(sale[`g${n}_phone`]))}${field('الرقم القومي',phone(sale[`g${n}_nid`]))}${field('صلة القرابة',sale[`g${n}_rel`])}${field('العنوان',sale[`g${n}_address`])}</div></div>`).join('');
    const host=$('hf9-guarantor-contract-card'); if(!host)return;
    host.innerHTML=`<div class="hf10-detail-overlay" role="dialog" aria-modal="true" aria-label="تفاصيل عقد الضامن"><section class="hf10-detail-card"><header><div><h3>تفاصيل العلاقة والعقد</h3><p>رقم الفاتورة: <strong>${esc(sale.invoiceNo||sale.id)}</strong></p></div><button type="button" class="btn btn-secondary" onclick="App.HF9Features.closeGuarantorContract()" aria-label="إغلاق">إغلاق ✕</button></header><div class="hf10-detail-body"><div class="hf10-detail-section"><h4>بيانات العميل الذي يضمنه</h4><div class="hf10-detail-grid">${field('اسم العميل',customer.name||sale.customerName)}${field('كود العميل',customer.code)}${field('الهاتف',phone(customer.phone))}${field('الرقم القومي',phone(customer.nid))}${field('العنوان',customer.address)}</div></div>${guarantors}<div class="hf10-detail-section"><h4>بيانات العقد المرتبط</h4><div class="hf10-detail-grid">${field('رقم الفاتورة',sale.invoiceNo||sale.id)}${field('تاريخ البيع',dateLabel(sale.saleDate))}${field('نوع البيع',sale.type)}${field('قيمة العقد',money(sale.salePrice))}${field('المديونية الحالية',money(debtBySale(sale,snapshot.data.installments)))}</div></div></div></section></div>`;
    const overlay=host.querySelector?.('.hf10-detail-overlay');overlay?.addEventListener('click',event=>{if(event.target===overlay)closeGuarantorContract();});
    host.__hf10ContractKeyHandler=event=>{if(event.key==='Escape')closeGuarantorContract();};document.addEventListener?.('keydown',host.__hf10ContractKeyHandler);
    const resetDetailScroll=()=>host.querySelector?.('.hf10-detail-body')?.scrollTo({top:0,behavior:'auto'});if(typeof requestAnimationFrame==='function')requestAnimationFrame(resetDetailScroll);else Promise.resolve().then(resetDetailScroll);
  }
  function closeGuarantorContract(){const host=$('hf9-guarantor-contract-card');if(!host)return;if(host.__hf10ContractKeyHandler)document.removeEventListener?.('keydown',host.__hf10ContractKeyHandler);host.__hf10ContractKeyHandler=null;host.innerHTML='';}
  function onLeaveGuarantorRisk(){
    const host=$('hf9-guarantor-risk-content');
    host?.querySelectorAll('details[open]').forEach(details=>{details.open=false;});
    closeGuarantorContract();
  }


  async function renderUnclassified(){
    const host=$('hf9-unclassified-content');if(!host)return;const data=await getData();
    const stats=window.BakryCustomerInstallmentStatus.summarizeCustomers(data.customers,data.sales,data.installments);
    const reasonMap=new Map(stats.unclassifiedReasons.map(x=>[Number(x.customerId),x.reason]));
    const issuesByCustomer=new Map();
    for(const issue of stats.balanceMismatchContracts||[]){const key=Number(issue.customerId);if(!issuesByCustomer.has(key))issuesByCustomer.set(key,[]);issuesByCustomer.get(key).push(issue);}
    const customersById=new Map(data.customers.map(c=>[Number(c.id),c]));
    const customerIds=new Set([...(stats.unclassifiedCustomerIds||[]),...(stats.balanceMismatchCustomerIds||[])]);
    const allRows=Array.from(customerIds).map(customerId=>{const c=customersById.get(Number(customerId));return c?{customer:c,reason:reasonMap.get(Number(customerId))||(issuesByCustomer.has(Number(customerId))?'balance-mismatch':'unknown-sale-type'),balanceIssues:issuesByCustomer.get(Number(customerId))||[]}:null}).filter(Boolean);
    unclassifiedPageData={data,allRows,stats};unclassifiedQuery='';pageIndex.unclassified=0;
    host.innerHTML=`<section class="hf9-panel"><div class="hf9-panel-title"><h2><i class="fa-solid fa-triangle-exclamation"></i> العملاء غير المصنفين</h2><span id="hf9-unclassified-count">${allRows.length} سجلًا يحتاج المراجعة</span></div><div class="hf9-form-grid hf9-unclassified-tools"><label>تصفية حسب سبب عدم التصنيف<select id="hf9-unclassified-filter" onchange="App.HF9Features.filterUnclassified(this.value)"><option value="all" ${activeUnclassifiedReason==='all'?'selected':''}>كل غير المصنفين (${allRows.length})</option><option value="no-sales" ${activeUnclassifiedReason==='no-sales'?'selected':''}>بدون مبيعات (${stats.customersWithoutSales})</option><option value="unresolved-installment-contract" ${activeUnclassifiedReason==='unresolved-installment-contract'?'selected':''}>عقود تحتاج مراجعة (${stats.customersWithUnresolvedInstallments})</option><option value="balance-mismatch" ${activeUnclassifiedReason==='balance-mismatch'?'selected':''}>عقود بها مشاكل في تطابق الرصيد (${stats.customersWithBalanceMismatch})</option><option value="unknown-sale-type" ${activeUnclassifiedReason==='unknown-sale-type'?'selected':''}>نوع بيع غير معروف (${stats.customersWithUnknownSaleType})</option></select></label><div class="hf9-unclassified-actions"><button class="btn btn-secondary" type="button" onclick="App.HF9Features.openUnclassified('all')">عرض الكل</button></div></div><div class="hf10-table-toolbar"><label>بحث في العملاء غير المصنفين<input id="hf9-unclassified-search" type="search" placeholder="اسم العميل أو الكود أو الهاتف أو رقم الفاتورة" oninput="App.HF9Features.searchUnclassified(this.value)"></label><small class="hf10-table-hint">عرض 10 سجلات في الصفحة</small></div><p class="hf9-inline-notice">سبب عدم التصنيف موضح أمام كل عميل. العقود التي بها اختلاف في الرصيد تظهر تفاصيل المقارنة دون تعديل أي بيانات مالية. التعديل يفتح نموذج العميل الأصلي، والحذف يظل محميًا عند وجود ارتباطات مالية.</p><div class="table-responsive"><table class="data-table hf9-table" data-hf10-managed="true"><thead><tr><th>كود العميل</th><th>الاسم</th><th>الهاتف</th><th>سبب عدم التصنيف</th><th>العقود محل المراجعة</th><th>إجراءات</th></tr></thead><tbody id="hf9-unclassified-table-body"></tbody></table></div><div id="hf9-unclassified-pagination"></div></section>`;
    paintUnclassified();
  }
  function renderBalanceIssueDetails(issues){
    if(!issues?.length)return '<span class="text-muted">—</span>';
    const issueLabel=issue=>{
      const labels=[];
      if(issue.missingSchedule||issue.issueTypes?.includes('missing-schedule'))labels.push('جدول الأقساط غير موجود');
      if(issue.issueTypes?.includes('balance-mismatch'))labels.push('رصيد العقد لا يساوي مجموع المتبقي من الأقساط');
      if(issue.issueTypes?.includes('schedule-total-mismatch'))labels.push('إجمالي جدول الأقساط لا يساوي قيمة التمويل');
      return labels.join('؛ ')||'اختلاف يحتاج مراجعة';
    };
    return `<details class="hf9-balance-issue-details"><summary>${issues.length.toLocaleString('ar-EG')} عقد يحتاج مراجعة</summary><div class="hf9-balance-issue-list">${issues.map(issue=>`<article class="hf9-balance-issue"><strong>فاتورة ${esc(issue.invoiceNo||issue.saleId)}</strong><small>${esc(dateLabel(issue.saleDate))}</small><p>${esc(issueLabel(issue))}</p><div><span>الرصيد المسجل: <b>${esc(money((Number(issue.storedRemainingCents)||0)/100))}</b></span>${issue.missingSchedule?'<span>الرصيد المحسوب: <b>لا يوجد جدول أقساط</b></span>':`<span>متبقي الأقساط: <b>${esc(money((Number(issue.scheduledRemainingCents)||0)/100))}</b></span><span>فرق الرصيد: <b>${esc(money((Number(issue.balanceDifferenceCents)||0)/100))}</b></span>`}</div>${issue.issueTypes?.includes('schedule-total-mismatch')?`<small>إجمالي الجدول: ${esc(money((Number(issue.scheduleTotalCents)||0)/100))} — المتوقع: ${esc(money((Number(issue.expectedScheduleCents)||0)/100))}</small>`:''}</article>`).join('')}</div></details>`;
  }
  function paintUnclassified(){
    if(!unclassifiedPageData)return;const {allRows}=unclassifiedPageData;
    const byReason=activeUnclassifiedReason==='all'?allRows:allRows.filter(r=>r.reason===activeUnclassifiedReason);
    const rows=byReason.filter(r=>[r.customer.name,r.customer.code,dec(r.customer.phone),dec(r.customer.nid),...(r.balanceIssues||[]).map(issue=>issue.invoiceNo)].join(' ').toLocaleLowerCase().includes(unclassifiedQuery));
    pageIndex.unclassified=Math.min(pageIndex.unclassified,Math.max(0,Math.ceil(rows.length/PAGE_SIZE)-1));
    const body=$('hf9-unclassified-table-body');if(body)body.innerHTML=pageSlice(rows,pageIndex.unclassified).map(r=>`<tr><td>${esc(r.customer.code||r.customer.id)}</td><td>${esc(r.customer.name)}</td><td>${esc(dec(r.customer.phone)||'—')}</td><td>${esc(reasonLabel(r.reason))}</td><td>${renderBalanceIssueDetails(r.balanceIssues)}</td><td><button class="btn btn-secondary btn-xs allow-acc-edit" data-permission="edit" onclick="App.HF9Features.editUnclassified(${Number(r.customer.id)})">تعديل</button> <button class="btn btn-danger btn-xs" data-permission="delete" onclick="App.HF9Features.deleteUnclassified(${Number(r.customer.id)})">حذف</button></td></tr>`).join('')||'<tr><td colspan="6">لا توجد سجلات ضمن البحث أو سبب التصنيف المحدد.</td></tr>';
    const pager=$('hf9-unclassified-pagination');if(pager)pager.innerHTML=pageControls('unclassified',rows.length,pageIndex.unclassified,'عميل');
    const count=$('hf9-unclassified-count');if(count)count.textContent=`${rows.length} سجلًا من أصل ${allRows.length} يحتاج المراجعة`;
    App.applyPermissions?.();
  }
  function searchUnclassified(query){unclassifiedQuery=String(query||'').trim().toLocaleLowerCase();pageIndex.unclassified=0;paintUnclassified();}

  function filterUnclassified(reason){activeUnclassifiedReason=['all','no-sales','unresolved-installment-contract','balance-mismatch','unknown-sale-type'].includes(reason)?reason:'all';pageIndex.unclassified=0;if(unclassifiedPageData){paintUnclassified();return Promise.resolve();}return renderUnclassified();}
  async function openUnclassified(reason='all'){activeUnclassifiedReason=['all','no-sales','unresolved-installment-contract','balance-mismatch','unknown-sale-type'].includes(reason)?reason:'all';await App.switchTab('unclassified-customers');}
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

  async function renderCreditForNid(nid,targetId,inputId){
    const target=$(targetId),input=$(inputId);if(!target)return;
    const normalized=String(nid||'').replace(/\s+/g,'');
    const state=nidRenderState.get(targetId)||{sequence:0};state.sequence++;const sequence=state.sequence;nidRenderState.set(targetId,state);
    if(!/^\d{14}$/.test(normalized)){target.innerHTML='';target.classList.add('hidden');return;}
    target.classList.remove('hidden');target.innerHTML='<div class="hf9-inline-notice"><i class="fa-solid fa-spinner fa-spin"></i> جارٍ تجهيز فحص المعاملات والتقييم الائتماني معًا…</div>';
    try{
      if(!sharedNidDataPromise){sharedNidDataPromise=getData().finally(()=>{sharedNidDataPromise=null;});}
      const data=await sharedNidDataPromise;
      if(nidRenderState.get(targetId)?.sequence!==sequence||String(input?.value||'').replace(/\s+/g,'')!==normalized)return;
      const customer=data.customers.find(x=>String(dec(x.nid)||x.nid||'').trim()===normalized);
      const exposure=data.sales.filter(s=>[1,2,3].some(n=>String(dec(s[`g${n}_nid`])||s[`g${n}_nid`]||'').trim()===normalized));
      const debt=exposure.reduce((sum,s)=>sum+debtBySale(s,data.installments),0);
      const guaranteeCard=exposure.length?`<div class="hf9-credit-card is-compact"><div class="hf9-credit-head"><strong>التزامات الضامن المسجلة</strong><span class="hf9-credit-score ${debt?'mid':'good'}">${exposure.length} عقد</span></div><div class="hf9-credit-grid"><div><small>العقود التي يضمنها</small><b>${exposure.length}</b></div><div><small>إجمالي المديونية</small><b>${money(debt)}</b></div></div><small class="hf9-disclaimer">هذا الملخص استرشادي ويُعرض بجوار فحص المعاملات السابقة.</small></div>`:'<div class="hf9-credit-card is-compact"><div class="hf9-credit-head"><strong>التزامات الضمان السابقة</strong><span class="hf9-credit-score good">لا توجد</span></div><div class="hf9-inline-notice">لا توجد عقود ضمان مسجلة بهذا الرقم القومي.</div></div>';
      if(customer){const profile=await customerProfile(customer.id,data);if(nidRenderState.get(targetId)?.sequence!==sequence)return;target.innerHTML=creditCard(profile,true,'التقييم الائتماني السابق')+guaranteeCard;return;}
      target.innerHTML=guaranteeCard;
    }catch(error){if(nidRenderState.get(targetId)?.sequence===sequence)target.innerHTML='<div class="hf9-inline-notice">تعذر تحميل التقييم الائتماني حاليًا؛ يمكنك متابعة فحص المعاملات السابقة.</div>';}
  }

  function hookCreditCards(){
    if(!App.Sales)return;
    if(!App.Sales.__hf9CreditSelectedCustomerHook){
      const original=App.Sales.selectCustomer.bind(App.Sales);
      App.Sales.selectCustomer=async function(customer){
        await original(customer);const node=$('selected-customer-details');if(!node)return;
        let slot=$('hf9-selected-credit');if(!slot){slot=document.createElement('div');slot.id='hf9-selected-credit';node.appendChild(slot);}
        const data=await getData();slot.innerHTML=creditCard(await customerProfile(customer.id,data),true,'ملخص ائتمان المشتري');
      };
      App.Sales.__hf9CreditSelectedCustomerHook=true;
    }
    const hooks=[
      ['onNewCustNidInput',()=>['sale-new-cust-nid','sale-new-cust-nid-alert']],
      ['onGuarNidInput',number=>[`g${Number(number)}-nid`,`g${Number(number)}-nid-alert`]],
      ['onEditGuarNidInput',number=>[`edit-sale-g${Number(number)}-nid`,`edit-sale-g${Number(number)}-nid-alert`]]
    ];
    for(const [method,resolveIds] of hooks){
      const marker=`__hf10_${method}`;if(App.Sales[marker]||typeof App.Sales[method]!=='function')continue;
      const original=App.Sales[method];
      App.Sales[method]=function(...args){
        const result=original.apply(this,args);const [inputId,alertId]=resolveIds(...args);const input=$(inputId),anchor=$(alertId);
        if(input&&anchor){const targetId=`${alertId}-hf9-credit`;let slot=$(targetId);if(!slot){slot=document.createElement('div');slot.id=targetId;slot.className='hf9-paired-credit-result';anchor.insertAdjacentElement('afterend',slot);}renderCreditForNid(input.value,targetId,inputId);}
        return result;
      };
      App.Sales[marker]=true;
    }
  }


  async function init(){
    App.HF9Purchases={render:renderPurchases};
    App.HF9CustomerCredit={render:renderCreditPage};
    App.HF9PaymentPromises={render:renderPromises};
    App.HF9GuarantorRisk={render:renderGuarantorRisk};
    App.HF9Unclassified={render:renderUnclassified};
    registerPageModules();
    window.BakryHF10NidDataProvider=()=>{if(!sharedNidDataPromise)sharedNidDataPromise=getData().finally(()=>{sharedNidDataPromise=null;});return sharedNidDataPromise;};
    window.addEventListener?.('bakry:sqlite-change',event=>{
      if(event?.detail?.remote!==true||App.Installments?.activeSubTab!=='promises')return;
      const changed=new Set(event?.detail?.stores||[]);
      if(!['customers','sales','installments','collection_notes'].some(name=>changed.has(name))&&!changed.has('*'))return;
      void renderPromises().catch(error=>console.error('تعذر تحديث وعود السداد بعد مزامنة SQLite:',error));
    });
    hookCreditCards();
    hookUnclassifiedEditor();
    const routeMap={purchases:renderPurchases,'customer-credit':renderCreditPage,'guarantor-risk':renderGuarantorRisk,'unclassified-customers':renderUnclassified};
    App.HF9Features=Object.freeze({renderPurchases,addPurchaseLine:()=>openPurchaseLineEditor(),editPurchaseLine,removePurchaseLine,commitPurchaseLine,cancelPurchaseLine,syncPurchaseSerialRows,onPurchaseProductChange:select=>{const product=(window.__hf9Products||[]).find(row=>Number(row.id)===Number(select?.value));const line=select?.closest('.hf9-purchase-line');const type=line?.querySelector('.hf9-line-type');if(type)type.value=product?.type||'';},savePurchase,printPurchase,renderCreditPage,filterCreditCustomers,showCustomerCredit,hideCustomerCredit,setCustomerCreditTab,printCustomerStatement,getCustomerCreditProfile:customerProfile,getCustomerStatementData:customerStatementData,saveManualCreditRating,assessCustomerCredit,reassessCustomerCredit,restoreAutomaticCreditRating,renderPromises,loadPromiseContracts,savePromise,fulfillPromise,cancelPromise,renderGuarantorRisk,saveGuarantorRiskLimit,onLeaveGuarantorRisk,renderUnclassified,filterUnclassified,openUnclassified,editUnclassified,deleteUnclassified,renderCreditForNid,openGuarantorContract,closeGuarantorContract,searchPurchases,searchPromises,searchGuarantorRisk,searchUnclassified,searchCreditContracts,changePage:(key,delta)=>{if(key==='creditContracts'){creditContractPage=Math.max(0,creditContractPage+delta);paintCustomerContracts();return;}if(!Object.prototype.hasOwnProperty.call(pageIndex,key))return;pageIndex[key]=Math.max(0,pageIndex[key]+delta);if(key==='purchases')paintPurchaseHistory();else if(key==='credit')renderCreditCustomerOptions($('hf9-credit-search')?.value||'');else if(key==='promises'||key==='promiseCustomers')paintPromises();else if(key==='risk')paintGuarantorRisk();else if(key==='unclassified')paintUnclassified();},renderRoute:async route=>{await routeMap[route]?.();}});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
