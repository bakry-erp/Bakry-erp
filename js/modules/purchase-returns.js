/* V9.4.17 R6.1 — HF28 atomic supplier purchase returns over existing SQLite stores. */
(() => {
  'use strict';
  const App = window.App;
  if (!App || !window.MotoDB) return;
  const money = value => Math.round((Number(value)||0)*100)/100;
  const fmt = value => money(value).toLocaleString('ar-EG',{maximumFractionDigits:2})+' ج.م';
  const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const uuid = () => MotoDB.makeRecordUuid();
  const id = () => MotoDB.makeCloudLocalId();

  function calculateReturnSplit(total, cash, offset, paid, outstanding) {
    total=money(total); cash=money(cash); offset=money(offset); paid=money(paid); outstanding=money(outstanding);
    if (!(total>0) || cash<0 || offset<0 || Math.abs(cash+offset-total)>0.009) throw new Error('يجب أن يساوي المبلغ النقدي المسترد وتخفيض المستحقات إجمالي المرتجع.');
    if (cash>paid+0.009) throw new Error(`المبلغ النقدي يتجاوز ما دفعته للمورد (${fmt(paid)}).`);
    if (offset>outstanding+0.009) throw new Error(`تخفيض المستحقات يتجاوز المديونية المتبقية (${fmt(outstanding)}).`);
    if (total>paid+outstanding+0.009) throw new Error('قيمة المرتجع أكبر من الرصيد المالي القابل للتسوية مع المورد.');
    return { total, cash, offset, paidAfter:money(paid-cash), outstandingAfter:money(outstanding-offset) };
  }

  async function open(purchaseId) {
    const role=String(window.currentRole || (typeof currentRole!=='undefined'?currentRole:'') || '');
    if (!['admin','accounting'].includes(role)) { await BakryDialogs.alert('مرتجعات المشتريات متاحة لمدير النظام أو موظف الحسابات فقط.'); return; }
    const [purchase,purchaseItems,units,products,suppliers,dues,sales]=await Promise.all([
      MotoDB.getById('purchases',purchaseId),MotoDB.getAll('purchase_items'),MotoDB.getAll('units'),MotoDB.getAll('products'),MotoDB.getAll('suppliers'),MotoDB.getAll('supplier_dues'),MotoDB.getAll('sales')
    ]);
    if(!purchase){await BakryDialogs.alert('فاتورة الشراء غير موجودة.');return;}
    const supplier=suppliers.find(x=>Number(x.id)===Number(purchase.supplierId));
    const due=dues.find(x=>Number(x.purchaseId)===Number(purchase.id))||null;
    const paid=Math.max(0,money(due ? due.paidAmount : purchase.paidAmount));
    const outstanding=Math.max(0,money(due ? (Number(due.totalAmount)-Number(due.paidAmount)) : purchase.remainingAmount));
    if(!due && outstanding>0.009){await BakryDialogs.alert('فاتورة الشراء عليها متبقي لكن سجل مستحقات المورد غير موجود. تم إيقاف المرتجع لحماية رصيد المورد. راجع مديونية المورد أولًا.');return;}
    const itemRows=purchaseItems.filter(x=>Number(x.purchaseId)===Number(purchase.id));
    const unitsById=new Map(units.map(x=>[Number(x.id),x]));
    const productsById=new Map(products.map(x=>[Number(x.id),x]));
    const soldIds=new Set(sales.map(x=>Number(x.unitId)).filter(Number.isFinite));
    const eligible=itemRows.filter(item=>{
      const unit=unitsById.get(Number(item.unitId));
      return unit && unit.status==='متاح' && !soldIds.has(Number(unit.id)) &&
        !item.purchaseReturnId && item.returnStatus!=='returned' &&
        !(Array.isArray(purchase.returnedUnitIds)&&purchase.returnedUnitIds.map(Number).includes(Number(unit.id)));
    });
    if(!eligible.length){await BakryDialogs.alert('لا توجد قطع متاحة للرجوع للمورد. القطع المباعة أو المرتجعة سابقًا لا يمكن إرجاعها مرة أخرى.');return;}

    const prior=document.getElementById('bakry-purchase-return-modal');prior?.remove();
    const overlay=document.createElement('div');overlay.id='bakry-purchase-return-modal';overlay.className='modal-overlay';overlay.style.cssText='display:flex;z-index:12000;';
    const totalNet=Math.max(0,money((Number(purchase.totalAmount)||0)-(Number(purchase.returnedAmount)||0)));
    overlay.innerHTML=`<div class="modal-content glass-card purchase-return-dialog" role="dialog" aria-modal="true" dir="rtl"><div class="modal-header"><h3>مرتجع مشتريات للمورد</h3><button type="button" class="close-btn" data-close>×</button></div><div class="modal-body"><div class="purchase-return-summary"><strong>${esc(purchase.purchaseNumber||purchase.supplierInvoiceNo||purchase.id)}</strong><span>المورد: ${esc(supplier?.name||supplier?.displayName||'—')}</span><span>قيمة الفاتورة: ${fmt(purchase.totalAmount)}</span><span>صافي الفاتورة بعد المرتجعات السابقة: ${fmt(totalNet)}</span><span>المدفوع للمورد: ${fmt(paid)}</span><span>المتبقي للمورد: ${fmt(outstanding)}</span></div><p class="text-secondary">اختر القطع المرتجعة فقط من المخزون المتاح وغير المرتبط بفاتورة بيع.</p><div class="purchase-return-items">${eligible.map(item=>{const unit=unitsById.get(Number(item.unitId)),product=productsById.get(Number(item.productId));return `<label class="purchase-return-item"><input type="checkbox" data-return-item="${Number(item.id)}" data-return-unit="${Number(unit.id)}" data-return-amount="${money(item.lineTotal??item.unitCost??unit.cost)}"><span><strong>${esc(product?.name||product?.productName||product?.brand||'منتج')}</strong><small>شاسيه: ${esc(unit.chassis||'—')} · موتور: ${esc(unit.motor||'—')} · اللون: ${esc(unit.color||'—')}</small></span><b>${fmt(item.lineTotal??item.unitCost??unit.cost)}</b></label>`;}).join('')}</div><div class="purchase-return-total" id="purchase-return-total">إجمالي القطع المحددة: 0.00 ج.م</div><div class="purchase-return-form"><label>المبلغ المسترد نقدًا الآن<input id="purchase-return-cash" type="number" min="0" step="0.01" value="0"></label><label>تخفيض مستحقات المورد<input id="purchase-return-offset" type="number" min="0" step="0.01" value="0"></label><label class="purchase-return-wide">سبب الإرجاع<textarea id="purchase-return-reason" rows="2" maxlength="500" placeholder="اكتب سبب إرجاع البضاعة للمورد" required></textarea></label></div><small>لا يزيد المبلغ النقدي على ما تم دفعه للمورد، ولا يزيد تخفيض المستحقات على المديونية القائمة. النقدية فقط هي التي تسجل كقبض في الخزينة.</small><div id="purchase-return-error" class="purchase-return-error" role="alert"></div></div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-close>إلغاء</button><button type="button" class="btn btn-primary" id="purchase-return-submit">اعتماد المرتجع</button></div></div>`;
    document.body.append(overlay);
    const selected=()=>[...overlay.querySelectorAll('[data-return-item]:checked')].map(el=>({itemId:Number(el.dataset.returnItem),unitId:Number(el.dataset.returnUnit),amount:money(el.dataset.returnAmount)}));
    const total=()=>money(selected().reduce((sum,x)=>sum+x.amount,0));
    const totalNode=overlay.querySelector('#purchase-return-total');
    const cashInput=overlay.querySelector('#purchase-return-cash'),offsetInput=overlay.querySelector('#purchase-return-offset');
    const err=overlay.querySelector('#purchase-return-error');
    const refresh=()=>{const value=total();totalNode.textContent=`إجمالي القطع المحددة: ${fmt(value)}`;const cash=Math.min(value,paid),offset=money(value-cash);cashInput.value=cash.toFixed(2);offsetInput.value=offset.toFixed(2);err.textContent='';};
    overlay.querySelectorAll('[data-return-item]').forEach(el=>el.addEventListener('change',refresh));
    overlay.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>overlay.remove()));
    cashInput.addEventListener('input',()=>{const value=total();offsetInput.value=Math.max(0,money(value-(Number(cashInput.value)||0))).toFixed(2);});
    offsetInput.addEventListener('input',()=>{const value=total();cashInput.value=Math.max(0,money(value-(Number(offsetInput.value)||0))).toFixed(2);});
    overlay.querySelector('#purchase-return-submit').addEventListener('click',async()=>{
      const chosen=selected(),returnTotal=total(),cash=money(cashInput.value),offset=money(offsetInput.value),reason=String(overlay.querySelector('#purchase-return-reason').value||'').trim();
      try{
        if(!chosen.length)throw new Error('اختر قطعة واحدة على الأقل.');
        if(reason.length<3)throw new Error('اكتب سبب الإرجاع بوضوح.');
        calculateReturnSplit(returnTotal,cash,offset,paid,outstanding);
        const pass=await BakryDialogs.password('تأكيد مرتجع مالي: أدخل كلمة مرور المدير.');
        if(pass===null)return;
        if(pass!==PWD_CONFIG.admin)throw new Error('كلمة مرور المدير غير صحيحة.');
        const summary=`فاتورة الشراء: ${purchase.purchaseNumber||purchase.id}\nالمورد: ${supplier?.name||supplier?.displayName||'—'}\nعدد القطع: ${chosen.length}\nقيمة المرتجع: ${fmt(returnTotal)}\nنقدًا للخزينة: ${fmt(cash)}\nتخفيض مستحقات المورد: ${fmt(offset)}\nالسبب: ${reason}\n\nسيتم استبعاد القطع من المخزون وتسجيل المستند الأصلي دون حذفه. هل تعتمد؟`;
        if(!await BakryDialogs.confirm(summary))return;
        await commitReturn({purchase,purchaseItems:itemRows,unitsById,due,chosen,returnTotal,cash,offset,paid,outstanding,reason,role});
        overlay.remove();
      }catch(error){err.textContent=String(error?.message||error);}
    });
  }

  async function commitReturn({purchase,purchaseItems,unitsById,due,chosen,returnTotal,cash,offset,paid,outstanding,reason,role}){
    let result;
    await MotoDB._withUserMutationLock(async()=>{
      MotoDB._assertUserWriteAllowed();
      const currentPurchase=await MotoDB.getById('purchases',purchase.id);
      if(!currentPurchase || Number(currentPurchase.supplierId)!==Number(purchase.supplierId))throw new Error('تغيرت فاتورة الشراء؛ أعد فتح المرتجع.');
      const freshItems=await MotoDB.getAll('purchase_items');
      const freshUnits=await MotoDB.getAll('units');
      const freshSales=await MotoDB.getAll('sales');
      const freshDues=await MotoDB.getAll('supplier_dues');
      const currentDue=freshDues.find(row=>Number(row.purchaseId)===Number(purchase.id))||null;
      const currentPaid=Math.max(0,money(currentDue?currentDue.paidAmount:currentPurchase.paidAmount));
      const currentOutstanding=Math.max(0,money(currentDue?(Number(currentDue.totalAmount)-Number(currentDue.paidAmount)):currentPurchase.remainingAmount));
      if(!currentDue&&currentOutstanding>0.009)throw new Error('سجل مستحقات المورد غير موجود؛ أوقفنا العملية لحماية الحسابات.');
      calculateReturnSplit(returnTotal,cash,offset,currentPaid,currentOutstanding);
      const selectedItems=[]; const selectedUnits=[];
      const uniqueItemIds=new Set(chosen.map(row=>Number(row.itemId)));
      const uniqueUnitIds=new Set(chosen.map(row=>Number(row.unitId)));
      if(uniqueItemIds.size!==chosen.length||uniqueUnitIds.size!==chosen.length)throw new Error('قائمة القطع المرتجعة تحتوي تكرارًا؛ أعد اختيار القطع.');
      const currentNetPurchase=Math.max(0,money(Number(currentPurchase.totalAmount||0)-Number(currentPurchase.returnedAmount||0)));
      if(returnTotal>currentNetPurchase+0.009)throw new Error('قيمة المرتجع تتجاوز صافي قيمة فاتورة الشراء المتبقية.');
      for(const pick of chosen){
        const item=freshItems.find(row=>Number(row.id)===pick.itemId&&Number(row.purchaseId)===Number(purchase.id));
        const unit=freshUnits.find(row=>Number(row.id)===pick.unitId);
        const sold=freshSales.some(row=>Number(row.unitId)===pick.unitId);
        if(!item||!unit||unit.status!=='متاح'||sold||item.purchaseReturnId||item.returnStatus==='returned')throw new Error('تغيرت حالة إحدى القطع أو تم بيعها/إرجاعها منذ المعاينة. لم يتم اعتماد أي تغيير.');
        const itemValue=money(item.lineTotal??item.unitCost??unit.cost);
        if(Math.abs(itemValue-pick.amount)>0.009)throw new Error('تغير سعر أحد بنود الشراء منذ المعاينة. أعد فتح المرتجع.');
        selectedItems.push(item);selectedUnits.push(unit);
      }
      const verifiedSelectedTotal=selectedItems.reduce((sum,row,index)=>sum+money(row.lineTotal??row.unitCost??selectedUnits[index]?.cost),0);
      if(Math.abs(money(verifiedSelectedTotal)-returnTotal)>0.009)throw new Error('إجمالي القطع تغير؛ أعد معاينة المرتجع.');
      if(currentDue){
        const dueTotal=money(currentDue.totalAmount);
        const duePaid=money(currentDue.paidAmount);
        const dueRemaining=money(dueTotal-duePaid);
        if(duePaid<0||dueTotal<0||duePaid>dueTotal+0.009||dueRemaining<0)throw new Error('مستحق المورد غير متزن بين الإجمالي والمدفوع؛ أوقفنا المرتجع لحماية الحسابات.');
        if(Math.abs(duePaid-currentPaid)>0.009||Math.abs(dueRemaining-currentOutstanding)>0.009)throw new Error('بيانات مستحق المورد تغيرت منذ فتح المرتجع؛ أعد فتح العملية.');
      }
      const now=new Date(),iso=now.toISOString(),date=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
      const returnId=id();
      const updatedPurchase={...currentPurchase,returnedAmount:money((currentPurchase.returnedAmount||0)+returnTotal),returnedPaidRefund:money((currentPurchase.returnedPaidRefund||0)+cash),returnedDueOffset:money((currentPurchase.returnedDueOffset||0)+offset),returnedUnitIds:[...new Set([...(currentPurchase.returnedUnitIds||[]).map(Number),...chosen.map(x=>x.unitId)])],netTotalAmount:Math.max(0,money(Number(currentPurchase.totalAmount||0)-Number(currentPurchase.returnedAmount||0)-returnTotal)),paidAmount:money(currentPaid-cash),remainingAmount:money(currentOutstanding-offset),lastReturnAt:iso,_cloudUuid:currentPurchase._cloudUuid||uuid(),_cloudRevision:Number(currentPurchase._cloudRevision)||0};
      const updatedItems=selectedItems.map((item,index)=>({...item,returnStatus:'returned',purchaseReturnId:returnId,returnedAt:iso,returnedAmount:money(item.lineTotal??item.unitCost??selectedUnits[index]?.cost),_cloudUuid:item._cloudUuid||uuid(),_cloudRevision:Number(item._cloudRevision)||0}));
      const updatedUnits=selectedUnits.map(unit=>({...unit,status:'مرتجع للمورد',purchaseReturnId:returnId,returnedToSupplierAt:iso,_cloudUuid:unit._cloudUuid||uuid(),_cloudRevision:Number(unit._cloudRevision)||0}));
      let updatedDue=null;
      if(currentDue){
        const dueTotalAfter=Math.max(0,money(money(currentDue.totalAmount)-returnTotal));
        const duePaidAfter=Math.max(0,money(currentPaid-cash));
        const dueRemainingAfter=Math.max(0,money(dueTotalAfter-duePaidAfter));
        if(Math.abs(dueRemainingAfter-money(currentOutstanding-offset))>0.05)throw new Error('توزيع المرتجع لا ينتج رصيد مورد متزنًا؛ أوقفنا العملية.');
        updatedDue={...currentDue,totalAmount:dueTotalAfter,paidAmount:duePaidAfter,remainingAmount:dueRemainingAfter,dueStatus:dueRemainingAfter<=0.009?'paid':duePaidAfter>0?'partial':'unpaid',status:dueRemainingAfter<=0.009?'paid':duePaidAfter>0?'partial':'unpaid',_cloudUuid:currentDue._cloudUuid||uuid(),_cloudRevision:Number(currentDue._cloudRevision)||0};
      }
      const returnRecord={id:returnId,returnNumber:`PR-${returnId}`,purchaseId:Number(purchase.id),supplierId:Number(purchase.supplierId),date:iso,reason,returnedItemIds:selectedItems.map(x=>Number(x.id)),returnedUnitIds:chosen.map(x=>x.unitId),amount:returnTotal,cashRefund:cash,dueOffset:offset,returnStatus:'committed'};
      const history=Array.isArray(updatedPurchase.returnHistory)?updatedPurchase.returnHistory.slice():[];history.push(returnRecord);updatedPurchase.returnHistory=history;
      let refundTx=null;
      if(cash>0.009){refundTx={id:id(),code:await MotoDB.generateNextTxCode(),date,type:'قبض',category:'مرتجع مشتريات',amount:cash,paymentMethod:'نقدي',purchaseId:Number(purchase.id),supplierDueId:currentDue?.id||null,sourceKind:'purchase_return_cash_refund',sourceId:String(returnId),description:`استرداد نقدي من المورد لفاتورة ${purchase.purchaseNumber||purchase.id} — مرتجع ${returnRecord.returnNumber}`,user:role==='admin'?'Admin':'موظف حسابات',_cloudUuid:uuid(),_cloudRevision:0};}
      const audit=MotoDB._createAutomaticAudit('purchases','put',updatedPurchase,{action:'مرتجع مشتريات للمورد',details:`مرتجع ${returnRecord.returnNumber} لفاتورة ${purchase.purchaseNumber||purchase.id}: قيمة ${returnTotal.toFixed(2)} ج.م، نقدًا ${cash.toFixed(2)} ج.م، تخفيض مديونية ${offset.toFixed(2)} ج.م، عدد ${selectedItems.length} قطعة.`});
      if(!audit)throw new Error('تعذر إنشاء سجل التدقيق؛ لم يتم تغيير أي بيانات.');
      audit.purchaseReturnSnapshot={returnRecord,purchaseBefore:currentPurchase,purchaseAfter:updatedPurchase,itemsBefore:selectedItems,itemsAfter:updatedItems,unitsBefore:selectedUnits,unitsAfter:updatedUnits,dueBefore:currentDue,dueAfter:updatedDue,refundTransaction:refundTx,changedAt:iso};
      const writes=[{store:'purchases',method:'put',value:updatedPurchase},...updatedItems.map(value=>({store:'purchase_items',method:'put',value})),...updatedUnits.map(value=>({store:'units',method:'put',value}))];
      if(updatedDue)writes.push({store:'supplier_dues',method:'put',value:updatedDue});
      if(refundTx)writes.push({store:'transactions',method:'add',value:refundTx});
      writes.push({store:'audit_logs',method:'add',value:audit});
      const cloud=Boolean(window.CloudSync?.isActive?.());
      const changes=[{store:'purchases',row:updatedPurchase,action:'put'},...updatedItems.map(row=>({store:'purchase_items',row,action:'put'})),...updatedUnits.map(row=>({store:'units',row,action:'put'})),...(updatedDue?[{store:'supplier_dues',row:updatedDue,action:'put'}]:[]),...(refundTx?[{store:'transactions',row:refundTx,action:'put'}]:[]),{store:'audit_logs',row:audit,action:'put'}];
      await MotoDB.getStorageDriver().commitBatch({writes,...(cloud?{outbox:{changes:changes.map(c=>({...c,operationUuid:uuid()})),owner:await MotoDB._cloudOperationDeviceMeta(),inFlightOperationUuids:[...(window.CloudSync?.inFlight||[])],now:iso}}:{})});
      MotoDB._rememberAutomaticAudit(audit);
      for(const store of ['purchases','purchase_items','units','supplier_dues','transactions','audit_logs'])App.invalidateDataSnapshot?.(store);
      result={returnRecord,updatedPurchase,refundTx};
    });
    if(window.CloudSync?.isActive?.())Promise.resolve(MotoDB.getOutbox()).then(rows=>{window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();window.CloudSync?.schedule?.(250);}).catch(()=>{});
    if(result.refundTx)await App.Accounting.updateSafeMetrics();
    await App.HF9Features.renderPurchases();
    App.showDesktopToast?.('تم اعتماد مرتجع المورد',`${result.returnRecord.returnNumber} — ${fmt(result.returnRecord.amount)}`,{kind:'success',category:'supplier'});
    await BakryDialogs.alert(`تم اعتماد المرتجع بنجاح.\nرقم المرتجع: ${result.returnRecord.returnNumber}\nقيمة البضاعة المرتجعة: ${fmt(result.returnRecord.amount)}\nعاد للخزينة نقدًا: ${fmt(result.returnRecord.cashRefund)}\nخُصم من مستحقات المورد: ${fmt(result.returnRecord.dueOffset)}\nتم استبعاد القطع من المخزون والاحتفاظ بسجل الفاتورة والمرتجع.`);
  }

  async function showHistory(purchaseId){
    const purchase=await MotoDB.getById('purchases',purchaseId);
    if(!purchase){await BakryDialogs.alert('فاتورة الشراء غير موجودة.');return;}
    const history=Array.isArray(purchase.returnHistory)?purchase.returnHistory:[];
    if(!history.length){await BakryDialogs.alert('لا توجد مرتجعات مسجلة على فاتورة الشراء هذه.');return;}
    const html=history.map((row,index)=>`<section class="purchase-return-history-item"><strong>${esc(row.returnNumber||`مرتجع ${index+1}`)}</strong><span>التاريخ: ${esc(row.date||'—')}</span><span>السبب: ${esc(row.reason||'—')}</span><span>قيمة البضاعة: ${fmt(row.amount)}</span><span>نقدًا للخزينة: ${fmt(row.cashRefund)}</span><span>تخفيض مديونية المورد: ${fmt(row.dueOffset)}</span><span>عدد القطع: ${(row.returnedUnitIds||[]).length.toLocaleString('ar-EG')}</span></section>`).join('');
    const prior=document.getElementById('bakry-purchase-return-history');prior?.remove();
    const overlay=document.createElement('div');overlay.id='bakry-purchase-return-history';overlay.className='modal-overlay';overlay.style.cssText='display:flex;z-index:12001;';
    overlay.innerHTML=`<div class="modal-content glass-card purchase-return-dialog" role="dialog" aria-modal="true" dir="rtl"><div class="modal-header"><h3>سجل مرتجعات فاتورة ${esc(purchase.purchaseNumber||purchase.id)}</h3><button type="button" class="close-btn" data-close>×</button></div><div class="modal-body purchase-return-history-list">${html}</div><div class="modal-footer"><button class="btn btn-secondary" data-close>إغلاق</button></div></div>`;
    document.body.append(overlay);overlay.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>overlay.remove()));
  }
  window.BakryPurchaseReturnMath=Object.freeze({calculateReturnSplit});
  App.PurchaseReturns=Object.freeze({open,showHistory});
})();
