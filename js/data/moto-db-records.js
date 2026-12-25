/* SQLite-only CRUD, indexed reads, transactional audit and record maintenance. */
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
    if (window.BakryLocalLicense?.shouldEnforceLocalMode?.() && !window.BakryLocalLicense?.canWriteSync?.()) {
      throw new Error('الاشتراك المحلي غير مفعل أو منتهٍ. البرنامج يعمل بوضع القراءة فقط؛ لم يتم حفظ أي تعديل. فعّل اشتراكاً محلياً صالحاً للمتابعة.');
    }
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
  _activeAuditRole() {
    try { if (typeof currentRole !== 'undefined' && currentRole) return String(currentRole); } catch (_) {}
    try { if (window.currentRole) return String(window.currentRole); } catch (_) {}
    return 'admin';
  },
  _createAutomaticAudit(name, method, rows, options = {}) {
    if (String(name) === 'audit_logs') return null;
    const records = (Array.isArray(rows) ? rows : [rows]).filter(Boolean);
    if (!records.length) return null;
    const labels = {
      customers: { add: 'إضافة عميل', put: 'تعديل عميل', delete: 'حذف عميل' },
      guarantors: { add: 'إضافة ضامن', put: 'تعديل ضامن', delete: 'حذف ضامن' },
      suppliers: { add: 'إضافة مورد', put: 'تعديل مورد', delete: 'حذف مورد' },
      products: { add: 'إضافة موديل', put: 'تعديل موديل', delete: 'حذف موديل' },
      units: { add: 'إضافة مكنة', put: 'تعديل مكنة', delete: 'حذف مكنة' },
      sales: { add: 'تسجيل فاتورة بيع', put: 'تعديل فاتورة', delete: 'حذف فاتورة' },
      installments: { add: 'إنشاء قسط', put: 'تعديل قسط', delete: 'حذف قسط' },
      transactions: { add: 'حركة خزينة', put: 'تعديل حركة خزينة', delete: 'حذف حركة خزينة' },
      supplier_dues: { add: 'تسجيل مديونية مورد', put: 'تعديل مديونية مورد', delete: 'حذف مديونية مورد' },
      collection_notes: { add: 'إضافة ملاحظة تحصيل', put: 'تعديل ملاحظة تحصيل', delete: 'حذف ملاحظة تحصيل' },
      branches: { add: 'إضافة فرع', put: 'تعديل فرع', delete: 'حذف فرع' },
      defaults: { add: 'إضافة إعداد افتراضي', put: 'تعديل إعداد افتراضي', delete: 'حذف إعداد افتراضي' },
      traffic: { add: 'إضافة سجل مرور', put: 'تعديل سجل مرور', delete: 'حذف سجل مرور' },
      notifications: { add: 'إنشاء إشعار', put: 'تعديل إشعار', delete: 'حذف إشعار' },
      outgoing_records: { add: 'إضافة رقم صادر', put: 'تعديل رقم صادر', delete: 'حذف رقم صادر' },
      purchases: { add: 'تسجيل فاتورة مشتريات', put: 'تعديل فاتورة مشتريات', delete: 'حذف فاتورة مشتريات' },
      purchase_items: { add: 'إضافة بند مشتريات', put: 'تعديل بند مشتريات', delete: 'حذف بند مشتريات' },
      sale_guarantors: { add: 'ربط ضامن بفاتورة', put: 'تعديل ربط ضامن', delete: 'إلغاء ربط ضامن' },
      cases_records: { add: 'إضافة قضية', put: 'تعديل قضية', delete: 'حذف قضية' }
    };
    const action = String(options.action || labels[name]?.[method] || `${method} ${name}`);
    const ids = records.map(row => Number(row.id)).filter(id => Number.isSafeInteger(id) && id > 0);
    const names = {
      customers: 'العملاء', guarantors: 'الضامنين', suppliers: 'الموردين', products: 'الموديلات', units: 'المخزون',
      sales: 'المبيعات', installments: 'الأقساط', transactions: 'الخزينة', supplier_dues: 'مديونيات الموردين',
      collection_notes: 'ملاحظات التحصيل', branches: 'الفروع', defaults: 'الإعدادات', traffic: 'المرور',
      notifications: 'الإشعارات', outgoing_records: 'سجل الصادر', purchases: 'المشتريات', purchase_items: 'بنود المشتريات',
      sale_guarantors: 'ضمانات الفواتير', cases_records: 'القضايا'
    };
    const entityText = ids.length === 1 ? `المعرف ${ids[0]}` : `${ids.length} سجلًا`;
    const sample = records[0] || {};
    const context = {
      sales: [sample.invoiceNo ? `الفاتورة ${sample.invoiceNo}` : '', sample.salePrice != null ? `القيمة ${Number(sample.salePrice).toLocaleString('en-US')} ج.م` : '', sample.type ? `النوع ${sample.type}` : ''],
      installments: [sample.installmentNumber != null ? `القسط رقم ${sample.installmentNumber}` : '', sample.saleId != null ? `الفاتورة الداخلية ${sample.saleId}` : '', sample.amount != null ? `القيمة ${Number(sample.amount).toLocaleString('en-US')} ج.م` : '', sample.status || sample.paymentStatus || ''],
      transactions: [sample.code ? `الإيصال ${sample.code}` : '', sample.type || '', sample.category || '', sample.amount != null ? `القيمة ${Number(sample.amount).toLocaleString('en-US')} ج.م` : ''],
      customers: [sample.code ? `كود العميل ${sample.code}` : ''],
      suppliers: [sample.code ? `كود المورد ${sample.code}` : ''],
      products: [sample.code ? `كود الموديل ${sample.code}` : '', sample.brand || sample.name || ''],
      units: [sample.chassis ? `الشاسيه ${sample.chassis}` : '', sample.motor ? `الموتور ${sample.motor}` : '', sample.status || ''],
      supplier_dues: [sample.invoiceNo ? `الفاتورة ${sample.invoiceNo}` : '', sample.amount != null ? `القيمة ${Number(sample.amount).toLocaleString('en-US')} ج.م` : '', sample.status || '']
    }[name] || [];
    const contextText = context.map(value => String(value || '').trim()).filter(Boolean).join(' — ');
    const details = String(options.details || `${action} في قسم ${names[name] || name} (${entityText})${contextText ? ` — ${contextText}` : ''}.`);
    const now = new Date();
    const timestamp = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
    return {
      id: this.makeCloudLocalId(), timestamp, user: this._activeAuditRole(),
      accountCategory: this._activeAuditRole(), accountType: this._activeAuditRole(), role: this._activeAuditRole(),
      action, details,
      moduleId: String(name), entityKind: String(name), entityId: ids.length === 1 ? String(ids[0]) : null,
      entityIds: ids.map(id => ({ store: String(name), id })), correlationId: options.correlationId || this.makeRecordUuid(),
      operationOutcome: 'success', auditSource: 'sqlite-mutation-transaction',
      _cloudUuid: this.makeRecordUuid(), _cloudRevision: 0
    };
  },
  _rememberAutomaticAudit(row) {
    if (!row) return;
    const queue = window.__bakryRecentSqliteAudits || (window.__bakryRecentSqliteAudits = []);
    queue.push({ id: row.id, action: row.action, timestampMs: Date.now(), consumed: false });
    if (queue.length > 50) queue.splice(0, queue.length - 50);
  },
  _auditWrite(row) { return row ? { store: 'audit_logs', method: 'add', value: row } : null; },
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
    if (!window.CloudSync?.isActive?.() || !row) return;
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
    const audit = this._createAutomaticAudit(name, 'add', data);
    const writes = [{ store: name, method: 'add', value: data }];
    const auditWrite = this._auditWrite(audit); if (auditWrite) writes.push(auditWrite);
    await this.getStorageDriver().commitBatch({ writes });
    this._rememberAutomaticAudit(audit);
    const id = data.id;
    window.App?.invalidateDataSnapshot?.(name);
    if (audit) window.App?.invalidateDataSnapshot?.('audit_logs');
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
    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta=cloudQueueAvailable?await this._cloudOperationDeviceMeta():{};
    const audit = this._createAutomaticAudit(name, 'add', rows, { details: `إضافة دفعة من ${rows.length} سجلًا إلى قسم ${name}.` });
    const writes = rows.map(row => ({ store: name, method: 'add', value: row }));
    const auditWrite = this._auditWrite(audit); if (auditWrite) writes.push(auditWrite);
    const outboxChanges = cloudQueueAvailable ? rows.map(row => ({ store: name, row, action: 'put', operationUuid: this.makeRecordUuid() })) : [];
    if (cloudQueueAvailable && audit) outboxChanges.push({ store: 'audit_logs', row: audit, action: 'put', operationUuid: this.makeRecordUuid() });
    await this.getStorageDriver().commitBatch({
      writes,
      ...(cloudQueueAvailable ? { outbox: {
        changes: outboxChanges,
        coalesce: options.freshIdentities !== true,
        owner: operationMeta,
        inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
        now: new Date().toISOString()
      } } : {})
    });
    this._rememberAutomaticAudit(audit);
    window.App?.invalidateDataSnapshot?.(name);
    if (audit) window.App?.invalidateDataSnapshot?.('audit_logs');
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
    const audit = this._createAutomaticAudit(name, 'put', data);
    const writes = [{ store: name, method: 'put', value: data }];
    const auditWrite = this._auditWrite(audit); if (auditWrite) writes.push(auditWrite);
    await this.getStorageDriver().commitBatch({ writes });
    this._rememberAutomaticAudit(audit);
    window.App?.invalidateDataSnapshot?.(name);
    if (audit) window.App?.invalidateDataSnapshot?.('audit_logs');
    await this._queueLocalChange(name, 'put', data);
    return data.id;
  },
  async _updateBatchUnlocked(name,items) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const saved=[];
    (items||[]).forEach(item=>{ if(item.id!==undefined&&item.id!==null){const data={...item,id:Number(item.id)};data._cloudUuid ||= this.makeRecordUuid();data._cloudRevision=Number(data._cloudRevision)||0;saved.push(data);} });
    if (!saved.length) return true;
    const audit = this._createAutomaticAudit(name, 'put', saved, { details: `تعديل دفعة من ${saved.length} سجلًا في قسم ${name}.` });
    const writes = saved.map(value => ({ store: name, method: 'put', value }));
    const auditWrite = this._auditWrite(audit); if (auditWrite) writes.push(auditWrite);
    await this.getStorageDriver().commitBatch({ writes });
    this._rememberAutomaticAudit(audit);
    window.App?.invalidateDataSnapshot?.(name);
    if (audit) window.App?.invalidateDataSnapshot?.('audit_logs');
    for (const item of saved) await this._queueLocalChange(name, 'put', item);
    return true;
  },
  async _deleteUnlocked(name,id) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const prior=await this.getById(name,id);
    if (prior) { prior._cloudUuid ||= this.makeRecordUuid(); prior._cloudRevision=Number(prior._cloudRevision)||0; }
    const audit = prior ? this._createAutomaticAudit(name, 'delete', prior) : null;
    const writes = [{ store: name, method: 'delete', key: Number(id) }];
    const auditWrite = this._auditWrite(audit); if (auditWrite) writes.push(auditWrite);
    await this.getStorageDriver().commitBatch({ writes });
    this._rememberAutomaticAudit(audit);
    if(prior) window.App?.invalidateDataSnapshot?.(name);
    if (audit) window.App?.invalidateDataSnapshot?.('audit_logs');
    if(prior) await this._queueLocalChange(name, 'delete', prior);
    return true;
  },
  async _returnSaleInvoiceUnlocked({ sale, installments = [], transactions = [], legacyTransactions = [], collectionNotes = [], saleGuarantors = [], linkedCases = [], linkedTraffic = [], unit = null, refundTransaction = null, refundAmount = 0, returnToken = '', returnedAt = new Date().toISOString() } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!sale || !Number.isSafeInteger(Number(sale.id)) || Number(sale.id) <= 0) {
      throw new TypeError('فاتورة البيع غير صالحة للمرتجع؛ لم يتم تغيير أي بيانات.');
    }
    for (const [label, rows] of [['الأقساط', installments], ['المعاملات', transactions], ['الحركات التاريخية', legacyTransactions], ['ملاحظات التحصيل', collectionNotes], ['ضمانات الفاتورة', saleGuarantors], ['القضايا المرتبطة', linkedCases], ['سجلات المرور المرتبطة', linkedTraffic]]) {
      if (!Array.isArray(rows)) throw new TypeError(`قائمة ${label} غير صالحة؛ لم يتم تغيير أي بيانات.`);
    }
    const normalizedRefund = Math.round(Number(refundAmount) * 100) / 100;
    if (!Number.isFinite(normalizedRefund) || normalizedRefund < 0) throw new TypeError('قيمة المرتجع المالي غير صالحة.');
    const invoiceNo = String(sale.invoiceNo || '').trim().toUpperCase();
    const token = String(returnToken || '').trim();
    if (!/^INV-[A-Z0-9-]+$/.test(invoiceNo) || !token) throw new Error('رقم الفاتورة أو معرف عملية المرتجع غير صالح.');
    if (normalizedRefund > 0 && !refundTransaction) throw new Error('لا يوجد سند صرف للمرتجع؛ أوقفنا العملية دون تغيير البيانات.');
    if (normalizedRefund === 0 && refundTransaction) throw new Error('لا يمكن إنشاء سند مرتجع بمبلغ صفر.');

    const prepareRow = (row, label) => {
      if (!row || !Number.isSafeInteger(Number(row.id)) || Number(row.id) <= 0) {
        throw new TypeError(`يوجد سجل غير صالح ضمن ${label}؛ أوقفنا المرتجع قبل الكتابة.`);
      }
      return { ...row, id: Number(row.id), _cloudUuid: row._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(row._cloudRevision) || 0 };
    };
    const uniqueRows = (rows, label) => {
      const map = new Map();
      for (const row of rows) {
        const prepared = prepareRow(row, label);
        if (map.has(prepared.id)) throw new Error(`يوجد معرّف مكرر ضمن ${label}؛ أوقفنا المرتجع قبل أي كتابة.`);
        map.set(prepared.id, prepared);
      }
      return [...map.values()].sort((a,b) => a.id - b.id);
    };
    const preparedSale = prepareRow(sale, 'الفاتورة');
    const preparedInstallments = uniqueRows(installments, 'الأقساط');
    const installmentIds = new Set(preparedInstallments.map(row => row.id));
    const preparedTransactions = uniqueRows(transactions, 'حركات الخزينة');
    const preparedLegacyTransactions = uniqueRows(legacyTransactions, 'الحركات التاريخية');
    const transactionIds = new Set(preparedTransactions.map(row => row.id));
    for (const row of preparedLegacyTransactions) {
      if (transactionIds.has(row.id)) throw new Error('حركة تاريخية مكررة ضمن طلب المرتجع؛ لم يتم تغيير أي بيانات.');
    }
    const allPreparedTransactions = [...preparedTransactions, ...preparedLegacyTransactions].sort((a,b) => a.id-b.id);
    const preparedNotes = uniqueRows(collectionNotes, 'ملاحظات التحصيل');
    const preparedSaleGuarantors = uniqueRows(saleGuarantors, 'روابط الضامنين');
    const preparedCases = uniqueRows(linkedCases, 'القضايا المرتبطة');
    const preparedTraffic = uniqueRows(linkedTraffic, 'سجلات المرور');
    const allSales = await this.getAll('sales');
    const relatedSales = allSales.filter(row => Number(row.unitId) === Number(preparedSale.unitId) && Number(row.id) !== preparedSale.id);
    if (relatedSales.length) throw new Error('قطعة المخزون مرتبطة بفاتورة بيع أخرى؛ أوقفنا المرتجع لحماية المخزون.');

    let preparedUnit = null;
    if (unit) {
      preparedUnit = prepareRow(unit, 'قطعة المخزون');
      if (preparedSale.unitId == null || Number(preparedUnit.id) !== Number(preparedSale.unitId)) {
        throw new Error('قطعة المخزون لا تطابق الفاتورة المحددة؛ أوقفنا المرتجع.');
      }
      preparedUnit = {
        ...preparedUnit,
        status: 'متاح',
        soldPrice: null,
        soldDate: null,
        saleId: null,
        soldSaleId: null,
        soldInvoiceNo: null
      };
    } else if (preparedSale.unitId != null) {
      throw new Error('الدراجة المرتبطة بالفاتورة غير موجودة في المخزون؛ أوقفنا المرتجع حتى لا نفقد بيانات الشاسيه والموتور.');
    }

    for (const row of preparedInstallments) if (Number(row.saleId) !== preparedSale.id) throw new Error('يوجد قسط لا يتبع الفاتورة المحددة؛ أوقفنا المرتجع.');
    for (const row of preparedNotes) {
      if (Number(row.saleId) !== preparedSale.id && !installmentIds.has(Number(row.installmentId))) {
        throw new Error('توجد ملاحظة تحصيل لا تتبع الفاتورة أو أقساطها؛ أوقفنا المرتجع.');
      }
    }
    for (const row of preparedSaleGuarantors) if (Number(row.saleId) !== preparedSale.id) throw new Error('يوجد رابط ضامن لا يتبع الفاتورة المحددة.');
    for (const row of preparedCases) if (Number(row.linkedSaleId) !== preparedSale.id || String(row.partyType || '') !== 'guarantor') throw new Error('يوجد سجل قضية لا يرتبط كضامن بالفاتورة المحددة.');
    for (const row of preparedTraffic) if (Number(row.saleId) !== preparedSale.id) throw new Error('يوجد مستند مرور لا يرتبط بالفاتورة المحددة.');

    const reversalRows = allPreparedTransactions.map(row => ({
      ...row,
      saleId: null,
      installmentId: null,
      originalSaleId: Number(row.saleId) || preparedSale.id,
      originalInstallmentId: Number(row.installmentId) || null,
      originalInvoiceNo: invoiceNo,
      returnSaleId: preparedSale.id,
      returnToken: token,
      returnStatus: 'preserved-original-history',
      sourceKind: 'invoice_return_history',
      sourceId: token
    }));
    const preparedRefund = refundTransaction ? prepareRow(refundTransaction, 'سند المرتجع المالي') : null;
    if (preparedRefund) {
      if (String(preparedRefund.type || preparedRefund.transactionType || '') !== 'صرف' || String(preparedRefund.category || '') !== 'مرتجع فاتورة' ||
          Math.abs(Number(preparedRefund.amount) - normalizedRefund) > 0.005 || Number(preparedRefund.returnSaleId) !== preparedSale.id ||
          String(preparedRefund.returnToken || '') !== token) {
        throw new Error('بيانات سند المرتجع لا تطابق مبلغ الفاتورة أو معرف العملية؛ أوقفنا الحفظ.');
      }
    }

    const detachedCases = preparedCases.map(row => ({
      ...row, linkedSaleId: null, guarantorSlot: null,
      linkedLabel: 'ضامن — تم فك ارتباط الفاتورة المرتجعة؛ بيانات القضية محفوظة بشكل مستقل'
    }));
    const detachedTraffic = preparedTraffic.map(row => ({
      ...row, saleId: null,
      linkNote: row.linkNote || 'تم الاحتفاظ بمستند المرور وفك ارتباطه بالفاتورة المرتجعة.'
    }));
    const returnAudit = this._createAutomaticAudit('sales', 'delete', preparedSale, {
      action: 'مرتجع فاتورة وإلغاء العقد',
      details: `مرتجع الفاتورة ${invoiceNo}: إعادة قطعة المخزون ${preparedUnit ? preparedUnit.id : 'غير محددة'} إلى الحالة متاح، وإلغاء ${preparedInstallments.length} قسط، وحفظ ${allPreparedTransactions.length} حركة خزينة تاريخية كما هي من حيث القيمة، وإضافة سند صرف مرتجع بقيمة ${normalizedRefund.toFixed(2)} ج.م. تم الاحتفاظ بملفات العميل والضامنين.`
    });
    if (returnAudit) {
      returnAudit.invoiceReturnSnapshot = {
        returnToken: token,
        invoiceNo,
        sale: preparedSale,
        installments: preparedInstallments,
        originalTransactions: allPreparedTransactions,
        collectionNotes: preparedNotes,
        saleGuarantors: preparedSaleGuarantors,
        detachedCases,
        detachedTraffic,
        unitBefore: unit ? prepareRow(unit, 'قطعة المخزون قبل المرتجع') : null,
        unitAfter: preparedUnit,
        refundAmount: normalizedRefund,
        refundTransaction: preparedRefund,
        returnedAt
      };
    }

    const writes = [
      ...reversalRows.map(row => ({ store: 'transactions', method: 'put', value: row })),
      ...(preparedRefund ? [{ store: 'transactions', method: 'add', value: preparedRefund }] : []),
      ...detachedCases.map(row => ({ store: 'cases_records', method: 'put', value: row })),
      ...detachedTraffic.map(row => ({ store: 'traffic', method: 'put', value: row })),
      ...(preparedUnit ? [{ store: 'units', method: 'put', value: preparedUnit }] : []),
      { store: 'sales', method: 'delete', key: preparedSale.id }
    ];
    if (returnAudit) writes.push({ store: 'audit_logs', method: 'add', value: returnAudit });

    const changes = [
      ...reversalRows.map(row => ({ store: 'transactions', row, action: 'put' })),
      ...(preparedRefund ? [{ store: 'transactions', row: preparedRefund, action: 'put' }] : []),
      ...preparedNotes.map(row => ({ store: 'collection_notes', row, action: 'delete' })),
      ...preparedInstallments.map(row => ({ store: 'installments', row, action: 'delete' })),
      ...preparedSaleGuarantors.map(row => ({ store: 'sale_guarantors', row, action: 'delete' })),
      ...detachedCases.map(row => ({ store: 'cases_records', row, action: 'put' })),
      ...detachedTraffic.map(row => ({ store: 'traffic', row, action: 'put' })),
      ...(preparedUnit ? [{ store: 'units', row: preparedUnit, action: 'put' }] : []),
      { store: 'sales', row: preparedSale, action: 'delete' }
    ];
    if (returnAudit) changes.push({ store: 'audit_logs', row: returnAudit, action: 'put' });

    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
    const driver = this.getStorageDriver();
    if (typeof driver.commitBatch !== 'function') throw new Error('محرك SQLite لا يدعم معاملة المرتجع الذرية؛ لم يتم تغيير أي بيانات.');
    await driver.commitBatch({
      writes,
      financialCascade: {
        type: 'sale-invoice-return-v1',
        saleId: preparedSale.id,
        invoiceNo,
        customerId: Number(preparedSale.customerId),
        unitId: preparedUnit ? preparedUnit.id : null,
        installmentIds: preparedInstallments.map(row => row.id),
        transactionIds: allPreparedTransactions.map(row => row.id),
        legacyTransactionIds: preparedLegacyTransactions.map(row => row.id),
        collectionNoteIds: preparedNotes.map(row => row.id),
        saleGuarantorIds: preparedSaleGuarantors.map(row => row.id),
        refundAmount: normalizedRefund,
        refundTransactionId: preparedRefund ? preparedRefund.id : null,
        auditLogId: returnAudit?.id ?? null,
        returnToken: token,
        returnedAt
      },
      ...(cloudQueueAvailable ? { outbox: {
        changes: changes.map(change => ({ ...change, operationUuid: this.makeRecordUuid() })),
        owner: operationMeta,
        inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
        now: returnedAt
      } } : {})
    });
    this._rememberAutomaticAudit(returnAudit);

    for (const name of ['sales', 'installments', 'transactions', 'collection_notes', 'sale_guarantors', 'audit_logs', 'cases_records', 'traffic', ...(preparedUnit ? ['units'] : [])]) {
      window.App?.invalidateDataSnapshot?.(name);
    }
    if (cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows => {
      window.__bakryPendingCount = rows.length;
      window.CloudSync?.updateBadge?.();
      if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
    }).catch(() => {});
    return {
      saleId: preparedSale.id,
      invoiceNo,
      refundAmount: normalizedRefund,
      refundTransactionId: preparedRefund?.id ?? null,
      preservedTransactions: allPreparedTransactions.length,
      preservedLegacyTransactions: preparedLegacyTransactions.length,
      deletedInstallments: preparedInstallments.length,
      deletedCollectionNotes: preparedNotes.length,
      deletedSaleGuarantors: preparedSaleGuarantors.length,
      restoredUnitId: preparedUnit?.id ?? null,
      unlinkedCases: detachedCases.length,
      unlinkedTraffic: detachedTraffic.length,
      preservedCustomer: true,
      preservedGuarantors: true
    };
  },

  async _cancelSaleInvoiceCompletelyUnlocked({ sale, installments = [], transactions = [], legacyTransactions = [], collectionNotes = [], saleGuarantors = [], linkedCases = [], linkedTraffic = [], unit = null, cancelToken = '', cancelledAt = new Date().toISOString() } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!sale || !Number.isSafeInteger(Number(sale.id)) || Number(sale.id) <= 0) throw new TypeError('فاتورة البيع غير صالحة للإلغاء الشامل.');
    for (const [label, rows] of [['الأقساط',installments],['الحركات المالية',transactions],['الحركات التاريخية',legacyTransactions],['ملاحظات التحصيل والوعود',collectionNotes],['روابط الضامنين',saleGuarantors],['القضايا المرتبطة',linkedCases],['سجلات المرور المرتبطة',linkedTraffic]]) {
      if (!Array.isArray(rows)) throw new TypeError(`قائمة ${label} غير صالحة؛ لم يتم تغيير أي بيانات.`);
    }
    const invoiceNo = String(sale.invoiceNo || '').trim().toUpperCase();
    const token = String(cancelToken || '').trim();
    if (!/^INV-[A-Z0-9-]+$/.test(invoiceNo) || !token) throw new Error('رقم الفاتورة أو معرف عملية الإلغاء غير صالح.');
    const prepareRow = (row,label) => {
      if (!row || !Number.isSafeInteger(Number(row.id)) || Number(row.id) <= 0) throw new TypeError(`يوجد سجل غير صالح ضمن ${label}؛ أوقفنا العملية قبل الكتابة.`);
      return { ...row, id:Number(row.id), _cloudUuid:row._cloudUuid || this.makeRecordUuid(), _cloudRevision:Number(row._cloudRevision)||0 };
    };
    const uniqueRows = (rows,label) => {
      const map = new Map();
      for (const row of rows) { const prepared=prepareRow(row,label); if(map.has(prepared.id)) throw new Error(`يوجد معرّف مكرر ضمن ${label}.`); map.set(prepared.id,prepared); }
      return [...map.values()].sort((a,b)=>a.id-b.id);
    };
    const preparedSale=prepareRow(sale,'الفاتورة');
    const preparedInstallments=uniqueRows(installments,'الأقساط');
    const preparedTransactions=uniqueRows(transactions,'حركات الخزينة');
    const preparedLegacy=uniqueRows(legacyTransactions,'الحركات التاريخية');
    const txIds=new Set(preparedTransactions.map(row=>row.id));
    if(preparedLegacy.some(row=>txIds.has(row.id))) throw new Error('توجد حركة مالية مكررة بين الحركات المباشرة والتاريخية؛ أوقفنا العملية.');
    const allTransactions=[...preparedTransactions,...preparedLegacy].sort((a,b)=>a.id-b.id);
    const preparedNotes=uniqueRows(collectionNotes,'ملاحظات التحصيل والوعود');
    const preparedGuarantors=uniqueRows(saleGuarantors,'روابط الضامنين');
    const preparedCases=uniqueRows(linkedCases,'القضايا المرتبطة');
    const preparedTraffic=uniqueRows(linkedTraffic,'سجلات المرور');
    const installmentIds=new Set(preparedInstallments.map(row=>row.id));
    for(const row of preparedInstallments) if(Number(row.saleId)!==preparedSale.id) throw new Error('يوجد قسط لا يتبع الفاتورة المحددة؛ أوقفنا الإلغاء.');
    for(const row of preparedNotes) if(Number(row.saleId)!==preparedSale.id && !installmentIds.has(Number(row.installmentId))) throw new Error('توجد ملاحظة أو وعد سداد لا يتبع الفاتورة؛ أوقفنا الإلغاء لحماية بيانات أخرى.');
    for(const row of preparedGuarantors) if(Number(row.saleId)!==preparedSale.id) throw new Error('رابط ضامن لا يتبع الفاتورة المحددة.');
    for(const row of preparedCases) if(Number(row.linkedSaleId)!==preparedSale.id || String(row.partyType||'')!=='guarantor') throw new Error('سجل قضية غير مرتبط كضامن بهذه الفاتورة.');
    for(const row of preparedTraffic) if(Number(row.saleId)!==preparedSale.id) throw new Error('مستند مرور لا يتبع الفاتورة المحددة.');

    const allSales=await this.getAll('sales');
    if(allSales.some(row=>Number(row.id)!==preparedSale.id && String(row.invoiceNo||'').trim().toUpperCase()===invoiceNo)) throw new Error('رقم الفاتورة مستخدم في فاتورة أخرى؛ أوقفنا الإلغاء لحماية السجلات.');
    if(allSales.some(row=>Number(row.id)!==preparedSale.id && Number(row.unitId)===Number(preparedSale.unitId))) throw new Error('قطعة المخزون مرتبطة بفاتورة بيع أخرى؛ أوقفنا الإلغاء.');
    let preparedUnit=null;
    if(unit){
      preparedUnit=prepareRow(unit,'قطعة المخزون');
      if(preparedSale.unitId==null || preparedUnit.id!==Number(preparedSale.unitId)) throw new Error('قطعة المخزون لا تطابق الفاتورة المحددة.');
      preparedUnit={...preparedUnit,status:'متاح',soldPrice:null,soldDate:null,saleId:null,soldSaleId:null,soldInvoiceNo:null};
    } else if(preparedSale.unitId!=null) throw new Error('الدراجة المرتبطة بالفاتورة غير موجودة في المخزون؛ لم ننفذ الإلغاء.');

    const detachedCases=preparedCases.map(row=>({...row,linkedSaleId:null,guarantorSlot:null,linkedLabel:'ضامن — تم فك ارتباط الفاتورة الملغاة؛ بيانات القضية محفوظة بشكل مستقل'}));
    const detachedTraffic=preparedTraffic.map(row=>({...row,saleId:null,linkNote:row.linkNote||'تم الاحتفاظ بمستند المرور وفك ارتباطه بالفاتورة الملغاة.'}));
    const audit=this._createAutomaticAudit('sales','delete',preparedSale,{
      action:'إلغاء شامل للفاتورة وإعادة الإدخال',
      details:`إلغاء شامل للفاتورة ${invoiceNo}: حذف ${allTransactions.length} حركة خزينة و${preparedInstallments.length} قسط و${preparedNotes.length} ملاحظة/وعد سداد، وإعادة قطعة المخزون ${preparedUnit?.id||'غير محددة'} إلى الحالة متاح. تم حفظ لقطة تدقيق كاملة والاحتفاظ بملفات العميل والضامنين.`
    });
    if(!audit) throw new Error('تعذر إنشاء سجل التدقيق الإلزامي؛ لم يتم تغيير أي بيانات.');
    audit.invoiceFullCancelSnapshot={
      cancelToken:token,invoiceNo,sale:preparedSale,installments:preparedInstallments,
      originalTransactions:allTransactions,collectionNotes:preparedNotes,saleGuarantors:preparedGuarantors,
      detachedCases,detachedTraffic,unitBefore:unit?prepareRow(unit,'قطعة المخزون قبل الإلغاء'):null,
      unitAfter:preparedUnit,cancelledAt
    };

    const writes=[
      ...allTransactions.map(row=>({store:'transactions',method:'delete',key:row.id})),
      ...preparedNotes.map(row=>({store:'collection_notes',method:'delete',key:row.id})),
      ...preparedInstallments.map(row=>({store:'installments',method:'delete',key:row.id})),
      ...preparedGuarantors.map(row=>({store:'sale_guarantors',method:'delete',key:row.id})),
      ...detachedCases.map(row=>({store:'cases_records',method:'put',value:row})),
      ...detachedTraffic.map(row=>({store:'traffic',method:'put',value:row})),
      ...(preparedUnit?[{store:'units',method:'put',value:preparedUnit}]:[]),
      {store:'sales',method:'delete',key:preparedSale.id},
      {store:'audit_logs',method:'add',value:audit}
    ];
    const changes=[
      ...allTransactions.map(row=>({store:'transactions',row,action:'delete'})),
      ...preparedNotes.map(row=>({store:'collection_notes',row,action:'delete'})),
      ...preparedInstallments.map(row=>({store:'installments',row,action:'delete'})),
      ...preparedGuarantors.map(row=>({store:'sale_guarantors',row,action:'delete'})),
      ...detachedCases.map(row=>({store:'cases_records',row,action:'put'})),
      ...detachedTraffic.map(row=>({store:'traffic',row,action:'put'})),
      ...(preparedUnit?[{store:'units',row:preparedUnit,action:'put'}]:[]),
      {store:'sales',row:preparedSale,action:'delete'},
      {store:'audit_logs',row:audit,action:'put'}
    ];
    const cloudQueueAvailable=Boolean(window.CloudSync?.isActive?.());
    const operationMeta=cloudQueueAvailable?await this._cloudOperationDeviceMeta():{};
    const driver=this.getStorageDriver();
    if(typeof driver.commitBatch!=='function') throw new Error('محرك SQLite لا يدعم معاملة الإلغاء الشامل الذرية.');
    const result=await driver.commitBatch({
      writes,
      financialCascade:{type:'sale-invoice-full-cancel-v1',saleId:preparedSale.id,invoiceNo,customerId:Number(preparedSale.customerId),unitId:preparedUnit?.id??null,
        installmentIds:preparedInstallments.map(row=>row.id),transactionIds:allTransactions.map(row=>row.id),legacyTransactionIds:preparedLegacy.map(row=>row.id),
        collectionNoteIds:preparedNotes.map(row=>row.id),saleGuarantorIds:preparedGuarantors.map(row=>row.id),detachedCaseCount:detachedCases.length,detachedTrafficCount:detachedTraffic.length,auditLogId:Number(audit.id),cancelToken:token,cancelledAt},
      ...(cloudQueueAvailable?{outbox:{changes:changes.map(change=>({...change,operationUuid:this.makeRecordUuid()})),owner:operationMeta,inFlightOperationUuids:[...(window.CloudSync?.inFlight||[])],now:cancelledAt}}:{})
    });
    this._rememberAutomaticAudit(audit);
    for(const name of ['sales','installments','transactions','collection_notes','sale_guarantors','audit_logs','cases_records','traffic',...(preparedUnit?['units']:[])]) window.App?.invalidateDataSnapshot?.(name);
    if(cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows=>{window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();if(window.CloudSync?.isActive?.())window.CloudSync.schedule?.(250);}).catch(()=>{});
    return {saleId:preparedSale.id,invoiceNo,deletedTransactions:allTransactions.length,deletedLegacyTransactions:preparedLegacy.length,
      deletedInstallments:preparedInstallments.length,deletedCollectionNotes:preparedNotes.length,deletedSaleGuarantors:preparedGuarantors.length,
      restoredUnitId:preparedUnit?.id??null,unlinkedCases:detachedCases.length,unlinkedTraffic:detachedTraffic.length,
      preservedCustomer:true,preservedGuarantors:true,auditLogId:audit.id,transactionResult:result};
  },

  async _deleteSaleCascadeUnlocked({ sale, installments = [], transactions = [], legacyTransactions = [], collectionNotes = [], saleGuarantors = [], linkedCases = [], linkedTraffic = [], unit = null, deleteUnit = false, cleanupCustomerIfOrphan = false } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!sale || !Number.isSafeInteger(Number(sale.id)) || Number(sale.id) <= 0) {
      throw new TypeError('فاتورة البيع غير صالحة للحذف؛ لم يتم تغيير أي بيانات.');
    }
    for (const [label, rows] of [['الأقساط', installments], ['المعاملات', transactions], ['الحركات التاريخية', legacyTransactions], ['ملاحظات التحصيل', collectionNotes], ['ضمانات الفاتورة', saleGuarantors], ['القضايا المرتبطة', linkedCases], ['سجلات المرور المرتبطة', linkedTraffic]]) {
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
    const installmentIdsForSale = new Set(preparedInstallments.map(row => Number(row.id)));
    const preparedTransactions = uniqueRows(transactions);
    const preparedLegacyTransactions = uniqueRows(legacyTransactions);
    const preparedLegacyIds = new Set(preparedLegacyTransactions.map(row => Number(row.id)));
    const preparedTransactionIds = new Set(preparedTransactions.map(row => Number(row.id)));
    for (const row of preparedLegacyTransactions) if (preparedTransactionIds.has(Number(row.id))) throw new Error('حركة تاريخية مكررة ضمن خطة حذف الفاتورة؛ لم يتم تغيير أي بيانات.');
    const allPreparedTransactions = [...preparedTransactions, ...preparedLegacyTransactions];
    const preparedNotes = uniqueRows(collectionNotes);
    const preparedSaleGuarantors = uniqueRows(saleGuarantors);
    const preparedLinkedCases = uniqueRows(linkedCases);
    const preparedLinkedTraffic = uniqueRows(linkedTraffic);
    const preparedUnit = unit ? prepareRow(unit, 'قطعة المخزون') : null;

    // Guard the cascade at the storage boundary as well as in the UI caller.
    // A caller cannot accidentally include a note/installment belonging to another sale.
    for (const row of preparedInstallments) {
      if (Number(row.saleId) !== preparedSale.id) {
        throw new Error('يوجد قسط لا يتبع الفاتورة المحددة؛ أوقفنا الحذف قبل أي كتابة.');
      }
    }
    for (const row of preparedNotes) {
      const linkedToSale = Number(row.saleId) === preparedSale.id;
      const linkedToInstallment = installmentIdsForSale.has(Number(row.installmentId));
      if (!linkedToSale && !linkedToInstallment) {
        throw new Error('توجد ملاحظة تحصيل لا تتبع الفاتورة أو أحد أقساطها؛ أوقفنا الحذف قبل أي كتابة.');
      }
    }
    for (const row of preparedSaleGuarantors) {
      if (Number(row.saleId) !== preparedSale.id) {
        throw new Error('يوجد ضامن لا يتبع الفاتورة المحددة؛ أوقفنا الحذف قبل أي كتابة.');
      }
    }
    for (const row of preparedLinkedTraffic) {
      if (Number(row.saleId) !== preparedSale.id) {
        throw new Error('يوجد مستند مرور لا يرتبط بالفاتورة المحددة؛ أوقفنا الحذف قبل أي كتابة.');
      }
    }
    for (const row of allPreparedTransactions) {
      const category = String(row.category || '');
      const refId = Number(row.refId);
      const directlyLinked = Number(row.saleId) === preparedSale.id || installmentIdsForSale.has(Number(row.installmentId));
      const legacySaleLink = ['مبيعات كاش', 'مقدم قسط'].includes(category) && refId === preparedSale.id;
      const legacyInstallmentLink = ['قسط شهري', 'عكس تحصيل قسط'].includes(category) && installmentIdsForSale.has(refId);
      const directUnitCostLink = Boolean(deleteUnit && unit) && category === 'شراء بضاعة' && refId === Number(unit.id);
      const verifiedLegacyCandidate = preparedLegacyIds.has(Number(row.id)) && !Number(row.saleId) && !Number(row.installmentId) &&
        ['مبيعات كاش', 'مقدم قسط', 'قسط شهري', 'عكس تحصيل قسط'].includes(category);
      if (!directlyLinked && !legacySaleLink && !legacyInstallmentLink && !directUnitCostLink && !verifiedLegacyCandidate) {
        throw new Error('توجد حركة خزنة لا يمكن إثبات ارتباطها بالفاتورة أو بأحد أقساطها؛ أوقفنا الحذف لحماية الحسابات.');
      }
    }
    for (const row of preparedLinkedCases) {
      if (Number(row.linkedSaleId) !== preparedSale.id || String(row.partyType || '') !== 'guarantor') {
        throw new Error('توجد قضية لا ترتبط كضامن بالفاتورة المحددة؛ أوقفنا الحذف قبل أي كتابة.');
      }
    }
    if (preparedUnit && sale.unitId != null && Number(preparedUnit.id) !== Number(sale.unitId)) {
      throw new Error('قطعة المخزون لا تطابق الفاتورة المحددة؛ أوقفنا الحذف قبل أي كتابة.');
    }
    // Delete deepest dependents before their parent sale; SQLite enforces FK references
    // at each statement even though the complete write batch is transactional.
    const detachedCases = preparedLinkedCases.map(row => ({
      ...row, linkedSaleId: null, guarantorSlot: null,
      linkedLabel: 'ضامن — تم فك ارتباط الفاتورة المحذوفة؛ بيانات القضية محفوظة بشكل مستقل'
    }));
    const detachedTraffic = preparedLinkedTraffic.map(row => ({
      ...row, saleId: null,
      linkNote: row.linkNote || 'تم الاحتفاظ بمستند المرور وفك ارتباطه بالفاتورة المحذوفة.'
    }));
    const writes = [
      ...detachedCases.map(row => ({ store: 'cases_records', method: 'put', value: row })),
      ...detachedTraffic.map(row => ({ store: 'traffic', method: 'put', value: row })),
      // Protected financial dependents are removed only by the SQLite invoice-cascade
      // capability below; ordinary repository DELETE remains denied for these stores.
      { store: 'sales', method: 'delete', key: preparedSale.id }
    ];
    const changes = [
      ...detachedCases.map(row => ({ store: 'cases_records', row, action: 'put' })),
      ...detachedTraffic.map(row => ({ store: 'traffic', row, action: 'put' })),
      ...allPreparedTransactions.map(row => ({ store: 'transactions', row, action: 'delete' })),
      ...preparedNotes.map(row => ({ store: 'collection_notes', row, action: 'delete' })),
      ...preparedInstallments.map(row => ({ store: 'installments', row, action: 'delete' })),
      ...preparedSaleGuarantors.map(row => ({ store: 'sale_guarantors', row, action: 'delete' })),
      { store: 'sales', row: preparedSale, action: 'delete' }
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

    // Remove the customer master only when this was their final sale and no other
    // operational rows still reference them. The decision and delete share the same
    // atomic commit as the invoice cascade; otherwise the customer is preserved.
    let deletedCustomerId = null;
    let deletedCustomerSnapshot = null;
    if (cleanupCustomerIfOrphan && preparedSale.customerId !== null && preparedSale.customerId !== undefined) {
      const customerId = Number(preparedSale.customerId);
      const [customer, allSales, allInstallments, allNotes, allTransactions, allGuarantors, allSaleGuarantors, allCases] = await Promise.all([
        this.getById('customers', customerId), this.getAll('sales'), this.getAll('installments'),
        this.getAll('collection_notes'), this.getAll('transactions'), this.getAll('guarantors'),
        this.getAll('sale_guarantors'), this.getAll('cases_records')
      ]);
      const otherSales = allSales.some(row => Number(row.id) !== preparedSale.id && Number(row.customerId) === customerId);
      const otherInstallments = allInstallments.some(row => Number(row.saleId) !== preparedSale.id && Number(row.customerId) === customerId);
      const otherNotes = allNotes.some(row => Number(row.saleId) !== preparedSale.id && Number(row.customerId) === customerId);
      const otherTransactions = allTransactions.some(row => !allPreparedTransactions.some(deleted => Number(deleted.id) === Number(row.id)) && Number(row.customerId) === customerId);
      const otherGuarantorLinks = allGuarantors.some(row => Number(row.customerId) === customerId);
      const otherSaleGuarantorLinks = allSaleGuarantors.some(row =>
        !preparedSaleGuarantors.some(deleted => Number(deleted.id) === Number(row.id)) && Number(row.customerId) === customerId
      );
      const otherLegalCases = allCases.some(row => Number(row.linkedCustomerId || row.linkedPersonId) === customerId);
      if (customer && !otherSales && !otherInstallments && !otherNotes && !otherTransactions && !otherGuarantorLinks && !otherSaleGuarantorLinks && !otherLegalCases) {
        const preparedCustomer = prepareRow(customer, 'العميل المرتبط');
        writes.push({ store: 'customers', method: 'delete', key: preparedCustomer.id });
        changes.push({ store: 'customers', row: preparedCustomer, action: 'delete' });
        deletedCustomerId = preparedCustomer.id;
        deletedCustomerSnapshot = preparedCustomer;
      }
    }

    const deletedGuarantorIds = [];
    const guarantorMastersToDelete = [];
    if (preparedSaleGuarantors.some(row => Number(row.guarantorId) > 0)) {
      const [allGuarantors, allSaleGuarantorLinks, allLegalCases] = await Promise.all([
        this.getAll('guarantors'), this.getAll('sale_guarantors'), this.getAll('cases_records')
      ]);
      const candidateGuarantorIds = [...new Set(preparedSaleGuarantors.map(row => Number(row.guarantorId)).filter(id => Number.isSafeInteger(id) && id > 0))];
      for (const guarantorId of candidateGuarantorIds) {
        const stillLinkedToOtherSale = allSaleGuarantorLinks.some(link => Number(link.guarantorId) === guarantorId && Number(link.saleId) !== preparedSale.id);
        const stillLinkedToLegalCase = allLegalCases.some(row => Number(row.linkedGuarantorId || row.guarantorId) === guarantorId);
        const master = allGuarantors.find(row => Number(row.id) === guarantorId);
        if (master && !stillLinkedToOtherSale && !stillLinkedToLegalCase) {
          const prepared = prepareRow(master, 'ملف الضامن');
          guarantorMastersToDelete.push(prepared);
          deletedGuarantorIds.push(guarantorId);
        }
      }
    }
    const cascadeAudit = this._createAutomaticAudit('sales', 'delete', preparedSale, {
      action: 'حذف فاتورة بيع',
      details: `حذف فاتورة البيع ${preparedSale.invoiceNo || preparedSale.id} مع ${preparedInstallments.length} قسط و${allPreparedTransactions.length} حركة خزينة (منها ${preparedLegacyTransactions.length} حركة تاريخية مثبتة) و${preparedNotes.length} ملاحظة تحصيل و${preparedSaleGuarantors.length} ارتباط ضامن، وحذف ${guarantorMastersToDelete.length} ملف ضامن يتيم، وفك ارتباط ${detachedCases.length} قضية و${detachedTraffic.length} مستند مرور محفوظة.`
    });
    if (cascadeAudit) {
      cascadeAudit.deletedInvoiceSnapshot = {
        sale: preparedSale,
        installments: preparedInstallments,
        transactions: allPreparedTransactions,
        collectionNotes: preparedNotes,
        saleGuarantors: preparedSaleGuarantors,
        deletedGuarantors: guarantorMastersToDelete,
        deletedCustomer: deletedCustomerSnapshot
      };
    }
    for (const row of guarantorMastersToDelete) {
      writes.push({ store: 'guarantors', method: 'delete', key: row.id });
      changes.push({ store: 'guarantors', row, action: 'delete' });
    }
    if (cascadeAudit) {
      writes.push({ store: 'audit_logs', method: 'add', value: cascadeAudit });
      changes.push({ store: 'audit_logs', row: cascadeAudit, action: 'put' });
    }

    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
    const driver = this.getStorageDriver();
    if (typeof driver.commitBatch !== 'function') {
      throw new Error('محرك التخزين لا يدعم الحذف الذري للفاتورة ومتعلقاتها؛ أوقفنا العملية دون حذف متتابع قد يترك علاقات يتيمة.');
    }
    await driver.commitBatch({
      writes,
      financialCascade: {
        type: 'sale-invoice-delete-v1',
        saleId: preparedSale.id,
        installmentIds: preparedInstallments.map(row => row.id),
        transactionIds: allPreparedTransactions.map(row => row.id),
        legacyTransactionIds: preparedLegacyTransactions.map(row => row.id),
        collectionNoteIds: preparedNotes.map(row => row.id),
        saleGuarantorIds: preparedSaleGuarantors.map(row => row.id),
        deleteUnit: Boolean(deleteUnit),
        unitId: deleteUnit ? preparedUnit.id : null
      },
      ...(cloudQueueAvailable ? {
        outbox: {
          changes: changes.map(change => ({ ...change, operationUuid: this.makeRecordUuid() })),
          owner: operationMeta,
          inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
          now: new Date().toISOString()
        }
      } : {})
    });
    this._rememberAutomaticAudit(cascadeAudit);

    for (const name of ['sales', 'installments', 'transactions', 'collection_notes', 'sale_guarantors', 'audit_logs', ...(detachedCases.length ? ['cases_records'] : []), ...(detachedTraffic.length ? ['traffic'] : []), ...(preparedUnit ? ['units'] : []), ...(deletedCustomerId !== null ? ['customers'] : []), ...(guarantorMastersToDelete.length ? ['guarantors'] : [])]) {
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
      deletedTransactions: allPreparedTransactions.length,
      deletedLegacyTransactions: preparedLegacyTransactions.length,
      deletedGuarantorIds,
      deletedCollectionNotes: preparedNotes.length,
      deletedSaleGuarantors: preparedSaleGuarantors.length,
      unlinkedCases: detachedCases.length,
      unlinkedTraffic: detachedTraffic.length,
      unitAction: !preparedUnit ? 'none' : deleteUnit ? 'deleted' : 'restored',
      deletedCustomerId
    };
  },
  // Explicit conflict recovery: erase only this verified tenant's local replica,
  // after the user downloads a rescue export. This does not touch Neon or R2.
  async _deleteLegacyOrphanTransactionsUnlocked({ invoiceNo, customerName, transactions = [] } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const invoice = String(invoiceNo || '').trim().toUpperCase();
    const name = String(customerName || '').trim();
    if (!/^INV-[A-Z0-9-]+$/.test(invoice) || !name || !Array.isArray(transactions) || !transactions.length) {
      throw new TypeError('بيانات الفاتورة التاريخية غير صالحة؛ لم يتم حذف أي حركة.');
    }
    const normalize = value => String(value || '').trim().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').toLocaleLowerCase('ar-EG');
    const tokenFrom = value => { const m = String(value || '').match(/\b(INV-[A-Z0-9-]+)\b/i); return m ? m[1].toUpperCase() : ''; };
    const nameFrom = value => { const m = String(value || '').match(/(?:للعميل|العميل)\s*\(([^)]*)\)/); return m ? m[1].trim() : ''; };
    const allowed = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري', 'عكس تحصيل قسط']);
    const [allTransactions, allSales, allCustomers] = await Promise.all([this.getAll('transactions'), this.getAll('sales'), this.getAll('customers')]);
    const customersById = new Map(allCustomers.map(row => [Number(row.id), row]));
    if (allSales.some(row => String(row.invoiceNo || '').trim().toUpperCase() === invoice && normalize(customersById.get(Number(row.customerId))?.name) === normalize(name))) {
      throw new Error('توجد فاتورة حالية لنفس العميل ورقم الفاتورة؛ لم نعتبر الحركات يتيمة.');
    }
    const eligibleHistory = allTransactions.filter(tx => !['invoice_return_history', 'invoice_return'].includes(String(tx.sourceKind || tx.source_kind || '')));
    const candidates = eligibleHistory.filter(tx => allowed.has(String(tx.category || '')) && tokenFrom(tx.description) === invoice && normalize(nameFrom(tx.description)) === normalize(name));
    const ambiguous = eligibleHistory.filter(tx => allowed.has(String(tx.category || '')) && tokenFrom(tx.description) === invoice && !nameFrom(tx.description));
    if (ambiguous.length) throw new Error('توجد حركات بنفس رقم الفاتورة دون اسم عميل واضح؛ راجعها يدويًا قبل الحذف.');
    const ids = rows => rows.map(row => Number(row.id)).sort((a,b)=>a-b);
    const expectedIds = ids(transactions), actualIds = ids(candidates);
    if (!actualIds.length || actualIds.length !== expectedIds.length || actualIds.some((id,index)=>id !== expectedIds[index])) {
      throw new Error('تغيرت مجموعة الحركات منذ فتح التقرير أو لا تطابق كل الحركات القديمة المؤكدة؛ لم يتم حذف أي بيانات. أعد الفحص.');
    }
    const preparedTransactions = candidates.map(row => ({ ...row, _cloudUuid: row._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(row._cloudRevision) || 0 }));
    const audit = this._createAutomaticAudit('transactions', 'delete', preparedTransactions, {
      action: 'إلغاء حركات فاتورة تاريخية يتيمة',
      details: `إزالة ${preparedTransactions.length} حركة تاريخية يتيمة للفاتورة ${invoice} والعميل ${name} من الرصيد التشغيلي بعد التحقق من عدم وجود فاتورة حالية مطابقة.`
    });
    if (audit) audit.deletedLegacyOrphanSnapshot = { invoiceNo: invoice, customerName: name, transactions: preparedTransactions };
    const writes = [];
    if (audit) writes.push({ store: 'audit_logs', method: 'add', value: audit });
    const changes = preparedTransactions.map(row => ({ store: 'transactions', row, action: 'delete' }));
    if (audit) changes.push({ store: 'audit_logs', row: audit, action: 'put' });

    // Remove the customer master only when this name resolves uniquely and no other
    // operational record, invoice, guarantor link, legal case, or receipt still refers to it.
    const matchingCustomers = allCustomers.filter(row => normalize(row.name) === normalize(name));
    let cleanupCustomerId = null, customerSnapshot = null;
    if (matchingCustomers.length === 1) {
      const candidate = matchingCustomers[0], customerId = Number(candidate.id);
      const [remainingSales, allInstallments, allNotes, allGuarantors, allLinks, allCases] = await Promise.all([
        this.getAll('sales'), this.getAll('installments'), this.getAll('collection_notes'), this.getAll('guarantors'), this.getAll('sale_guarantors'), this.getAll('cases_records')
      ]);
      const removedIds = new Set(preparedTransactions.map(row => Number(row.id)));
      const remainingTransactions = allTransactions.filter(row => !removedIds.has(Number(row.id)));
      const hasReferences = remainingSales.some(row => Number(row.customerId) === customerId) ||
        allInstallments.some(row => Number(row.customerId) === customerId) ||
        allNotes.some(row => Number(row.customerId) === customerId) ||
        remainingTransactions.some(row => Number(row.customerId) === customerId || normalize(nameFrom(row.description)) === normalize(name)) ||
        allGuarantors.some(row => Number(row.customerId) === customerId) ||
        allLinks.some(row => Number(row.customerId) === customerId || Number(row.guarantorId) === customerId) ||
        allCases.some(row => Number(row.linkedCustomerId || row.linkedPersonId) === customerId);
      if (!hasReferences) { cleanupCustomerId = customerId; customerSnapshot = candidate; }
    }
    if (customerSnapshot && audit) audit.deletedLegacyOrphanSnapshot.customer = customerSnapshot;

    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
    await this.getStorageDriver().commitBatch({
      writes,
      financialCascade: {
        type: 'legacy-orphan-transactions-delete-v1', invoiceNo: invoice, customerName: name,
        transactionIds: preparedTransactions.map(row => row.id), cleanupCustomerId
      },
      ...(cloudQueueAvailable ? {
        outbox: { changes: changes.concat(cleanupCustomerId ? [{ store: 'customers', row: customerSnapshot, action: 'delete' }] : []).map(change => ({ ...change, operationUuid: this.makeRecordUuid() })),
          owner: operationMeta, inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])], now: new Date().toISOString() }
      } : {})
    });
    this._rememberAutomaticAudit(audit);
    window.App?.invalidateDataSnapshot?.('transactions');
    window.App?.invalidateDataSnapshot?.('audit_logs');
    if (cleanupCustomerId !== null) window.App?.invalidateDataSnapshot?.('customers');
    if (cloudQueueAvailable) {
      Promise.resolve(window.MotoDB.getOutbox()).then(rows => { window.__bakryPendingCount = rows.length; window.CloudSync?.updateBadge?.(); if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250); }).catch(() => {});
    }
    return { deletedTransactions: preparedTransactions.length, deletedCustomerId: cleanupCustomerId, netCashEffect: preparedTransactions.reduce((sum,row) => sum + (String(row.type || row.transactionType || '') === 'قبض' ? (Number(row.amount) || 0) : -(Number(row.amount) || 0)), 0) };
  },

  async _cleanupTreasuryReconciliationIssueUnlocked({
    mode = 'remove_movement', issueKind = '', invoiceNo = '', customerName = '',
    transactions = [], installmentId = null, expectedInstallment = null, expectedSale = null,
    expectedNetAmount = null
  } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const invoice = String(invoiceNo || '').trim().toUpperCase();
    const name = String(customerName || '').trim();
    const kind = String(issueKind || '').trim();
    if (!/^INV-[A-Z0-9-]+$/.test(invoice) || !name) {
      throw new TypeError('هوية الفاتورة أو العميل غير صالحة؛ لم يتم تنظيف أي حركة.');
    }
    const normalize = value => String(value || '').trim()
      .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ').toLocaleLowerCase('ar-EG');
    const invoiceFrom = value => {
      const match = String(value || '').match(/\b(INV-[A-Z0-9-]+)\b/i);
      return match ? match[1].toUpperCase() : '';
    };
    const customerFrom = value => {
      const match = String(value || '').match(/(?:للعميل|العميل)\s*\(([^)]*)\)/);
      return match ? match[1].trim() : '';
    };
    const installmentNumberFrom = value => {
      const match = String(value || '').match(/(?:للقسط|القسط|قسط\s+شهري|قسط)\s*(?:رقم\s*)?[\(#]?\s*(\d+)\s*\)?/i);
      return match ? Number(match[1]) : null;
    };
    const signed = row => {
      const amount = Number(row?.amount);
      if (!Number.isFinite(amount) || amount < 0) throw new Error(`المبلغ المسجل في الحركة ${row?.code || row?.id || ''} غير صالح؛ أوقفنا التنظيف.`);
      return String(row?.type || row?.transactionType || '') === 'قبض' ? amount : -amount;
    };
    const archived = row => ['invoice_return_history', 'invoice_return'].includes(String(row?.sourceKind || row?.source_kind || ''));
    const relevantReceipts = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري']);
    const relevantReversals = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل']);
    const allowedCategories = new Set([...relevantReceipts, ...relevantReversals]);
    // Orphan cleanup only needs the selected IDs at this layer. The native SQLite
    // financial cascade rechecks the complete description group and every stable link.
    const [allTransactions, allSales, allInstallments, allCustomers] = kind === 'orphan'
      ? await Promise.all([Promise.resolve([]), this.getAll('sales'), Promise.resolve([]), Promise.resolve([])])
      : await Promise.all([this.getAll('transactions'), this.getAll('sales'), this.getAll('installments'), this.getAll('customers')]);
    const activeTransactions = allTransactions.filter(row => !archived(row));
    const invoiceSales = allSales.filter(row => String(row.invoiceNo || '').trim().toUpperCase() === invoice);
    const customerForSale = sale => String(allCustomers.find(row => Number(row.id) === Number(sale?.customerId))?.name || '').trim();
    const sale = invoiceSales.length === 1 ? invoiceSales[0] : null;
    const saleCustomerName = sale ? customerForSale(sale) : '';
    const assertSaleIdentity = () => {
      if (!sale || !saleCustomerName) throw new Error('لا توجد فاتورة واحدة وعميل موثق يمكن ربط الحركة بهما؛ لم يتم التنظيف.');
      if (normalize(saleCustomerName) !== normalize(name)) throw new Error('اسم العميل لا يطابق الفاتورة الحالية؛ أوقفنا التنظيف لتجنب حذف حركة تخص شخصًا آخر.');
    };
    const assertExpectedSaleCurrent = () => {
      if (!expectedSale) return;
      if (!sale || Number(expectedSale.id) !== Number(sale.id) ||
          String(expectedSale.invoiceNo || '').trim().toUpperCase() !== invoice ||
          Number(expectedSale.customerId) !== Number(sale.customerId) ||
          Number(expectedSale._cloudRevision || 0) !== Number(sale._cloudRevision || 0) ||
          String(expectedSale.type || '') !== String(sale.type || '') ||
          Math.abs((Number(expectedSale.salePrice) || 0) - (Number(sale.salePrice) || 0)) > 0.009 ||
          Math.abs((Number(expectedSale.downpayment) || 0) - (Number(sale.downpayment) || 0)) > 0.009 ||
          Math.abs((Number(expectedSale.remainingAmount) || 0) - (Number(sale.remainingAmount) || 0)) > 0.009) {
        throw new Error('بيانات الفاتورة تغيرت بعد فتح التقرير؛ لم يتم تنظيف أي حركة. أعد فحص الخزينة.');
      }
    };
    const assertNoForeignStableLink = row => {
      if (Number(row.purchaseId || 0)) throw new Error(`الحركة ${row.code || row.id} مرتبطة بمشتريات؛ لا يمكن تنظيفها من مسار فواتير البيع.`);
      if (Number(row.saleId || 0)) {
        const linkedSale = allSales.find(item => Number(item.id) === Number(row.saleId));
        if (!linkedSale || !sale || Number(linkedSale.id) !== Number(sale.id)) throw new Error(`الحركة ${row.code || row.id} مرتبطة بفاتورة أخرى عبر معرف داخلي؛ أوقفنا التنظيف.`);
      }
      if (Number(row.installmentId || 0)) {
        const linkedInstallment = allInstallments.find(item => Number(item.id) === Number(row.installmentId));
        if (!linkedInstallment || !sale || Number(linkedInstallment.saleId) !== Number(sale.id)) throw new Error(`الحركة ${row.code || row.id} مرتبطة بقسط يخص فاتورة أخرى؛ أوقفنا التنظيف.`);
      }
      if (Number(row.refId || 0)) {
        const category = String(row.category || '');
        const isInstallmentReference = ['قسط شهري', 'عكس تحصيل قسط'].includes(category);
        if (isInstallmentReference) {
          const refInstallment = allInstallments.find(item => Number(item.id) === Number(row.refId));
          if (refInstallment && (!sale || Number(refInstallment.saleId) !== Number(sale.id))) throw new Error(`مرجع الحركة ${row.code || row.id} يشير إلى قسط تابع لفاتورة أخرى؛ أوقفنا التنظيف.`);
          if (!refInstallment && !Number(row.installmentId || 0) && !Number(row.saleId || 0) && kind !== 'orphan') throw new Error(`مرجع القسط في الحركة ${row.code || row.id} غير قابل للتحقق؛ أوقفنا التنظيف.`);
        } else {
          const refSale = allSales.find(item => Number(item.id) === Number(row.refId));
          if (refSale && (!sale || Number(refSale.id) !== Number(sale.id))) throw new Error(`مرجع الحركة ${row.code || row.id} يشير إلى فاتورة أخرى؛ أوقفنا التنظيف.`);
          if (!refSale && !Number(row.saleId || 0) && !Number(row.installmentId || 0) && kind !== 'orphan') throw new Error(`مرجع الحركة ${row.code || row.id} غير قابل للتحقق؛ أوقفنا التنظيف.`);
        }
      }
    };
    const assertDescriptionIdentity = row => {
      const describedInvoice = invoiceFrom(row.description);
      const describedCustomer = customerFrom(row.description);
      if (describedInvoice && describedInvoice !== invoice) throw new Error(`وصف الحركة ${row.code || row.id} يشير إلى فاتورة مختلفة؛ أوقفنا التنظيف.`);
      if (describedCustomer && normalize(describedCustomer) !== normalize(name)) throw new Error(`وصف الحركة ${row.code || row.id} يشير إلى عميل مختلف؛ أوقفنا التنظيف.`);
    };
    const snapshotMatches = (current, expected) => {
      if (!expected || Number(expected.id) !== Number(current.id)) return false;
      return Number(expected.amount) === Number(current.amount) &&
        String(expected.type || expected.transactionType || '') === String(current.type || current.transactionType || '') &&
        String(expected.category || '') === String(current.category || '') &&
        String(expected.description || '') === String(current.description || '') &&
        String(expected.code || '') === String(current.code || '') &&
        String(expected.date || expected.occurredAt || '') === String(current.date || current.occurredAt || '') &&
        Number(expected.customerId || 0) === Number(current.customerId || 0) &&
        Number(expected.refId || 0) === Number(current.refId || 0) &&
        Number(expected.saleId || 0) === Number(current.saleId || 0) &&
        Number(expected.installmentId || 0) === Number(current.installmentId || 0) &&
        Number(expected.purchaseId || 0) === Number(current.purchaseId || 0) &&
        String(expected.paymentMethod || '') === String(current.paymentMethod || '') &&
        String(expected.sourceKind || expected.source_kind || '') === String(current.sourceKind || current.source_kind || '') &&
        String(expected.reversedAt || '') === String(current.reversedAt || '') &&
        Number(expected.reversedByTransactionId || 0) === Number(current.reversedByTransactionId || 0) &&
        Number(expected.reversalOfTransactionId || 0) === Number(current.reversalOfTransactionId || 0) &&
        Number(expected._cloudRevision || 0) === Number(current._cloudRevision || 0);
    };

    if (mode === 'sync_installment_to_ledger') {
      if (kind !== 'installment') throw new Error('مزامنة السداد متاحة لاختلافات الأقساط فقط.');
      assertSaleIdentity();
      if (!expectedSale || !expectedInstallment || !Number.isFinite(Number(expectedNetAmount))) {
        throw new Error('بيانات المعاينة غير مكتملة؛ أعد فحص الخزينة قبل مطابقة القسط.');
      }
      assertExpectedSaleCurrent();
      const id = Number(installmentId);
      const installment = allInstallments.find(row => Number(row.id) === id);
      if (!Number.isSafeInteger(id) || !installment || Number(installment.saleId) !== Number(sale.id)) {
        throw new Error('القسط لم يعد تابعًا للفاتورة المحددة؛ أعد الفحص قبل أي تعديل.');
      }
      const number = Number(installment.installmentNumber);
      const linkedRows = activeTransactions.filter(row => {
        const category = String(row.category || '');
        if (!['قسط شهري', 'عكس تحصيل قسط'].includes(category) || Number(row.purchaseId || 0)) return false;
        const rowSaleId = Number(row.saleId || 0);
        const rowInstallmentId = Number(row.installmentId || 0);
        const refId = Number(row.refId || 0);
        const refSale = null;
        const refInstallment = refId ? allInstallments.find(item => Number(item.id) === refId) : null;
        if (rowSaleId && rowSaleId !== Number(sale.id)) return false;
        if (rowInstallmentId && rowInstallmentId !== id) return false;
        if (refSale && Number(refSale.id) !== Number(sale.id)) return false;
        if (refInstallment && Number(refInstallment.id) !== id) return false;
        if (refId && !refSale && !refInstallment && rowInstallmentId !== id && rowSaleId !== Number(sale.id)) return false;
        const exactInstallmentLink = rowInstallmentId === id || (refInstallment && Number(refInstallment.id) === id);
        const saleAndNumberLink = (rowSaleId === Number(sale.id) || (refSale && Number(refSale.id) === Number(sale.id))) && installmentNumberFrom(row.description) === number;
        const legacyIdentityLink = invoiceFrom(row.description) === invoice && normalize(customerFrom(row.description)) === normalize(name) && installmentNumberFrom(row.description) === number;
        return exactInstallmentLink || saleAndNumberLink || legacyIdentityLink;
      });
      if (!linkedRows.length) throw new Error('لا توجد سندات خزينة مؤكدة مرتبطة بهذا القسط؛ غياب السند لا يثبت عدم التحصيل، لذلك أوقفنا المطابقة.');
      linkedRows.forEach(row => {
        assertDescriptionIdentity(row);
        const category = String(row.category || '');
        const type = String(row.type || row.transactionType || '');
        if ((category === 'قسط شهري' && type !== 'قبض') || (category === 'عكس تحصيل قسط' && type !== 'صرف')) {
          throw new Error(`نوع حركة ${row.code || row.id} لا يتوافق مع تصنيفها؛ أوقفنا المطابقة.`);
        }
      });
      const collected = linkedRows.reduce((sum, row) => sum + signed(row), 0);
      if (collected < -0.009) throw new Error('صافي تحصيل القسط سالب؛ لا يمكن مزامنته قبل فحص العكوسات.');
      if (expectedInstallment && (Number(expectedInstallment.id) !== id ||
          Math.abs((Number(expectedInstallment.paidAmount) || 0) - (Number(installment.paidAmount) || 0)) > 0.009 ||
          Math.abs((Number(expectedInstallment.amount) || 0) - (Number(installment.amount) || 0)) > 0.009 ||
          Number(expectedInstallment.saleId) !== Number(installment.saleId) ||
          Number(expectedInstallment.installmentNumber) !== Number(installment.installmentNumber) ||
          Number(expectedInstallment.customerId || 0) !== Number(installment.customerId || 0) ||
          String(expectedInstallment.status || '') !== String(installment.status || '') ||
          Number(expectedInstallment._cloudRevision || 0) !== Number(installment._cloudRevision || 0))) {
        throw new Error('بيانات القسط تغيرت بعد فتح التقرير؛ لم يتم تعديل أي سجل. أعد فحص الخزينة.');
      }
      const expectedIds = [...new Set((Array.isArray(transactions) ? transactions : []).map(row => Number(row?.id)))].sort((a,b)=>a-b);
      const linkedIds = linkedRows.map(row => Number(row.id)).sort((a,b)=>a-b);
      if (!expectedIds.length || expectedIds.length !== linkedIds.length || expectedIds.some((id,index)=>id!==linkedIds[index]) ||
          linkedRows.some(row => !snapshotMatches(row, transactions.find(item => Number(item.id) === Number(row.id))))) {
        throw new Error('سندات الخزينة المرتبطة تغيرت منذ فتح التقرير؛ أعد الفحص قبل المطابقة.');
      }
      const priorPaid = Math.max(0, Number(installment.paidAmount) || 0);
      const faceValue = Number(installment.amount);
      if (!Number.isFinite(faceValue) || faceValue <= 0 || collected > faceValue + 0.009) {
        throw new Error('صافي الحركات يتجاوز قيمة القسط أو قيمة القسط غير صالحة؛ يلزم فحص يدوي دون تعديل.');
      }
      if (Number.isFinite(Number(expectedNetAmount)) && Math.abs(collected - Number(expectedNetAmount)) > 0.009) {
        throw new Error('صافي الخزينة تغير بعد فتح التقرير؛ أعد الفحص قبل المطابقة.');
      }
      if (Math.abs(priorPaid - collected) <= 0.009) throw new Error('المدفوع المسجل يطابق صافي الخزينة بالفعل؛ لا توجد حاجة للتعديل. أعد الفحص.');
      assertExpectedSaleCurrent();
      const updatedInstallment = {
        ...installment,
        paidAmount: Math.round(Math.max(0, collected) * 100) / 100,
        status: collected >= Number(installment.amount || 0) - 0.009 ? 'paid' : collected > 0.009 ? 'partial' : 'pending',
        paymentStatus: collected >= Number(installment.amount || 0) - 0.009 ? 'paid' : collected > 0.009 ? 'partial' : 'pending'
      };
      if (collected <= 0.009) { updatedInstallment.paidDate = null; }
      else {
        const lastReceiptDate = linkedRows.filter(row => String(row.type || row.transactionType || '') === 'قبض')
          .map(row => row.date || row.occurredAt || '').filter(Boolean).sort().slice(-1)[0];
        if (lastReceiptDate) updatedInstallment.paidDate = lastReceiptDate;
      }
      updatedInstallment._cloudUuid ||= this.makeRecordUuid();
      updatedInstallment._cloudRevision = Number(updatedInstallment._cloudRevision) || 0;
      const outstandingFor = row => {
        const amount = Math.max(0, Number(row.amount) || 0);
        const paid = row.status === 'paid' && row.paidAmount == null ? amount : Math.max(0, Math.min(amount, Number(row.paidAmount) || 0));
        return Math.max(0, amount - paid);
      };
      // Apply only this installment's verified outstanding delta. Do not overwrite
      // pre-existing sale/schedule discrepancies unrelated to the selected issue.
      const oldInstallmentOutstanding = outstandingFor(installment);
      const newInstallmentOutstanding = outstandingFor(updatedInstallment);
      const oldSaleRemaining = Number(sale.remainingAmount) || 0;
      const newSaleRemaining = Math.round((oldSaleRemaining + newInstallmentOutstanding - oldInstallmentOutstanding) * 100) / 100;
      if (!Number.isFinite(newSaleRemaining) || newSaleRemaining < -0.009) {
        throw new Error('تصحيح القسط سيؤدي إلى متبقٍ سالب على الفاتورة؛ أوقفنا العملية للمراجعة المحاسبية.');
      }
      const updatedSale = { ...sale, remainingAmount: Math.max(0, newSaleRemaining) };
      updatedSale._cloudUuid ||= this.makeRecordUuid();
      updatedSale._cloudRevision = Number(updatedSale._cloudRevision) || 0;
      const audit = this._createAutomaticAudit('installments', 'put', updatedInstallment, {
        action: 'مطابقة سداد القسط مع الخزينة',
        details: `مطابقة القسط رقم ${installment.installmentNumber} للفاتورة ${invoice}: تعديل المدفوع من ${priorPaid.toFixed(2)} إلى ${updatedInstallment.paidAmount.toFixed(2)} ج.م، والمتبقي على الفاتورة من ${(Number(sale.remainingAmount)||0).toFixed(2)} إلى ${newSaleRemaining.toFixed(2)} ج.م وفق صافي ${linkedRows.length} حركة خزينة مرتبطة ومتحقق منها.`
      });
      if (audit) audit.treasuryReconciliationCleanupSnapshot = {
        mode, issueKind: kind, invoiceNo: invoice, customerName: name,
        installmentBefore: installment, installmentAfter: updatedInstallment,
        saleBefore: sale, saleAfter: updatedSale,
        relatedTransactions: linkedRows, collectedAmount: updatedInstallment.paidAmount,
        saleRemainingBefore: oldSaleRemaining, saleRemainingAfter: updatedSale.remainingAmount,
        cashBalanceDelta: 0, changedAt: new Date().toISOString()
      };
      const writes = [
        { store: 'installments', method: 'put', value: updatedInstallment },
        { store: 'sales', method: 'put', value: updatedSale }
      ];
      if (audit) writes.push({ store: 'audit_logs', method: 'add', value: audit });
      const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
      const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
      const changes = [
        { store: 'installments', row: updatedInstallment, action: 'put' },
        { store: 'sales', row: updatedSale, action: 'put' },
        ...(audit ? [{ store: 'audit_logs', row: audit, action: 'put' }] : [])
      ];
      await this.getStorageDriver().commitBatch({ writes, ...(cloudQueueAvailable ? { outbox: {
        changes: changes.map(change => ({ ...change, operationUuid: this.makeRecordUuid() })),
        owner: operationMeta, inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])], now: new Date().toISOString()
      } } : {}) });
      this._rememberAutomaticAudit(audit);
      window.App?.invalidateDataSnapshot?.('installments');
      window.App?.invalidateDataSnapshot?.('sales');
      window.App?.invalidateDataSnapshot?.('audit_logs');
      if (cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows => {
        window.__bakryPendingCount = rows.length; window.CloudSync?.updateBadge?.(); if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
      }).catch(() => {});
      return { mode, invoiceNo: invoice, installmentId: id, oldPaidAmount: priorPaid, newPaidAmount: updatedInstallment.paidAmount,
        oldSaleRemaining, newSaleRemaining: updatedSale.remainingAmount, changedTransactions: linkedRows.length, deletedTransactions: 0, cashBalanceDelta: 0 };
    }

    if (mode !== 'remove_movement') throw new TypeError('نوع تنظيف الخزينة غير معروف؛ لم يتم تغيير أي بيانات.');
    if (!Array.isArray(transactions) || !transactions.length) throw new TypeError('لم يتم تحديد حركة خزينة لتنظيفها.');
    const ids = [...new Set(transactions.map(row => Number(row?.id)))].sort((a,b) => a-b);
    if (ids.length !== transactions.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) throw new Error('قائمة حركات الخزينة غير صالحة أو تحتوي تكرارًا.');
    const currentRows = kind === 'orphan'
      ? await Promise.all(ids.map(id => this.getById('transactions', id)))
      : ids.map(id => activeTransactions.find(row => Number(row.id) === id));
    if (currentRows.some(row => !row)) throw new Error('إحدى الحركات لم تعد موجودة أو سبق تنظيفها؛ أعد فحص الخزينة.');
    for (let index = 0; index < currentRows.length; index++) {
      const row = currentRows[index], expected = transactions.find(item => Number(item.id) === Number(row.id));
      if (!snapshotMatches(row, expected)) throw new Error(`تغيرت بيانات الحركة ${row.code || row.id} بعد فتح التقرير؛ لم يتم تنظيف أي حركة. أعد الفحص.`);
      const category = String(row.category || '');
      const type = String(row.type || row.transactionType || '');
      if (!allowedCategories.has(category) || !invoiceFrom(row.description) || invoiceFrom(row.description) !== invoice) {
        throw new Error(`الحركة ${row.code || row.id} لا تنتمي إلى مجموعة التحصيل المسموح بتنظيفها لهذه الفاتورة.`);
      }
      if ((relevantReceipts.has(category) && type !== 'قبض') || (relevantReversals.has(category) && type !== 'صرف')) {
        throw new Error(`تصنيف الحركة ${row.code || row.id} لا يطابق نوع القبض/الصرف؛ أوقفنا التنظيف.`);
      }
      if (normalize(customerFrom(row.description)) !== normalize(name)) throw new Error(`هوية العميل في الحركة ${row.code || row.id} لا تطابق اختيارك؛ أوقفنا التنظيف.`);
    }

    if (kind === 'orphan') {
      if (invoiceSales.length) throw new Error('الفاتورة موجودة حاليًا؛ لا يمكن اعتبار حركاتها يتيمة.');
      // Avoid parsing every transaction twice in JavaScript. The SQLite cascade below
      // performs the full group comparison and relation checks inside the write transaction.
      const linkedIds = [...new Set(currentRows.flatMap(row => [Number(row.saleId || 0), Number(row.installmentId || 0), Number(row.refId || 0)]).filter(id => Number.isSafeInteger(id) && id > 0))];
      const [linkedSales, linkedInstallments] = await Promise.all([
        Promise.all(linkedIds.map(id => this.getById('sales', id))),
        Promise.all(linkedIds.map(id => this.getById('installments', id)))
      ]);
      const existingSaleIds = new Set(linkedSales.filter(Boolean).map(row => Number(row.id)));
      const existingInstallmentIds = new Set(linkedInstallments.filter(Boolean).map(row => Number(row.id)));
      for (const row of currentRows) {
        if (Number(row.purchaseId || 0) || existingSaleIds.has(Number(row.saleId || 0)) ||
            existingInstallmentIds.has(Number(row.installmentId || 0)) ||
            existingSaleIds.has(Number(row.refId || 0)) || existingInstallmentIds.has(Number(row.refId || 0))) {
          throw new Error(`الحركة ${row.code || row.id} مرتبطة بسجل قائم؛ لا يمكن حذفها كحركة يتيمة.`);
        }
      }
    } else if (kind === 'identity') {
      if (!expectedSale) throw new Error('بيانات الفاتورة الحالية غير مرفقة بالمعاينة؛ أعد الفحص.');
      assertExpectedSaleCurrent();
      if (invoiceSales.length !== 1 || !saleCustomerName) throw new Error('رقم الفاتورة مكرر أو لا توجد هوية عميل حالية واحدة؛ لا يمكن تنظيف تعارض الهوية بأمان.');
      if (normalize(saleCustomerName) === normalize(name)) throw new Error('لا يوجد تعارض هوية حالي بين اسم الإيصال واسم الفاتورة؛ أعد الفحص.');
      currentRows.forEach(assertNoForeignStableLink);
    } else if (kind === 'downpayment') {
      if (!expectedSale) throw new Error('بيانات الفاتورة الحالية غير مرفقة بالمعاينة؛ أعد الفحص.');
      assertSaleIdentity();
      assertExpectedSaleCurrent();
      if (!Number.isFinite(Number(expectedNetAmount))) throw new Error('صافي المقدم في المعاينة غير محدد؛ أعد الفحص.');
      const expectedAmount = String(sale.type || '') === 'cash' ? Number(sale.salePrice) || 0 : Number(sale.downpayment) || 0;
      const matched = activeTransactions.filter(row => {
        if (!['مقدم قسط', 'مبيعات كاش', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(String(row.category || '')) || Number(row.purchaseId || 0)) return false;
        const rowSaleId = Number(row.saleId || 0);
        const rowInstallmentId = Number(row.installmentId || 0);
        const refId = Number(row.refId || 0);
        const refSale = refId ? allSales.find(item => Number(item.id) === refId) : null;
        const refInstallment = null;
        if (rowSaleId && rowSaleId !== Number(sale.id)) return false;
        if (rowInstallmentId) {
          const linkedInstallment = allInstallments.find(item => Number(item.id) === rowInstallmentId);
          if (!linkedInstallment || Number(linkedInstallment.saleId) !== Number(sale.id)) return false;
        }
        if (refSale && Number(refSale.id) !== Number(sale.id)) return false;
        if (refInstallment && Number(refInstallment.saleId) !== Number(sale.id)) return false;
        if (refId && !refSale && !refInstallment && !rowSaleId && !rowInstallmentId) return false;
        const stableSaleLink = rowSaleId === Number(sale.id) || (refSale && Number(refSale.id) === Number(sale.id)) ||
          (refInstallment && Number(refInstallment.saleId) === Number(sale.id)) ||
          (rowInstallmentId && allInstallments.some(item => Number(item.id) === rowInstallmentId && Number(item.saleId) === Number(sale.id)));
        const legacyIdentityLink = invoiceFrom(row.description) === invoice && normalize(customerFrom(row.description)) === normalize(name);
        return stableSaleLink || legacyIdentityLink;
      });
      matched.forEach(row => {
        assertDescriptionIdentity(row);
        const category = String(row.category || '');
        const type = String(row.type || row.transactionType || '');
        if ((['مقدم قسط', 'مبيعات كاش'].includes(category) && type !== 'قبض') ||
            (['عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(category) && type !== 'صرف')) {
          throw new Error(`نوع حركة ${row.code || row.id} لا يتوافق مع تصنيف المقدم؛ أوقفنا التنظيف.`);
        }
      });
      const actual = matched.reduce((sum, row) => sum + signed(row), 0);
      if (Math.abs(actual - Number(expectedNetAmount)) > 0.009) throw new Error('صافي المقدم تغير بعد فتح التقرير؛ أعد فحص الخزينة.');
      const removal = currentRows.reduce((sum, row) => sum + signed(row), 0);
      const after = actual - removal;
      if (actual <= expectedAmount + 0.009) throw new Error('لا توجد متحصلات زائدة عن المقدم المسجل؛ حذف حركة سيزيد الاختلاف.');
      if (after < expectedAmount - 0.009) throw new Error('الحركة المختارة أكبر من الزيادة المسجلة؛ لن نترك الخزينة أقل من المقدم المتوقع. اختر حركة أصغر أو راجعها يدويًا.');
      if (currentRows.some(row => String(row.type || row.transactionType || '') !== 'قبض' || !['مقدم قسط', 'مبيعات كاش'].includes(String(row.category || '')))) {
        throw new Error('تنظيف اختلاف المقدم يقتصر على سندات القبض الزائدة المؤكدة.');
      }
      currentRows.forEach(assertNoForeignStableLink);
    } else if (kind === 'installment' || kind === 'unmatched-installment') {
      if (!expectedSale) throw new Error('بيانات الفاتورة الحالية غير مرفقة بالمعاينة؛ أعد الفحص.');
      assertSaleIdentity();
      assertExpectedSaleCurrent();
      const number = installmentNumberFrom(currentRows[0].description);
      if (!Number.isSafeInteger(number) || number <= 0 || currentRows.some(row => installmentNumberFrom(row.description) !== number)) {
        throw new Error('رقم القسط غير واضح في سند الخزينة؛ لم نحذف أي حركة.');
      }
      const targetInstallments = allInstallments.filter(row => Number(row.saleId) === Number(sale.id) && Number(row.installmentNumber) === number);
      if (kind === 'installment' && targetInstallments.length !== 1) throw new Error('القسط المستهدف غير موجود أو مكرر؛ لا يمكن تنظيف التحصيل بأمان.');
      if (kind === 'unmatched-installment' && targetInstallments.length !== 0) throw new Error('ظهر قسط مطابق بعد آخر فحص؛ أعد فحص الخزينة قبل التنظيف.');
      const targetInstallment = targetInstallments[0] || null;
      if (targetInstallment) {
        if (kind === 'installment' && (!expectedInstallment || Number(expectedInstallment.id) !== Number(targetInstallment.id) ||
            Math.abs((Number(expectedInstallment.paidAmount) || 0) - (Number(targetInstallment.paidAmount) || 0)) > 0.009 ||
            Math.abs((Number(expectedInstallment.amount) || 0) - (Number(targetInstallment.amount) || 0)) > 0.009 ||
            Number(expectedInstallment.saleId) !== Number(targetInstallment.saleId) ||
            Number(expectedInstallment.installmentNumber) !== Number(targetInstallment.installmentNumber) ||
            Number(expectedInstallment.customerId || 0) !== Number(targetInstallment.customerId || 0) ||
            String(expectedInstallment.status || '') !== String(targetInstallment.status || '') ||
            Number(expectedInstallment._cloudRevision || 0) !== Number(targetInstallment._cloudRevision || 0))) {
          throw new Error('بيانات القسط تغيرت بعد فتح التقرير؛ أعد فحص الخزينة.');
        }
        if (!Number.isFinite(Number(expectedNetAmount))) throw new Error('صافي تحصيل القسط غير محدد؛ أعد الفحص.');
        const related = activeTransactions.filter(row => {
          const category = String(row.category || '');
          if (!['قسط شهري', 'عكس تحصيل قسط'].includes(category) || Number(row.purchaseId || 0)) return false;
          const rowSaleId = Number(row.saleId || 0);
          const rowInstallmentId = Number(row.installmentId || 0);
          const refId = Number(row.refId || 0);
          const refInstallment = refId ? allInstallments.find(item => Number(item.id) === refId) : null;
          if (rowSaleId && rowSaleId !== Number(sale.id)) return false;
          if (rowInstallmentId && rowInstallmentId !== Number(targetInstallment.id)) return false;
          if (refInstallment && Number(refInstallment.id) !== Number(targetInstallment.id)) return false;
          if (refId && !refInstallment && !rowInstallmentId && !rowSaleId) return false;
          const exactStableLink = rowInstallmentId === Number(targetInstallment.id) ||
            (refInstallment && Number(refInstallment.id) === Number(targetInstallment.id));
          const saleAndNumberLink = rowSaleId === Number(sale.id) && installmentNumberFrom(row.description) === number;
          const exactLegacyLink = invoiceFrom(row.description) === invoice &&
            (!customerFrom(row.description) || normalize(customerFrom(row.description)) === normalize(name)) &&
            installmentNumberFrom(row.description) === number;
          return exactStableLink || saleAndNumberLink || exactLegacyLink;
        });
        related.forEach(assertDescriptionIdentity);
        const actual = related.reduce((sum, row) => sum + signed(row), 0);
        if (Math.abs(actual - Number(expectedNetAmount)) > 0.009) throw new Error('صافي تحصيل القسط تغير بعد فتح التقرير؛ أعد فحص الخزينة.');
        const recorded = Math.max(0, Number(targetInstallment.paidAmount) || 0);
        const removal = currentRows.reduce((sum, row) => sum + signed(row), 0);
        if (actual <= recorded + 0.009) throw new Error('لا توجد متحصلات زائدة عن السداد المسجل؛ استخدم مطابقة السداد مع الخزينة بدل حذف سند.');
        if (actual - removal < recorded - 0.009) throw new Error('الحركة المختارة أكبر من الزيادة؛ لن نخفض صافي الخزينة عن السداد المسجل.');
      }
      if (currentRows.some(row => String(row.type || row.transactionType || '') !== 'قبض' || String(row.category || '') !== 'قسط شهري')) {
        throw new Error('تنظيف فرق التحصيل يقتصر على سند قبض زائد للقسط المحدد.');
      }
      currentRows.forEach(row => { assertNoForeignStableLink(row); assertDescriptionIdentity(row); });
    } else {
      throw new TypeError('نوع الحالة لا يدعم تنظيف الحركات المالية.');
    }

    const totalSigned = currentRows.reduce((sum, row) => sum + signed(row), 0);
    const cashBalanceDelta = -totalSigned;
    const preparedRows = currentRows.map(row => ({ ...row, _cloudUuid: row._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(row._cloudRevision) || 0 }));
    const removedAt = new Date().toISOString();
    const audit = this._createAutomaticAudit('transactions', 'delete', preparedRows, {
      action: 'تنظيف حركة خزينة من مراجعة الفواتير',
      details: `تنظيف ${preparedRows.length} حركة من الخزينة للفاتورة ${invoice} والعميل ${name} من نوع ${kind}. صافي أثر الإزالة على رصيد الخزينة: ${cashBalanceDelta.toFixed(2)} ج.م. لم يتم حذف العميل أو الضامن أو الفاتورة.`
    });
    if (!audit) throw new Error('تعذر إنشاء سجل تدقيق للتنظيف؛ لم يتم تغيير أي بيانات.');
    audit.treasuryReconciliationCleanupSnapshot = {
      mode, issueKind: kind, invoiceNo: invoice, customerName: name,
      transactions: preparedRows, cashBalanceDelta, removedAt,
      customerPreserved: true, salePreserved: true, guarantorsPreserved: true
    };
    // Financial transaction rows are protected from ordinary CRUD deletes by SQLite.
    // Route every approved treasury cleanup through a dedicated atomic financial cascade;
    // keep the complete removed rows in the audit snapshot and in the sync tombstones.
    const writes = [{ store: 'audit_logs', method: 'add', value: audit }];
    const financialCascade = {
      type: 'treasury-reconciliation-cleanup-v1', issueKind: kind,
      invoiceNo: invoice, customerName: name,
      transactionIds: preparedRows.map(row => Number(row.id)),
      transactionSnapshots: currentRows,
      saleId: sale ? Number(sale.id) : null,
      installmentId: installmentId == null ? null : Number(installmentId),
      expectedNetAmount: Number.isFinite(Number(expectedNetAmount)) ? Number(expectedNetAmount) : null,
      expectedInstallment: expectedInstallment ? {
        id: Number(expectedInstallment.id), saleId: Number(expectedInstallment.saleId),
        installmentNumber: Number(expectedInstallment.installmentNumber), customerId: Number(expectedInstallment.customerId || 0),
        amount: Number(expectedInstallment.amount) || 0, paidAmount: Number(expectedInstallment.paidAmount) || 0,
        status: String(expectedInstallment.status || ''), paymentStatus: String(expectedInstallment.paymentStatus || ''),
        _cloudRevision: Number(expectedInstallment._cloudRevision) || 0
      } : null
    };
    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
    const changes = [
      ...preparedRows.map(row => ({ store: 'transactions', row, action: 'delete' })),
      { store: 'audit_logs', row: audit, action: 'put' }
    ];
    const commitResult = await this.getStorageDriver().commitBatch({ writes, financialCascade, ...(cloudQueueAvailable ? { outbox: {
      changes: changes.map(change => ({ ...change, operationUuid: this.makeRecordUuid() })),
      owner: operationMeta, inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])], now: removedAt
    } } : {}) });
    this._rememberAutomaticAudit(audit);
    window.App?.invalidateDataSnapshot?.('transactions');
    window.App?.invalidateDataSnapshot?.('audit_logs');
    if (cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows => {
      window.__bakryPendingCount = rows.length; window.CloudSync?.updateBadge?.(); if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
    }).catch(() => {});
    return {
      mode, issueKind: kind, invoiceNo: invoice, customerName: name,
      deletedTransactions: Number(commitResult?.financialCascade?.deletedTransactions ?? preparedRows.length),
      transactionCodes: preparedRows.map(row => row.code || row.id),
      removedAmount: Math.round(Math.abs(totalSigned) * 100) / 100, cashBalanceDelta,
      auditId: audit.id, customerPreserved: true, salePreserved: true
    };
  },

  async _returnLegacyOrphanInvoiceGroupUnlocked({ invoiceNo, customerName, transactions = [] } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    const invoice = String(invoiceNo || '').trim().toUpperCase();
    const name = String(customerName || '').trim();
    if (!/^INV-[A-Z0-9-]+$/.test(invoice) || !name || !Array.isArray(transactions) || !transactions.length) {
      throw new TypeError('بيانات مرتجع الفاتورة التاريخية غير صالحة؛ لم يتم تغيير أي بيانات.');
    }
    const normalize = value => String(value || '').trim().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').toLocaleLowerCase('ar-EG');
    const tokenFrom = value => { const m = String(value || '').match(/\b(INV-[A-Z0-9-]+)\b/i); return m ? m[1].toUpperCase() : ''; };
    const nameFrom = value => { const m = String(value || '').match(/(?:للعميل|العميل)\s*\(([^)]*)\)/); return m ? m[1].trim() : ''; };
    const receipts = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري']);
    const reversals = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة']);
    const allowed = new Set([...receipts, ...reversals]);
    const [allTransactions, allSales] = await Promise.all([this.getAll('transactions'), this.getAll('sales')]);
    if (allSales.some(row => String(row.invoiceNo || '').trim().toUpperCase() === invoice)) {
      throw new Error('رقم الفاتورة موجود في سجل بيع حالي؛ أوقفنا تسوية المجموعة كفاتورة يتيمة.');
    }
    const eligibleHistory = allTransactions.filter(tx => !['invoice_return_history', 'invoice_return'].includes(String(tx.sourceKind || tx.source_kind || '')));
    const candidates = eligibleHistory.filter(tx => allowed.has(String(tx.category || '')) && tokenFrom(tx.description) === invoice && normalize(nameFrom(tx.description)) === normalize(name));
    const ambiguous = eligibleHistory.filter(tx => allowed.has(String(tx.category || '')) && tokenFrom(tx.description) === invoice && !nameFrom(tx.description));
    if (ambiguous.length) throw new Error('توجد حركات بنفس رقم الفاتورة دون اسم عميل واضح؛ أوقفنا العملية لحماية الخزينة.');
    const ids = rows => rows.map(row => Number(row.id)).sort((a,b) => a-b);
    const expectedIds = ids(transactions), actualIds = ids(candidates);
    if (!actualIds.length || actualIds.length !== expectedIds.length || actualIds.some((id,index) => id !== expectedIds[index])) {
      throw new Error('تغيرت مجموعة الحركات منذ فتح التقرير أو لا تطابق كل الحركات التابعة للفواتير؛ أعد الفحص.');
    }
    for (const tx of candidates) {
      if (Number(tx.saleId || 0) || Number(tx.installmentId || 0) || Number(tx.purchaseId || 0)) {
        throw new Error(`الحركة ${tx.code || tx.id} مرتبطة بسجل داخلي؛ أوقفنا التسوية لحماية البيانات.`);
      }
      const refId = Number(tx.refId || 0);
      if (refId && (await this.getById('sales', refId) || await this.getById('installments', refId))) {
        throw new Error(`الحركة ${tx.code || tx.id} تشير إلى فاتورة أو قسط حالي؛ لم ننفذ أي تعديل.`);
      }
    }
    let netCents = 0;
    for (const tx of candidates) {
      const amount = Number(tx.amount);
      const type = String(tx.type || tx.transactionType || '');
      if (!Number.isFinite(amount) || amount < 0) throw new Error(`مبلغ الحركة ${tx.code || tx.id} غير صالح؛ أوقفنا المرتجع.`);
      if (receipts.has(String(tx.category || ''))) {
        if (type !== 'قبض') throw new Error(`تصنيف التحصيل لا يطابق نوع الحركة ${tx.code || tx.id}.`);
        netCents += Math.round(amount * 100);
      } else {
        if (type !== 'صرف') throw new Error(`تصنيف العكس لا يطابق نوع الحركة ${tx.code || tx.id}.`);
        netCents -= Math.round(amount * 100);
      }
    }
    if (netCents < 0) throw new Error('عكوسات الفاتورة أكبر من المقبوضات؛ يلزم فحص يدوي قبل التسوية.');
    const refundAmount = netCents / 100;
    const returnedAt = new Date().toISOString();
    const returnToken = `orphan-${invoice}-${this.makeRecordUuid()}`;
    const refundTransaction = refundAmount > 0 ? {
      id: this.makeCloudLocalId(), code: await this.generateNextTxCode(), type: 'صرف', category: 'مرتجع فاتورة',
      amount: refundAmount, date: returnedAt.slice(0, 10), occurredAt: returnedAt,
      description: `مرتجع فاتورة تاريخية ${invoice} للعميل (${name}) — تسوية حركات يتيمة بعد التحقق`,
      invoiceNo: invoice, customerName: name, returnToken, sourceKind: 'invoice_return', sourceId: returnToken,
      returnStatus: 'legacy-orphan-settled', returnedAt,
      _cloudUuid: this.makeRecordUuid(), _cloudRevision: 0
    } : null;
    const preparedTransactions = candidates.map(row => ({ ...row, _cloudUuid: row._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(row._cloudRevision) || 0 }));
    const archivedTransactions = preparedTransactions.map(row => ({
      ...row, saleId: null, installmentId: null, originalInvoiceNo: invoice,
      returnToken, returnStatus: 'preserved-original-history',
      sourceKind: 'invoice_return_history', sourceId: returnToken
    }));
    const audit = this._createAutomaticAudit('transactions', 'delete', preparedTransactions, {
      action: 'مرتجع فاتورة تاريخية يتيمة',
      details: `تسوية الفاتورة التاريخية ${invoice} للعميل ${name}: أرشفة ${preparedTransactions.length} حركة خزينة مع إبقائها ضمن تاريخ القبض والصرف، وتسجيل سند صرف مرتجع بصافي المقبوضات ${refundAmount.toFixed(2)} ج.م حتى يكون صافي أثر العقد على الخزينة صفرًا. لم يتم حذف العميل أو تعديل المخزون لعدم وجود فاتورة بيع حالية موثقة.`
    });
    if (!audit) throw new Error('تعذر إنشاء سجل تدقيق للمرتجع؛ لم يتم تغيير أي بيانات.');
    audit.legacyOrphanInvoiceReturnSnapshot = {
      returnToken, invoiceNo: invoice, customerName: name,
      originalTransactions: preparedTransactions,
      archivedTransactions,
      refundAmount, refundTransaction, returnedAt,
      inventoryAction: 'not_changed_no_verified_current_sale_record',
      customerPreserved: true
    };
    const writes = [
      ...archivedTransactions.map(row => ({ store: 'transactions', method: 'put', value: row })),
      ...(refundTransaction ? [{ store: 'transactions', method: 'add', value: refundTransaction }] : []),
      { store: 'audit_logs', method: 'add', value: audit }
    ];
    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
    const changes = [
      ...archivedTransactions.map(row => ({ store: 'transactions', row, action: 'put' })),
      ...(refundTransaction ? [{ store: 'transactions', row: refundTransaction, action: 'put' }] : []),
      { store: 'audit_logs', row: audit, action: 'put' }
    ];
    await this.getStorageDriver().commitBatch({
      writes,
      financialCascade: {
        type: 'legacy-orphan-invoice-return-v1', invoiceNo: invoice, customerName: name,
        transactionIds: preparedTransactions.map(row => row.id),
        auditTransactionIds: preparedTransactions.map(row => row.id),
        refundAmount, refundTransactionId: refundTransaction?.id ?? null, auditLogId: audit.id, returnToken
      },
      ...(cloudQueueAvailable ? { outbox: {
        changes: changes.map(change => ({ ...change, operationUuid: this.makeRecordUuid() })),
        owner: operationMeta, inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])], now: returnedAt
      } } : {})
    });
    this._rememberAutomaticAudit(audit);
    window.App?.invalidateDataSnapshot?.('transactions');
    window.App?.invalidateDataSnapshot?.('audit_logs');
    if (cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows => {
      window.__bakryPendingCount = rows.length; window.CloudSync?.updateBadge?.();
      if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
    }).catch(() => {});
    return { invoiceNo: invoice, customerName: name, archivedTransactions: archivedTransactions.length, refundAmount, refundTransactionId: refundTransaction?.id ?? null, preservedCustomer: true, inventoryChanged: false };
  },

  async applyLegacyReturnBalanceCutover({ selectedIds = [], reviewedIds = [], cutoffDate = '2026-12-25' } = {}) {
    return this._withUserMutationLock(async () => {
      await this.ensureReady();
      this._assertUserWriteAllowed();
      if (String(cutoffDate) !== '2026-12-25') {
        throw new Error('تاريخ بدء احتساب المرتجعات ثابت في هذا الإصدار: 25/12/2026.');
      }
      const toIdSet = (values, label) => {
        if (!Array.isArray(values)) throw new TypeError(label + ' غير صالح.');
        const ids = values.map(value => Number(value));
        if (ids.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
          throw new Error(label + ' يحتوي معرّفًا غير صالح أو مكررًا.');
        }
        return new Set(ids);
      };
      const selected = toIdSet(selectedIds, 'الحركات المختارة');
      const reviewed = toIdSet(reviewedIds, 'الحركات التي تمت مراجعتها');
      if (!selected.size) throw new Error('لم يتم اختيار أي حركة لخصمها من الخزنة.');
      if ([...selected].some(id => !reviewed.has(id))) {
        throw new Error('توجد حركة مختارة لم يتم تأكيد مراجعتها؛ أوقفنا التسوية.');
      }

      const [allTransactions, allAudits] = await Promise.all([
        this.getAll('transactions'),
        this.getAll('audit_logs')
      ]);
      if (allTransactions.some(row => String(row.sourceKind || row.source_kind || '') === 'legacy-return-balance-cutover') ||
          allAudits.some(row => String(row.action || '') === 'تسوية رصيد المرتجعات التاريخية — 25/12/2026' ||
            String(row.legacyReturnBalanceCutoverSnapshot?.cutoffDate || '') === cutoffDate)) {
        throw new Error('تم تنفيذ تسوية رصيد المرتجعات التاريخية من قبل؛ لا يمكن تكرار الخصم.');
      }

      const dateKey = row => {
        for (const rawValue of [row?.createdAt, row?.created_at, row?.date, row?.timestamp]) {
          if (rawValue == null) continue;
          const raw = String(rawValue).trim();
          const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
          if (iso) return iso[1];
          const dmy = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
          if (dmy) return dmy[3] + '-' + dmy[2].padStart(2, '0') + '-' + dmy[1].padStart(2, '0');
        }
        return '';
      };
      const creditPattern = /مرتجع|مردود|استرداد|عكس|رد\s*(?:مبلغ|مقدم|تحصيل)/i;
      const reversedIds = new Set(allTransactions.map(row => Number(row.reversalOfTransactionId)).filter(id => Number.isSafeInteger(id) && id > 0));
      const candidates = allTransactions.filter(row => {
        const id = Number(row.id);
        const amount = Number(row.amount);
        const type = String(row.type || row.transactionType || '');
        const category = String(row.category || '').trim();
        const sourceKind = String(row.sourceKind || row.source_kind || '').trim();
        const description = String(row.description || row.note || '');
        const key = dateKey(row);
        if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(amount) || amount <= 0 || type !== 'قبض') return false;
        if (!key || key >= cutoffDate || !creditPattern.test(category + ' ' + description)) return false;
        if (/مشتريات|مورد/i.test(category) || ['purchase_return_cash_refund', 'supplier-payment-reversal', 'invoice_return_history', 'invoice_return'].includes(sourceKind)) return false;
        if (Number(row.purchaseId || row.purchase_id || row.supplierDueId || row.supplier_due_id || row.supplierId || row.supplier_id) > 0) return false;
        if (Number(row.reversalOfTransactionId) > 0 || reversedIds.has(id) || row.reversedAt || row.reversedByTransactionId) return false;
        return true;
      });
      const candidateIds = new Set(candidates.map(row => Number(row.id)));
      if (candidateIds.size !== reviewed.size || [...candidateIds].some(id => !reviewed.has(id))) {
        throw new Error('تغيرت قائمة الحركات المرشحة منذ فتح المعاينة؛ أعد فحص الخزنة وراجع كل الحركات مرة أخرى.');
      }
      if ([...selected].some(id => !candidateIds.has(id))) {
        throw new Error('إحدى الحركات المختارة لم تعد حركة مرتجع تاريخية مؤهلة؛ لم يتم الخصم.');
      }

      const selectedRows = candidates.filter(row => selected.has(Number(row.id)));
      const toMinor = value => {
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount <= 0) throw new Error('توجد قيمة غير صالحة ضمن الحركات التاريخية المختارة.');
        return Math.round((amount + Number.EPSILON) * 100);
      };
      const totalCents = selectedRows.reduce((sum, row) => sum + toMinor(row.amount), 0);
      const currentBalanceCents = allTransactions.reduce((sum, row) => {
        const type = String(row.type || row.transactionType || '');
        if (type !== 'قبض' && type !== 'صرف') return sum;
        const amount = Number(row.amount);
        if (!Number.isFinite(amount) || amount < 0) throw new Error('يوجد سند خزينة بمبلغ غير صالح؛ أوقفنا التسوية حتى تتم مراجعته.');
        const cents = Math.round((amount + Number.EPSILON) * 100);
        return sum + (type === 'قبض' ? cents : -cents);
      }, 0);
      if (currentBalanceCents < totalCents) {
        throw new Error('إجمالي الرصيد التاريخي المختار أكبر من صافي رصيد الخزنة المسجل حاليًا؛ يلزم جرد ومراجعة يدوية قبل الخصم.');
      }

      const identityKeys = ['branchId', 'branch', 'branchName', 'cashboxId', 'cashboxName', 'vaultId', 'vaultName', 'treasuryId', 'treasuryName', 'paymentMethod'];
      const groups = new Map();
      for (const row of selectedRows) {
        const identity = identityKeys.map(key => String(row[key] ?? '')).join('\u001f');
        if (!groups.has(identity)) groups.set(identity, { source: row, rows: [], cents: 0 });
        const group = groups.get(identity);
        group.rows.push(row);
        group.cents += toMinor(row.amount);
      }

      const nowDate = new Date();
      const now = nowDate.toISOString();
      const dateText = nowDate.getFullYear() + '-' + String(nowDate.getMonth() + 1).padStart(2, '0') + '-' +
        String(nowDate.getDate()).padStart(2, '0') + ' ' + String(nowDate.getHours()).padStart(2, '0') + ':' +
        String(nowDate.getMinutes()).padStart(2, '0') + ':' + String(nowDate.getSeconds()).padStart(2, '0');
      const adjustments = [];
      let groupIndex = 0;
      for (const group of groups.values()) {
        groupIndex += 1;
        const source = group.source;
        const adjustment = {
          id: Number(this.makeCloudLocalId()),
          code: await this.generateNextTxCode(),
          date: dateText,
          type: 'صرف',
          category: 'تسوية رصيد مرتجعات تاريخية',
          amount: group.cents / 100,
          description: 'تصفير أثر أرصدة المرتجعات القديمة قبل 25/12/2026 — خصم ' +
            group.rows.length + ' حركة مراجعة من الخزنة. السندات: ' +
            group.rows.slice(0, 20).map(row => row.code || row.id).join('، ') +
            (group.rows.length > 20 ? ' وغيرها' : ''),
          paymentMethod: source.paymentMethod || 'نقدي',
          sourceKind: 'legacy-return-balance-cutover',
          sourceId: 'legacy-return-balance-cutover:2026-12-25:' + groupIndex,
          cutoverDate: cutoffDate,
          cutoverSourceTransactionIds: group.rows.map(row => Number(row.id)),
          user: 'Admin',
          _cloudUuid: this.makeRecordUuid(),
          _cloudRevision: 0
        };
        for (const key of identityKeys.slice(0, -1)) {
          if (source[key] !== undefined && source[key] !== null && source[key] !== '') adjustment[key] = source[key];
        }
        adjustments.push(adjustment);
      }

      const settings = window.App?.Settings;
      if (typeof settings?.createLocalBackupSnapshot !== 'function') {
        throw new Error('محرك النسخ الاحتياطي غير متاح؛ لم نخصم أي مبلغ من الخزنة.');
      }
      const backup = await settings.createLocalBackupSnapshot(true, {
        automatic: true, reason: 'pre-legacy-return-balance-cutover'
      });
      if (!backup?.sqlite_snapshot?.saved) {
        throw new Error('لم يتم إنشاء نسخة SQLite احتياطية موثقة؛ لم نعتمد خصم الرصيد التاريخي.');
      }

      const audit = this._createAutomaticAudit('transactions', 'add', adjustments, {
        action: 'تسوية رصيد المرتجعات التاريخية — 25/12/2026',
        details: 'تم خصم ' + (totalCents / 100).toFixed(2) + ' ج.م من صافي رصيد الخزنة مقابل ' +
          selectedRows.length + ' حركة مرتجع تاريخية اختارها المدير بعد مراجعتها. تم الاحتفاظ بالحركات الأصلية دون حذف أو تعديل.'
      });
      if (!audit) throw new Error('تعذر إنشاء سجل التدقيق؛ لم نعتمد أي خصم.');
      audit.legacyReturnBalanceCutoverSnapshot = {
        cutoffDate,
        reviewedCandidateIds: [...reviewed].sort((a, b) => a - b),
        selectedTransactionIds: selectedRows.map(row => Number(row.id)),
        excludedTransactionIds: candidates.filter(row => !selected.has(Number(row.id))).map(row => Number(row.id)),
        selectedTransactions: selectedRows,
        adjustments,
        totalDeducted: totalCents / 100,
        reviewedAt: now
      };
      const writes = [
        ...adjustments.map(value => ({ store: 'transactions', method: 'add', value })),
        { store: 'audit_logs', method: 'add', value: audit }
      ];
      const cloud = Boolean(window.CloudSync?.isActive?.());
      const changes = [
        ...adjustments.map(row => ({ store: 'transactions', row, action: 'put' })),
        { store: 'audit_logs', row: audit, action: 'put' }
      ];
      await this.getStorageDriver().commitBatch({
        writes,
        ...(cloud ? {
          outbox: {
            changes: changes.map(change => ({ ...change, operationUuid: this.makeRecordUuid() })),
            owner: await this._cloudOperationDeviceMeta(),
            inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
            now
          }
        } : {})
      });
      this._rememberAutomaticAudit?.(audit);
      this._invalidateDataSnapshot?.('transactions');
      this._invalidateDataSnapshot?.('audit_logs');
      if (cloud) Promise.resolve(this.getOutbox()).then(rows => {
        window.__bakryPendingCount = rows.length;
        window.CloudSync?.updateBadge?.();
        window.CloudSync?.schedule?.(250);
      }).catch(() => {});
      return {
        cutoffDate,
        selectedCount: selectedRows.length,
        excludedCount: candidates.length - selectedRows.length,
        totalDeducted: totalCents / 100,
        adjustmentCount: adjustments.length,
        adjustmentCodes: adjustments.map(row => row.code),
        remainingBalance: (currentBalanceCents - totalCents) / 100
      };
    });
  },

  async returnLegacyOrphanInvoiceGroup(...args) {
    return this._withUserMutationLock(async () => {
      await this.ensureReady();
      this._assertUserWriteAllowed();
      // The backup must be captured while the same cross-tab mutation lock
      // protects the financial records, immediately before the atomic batch.
      const settings = window.App?.Settings;
      if (typeof settings?.createLocalBackupSnapshot !== 'function') {
        throw new Error('محرك النسخ الاحتياطي غير متاح؛ أوقفنا المرتجع التاريخي قبل تعديل الخزنة.');
      }
      const backup = await settings.createLocalBackupSnapshot(true, {
        automatic: true, reason: 'pre-legacy-orphan-invoice-return'
      });
      if (!backup?.sqlite_snapshot?.saved) {
        throw new Error('لم يتم إنشاء نسخة SQLite احتياطية موثقة؛ لم نعتمد المرتجع التاريخي أو نغيّر الخزنة.');
      }
      return this._returnLegacyOrphanInvoiceGroupUnlocked(...args);
    });
  },

  async clearTenantReplicaForCloudRestore(tenantId, remoteGeneration = 1) {
    this._assertUserWriteAllowed();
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
    this._assertUserWriteAllowed();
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

  // Commit installment(s), treasury transaction(s), sale balance and the audit event
  // in one SQLite transaction. The local-only runtime never uses a cloud outbox.
  async clearVerifiedTenantPartition(tenantId, remoteGeneration = 1) {
    this._assertUserWriteAllowed();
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

  async _applyDataConsistencyBatchUnlocked({ updates = [], action = 'تعديل بيانات مترابط', details = '' } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!Array.isArray(updates) || !updates.length) throw new Error('لا توجد تغييرات صالحة للحفظ.');
    const allowedStores = new Set(['customers','suppliers','products','units','sales','installments','transactions','supplier_dues','collection_notes','guarantors','cases_records']);
    const seen = new Set();
    const prepared = [];
    for (const item of updates) {
      const store = String(item?.store || '');
      const row = item?.row;
      const id = Number(row?.id);
      if (!allowedStores.has(store) || !Number.isSafeInteger(id) || id <= 0) {
        throw new Error('يوجد سجل أو مخزن غير صالح ضمن التعديل المترابط؛ لم يتم حفظ أي تغيير.');
      }
      const token = `${store}:${id}`;
      if (seen.has(token)) throw new Error(`تكرر السجل ${token} داخل خطة التعديل؛ أوقفنا الحفظ لمنع تضارب الكتابات.`);
      seen.add(token);
      const current = await this.getById(store, id);
      if (!current) throw new Error(`السجل ${store} رقم ${id} لم يعد موجودًا؛ أوقفنا العملية قبل الكتابة.`);
      if (item.expectedCloudRevision !== undefined && Number(current._cloudRevision || 0) !== Number(item.expectedCloudRevision || 0)) {
        throw new Error(`تغير السجل ${store} رقم ${id} منذ فتح شاشة التعديل؛ أعد تحميل بياناته قبل الحفظ.`);
      }
      const merged = {
        ...current,
        ...row,
        id,
        _cloudUuid: current._cloudUuid || row._cloudUuid || this.makeRecordUuid(),
        _cloudRevision: Number(current._cloudRevision ?? row._cloudRevision) || 0
      };
      const changedFields = Object.keys(row).filter(key => !['id','_cloudUuid','_cloudRevision'].includes(key) && JSON.stringify(current[key]) !== JSON.stringify(merged[key]));
      prepared.push({ store, row: merged, before: Object.fromEntries(changedFields.map(key => [key, current[key]])), after: Object.fromEntries(changedFields.map(key => [key, merged[key]])), action: 'put' });
    }

    const now = new Date();
    const timestamp = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    const user = this._activeAuditRole();
    const audit = {
      id: this.makeCloudLocalId(),
      timestamp,
      user,
      action: String(action || 'تعديل بيانات مترابط'),
      details: String(details || `حفظ ${prepared.length} سجل/سجلات في معاملة مترابطة.`),
      entityType: 'global-data-consistency',
      rollbackSafe: true,
      entityIds: prepared.map(item => ({ store: item.store, id: item.row.id })),
      changedFields: prepared.map(item => ({ store: item.store, id: item.row.id, fields: Object.keys(item.after || {}) })),
      changeSet: prepared.map(item => ({ store: item.store, id: item.row.id, before: item.before || {}, after: item.after || {} })),
      correlationId: this.makeRecordUuid(),
      _cloudUuid: this.makeRecordUuid(),
      _cloudRevision: 0
    };
    const allChanges = [...prepared, { store: 'audit_logs', row: audit, action: 'put' }];
    const writes = [
      ...prepared.map(item => ({ store: item.store, method: 'put', value: item.row })),
      { store: 'audit_logs', method: 'add', value: audit }
    ];
    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
    await this.getStorageDriver().commitBatch({
      writes,
      ...(cloudQueueAvailable ? { outbox: {
        changes: allChanges.map(item => ({ store: item.store, row: item.row, action: item.action, operationUuid: this.makeRecordUuid() })),
        owner: operationMeta,
        inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
        now: new Date().toISOString()
      } } : {})
    });

    this._rememberAutomaticAudit(audit);
    const touched = new Set([...prepared.map(item => item.store), 'audit_logs']);
    for (const store of touched) window.App?.invalidateDataSnapshot?.(store);
    if (cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows => {
      window.__bakryPendingCount = rows.length;
      window.CloudSync?.updateBadge?.();
      if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
    }).catch(() => {});
    return { updated: prepared.map(item => ({ store: item.store, id: item.row.id })), auditId: audit.id, correlationId: audit.correlationId };
  },

  async applyDataConsistencyBatch(...args) {
    return this._withUserMutationLock(() => this._applyDataConsistencyBatchUnlocked(...args));
  },

  async _applyInstallmentScheduleChangeUnlocked({ sale, expectedSaleRevision, expectedInstallmentRows = [], deleteInstallments = [], installments = [], additionalUpdates = [], additionalTransactions = [], auditDetails = 'تعديل الفاتورة وجدول الأقساط والبيانات المرتبطة في معاملة واحدة.' } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!sale || !Number.isFinite(Number(sale.id)) || Number(sale.id) <= 0) throw new Error('عقد البيع غير صالح لإعادة الجدولة.');
    if (!Array.isArray(expectedInstallmentRows) || !Array.isArray(deleteInstallments) || !Array.isArray(installments) || !Array.isArray(additionalUpdates) || !Array.isArray(additionalTransactions)) throw new Error('بيانات إعادة الجدولة غير صالحة.');
    const priorSale = await this.getById('sales', Number(sale.id));
    if (!priorSale) throw new Error('فاتورة البيع لم تعد موجودة؛ أوقفنا إعادة الجدولة.');
    if (expectedSaleRevision !== undefined && Number(priorSale._cloudRevision || 0) !== Number(expectedSaleRevision || 0)) throw new Error('تغيرت الفاتورة منذ فتح شاشة التعديل؛ أعد فتحها قبل إعادة الجدولة. لم يتم حفظ أي تغيير.');
    const preparedSale={...priorSale,...sale,id:Number(sale.id),_cloudUuid:priorSale._cloudUuid||sale._cloudUuid||this.makeRecordUuid(),_cloudRevision:Number(priorSale._cloudRevision??sale._cloudRevision)||0};
    const preparedExpectedRows = expectedInstallmentRows.map(row => ({ ...row, id: Number(row.id), _cloudRevision: Number(row._cloudRevision) || 0 }));
    if (preparedExpectedRows.some(row => !Number.isSafeInteger(row.id) || row.id <= 0) || new Set(preparedExpectedRows.map(row => row.id)).size !== preparedExpectedRows.length) throw new Error('قائمة الأقساط الأصلية غير صالحة لإعادة الجدولة.');
    const expectedIds = new Set(preparedExpectedRows.map(row => row.id));
    const preparedDeletes=deleteInstallments.map(row=>({...row,id:Number(row.id),_cloudUuid:row._cloudUuid||this.makeRecordUuid(),_cloudRevision:Number(row._cloudRevision)||0}));
    if (preparedDeletes.some(row => !expectedIds.has(row.id)) || new Set(preparedDeletes.map(row => row.id)).size !== preparedDeletes.length) throw new Error('قائمة الأقساط المطلوب إعادة بنائها لا تطابق الأقساط الأصلية.');
    const preparedAdds=installments.map(row=>({...row,id:row.id===undefined?this.makeCloudLocalId():Number(row.id),_cloudUuid:row._cloudUuid||this.makeRecordUuid(),_cloudRevision:Number(row._cloudRevision)||0}));
    const seenExtra = new Set([`sales:${preparedSale.id}`,...preparedDeletes.map(row=>`installments:${row.id}`),...preparedAdds.map(row=>`installments:${row.id}`)]);
    const preparedExtras = [];
    for (const item of additionalUpdates) {
      const store = String(item?.store || '');
      const row = item?.row;
      const id = Number(row?.id);
      if (!['customers','suppliers','products','units','installments','transactions','guarantors','supplier_dues','collection_notes'].includes(store) || !Number.isSafeInteger(id) || id <= 0) {
        throw new Error('يوجد سجل إضافي غير صالح ضمن تعديل الفاتورة؛ لم يتم حفظ أي تغيير.');
      }
      const token = `${store}:${id}`;
      if (seenExtra.has(token)) throw new Error(`تكرر السجل ${token} داخل معاملة تعديل الفاتورة.`);
      seenExtra.add(token);
      const current = await this.getById(store, id);
      if (!current) throw new Error(`السجل ${store} رقم ${id} لم يعد موجودًا؛ أوقفنا تعديل الفاتورة.`);
      if (item.expectedCloudRevision !== undefined && Number(current._cloudRevision || 0) !== Number(item.expectedCloudRevision || 0)) {
        throw new Error(`تغير السجل ${store} رقم ${id} أثناء تعديل الفاتورة؛ أعد فتح شاشة التعديل.`);
      }
      const merged = { ...current, ...row, id, _cloudUuid: current._cloudUuid || row._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(current._cloudRevision ?? row._cloudRevision) || 0 };
      const fields = Object.keys(row).filter(key => !['id','_cloudUuid','_cloudRevision'].includes(key) && JSON.stringify(current[key]) !== JSON.stringify(merged[key]));
      preparedExtras.push({ store, row: merged, before: Object.fromEntries(fields.map(key => [key,current[key]])), after: Object.fromEntries(fields.map(key => [key,merged[key]])), action: 'put' });
    }
    // New treasury settlements are added atomically with the schedule update.
    // Existing receipt rows are deliberately never rewritten during invoice edits.
    const preparedTransactionAdds = [];
    const knownTransactionCodes = new Set((await this.getAll('transactions')).map(row => String(row.code || '').trim()).filter(Boolean));
    for (const item of additionalTransactions) {
      const row = item?.row || item;
      const expectedReceiptCategory = String(preparedSale.type || '') === 'cash' ? 'مبيعات كاش' : 'مقدم قسط';
      if (String(item?.store || 'transactions') !== 'transactions' || !row || !['قبض','صرف'].includes(String(row.type || '')) || String(row.category || '') !== expectedReceiptCategory || Number(row.refId) !== Number(preparedSale.id) || !(Number.isFinite(Number(row.amount)) && Number(row.amount) > 0) || !String(row.code || '').trim()) {
        throw new Error('حركة التسوية النقدية الإضافية غير صالحة أو لا تتبع نوع الفاتورة؛ لم يتم حفظ أي تغيير.');
      }
      const code = String(row.code).trim();
      if (knownTransactionCodes.has(code)) throw new Error(`رقم إيصال التسوية ${code} مستخدم بالفعل؛ أعد المحاولة.`);
      knownTransactionCodes.add(code);
      const id = row.id === undefined || row.id === null ? this.makeCloudLocalId() : Number(row.id);
      if (!Number.isSafeInteger(id) || id <= 0 || seenExtra.has(`transactions:${id}`)) throw new Error('معرّف حركة التسوية النقدية غير صالح أو مكرر.');
      const exists = await this.getById('transactions', id);
      if (exists) throw new Error(`حركة الخزينة رقم ${id} موجودة بالفعل؛ لم يتم حفظ أي تغيير.`);
      seenExtra.add(`transactions:${id}`);
      const prepared = { ...row, id, _cloudUuid: row._cloudUuid || this.makeRecordUuid(), _cloudRevision: 0 };
      preparedTransactionAdds.push({ store: 'transactions', row: prepared, before: null, after: prepared, action: 'put' });
    }
    const auditNow = new Date();
    const auditRow = {
      id: this.makeCloudLocalId(),
      timestamp: `${auditNow.getFullYear()}-${String(auditNow.getMonth()+1).padStart(2,'0')}-${String(auditNow.getDate()).padStart(2,'0')} ${String(auditNow.getHours()).padStart(2,'0')}:${String(auditNow.getMinutes()).padStart(2,'0')}`,
      user: this._activeAuditRole(), action: 'تعديل مترابط للفاتورة', details: String(auditDetails),
      entityType: 'global-data-consistency',
      rollbackSafe: preparedDeletes.length === 0 && preparedAdds.length === 0 && preparedTransactionAdds.length === 0,
      rollbackBlockReason: preparedDeletes.length || preparedAdds.length ? 'تغيير هيكلي في جدول الأقساط؛ التراجع الآلي موقوف حتى لا تُفقد أقساط أو إيصالات.' : preparedTransactionAdds.length ? 'تسوية خزينة جديدة مرتبطة بتعديل العقد؛ راجع حركة التسوية قبل أي تراجع.' : '',
      entityIds: [{ store: 'sales', id: preparedSale.id }, ...preparedDeletes.map(row => ({ store: 'installments', id: row.id })), ...preparedAdds.map(row => ({ store: 'installments', id: row.id })), ...preparedExtras.map(item => ({ store: item.store, id: item.row.id })), ...preparedTransactionAdds.map(item => ({ store: item.store, id: item.row.id }))],
      changeSet: [{ store: 'sales', id: preparedSale.id, before: Object.fromEntries(Object.keys(sale).filter(key => !['id','_cloudUuid','_cloudRevision'].includes(key) && JSON.stringify(priorSale[key]) !== JSON.stringify(preparedSale[key])).map(key => [key,priorSale[key]])), after: Object.fromEntries(Object.keys(sale).filter(key => !['id','_cloudUuid','_cloudRevision'].includes(key) && JSON.stringify(priorSale[key]) !== JSON.stringify(preparedSale[key])).map(key => [key,preparedSale[key]])) }, ...preparedDeletes.map(row => ({ store:'installments',id:row.id,before:row,after:null })), ...preparedAdds.map(row => ({ store:'installments',id:row.id,before:null,after:row })), ...preparedExtras.map(item => ({ store:item.store,id:item.row.id,before:item.before,after:item.after })), ...preparedTransactionAdds.map(item => ({ store:item.store,id:item.row.id,before:null,after:item.row }))],
      correlationId: this.makeRecordUuid(), _cloudUuid: this.makeRecordUuid(), _cloudRevision: 0
    };
    const cloudQueueAvailable=Boolean(window.CloudSync?.isActive?.());
    const operationMeta=cloudQueueAvailable?await this._cloudOperationDeviceMeta():{};
    const changes=[
      {store:'sales',row:preparedSale,action:'put'},
      ...preparedDeletes.map(row=>({store:'installments',row,action:'delete'})),
      ...preparedAdds.map(row=>({store:'installments',row,action:'put'})),
      ...preparedExtras,
      ...preparedTransactionAdds,
      {store:'audit_logs',row:auditRow,action:'put'}
    ];
    const writes=[
      {store:'sales',method:'put',value:preparedSale},
      ...preparedDeletes.map(row=>({store:'installments',method:'delete',key:row.id})),
      ...preparedAdds.map(row=>({store:'installments',method:'add',value:row})),
      ...preparedExtras.map(item=>({store:item.store,method:'put',value:item.row})),
      ...preparedTransactionAdds.map(item=>({store:item.store,method:'add',value:item.row})),
      {store:'audit_logs',method:'add',value:auditRow}
    ];
    await this.getStorageDriver().commitBatch({
      writes,
      installmentReschedule: {
        type: 'unpaid-installment-schedule-replacement-v1',
        saleId: preparedSale.id,
        invoiceNo: String(preparedSale.invoiceNo || ''),
        expectedSaleRevision: Number(priorSale._cloudRevision || 0),
        expectedInstallmentIds: preparedExpectedRows.map(row => row.id),
        expectedInstallmentRows: preparedExpectedRows.map(row => ({ id: row.id, _cloudRevision: row._cloudRevision })),
        deleteInstallmentIds: preparedDeletes.map(row => row.id)
      },
      ...(cloudQueueAvailable ? { outbox: {
        changes: changes.map(change=>({...change,operationUuid:this.makeRecordUuid()})),
        owner: operationMeta,
        inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
        now: new Date().toISOString()
      } } : {})
    });
    this._rememberAutomaticAudit(auditRow);
    window.App?.invalidateDataSnapshot?.('sales');
    window.App?.invalidateDataSnapshot?.('installments');
    window.App?.invalidateDataSnapshot?.('audit_logs');
    for (const item of [...preparedExtras, ...preparedTransactionAdds]) window.App?.invalidateDataSnapshot?.(item.store);
    if(cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows=>{
      window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();if(window.CloudSync?.isActive?.())window.CloudSync.schedule?.(250);
    }).catch(()=>{});
    return {sale:preparedSale,deletedInstallments:preparedDeletes,installments:preparedAdds,additionalUpdates:preparedExtras.map(item=>({store:item.store,id:item.row.id})),additionalTransactions:preparedTransactionAdds.map(item=>({store:item.store,id:item.row.id})),auditId:auditRow.id,correlationId:auditRow.correlationId};
  },

  async _applyInstallmentPaymentBatchUnlocked({ installments = [], sale = null, transactions = [], updatedTransactions = [], deletedTransactions = [], collectionOperation = null } = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!Array.isArray(installments) || !installments.length) throw new Error('لا توجد أقساط لتحديثها.');
    if (!Array.isArray(transactions) || (transactions.length && transactions.length !== installments.length && !(installments.length === 1 && transactions.length <= 50))) throw new Error('عدد إيصالات التحصيل لا يطابق عدد الأقساط أو يتجاوز الحد الآمن للإلغاء.');

    const installmentIds = installments.map(item => Number(item?.id));
    if (new Set(installmentIds).size !== installmentIds.length) throw new Error('تم تحديد القسط نفسه أكثر من مرة؛ أوقفنا التحصيل الجماعي.');
    const preparedInstallments = installments.map(item => {
      if (!item || !Number.isFinite(Number(item.id)) || Number(item.id) <= 0) throw new Error('معرّف قسط غير صالح.');
      return { ...item, id: Number(item.id), _cloudUuid: item._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(item._cloudRevision) || 0 };
    });
    const preparedSale = sale ? { ...sale, id: Number(sale.id), _cloudUuid: sale._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(sale._cloudRevision) || 0 } : null;
    const collectionPlan = collectionOperation ? {
      type: 'installment-collection-v1',
      operationId: String(collectionOperation.operationId || this.makeRecordUuid()),
      installmentIds: preparedInstallments.map(row => Number(row.id))
    } : null;
    if (collectionPlan && (!collectionPlan.operationId || collectionPlan.installmentIds.some(id => !Number.isSafeInteger(id) || id <= 0))) throw new Error('معرف عملية التحصيل غير صالح.');
    const preparedTransactions = transactions.map(item => {
      const linkedInstallment = preparedInstallments.find(row => Number(row.id) === Number(item.installmentId ?? item.refId));
      return {
        ...item,
        ...(collectionPlan ? {
          collectionOperationId: collectionPlan.operationId,
          installmentId: Number(item.installmentId ?? item.refId),
          saleId: Number(item.saleId ?? linkedInstallment?.saleId ?? sale?.id),
          customerId: Number(item.customerId ?? linkedInstallment?.customerId ?? sale?.customerId)
        } : {}),
        id: item.id === undefined || item.id === null ? this.makeCloudLocalId() : Number(item.id),
        _cloudUuid: item._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(item._cloudRevision) || 0
      };
    });
    const preparedUpdatedTransactions = updatedTransactions.map(item => {
      if (!item || !Number.isFinite(Number(item.id)) || Number(item.id) <= 0) throw new Error('معرّف إيصال مطلوب لتعديله.');
      return { ...item, id: Number(item.id), _cloudUuid: item._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(item._cloudRevision) || 0 };
    });
    const preparedDeletedTransactions = deletedTransactions.map(item => {
      if (!item || !Number.isFinite(Number(item.id)) || Number(item.id) <= 0) throw new Error('معرّف إيصال مطلوب لحذفه.');
      return { ...item, id: Number(item.id), _cloudUuid: item._cloudUuid || this.makeRecordUuid(), _cloudRevision: Number(item._cloudRevision) || 0 };
    });

    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta=cloudQueueAvailable?await this._cloudOperationDeviceMeta():{};
    const changes=[
      ...preparedInstallments.map(row=>({store:'installments',row,action:'put'})),
      ...preparedTransactions.map(row=>({store:'transactions',row,action:'put'})),
      ...preparedUpdatedTransactions.map(row=>({store:'transactions',row,action:'put'})),
      ...preparedDeletedTransactions.map(row=>({store:'transactions',row,action:'delete'})),
      ...(preparedSale?[{store:'sales',row:preparedSale,action:'put'}]:[])
    ];
    const cancellationOnly = preparedTransactions.length === 0 && preparedUpdatedTransactions.length === 0
      && preparedInstallments.length > 0
      && preparedInstallments.every(row => String(row.status || row.paymentStatus || '') === 'pending' && Number(row.paidAmount || 0) === 0);
    const paymentAction = preparedDeletedTransactions.length || cancellationOnly || preparedTransactions.some(row => row.category === 'عكس تحصيل قسط')
      ? 'إلغاء تحصيل قسط'
      : preparedUpdatedTransactions.length
        ? 'تعديل إيصال تحصيل قسط'
        : preparedTransactions.length > 1
          ? 'تحصيل جماعي للأقساط'
          : 'تحصيل قسط شهري';
    const correlationId = this.makeRecordUuid();
    const receiptRows = [...preparedTransactions, ...preparedUpdatedTransactions, ...preparedDeletedTransactions];
    // Resolve customer labels from canonical customer records for newly-created audit rows.
    // Older audit entries are intentionally left untouched; no financial history is rewritten.
    let auditSale = preparedSale;
    if (!auditSale) {
      const linkedSaleId = Number(preparedInstallments.find(row => Number(row.saleId) > 0)?.saleId || 0);
      if (linkedSaleId) auditSale = await this.getById('sales', linkedSaleId);
    }
    const customerNameCache = new Map();
    const resolveInstallmentCustomerName = async installment => {
      const customerId = Number(installment.customerId || auditSale?.customerId || 0);
      if (customerId > 0) {
        if (!customerNameCache.has(customerId)) {
          const customer = await this.getById('customers', customerId);
          customerNameCache.set(customerId, String(customer?.name || '').trim());
        }
        const canonicalName = customerNameCache.get(customerId);
        if (canonicalName) return canonicalName;
      }
      return String(installment.customerName || auditSale?.customerName || '—').trim() || '—';
    };
    const resolvedCustomerNames = await Promise.all(preparedInstallments.map(resolveInstallmentCustomerName));

    // One audit row per installment means a bulk payment remains individually traceable.
    // All rows still commit atomically with the installment, treasury receipts and sale balance.
    const paymentAudits = preparedInstallments.map((installment, index) => {
      const linked = receiptRows.filter(row => Number(row.refId) === Number(installment.id) && !row.reversedAt && !row.reversedByTransactionId);
      const selectedReceipts = linked.length ? linked : (preparedInstallments.length === 1 ? receiptRows : [receiptRows[index]].filter(Boolean));
      const receiptAmount = selectedReceipts.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
      const details = `${paymentAction}: القسط رقم (${installment.installmentNumber ?? installment.id})، العميل (${resolvedCustomerNames[index] || '—'})، قيمة الإيصال (${receiptAmount.toFixed(2)} جنيه)، حالة القسط (${installment.status || installment.paymentStatus || 'غير محددة'}).`;
      return this._createAutomaticAudit('installments', 'put', [installment], {
        action: paymentAction,
        details,
        correlationId
      });
    }).filter(Boolean);
    const writes=[
      ...preparedInstallments.map(value=>({store:'installments',method:'put',value})),
      ...preparedTransactions.map(value=>({store:'transactions',method:'add',value})),
      ...preparedUpdatedTransactions.map(value=>({store:'transactions',method:'put',value})),
      ...preparedDeletedTransactions.map(row=>({store:'transactions',method:'delete',key:row.id})),
      ...(preparedSale?[{store:'sales',method:'put',value:preparedSale}]:[]),
      ...paymentAudits.map(row=>({store:'audit_logs',method:'add',value:row}))
    ];
    for (const row of paymentAudits) changes.push({store:'audit_logs',row,action:'put'});
    await this.getStorageDriver().commitBatch({
      writes,
      ...(collectionPlan ? { installmentCollection: collectionPlan } : {}),
      ...(cloudQueueAvailable ? { outbox: {
        changes: changes.map(change=>({...change,operationUuid:this.makeRecordUuid()})),
        owner: operationMeta,
        inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
        now: new Date().toISOString()
      } } : {})
    });
    if (paymentAudits.length) this._rememberAutomaticAudit(paymentAudits[0]);
    window.App?.invalidateDataSnapshot?.('installments');
    if (paymentAudits.length) window.App?.invalidateDataSnapshot?.('audit_logs');
    if(preparedTransactions.length || preparedUpdatedTransactions.length || preparedDeletedTransactions.length) window.App?.invalidateDataSnapshot?.('transactions');
    if(preparedSale) window.App?.invalidateDataSnapshot?.('sales');
    if(cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows=>{
      window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();if(window.CloudSync?.isActive?.())window.CloudSync.schedule?.(250);
    }).catch(()=>{});
    return { installments: preparedInstallments, transactions: preparedTransactions, updatedTransactions: preparedUpdatedTransactions, deletedTransactions: preparedDeletedTransactions, sale: preparedSale };
  },

  async _commitBusinessBundleUnlocked(items, options = {}) {
    await this.ensureReady();
    this._assertUserWriteAllowed();
    if (!Array.isArray(items) || !items.length) throw new Error('حزمة الحفظ المطلوبة فارغة أو غير صالحة.');
    const prepared = items.map(item => {
      if (!item || typeof item.store !== 'string' || !item.store.trim()) throw new Error('توجد عملية حفظ بدون اسم جدول صالح.');
      const method = item.method === 'put' ? 'put' : item.method === 'add' ? 'add' : null;
      if (!method) throw new Error('نوع عملية الحفظ داخل الحزمة غير مدعوم.');
      const row = { ...(item.value || {}) };
      if (method === 'put' && (row.id === undefined || row.id === null || row.id === '')) throw new Error(`معرّف سجل ${item.store} غير موجود.`);
      if (row.id === undefined || row.id === null || row.id === '') row.id = this.makeCloudLocalId();
      if (method === 'put') row.id = Number(row.id);
      row._cloudUuid ||= this.makeRecordUuid();
      row._cloudRevision = Number(row._cloudRevision) || 0;
      return { store: item.store, method, value: row };
    });

    // Keep a single compact automatic audit row per changed store/action.
    const groups = new Map();
    for (const item of prepared) {
      const key = `${item.store}:${item.method}`;
      if (!groups.has(key)) groups.set(key, { store: item.store, method: item.method, rows: [] });
      groups.get(key).rows.push(item.value);
    }
    const writes = [...prepared];
    const audits = [];
    for (const group of groups.values()) {
      const audit = this._createAutomaticAudit(group.store, group.method,
        group.rows.length === 1 ? group.rows[0] : group.rows,
        { details: options.details || `حفظ معاملة مترابطة تضم ${group.rows.length} سجلًا في قسم ${group.store} ضمن عملية SQLite ذرية.` });
      if (audit) { audits.push(audit); writes.push(this._auditWrite(audit)); }
    }

    const cloudQueueAvailable = Boolean(window.CloudSync?.isActive?.());
    const operationMeta = cloudQueueAvailable ? await this._cloudOperationDeviceMeta() : {};
    const outboxChanges = cloudQueueAvailable
      ? writes.map(write => ({ store: write.store, row: write.value, action: 'put', operationUuid: this.makeRecordUuid() }))
      : [];
    await this.getStorageDriver().commitBatch({
      writes,
      ...(cloudQueueAvailable ? { outbox: {
        changes: outboxChanges,
        coalesce: false,
        owner: operationMeta,
        inFlightOperationUuids: [...(window.CloudSync?.inFlight || [])],
        now: new Date().toISOString()
      } } : {})
    });

    for (const audit of audits) this._rememberAutomaticAudit(audit);
    for (const name of new Set(writes.map(write => write.store))) window.App?.invalidateDataSnapshot?.(name);
    if (cloudQueueAvailable) Promise.resolve(window.MotoDB.getOutbox()).then(rows => {
      window.__bakryPendingCount = rows.length;
      window.CloudSync?.updateBadge?.();
      if (window.CloudSync?.isActive?.()) window.CloudSync.schedule?.(250);
    }).catch(() => {});
    return prepared.map(item => ({ store: item.store, method: item.method, value: item.value, id: item.value.id }));
  },
  async commitBusinessBundle(items, options = {}) {
    return this._withUserMutationLock(() => this._commitBusinessBundleUnlocked(items, options));
  },

  async add(...args) { return this._withUserMutationLock(() => this._addUnlocked(...args)); },
  async addBatch(...args) { return this._withUserMutationLock(() => this._addBatchUnlocked(...args)); },
  async update(...args) { return this._withUserMutationLock(() => this._updateUnlocked(...args)); },
  async updateBatch(...args) { return this._withUserMutationLock(() => this._updateBatchUnlocked(...args)); },
  async delete(...args) { return this._withUserMutationLock(() => this._deleteUnlocked(...args)); },
  async deleteSaleCascade(...args) { return this._withUserMutationLock(() => this._deleteSaleCascadeUnlocked(...args)); },
  async returnSaleInvoice(...args) {
    return this._withUserMutationLock(async () => {
      await this.ensureReady();
      this._assertUserWriteAllowed();
      const settings = window.App?.Settings;
      if (typeof settings?.createLocalBackupSnapshot !== 'function') {
        throw new Error('محرك النسخ الاحتياطي غير متاح؛ أوقفنا مرتجع الفاتورة قبل أي تغيير.');
      }
      const backup = await settings.createLocalBackupSnapshot(true, {
        automatic: true, reason: 'pre-sale-invoice-return'
      });
      if (!backup?.sqlite_snapshot?.saved) {
        throw new Error('لم يتم إنشاء نسخة SQLite احتياطية موثقة؛ لم نعتمد مرتجع الفاتورة أو نغير الخزنة والمخزون.');
      }
      return this._returnSaleInvoiceUnlocked(...args);
    });
  },
  async cancelSaleInvoiceCompletely(...args) {
    return this._withUserMutationLock(async () => {
      await this.ensureReady();
      this._assertUserWriteAllowed();
      const settings = window.App?.Settings;
      if (typeof settings?.createLocalBackupSnapshot !== 'function') {
        throw new Error('محرك النسخ الاحتياطي غير متاح؛ أوقفنا الإلغاء الشامل للفاتورة قبل أي تغيير.');
      }
      const backup = await settings.createLocalBackupSnapshot(true, {
        automatic: true, reason: 'pre-sale-invoice-full-cancel'
      });
      if (!backup?.sqlite_snapshot?.saved) {
        throw new Error('لم يتم إنشاء نسخة SQLite احتياطية موثقة؛ لم نعتمد الإلغاء الشامل أو نغير الخزنة والمخزون.');
      }
      return this._cancelSaleInvoiceCompletelyUnlocked(...args);
    });
  },
  async deleteLegacyOrphanTransactions(...args) { return this._withUserMutationLock(() => this._deleteLegacyOrphanTransactionsUnlocked(...args)); },
  async cleanupTreasuryReconciliationIssue(...args) { return this._withUserMutationLock(() => this._cleanupTreasuryReconciliationIssueUnlocked(...args)); },
  async applyInstallmentScheduleChange(...args) { return this._withUserMutationLock(() => this._applyInstallmentScheduleChangeUnlocked(...args)); },
  async applyInstallmentPaymentBatch(...args) { return this._withUserMutationLock(() => this._applyInstallmentPaymentBatchUnlocked(...args)); },
  async generateNextCode(name,prefix) { const rows=await this.getAll(name); let max=1000; rows.forEach(x=>{const m=String(x.code||'').match(/-(\d+)$/);if(m)max=Math.max(max,Number(m[1]));}); return `${prefix}-${max+1}`; },
  async generateNextInvoiceNo() { const [rows,audits]=await Promise.all([this.getAll('sales'),this.getAll('audit_logs')]); let max=1000; const take=value=>{const normalized=String(value||'').trim().toUpperCase();if(!normalized.startsWith('INV-'))return;const m=normalized.match(/(\d+)$/);if(m&&Number.isSafeInteger(Number(m[1])))max=Math.max(max,Number(m[1]));}; rows.forEach(row=>take(row.invoiceNo)); audits.forEach(row=>{take(row.invoiceNo);const full=row.invoiceFullCancelSnapshot;if(full){take(full.invoiceNo);take(full.sale?.invoiceNo);}const returned=row.invoiceReturnSnapshot;if(returned){take(returned.invoiceNo);take(returned.sale?.invoiceNo);}const orphan=row.legacyOrphanInvoiceReturnSnapshot;if(orphan)take(orphan.invoiceNo);}); return `INV-${max+1}`; },
  async generateNextTxCode() { return this.generateNextCode('transactions','TX'); },
  async checkAndSeedData() { await this.ensureReady(); return true; }
});
