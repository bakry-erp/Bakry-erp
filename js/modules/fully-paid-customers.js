/* Bakry ERP V9.4.17 — fully paid installment contracts. Derived read-only page. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const numberText = value => String(value ?? '').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  const normalize = value => numberText(value).toLocaleLowerCase('ar').replace(/[\s\-_/]+/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي');
  const money = value => (Number(value) || 0).toLocaleString('ar-EG', {maximumFractionDigits:2});
  const decrypt = value => { try { return App.Security?.decrypt?.(value) || value || ''; } catch (_) { return value || ''; } };
  const dateValue = value => { if (!value) return ''; const raw=String(value); const iso=raw.match(/^(\d{4})-(\d{2})-(\d{2})/); if(iso)return `${iso[3]}/${iso[2]}/${iso[1]}`; const d=new Date(raw); return Number.isNaN(d.getTime())?raw:d.toLocaleDateString('ar-EG'); };
  const cents = value => Math.round((Number(value) || 0) * 100);
  App.FullyPaidCustomers = {
    rows: [], filtered: [], page: 1, pageSize: 40, loading: false, _seq: 0,
    async render(force=false) {
      const seq=++this._seq; if(this.loading&&!force)return; this.loading=true;
      const body=document.getElementById('fully-paid-table-body');
      if(body) body.innerHTML='<tr><td colspan="13" class="text-center">جارٍ مراجعة العقود والأقساط…</td></tr>';
      try {
        await MotoDB.ensureReady();
        const [sales, installments, customers, units, products, transactions] = await Promise.all([
          MotoDB.getAll('sales'), MotoDB.getAll('installments'), MotoDB.getAll('customers'),
          MotoDB.getAll('units'), MotoDB.getAll('products'), MotoDB.getAll('transactions')
        ]);
        if(seq!==this._seq)return;
        const custMap=new Map(customers.map(row=>[Number(row.id),row]));
        const unitMap=new Map(units.map(row=>[Number(row.id),row]));
        const productMap=new Map(products.map(row=>[Number(row.id),row]));
        const schedules=new Map();
        for(const row of installments){const key=Number(row.saleId);if(!schedules.has(key))schedules.set(key,[]);schedules.get(key).push(row);}
        const receiptsByInstallment=new Map();
        for(const tx of transactions){
          if(tx.category!=='قسط شهري'||tx.type!=='قبض'||tx.reversedAt||tx.reversedByTransactionId)continue;
          const key=Number(tx.refId);if(!Number.isFinite(key)||key<=0)continue;
          if(!receiptsByInstallment.has(key))receiptsByInstallment.set(key,[]);receiptsByInstallment.get(key).push(tx);
        }
        const result=[]; let inconsistent=0;
        for(const sale of sales){
          if(sale.type!=='installment')continue;
          const schedule=(schedules.get(Number(sale.id))||[]).slice().sort((a,b)=>Number(a.installmentNumber)-Number(b.installmentNumber));
          if(!schedule.length)continue;
          let outstandingCents=0, paidCents=0, scheduleTotalCents=0, allPaid=true, lastDate='';
          for(const inst of schedule){
            const amountCents=Math.max(0,cents(inst.amount));
            let paidAmountCents=inst.paidAmount==null?(inst.status==='paid'?amountCents:0):Math.max(0,cents(inst.paidAmount));
            paidAmountCents=Math.min(amountCents,paidAmountCents);
            const remaining=Math.max(0,amountCents-paidAmountCents);
            scheduleTotalCents+=amountCents; outstandingCents+=remaining; paidCents+=paidAmountCents;
            if(remaining>1 || inst.status!=='paid') allPaid=false;
            const receipts=receiptsByInstallment.get(Number(inst.id))||[];
            for(const tx of receipts){if(tx.date && (!lastDate || String(tx.date)>String(lastDate)))lastDate=tx.date;}
            if(inst.paidDate && (!lastDate || String(inst.paidDate)>String(lastDate)))lastDate=inst.paidDate;
          }
          if(!allPaid || outstandingCents>1)continue;
          const expectedScheduleCents=Math.max(0,cents(sale.salePrice ?? sale.totalAmount ?? 0)-cents(sale.downpayment||0));
          if(expectedScheduleCents>0 && Math.abs(scheduleTotalCents-expectedScheduleCents)>1){inconsistent++;continue;}
          const storedRemaining=Math.max(0,cents(sale.remainingAmount||0));
          if(storedRemaining>1){inconsistent++;continue;}
          const customer=custMap.get(Number(sale.customerId)); if(!customer)continue;
          const unit=unitMap.get(Number(sale.unitId));
          const product=unit?productMap.get(Number(unit.productId)):null;
          const customerName=customer.name||'';
          const unitChassis=unit?.chassisKey||unit?.chassis||unit?.chassisNo||'';
          const unitMotor=unit?.motorKey||unit?.motor||unit?.engineNo||'';
          result.push({saleId:Number(sale.id),customerId:Number(customer.id),customerCode:customer.code||'',customerName,
            phone:decrypt(customer.phone),nid:decrypt(customer.nid),invoiceNo:sale.invoiceNo||'',saleDate:sale.saleDate||'',
            branch:sale.branch||sale.invoiceBranch||'',product:product?.brand||product?.name||'',model:product?.model||unit?.model||'',
            chassis:unitChassis,motor:unitMotor,saleAmount:Number(sale.salePrice)||Number(sale.totalAmount)||0,
            downpayment:Number(sale.downpayment)||0,paidAmount:Number(sale.salePrice)||Number(sale.totalAmount)||0,
            lastPaidDate:lastDate,installmentCount:schedule.length});
        }
        this.rows=result.sort((a,b)=>String(b.lastPaidDate).localeCompare(String(a.lastPaidDate)));
        this.search();
        const summary=document.getElementById('fully-paid-summary');
        if(summary)summary.innerHTML=`<article class="inventory-audit-stat"><div><small>العقود المكتملة السداد</small><strong>${this.rows.length.toLocaleString('ar-EG')}</strong></div></article><article class="inventory-audit-stat"><div><small>إجمالي قيمة العقود المكتملة</small><strong>${money(this.rows.reduce((sum,row)=>sum+row.saleAmount,0))} ج.م</strong></div></article><article class="inventory-audit-stat"><div><small>عقود تحتاج مراجعة تطابق الرصيد</small><strong>${inconsistent.toLocaleString('ar-EG')}</strong></div></article>`;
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
      if(!items.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=13;td.className='text-center text-muted';td.textContent='لا توجد عقود مكتملة السداد مطابقة للبحث.';tr.appendChild(td);body.appendChild(tr);}
      for(const row of items){
        const tr=document.createElement('tr');
        const values=[row.customerName,row.phone,row.nid,row.invoiceNo,row.saleDate,row.branch,row.product,row.chassis,row.motor,money(row.saleAmount),money(row.paidAmount),dateValue(row.lastPaidDate)];
        for(let i=0;i<values.length;i++){const td=document.createElement('td');td.textContent=String(values[i]??'');if([1,2,7,8].includes(i))td.dir='ltr';tr.appendChild(td);}
        const action=document.createElement('td');const btn=document.createElement('button');btn.type='button';btn.className='btn btn-secondary btn-icon-only';btn.title='عرض ملف العميل';btn.innerHTML='<i class="fa-solid fa-address-card"></i>';btn.addEventListener('click',()=>App.Customers.openCard(row.customerId));action.appendChild(btn);tr.appendChild(action);body.appendChild(tr);
      }
      const info=document.getElementById('fully-paid-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} عقد — صفحة ${this.page} من ${pages}`:'عرض 0 من 0 عقد';
      const prev=document.getElementById('fully-paid-prev'),next=document.getElementById('fully-paid-next');if(prev)prev.disabled=this.page===1;if(next)next.disabled=this.page===pages;
      const count=document.getElementById('fully-paid-count');if(count)count.textContent=`${total.toLocaleString('ar-EG')} عقد`;
    },
    exportRows(){return this.filtered.map(row=>({'اسم العميل':row.customerName,'الهاتف':row.phone,'الرقم القومي':row.nid,'رقم الفاتورة':row.invoiceNo,'تاريخ البيع':dateValue(row.saleDate),'الفرع':row.branch,'المركبة':row.product,'الموديل':row.model,'الشاسيه':row.chassis,'الموتور':row.motor,'قيمة العقد':row.saleAmount,'إجمالي المسدد':row.paidAmount,'آخر سداد':dateValue(row.lastPaidDate),'عدد الأقساط':row.installmentCount}));},
    exportExcel(){const rows=this.exportRows();if(!window.XLSX){alert('مكتبة Excel غير متاحة.');return;}if(!rows.length){alert('لا توجد نتائج لتصديرها.');return;}const ws=XLSX.utils.json_to_sheet(rows);ws['!views']=[{rightToLeft:true}];const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'مكتملة السداد');XLSX.writeFile(wb,`العملاء_مكتملة_السداد_${new Date().toISOString().slice(0,10)}.xlsx`);},
    exportWord(){const rows=this.exportRows();if(!rows.length){alert('لا توجد نتائج لتصديرها.');return;}const keys=Object.keys(rows[0]);const html=`<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><style>body{font-family:Arial;direction:rtl}h1,h2{text-align:center}table{border-collapse:collapse;width:100%;font-size:9pt}th,td{border:1px solid #ccd5df;padding:5px;text-align:right}th{background:#e9eef5}</style><h1>${esc(BRANDING.name||'معرض البكري')}</h1><h2>تقرير العقود مكتملة السداد</h2><p>التاريخ: ${new Date().toLocaleDateString('ar-EG')} — عدد العقود: ${rows.length}</p><table><thead><tr>${keys.map(key=>`<th>${esc(key)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${keys.map(key=>`<td>${esc(row[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></html>`;const blob=new Blob(['\ufeff',html],{type:'application/msword;charset=utf-8'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`العملاء_مكتملة_السداد_${new Date().toISOString().slice(0,10)}.doc`;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);},
    async exportPdf(){const rows=this.exportRows();if(!rows.length){alert('لا توجد نتائج لتصديرها.');return;}const columns=Object.keys(rows[0]);try{await window.BakryInventoryAuditPDF.downloadTableReport({showroom:BRANDING.name||'معرض البكري',title:'العملاء مكتملة السداد',createdAt:new Date().toLocaleDateString('ar-EG'),branchFilter:'النتائج المعروضة داخل الصفحة'}, {title:'عقود مكتملة السداد',columns,rows},`العملاء_مكتملة_السداد_${new Date().toISOString().slice(0,10)}.pdf`);}catch(error){alert('تعذر إنشاء PDF: '+(error.message||error));}}
  };
})();
