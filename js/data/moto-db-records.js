/* CRUD, indexed reads, local change queue and record maintenance. */
window.MotoDB.registerModule('records', {
async getAll(name) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._store(name).getAll(); } catch(e){reject(e);return;} r.onsuccess=()=>resolve(r.result||[]); r.onerror=()=>reject(r.error); }); },
async getById(name,id) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._store(name).get(Number(id)); } catch(e){reject(e);return;} r.onsuccess=()=>resolve(r.result||null); r.onerror=()=>reject(r.error); }); },
  async getAllByIndex(name,indexName,key) {
    await this.ensureReady();
    const store = this._store(name, 'readonly');
    if (!store.indexNames.contains(indexName)) {
      const keyPath = ({ bySaleId: 'saleId', byStatus: 'status' })[indexName];
      const rows = await this.getAll(name);
      return keyPath ? rows.filter(row => row[keyPath] === key) : [];
    }
    return new Promise((resolve,reject)=>{
      let request;
      try { request = store.index(indexName).getAll(key); }
      catch(error) { reject(error); return; }
      request.onsuccess=()=>resolve(request.result||[]);
      request.onerror=()=>reject(request.error||new Error('تعذر قراءة سجلات الفهرس المحلي.'));
    });
  },
  async _queueLocalChange(name,action,row) {
    if (!window.CloudSync || !row) return;
    try { await window.CloudSync.enqueue(name,action,row); }
    catch (error) { console.error('تعذر حفظ تغيير محلي في طابور المزامنة:', error); throw error; }
  },
  async add(name,item) {
    await this.ensureReady();
    const data={...item};
    data._cloudUuid ||= this.makeRecordUuid();
    data._cloudRevision = Number(data._cloudRevision)||0;
    if(data.id===undefined||data.id===null||data.id==='') data.id=this.makeCloudLocalId();
    return new Promise((resolve,reject)=>{
      let r; try { r=this._store(name,'readwrite').add(data); } catch(e){reject(e);return;}
      r.onsuccess=async()=>{ const id=r.result; try { window.App?.invalidateDataSnapshot?.(name); await this._queueLocalChange(name,'put',{...data,id}); resolve(id); } catch(error) { reject(error); } };
      r.onerror=()=>reject(r.error||new Error('فشل الحفظ المحلي'));
    });
  },
  async update(name,item) {
    await this.ensureReady();
    const data={...item};
    if(item.id===undefined||item.id===null) throw new Error('معرّف السجل غير موجود');
    data.id=Number(item.id); data._cloudUuid ||= this.makeRecordUuid(); data._cloudRevision=Number(data._cloudRevision)||0;
    return new Promise((resolve,reject)=>{
      let r; try { r=this._store(name,'readwrite').put(data); } catch(e){reject(e);return;}
      r.onsuccess=async()=>{ try { window.App?.invalidateDataSnapshot?.(name); await this._queueLocalChange(name,'put',data); resolve(r.result); } catch(error) { reject(error); } };
      r.onerror=()=>reject(r.error||new Error('فشل التحديث المحلي'));
    });
  },
  async updateBatch(name,items) {
    await this.ensureReady();
    return new Promise((resolve,reject)=>{
      let tx; const saved=[];
      try {
        tx=this.db.transaction(name,'readwrite'); const st=tx.objectStore(name);
        (items||[]).forEach(item=>{ if(item.id!==undefined&&item.id!==null){const data={...item,id:Number(item.id)};data._cloudUuid ||= this.makeRecordUuid();data._cloudRevision=Number(data._cloudRevision)||0;saved.push(data);st.put(data);} });
      } catch(e){reject(e);return;}
      tx.oncomplete=async()=>{ try { if(saved.length) window.App?.invalidateDataSnapshot?.(name); for(const item of saved) await this._queueLocalChange(name,'put',item); resolve(true); } catch(e){reject(e);} };
      tx.onerror=()=>reject(tx.error||new Error('فشل تحديث البيانات'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء تحديث البيانات'));
    });
  },
  async delete(name,id) {
    await this.ensureReady();
    const prior=await this.getById(name,id);
    if (prior) { prior._cloudUuid ||= this.makeRecordUuid(); prior._cloudRevision=Number(prior._cloudRevision)||0; }
    return new Promise((resolve,reject)=>{
      let r; try { r=this._store(name,'readwrite').delete(Number(id)); } catch(e){reject(e);return;}
      r.onsuccess=async()=>{ try { if(prior) window.App?.invalidateDataSnapshot?.(name); if(prior) await this._queueLocalChange(name,'delete',prior); resolve(true); } catch(error){ reject(error); } };
      r.onerror=()=>reject(r.error);
    });
  },
  async clearAll() {
    await this.ensureReady();
    return new Promise((resolve,reject)=>{
      let tx;
      // Preserve the local audit trail and backup_snapshots/file_handles. Clear
      // operational records plus cloud metadata/outbox so deleted rows cannot
      // be replayed into a freshly initialized local database.
      const clearStores = [...this.stores.filter(name => name !== 'audit_logs'), 'cloud_meta', 'cloud_outbox'];
      try { tx=this.db.transaction(clearStores,'readwrite'); clearStores.forEach(name=>tx.objectStore(name).clear()); }
      catch(error){reject(error);return;}
      tx.oncomplete=()=>{ clearStores.forEach(name => window.App?.invalidateDataSnapshot?.(name)); resolve(true); };
      tx.onerror=()=>reject(tx.error||new Error('فشل مسح بيانات التشغيل المحلية.'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء مسح بيانات التشغيل المحلية.'));
    });
  },
  async generateNextCode(name,prefix) { const rows=await this.getAll(name); let max=1000; rows.forEach(x=>{const m=String(x.code||'').match(/-(\d+)$/);if(m)max=Math.max(max,Number(m[1]));}); return `${prefix}-${max+1}`; },
  async generateNextInvoiceNo() { const rows=await this.getAll('sales'); let max=1000; rows.forEach(x=>{const m=String(x.invoiceNo||'').match(/-(\d+)$/);if(m)max=Math.max(max,Number(m[1]));}); return `INV-${max+1}`; },
  async generateNextTxCode() { return this.generateNextCode('transactions','TX'); },
  async checkAndSeedData() { await this.ensureReady(); return true; }
});
