/* Bakry ERP V9.3.47 — resilient, paginated activity history. */
App.Audit = {
  currentPage: 1, pageSize: 40, _rows: [], _filtered: [], _loading: false, _request: 0,
  prevPage() { if (this.currentPage > 1) { this.currentPage--; this._renderPage(); } },
  nextPage() { const pages=Math.max(1,Math.ceil(this._filtered.length/this.pageSize)); if(this.currentPage<pages){this.currentPage++;this._renderPage();} },
  search(){this.currentPage=1;this._applyFilters();},
  async render(keepPage=false) {
    const body=document.getElementById('audit-logs-table-body'); if(!body) return;
    if(!keepPage) this.currentPage=1;
    const request=++this._request;
    body.innerHTML='<tr><td colspan="5" class="text-center text-muted" style="padding:28px">جارٍ تحميل سجل العمليات…</td></tr>';
    const info=document.getElementById('audit-pagination-info'); if(info) info.textContent='جارٍ قراءة السجل';
    try {
      await MotoDB.ensureReady();
      const logs=await MotoDB.getAll('audit_logs');
      if(request!==this._request) return;
      this._rows=(Array.isArray(logs)?logs:[]).map((row,index)=>({
        ...row, id:row?.id ?? index+1, timestamp:String(row?.timestamp||row?.date||row?.createdAt||'—'),
        user:String(row?.user||row?.role||'غير محدد'), action:String(row?.action||row?.activity||row?.event||'عملية مسجلة'),
        details:String(row?.details||row?.description||'—')
      })).sort((a,b)=>Number(b.id||0)-Number(a.id||0) || b.timestamp.localeCompare(a.timestamp));
      this._applyFilters();
    } catch(error) {
      if(request!==this._request) return;
      console.error('Audit log load failed:',error);
      body.innerHTML=`<tr><td colspan="5" class="text-center text-crimson" style="padding:28px">تعذر تحميل سجل العمليات: ${this._escape(error?.message||error)}. حدّث الصفحة أو تحقق من قاعدة البيانات المحلية.</td></tr>`;
      if(info) info.textContent='تعذر تحميل السجل';
      this._setButtons(true,true);
    }
  },
  _escape(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));},
  _applyFilters(){
    const term=String(document.getElementById('audit-search-term')?.value||'').trim().toLocaleLowerCase('ar');
    const role=document.getElementById('audit-filter-role')?.value||'all';
    this._filtered=this._rows.filter(row=>(role==='all'||row.user===role) && (!term||[row.action,row.details,row.user,row.timestamp].some(value=>String(value).toLocaleLowerCase('ar').includes(term))));
    this._renderPage();
  },
  _setButtons(prev,next){const p=document.getElementById('audit-btn-prev'),n=document.getElementById('audit-btn-next');if(p)p.disabled=prev;if(n)n.disabled=next;},
  _renderPage(){
    const body=document.getElementById('audit-logs-table-body'); if(!body)return;
    const total=this._filtered.length,pages=Math.max(1,Math.ceil(total/this.pageSize));
    this.currentPage=Math.min(Math.max(1,this.currentPage),pages);
    const start=(this.currentPage-1)*this.pageSize,items=this._filtered.slice(start,start+this.pageSize);
    body.replaceChildren();
    if(!items.length){body.innerHTML='<tr><td colspan="5" class="text-center text-muted" style="padding:32px">لا توجد عمليات مسجلة مطابقة للبحث.</td></tr>';}
    const roles={admin:'مدير النظام',sales:'موظف مبيعات',accounting:'موظف حسابات',viewer:'موظف إداري'};
    const frag=document.createDocumentFragment();
    items.forEach(row=>{
      const tr=document.createElement('tr');
      const globalChange = row.entityType === 'global-data-consistency' && Number.isSafeInteger(Number(row.id));
      const viewAction = globalChange ? `<button type="button" class="btn btn-secondary btn-sm" onclick="App.Audit.viewGlobalChange(${Number(row.id)})">عرض قبل/بعد</button>` : '';
      const rollbackAction = globalChange && row.rollbackSafe === true
        ? `<button type="button" class="btn btn-secondary btn-sm" onclick="App.Audit.rollbackGlobalChange(${Number(row.id)})" data-permission="admin">تراجع آمن</button>` : '';
      tr.innerHTML=`<td><strong>${this._escape(row.id)}</strong></td><td dir="ltr">${this._escape(row.timestamp)}</td><td><span class="badge-status ${row.user==='admin'?'orange':'success'}">${this._escape(roles[row.user]||row.user)}</span></td><td><strong>${this._escape(row.action)}</strong></td><td><span class="text-xs text-secondary">${this._escape(row.details)}</span> ${viewAction} ${rollbackAction}</td>`;
      frag.appendChild(tr);
    });
    body.appendChild(frag);
    const info=document.getElementById('audit-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} حركة — صفحة ${this.currentPage} من ${pages}`:`عرض 0 من 0 حركة`;
    this._setButtons(this.currentPage===1,this.currentPage===pages||!total);
  },
  async viewGlobalChange(auditId) {
    const audit = await MotoDB.getById('audit_logs', Number(auditId));
    if (!audit || audit.entityType !== 'global-data-consistency' || !Array.isArray(audit.changeSet)) { alert('تفاصيل التعديل غير متاحة.'); return; }
    const sensitive = new Set(['phone','nid','g1_phone','g1_nid','g2_phone','g2_nid','g3_phone','g3_nid']);
    const label = { customers:'العميل', suppliers:'المورد', products:'الموديل', units:'الوحدة', sales:'الفاتورة', installments:'القسط', transactions:'المعاملة', collection_notes:'ملاحظة التحصيل' };
    const rows = [];
    for (const item of audit.changeSet) {
      rows.push(`${label[item.store] || item.store} رقم ${item.id}`);
      for (const [field, after] of Object.entries(item.after || {})) {
        const before = item.before?.[field];
        const oldValue = sensitive.has(field) ? 'بيانات محمية' : JSON.stringify(before ?? null);
        const newValue = sensitive.has(field) ? 'بيانات محمية بعد التعديل' : JSON.stringify(after ?? null);
        rows.push(`• ${field}: ${oldValue} ← ${newValue}`);
      }
    }
    alert(`مراجعة التعديل رقم ${audit.id}\n${rows.join('\n') || 'لا توجد تفاصيل حقول.'}`);
  },
  async rollbackGlobalChange(auditId) {
    if (currentRole !== 'admin') { alert('التراجع عن تعديل بيانات مترابط متاح لمدير النظام فقط.'); return; }
    if (!window.BakryGlobalDataConsistency?.rollbackAudit) { alert('محرك التراجع غير محمل.'); return; }
    if (!await BakryDialogs.confirm('سيتم التحقق من أن السجلات لم تتغير بعد التعديل الأصلي. إذا تغيّر أي حقل تابع، سيتم إيقاف التراجع بالكامل. هل تريد المتابعة؟')) return;
    try {
      const result = await BakryGlobalDataConsistency.rollbackAudit(Number(auditId));
      alert(`تم التراجع الآمن. تم إنشاء سجل مراجعة جديد رقم ${result.auditId || '—'}.`);
      await this.render(true);
    } catch (error) { alert(`تعذر التراجع دون المخاطرة بالبيانات: ${error?.message || error}`); }
  },
  async clearLogs(){
    if(currentRole!=='admin'){alert('مسح سجل العمليات متاح لمدير النظام فقط.');return;}
    const password=prompt('لتأكيد مسح سجل العمليات، أدخل كلمة مرور مدير النظام:');
    if(password===null)return; if(password!==PWD_CONFIG.admin){alert('كلمة المرور غير صحيحة.');return;}
    if(!await BakryDialogs.confirm('هل تريد مسح جميع سجلات العمليات؟ لا يمكن التراجع عن ذلك.'))return;
    try{const rows=await MotoDB.getAll('audit_logs');for(const row of rows)if(row?.id!=null)await MotoDB.delete('audit_logs',row.id);await App.logActivity('مسح سجل العمليات','تم مسح السجل بناءً على طلب مدير النظام.');this.currentPage=1;await this.render();}
    catch(error){alert('تعذر مسح سجل العمليات: '+(error.message||error));}
  }
};
