/* V9.4.17 R6.1 — HF28 additive expense ledger and safe financial reversals. */
(() => {
  'use strict';
  const App = window.App;
  if (!App || !window.MotoDB) return;
  const money = value => Math.round((Number(value) || 0) * 100) / 100;
  const fmt = value => money(value).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج.م';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const reversalCategories = new Set(['عكس تحصيل قسط','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل','مرتجع فاتورة','مرتجع مشتريات','عكس مصروف']);
  const purchaseCategories = new Set(['شراء بضاعة','سداد مشتريات','مرتجع مشتريات']);
  const expenseCategories = new Set(['مصاريف تشغيلية','رواتب وأجور','خدمات وصيانة','مصاريف أخرى']);

  function classifyExpense(tx) {
    const type = String(tx?.type || tx?.transactionType || '').trim();
    const category = String(tx?.category || '').trim();
    if (type !== 'صرف' || Number(tx?.purchaseId || 0) || purchaseCategories.has(category)) return false;
    if (reversalCategories.has(category) || ['invoice_return','invoice_return_history','purchase_return_cash_refund'].includes(String(tx?.sourceKind || tx?.source_kind || ''))) return false;
    // Include established operating categories and legacy manually named expense types.
    return expenseCategories.has(category) || /مصروف|مصاريف|رواتب|أجور|صيانة|إيجار|كهرباء|خدمات/i.test(category);
  }

  async function loadExpenses() {
    await MotoDB.ensureReady();
    const rows = await MotoDB.getAll('transactions');
    return rows.filter(classifyExpense).sort((a,b) => {
      const da = Date.parse(String(a.date || a.occurredAt || '').replace(' ', 'T')) || 0;
      const db = Date.parse(String(b.date || b.occurredAt || '').replace(' ', 'T')) || 0;
      return db - da || Number(b.id) - Number(a.id);
    });
  }

  async function renderExpenses() {
    const body = document.getElementById('expense-ledger-body');
    const summary = document.getElementById('expense-ledger-summary');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="11" class="text-center text-muted">جارٍ تحميل المصروفات من SQLite…</td></tr>';
    try {
      const rows = await loadExpenses();
      this._rows = rows;
      paintRows.call(this);
      const spent = rows.reduce((sum,row) => sum + money(row.amount), 0);
      const reversed = rows.reduce((sum,row) => sum + Math.min(money(row.amount), Math.max(0,money(row.reversedAmount))), 0);
      if (summary) summary.textContent = `عدد المصروفات: ${rows.length.toLocaleString('ar-EG')} — إجمالي الصرف: ${fmt(spent)} — المعاد للخزينة: ${fmt(reversed)} — صافي المصروفات: ${fmt(spent-reversed)}`;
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
    if (!rows.length) { body.innerHTML = '<tr><td colspan="11" class="text-center text-muted">لا توجد مصروفات مطابقة.</td></tr>'; return; }
    body.innerHTML = rows.map(tx => {
      const amount = money(tx.amount);
      const reversed = Math.min(amount, Math.max(0,money(tx.reversedAmount)));
      const remaining = Math.max(0,money(amount-reversed));
      const action = remaining > 0.009
        ? `<button type="button" class="btn btn-warning btn-xs" onclick="App.FinancialLedgerTools.reverseExpense(${Number(tx.id)})">إلغاء / إعادة للخزينة</button>`
        : '<span class="expense-ledger-reversed">ملغي بالكامل</span>';
      const destination = tx.expenseDestination || tx.branch || tx.branchName || tx.recipient || tx.payee || tx.beneficiary || 'راجع البيان القديم';
      return `<tr><td>${esc(tx.date || tx.occurredAt || '—')}</td><td>${esc(tx.code || tx.id)}</td><td>${esc(tx.category || 'غير مصنف')}</td><td>${esc(tx.description || '—')}</td><td>${esc(destination)}</td><td>${esc(tx.paymentMethod || 'نقدي')}</td><td>${esc(tx.user || tx.createdBy || '—')}</td><td>${fmt(amount)}</td><td>${fmt(reversed)}</td><td>${fmt(remaining)}</td><td>${action}</td></tr>`;
    }).join('');
  }

  async function reverseExpense(transactionId) {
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
    const password = await BakryDialogs.password('تأكيد عكس المصروف: أدخل كلمة مرور المدير.');
    if (password === null) return;
    if (password !== PWD_CONFIG.admin) { await BakryDialogs.alert('كلمة مرور المدير غير صحيحة؛ لم يتم تغيير أي بيانات.'); return; }
    if (!await BakryDialogs.confirm(`سيتم تسجيل قبض عكسي بقيمة ${fmt(amount)} للخزينة، وربطه بالمصروف ${original.code || original.id}. سيبقى السند الأصلي محفوظًا. هل تؤكد؟`)) return;

    let result;
    await MotoDB._withUserMutationLock(async () => {
      MotoDB._assertUserWriteAllowed();
      const current = await MotoDB.getById('transactions', transactionId);
      if (!current || !classifyExpense(current)) throw new Error('تغير السند أو لم يعد مصروفًا صالحًا.');
      const currentAmount = money(current.amount);
      const currentReversed = Math.max(0,money(current.reversedAmount));
      const available = Math.max(0,money(currentAmount-currentReversed));
      if (Math.abs(currentAmount-originalAmount)>0.009 || amount>available+0.009) throw new Error('تغير مبلغ المصروف منذ فتح المراجعة؛ أعد التحميل قبل الإلغاء.');
      const now = new Date();
      const timestamp = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
      const txId = MotoDB.makeCloudLocalId();
      const txCode = await MotoDB.generateNextTxCode();
      const updatedOriginal = { ...current, reversedAmount: money(currentReversed+amount), reversalStatus: currentReversed+amount >= currentAmount-0.009 ? 'reversed' : 'partially_reversed', lastReversedAt: now.toISOString(), _cloudUuid: current._cloudUuid || MotoDB.makeRecordUuid(), _cloudRevision: Number(current._cloudRevision)||0 };
      const reversal = { id:txId, code:txCode, date:timestamp, type:'قبض', category:'عكس مصروف', amount, paymentMethod:current.paymentMethod || 'نقدي', description:`استرداد مصروف ${current.code || current.id} — ${current.category || 'مصروف'} — ${current.description || ''}`, sourceKind:'expense_reversal', sourceId:Number(current.id), reversalOfTransactionId:Number(current.id), originalExpenseCode:String(current.code || current.id), user:role==='admin'?'Admin':'موظف حسابات', _cloudUuid:MotoDB.makeRecordUuid(), _cloudRevision:0 };
      const audit = MotoDB._createAutomaticAudit('transactions','put',[updatedOriginal,reversal],{action:'إلغاء مصروف وإعادة المبلغ للخزينة',details:`عكس مصروف ${current.code || current.id} بمبلغ ${amount.toFixed(2)} ج.م. الأصل ${current.category||''}: ${current.description||''}.`});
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
    if (window.CloudSync?.isActive?.()) Promise.resolve(MotoDB.getOutbox()).then(rows=>{window.__bakryPendingCount=rows.length;window.CloudSync?.updateBadge?.();window.CloudSync?.schedule?.(250);}).catch(()=>{});
    await App.Accounting.updateSafeMetrics();
    await renderExpenses.call(this);
    App.showDesktopToast?.('تمت إعادة المصروف للخزينة', `${fmt(amount)} — ${result.reversal.code}`, {kind:'success',category:'treasury'});
    await BakryDialogs.alert(`تم تسجيل عكس المصروف بنجاح.\nالمبلغ الذي عاد للخزينة: ${fmt(amount)}\nرقم سند القبض العكسي: ${result.reversal.code}\nالسند الأصلي محفوظ في سجل التدقيق.`);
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
