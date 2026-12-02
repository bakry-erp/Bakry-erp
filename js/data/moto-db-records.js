/* CRUD, indexed reads, local change queue and record maintenance. */
window.MotoDB.registerModule('records', {
  async _cloudOperationDeviceMeta(){
    const sync=window.CloudSync;
    const active=Boolean(sync?.isActive?.());
    const sessionTenant=active?String(sync?.tenant?.id||'').trim().toLowerCase():'';
    const partition=String(await this.getMeta('tenant_partition_id').catch(()=> '')||'').trim().toLowerCase();
    const cloudTenant=String(await this.getMeta('cloud_tenant_id').catch(()=> '')||'').trim().toLowerCase();
    if(partition && cloudTenant && partition!==cloudTenant) throw new Error('هوية قاعدة البيانات المحلية لا تطابق هوية المنشأة السحابية؛ لم نربط العملية المعلقة بأي منشأة.');
    if(sessionTenant && ((partition && partition!==sessionTenant)||(cloudTenant && cloudTenant!==sessionTenant))) throw new Error('جلسة المنشأة لا تطابق قاعدة البيانات المحلية؛ أوقفنا إنشاء عملية مزامنة لحماية البيانات.');
    const tenantId=sessionTenant || (partition && (!cloudTenant || partition===cloudTenant) ? partition : '');
    let deviceId='';
    try { deviceId=active?String(sync.getDeviceIdentity?.()||'').trim().toLowerCase():String(localStorage.getItem('bakry_device_identity_v1')||'').trim().toLowerCase(); } catch(_) {}
    const storedMode=await this.getMeta('cloud_device_mode').catch(()=>null);
    let deviceMode=active?String(sync.deviceMode||'').trim().toLowerCase():String(storedMode||localStorage.getItem('bakry_cloud_device_mode')||'').trim().toLowerCase();
    if(!tenantId || !deviceId || !['primary','cloud_only'].includes(deviceMode)) return {};
    return {tenant_id:tenantId,device_id:deviceId,device_mode:deviceMode};
  },
  async _withUserMutationLock(task){
    if(typeof task!=='function') throw new TypeError('عملية تعديل البيانات غير صالحة.');
    const sync=window.CloudSync;
    if(sync?.withSyncLock){
      const outcome=await sync.withUserMutationLock(task);
      return outcome;
    }
    return task();
  },
  _assertUserWriteAllowed(){
    const sync=window.CloudSync;
    try {
      const raw=localStorage.getItem('bakry_import_guard_v1');
      const guard=raw?JSON.parse(raw):null;
      const currentDatabase=String(this.dbName||this.db?.name||'');
      const sameDatabase=!guard?.databaseName || !currentDatabase || guard.databaseName===currentDatabase;
      if(guard?.expiresAt>Date.now() && sameDatabase && !(sync && sync._authorizedImport))
        throw new Error('هناك عملية استيراد نسخة احتياطية جارية في تبويب آخر من مساحة البيانات نفسها. انتظر اكتمالها؛ لم يتم تغيير أي بيانات.');
    } catch(error) { if(error instanceof Error && /عملية استيراد/.test(error.message)) throw error; }
    if(!sync?.isActive?.()) return true;
    const primaryFetchMayContinue=Boolean(sync.isPrimaryDevice?.() && sync.primarySnapshotLoading && !sync.primaryReconcileInProgress);
    if(!sync.initialSyncReady && !primaryFetchMayContinue && !sync._authorizedImport) throw new Error(sync.isPrimaryDevice?.() ? 'جارٍ تجهيز النسخة المحلية والسحابية للجهاز الأساسي. انتظر اكتمال المزامنة الأولية؛ لم يتم تغيير أي بيانات.' : 'جارٍ تنزيل نسخة المنشأة السحابية لأول مرة. انتظر اكتمال التحميل قبل إجراء التعديلات؛ لم يتم تغيير أي بيانات.');
    if(sync.isPrimaryDevice?.()) return true;
    if(typeof navigator!=='undefined' && !navigator.onLine) throw new Error('هذا الجهاز معتمد للوضع السحابي فقط. اتصل بالإنترنت لإجراء التعديلات؛ لم يتم حفظ تغيير محلي غير قابل للمزامنة.');
    if(Number(sync.blockedOutboxCount||0)>0) throw new Error('توجد تغييرات قديمة محفوظة محليًا لم تُرفع من هذا الجهاز. استخدم الجهاز الأساسي لمراجعتها ومزامنتها قبل إجراء تعديلات جديدة.');
    return true;
  },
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
  async _addUnlocked(name,item) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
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
  async _addBatchUnlocked(name, items, options = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (typeof name !== 'string' || !name.trim() || !Array.isArray(items) || !items.length) throw new Error('قائمة السجلات المطلوب حفظها غير صالحة.');
    const rows = items.map(item => {
      const data={...item}; data._cloudUuid ||= this.makeRecordUuid(); data._cloudRevision=Number(data._cloudRevision)||0;
      if(data.id===undefined||data.id===null||data.id==='') data.id=this.makeCloudLocalId();
      else data.id=Number(data.id);
      return data;
    });
    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.() || await this.getMeta('tenant_partition_id').catch(() => null));
    const operationMeta=cloudQueueAvailable?await this._cloudOperationDeviceMeta():{};
    return new Promise((resolve,reject)=>{
      let tx;
      try {
        tx=this.db.transaction([name,...(cloudQueueAvailable?['cloud_outbox']:[])],'readwrite');
        const store=tx.objectStore(name);
        rows.forEach(row=>store.add(row));
        if(cloudQueueAvailable){
          const outbox=tx.objectStore('cloud_outbox'); const now=new Date().toISOString();
          const writeRows = pending => {
            for(const row of rows){
              const same=(pending||[]).filter(op=>op.store_name===name&&op.record_uuid===row._cloudUuid);
              const sameOwner=op=>operationMeta.tenant_id && op.tenant_id===operationMeta.tenant_id && op.device_id===operationMeta.device_id && op.device_mode===operationMeta.device_mode;
              const existing=same.find(op=>sameOwner(op)&&!window.CloudSync?.inFlight?.has(op.operation_uuid));
              const clean={...row};delete clean._cloudUuid;delete clean._cloudRevision;
              outbox.put({operation_uuid:existing?.operation_uuid||this.makeRecordUuid(),record_uuid:row._cloudUuid,store_name:name,action:'put',base_revision:existing?.base_revision??0,created_at:existing?.created_at||now,...operationMeta,record_id:Number(row.id),record_data:clean});
            }
          };
          if(options.freshIdentities===true){
            // Import batches assign a brand-new UUID to every row. They cannot
            // coalesce with an older Outbox operation, so avoid O(n²) getAll scans.
            writeRows([]);
          } else {
            const pendingRequest=outbox.getAll();
            pendingRequest.onsuccess=()=>writeRows(pendingRequest.result||[]);
            pendingRequest.onerror=()=>{try{tx.abort();}catch(_){}};
          }
        }
      } catch(error){reject(error);return;}
      tx.oncomplete=()=>{
        window.App?.invalidateDataSnapshot?.(name);
        if(cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(list=>{window.__bakryPendingCount=list.length;window.CloudSync?.updateBadge?.();if(window.CloudSync?.isActive?.())window.CloudSync.schedule?.(250);}).catch(()=>{});
        resolve(rows.map(row=>row.id));
      };
      tx.onerror=()=>reject(tx.error||new Error('فشل حفظ مجموعة السجلات محليًا.'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء حفظ مجموعة السجلات.'));
    });
  },
  async _updateUnlocked(name,item) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const data={...item};
    if(item.id===undefined||item.id===null) throw new Error('معرّف السجل غير موجود');
    data.id=Number(item.id); data._cloudUuid ||= this.makeRecordUuid(); data._cloudRevision=Number(data._cloudRevision)||0;
    return new Promise((resolve,reject)=>{
      let r; try { r=this._store(name,'readwrite').put(data); } catch(e){reject(e);return;}
      r.onsuccess=async()=>{ try { window.App?.invalidateDataSnapshot?.(name); await this._queueLocalChange(name,'put',data); resolve(r.result); } catch(error) { reject(error); } };
      r.onerror=()=>reject(r.error||new Error('فشل التحديث المحلي'));
    });
  },
  async _updateBatchUnlocked(name,items) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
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
  async _deleteUnlocked(name,id) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const prior=await this.getById(name,id);
    if (prior) { prior._cloudUuid ||= this.makeRecordUuid(); prior._cloudRevision=Number(prior._cloudRevision)||0; }
    return new Promise((resolve,reject)=>{
      let r; try { r=this._store(name,'readwrite').delete(Number(id)); } catch(e){reject(e);return;}
      r.onsuccess=async()=>{ try { if(prior) window.App?.invalidateDataSnapshot?.(name); if(prior) await this._queueLocalChange(name,'delete',prior); resolve(true); } catch(error){ reject(error); } };
      r.onerror=()=>reject(r.error);
    });
  },
  // Explicit conflict recovery: erase only this verified tenant's local replica,
  // after the user downloads a rescue export. This does not touch Neon or R2.
  async clearTenantReplicaForCloudRestore(tenantId, remoteGeneration = 1) {
    const id=String(tenantId||'').trim().toLowerCase();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('معرّف المنشأة غير صالح؛ لم نمسح أي بيانات محلية.');
    }
    await this.ensureReady();
    const partition=await this.getMeta('tenant_partition_id');
    const cloudTenant=await this.getMeta('cloud_tenant_id');
    if(String(partition||'').toLowerCase()!==id || (cloudTenant && String(cloudTenant).toLowerCase()!==id)) {
      throw new Error('قاعدة البيانات المحلية لا تطابق المنشأة المسجلة في جلسة الدخول؛ أوقفنا الاستعادة لحماية بيانات منشأة أخرى.');
    }
    const clearStores=[...this.stores,'cloud_outbox'];
    await new Promise((resolve,reject)=>{
      let tx;
      try {
        tx=this.db.transaction([...clearStores,'cloud_meta'],'readwrite');
        clearStores.forEach(name=>tx.objectStore(name).clear());
        const meta=tx.objectStore('cloud_meta');
        const request=meta.getAll();
        request.onsuccess=()=>{
          const keep=new Set(['tenant_partition_id','cloud_tenant_id','cloud_refresh_token','cloud_refresh_saved_at']);
          for(const row of request.result||[]) if(!keep.has(row?.key)) meta.delete(row.key);
        };
        request.onerror=()=>{try{tx.abort();}catch(_){}};
      } catch(error){reject(error);return;}
      tx.oncomplete=()=>{clearStores.filter(name=>this.stores.includes(name)).forEach(name=>window.App?.invalidateDataSnapshot?.(name));resolve(true);};
      tx.onerror=()=>reject(tx.error||new Error('فشل تنظيف النسخة المحلية المتعارضة.'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء تنظيف النسخة المحلية المتعارضة.'));
    });
    await this.putMeta('tenant_partition_id',id);
    await this.putMeta('cloud_tenant_id',id);
    await this.putMeta('cloud_data_generation',String(Math.max(1,Number(remoteGeneration)||1)));
    return true;
  },

  async clearAll() {
    await this.ensureReady();
    return new Promise((resolve,reject)=>{
      let tx;
      // Preserve audit history, stable branch identities, local defaults,
      // backup_snapshots/file_handles and tenant identity markers. Branches are
      // managed explicitly by the tenant admin and must not disappear as a side
      // effect of clearing business records.
      const protectedStores = new Set(['audit_logs', 'branches', 'defaults']);
      const clearStores = this.stores.filter(name => !protectedStores.has(name));
      try {
        tx=this.db.transaction([...clearStores, 'cloud_outbox', 'cloud_meta'],'readwrite');
        clearStores.forEach(name=>tx.objectStore(name).clear());
        const outboxStore=tx.objectStore('cloud_outbox');
        const outboxRequest=outboxStore.getAll();
        outboxRequest.onsuccess=()=>{
          // Keep pending branch/default changes because those master records are
          // intentionally preserved by the reset operation.
          for(const entry of (outboxRequest.result||[])) if(!protectedStores.has(entry?.store_name)) outboxStore.delete(entry.operation_uuid);
        };
        outboxRequest.onerror=()=>{ try { tx.abort(); } catch (_) {} };
        const metaStore=tx.objectStore('cloud_meta');
        const metaRequest=metaStore.getAll();
        metaRequest.onsuccess=()=>{
          const identityKeys=new Set(['tenant_partition_id','cloud_tenant_id','cloud_data_generation','cloud_refresh_token','cloud_refresh_saved_at']);
          for(const entry of (metaRequest.result||[])) if(!identityKeys.has(entry?.key)) metaStore.delete(entry.key);
        };
        metaRequest.onerror=()=>{ try { tx.abort(); } catch (_) {} };
      } catch(error){reject(error);return;}
      tx.oncomplete=()=>{ clearStores.forEach(name => window.App?.invalidateDataSnapshot?.(name)); resolve(true); };
      tx.onerror=()=>reject(tx.error||new Error('فشل مسح بيانات التشغيل المحلية.'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء مسح بيانات التشغيل المحلية.'));
    });
  },

  // Commit installment(s), treasury transaction(s) and the sale balance in one
  // IndexedDB transaction. When cloud mode is active, matching outbox operations
  // are written in the same transaction so a closed tab cannot lose the sync queue.
  // Call only after the server verified the target tenant-admin credentials and
  // completed /api/admin/data/clear. The DB name is UUID-scoped; this clears any
  // stale local rows in that tenant's partition and stamps its identity before
  // allowing the next login. It never touches the shared/local or another tenant DB.
  async clearVerifiedTenantPartition(tenantId, remoteGeneration = 1) {
    const id = String(tenantId || '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('معرّف المنشأة غير صالح؛ لم يتم مسح أي قاعدة محلية.');
    }
    const targetName = `bakry_erp_local_tenant_${id.replace(/-/g, '')}`;
    await this._switchDatabaseName(targetName);
    const existingPartition = await this.getMeta('tenant_partition_id').catch(() => null);
    const existingCloudTenant = await this.getMeta('cloud_tenant_id').catch(() => null);
    if ((existingPartition && String(existingPartition).toLowerCase() !== id) ||
        (existingCloudTenant && String(existingCloudTenant).toLowerCase() !== id)) {
      throw new Error('قاعدة البيانات المحلية المستهدفة تحمل معرّف منشأة مختلفًا؛ أوقفنا المسح لحماية البيانات.');
    }
    await this.clearAll();
    await this.putMeta('tenant_partition_id', id);
    await this.putMeta('cloud_tenant_id', id);
    await this.putMeta('cloud_data_generation', String(Math.max(1, Number(remoteGeneration) || 1)));
    return { dbName: this.dbName, tenantId: id, dataGeneration: Math.max(1, Number(remoteGeneration) || 1), clearedAfterServerVerification: true };
  },

  async _applyInstallmentScheduleChangeUnlocked({ sale, deleteInstallments = [], installments = [] } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!sale || !Number.isFinite(Number(sale.id)) || Number(sale.id) <= 0) throw new Error('عقد البيع غير صالح لإعادة الجدولة.');
    if (!Array.isArray(deleteInstallments) || !Array.isArray(installments)) throw new Error('بيانات إعادة الجدولة غير صالحة.');
    const preparedSale={...sale,id:Number(sale.id),_cloudUuid:sale._cloudUuid||this.makeRecordUuid(),_cloudRevision:Number(sale._cloudRevision)||0};
    const preparedDeletes=deleteInstallments.map(row=>({...row,id:Number(row.id),_cloudUuid:row._cloudUuid||this.makeRecordUuid(),_cloudRevision:Number(row._cloudRevision)||0}));
    const preparedAdds=installments.map(row=>({...row,id:row.id===undefined?this.makeCloudLocalId():Number(row.id),_cloudUuid:row._cloudUuid||this.makeRecordUuid(),_cloudRevision:Number(row._cloudRevision)||0}));
    const cloudQueueAvailable=Boolean(window.CloudSync?.isActive?.()||await this.getMeta('tenant_partition_id').catch(()=>null));
    const operationMeta=cloudQueueAvailable?await this._cloudOperationDeviceMeta():{};
    return new Promise((resolve,reject)=>{
      let tx; const names=['sales','installments',...(cloudQueueAvailable?['cloud_outbox']:[])]; const now=new Date().toISOString();
      try {
        tx=this.db.transaction(names,'readwrite');
        tx.objectStore('sales').put(preparedSale);
        const instStore=tx.objectStore('installments');
        preparedDeletes.forEach(row=>instStore.delete(row.id));
        preparedAdds.forEach(row=>instStore.add(row));
        if(cloudQueueAvailable){
          const outbox=tx.objectStore('cloud_outbox'); const request=outbox.getAll();
          request.onsuccess=()=>{
            const pending=request.result||[];
            const changes=[
              {store:'sales',row:preparedSale,action:'put'},
              ...preparedDeletes.map(row=>({store:'installments',row,action:'delete'})),
              ...preparedAdds.map(row=>({store:'installments',row,action:'put'}))
            ];
            for(const {store,row,action} of changes){
              const same=pending.filter(op=>op.store_name===store&&op.record_uuid===row._cloudUuid);
              const sameOwner=op=>operationMeta.tenant_id && op.tenant_id===operationMeta.tenant_id && op.device_id===operationMeta.device_id && op.device_mode===operationMeta.device_mode;
              const existing=same.find(op=>sameOwner(op)&&!window.CloudSync?.inFlight?.has(op.operation_uuid));
              const sending=same.find(op=>sameOwner(op)&&window.CloudSync?.inFlight?.has(op.operation_uuid));
              const clean={...row};delete clean._cloudUuid;delete clean._cloudRevision;
              outbox.put({operation_uuid:existing?.operation_uuid||this.makeRecordUuid(),record_uuid:row._cloudUuid,store_name:store,action,base_revision:existing?.base_revision??(sending?Number(sending.base_revision)+1:Number(row._cloudRevision)||0),created_at:existing?.created_at||now,...operationMeta,record_id:Number(row.id),...(action==='put'?{record_data:clean}:{record_snapshot:clean})});
            }
          };
          request.onerror=()=>{try{tx.abort();}catch(_){}};
        }
      }catch(error){reject(error);return;}
      tx.oncomplete=()=>{
        window.App?.invalidateDataSnapshot?.('sales');window.App?.invalidateDataSnapshot?.('installments');
        if(cloudQueueAvailable)Promise.resolve(window.MotoDB.getOutbox()).then(rows=>{window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();if(window.CloudSync?.isActive?.())window.CloudSync.schedule?.(250);}).catch(()=>{});
        resolve({sale:preparedSale,deletedInstallments:preparedDeletes,installments:preparedAdds});
      };
      tx.onerror=()=>reject(tx.error||new Error('فشل حفظ تعديل جدول الأقساط.'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء تعديل جدول الأقساط دون اعتماد التغييرات.'));
    });
  },

  async _applyInstallmentPaymentBatchUnlocked({ installments = [], sale = null, transactions = [], updatedTransactions = [], deletedTransactions = [] } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!Array.isArray(installments) || !installments.length) throw new Error('لا توجد أقساط لتحديثها.');
    if (!Array.isArray(transactions) || (transactions.length && transactions.length !== installments.length)) throw new Error('عدد إيصالات التحصيل لا يطابق عدد الأقساط.');

    const preparedInstallments = installments.map(item => {
      if (!item || !Number.isFinite(Number(item.id)) || Number(item.id) <= 0) throw new Error('معرّف قسط غير صالح.');
      return { ...item, id: Number(item.id), _cloudUuid: item._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(item._cloudRevision) || 0 };
    });
    const preparedSale = sale ? { ...sale, id: Number(sale.id), _cloudUuid: sale._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(sale._cloudRevision) || 0 } : null;
    const preparedTransactions = transactions.map(item => ({
      ...item, id: item.id === undefined || item.id === null ? this.makeCloudLocalId() : Number(item.id),
      _cloudUuid: item._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(item._cloudRevision) || 0
    }));
    const preparedUpdatedTransactions = updatedTransactions.map(item => {
      if (!item || !Number.isFinite(Number(item.id)) || Number(item.id) <= 0) throw new Error('معرّف إيصال مطلوب لتعديله.');
      return { ...item, id: Number(item.id), _cloudUuid: item._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(item._cloudRevision) || 0 };
    });
    const preparedDeletedTransactions = deletedTransactions.map(item => {
      if (!item || !Number.isFinite(Number(item.id)) || Number(item.id) <= 0) throw new Error('معرّف إيصال مطلوب لحذفه.');
      return { ...item, id: Number(item.id), _cloudUuid: item._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(item._cloudRevision) || 0 };
    });

    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.() || await this.getMeta('tenant_partition_id').catch(() => null) || window.CloudSync?.tenant?.id);
    const operationMeta=cloudQueueAvailable?await this._cloudOperationDeviceMeta():{};
    return new Promise((resolve,reject)=>{
      let tx;
      const storeNames = ['installments','transactions', ...(preparedSale ? ['sales'] : []), ...(cloudQueueAvailable ? ['cloud_outbox'] : [])];
      const now = new Date().toISOString();
      try {
        tx = this.db.transaction(storeNames,'readwrite');
        const installmentStore = tx.objectStore('installments');
        const transactionStore = tx.objectStore('transactions');
        preparedInstallments.forEach(item => installmentStore.put(item));
        preparedTransactions.forEach(item => transactionStore.add(item));
        preparedUpdatedTransactions.forEach(item => transactionStore.put(item));
        preparedDeletedTransactions.forEach(item => transactionStore.delete(item.id));
        if (preparedSale) tx.objectStore('sales').put(preparedSale);

        if (cloudQueueAvailable) {
          const outboxStore = tx.objectStore('cloud_outbox');
          const readPending = outboxStore.getAll();
          readPending.onsuccess = () => {
            const pending = readPending.result || [];
            const rows = [
              ...preparedInstallments.map(row => ({ store: 'installments', row, action:'put' })),
              ...preparedTransactions.map(row => ({ store: 'transactions', row, action:'put' })),
              ...preparedUpdatedTransactions.map(row => ({ store: 'transactions', row, action:'put' })),
              ...preparedDeletedTransactions.map(row => ({ store: 'transactions', row, action:'delete' })),
              ...(preparedSale ? [{ store: 'sales', row: preparedSale, action:'put' }] : [])
            ];
            for (const { store, row, action } of rows) {
              const recordUuid = row._cloudUuid;
              const same = pending.filter(op => op.store_name === store && op.record_uuid === recordUuid);
              const sameOwner=op=>operationMeta.tenant_id && op.tenant_id===operationMeta.tenant_id && op.device_id===operationMeta.device_id && op.device_mode===operationMeta.device_mode;
              const inFlight = window.CloudSync?.inFlight;
              const existing = same.find(op => sameOwner(op) && !inFlight?.has(op.operation_uuid));
              const sending = same.find(op => sameOwner(op) && inFlight?.has(op.operation_uuid));
              const clean = { ...row };
              delete clean._cloudUuid; delete clean._cloudRevision;
              outboxStore.put({
                operation_uuid: existing?.operation_uuid || this.makeRecordUuid(),
                record_uuid: recordUuid,
                store_name: store,
                action,
                base_revision: existing?.base_revision ?? (sending ? Number(sending.base_revision) + 1 : Number(row._cloudRevision) || 0),
                created_at: existing?.created_at || now,
                ...operationMeta,
                record_id: Number(row.id),
                ...(action === 'put' ? { record_data: clean } : { record_snapshot: clean })
              });
            }
          };
          readPending.onerror = () => { try { tx.abort(); } catch (_) {} };
        }
      } catch(error){ reject(error); return; }
      tx.oncomplete=()=>{
        window.App?.invalidateDataSnapshot?.('installments');
        if(preparedTransactions.length || preparedUpdatedTransactions.length || preparedDeletedTransactions.length) window.App?.invalidateDataSnapshot?.('transactions');
        if(preparedSale) window.App?.invalidateDataSnapshot?.('sales');
        if(cloudQueueAvailable){
          Promise.resolve(window.MotoDB.getOutbox()).then(rows=>{
            window.__bakryPendingCount=rows.length;
            window.CloudSync?.updateBadge?.();
            if(window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
          }).catch(()=>{});
        }
        resolve({ installments: preparedInstallments, transactions: preparedTransactions, updatedTransactions: preparedUpdatedTransactions, deletedTransactions: preparedDeletedTransactions, sale: preparedSale });
      };
      tx.onerror=()=>reject(tx.error||new Error('فشل حفظ عملية تحصيل الأقساط محليًا.'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء العملية؛ لم يتم اعتماد أي إيصال.'));
    });
  },

  async add(...args) { return this._withUserMutationLock(() => this._addUnlocked(...args)); },
  async addBatch(...args) { return this._withUserMutationLock(() => this._addBatchUnlocked(...args)); },
  async update(...args) { return this._withUserMutationLock(() => this._updateUnlocked(...args)); },
  async updateBatch(...args) { return this._withUserMutationLock(() => this._updateBatchUnlocked(...args)); },
  async delete(...args) { return this._withUserMutationLock(() => this._deleteUnlocked(...args)); },
  async applyInstallmentScheduleChange(...args) { return this._withUserMutationLock(() => this._applyInstallmentScheduleChangeUnlocked(...args)); },
  async applyInstallmentPaymentBatch(...args) { return this._withUserMutationLock(() => this._applyInstallmentPaymentBatchUnlocked(...args)); },
  async generateNextCode(name,prefix) { const rows=await this.getAll(name); let max=1000; rows.forEach(x=>{const m=String(x.code||'').match(/-(\d+)$/);if(m)max=Math.max(max,Number(m[1]));}); return `${prefix}-${max+1}`; },
  async generateNextInvoiceNo() { const rows=await this.getAll('sales'); let max=1000; rows.forEach(x=>{const m=String(x.invoiceNo||'').match(/-(\d+)$/);if(m)max=Math.max(max,Number(m[1]));}); return `INV-${max+1}`; },
  async generateNextTxCode() { return this.generateNextCode('transactions','TX'); },
  async checkAndSeedData() { await this.ensureReady(); return true; }
});
