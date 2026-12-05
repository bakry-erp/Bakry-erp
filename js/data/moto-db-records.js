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
async getAll(name) { await this.ensureReady(); return (await this.getStorageDriver().read(name, 'getAll')) || []; },
async getById(name,id) { await this.ensureReady(); return (await this.getStorageDriver().read(name, 'get', { key: Number(id) })) || null; },
  async getAllByIndex(name,indexName,key) {
    await this.ensureReady();
    const driver = this.getStorageDriver();
    if (!driver.hasIndex(name, indexName)) {
      const keyPath = ({ bySaleId: 'saleId', byStatus: 'status' })[indexName];
      const rows = await this.getAll(name);
      return keyPath ? rows.filter(row => row[keyPath] === key) : [];
    }
    return (await driver.read(name, 'getAllByIndex', { indexName, query: key })) || [];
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
    const results = await this.getStorageDriver().execute([{ store: name, method: 'add', value: data }]);
    const id = results[0];
    window.App?.invalidateDataSnapshot?.(name);
    await this._queueLocalChange(name, 'put', { ...data, id });
    return id;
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
    const writes = rows.map(row => ({ store: name, method: 'add', value: row }));
    const outboxChanges = cloudQueueAvailable ? rows.map(row => ({
      store: name, row, action: 'put', operationUuid: this.makeRecordUuid()
    })) : [];
    await this.getStorageDriver().commitBatch({
      writes,
      ...(cloudQueueAvailable ? {
        outbox: {
          changes: outboxChanges,
          coalesce: options.freshIdentities !== true,
          owner: operationMeta,
          inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
          now: new Date().toISOString()
        }
      } : {})
    });
    window.App?.invalidateDataSnapshot?.(name);
    if (cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(list => {
      window.__bakryPendingCount = list.length;
      window.CloudSync?.updateBadge?.();
      if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
    }).catch(() => {});
    return rows.map(row => row.id);
  },
  async _updateUnlocked(name,item) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const data={...item};
    if(item.id===undefined||item.id===null) throw new Error('معرّف السجل غير موجود');
    data.id=Number(item.id); data._cloudUuid ||= this.makeRecordUuid(); data._cloudRevision=Number(data._cloudRevision)||0;
    const results = await this.getStorageDriver().execute([{ store: name, method: 'put', value: data }]);
    window.App?.invalidateDataSnapshot?.(name);
    await this._queueLocalChange(name, 'put', data);
    return results[0];
  },
  async _updateBatchUnlocked(name,items) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const saved=[];
    (items||[]).forEach(item=>{ if(item.id!==undefined&&item.id!==null){const data={...item,id:Number(item.id)};data._cloudUuid ||= this.makeRecordUuid();data._cloudRevision=Number(data._cloudRevision)||0;saved.push(data);} });
    if (!saved.length) return true;
    await this.getStorageDriver().execute(saved.map(value => ({ store: name, method: 'put', value })));
    window.App?.invalidateDataSnapshot?.(name);
    for (const item of saved) await this._queueLocalChange(name, 'put', item);
    return true;
  },
  async _deleteUnlocked(name,id) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const prior=await this.getById(name,id);
    if (prior) { prior._cloudUuid ||= this.makeRecordUuid(); prior._cloudRevision=Number(prior._cloudRevision)||0; }
    await this.getStorageDriver().execute([{ store: name, method: 'delete', key: Number(id) }]);
    if(prior) window.App?.invalidateDataSnapshot?.(name);
    if(prior) await this._queueLocalChange(name, 'delete', prior);
    return true;
  },
  async _deleteSaleCascadeUnlocked({ sale, installments = [], transactions = [], collectionNotes = [], unit = null, deleteUnit = false } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!sale || !Number.isSafeInteger(Number(sale.id)) || Number(sale.id) <= 0) {
      throw new TypeError('فاتورة البيع غير صالحة للحذف؛ لم يتم تغيير أي بيانات.');
    }
    for (const [label, rows] of [['الأقساط', installments], ['المعاملات', transactions], ['ملاحظات التحصيل', collectionNotes]]) {
      if (!Array.isArray(rows)) throw new TypeError(`قائمة ${label} غير صالحة؛ لم يتم تغيير أي بيانات.`);
    }
    if (unit && (!Number.isSafeInteger(Number(unit.id)) || Number(unit.id) <= 0)) {
      throw new TypeError('قطعة المخزون المرتبطة بالفاتورة غير صالحة؛ لم يتم تغيير أي بيانات.');
    }
    if (deleteUnit && !unit) throw new Error('تعذر تأكيد قطعة البيع المباشر المراد حذفها؛ لم يتم تغيير أي بيانات.');

    const prepareRow = (row, label) => {
      if (!row || !Number.isSafeInteger(Number(row.id)) || Number(row.id) <= 0) {
        throw new TypeError(`يوجد سجل غير صالح ضمن ${label}؛ أوقفنا الحذف قبل الكتابة.`);
      }
      return {
        ...row,
        id: Number(row.id),
        _cloudUuid: row._cloudUuid || this.makeRecordUuid(),
        _cloudRevision: Number(row._cloudRevision) || 0
      };
    };
    const uniqueRows = rows => {
      const byId = new Map();
      for (const row of rows) {
        const prepared = prepareRow(row, 'السجلات المرتبطة');
        if (byId.has(prepared.id)) {
          throw new Error('يوجد معرّف تابع مكرر؛ أوقفنا الحذف قبل أي كتابة لمراجعة سلامة العلاقة.');
        }
        byId.set(prepared.id, prepared);
      }
      return [...byId.values()];
    };

    const preparedSale = prepareRow(sale, 'فاتورة البيع');
    const preparedInstallments = uniqueRows(installments);
    const preparedTransactions = uniqueRows(transactions);
    const preparedNotes = uniqueRows(collectionNotes);
    const preparedUnit = unit ? prepareRow(unit, 'قطعة المخزون') : null;

    // Guard the cascade at the storage boundary as well as in the UI caller.
    // A caller cannot accidentally include a note/installment belonging to another sale.
    for (const row of preparedInstallments) {
      if (Number(row.saleId) !== preparedSale.id) {
        throw new Error('يوجد قسط لا يتبع الفاتورة المحددة؛ أوقفنا الحذف قبل أي كتابة.');
      }
    }
    for (const row of preparedNotes) {
      if (Number(row.saleId) !== preparedSale.id) {
        throw new Error('توجد ملاحظة تحصيل لا تتبع الفاتورة المحددة؛ أوقفنا الحذف قبل أي كتابة.');
      }
    }
    if (preparedUnit && sale.unitId != null && Number(preparedUnit.id) !== Number(sale.unitId)) {
      throw new Error('قطعة المخزون لا تطابق الفاتورة المحددة؛ أوقفنا الحذف قبل أي كتابة.');
    }
    const writes = [
      { store: 'sales', method: 'delete', key: preparedSale.id },
      ...preparedInstallments.map(row => ({ store: 'installments', method: 'delete', key: row.id })),
      ...preparedTransactions.map(row => ({ store: 'transactions', method: 'delete', key: row.id })),
      ...preparedNotes.map(row => ({ store: 'collection_notes', method: 'delete', key: row.id }))
    ];
    const changes = [
      { store: 'sales', row: preparedSale, action: 'delete' },
      ...preparedInstallments.map(row => ({ store: 'installments', row, action: 'delete' })),
      ...preparedTransactions.map(row => ({ store: 'transactions', row, action: 'delete' })),
      ...preparedNotes.map(row => ({ store: 'collection_notes', row, action: 'delete' }))
    ];

    if (preparedUnit) {
      if (deleteUnit) {
        writes.push({ store: 'units', method: 'delete', key: preparedUnit.id });
        changes.push({ store: 'units', row: preparedUnit, action: 'delete' });
      } else {
        writes.push({ store: 'units', method: 'put', value: preparedUnit });
        changes.push({ store: 'units', row: preparedUnit, action: 'put' });
      }
    }

    const cloudQueueAvailable = Boolean(
      window.CloudSync?.isActive?.()
      || await this.getMeta('tenant_partition_id').catch(() => null)
      || window.CloudSync?.tenant?.id
    );
    const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
    const driver = this.getStorageDriver();
    if (typeof driver.commitBatch !== 'function') {
      throw new Error('محرك التخزين لا يدعم الحذف الذري للفاتورة ومتعلقاتها؛ أوقفنا العملية دون حذف متتابع قد يترك علاقات يتيمة.');
    }
    await driver.commitBatch({
      writes,
      ...(cloudQueueAvailable ? {
        outbox: {
          changes: changes.map(change => ({ ...change, operationUuid: this.makeRecordUuid() })),
          owner: operationMeta,
          inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
          now: new Date().toISOString()
        }
      } : {})
    });

    for (const name of ['sales', 'installments', 'transactions', 'collection_notes', ...(preparedUnit ? ['units'] : [])]) {
      window.App?.invalidateDataSnapshot?.(name);
    }
    if (cloudQueueAvailable) {
      Promise.resolve(window.MotoDB.getOutbox()).then(rows => {
        window.__bakryPendingCount = rows.length;
        window.CloudSync?.updateBadge?.();
        if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
      }).catch(() => {});
    }
    return {
      saleId: preparedSale.id,
      deletedInstallments: preparedInstallments.length,
      deletedTransactions: preparedTransactions.length,
      deletedCollectionNotes: preparedNotes.length,
      unitAction: !preparedUnit ? 'none' : deleteUnit ? 'deleted' : 'restored'
    };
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
    const clearStores=[...this.stores];
    await this.getStorageDriver().clearOperationalData({
      storesToClear: clearStores,
      preserveMetaKeys: ['tenant_partition_id','cloud_tenant_id','cloud_refresh_token','cloud_refresh_saved_at'],
      metaUpdates: [
        { key: 'tenant_partition_id', value: id },
        { key: 'cloud_tenant_id', value: id },
        { key: 'cloud_data_generation', value: String(Math.max(1,Number(remoteGeneration)||1)) }
      ]
    });
    clearStores.forEach(name=>window.App?.invalidateDataSnapshot?.(name));
    return true;
  },

  async clearAll(options = {}) {
    await this.ensureReady();
    // Preserve audit history, stable branch identities, local defaults, and
    // tenant/session markers. Pending branch/default changes remain queued.
    const protectedStores = new Set(['audit_logs', 'branches', 'defaults']);
    const clearStores = this.stores.filter(name => !protectedStores.has(name));
    const identityKeys = ['tenant_partition_id','cloud_tenant_id','cloud_data_generation','cloud_refresh_token','cloud_refresh_saved_at'];
    const metaUpdates = Array.isArray(options.metaUpdates) ? options.metaUpdates : [];
    await this.getStorageDriver().clearOperationalData({
      storesToClear: clearStores,
      preserveOutboxStoreNames: [...protectedStores],
      preserveMetaKeys: identityKeys,
      metaUpdates
    });
    clearStores.forEach(name => window.App?.invalidateDataSnapshot?.(name));
    return true;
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
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('معرّف المنشأة غير صالح؛ لم يتم مسح أي قاعدة محلية.');
    }
    const targetName = `bakry_erp_local_tenant_${id.replace(/-/g, '')}`;
    await this._switchDatabaseName(targetName);
    const existingPartition = await this.getMeta('tenant_partition_id').catch(() => null);
    const existingCloudTenant = await this.getMeta('cloud_tenant_id').catch(() => null);
    if ((existingPartition && String(existingPartition).toLowerCase() !== id) ||
        (existingCloudTenant && String(existingCloudTenant).toLowerCase() !== id)) {
      throw new Error('قاعدة البيانات المحلية المستهدفة تحمل معرّف منشأة مختلفًا؛ لم يتم مسح أي بيانات.');
    }
    const generation = Math.max(1, Number(remoteGeneration) || 1);
    await this.clearAll({ metaUpdates: [
      { key: 'tenant_partition_id', value: id },
      { key: 'cloud_tenant_id', value: id },
      { key: 'cloud_data_generation', value: String(generation) }
    ] });
    return { dbName: this.dbName, tenantId: id, dataGeneration: generation, clearedAfterServerVerification: true };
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
    const changes=[
      {store:'sales',row:preparedSale,action:'put'},
      ...preparedDeletes.map(row=>({store:'installments',row,action:'delete'})),
      ...preparedAdds.map(row=>({store:'installments',row,action:'put'}))
    ];
    const writes=[
      {store:'sales',method:'put',value:preparedSale},
      ...preparedDeletes.map(row=>({store:'installments',method:'delete',key:row.id})),
      ...preparedAdds.map(row=>({store:'installments',method:'add',value:row}))
    ];
    await this.getStorageDriver().commitBatch({
      writes,
      ...(cloudQueueAvailable ? { outbox: {
        changes: changes.map(change=>({...change,operationUuid:this.makeRecordUuid()})),
        owner: operationMeta,
        inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
        now: new Date().toISOString()
      } } : {})
    });
    window.App?.invalidateDataSnapshot?.('sales');
    window.App?.invalidateDataSnapshot?.('installments');
    if(cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows=>{
      window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();if(window.CloudSync?.isActive?.())window.CloudSync.schedule?.(250);
    }).catch(()=>{});
    return {sale:preparedSale,deletedInstallments:preparedDeletes,installments:preparedAdds};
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
    const changes=[
      ...preparedInstallments.map(row=>({store:'installments',row,action:'put'})),
      ...preparedTransactions.map(row=>({store:'transactions',row,action:'put'})),
      ...preparedUpdatedTransactions.map(row=>({store:'transactions',row,action:'put'})),
      ...preparedDeletedTransactions.map(row=>({store:'transactions',row,action:'delete'})),
      ...(preparedSale?[{store:'sales',row:preparedSale,action:'put'}]:[])
    ];
    const writes=[
      ...preparedInstallments.map(value=>({store:'installments',method:'put',value})),
      ...preparedTransactions.map(value=>({store:'transactions',method:'add',value})),
      ...preparedUpdatedTransactions.map(value=>({store:'transactions',method:'put',value})),
      ...preparedDeletedTransactions.map(row=>({store:'transactions',method:'delete',key:row.id})),
      ...(preparedSale?[{store:'sales',method:'put',value:preparedSale}]:[])
    ];
    await this.getStorageDriver().commitBatch({
      writes,
      ...(cloudQueueAvailable ? { outbox: {
        changes: changes.map(change=>({...change,operationUuid:this.makeRecordUuid()})),
        owner: operationMeta,
        inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
        now: new Date().toISOString()
      } } : {})
    });
    window.App?.invalidateDataSnapshot?.('installments');
    if(preparedTransactions.length || preparedUpdatedTransactions.length || preparedDeletedTransactions.length) window.App?.invalidateDataSnapshot?.('transactions');
    if(preparedSale) window.App?.invalidateDataSnapshot?.('sales');
    if(cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows=>{
      window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();if(window.CloudSync?.isActive?.())window.CloudSync.schedule?.(250);
    }).catch(()=>{});
    return { installments: preparedInstallments, transactions: preparedTransactions, updatedTransactions: preparedUpdatedTransactions, deletedTransactions: preparedDeletedTransactions, sale: preparedSale };
  },

  async add(...args) { return this._withUserMutationLock(() => this._addUnlocked(...args)); },
  async addBatch(...args) { return this._withUserMutationLock(() => this._addBatchUnlocked(...args)); },
  async update(...args) { return this._withUserMutationLock(() => this._updateUnlocked(...args)); },
  async updateBatch(...args) { return this._withUserMutationLock(() => this._updateBatchUnlocked(...args)); },
  async delete(...args) { return this._withUserMutationLock(() => this._deleteUnlocked(...args)); },
  async deleteSaleCascade(...args) { return this._withUserMutationLock(() => this._deleteSaleCascadeUnlocked(...args)); },
  async applyInstallmentScheduleChange(...args) { return this._withUserMutationLock(() => this._applyInstallmentScheduleChangeUnlocked(...args)); },
  async applyInstallmentPaymentBatch(...args) { return this._withUserMutationLock(() => this._applyInstallmentPaymentBatchUnlocked(...args)); },
  async generateNextCode(name,prefix) { const rows=await this.getAll(name); let max=1000; rows.forEach(x=>{const m=String(x.code||'').match(/-(\d+)$/);if(m)max=Math.max(max,Number(m[1]));}); return `${prefix}-${max+1}`; },
  async generateNextInvoiceNo() { const rows=await this.getAll('sales'); let max=1000; rows.forEach(x=>{const m=String(x.invoiceNo||'').match(/-(\d+)$/);if(m)max=Math.max(max,Number(m[1]));}); return `INV-${max+1}`; },
  async generateNextTxCode() { return this.generateNextCode('transactions','TX'); },
  async checkAndSeedData() { await this.ensureReady(); return true; }
});
