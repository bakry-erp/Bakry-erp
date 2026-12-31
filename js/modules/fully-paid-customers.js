/* Bakry ERP V9.4.21 R6.5 HF65 — customers with at least one completed installment contract. Read-only SQLite view. */
(() => {
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const numberText=value=>String(value??'').replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  const normalize=value=>numberText(value).toLocaleLowerCase('ar').replace(/[\s\-_/]+/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي');
  const money=value=>(Number(value)||0).toLocaleString('ar-EG',{maximumFractionDigits:2});
  const decrypt=value=>{try{return App.Security?.decrypt?.(value)||value||'';}catch(_){return value||'';}};
  const collectionUtils=window.BakryCollectionLedgerUtils;
  const receiptInstallmentId=tx=>collectionUtils?.receiptInstallmentId?.(tx)??Number(tx?.installmentId??tx?.installment_id);
  const dateValue=value=>{if(!value)return'—';const raw=String(value),iso=raw.match(/^(\d{4})-(\d{2})-(\d{2})/);if(iso)return iso[3]+'/'+iso[2]+'/'+iso[1];const d=new Date(raw);return Number.isNaN(d.getTime())?raw:d.toLocaleDateString('ar-EG');};
  const paidValue=inst=>Math.min(Math.max(0,Number(inst.amount)||0),Math.max(0,Number(inst.paidAmount??(inst.status==='paid'?inst.amount:0))||0));
  App.FullyPaidCustomers={
    rows:[],filtered:[],page:1,pageSize:10,activeTab:'single',loading:false,_seq:0,
    async render(force=false){
      if(this.loading&&!force)return;const seq=++this._seq;this.loading=true;
      const body=document.getElementById('fully-paid-table-body');if(body)body.innerHTML='<tr><td colspan="11" class="text-center">جارٍ مراجعة العقود والأقساط…</td></tr>';
      try{
        await MotoDB.ensureReady();
        const snapshot=await (App.PageData?.getSnapshot?.(['sales','installments','customers','units','products','transactions']) || MotoDB.getSnapshot(['sales','installments','customers','units','products','transactions']));
        if(seq!==this._seq)return;
        const {sales,installments,customers,units,products,transactions}=snapshot;
        const classifier=window.BakryCustomerInstallmentStatus;
        if(!classifier||typeof classifier.summarizeCustomers!=='function'||typeof classifier.assessContract!=='function')throw new Error('تعذر تحميل تصنيف العملاء المشترك.');
        const stats=classifier.summarizeCustomers(customers,sales,installments);
        if(!Array.isArray(stats?.customersWithCompletedContractsIds))throw new Error('تعذر احتساب العملاء أصحاب العقود المكتملة من لقطة SQLite الحالية.');
        const targetIds=new Set(stats.customersWithCompletedContractsIds.map(Number));
        const customerMap=new Map(customers.map(row=>[Number(row.id),row]));
        const unitMap=new Map(units.map(row=>[Number(row.id),row]));
        const productMap=new Map(products.map(row=>[Number(row.id),row]));
        const schedules=new Map();
        for(const row of installments){const key=Number(row.saleId);if(!schedules.has(key))schedules.set(key,[]);schedules.get(key).push(row);}
        const receiptsByInstallment=collectionUtils?.buildInstallmentReceiptIndex?collectionUtils.buildInstallmentReceiptIndex(transactions,installments,sales):new Map();
        if(!collectionUtils?.buildInstallmentReceiptIndex){
          for(const tx of transactions){if(tx.category!=='قسط شهري'||tx.type!=='قبض'||tx.reversedAt||tx.reversedByTransactionId)continue;const key=receiptInstallmentId(tx);if(!Number.isFinite(key)||key<=0)continue;if(!receiptsByInstallment.has(key))receiptsByInstallment.set(key,[]);receiptsByInstallment.get(key).push(tx);}
        }
        const contractsByCustomer=new Map([...targetIds].map(id=>[id,[]]));
        for(const sale of sales){
          if(String(sale.type||'').trim().toLowerCase()!=='installment')continue;
          const customerId=Number(sale.customerId);if(!targetIds.has(customerId)||!customerMap.has(customerId))continue;
          const schedule=(schedules.get(Number(sale.id))||[]).slice().sort((a,b)=>Number(a.installmentNumber)-Number(b.installmentNumber));
          const assessment=classifier.assessContract(sale,schedule);
          const unit=unitMap.get(Number(sale.unitId)),product=unit?productMap.get(Number(unit.productId)):null;
          let lastDate='',schedulePaid=0;
          for(const inst of schedule){
            schedulePaid+=paidValue(inst);
            if(inst.paidDate&&(!lastDate||String(inst.paidDate)>String(lastDate)))lastDate=inst.paidDate;
            for(const tx of receiptsByInstallment.get(Number(inst.id))||[])if(tx.date&&(!lastDate||String(tx.date)>String(lastDate)))lastDate=tx.date;
          }
          const total=Number(sale.salePrice)||Number(sale.totalAmount)||0,downpayment=Math.max(0,Number(sale.downpayment)||0);
          const remaining=Math.max(0,Number(assessment?.outstandingCents||0)/100),paid=Math.min(total,Math.max(0,downpayment+schedulePaid));
          const status=assessment?.fullyPaid?'مسدد بالكامل':assessment?.inconsistent?'يحتاج مراجعة':'عليه متبقي';
          const row={saleId:Number(sale.id),customerId,invoiceNo:sale.invoiceNo||String(sale.id),saleDate:sale.saleDate||'',
            branch:sale.branch||sale.invoiceBranch||'',product:product?.brand||product?.name||product?.model||'',
            model:product?.model||unit?.model||'',chassis:unit?.chassisKey||unit?.chassis||unit?.chassisNo||'',
            motor:unit?.motorKey||unit?.motor||unit?.engineNo||'',saleAmount:total,paidAmount:assessment?.fullyPaid?total:paid,
            remainingAmount:assessment?.fullyPaid?0:remaining,lastPaidDate:lastDate,installmentCount:schedule.length,
            status,fullyPaid:assessment?.fullyPaid===true,needsReview:assessment?.inconsistent===true};
          contractsByCustomer.get(customerId).push(row);
        }
        const result=[];
        for(const customerId of targetIds){
          const customer=customerMap.get(customerId),contracts=(contractsByCustomer.get(customerId)||[]).sort((a,b)=>String(a.saleDate).localeCompare(String(b.saleDate))||a.saleId-b.saleId);
          if(!customer||!contracts.some(contract=>contract.fullyPaid))continue;
          const completed=contracts.filter(contract=>contract.fullyPaid).length,remaining=contracts.length-completed,lastDates=contracts.map(contract=>contract.lastPaidDate).filter(Boolean).sort();
          result.push({customerId,customerCode:customer.code||'',customerName:customer.name||'',phone:decrypt(customer.phone),nid:decrypt(customer.nid),
            contracts,contractsCount:contracts.length,completedContractsCount:completed,remainingContractsCount:remaining,
            saleAmount:contracts.reduce((sum,row)=>sum+row.saleAmount,0),paidAmount:contracts.reduce((sum,row)=>sum+row.paidAmount,0),
            lastPaidDate:lastDates.length?lastDates[lastDates.length-1]:'',singleContract:contracts.length===1});
        }
        result.sort((a,b)=>String(a.customerName).localeCompare(String(b.customerName),'ar'));
        if(result.length!==stats.customersWithCompletedContracts)throw new Error('عدد العملاء في الكشف لا يطابق إحصائية لوحة التحكم؛ لم يتم عرض نتيجة غير متطابقة.');
        this.rows=result;this.filtered=result;this.page=1;this.updateSummary();this.renderPage();
        const status=document.getElementById('fully-paid-status');if(status)status.textContent='تم التحقق من '+result.length.toLocaleString('ar-EG')+' عميلًا فريدًا من نفس لقطة SQLite.';
      }catch(error){
        console.error('Fully paid customers render failed:',error);
        if(body)body.innerHTML='<tr><td colspan="11" class="text-center text-danger">تعذر تحميل الكشف بدقة: '+esc(error.message||error)+'</td></tr>';
        const status=document.getElementById('fully-paid-status');if(status)status.textContent='لم يتم عرض أرقام غير مؤكدة.';
      }finally{if(seq===this._seq)this.loading=false;}
    },
    updateSummary(){
      const host=document.getElementById('fully-paid-summary');if(!host)return;
      const single=this.rows.filter(row=>row.singleContract).length,multiple=this.rows.length-single;
      host.innerHTML='<div class="summary-card"><span>إجمالي العملاء لديهم عقد مكتمل</span><strong>'+this.rows.length.toLocaleString('ar-EG')+'</strong></div><div class="summary-card"><span>عميل بعقد تقسيط واحد مكتمل</span><strong>'+single.toLocaleString('ar-EG')+'</strong></div><div class="summary-card"><span>عميل بعقود متعددة وأنهى عقدًا أو أكثر</span><strong>'+multiple.toLocaleString('ar-EG')+'</strong></div>';
    },
    switchTab(tab){this.activeTab=tab==='multiple'?'multiple':'single';this.page=1;this.renderPage();},
    search(){
      const input=document.getElementById('fully-paid-search'),term=normalize(input?.value||'');
      this.filtered=!term?this.rows:this.rows.filter(row=>normalize([row.customerName,row.phone,row.nid,row.customerCode,...row.contracts.map(c=>[c.invoiceNo,c.product,c.model,c.chassis,c.motor,c.branch,c.status].join(' '))].join(' ')).includes(term));
      this.page=1;this.renderPage();
    },
    renderPage(){
      const rows=this.filtered.filter(row=>this.activeTab==='multiple'?!row.singleContract:row.singleContract),pages=Math.max(1,Math.ceil(rows.length/this.pageSize));
      this.page=Math.min(Math.max(1,this.page),pages);const start=(this.page-1)*this.pageSize,pageRows=rows.slice(start,start+this.pageSize),body=document.getElementById('fully-paid-table-body');
      if(body)body.innerHTML=pageRows.length?pageRows.map(row=>{
        const contractHtml=row.contracts.map(contract=>{
          const statusClass=contract.fullyPaid?'fully-paid-contract-done':contract.needsReview?'fully-paid-contract-review':'fully-paid-contract-open';
          const detail=[contract.product,contract.model,contract.branch].filter(Boolean).join(' — ');
          return '<div class="fully-paid-contract-state"><div><strong>فاتورة '+esc(contract.invoiceNo)+'</strong><span class="'+statusClass+'">'+esc(contract.status)+'</span></div><small>'+esc(detail||'تفاصيل المركبة غير مسجلة')+'</small><small>قيمة العقد: '+money(contract.saleAmount)+' ج.م · المسدد: '+money(contract.paidAmount)+' ج.م · المتبقي: '+money(contract.remainingAmount)+' ج.م</small></div>';
        }).join('');
        return '<tr><td><strong>'+esc(row.customerName)+'</strong><small>'+esc(row.customerCode)+'</small></td><td>'+esc(row.phone||'—')+'</td><td>'+esc(row.nid||'—')+'</td><td>'+row.contractsCount+'</td><td><span class="fully-paid-contract-done">'+row.completedContractsCount+'</span></td><td><span class="fully-paid-contract-open">'+row.remainingContractsCount+'</span></td><td class="fully-paid-contracts-cell">'+contractHtml+'</td><td>'+money(row.saleAmount)+' ج.م</td><td>'+money(row.paidAmount)+' ج.م</td><td>'+esc(dateValue(row.lastPaidDate))+'</td><td><button class="btn btn-secondary btn-sm" type="button" onclick="App.Customers.openCard('+row.customerId+')">عرض الكارت</button></td></tr>';
      }).join(''):'<tr><td colspan="11" class="text-center text-muted">لا توجد نتائج في هذا التبويب.</td></tr>';
      const count=document.getElementById('fully-paid-count');if(count)count.textContent=rows.length.toLocaleString('ar-EG')+' عميل';
      const info=document.getElementById('fully-paid-pagination-info');if(info)info.textContent='عرض '+(rows.length?start+1:0)+'–'+Math.min(start+this.pageSize,rows.length)+' من '+rows.length+' · صفحة '+this.page+' من '+pages;
      const prev=document.getElementById('fully-paid-prev'),next=document.getElementById('fully-paid-next');if(prev)prev.disabled=this.page<=1;if(next)next.disabled=this.page>=pages;
      const single=document.getElementById('fully-paid-tab-single'),multiple=document.getElementById('fully-paid-tab-multiple');
      if(single)single.setAttribute('aria-selected',this.activeTab==='single'?'true':'false');if(multiple)multiple.setAttribute('aria-selected',this.activeTab==='multiple'?'true':'false');
    },
    prevPage(){this.page=Math.max(1,this.page-1);this.renderPage();},
    nextPage(){const count=this.filtered.filter(row=>this.activeTab==='multiple'?!row.singleContract:row.singleContract).length;this.page=Math.min(Math.max(1,Math.ceil(count/this.pageSize)),this.page+1);this.renderPage();},
    exportRows(){return this.filtered.filter(row=>this.activeTab==='multiple'?!row.singleContract:row.singleContract).map(row=>[row.customerName,row.phone,row.nid,row.contractsCount,row.completedContractsCount,row.remainingContractsCount,row.contracts.map(c=>c.invoiceNo+': '+c.status+' (متبقي '+money(c.remainingAmount)+' ج.م)').join(' | '),row.saleAmount,row.paidAmount,dateValue(row.lastPaidDate)]);},
    exportExcel(){const dataRows=this.exportRows();if(!dataRows.length){alert('لا توجد بيانات في التصنيف الحالي لتصديرها.');return;}if(!window.XLSX){alert('مكتبة Excel غير متاحة.');return;}const rows=[['العميل','الهاتف','الرقم القومي','عدد العقود','عقود مكتملة','عقود غير مكتملة','تفاصيل العقود','إجمالي قيمة العقود','إجمالي المسدد','آخر سداد'],...dataRows];const sheet=XLSX.utils.aoa_to_sheet(rows),book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'العملاء المنتهية أقساطهم');XLSX.writeFile(book,'Bakry_Completed_Installment_Customers.xlsx');},
    exportWord(){
      const rows=this.exportRows();if(!rows.length){alert('لا توجد بيانات للتصدير.');return;}
      const headers=['العميل','الهاتف','الرقم القومي','عدد العقود','عقود مكتملة','عقود غير مكتملة','تفاصيل العقود','إجمالي قيمة العقود','إجمالي المسدد','آخر سداد'];
      const html='<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>العملاء المنتهية أقساطهم</title></head><body><h1>معرض البكري</h1><h2>العملاء المنتهية أقساطهم</h2><table><thead><tr>'+headers.map(key=>'<th>'+esc(key)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(value=>'<td>'+esc(value)+'</td>').join('')+'</tr>').join('')+'</tbody></table></body></html>';
      if(window.BakryDocumentExport?.downloadWord){window.BakryDocumentExport.downloadWord({html,filename:'Bakry_Completed_Installment_Customers.doc',orientation:'landscape'});return;}
      const blob=new Blob(['\ufeff',html],{type:'application/msword;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Bakry_Completed_Installment_Customers.doc';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    },
    exportPdf(){const rows=this.exportRows();if(!rows.length){alert('لا توجد بيانات للتصدير.');return;}if(window.BakryInventoryAuditPDF?.exportRows){window.BakryInventoryAuditPDF.exportRows({title:'العملاء المنتهية أقساطهم',headers:['العميل','الهاتف','الرقم القومي','عدد العقود','المكتملة','غير المكتملة','تفاصيل العقود','إجمالي العقود','المسدد','آخر سداد'],rows,filename:'Bakry_Completed_Installment_Customers.pdf'});return;}window.print();}
  };
  document.addEventListener('DOMContentLoaded',()=>{const page=document.getElementById('fully-paid-customers-page');if(page&&page.classList.contains('active'))App.FullyPaidCustomers.render();});
})();
