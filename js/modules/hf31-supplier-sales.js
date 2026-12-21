/* HF31: sale-to-supplier workflow isolated from purchase returns and customer sales. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = value => `${(Number(value)||0).toLocaleString('ar-EG',{maximumFractionDigits:2})} ج.م`;
  const today = () => new Date().toISOString().slice(0,10);
  const id = () => MotoDB.makeCloudLocalId();
  const uuid = () => MotoDB.makeRecordUuid();
  let currentUnits = [];
  let currentSuppliers = [];
  let currentSales = [];
  const selectedUnits = new Map();
  let activeTab = 'buy';
  let attachedHost = null;
  try {
    const registry=window.BakrySQLiteModuleRegistry;
    if(registry&&!registry.has('hf31-supplier-sales'))registry.register({id:'hf31-supplier-sales',title:'بيع البضاعة للموردين',kind:'aggregate',stores:['collection_notes','units','transactions'],dependencies:['collections','units','treasury','suppliers'],schemaVersion:registry.schemaCatalog.currentSchemaVersion,description:'تسجيل بيع للمورد عبر المورد ذاته مع حركة مخزون وقبض فعلي ومديونية مستقلة دون مقاصة تلقائية.'});
  } catch(error) { console.warn('تعذر تسجيل وحدة مبيعات الموردين الإضافية:',error?.message||error); }

  function currentUserRole() {
    return String(window.currentRole || (typeof currentRole !== 'undefined' ? currentRole : '') || '');
  }
  function assertFinanceRole() {
    if (!['admin', 'accounting'].includes(currentUserRole())) throw new Error('هذه العملية متاحة لمدير النظام أو الحسابات فقط.');
  }
  function isValidDate(value, optional=false) {
    if (optional && !value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
  }
  function toMinor(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error('توجد قيمة مالية غير صحيحة.');
    return Math.round((number + Number.EPSILON) * 100);
  }
  function availableUnitLabel(unit, products) {
    const product = products.find(row=>Number(row.id)===Number(unit.productId));
    return `${product?.name||product?.productName||'موديل غير محدد'} · شاسيه ${unit.chassis||'—'} · موتور ${unit.motor||'—'} · ${unit.branch||'—'}`;
  }
  function renderSaleForm(data) {
    const suppliers = data.suppliers || [];
    const products = data.products || [];
    const units = (data.units || []).filter(row=>String(row.status||'')==='متاح');
    currentUnits = units; currentSuppliers = suppliers;
    return `<section class="hf31-supplier-sale-panel"><div class="hf31-supplier-sale-title"><div><h2>بيع بضاعة للمورد</h2><p>يستخدم سجل المورد نفسه كمشترٍ، دون إنشاء عميل أو مورد مكرر. مديونية البيع مستقلة عن مستحقات الشراء.</p></div></div><div class="hf9-form-grid"><label>المورد المشتري<select id="hf31-sale-supplier"><option value="">اختر المورد</option>${suppliers.map(s=>`<option value="${Number(s.id)}">${esc(s.name||s.displayName||`مورد ${s.id}`)}</option>`).join('')}</select></label><label>تاريخ البيع<input id="hf31-sale-date" type="date" value="${today()}"></label><label>تاريخ استحقاق المتبقي<input id="hf31-sale-due" type="date"></label><label>ملاحظات البيع<input id="hf31-sale-notes" type="text" maxlength="500" placeholder="ملاحظات اختيارية"></label></div><div class="hf31-sale-units"><h3>اختيار القطع المتاحة</h3><div class="hf10-table-toolbar"><label>بحث في الوحدات المتاحة<input id="hf31-sale-unit-search" type="search" placeholder="الموديل أو الشاسيه أو الموتور" oninput="BakrySupplierSales.filterUnits(this.value)"></label></div><div id="hf31-sale-unit-list" class="hf31-sale-unit-list">${renderUnitRows(units,products)}</div></div><div class="hf9-form-grid hf31-sale-total-fields"><label>المبلغ المحصل الآن<input id="hf31-sale-paid" type="number" min="0" step="0.01" value="0"></label><label>مجموع أسعار القطع المحددة<strong id="hf31-sale-total">0.00 ج.م</strong></label></div><div class="hf9-form-actions"><button type="button" class="btn btn-primary" id="hf31-sale-save">اعتماد بيع للمورد</button><span id="hf31-sale-status" role="status"></span></div></section><section class="hf31-supplier-sale-panel"><div class="hf31-supplier-sale-title"><h3>سجل مبيعات الموردين</h3><button type="button" class="btn btn-secondary btn-sm" id="hf31-sale-refresh">تحديث السجل</button></div><div id="hf31-sale-history"></div></section>`;
  }
  function renderUnitRows(units, products, query='') {
    const q=String(query||'').trim().toLocaleLowerCase();
    const rows=units.filter(unit=>availableUnitLabel(unit,products).toLocaleLowerCase().includes(q));
    return rows.slice(0,300).map(unit=>`<label class="hf31-sale-unit-row"><input type="checkbox" data-hf31-sale-unit="${Number(unit.id)}" onchange="BakrySupplierSales.updateTotal()"><span>${esc(availableUnitLabel(unit,products))}</span><input type="number" min="0.01" step="0.01" data-hf31-sale-price="${Number(unit.id)}" placeholder="سعر البيع" aria-label="سعر بيع القطعة" onchange="BakrySupplierSales.updateTotal()"></label>`).join('')||'<p class="text-muted">لا توجد وحدات متاحة تطابق البحث.</p>';
  }
  function updateTotal() {
    const host=$('hf31-sale-unit-list'); if(!host)return 0;
    let total=0;
    host.querySelectorAll('[data-hf31-sale-unit]:checked').forEach(check=>{
      const price=Number(host.querySelector(`[data-hf31-sale-price="${check.dataset.hf31SaleUnit}"]`)?.value)||0;
      total+=price;
    });
    const totalHost=$('hf31-sale-total'); if(totalHost)totalHost.textContent=money(total);
    const paid=$('hf31-sale-paid'); if(paid){paid.max=total;}
    return total;
  }
  function filterUnits(query) {
    const host=$('hf31-sale-unit-list'); if(!host)return;
    // Preserve the selected choices and prices while filtering visible candidates.
    host.querySelectorAll('[data-hf31-sale-unit]').forEach(box=>{
      const key=box.dataset.hf31SaleUnit, price=host.querySelector(`[data-hf31-sale-price="${key}"]`);
      if(box.checked) selectedUnits.set(key, price?.value || '');
      else selectedUnits.delete(key);
    });
    const dataProducts=window.__hf31SupplierSaleProducts||[];
    host.innerHTML=renderUnitRows(currentUnits,dataProducts,query);
    host.querySelectorAll('[data-hf31-sale-unit]').forEach(box=>{const value=selectedUnits.get(box.dataset.hf31SaleUnit);if(value!==undefined){box.checked=true;const price=host.querySelector(`[data-hf31-sale-price="${box.dataset.hf31SaleUnit}"]`);if(price)price.value=value;}});
    updateTotal();
  }
  async function safeCommit(writes) {
    await MotoDB._withUserMutationLock(async()=>{
      MotoDB._assertUserWriteAllowed();
      // Re-read every unit inside the same writer lock. A stale tab cannot sell a
      // unit that another transaction has already sold or returned.
      for(const write of writes.filter(item=>item.store==='units'&&item.method==='put'&&item.value?.status==='مباع لمورد')){
        const latest=await MotoDB.getById('units',Number(write.value.id));
        if(!latest||String(latest.status||'')!=='متاح')throw new Error(`القطعة ${write.value.id} لم تعد متاحة؛ أوقفنا العملية دون تسجيل مالي.`);
        if(Number(latest.productId)!==Number(write.value.productId)||String(latest.chassis||'')!==String(write.value.chassis||'')||String(latest.motor||'')!==String(write.value.motor||''))throw new Error(`بيانات القطعة ${write.value.id} تغيرت؛ أعد تحميل القائمة.`);
        write.value={...latest,...write.value};
      }
      const cloud=Boolean(window.CloudSync?.isActive?.());
      const changes=writes.map(write=>({store:write.store,row:write.value,action:write.method==='delete'?'delete':'put',operationUuid:uuid()}));
      await MotoDB.getStorageDriver().commitBatch({writes,...(cloud?{outbox:{changes,owner:await MotoDB._cloudOperationDeviceMeta(),inFlightOperationUuids:[...(window.CloudSync?.inFlight||[])],now:new Date().toISOString()}}:{})});
      for(const store of new Set(writes.map(write=>write.store)))window.App?.invalidateDataSnapshot?.(store);
      if(cloud)Promise.resolve(MotoDB.getOutbox()).then(list=>{window.__bakryPendingCount=list.length;window.CloudSync?.updateBadge?.();window.CloudSync?.schedule?.(250);}).catch(()=>{});
    });
  }
  async function saveSale() {
    const status=$('hf31-sale-status'); const show=message=>{if(status)status.textContent=message;};
    try {
      assertFinanceRole();
      const supplierId=Number($('hf31-sale-supplier')?.value);
      if(!currentSuppliers.some(row=>Number(row.id)===supplierId))throw new Error('اختر موردًا موجودًا وصحيحًا.');
      const host=$('hf31-sale-unit-list');
      const selected=[...(host?.querySelectorAll('[data-hf31-sale-unit]:checked')||[])].map(box=>({id:Number(box.dataset.hf31SaleUnit),price:Number(host.querySelector(`[data-hf31-sale-price="${box.dataset.hf31SaleUnit}"]`)?.value)}));
      if(!selected.length)throw new Error('حدد قطعة واحدة على الأقل.');
      if(new Set(selected.map(row=>row.id)).size!==selected.length)throw new Error('تم اختيار قطعة مكررة.');
      if(selected.some(row=>!Number.isSafeInteger(row.id)||row.id<=0||!Number.isFinite(row.price)||row.price<=0))throw new Error('أدخل سعر بيع صحيحًا وموجبًا لكل قطعة.');
      const totalMinor=selected.reduce((sum,row)=>sum+toMinor(row.price),0);
      const paidMinor=toMinor($('hf31-sale-paid')?.value || 0);
      if(paidMinor<0||paidMinor>totalMinor)throw new Error('المبلغ المحصل يجب أن يكون من صفر إلى إجمالي البيع.');
      const total=totalMinor/100, paid=paidMinor/100;
      const date=$('hf31-sale-date')?.value||today(), dueDate=$('hf31-sale-due')?.value||'';
      if(!isValidDate(date)||!isValidDate(dueDate,true)|| (dueDate && dueDate<date)) throw new Error('تحقق من تاريخ البيع وتاريخ استحقاق المتبقي.');
      const saleId=id(), now=new Date().toISOString();
      const suppliers=await MotoDB.getAll('suppliers');
      if(!suppliers.some(row=>Number(row.id)===supplierId))throw new Error('تغير سجل المورد. أعد فتح الصفحة.');
      const freshUnits=await MotoDB.getAll('units');
      const writes=[]; const snapshots=[];
      for(const selectedUnit of selected){
        const unit=freshUnits.find(row=>Number(row.id)===selectedUnit.id);
        if(!unit||String(unit.status||'')!=='متاح')throw new Error(`القطعة ${selectedUnit.id} لم تعد متاحة. حدّث القائمة قبل اعتماد البيع.`);
        snapshots.push({unitId:Number(unit.id),productId:unit.productId,chassis:unit.chassis||'',motor:unit.motor||'',cost:Number(unit.cost)||0,salePrice:selectedUnit.price,branch:unit.branch||''});
        writes.push({store:'units',method:'put',value:{...unit,status:'مباع لمورد',supplierSaleId:saleId,supplierBuyerId:supplierId,supplierSaleDate:date}});
      }
      const record={id:saleId,noteType:'supplier-sale',direction:'supplier_sale',supplierId,supplierName:(suppliers.find(row=>Number(row.id)===supplierId)?.name||''),saleNumber:`SPS-${saleId}`,saleDate:date,dueDate,unitIds:selected.map(row=>row.id),unitSnapshots:snapshots,totalAmount:total,paidAmount:paid,remainingAmount:Math.max(0,total-paid),status:paid>=total-0.009?'paid':paid>0?'partial':'unpaid',notes:$('hf31-sale-notes')?.value?.trim()||'',createdAt:now,_cloudUuid:uuid(),_cloudRevision:0};
      writes.push({store:'collection_notes',method:'add',value:record});
      if(paid>0.009){
        const txCode=await MotoDB.generateNextTxCode();
        writes.push({store:'transactions',method:'add',value:{id:id(),code:txCode,date:`${date} 12:00`,type:'قبض',category:'بيع بضاعة للمورد',amount:paid,paymentMethod:'نقدي',sourceKind:'supplier-sale',sourceId:String(saleId),supplierId,supplierSaleId:saleId,collectionOperationId:uuid(),description:`تحصيل بيع ${record.saleNumber} للمورد ${record.supplierName}`,user:'الحسابات',_cloudUuid:uuid(),_cloudRevision:0}});
      }
      const audit=MotoDB._createAutomaticAudit('collection_notes','add',record,{details:`بيع ${snapshots.length} قطعة للمورد ${supplierId} بإجمالي ${total} ج.م.`});
      if(audit)writes.push(MotoDB._auditWrite(audit));
      await safeCommit(writes);
      selectedUnits.clear();
      show(`تم اعتماد ${record.saleNumber} وربط ${selected.length} قطعة بالمورد. المتبقي: ${money(record.remainingAmount)}.`);
      await refreshHistory(); await refreshAvailableUnits();
    } catch(error){show(`لم يتم اعتماد البيع: ${error.message}`);}
  }
  async function collectSale(saleId) {
    const input=$(`hf31-collect-${saleId}`), status=$(`hf31-collect-status-${saleId}`);
    try {
      assertFinanceRole();
      const amount=Number(input?.value);
      if(!Number.isFinite(amount)||toMinor(amount)<=0)throw new Error('أدخل مبلغ تحصيل موجبًا.');
      await MotoDB._withUserMutationLock(async()=>{
        MotoDB._assertUserWriteAllowed();
        const rows=(await MotoDB.getAll('collection_notes')).filter(row=>row.noteType==='supplier-sale');
        const sale=rows.find(row=>Number(row.id)===Number(saleId));
        if(!sale||Number(sale.remainingAmount)<=0.009)throw new Error('لا توجد مديونية متبقية على عملية البيع.');
        const amountMinor=toMinor(amount), remainingMinor=toMinor(sale.remainingAmount);
        if(amountMinor>remainingMinor)throw new Error('مبلغ التحصيل يتجاوز المتبقي على هذه الفاتورة.');
        const updated={...sale,paidAmount:(toMinor(sale.paidAmount||0)+amountMinor)/100,remainingAmount:Math.max(0,remainingMinor-amountMinor)/100,status:remainingMinor-amountMinor<=0?'paid':'partial',updatedAt:new Date().toISOString()};
        const txCode=await MotoDB.generateNextTxCode();
        const operationId=uuid();
        const tx={id:id(),code:txCode,date:`${today()} ${new Date().toTimeString().slice(0,5)}`,type:'قبض',category:'تحصيل مديونية بيع للمورد',amount,paymentMethod:'نقدي',sourceKind:'supplier-sale-collection',sourceId:String(sale.id),supplierId:sale.supplierId,supplierSaleId:sale.id,collectionOperationId:operationId,description:`تحصيل من المورد ${sale.supplierName} عن ${sale.saleNumber}`,user:'الحسابات',_cloudUuid:uuid(),_cloudRevision:0};
        const audit=MotoDB._createAutomaticAudit('collection_notes','update',updated,{details:`تحصيل ${amount} ج.م من مديونية عملية ${sale.saleNumber}.`});
        const writes=[{store:'collection_notes',method:'put',value:updated},{store:'transactions',method:'add',value:tx}];if(audit)writes.push(MotoDB._auditWrite(audit));
        const cloud=Boolean(window.CloudSync?.isActive?.());
        const changes=writes.map(write=>({store:write.store,row:write.value,action:'put',operationUuid:uuid()}));
        await MotoDB.getStorageDriver().commitBatch({writes,...(cloud?{outbox:{changes,owner:await MotoDB._cloudOperationDeviceMeta(),inFlightOperationUuids:[...(window.CloudSync?.inFlight||[])],now:new Date().toISOString()}}:{})});
        if(audit)MotoDB._rememberAutomaticAudit?.(audit);
        for(const store of ['collection_notes','transactions','audit_logs'])window.App?.invalidateDataSnapshot?.(store);
        if(cloud)Promise.resolve(MotoDB.getOutbox()).then(list=>{window.__bakryPendingCount=list.length;window.CloudSync?.updateBadge?.();window.CloudSync?.schedule?.(250);}).catch(()=>{});
        if(status)status.textContent=`تم التحصيل. المتبقي ${money(updated.remainingAmount)}.`;
      });
      await refreshHistory();
    } catch(error){if(status)status.textContent=error.message;}
  }
  async function refreshHistory() {
    const host=$('hf31-sale-history');if(!host)return;
    const [notes,suppliers]=await Promise.all([MotoDB.getAll('collection_notes'),MotoDB.getAll('suppliers')]);
    const lookup=new Map(suppliers.map(row=>[Number(row.id),row]));
    currentSales=notes.filter(row=>row.noteType==='supplier-sale').sort((a,b)=>String(b.saleDate||'').localeCompare(String(a.saleDate||''))||Number(b.id)-Number(a.id));
    const supplierReceivable=currentSales.reduce((sum,sale)=>sum+Math.max(0,Number(sale.remainingAmount)||0),0);
    host.innerHTML=`<div class="hf31-supplier-receivable-summary"><span>إجمالي مديونيات الموردين لصالح المعرض</span><strong>${money(supplierReceivable)}</strong></div>`+currentSales.map(sale=>`<article class="hf31-sale-history-card"><div><strong>${esc(sale.saleNumber||sale.id)} · ${esc(lookup.get(Number(sale.supplierId))?.name||sale.supplierName||'مورد')}</strong><small>${esc(sale.saleDate||'')} · ${sale.unitSnapshots?.length||0} قطعة</small></div><div><b>${money(sale.totalAmount)}</b><small>مدفوع ${money(sale.paidAmount)} · متبقي ${money(sale.remainingAmount)}</small></div>${Number(sale.remainingAmount)>0.009?`<div class="hf31-sale-collect"><input id="hf31-collect-${Number(sale.id)}" type="number" min="0.01" max="${Number(sale.remainingAmount)}" step="0.01" placeholder="مبلغ التحصيل"><button type="button" class="btn btn-sm btn-secondary" onclick="BakrySupplierSales.collect(${Number(sale.id)})" data-permission="edit">تحصيل</button><small id="hf31-collect-status-${Number(sale.id)}"></small></div>`:'<span class="badge badge-success">مسدد</span>'}</article>`).join('')||'<p class="text-muted">لا توجد عمليات بيع للموردين.</p>';
    window.App?.applyPermissions?.();
  }
  async function refreshAvailableUnits() {
    const rows=await MotoDB.getAll('units'); currentUnits=rows.filter(row=>String(row.status||'')==='متاح');
    const host=$('hf31-sale-unit-list');if(!host)return;
    const q=$('hf31-sale-unit-search')?.value||'';
    window.__hf31SupplierSaleProducts=await MotoDB.getAll('products');
    host.innerHTML=renderUnitRows(currentUnits,window.__hf31SupplierSaleProducts,q);
    updateTotal();
  }
  function attachPurchaseTabs(host,data) {
    if(!host)return;
    attachedHost=host;
    if(host.querySelector('.hf31-purchase-tabs'))return;
    const existing=host.innerHTML;
    window.__hf31SupplierSaleProducts=data.products||[];
    const buy=document.createElement('div');buy.id='hf31-purchases-buy';buy.innerHTML=existing;
    const sell=document.createElement('div');sell.id='hf31-purchases-sell';sell.hidden=true;sell.innerHTML=renderSaleForm(data);
    host.innerHTML='<nav class="hf31-purchase-tabs"><button type="button" class="active" data-hf31-purchase-tab="buy">المشتريات من المورد</button><button type="button" data-hf31-purchase-tab="sell">المبيعات للمورد</button></nav>';
    host.append(buy,sell);
    host.querySelectorAll('[data-hf31-purchase-tab]').forEach(button=>button.addEventListener('click',()=>setTab(button.dataset.hf31PurchaseTab)));
    $('hf31-sale-save')?.addEventListener('click',saveSale);
    $('hf31-sale-refresh')?.addEventListener('click',refreshHistory);
    setTab(activeTab==='sell'?'sell':'buy');
    window.App?.HF9Features?.searchPurchases?.('');
    refreshHistory().catch(()=>{});
  }
  function setTab(tab) {
    activeTab=tab==='sell'?'sell':'buy';
    const buy=$('hf31-purchases-buy'),sell=$('hf31-purchases-sell');
    if(buy)buy.hidden=activeTab!=='buy';if(sell)sell.hidden=activeTab!=='sell';
    document.querySelectorAll('[data-hf31-purchase-tab]').forEach(button=>button.classList.toggle('active',button.dataset.hf31PurchaseTab===activeTab));
    if(activeTab==='sell')refreshAvailableUnits().catch(()=>{});
  }
  window.BakrySupplierSales=Object.freeze({attachPurchaseTabs,setTab,filterUnits,updateTotal,collect:collectSale});
})();
