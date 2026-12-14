/* Bakry ERP — Legal cases page. Independent SQLite module; EXE surface only. */
(() => {
  'use strict';
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const norm = value => String(value ?? '').replace(/[\s\-]/g, '').trim();
  const decrypt = value => window.App?.Security?.decrypt?.(value) ?? String(value ?? '');
  const CASE_STORE = 'cases_records';
  const PAGE_SIZE = 30;

  const Cases = {
    _rows: [], _filtered: [], _page: 1, _editingId: null, _imageFileName: '', _imageFolderPath: '',
    _existingImageFileNames: [], _existingImageDocuments: [], _pendingScans: [], _scannerSources: [], _loaded: false, _loading: false,
    _candidateRows: [], _candidateSources: null, _candidateSourcesPromise: null, _candidateSearchSequence: 0,
    _scannerOutputFormat: (localStorage.getItem('bakry.caseScanner.outputFormat') === 'pdf' ? 'pdf' : 'image'),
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
        if (row.imageFileName || row.imageFileNames?.length) { const button=document.createElement('button');button.type='button';button.className='btn btn-secondary btn-sm';button.textContent=`معاينة المستندات (${row.imageDocuments?.length||row.imageFileNames?.length||1})`;button.addEventListener('click',()=>this.preview(row));imageTd.appendChild(button); }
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
    openAdd(){
      this._discardPendingScans();
      this._editingId=null;this._imageFileName='';this._imageFolderPath='';this._existingImageFileNames=[];this._existingImageDocuments=[];this._candidateRows=[];
      this.resetForm();
      document.getElementById('cases-modal-title').textContent='إضافة قضية جديدة';
      document.getElementById('cases-modal').classList.remove('hidden');
      this._syncPendingStatus();
    },
    async _getCandidateSources(){
      if(this._candidateSources)return this._candidateSources;
      if(!this._candidateSourcesPromise){
        this._candidateSourcesPromise=Promise.all([MotoDB.getAll('customers'),MotoDB.getAll('sales')])
          .then(([customers,sales])=>this._candidateSources={customers,sales})
          .finally(()=>{this._candidateSourcesPromise=null;});
      }
      return this._candidateSourcesPromise;
    },
    closeModal(discardPending=true){
      document.getElementById('cases-modal')?.classList.add('hidden');
      this.closeScanner();
      if(discardPending)this._discardPendingScans();
    },
    resetForm(){
      const form=document.getElementById('cases-form');form?.reset();
      const id=document.getElementById('cases-id');if(id)id.value='';
      const image=document.getElementById('cases-image-status');if(image)image.textContent='لم يتم اختيار صورة محضر.';
      const candidates=document.getElementById('cases-link-candidate');if(candidates){candidates.innerHTML='<option value="">ابحث عن الشخص بالرقم القومي أولًا</option>';candidates.disabled=true;}
      this._imageFileName='';
      this._imageFolderPath='';
      this._existingImageFileNames=[];
      this._pendingScans=[];
      this._syncPendingStatus();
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
      // Scanning and importing are handled by the same dedicated Bakry scanner workspace.
      await this.openScanner(mode === 'file' ? 'import' : 'scan');
    },
    async openScanner(startMode='scan'){
      const page=document.getElementById('cases-scanner-page');
      if(!page){alert('صفحة المسح الضوئي غير محملة في هذه النسخة.');return;}
      page.classList.remove('hidden');
      document.body.classList.add('cases-scanner-open');
      const format=document.getElementById('cases-scanner-format');
      if(format)format.value=this._scannerOutputFormat;
      this.setScannerOutputFormat(this._scannerOutputFormat);
      const status=document.getElementById('cases-scanner-status');
      if(status)status.textContent='جارٍ اكتشاف أجهزة السكانر المتصلة…';
      try{
        const result=await window.BakryDesktopBridge.getCaseScannerSources();
        this._scannerSources=Array.isArray(result?.sources)?result.sources:[];
        const select=document.getElementById('cases-scanner-device');
        if(select){
          select.replaceChildren(new Option(this._scannerSources.length?'اختر جهاز السكانر':'لم يتم اكتشاف أجهزة WIA',''));
          this._scannerSources.forEach(source=>select.add(new Option(source.name||'جهاز سكانر',source.id)));
          if(this._scannerSources.length)select.value=this._scannerSources[0].id;
        }
        if(status)status.textContent=this._scannerSources.length
          ? `تم اكتشاف ${this._scannerSources.length} جهاز. اختر الجهاز وابدأ المسح.`
          : 'لم يتم اكتشاف جهاز WIA. تأكد من توصيل السكانر وتثبيت تعريفه.';
        this._refreshScannerCapabilities();
      }catch(error){
        this._scannerSources=[];
        if(status)status.textContent='تعذر اكتشاف أجهزة السكانر. يمكنك إعادة المحاولة أو إضافة صور من ملفات الجهاز.';
      }
      this.renderScannerPages();
      if(startMode==='import')this.importScannerFiles();
    },
    closeScanner(){
      document.getElementById('cases-scanner-page')?.classList.add('hidden');
      document.body.classList.remove('cases-scanner-open');
      this._syncPendingStatus();
    },
    retryScannerDiscovery(){
      this.openScanner('scan');
    },
    _refreshScannerCapabilities(){
      const source=this._scannerSources.find(item=>item.id===document.getElementById('cases-scanner-device')?.value);
      const adf=document.getElementById('cases-scanner-adf');
      const duplex=document.getElementById('cases-scanner-duplex');
      if(adf){adf.disabled=!source?.supportsADF;if(adf.disabled)adf.checked=false;}
      if(duplex){duplex.disabled=!source?.supportsDuplex || !adf?.checked;if(duplex.disabled)duplex.checked=false;}
      const hint=document.getElementById('cases-scanner-capabilities');
      if(hint)hint.textContent=source
        ? `ADF: ${source.supportsADF?'مدعوم':'غير متاح'} — Duplex: ${source.supportsDuplex?'مدعوم':'غير متاح'}`
        : 'تظهر إمكانيات ADF وDuplex حسب تعريف السكانر.';
    },
    setScannerOutputFormat(value){
      this._scannerOutputFormat=value==='pdf'?'pdf':'image';
      try{localStorage.setItem('bakry.caseScanner.outputFormat',this._scannerOutputFormat);}catch(_){}
      const format=document.getElementById('cases-scanner-format');if(format)format.value=this._scannerOutputFormat;
      const note=document.getElementById('cases-scanner-format-note');
      if(note)note.textContent=this._scannerOutputFormat==='pdf'
        ? 'سيتم جمع كل الصفحات في ملف PDF واحد عند حفظ القضية.'
        : 'سيتم حفظ كل صفحة كصورة مستقلة عند حفظ القضية.';
    },
    async scanPage(){
      const status=document.getElementById('cases-scanner-status');
      const button=document.getElementById('cases-scanner-scan');
      const scannerId=document.getElementById('cases-scanner-device')?.value||'';
      if(!scannerId && this._scannerSources.length){if(status)status.textContent='اختر جهاز السكانر أولًا.';return;}
      if(!window.BakryDesktopBridge?.stageScanCaseImage){alert('المسح الضوئي متاح من نسخة Windows EXE فقط.');return;}
      const options={
        adf:!!document.getElementById('cases-scanner-adf')?.checked,
        duplex:!!document.getElementById('cases-scanner-duplex')?.checked,
        resolution:Number(document.getElementById('cases-scanner-resolution')?.value||200),
        pixelType:document.getElementById('cases-scanner-color')?.value||'color'
      };
      if(button)button.disabled=true;
      if(status)status.textContent='جارٍ المسح الضوئي… لا تفصل الجهاز.';
      try{
        const result=await window.BakryDesktopBridge.stageScanCaseImage(scannerId,options);
        if(result?.cancelled){if(status)status.textContent='تم إلغاء عملية المسح.';return;}
        const scannedItems=Array.isArray(result?.items)?result.items:(result?.item?[result.item]:[]);
        if(!result?.staged||!scannedItems.length)throw new Error('لم يتم استلام صورة من جهاز السكانر.');
        for(const item of scannedItems)await this._addPendingScannerItem(item);
        if(status)status.textContent=`تم مسح ${scannedItems.length} صفحة بنجاح. إجمالي الصفحات: ${this._pendingScans.length}.`;
      }catch(error){
        if(status)status.textContent='تعذر إتمام المسح الضوئي.';
        alert(error?.message||error);
      }finally{if(button)button.disabled=false;}
    },
    async importScannerFiles(){
      const status=document.getElementById('cases-scanner-status');
      try{
        const result=await window.BakryDesktopBridge.stageImportCaseImages();
        if(result?.cancelled)return;
        for(const item of (result?.items||[]))await this._addPendingScannerItem(item);
        if(status)status.textContent=`تمت إضافة الملفات. إجمالي الصفحات: ${this._pendingScans.length}.`;
      }catch(error){if(status)status.textContent='تعذر إضافة الملفات.';alert(error?.message||error);}
    },
    async _addPendingScannerItem(item){
      if(!item?.pendingId)throw new Error('ملف المسح المؤقت غير صالح.');
      const image=await window.BakryDesktopBridge.readPendingCaseImage(item.pendingId);
      this._pendingScans.push({...item,previewUrl:`data:${image.mimeType};base64,${image.contentBase64}`});
      this.renderScannerPages();
      this._syncPendingStatus();
    },
    renderScannerPages(){
      const grid=document.getElementById('cases-scanner-pages');
      const count=document.getElementById('cases-scanner-page-count');
      if(count)count.textContent=`${this._pendingScans.length} صفحة`;
      if(!grid)return;
      grid.replaceChildren();
      if(!this._pendingScans.length){
        const empty=document.createElement('div');empty.className='cases-scanner-empty';
        empty.innerHTML='<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="12" y="8" width="40" height="48" rx="5"/><path d="M22 22h20M22 30h20M22 38h13"/></svg><strong>لم تتم إضافة صفحات بعد</strong><span>ضع المستند في السكانر ثم اضغط «مسح ضوئي».</span>';
        grid.appendChild(empty);return;
      }
      this._pendingScans.forEach((item,index)=>{
        const card=document.createElement('article');card.className='cases-scanner-thumb';
        const image=document.createElement('img');image.src=item.previewUrl;image.alt=`صفحة ${index+1}`;
        const meta=document.createElement('div');meta.className='cases-scanner-thumb-meta';
        const label=document.createElement('span');label.textContent=`صفحة ${index+1}`;
        const remove=document.createElement('button');remove.type='button';remove.className='cases-scanner-icon-btn';remove.setAttribute('aria-label',`حذف الصفحة ${index+1}`);
        remove.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5"/></svg>';
        remove.addEventListener('click',()=>this.removePendingScannerPage(index));
        meta.append(label,remove);card.append(image,meta);grid.appendChild(card);
      });
    },
    async removePendingScannerPage(index){
      const item=this._pendingScans[index];if(!item)return;
      try{await window.BakryDesktopBridge.discardPendingCaseImages([item.pendingId]);}catch(_){}
      this._pendingScans.splice(index,1);
      this.renderScannerPages();this._syncPendingStatus();
    },
    async _discardPendingScans(){
      const ids=this._pendingScans.map(item=>item.pendingId).filter(Boolean);
      this._pendingScans=[];
      if(ids.length&&window.BakryDesktopBridge?.discardPendingCaseImages){
        try{await window.BakryDesktopBridge.discardPendingCaseImages(ids);}catch(error){console.warn('Pending case scans cleanup failed:',error);}
      }
      this.renderScannerPages();this._syncPendingStatus();
    },
    _syncPendingStatus(){
      const status=document.getElementById('cases-image-status');
      if(status){
        const saved=this._existingImageFileNames?.length||0;
        const pending=this._pendingScans?.length||0;
        status.textContent=pending
          ? `تم تجهيز ${pending} صفحة جديدة. سيتم نقلها لمجلد صور القضايا المحدد عند حفظ القضية.`
          : (saved?`المرفقات الحالية: ${saved} ملف.`:'لم تتم إضافة مستندات بعد.');
      }
      const counter=document.getElementById('cases-scanner-page-count');
      if(counter)counter.textContent=`${this._pendingScans.length} صفحة`;
    },
    async preview(row){
      const documents=Array.isArray(row?.imageDocuments)&&row.imageDocuments.length
        ? row.imageDocuments
        : (Array.isArray(row?.imageFileNames)&&row.imageFileNames.length
          ? row.imageFileNames.map(filename=>({filename,folderPath:row.imageFolderPath||''}))
          : (row?.imageFileName?[{filename:row.imageFileName,folderPath:row.imageFolderPath||''}]:[]));
      if(!documents.length){alert('لا توجد مستندات محفوظة لهذه القضية.');return;}
      try{
        const host=document.getElementById('cases-image-preview');host.replaceChildren();
        for(const documentItem of documents){
          const filename=documentItem.filename;
          const result=await window.BakryDesktopBridge.readCaseImage(filename,documentItem.folderPath||row.imageFolderPath||'');
          if(result.mimeType==='application/pdf'){
            const frame=document.createElement('iframe');frame.className='cases-preview-pdf';frame.title=`مستند القضية ${row.caseNumber}`;
            frame.src=`data:application/pdf;base64,${result.contentBase64}`;host.appendChild(frame);
          }else{
            const figure=document.createElement('figure');figure.className='cases-preview-image';
            const image=document.createElement('img');image.src=`data:${result.mimeType};base64,${result.contentBase64}`;image.alt=`مستند ${row.personName}`;
            figure.appendChild(image);host.appendChild(figure);
          }
        }
        document.getElementById('cases-preview-title').textContent=`مستندات ${row.personName} — قضية ${row.caseNumber}`;
        document.getElementById('cases-preview-modal').classList.remove('hidden');
      }catch(error){alert(error?.message||'تعذر فتح المستند.');}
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
      const submit=document.getElementById('cases-save');
      submit.disabled=true;const previous=submit.textContent;submit.textContent='جارٍ الحفظ…';
      let newlyStored=[];
      let committedFolder='';
      try{
        if(this._pendingScans.length){
          const ids=this._pendingScans.map(item=>item.pendingId);
          const stored=await window.BakryDesktopBridge.finalizePendingCaseImages(ids,personName,caseNumber,this._scannerOutputFormat);
          if(!stored?.stored||!Array.isArray(stored.files)||!stored.files.length)throw new Error('لم يتم حفظ المستندات في مجلد صور القضايا المحدد.');
          newlyStored=stored.files;committedFolder=stored.folderPath||'';
        }
        const newDocuments=newlyStored.map(filename=>({filename,folderPath:committedFolder}));
        const combinedDocuments=[...(this._existingImageDocuments||[]),...newDocuments];
        const seenDocuments=new Set();
        const uniqueDocuments=combinedDocuments.filter(item=>{
          const key=`${item.filename}|${item.folderPath||''}`;
          if(seenDocuments.has(key))return false;
          seenDocuments.add(key);return true;
        });
        const combinedFiles=uniqueDocuments.map(item=>item.filename);
        const primary=combinedFiles[0]||null;
        const payload={
          personName,nationalId,partyType,caseNumber,
          imageFileName:primary,imageFileNames:combinedFiles,imageDocuments:uniqueDocuments,
          imageFolderPath:this._imageFolderPath||committedFolder||null,
          linkedCustomerId:partyType==='customer'?Number(link.customer.id):Number(link.sale.customerId||0)||null,
          linkedSaleId:partyType==='guarantor'?Number(link.sale.id):null,
          guarantorSlot:partyType==='guarantor'?Number(link.slot):null,
          linkedPersonId:partyType==='customer'?Number(link.customer.id):Number(link.sale.customerId||0)||null,
          linkedLabel:partyType==='customer'?`عميل — كود ${link.customer.code||link.customer.id}`:`ضامن ${link.slot} — فاتورة ${link.sale.invoiceNo||link.sale.id}`,
          updatedAt:new Date().toISOString()
        };
        try{
          if(this._editingId){
            const old=await MotoDB.getById(CASE_STORE,this._editingId);
            await MotoDB.update(CASE_STORE,{...old,...payload,id:this._editingId});
          }else await MotoDB.add(CASE_STORE,{...payload,createdAt:new Date().toISOString()});
        }catch(dbError){
          if(newlyStored.length){
            try{await window.BakryDesktopBridge.rollbackCaseImages(newlyStored,committedFolder);}catch(rollbackError){console.error('Case image rollback failed:',rollbackError);}
          }
          throw dbError;
        }
        this._pendingScans=[];
        this._existingImageFileNames=combinedFiles;
        this._existingImageDocuments=uniqueDocuments;
        this._imageFileName=primary||'';
        this._imageFolderPath=committedFolder||this._imageFolderPath;
        this.closeModal(false);await this.load();this.search();
        App.showDesktopToast?.('تم حفظ القضية',personName,{kind:'success'});
      }catch(error){alert('تعذر حفظ القضية: '+(error?.message||error));}
      finally{submit.disabled=false;submit.textContent=previous;}
    },
    async edit(id){
      const row=await MotoDB.getById(CASE_STORE,id);if(!row)return;
      this._discardPendingScans();
      this._candidateRows=[];
      this.resetForm();this._editingId=Number(id);
      this._existingImageDocuments=Array.isArray(row.imageDocuments)&&row.imageDocuments.length
        ? row.imageDocuments.map(item=>({filename:item.filename,folderPath:item.folderPath||row.imageFolderPath||''}))
        : (Array.isArray(row.imageFileNames)&&row.imageFileNames.length
          ? row.imageFileNames.map(filename=>({filename,folderPath:row.imageFolderPath||''}))
          : (row.imageFileName?[{filename:row.imageFileName,folderPath:row.imageFolderPath||''}]:[]));
      this._existingImageFileNames=this._existingImageDocuments.map(item=>item.filename);
      this._imageFileName=row.imageFileName||this._existingImageFileNames[0]||'';
      this._imageFolderPath=row.imageFolderPath||'';
      document.getElementById('cases-person-name').value=row.personName||'';
      document.getElementById('cases-national-id').value=row.nationalId||'';
      document.getElementById('cases-party-type').value=row.partyType||'customer';
      document.getElementById('cases-number').value=row.caseNumber||'';
      document.getElementById('cases-image-status').textContent=this._existingImageFileNames.length?`المرفقات الحالية: ${this._existingImageFileNames.length} ملف.`:'لا توجد مستندات محفوظة.';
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
    closePreview(){const modal=document.getElementById('cases-preview-modal');modal?.classList.add('hidden');const host=document.getElementById('cases-image-preview');if(host)host.replaceChildren();}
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
  document.addEventListener('change',event=>{
    if(event.target?.id==='cases-party-type')Cases.findCandidates().catch(error=>console.warn(error));
    if(event.target?.id==='cases-scanner-device')Cases._refreshScannerCapabilities();
    if(event.target?.id==='cases-scanner-adf')Cases._refreshScannerCapabilities();
    if(event.target?.id==='cases-scanner-format')Cases.setScannerOutputFormat(event.target.value);
  });
})();
