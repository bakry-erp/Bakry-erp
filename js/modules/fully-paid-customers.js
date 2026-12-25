/* Bakry ERP V9.4.17 — fully paid installment contracts. Derived read-only page. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const numberText = value => String(value ?? '').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  const normalize = value => numberText(value).toLocaleLowerCase('ar').replace(/[\s\-_/]+/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي');
  const money = value => (Number(value) || 0).toLocaleString('ar-EG', {maximumFractionDigits:2});
  const decrypt = value => { try { return App.Security?.decrypt?.(value) || value || ''; } catch (_) { return value || ''; } };
  const collectionUtils = window.BakryCollectionLedgerUtils;
  const receiptInstallmentId = tx => collectionUtils?.receiptInstallmentId?.(tx) ?? Number(tx?.installmentId ?? tx?.installment_id);
  const dateValue = value => { if (!value) return ''; const raw=String(value); const iso=raw.match(/^(\d{4})-(\d{2})-(\d{2})/); if(iso)return `${iso[3]}/${iso[2]}/${iso[1]}`; const d=new Date(raw); return Number.isNaN(d.getTime())?raw:d.toLocaleDateString('ar-EG'); };
  App.FullyPaidCustomers = {
    rows: [], filtered: [], page: 1, pageSize: 10, loading: false, _seq: 0,
    // Match the dashboard definition: ALL installment contracts must be paid.
    summarizeCustomerContracts(contracts, completedRows) {
      const completedCount = (contracts || []).filter(contract => contract?.fullyPaid === true).length;
      const remainingCount = (contracts || []).filter(contract => contract?.fullyPaid !== true).length;
      if (!completedCount || remainingCount !== 0 || !Array.isArray(completedRows) || completedRows.length !== completedCount) return null;
      return { completedContractsCount: completedCount, remainingContractsCount: 0,
        totalInstallmentContractsCount: completedCount };
    },
    _receiptInstallmentId: receiptInstallmentId,
    async render(force=false) {
      const seq=++this._seq; if(this.loading&&!force)return; this.loading=true;
      const body=document.getElementById('fully-paid-table-body');
      if(body) body.innerHTML='<tr><td colspan="13" class="text-center">جارٍ مراجعة العقود والأقساط…</td></tr>';
      try {
        await MotoDB.ensureReady();
        // Use the same single SQLite snapshot strategy as the dashboard, then
        // use its customer IDs as the only source of truth for this page.
        const snapshot = await MotoDB.getSnapshot(['sales','installments','customers','units','products','transactions']);
        const { sales, installments, customers, units, products, transactions } = snapshot;
        if(seq!==this._seq)return;
        const classifier = window.BakryCustomerInstallmentStatus;
        if (!classifier || typeof classifier.summarizeCustomers !== 'function' || typeof classifier.assessContract !== 'function') {
          throw new Error('تعذر تحميل تصنيف العملاء المشترك. لم يتم عرض رقم تقديري.');
        }
        const customerStats = classifier.summarizeCustomers(customers, sales, installments);
        if (!customerStats || !Array.isArray(customerStats.fullyPaidCustomerIds)) {
          throw new Error('تعذر احتساب العملاء مكتملة السداد من لقطة SQLite الحالية.');
        }
        const dashboardFullyPaidIds = new Set(customerStats.fullyPaidCustomerIds.map(Number));
        const custMap=new Map(customers.map(row=>[Number(row.id),row]));
        const unitMap=new Map(units.map(row=>[Number(row.id),row]));
        const productMap=new Map(products.map(row=>[Number(row.id),row]));
        const schedules=new Map();
        for(const row of installments){const key=Number(row.saleId);if(!schedules.has(key))schedules.set(key,[]);schedules.get(key).push(row);}
        const receiptsByInstallment=collectionUtils?.buildInstallmentReceiptIndex
          ? collectionUtils.buildInstallmentReceiptIndex(transactions,installments,sales)
          : new Map();
        if(!collectionUtils?.buildInstallmentReceiptIndex){
          for(const tx of transactions){
            if(tx.category!=='قسط شهري'||tx.type!=='قبض'||tx.reversedAt||tx.reversedByTransactionId)continue;
            const key=receiptInstallmentId(tx);if(!Number.isFinite(key)||key<=0)continue;
            if(!receiptsByInstallment.has(key))receiptsByInstallment.set(key,[]);receiptsByInstallment.get(key).push(tx);
          }
        }
        const contractsByCustomer=new Map([...dashboardFullyPaidIds].map(customerId=>[customerId,[]]));
        const completedByCustomer=new Map([...dashboardFullyPaidIds].map(customerId=>[customerId,[]]));
        for(const sale of sales){
          if(String(sale.type||'').trim().toLowerCase()!=='installment')continue;
          const customer=custMap.get(Number(sale.customerId)); if(!customer)continue;
          const customerId=Number(customer.id);
          // The dashboard classifier has already decided which customers are
          // fully paid. Build rows only for those IDs and fail visibly if the
          // same snapshot cannot reconcile a contract to that classification.
          if(!dashboardFullyPaidIds.has(customerId))continue;
          const schedule=(schedules.get(Number(sale.id))||[]).slice().sort((a,b)=>Number(a.installmentNumber)-Number(b.installmentNumber));
          const assessment=classifier.assessContract(sale,schedule);
          if(!assessment?.fullyPaid) {
            throw new Error('تعذر مطابقة عقد مكتمل مع تصنيف لوحة التحكم. أعد تحديث الصفحة لمراجعة نفس لقطة البيانات.');
          }
          contractsByCustomer.get(customerId).push({saleId:Number(sale.id),fullyPaid:true});

          let lastDate='';
          for(const inst of schedule){
            const receipts=receiptsByInstallment.get(Number(inst.id))||[];
            for(const tx of receipts){if(tx.date && (!lastDate || String(tx.date)>String(lastDate)))lastDate=tx.date;}
            if(inst.paidDate && (!lastDate || String(inst.paidDate)>String(lastDate)))lastDate=inst.paidDate;
          }
          const unit=unitMap.get(Number(sale.unitId));
          const product=unit?productMap.get(Number(unit.productId)):null;
          const contractRow={saleId:Number(sale.id),customerId,customerCode:customer.code||'',customerName:customer.name||'',
            phone:decrypt(customer.phone),nid:decrypt(customer.nid),invoiceNo:sale.invoiceNo||'',saleDate:sale.saleDate||'',
            branch:sale.branch||sale.invoiceBranch||'',product:product?.brand||product?.name||'',model:product?.model||unit?.model||'',
            chassis:unit?.chassisKey||unit?.chassis||unit?.chassisNo||'',motor:unit?.motorKey||unit?.motor||unit?.engineNo||'',
            saleAmount:Number(sale.salePrice)||Number(sale.totalAmount)||0,downpayment:Number(sale.downpayment)||0,
            paidAmount:Number(sale.salePrice)||Number(sale.totalAmount)||0,lastPaidDate:lastDate,installmentCount:schedule.length};
          if(!completedByCustomer.has(customerId))completedByCustomer.set(customerId,[]);
          completedByCustomer.get(customerId).push(contractRow);
        }

        const uniqueText=values=>[...new Set(values.map(value=>String(value||'').trim()).filter(Boolean))].join('، ');
        const result=[];
        for(const customerId of dashboardFullyPaidIds){
          const contracts=contractsByCustomer.get(customerId)||[];
          const rows=completedByCustomer.get(customerId)||[];
          const contractSummary=this.summarizeCustomerContracts(contracts,rows);
          if(!contractSummary) {
            throw new Error('عميل مصنف كمكتمل في لوحة التحكم دون ظهور جميع عقوده المكتملة في نفس لقطة البيانات.');
          }
          const first=rows[0];
          result.push({...first,
            saleId:rows.length===1?first.saleId:null,
            saleIds:rows.map(row=>row.saleId),
            contractsCount:rows.length,
            ...contractSummary,
            invoiceNo:uniqueText(rows.map(row=>row.invoiceNo)),
            saleDate:uniqueText(rows.map(row=>dateValue(row.saleDate))),
            branch:uniqueText(rows.map(row=>row.branch)),
            product:uniqueText(rows.map(row=>row.product)),
            model:uniqueText(rows.map(row=>row.model)),
            chassis:uniqueText(rows.map(row=>row.chassis)),
            motor:uniqueText(rows.map(row=>row.motor)),
            saleAmount:rows.reduce((sum,row)=>sum+row.saleAmount,0),
            downpayment:rows.reduce((sum,row)=>sum+row.downpayment,0),
            paidAmount:rows.reduce((sum,row)=>sum+row.paidAmount,0),
            lastPaidDate:rows.map(row=>row.lastPaidDate).filter(Boolean).sort().at(-1)||'',
            installmentCount:rows.reduce((sum,row)=>sum+row.installmentCount,0)
          });
        }
        if (result.length !== Number(customerStats.customersFullyPaid)) {
          throw new Error('اختلاف داخلي بين قائمة الصفحة وعدد العملاء المكتملة في لوحة التحكم؛ لم يتم عرض رقم غير مطابق.');
        }
        this.rows=result.sort((a,b)=>String(b.lastPaidDate).localeCompare(String(a.lastPaidDate)));
        const completedContracts=this.rows.reduce((sum,row)=>sum+row.completedContractsCount,0);
        const mismatchCount = Number(customerStats.balanceMismatchContractCount) || 0;
        const summary=document.getElementById('fully-paid-summary');
        if(summary)summary.innerHTML=`<article class="inventory-audit-stat"><div><small>عملاء اكتمل سداد جميع عقود التقسيط لديهم</small><strong>${Number(customerStats.customersFullyPaid).toLocaleString('ar-EG')}</strong></div></article><article class="inventory-audit-stat"><div><small>إجمالي العقود المكتملة</small><strong>${completedContracts.toLocaleString('ar-EG')}</strong></div></article><article class="inventory-audit-stat"><div><small>عقود تحتاج مراجعة تطابق الرصيد</small><strong>${mismatchCount.toLocaleString('ar-EG')}</strong></div></article>`;
        this.search();
        const status=document.getElementById('fully-paid-status');if(status)status.textContent=`تمت المراجعة محليًا — ${new Date().toLocaleString('ar-EG')}`;
      } catch(error){console.error('Fully paid contracts page failed',error);if(body)body.innerHTML=`<tr><td colspan="13" class="text-center text-crimson">تعذر تحميل الصفحة: ${esc(error.message||error)}</td></tr>`;}
      finally{if(seq===this._seq)this.loading=false;}
    },
    search(){
      const term=normalize(document.getElementById('fully-paid-search')?.value||'');
      this.filtered=term?this.rows.filter(row=>[row.customerName,row.phone,row.nid,row.invoiceNo,row.chassis,row.motor].some(value=>normalize(value).includes(term))):this.rows.slice();
      this.page=1;this.renderPage();
    },
    prevPage(){if(this.page>1){this.page--;this.renderPage();}},
    nextPage(){if(this.page<Math.ceil(this.filtered.length/this.pageSize)){this.page++;this.renderPage();}},
    renderPage(){
      const body=document.getElementById('fully-paid-table-body');if(!body)return;
      const total=this.filtered.length,pages=Math.max(1,Math.ceil(total/this.pageSize));this.page=Math.min(Math.max(1,this.page),pages);
      const start=(this.page-1)*this.pageSize,items=this.filtered.slice(start,start+this.pageSize);body.replaceChildren();
      if(!items.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=13;td.className='text-center text-muted';td.textContent='لا توجد عقود تقسيط مكتملة السداد ضمن النتائج الحالية.';tr.appendChild(td);body.appendChild(tr);}
      for(const row of items){
        const tr=document.createElement('tr');
        const values=[row.customerName,row.phone,row.nid,row.invoiceNo,row.saleDate,row.branch,row.product,row.chassis,row.motor,money(row.saleAmount),money(row.paidAmount),dateValue(row.lastPaidDate)];
        for(let i=0;i<values.length;i++){
          const td=document.createElement('td');
          if(i===3){
            const invoices=document.createElement('div');invoices.textContent=String(values[i]??'');
            const state=document.createElement('small');state.className='text-secondary';state.textContent='جميع عقود التقسيط مكتملة ('+row.completedContractsCount+' عقد)';
            td.append(invoices,state);
          } else td.textContent=String(values[i]??'');
          if([1,2,7,8].includes(i))td.dir='ltr';tr.appendChild(td);
        }
        const action=document.createElement('td');const btn=document.createElement('button');btn.type='button';btn.className='btn btn-secondary btn-icon-only';btn.title='عرض ملف العميل';btn.innerHTML='<i class="fa-solid fa-address-card"></i>';btn.addEventListener('click',()=>App.Customers.openCard(row.customerId));action.appendChild(btn);tr.appendChild(action);body.appendChild(tr);
      }
      const info=document.getElementById('fully-paid-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} عميل — صفحة ${this.page} من ${pages}`:'عرض 0 من 0 عميل';
      const prev=document.getElementById('fully-paid-prev'),next=document.getElementById('fully-paid-next');if(prev)prev.disabled=this.page===1;if(next)next.disabled=this.page===pages;
      const count=document.getElementById('fully-paid-count');if(count)count.textContent=`${total.toLocaleString('ar-EG')} عميل`;
    },
    exportRows(){return this.filtered.map(row=>({'اسم العميل':row.customerName,'الهاتف':row.phone,'الرقم القومي':row.nid,'رقم الفاتورة':row.invoiceNo,'تاريخ البيع':dateValue(row.saleDate),'الفرع':row.branch,'المركبة':row.product,'الموديل':row.model,'الشاسيه':row.chassis,'الموتور':row.motor,'إجمالي قيمة العقود':row.saleAmount,'إجمالي المسدد':row.paidAmount,'آخر سداد':dateValue(row.lastPaidDate),'عدد العقود المكتملة':row.completedContractsCount,'العقود المتبقية':row.remainingContractsCount,'إجمالي عقود التقسيط':row.totalInstallmentContractsCount,'عدد الأقساط':row.installmentCount}));},
    exportExcel(){const rows=this.exportRows();if(!window.XLSX){alert('مكتبة Excel غير متاحة.');return;}if(!rows.length){alert('لا توجد نتائج لتصديرها.');return;}const ws=XLSX.utils.json_to_sheet(rows);ws['!views']=[{rightToLeft:true}];const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'مكتملة السداد');XLSX.writeFile(wb,`العملاء_مكتملة_السداد_${new Date().toISOString().slice(0,10)}.xlsx`);},
    exportWord(){const rows=this.exportRows();if(!rows.length){alert('لا توجد نتائج لتصديرها.');return;}const keys=Object.keys(rows[0]);const html=`<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><style>body{font-family:Arial;direction:rtl}h1,h2{text-align:center}table{border-collapse:collapse;width:100%;font-size:9pt}th,td{border:1px solid #ccd5df;padding:5px;text-align:right}th{background:#e9eef5}</style><h1>${esc(BRANDING.name||'معرض البكري')}</h1><h2>تقرير العملاء مكتملة السداد</h2><p>التاريخ: ${new Date().toLocaleDateString('ar-EG')} — عدد العملاء: ${rows.length}</p><table><thead><tr>${keys.map(key=>`<th>${esc(key)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${keys.map(key=>`<td>${esc(row[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></html>`;const blob=new Blob(['\ufeff',html],{type:'application/msword;charset=utf-8'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`العملاء_مكتملة_السداد_${new Date().toISOString().slice(0,10)}.doc`;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);},
    async exportPdf(){const rows=this.exportRows();if(!rows.length){alert('لا توجد نتائج لتصديرها.');return;}const columns=Object.keys(rows[0]);try{await window.BakryInventoryAuditPDF.downloadTableReport({showroom:BRANDING.name||'معرض البكري',title:'العملاء مكتملة السداد',createdAt:new Date().toLocaleDateString('ar-EG'),branchFilter:'النتائج المعروضة داخل الصفحة'}, {title:'العملاء مكتملو السداد',columns,rows},`العملاء_مكتملة_السداد_${new Date().toISOString().slice(0,10)}.pdf`);}catch(error){alert('تعذر إنشاء PDF: '+(error.message||error));}}
  };
})();
