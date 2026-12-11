/* Bakry ERP — Legal cases page. Independent SQLite module; EXE surface only. */
(() => {
  'use strict';
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const norm = value => String(value ?? '').replace(/[\s\-]/g, '').trim();
  const decrypt = value => window.App?.Security?.decrypt?.(value) ?? String(value ?? '');
  const CASE_STORE = 'cases_records';
  const PAGE_SIZE = 30;

  const Cases = {
    _rows: [], _filtered: [], _page: 1, _editingId: null, _imageFileName: '', _imageFolderPath: '', _candidateRows: [], _candidateSources: null, _candidateSourcesPromise: null, _candidateSearchSequence: 0, _loaded: false, _loading: false,
    async render(force = false) {
      if (this._loading) return;
      if (!this._loaded || force) await this.load();
      this.search();
    },
    async load() {
      this._loading = true;
      const body = document.getElementById('cases-table-body');
      if (body) body.innerHTML = '<tr><td colspan="7" class="text-center text-muted">جارٍ تحميل القضايا…</td></tr>';
      try {
        await MotoDB.ensureReady();
        this._rows = await MotoDB.getAll(CASE_STORE);
        this._rows.sort((a,b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || Number(b.id)-Number(a.id));
        this._loaded = true;
      } finally { this._loading = false; }
    },
    search() {
      const term = String(document.getElementById('cases-search')?.value || '').trim().toLocaleLowerCase('ar');
      this._filtered = term ? this._rows.filter(row => [row.personName,row.nationalId,row.caseNumber,row.partyType].some(value => String(value || '').toLocaleLowerCase('ar').includes(term))) : this._rows.slice();
      this._page = 1; this.renderPage();
    },
    renderPage() {
      const body = document.getElementById('cases-table-body'); if (!body) return;
      const total = this._filtered.length; const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      this._page = Math.min(Math.max(1,this._page),pages);
      const rows = this._filtered.slice((this._page-1)*PAGE_SIZE, this._page*PAGE_SIZE);
      body.replaceChildren();
      if (!rows.length) {
        const tr=document.createElement('tr'); const td=document.createElement('td'); td.colSpan=7; td.className='text-center text-muted'; td.style.padding='30px'; td.textContent='لا توجد قضايا مسجلة مطابقة للبحث.'; tr.appendChild(td); body.appendChild(tr);
      }
      const fragment=document.createDocumentFragment();
      for (const row of rows) {
        const tr=document.createElement('tr');
        const values=[row.personName,row.nationalId,row.partyType==='guarantor'?'ضامن':'عميل',row.caseNumber,row.linkedLabel || 'مرتبط بالسجل الأصلي'];
        values.forEach((value,index)=>{const td=document.createElement('td');td.textContent=String(value ?? '—');if(index===2){const tag=document.createElement('span');tag.className='cases-person-tag';tag.textContent=td.textContent;td.textContent='';td.appendChild(tag);}tr.appendChild(td);});
        const imageTd=document.createElement('td');
        if (row.imageFileName) { const button=document.createElement('button');button.type='button';button.className='btn btn-secondary btn-sm';button.textContent='معاينة المحضر';button.addEventListener('click',()=>this.preview(row));imageTd.appendChild(button); }
        else imageTd.textContent='لا توجد صورة';
        tr.appendChild(imageTd);
        const actions=document.createElement('td'); actions.className='cases-image-actions';
        const edit=document.createElement('button');edit.type='button';edit.className='btn btn-secondary btn-sm';edit.textContent='تعديل';edit.addEventListener('click',()=>this.edit(row.id));
        const remove=document.createElement('button');remove.type='button';remove.className='btn btn-danger btn-sm';remove.textContent='حذف';remove.addEventListener('click',()=>this.remove(row.id));
        actions.append(edit,remove);tr.appendChild(actions);fragment.appendChild(tr);
      }
      body.appendChild(fragment);
      const count=document.getElementById('cases-count');if(count)count.textContent=`${total} قضية`;
      const pageInfo=document.getElementById('cases-page-info');if(pageInfo)pageInfo.textContent=`صفحة ${this._page} من ${pages}`;
      const prev=document.getElementById('cases-prev'),next=document.getElementById('cases-next');if(prev)prev.disabled=this._page<=1;if(next)next.disabled=this._page>=pages;
    },
    prevPage(){if(this._page>1){this._page--;this.renderPage();}},
    nextPage(){if(this._page<Math.ceil(this._filtered.length/PAGE_SIZE)){this._page++;this.renderPage();}},
    openAdd(){this._editingId=null;this._imageFileName='';this._candidateRows=[];this.resetForm();document.getElementById('cases-modal-title').textContent='إضافة قضية جديدة';document.getElementById('cases-modal').classList.remove('hidden');},
    async _getCandidateSources(){
      if(this._candidateSources)return this._candidateSources;
      if(!this._candidateSourcesPromise){
        this._candidateSourcesPromise=Promise.all([MotoDB.getAll('customers'),MotoDB.getAll('sales')])
          .then(([customers,sales])=>this._candidateSources={customers,sales})
          .finally(()=>{this._candidateSourcesPromise=null;});
      }
      return this._candidateSourcesPromise;
    },
    closeModal(){document.getElementById('cases-modal')?.classList.add('hidden');},
    resetForm(){
      const form=document.getElementById('cases-form');form?.reset();
      const id=document.getElementById('cases-id');if(id)id.value='';
      const image=document.getElementById('cases-image-status');if(image)image.textContent='لم يتم اختيار صورة محضر.';
      const candidates=document.getElementById('cases-link-candidate');if(candidates){candidates.innerHTML='<option value="">ابحث عن الشخص بالرقم القومي أولًا</option>';candidates.disabled=true;}
      this._imageFileName='';
      this._imageFolderPath='';
    },
    async findCandidates(){
      const sequence=++this._candidateSearchSequence;
      const type=document.getElementById('cases-party-type').value;
      const name=document.getElementById('cases-person-name').value.trim();
      const nid=norm(document.getElementById('cases-national-id').value);
      const select=document.getElementById('cases-link-candidate');
      select.replaceChildren(); select.disabled=true; this._candidateRows=[];
      if(nid.length<8){select.add(new Option('اكتب الرقم القومي أولًا',''));return;}
      select.add(new Option('جارٍ البحث في السجلات المحلية…',''));
      const {customers,sales}=await this._getCandidateSources();
      if(sequence!==this._candidateSearchSequence)return;
      select.replaceChildren();
      const option=(label,value)=>select.add(new Option(label,value));
      if(type==='customer'){
        const matches=customers.filter(row=>norm(decrypt(row.nid))===nid);
        this._candidateRows=matches.map(row=>({kind:'customer',customer:row}));
        option(matches.length?'اختر سجل العميل':'لا يوجد عميل بهذا الرقم القومي','');
        matches.forEach((row,index)=>option(`${row.name || 'عميل'} — كود ${row.code || row.id}`,String(index)));
      } else {
        const customerMap=new Map(customers.map(row=>[Number(row.id),row]));
        for(const sale of sales){for(const slot of [1,2,3]){
          const gName=String(sale[`g${slot}_name`]||'').trim();
          if(norm(decrypt(sale[`g${slot}_nid`]))!==nid)continue;
          this._candidateRows.push({kind:'guarantor',sale,slot,gName,customer:customerMap.get(Number(sale.customerId))});
        }}
        option(this._candidateRows.length?'اختر الضامن المرتبط بالفاتورة':'لا يوجد ضامن بهذا الرقم القومي','');
        this._candidateRows.forEach((row,index)=>option(`${row.gName || 'ضامن'} — فاتورة ${row.sale.invoiceNo || row.sale.id} — العميل ${row.customer?.name || 'غير معروف'} — ضامن ${row.slot}`,String(index)));
      }
      select.disabled=this._candidateRows.length===0;
      if(name && this._candidateRows.length===1) select.value='0';
    },
    selectedLink(){
      const value=document.getElementById('cases-link-candidate')?.value;
      if(value===''||value==null)return null;
      const row=this._candidateRows[Number(value)];return row||null;
    },
    async chooseImage(mode){
      const name=document.getElementById('cases-person-name').value.trim();
      const number=document.getElementById('cases-number').value.trim();
      if(!name||!number){alert('اكتب اسم الشخص ورقم القضية قبل إضافة صورة المحضر.');return;}
      const status=document.getElementById('cases-image-status');
      status.textContent=mode==='scan'?'جارٍ فتح الاسكانر…':'اختر صورة المحضر…';
      try{
        const result=mode==='scan' ? await window.BakryDesktopBridge.scanCaseImage(name,number) : await window.BakryDesktopBridge.importCaseImage(name,number);
        if(result?.stored){this._imageFileName=result.filename;this._imageFolderPath=result.folderPath||'';status.textContent=`تم حفظ الصورة: ${result.filename}`;}
        else status.textContent='لم يتم اختيار صورة.';
      }catch(error){status.textContent='تعذر إضافة الصورة.';alert(error?.message||error);}
    },
    async chooseCaseImageFolder(){
      try{
        const result=await window.BakryDesktopBridge.chooseCaseImageFolder();
        if(result?.selected){
          const status=document.getElementById('cases-folder-status');
          if(status)status.textContent=`مجلد صور القضايا الحالي: ${result.path}`;
          App.showDesktopToast?.('تم حفظ مجلد صور القضايا',result.path,{kind:'success'});
        }
      }catch(error){alert('تعذر اختيار مجلد صور القضايا: '+(error?.message||error));}
    },
    async loadCaseImageFolderStatus(){
      try{const result=await window.BakryDesktopBridge.getCaseImageFolderStatus();const status=document.getElementById('cases-folder-status');if(status)status.textContent=`مجلد صور القضايا: ${result.path||result.defaultPath||'غير محدد'}`;}catch(_){/* Browser fallback intentionally has no native folder dialog. */}
    },
    async save(event){
      event.preventDefault();
      const personName=document.getElementById('cases-person-name').value.trim();
      const nationalId=document.getElementById('cases-national-id').value.trim();
      const partyType=document.getElementById('cases-party-type').value;
      const caseNumber=document.getElementById('cases-number').value.trim();
      if(!personName||!nationalId||!caseNumber){alert('أكمل الاسم والرقم القومي ورقم القضية.');return;}
      const link=this.selectedLink();
      if(!link){alert(partyType==='customer'?'اختَر سجل العميل الموجود في قاعدة البيانات لربط القضية به.':'اختَر الضامن الموجود في إحدى الفواتير لربط القضية به.');return;}
      const payload={
        personName,nationalId,partyType,caseNumber,imageFileName:this._imageFileName || null,imageFolderPath:this._imageFolderPath || null,
        linkedCustomerId:partyType==='customer'?Number(link.customer.id):Number(link.sale.customerId||0)||null,
        linkedSaleId:partyType==='guarantor'?Number(link.sale.id):null,
        guarantorSlot:partyType==='guarantor'?Number(link.slot):null,
        linkedPersonId:partyType==='customer'?Number(link.customer.id):Number(link.sale.customerId||0)||null,
        linkedLabel:partyType==='customer'?`عميل — كود ${link.customer.code||link.customer.id}`:`ضامن ${link.slot} — فاتورة ${link.sale.invoiceNo||link.sale.id}`,
        updatedAt:new Date().toISOString()
      };
      const submit=document.getElementById('cases-save');submit.disabled=true;const previous=submit.textContent;submit.textContent='جارٍ الحفظ…';
      try{
        if(this._editingId){const old=await MotoDB.getById(CASE_STORE,this._editingId);await MotoDB.update(CASE_STORE,{...old,...payload,id:this._editingId});}
        else await MotoDB.add(CASE_STORE,{...payload,createdAt:new Date().toISOString()});
        this.closeModal();await this.load();this.search();App.showDesktopToast?.('تم حفظ القضية',personName,{kind:'success'});
      }catch(error){alert('تعذر حفظ القضية: '+(error?.message||error));}
      finally{submit.disabled=false;submit.textContent=previous;}
    },
    async edit(id){
      const row=await MotoDB.getById(CASE_STORE,id);if(!row)return;
      this._editingId=Number(id);this._imageFileName=row.imageFileName||'';this._imageFolderPath=row.imageFolderPath||'';this._candidateRows=[];
      this.resetForm();this._editingId=Number(id);this._imageFileName=row.imageFileName||'';this._imageFolderPath=row.imageFolderPath||'';
      document.getElementById('cases-person-name').value=row.personName||'';
      document.getElementById('cases-national-id').value=row.nationalId||'';
      document.getElementById('cases-party-type').value=row.partyType||'customer';
      document.getElementById('cases-number').value=row.caseNumber||'';
      document.getElementById('cases-image-status').textContent=row.imageFileName?`الصورة الحالية: ${row.imageFileName}`:'لا توجد صورة محفوظة.';
      document.getElementById('cases-modal-title').textContent='تعديل بيانات القضية';
      document.getElementById('cases-modal').classList.remove('hidden');
      await this.findCandidates();
      // Restore the existing relationship without forcing the user to create a duplicate person.
      const index=this._candidateRows.findIndex(item=>row.partyType==='customer'?Number(item.customer?.id)===Number(row.linkedCustomerId):Number(item.sale?.id)===Number(row.linkedSaleId)&&Number(item.slot)===Number(row.guarantorSlot));
      if(index>=0)document.getElementById('cases-link-candidate').value=String(index);
    },
    async remove(id){
      const row=await MotoDB.getById(CASE_STORE,id);if(!row)return;
      if(!await (window.BakryDialogs?.confirm?.('حذف سجل القضية فقط؟ ستظل بيانات العميل/الضامن وصورة المحضر محفوظة.') ?? Promise.resolve(confirm('حذف سجل القضية فقط؟'))))return;
      try{await MotoDB.delete(CASE_STORE,Number(id));await this.load();this.search();App.showDesktopToast?.('تم حذف سجل القضية',row.personName,{kind:'success'});}
      catch(error){alert('تعذر حذف القضية: '+(error?.message||error));}
    },
    async preview(row){
      if(!row?.imageFileName){alert('لا توجد صورة محضر لهذه القضية.');return;}
      try{
        const image=await window.BakryDesktopBridge.readCaseImage(row.imageFileName,row.imageFolderPath||'');
        const modal=document.getElementById('cases-preview-modal');
        const img=document.getElementById('cases-image-preview');
        img.src=`data:${image.mimeType};base64,${image.contentBase64}`;
        img.alt=`صورة محضر ${row.personName}`;
        document.getElementById('cases-preview-title').textContent=`محضر ${row.personName} — قضية ${row.caseNumber}`;
        modal.classList.remove('hidden');
      }catch(error){alert(error?.message||'تعذر فتح صورة المحضر.');}
    },
    closePreview(){const modal=document.getElementById('cases-preview-modal');modal?.classList.add('hidden');const img=document.getElementById('cases-image-preview');if(img)img.removeAttribute('src');}
  };
  window.App.Cases=Cases;
  if(window.BakrySQLitePageBindings?.registerPage){
    try{window.BakrySQLitePageBindings.registerPage({key:'cases',title:'القضايا',pageId:'cases-page',component:'Cases',modules:['cases']});}
    catch(error){if(!/مسجلة بالفعل/.test(String(error?.message||'')))console.error('Cases SQLite page registration failed:',error);}
  }
  window.addEventListener('bakry:sqlite-change',event=>{const stores=event?.detail?.stores||[];if(stores.includes('customers')||stores.includes('sales'))Cases._candidateSources=null;if(stores.includes(CASE_STORE)){Cases._loaded=false;if(document.getElementById('cases-page')?.classList.contains('active'))Cases.render();}});
  document.addEventListener('DOMContentLoaded',()=>Cases.loadCaseImageFolderStatus());
  if(document.readyState!=='loading')setTimeout(()=>Cases.loadCaseImageFolderStatus(),0);
  document.addEventListener('input',event=>{if(event.target?.id==='cases-national-id')clearTimeout(Cases._candidateTimer),Cases._candidateTimer=setTimeout(()=>Cases.findCandidates().catch(error=>console.warn(error)),220);});
  document.addEventListener('change',event=>{if(event.target?.id==='cases-party-type')Cases.findCandidates().catch(error=>console.warn(error));});
})();
