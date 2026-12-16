/* Bakry ERP — Global, atomic, auditable master-data updates. */
(() => {
  'use strict';

  const ENTITY_LABELS = Object.freeze({
    customers: 'العميل', suppliers: 'المورد', products: 'الموديل', units: 'الوحدة',
    sales: 'الفاتورة', installments: 'القسط', transactions: 'المعاملة'
  });
  const CHANGEABLE_FIELDS = Object.freeze({
    customers: new Set(['code','name','phone','nid','address','type','notes']),
    suppliers: new Set(['code','name','phone','nid','address','type','notes']),
    products: new Set(['code','brand','year','cc','price','supplierId','notes']),
    units: new Set(['productId','branch','branchUuid','chassis','motor','color','cost','supplierId','status','soldPrice','soldDate']),
    sales: new Set(['invoiceNo','customerId','unitId','type','branch','branchUuid','invoiceBranch','saleDate','salePrice','originalPrice','downpayment','months','monthlyPayment','remainingAmount','firstInstallmentDate','lastInstallment','installmentSchedule','installmentScheduleType','notes','guaranteeNotes','g1_name','g1_phone','g1_nid','g1_rel','g1_address','g2_name','g2_phone','g2_nid','g2_rel','g2_address','g3_name','g3_phone','g3_nid','g3_rel','g3_address']),
    installments: new Set(['saleId','customerId','installmentNumber','amount','dueDate','status','paidAmount','paidDate','notes']),
    transactions: new Set(['code','date','type','category','amount','description','refId','user','paymentMethod'])
  });

  const jsonEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const replaceText = (value, from, to) => {
    const source = String(value ?? '');
    if (!from || !source.includes(from)) return source;
    return source.split(from).join(String(to ?? ''));
  };
  const cleanPatch = (store, row) => {
    const allowed = CHANGEABLE_FIELDS[store];
    if (!allowed) throw new Error(`نوع السجل ${store} غير مدعوم في محرّك التعديل المترابط.`);
    const patch = {};
    for (const [key, value] of Object.entries(row || {})) {
      if (key === 'id' || key === '_cloudUuid' || key === '_cloudRevision') continue;
      if (!allowed.has(key)) throw new Error(`الحقل ${key} غير مسموح بتعديله داخل ${store} من هذه الواجهة.`);
      patch[key] = value;
    }
    return patch;
  };

  async function transactionsForMasterChange(store, prior, next) {
    const updates = [];
    const transactions = await MotoDB.getAll('transactions');
    const addTx = (tx, description) => {
      if (!jsonEqual(tx.description || '', description)) updates.push({ store: 'transactions', row: { ...tx, description }, expectedCloudRevision: Number(tx._cloudRevision || 0) });
    };

    if (store === 'customers') {
      const customerSales = (await MotoDB.getAll('sales')).filter(sale => Number(sale.customerId) === Number(prior.id));
      const saleIds = new Set(customerSales.map(sale => Number(sale.id)));
      const installments = (await MotoDB.getAll('installments')).filter(row => saleIds.has(Number(row.saleId)));
      const installmentIds = new Set(installments.map(row => Number(row.id)));
      // Keep sale and legal-case display snapshots aligned with the stable customerId.
      for (const sale of customerSales) {
        if (Object.prototype.hasOwnProperty.call(sale, 'customerName') && sale.customerName !== next.name) {
          updates.push({ store: 'sales', row: { ...sale, customerName: next.name }, expectedCloudRevision: Number(sale._cloudRevision || 0) });
        }
      }
      const cases = await MotoDB.getAll('cases_records');
      const customerNid = window.App?.Security?.decrypt?.(next.nid) || next.nid || '';
      for (const caseRow of cases) {
        if (caseRow.partyType !== 'customer' || Number(caseRow.linkedCustomerId || caseRow.linkedPersonId) !== Number(prior.id)) continue;
        const updatedCase = { ...caseRow, personName: next.name, nationalId: customerNid };
        if (JSON.stringify(updatedCase) !== JSON.stringify(caseRow)) updates.push({ store: 'cases_records', row: updatedCase, expectedCloudRevision: Number(caseRow._cloudRevision || 0) });
      }
      for (const tx of transactions) {
        const invoiceReceipt = saleIds.has(Number(tx.refId)) && ['مبيعات كاش','مقدم قسط'].includes(tx.category);
        const installmentReceipt = tx.category === 'قسط شهري' && installmentIds.has(Number(tx.refId));
        if (!invoiceReceipt && !installmentReceipt) continue;
        addTx(tx, replaceText(tx.description, String(prior.name || ''), String(next.name || '')));
      }
    } else if (store === 'suppliers') {
      const units = (await MotoDB.getAll('units')).filter(unit => Number(unit.supplierId) === Number(prior.id));
      const unitIds = new Set(units.map(unit => Number(unit.id)));
      const products = (await MotoDB.getAll('products')).filter(product => Number(product.supplierId) === Number(prior.id));
      const productIds = new Set(products.map(product => Number(product.id)));
      for (const tx of transactions) {
        const linkedUnitPurchase = tx.category === 'شراء بضاعة' && unitIds.has(Number(tx.refId));
        const linkedProductPurchase = tx.category === 'شراء بضاعة' && [...productIds].some(id => String(tx.description || '').includes(`(${id})`));
        if (linkedUnitPurchase || linkedProductPurchase) addTx(tx, replaceText(tx.description, String(prior.name || ''), String(next.name || '')));
      }
    } else if (store === 'units') {
      const relatedSales = (await MotoDB.getAll('sales')).filter(sale => Number(sale.unitId) === Number(prior.id));
      const saleIds = new Set(relatedSales.map(sale => Number(sale.id)));
      const customers = new Map((await MotoDB.getAll('customers')).map(customer => [Number(customer.id), customer]));
      const products = new Map((await MotoDB.getAll('products')).map(product => [Number(product.id), product]));
      const product = next.productId ? products.get(Number(next.productId)) : null;
      const priorProduct = prior.productId ? products.get(Number(prior.productId)) : null;
      const oldSupplierId = prior.supplierId || priorProduct?.supplierId || null;
      const newSupplierId = next.supplierId || null;
      const oldSupplier = oldSupplierId ? await MotoDB.getById('suppliers', oldSupplierId) : null;
      const supplier = newSupplierId ? await MotoDB.getById('suppliers', newSupplierId) : null;
      const saleById = new Map(relatedSales.map(sale => [Number(sale.id), sale]));
      for (const tx of transactions) {
        if (tx.category === 'شراء بضاعة' && Number(tx.refId) === Number(prior.id)) {
          let desc = String(tx.description || '');
          desc = replaceText(desc, String(prior.chassis || ''), String(next.chassis || ''));
          desc = replaceText(desc, String(prior.motor || ''), String(next.motor || ''));
          if (oldSupplier) desc = replaceText(desc, oldSupplier.name, supplier?.name || '');
          addTx(tx, desc);
        } else if (['مبيعات كاش','مقدم قسط'].includes(tx.category) && saleIds.has(Number(tx.refId))) {
          const sale = saleById.get(Number(tx.refId));
          const customer = customers.get(Number(sale?.customerId));
          const kind = sale?.type === 'cash' ? 'كاش' : 'قسط';
          const desc = `فاتورة بيع ${kind} رقم (${sale?.invoiceNo || ''}) للعميل (${customer?.name || ''}) - فرع (${sale?.branch || ''}) - شاسيه: ${next.chassis || ''}`;
          addTx(tx, desc);
        }
      }
    } else if (store === 'products') {
      const units = (await MotoDB.getAll('units')).filter(unit => Number(unit.productId) === Number(prior.id));
      const unitIds = new Set(units.map(unit => Number(unit.id)));
      const relatedSales = (await MotoDB.getAll('sales')).filter(sale => unitIds.has(Number(sale.unitId)));
      const saleIds = new Set(relatedSales.map(sale => Number(sale.id)));
      for (const tx of transactions) {
        if (tx.category === 'شراء بضاعة' && unitIds.has(Number(tx.refId))) {
          let description = replaceText(tx.description, String(prior.brand || ''), String(next.brand || ''));
          const unit = units.find(item => Number(item.id) === Number(tx.refId));
          const effectiveOldSupplierId = unit?.supplierId || prior.supplierId || null;
          const effectiveNewSupplierId = unit?.supplierId || next.supplierId || null;
          if (effectiveOldSupplierId !== effectiveNewSupplierId) {
            const [oldSupplier, newSupplier] = await Promise.all([
              effectiveOldSupplierId ? MotoDB.getById('suppliers', effectiveOldSupplierId) : null,
              effectiveNewSupplierId ? MotoDB.getById('suppliers', effectiveNewSupplierId) : null
            ]);
            if (oldSupplier) description = replaceText(description, oldSupplier.name, newSupplier?.name || '');
          }
          addTx(tx, description);
        } else if (['مبيعات كاش','مقدم قسط'].includes(tx.category) && saleIds.has(Number(tx.refId))) {
          const sale = relatedSales.find(item => Number(item.id) === Number(tx.refId));
          const unit = units.find(item => Number(item.id) === Number(sale?.unitId));
          const customer = sale ? await MotoDB.getById('customers', sale.customerId) : null;
          const kind = sale?.type === 'cash' ? 'كاش' : 'قسط';
          addTx(tx, `فاتورة بيع ${kind} رقم (${sale?.invoiceNo || ''}) للعميل (${customer?.name || ''}) - فرع (${sale?.branch || ''}) - شاسيه: ${unit?.chassis || ''}`);
        }
      }
    }
    return updates;
  }

  async function validateMasterReferences(store, next) {
    const exists = async (name, id, label) => {
      if (id === null || id === undefined || id === '') return null;
      const normalized = Number(id);
      if (!Number.isSafeInteger(normalized) || normalized <= 0) throw new Error(`${label} غير صالح.`);
      const row = await MotoDB.getById(name, normalized);
      if (!row) throw new Error(`${label} رقم ${normalized} غير موجود؛ لم يتم حفظ التعديل.`);
      return row;
    };
    if (store === 'products') await exists('suppliers', next.supplierId, 'المورد المرتبط بالموديل');
    if (store === 'units') {
      await exists('products', next.productId, 'الموديل المرتبط بالوحدة');
      await exists('suppliers', next.supplierId, 'المورد المرتبط بالوحدة');
    }
    if (store === 'sales') {
      await exists('customers', next.customerId, 'العميل المرتبط بالفاتورة');
      await exists('units', next.unitId, 'الوحدة المرتبطة بالفاتورة');
      const invoiceNo = String(next.invoiceNo || '').trim();
      if (invoiceNo) {
        const collisions = (await MotoDB.getAll('sales')).filter(item => Number(item.id) !== Number(next.id) && String(item.invoiceNo || '').trim() === invoiceNo);
        if (collisions.length) throw new Error(`رقم الفاتورة ${invoiceNo} مستخدم بالفعل في فاتورة أخرى.`);
      }
    }
    if (store === 'installments') {
      await exists('sales', next.saleId, 'فاتورة القسط');
      await exists('customers', next.customerId, 'عميل القسط');
    }
  }

  function summarizeDiff(prior, next, patch) {
    const labels = {
      name: 'الاسم', phone: 'الهاتف', nid: 'الرقم القومي', address: 'العنوان',
      chassis: 'الشاسيه', motor: 'الموتور', supplierId: 'المورد', productId: 'الموديل',
      saleDate: 'تاريخ البيع', salePrice: 'قيمة البيع', downpayment: 'المقدم',
      customerId: 'العميل', unitId: 'الوحدة', branch: 'الفرع', notes: 'الملاحظات'
    };
    return Object.keys(patch).filter(key => !jsonEqual(prior[key], next[key])).map(key => {
      const protectedField = ['phone','nid','g1_phone','g1_nid','g2_phone','g2_nid','g3_phone','g3_nid'].includes(key);
      return {
        field: labels[key] || key,
        before: protectedField ? 'بيانات محمية' : String(prior[key] ?? '—'),
        after: protectedField ? 'تم تحديث البيانات المحمية' : String(next[key] ?? '—')
      };
    });
  }

  function assertStage5CComplete() {
    let report = null;
    try { report = JSON.parse((window.localStorage || localStorage).getItem('bakry_erp_stage5c_legacy_audit_v1') || 'null'); } catch (_) {}
    if (!report || report.release !== window.BakryAppRelease?.version || report.reportComplete !== true || report.sourceReadMode !== 'readonly' || report.sourceDatabaseMutated !== false || report.businessDataMutated !== false) {
      throw new Error('لحماية بيانات Brave، شغّل تدقيق Stage 5C للقراءة فقط وصدّر تقريرًا مكتملًا قبل استخدام نظام التعديل المترابط. لم يتم حفظ أي تغيير.');
    }
    return true;
  }

  async function buildMasterPreview(store, row) {
    if (!ENTITY_LABELS[store] || !CHANGEABLE_FIELDS[store]) throw new Error('نوع السجل غير مدعوم للتعديل المترابط.');
    const id = Number(row?.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('معرّف السجل غير صالح.');
    const prior = await MotoDB.getById(store, id);
    if (!prior) throw new Error('السجل المطلوب تعديله غير موجود.');
    const patch = cleanPatch(store, row);
    const next = { ...prior, ...patch, id };
    // customers.displayName is the SQLite canonical field and `name` is its
    // legacy application alias. Keep both spellings identical on edits so a
    // stale value inherited from the stored row cannot trigger alias conflict.
    if (store === 'customers' && Object.prototype.hasOwnProperty.call(patch, 'name')) {
      const canonicalName = String(patch.name ?? '').trim();
      next.name = canonicalName;
      next.displayName = canonicalName;
    }
    await validateMasterReferences(store, next);
    const fieldDiffs = summarizeDiff(prior, next, patch);
    if (!fieldDiffs.length) return { store, id, prior, next, updates: [], fieldDiffs, affectedCount: 0, noChange: true };
    const relatedUpdates = await transactionsForMasterChange(store, prior, next);
    const updates = [{ store, row: next, expectedCloudRevision: Number(prior._cloudRevision || 0) }, ...relatedUpdates];
    return { store, id, prior, next, updates, fieldDiffs, affectedCount: updates.length - 1, noChange: false };
  }

  async function saveMaster(store, row, options = {}) {
    // The global consistency workflow now uses the single active SQLite driver.
    await MotoDB.ensureReady?.();
    const activeDriver = MotoDB.getStorageDriver?.();
    const bridgeState = window.BakrySQLiteBridge?.status?.() || {};
    const canonicalDb = MotoDB.dbName === 'bakry_erp_clean_local_v1.sqlite'
      && activeDriver?.databaseName === MotoDB.dbName;
    const browserSqlite = activeDriver?.kind === 'sqlite-opfs'
      && bridgeState.sourceEngine === 'SQLite WASM/OPFS'
      && (bridgeState.originLockHeld === true || bridgeState.sharedOwnerConnected === true);
    const nativeSqlite = activeDriver?.kind === 'sqlite-native'
      && bridgeState.desktopNative === true && bridgeState.nativeReady === true
      && bridgeState.workerType === 'LocalFastAPI'
      && bridgeState.sourceEngine === 'SQLite Native/Python';
    const sqliteReady = canonicalDb && (browserSqlite || nativeSqlite)
      && bridgeState.connected === true && bridgeState.liveWritesEnabled === true
      && bridgeState.businessDatabaseOpen === true
      && bridgeState.operationalDatabaseName === MotoDB.dbName
      && MotoDB._isDatabaseUsable?.() === true;
    if (!sqliteReady) {
      throw new Error('لم يتم التحقق من اتصال SQLite المحلي المعتمد أو صلاحية الكتابة إلى قاعدة البيانات التشغيلية؛ أوقفنا العملية دون استخدام أي محرك بديل.');
    }
    const preview = await buildMasterPreview(store, row);
    if (preview.noChange) return { unchanged: true, updated: [] };
    const label = ENTITY_LABELS[store];
    const changeText = preview.fieldDiffs.map(item => `${item.field}: ${item.before} ← ${item.after}`).join('؛ ');
    const message = `مراجعة التعديل قبل الحفظ\n${label} رقم ${preview.id}\n${changeText}\n\nسيتم تحديث ${preview.updates.length} سجلًا في معاملة واحدة، منها ${preview.affectedCount} سجل/سجلات مرتبطة. سيتم تسجيل القيم قبل وبعد التعديل. هل تعتمد؟`;
    const confirmed = options.skipConfirm === true || await (window.BakryDialogs?.confirm ? window.BakryDialogs.confirm(message) : Promise.resolve(window.confirm(message)));
    if (!confirmed) return { cancelled: true, updated: [] };
    return MotoDB.applyDataConsistencyBatch({
      updates: preview.updates,
      action: `تعديل ${label} مترابط`,
      details: `${label} رقم ${preview.id} · ${changeText} · السجلات التابعة المحدثة: ${preview.affectedCount}`
    });
  }

  async function rollbackAudit(auditId) {
    const audit = await MotoDB.getById('audit_logs', Number(auditId));
    if (!audit || audit.entityType !== 'global-data-consistency' || !Array.isArray(audit.changeSet) || !audit.changeSet.length) {
      throw new Error('لا توجد لقطة تراجع صالحة لهذا التعديل.');
    }
    const updates = [];
    for (const item of audit.changeSet) {
      const current = await MotoDB.getById(item.store, item.id);
      if (!current) throw new Error(`تعذر التراجع: السجل ${item.store} رقم ${item.id} لم يعد موجودًا؛ لم يحدث أي تغيير.`);
      for (const [field, expectedAfter] of Object.entries(item.after || {})) {
        if (!jsonEqual(current[field], expectedAfter)) throw new Error(`تعذر التراجع الآمن: الحقل ${field} في ${item.store} رقم ${item.id} تغير بعد العملية الأصلية. لم يحدث أي تغيير.`);
      }
      updates.push({ store: item.store, row: { ...current, ...(item.before || {}) } });
    }
    return MotoDB.applyDataConsistencyBatch({
      updates,
      action: 'تراجع آمن عن تعديل مترابط',
      details: `تراجع مشروط عن سجل المراجعة رقم ${audit.id}. تم التحقق من أن كل القيم ما زالت تطابق نتيجة التعديل الأصلي.`
    });
  }

  window.BakryGlobalDataConsistency = Object.freeze({
    version: '1.0.0',
    assertStage5CComplete,
    buildMasterPreview,
    saveMaster,
    applyBatch: options => MotoDB.applyDataConsistencyBatch(options),
    rollbackAudit,
    labels: ENTITY_LABELS
  });
})();
