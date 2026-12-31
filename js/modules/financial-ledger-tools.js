/* V9.4.21 R6.5 HF65 — HF28+HF29 expense ledger, legacy review and safe financial reversals. */
(() => {
  'use strict';
  const App = window.App;
  if (!App || !window.MotoDB) return;
  const money = value => Math.round((Number(value) || 0) * 100) / 100;
  const fmt = value => money(value).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج.م';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const reversalCategories = window.BakryLiveMetrics?.REVERSAL_CATEGORIES || new Set(['عكس تحصيل قسط','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل','مرتجع فاتورة','مرتجع مشتريات','عكس مصروف']);
  const purchaseCategories = new Set(['شراء بضاعة','سداد مشتريات','مرتجع مشتريات','سداد مورد','دفعة مورد','سداد فاتورة مورد']);

  function classifyExpense(tx) {
    if (typeof window.BakryLiveMetrics?.isOperatingExpense === 'function') {
      return window.BakryLiveMetrics.isOperatingExpense(tx);
    }
    const type = String(tx?.type || tx?.transactionType || '').trim();
    const category = String(tx?.category || '').trim();
    const hasId = value => value !== null && value !== undefined && value !== '' && Number(value) > 0;
    if (type !== 'صرف' || !(Number(tx?.amount) > 0) || reversalCategories.has(category) || purchaseCategories.has(category)) return false;
    if (hasId(tx?.reversalOfTransactionId) || ['saleId','sale_id','installmentId','installment_id','purchaseId','purchase_id','supplierDueId','supplier_due_id','supplierId','supplier_id','unitId','unit_id','refId','ref_id'].some(key => hasId(tx?.[key]))) return false;
    const sourceKind = String(tx?.sourceKind || tx?.source_kind || '').trim();
    if (sourceKind && !['expense','manual_expense','legacy_expense'].includes(sourceKind)) return false;
    const description = String(tx?.description || tx?.note || '');
    if (/عكس|مرتجع|استرداد|رد فرق المقدم|تحصيل قسط|مقدم قسط|شراء بضاعة|سداد مورد|سداد مشتريات/i.test(description)) return false;
    return true;
  }

  function displayCategory(tx) {
    return window.BakryLiveMetrics?.expenseDisplayCategory?.(tx) || String(tx?.category || '').trim() || 'مصروف قديم غير محدد';
  }

  async function loadExpenses() {
    await MotoDB.ensureReady();
    const transactions = await MotoDB.getAll('transactions');
    const outgoing = transactions.filter(tx => String(tx?.type || tx?.transactionType || '').trim() === 'صرف');
    const expenses = outgoing.filter(classifyExpense).sort((a,b) => {
      const da = Date.parse(String(a.date || a.occurredAt || '').replace(' ', 'T')) || 0;
      const db = Date.parse(String(b.date || b.occurredAt || '').replace(' ', 'T')) || 0;
      return db - da || Number(b.id) - Number(a.id);
    });
    this._expenseDiagnostics = { outgoingCount: outgoing.length, expenseCount: expenses.length, excludedCount: Math.max(0, outgoing.length-expenses.length), unclassifiedCount: expenses.filter(tx => !String(tx.category || '').trim() || String(tx.category).trim() === 'غير مصنف').length };
    return expenses;
  }

  async function renderExpenses() {
    const body = document.getElementById('expense-ledger-body');
    const summary = document.getElementById('expense-ledger-summary');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="11" class="text-center text-muted">جارٍ تحميل المصروفات من SQLite…</td></tr>';
    try {
      const rows = await loadExpenses.call(this);
      this._rows = rows;
      paintRows.call(this);
      const spent = rows.reduce((sum,row) => sum + money(row.amount), 0);
      const reversed = rows.reduce((sum,row) => sum + Math.min(money(row.amount), Math.max(0,money(row.reversedAmount))), 0);
      const unknown = this._expenseDiagnostics?.unclassifiedCount || 0;
      if (summary) summary.textContent = `عدد المصروفات: ${rows.length.toLocaleString('ar-EG')} — الإجمالي: ${fmt(spent)} — المعاد للخزينة: ${fmt(reversed)} — الصافي: ${fmt(spent-reversed)}${unknown ? ` — قديم غير محدد: ${unknown.toLocaleString('ar-EG')}` : ''}`;
    } catch (error) {
      console.error('Expense ledger read failed:', error);
      body.innerHTML = `<tr><td colspan="11" class="text-center text-danger">تعذر تحميل المصروفات: ${esc(error?.message || error)}</td></tr>`;
      if (summary) summary.textContent = 'تعذر قراءة سجل المصروفات.';
    }
  }

  function paintRows() {
    const body = document.getElementById('expense-ledger-body');
    if (!body) return;
    const query = String(document.getElementById('expense-ledger-search')?.value || '').trim().toLocaleLowerCase('ar-EG');
    const rows = (this._rows || []).filter(tx => !query || [tx.code,tx.category,tx.description,tx.date,tx.user,tx.expenseDestination,tx.branch,tx.branchName,tx.recipient,tx.payee,tx.beneficiary,tx.paymentMethod].join(' ').toLocaleLowerCase('ar-EG').includes(query));
    if (!rows.length) {
      const excluded = Number(this._expenseDiagnostics?.excludedCount || 0);
      const note = excluded
        ? `لا توجد مصروفات تشغيلية مستقلة ضمن البيانات الحالية. تم استبعاد ${excluded.toLocaleString('ar-EG')} حركة صرف لأنها مرتبطة بتحصيلات أو أقساط أو مرتجعات أو مشتريات، وليست مصروفات.`
        : 'لا توجد مصروفات تشغيلية مسجلة حاليًا في SQLite.';
      body.innerHTML = `<tr><td colspan="11" class="text-center text-muted">${esc(note)}</td></tr>`;
      return;
    }
    body.innerHTML = rows.map(tx => {
      const amount = money(tx.amount);
      const reversed = Math.min(amount, Math.max(0,money(tx.reversedAmount)));
      const remaining = Math.max(0,money(amount-reversed));
      const action = remaining > 0.009
        ? `<button type="button" class="btn btn-warning btn-xs" onclick="App.FinancialLedgerTools.reverseExpense(${Number(tx.id)})">إلغاء / إعادة للخزينة</button>`
        : '<span class="expense-ledger-reversed">ملغي بالكامل</span>';
      const destination = tx.expenseDestination || tx.branch || tx.branchName || tx.recipient || tx.payee || tx.beneficiary || 'غير محدد في السند القديم';
      const category = displayCategory(tx);
      return `<tr><td>${esc(tx.date || tx.occurredAt || '—')}</td><td>${esc(tx.code || tx.id)}</td><td>${esc(category)}</td><td>${esc(tx.description || '—')}</td><td>${esc(destination)}</td><td>${esc(tx.paymentMethod || 'نقدي')}</td><td>${esc(tx.user || tx.createdBy || '—')}</td><td>${fmt(amount)}</td><td>${fmt(reversed)}</td><td>${fmt(remaining)}</td><td>${action}</td></tr>`;
    }).join('');
  }

  async function reverseExpense(transactionId, providedAdminPassword = null) {
    const role = String(window.currentRole || (typeof currentRole !== 'undefined' ? currentRole : '') || '');
    if (!['admin','accounting'].includes(role)) { await BakryDialogs.alert('إلغاء المصروفات متاح لمدير النظام أو موظف الحسابات فقط.'); return; }
    const original = await MotoDB.getById('transactions', transactionId);
    if (!original || !classifyExpense(original)) { await BakryDialogs.alert('المصروف لم يعد متاحًا أو لا ينتمي إلى سجل المصروفات.'); return; }
    const originalAmount = money(original.amount);
    const alreadyReversed = Math.min(originalAmount, Math.max(0,money(original.reversedAmount)));
    const remaining = Math.max(0,money(originalAmount-alreadyReversed));
    if (remaining <= 0.009) { await BakryDialogs.alert('تم إلغاء هذا المصروف بالكامل بالفعل.'); return; }
    const raw = window.prompt(`المصروف ${original.code || original.id}\nالقيمة الأصلية: ${fmt(originalAmount)}\nالمعاد للخزينة: ${fmt(alreadyReversed)}\nالمتاح للإلغاء: ${fmt(remaining)}\n\nأدخل المبلغ الذي عاد فعليًا إلى الخزينة (يمكن الإلغاء الجزئي):` , String(remaining.toFixed(2)));
    if (raw === null) return;
    const amount = money(raw.replace(/,/g,''));
    if (!Number.isFinite(amount) || amount <= 0 || amount > remaining + 0.009) { await BakryDialogs.alert('المبلغ غير صالح أو أكبر من المتبقي الذي لم يُلغَ بعد.'); return; }
    const defaultReason = (!String(original.category || '').trim() || String(original.category).trim() === 'غير مصنف')
      ? 'استرداد مصروف قديم غير محدد السبب' : `استرداد مصروف: ${displayCategory(original)}`;
    const reversalReason = window.prompt('اكتب سبب استرداد المبلغ الذي عاد فعليًا للخزينة:', defaultReason);
    if (reversalReason === null) return;
    if (!String(reversalReason).trim()) { await BakryDialogs.alert('يجب تسجيل سبب الاسترداد لحفظه في سجل التدقيق.'); return; }
    const password = providedAdminPassword === null
      ? await BakryDialogs.password('تأكيد عكس المصروف: أدخل كلمة مرور المدير.')
      : String(providedAdminPassword);
    if (password === null) return;
    const passwordValid = typeof App.Auth?.checkPasswordMatch === 'function'
      ? Boolean(App.Auth.checkPasswordMatch('admin', password))
      : password === PWD_CONFIG.admin;
    if (!passwordValid) { await BakryDialogs.alert('كلمة مرور المدير غير صحيحة؛ لم يتم تغيير أي بيانات.'); return false; }
    if (!await BakryDialogs.confirm(`سيتم تسجيل قبض عكسي بقيمة ${fmt(amount)} للخزينة، وربطه بالمصروف ${original.code || original.id}. سيبقى السند الأصلي محفوظًا. هل تؤكد؟`)) return;

    let result;
    try {
      await MotoDB._withUserMutationLock(async () => {
      MotoDB._assertUserWriteAllowed();
      const current = await MotoDB.getById('transactions', transactionId);
      if (!current || !classifyExpense(current)) throw new Error('تغير السند أو لم يعد مصروفًا صالحًا.');
      const currentAmount = money(current.amount);
      const currentReversed = Math.max(0,money(current.reversedAmount));
      const available = Math.max(0,money(currentAmount-currentReversed));
      if (Math.abs(currentAmount-originalAmount)>0.009 ||
          Number(current._cloudRevision || 0) !== Number(original._cloudRevision || 0) ||
          amount>available+0.009) {
        throw new Error('تغير مبلغ المصروف أو نسخته منذ فتح المراجعة؛ أعد التحميل قبل الإلغاء.');
      }
      const settings = window.App?.Settings;
      if (typeof settings?.createLocalBackupSnapshot !== 'function') {
        throw new Error('محرك النسخ الاحتياطي المالي غير متاح؛ لم نعكس المصروف.');
      }
      const backup = await settings.createLocalBackupSnapshot(true, {
        automatic: true, reason: 'pre-expense-reversal'
      });
      if (!backup?.sqlite_snapshot?.saved) {
        throw new Error('لم يتم إنشاء نسخة SQLite احتياطية موثقة؛ لم نعكس المصروف أو نغير الخزنة.');
      }
      const now = new Date();
      const timestamp = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
      const txId = MotoDB.makeCloudLocalId();
      const txCode = await MotoDB.generateNextTxCode();
      const updatedOriginal = { ...current, reversedAmount: money(currentReversed+amount), reversalStatus: currentReversed+amount >= currentAmount-0.009 ? 'reversed' : 'partially_reversed', lastReversedAt: now.toISOString(), _cloudUuid: current._cloudUuid || MotoDB.makeRecordUuid(), _cloudRevision: Number(current._cloudRevision)||0 };
      const reversal = { id:txId, code:txCode, date:timestamp, type:'قبض', category:'عكس مصروف', amount, paymentMethod:current.paymentMethod || 'نقدي', description:`استرداد مصروف ${current.code || current.id} — ${displayCategory(current)} — ${String(reversalReason).trim()}`, sourceKind:'expense_reversal', sourceId:String(current.id), reversalOfTransactionId:Number(current.id), originalExpenseCode:String(current.code || current.id), reversalReason:String(reversalReason).trim(), user:role==='admin'?'Admin':'موظف حسابات', _cloudUuid:MotoDB.makeRecordUuid(), _cloudRevision:0 };
      // Preserve the original treasury/branch identity if this legacy record carried one.
      for (const key of ['branchId','branch','branchName','cashboxId','cashboxName','vaultId','vaultName','treasuryId','treasuryName']) {
        if (current[key] !== undefined && current[key] !== null && current[key] !== '') reversal[key] = current[key];
      }
      const audit = MotoDB._createAutomaticAudit('transactions','put',[updatedOriginal,reversal],{action:'إلغاء مصروف وإعادة المبلغ للخزينة',details:`عكس مصروف ${current.code || current.id} بمبلغ ${amount.toFixed(2)} ج.م. التصنيف ${displayCategory(current)}. سبب الاسترداد: ${String(reversalReason).trim()}. البيان الأصلي: ${current.description||'غير محدد'}.`});
      if (!audit) throw new Error('تعذر إنشاء سجل التدقيق؛ لم يتم تنفيذ الإلغاء.');
      audit.expenseReversalSnapshot = { originalBefore:current, originalAfter:updatedOriginal, reversal, cashReturned:amount, changedAt:now.toISOString() };
      const writes = [
        {store:'transactions',method:'put',value:updatedOriginal},
        {store:'transactions',method:'add',value:reversal},
        {store:'audit_logs',method:'add',value:audit}
      ];
      const cloud = Boolean(window.CloudSync?.isActive?.());
      const changes = [
        {store:'transactions',row:updatedOriginal,action:'put'},
        {store:'transactions',row:reversal,action:'put'},
        {store:'audit_logs',row:audit,action:'put'}
      ];
      await MotoDB.getStorageDriver().commitBatch({writes,...(cloud?{outbox:{changes:changes.map(c=>({...c,operationUuid:MotoDB.makeRecordUuid()})),owner:await MotoDB._cloudOperationDeviceMeta(),inFlightOperationUuids:[...(window.CloudSync?.inFlight||[])],now:now.toISOString()}}:{})});
      MotoDB._rememberAutomaticAudit(audit);
      App.invalidateDataSnapshot?.('transactions'); App.invalidateDataSnapshot?.('audit_logs');
      result = { reversal, updatedOriginal };
      });
    } catch (error) {
      await BakryDialogs.alert('تعذر عكس المصروف: ' + (error?.message || error) + '\nلم يتم اعتماد أي تغيير مالي.');
      return false;
    }
    if (window.CloudSync?.isActive?.()) Promise.resolve(MotoDB.getOutbox()).then(rows=>{window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();window.CloudSync?.schedule?.(250);}).catch(()=>{});
    try { await App.saveAutoBackup?.(); }
    catch (error) { console.warn('تم عكس المصروف، لكن تعذر تحديث النسخة الاحتياطية اللاحقة:', error); }
    await App.Accounting.updateSafeMetrics();
    await renderExpenses.call(this);
    App.showDesktopToast?.('تمت إعادة المصروف للخزينة', `${fmt(amount)} — ${result.reversal.code}`, {kind:'success',category:'treasury'});
    await BakryDialogs.alert(`تم تسجيل عكس المصروف بنجاح.\nالمبلغ الذي عاد للخزينة: ${fmt(amount)}\nرقم سند القبض العكسي: ${result.reversal.code}\nالسند الأصلي محفوظ في سجل التدقيق.`);
    return true;
  }

  const module = { _rows:[], classifyExpense, loadExpenses, renderExpenses, searchExpenses(value) { const input=document.getElementById('expense-ledger-search'); if(input) input.value=String(value||''); paintRows.call(this); }, reverseExpense };
  window.BakryExpenseLedgerHelpers = Object.freeze({ classifyExpense, isReversalCategory: category => reversalCategories.has(String(category||'')) });
  App.FinancialLedgerTools = module;
  const originalSwitch = App.Accounting?.switchSubTab;
  if (typeof originalSwitch === 'function') {
    App.Accounting.switchSubTab = function(subTabId) {
      const result = originalSwitch.call(this, subTabId);
      if (subTabId === 'expenses') void module.renderExpenses();
      return result;
    };
  }
})();
