/* Bakry ERP V9.4.21 R6.5 HF65 — HF19 audit; HF26 indexed matching and cached reads. */
(function () {
  'use strict';

  const money = value => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  };
  const numericId = value => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  };
  const normalizeName = value => String(value || '')
    .trim()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('ar-EG');
  const invoiceFrom = text => {
    const match = String(text || '').match(/\b(INV-[A-Z0-9-]+)\b/i);
    return match ? match[1].toUpperCase() : '';
  };
  const customerFrom = text => {
    const match = String(text || '').match(/(?:للعميل|العميل)\s*\(([^)]*)\)/);
    return match ? match[1].trim() : '';
  };
  const installmentNumberFrom = text => {
    const value = String(text || '');
    const match = value.match(/(?:للقسط|القسط|قسط\s+شهري|قسط)\s*(?:رقم\s*)?[\(#]?\s*(\d+)\s*\)?/i);
    return match ? Number(match[1]) : null;
  };
  const relevantLegacyCategories = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري', 'عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل']);
  function customerIdentityConflict(tx, linkedSale, linkedCustomerName, stableLink = false) {
    const statedCustomerId = numericId(tx?.customerId);
    const linkedCustomerId = numericId(linkedSale?.customerId);
    // Explicit foreign IDs are authoritative. A mismatch remains a real conflict.
    if (statedCustomerId && linkedCustomerId) return statedCustomerId !== linkedCustomerId;
    // With an authoritative sale/installment link, the description's customer name
    // is a historical snapshot and may legitimately differ after a name correction.
    if (stableLink) return false;
    const statedName = customerFrom(tx?.description);
    return Boolean(linkedCustomerName && statedName && normalizeName(statedName) !== normalizeName(linkedCustomerName));
  }
  function resolveLegacyInvoiceTransactions({ sale, sales = [], installments = [], transactions = [], customers = [] } = {}) {
    if (!sale || !sale.invoiceNo) return { transactions: [], ambiguous: [], customerName: '' };
    const customer = customers.find(row => numericId(row.id) === numericId(sale.customerId));
    const customerName = String(customer?.name || '').trim();
    if (!customerName) return { transactions: [], ambiguous: [{ reason: 'بيانات العميل غير متاحة لتأكيد ملكية الإيصالات القديمة.' }], customerName: '' };
    const invoice = String(sale.invoiceNo).trim().toUpperCase();
    const sameInvoiceCustomerSales = sales.filter(row =>
      String(row.invoiceNo || '').trim().toUpperCase() === invoice && numericId(row.customerId) === numericId(sale.customerId)
    );
    if (sameInvoiceCustomerSales.length !== 1) {
      return { transactions: [], ambiguous: [{ reason: 'رقم الفاتورة مكرر لنفس العميل؛ لا يمكن تحديد الحركات القديمة بأمان.' }], customerName };
    }
    const saleId = numericId(sale.id);
    const salesById = new Map(sales.map(row => [numericId(row.id), row]));
    const saleInstallments = installments.filter(row => numericId(row.saleId) === saleId);
    const saleInstallmentIds = new Set(saleInstallments.map(row => numericId(row.id)));
    const installmentsById = new Map(installments.map(row => [numericId(row.id), row]));
    const safe = [], ambiguous = [];
    transactions.forEach(tx => {
      if (['invoice_return_history', 'invoice_return'].includes(String(tx.sourceKind || tx.source_kind || ''))) return;
      const category = String(tx.category || '');
      if (!relevantLegacyCategories.has(category) || invoiceFrom(tx.description) !== invoice) return;
      const hasStableLink = numericId(tx.saleId) || numericId(tx.installmentId) || numericId(tx.purchaseId);
      if (hasStableLink) return;
      const refId = numericId(tx.refId);
      if (refId && (saleInstallmentIds.has(refId) || refId === numericId(sale.id))) return;
      if (refId && (salesById.has(refId) || installmentsById.has(refId))) {
        ambiguous.push({ transaction: tx, reason: 'مرجع الإيصال يشير إلى سجل بيع أو قسط حالي مختلف؛ لا يمكن حذف الحركة التاريخية بأمان.' });
        return;
      }
      const receiptCustomer = customerFrom(tx.description);
      if (!receiptCustomer) {
        ambiguous.push({ transaction: tx, reason: 'إيصال قديم يحمل رقم الفاتورة دون اسم عميل قابل للتحقق.' });
        return;
      }
      if (normalizeName(receiptCustomer) !== normalizeName(customerName)) return;
      if (['مبيعات كاش', 'مقدم قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(category)) {
        safe.push(tx);
        return;
      }
      // A valid invoice/customer identity is enough to attribute a historical cash
      // movement to the sale when the imported sale has no installment schedule at all.
      // The installment number is then archival metadata only; it is not required to
      // calculate the refund or to delete a nonexistent installment row.
      if (!saleInstallments.length && String(sale.type || '') === 'installment') {
        safe.push(tx);
        return;
      }
      const installmentNumber = installmentNumberFrom(tx.description);
      const matches = saleInstallments.filter(row => Number(row.installmentNumber) === installmentNumber);
      if (!Number.isSafeInteger(installmentNumber) || installmentNumber <= 0 || matches.length !== 1) {
        ambiguous.push({ transaction: tx, reason: 'تعذر تحديد قسط واحد مطابق لهذا الإيصال القديم.' });
        return;
      }
      safe.push(tx);
    });
    const unique = new Map(safe.map(tx => [txIdentity(tx), tx]));
    return { transactions: [...unique.values()], ambiguous, customerName };
  }
  const signedAmount = tx => money(tx?.amount) * (String(tx?.type || tx?.transactionType || '') === 'قبض' ? 1 : -1);
  const txIdentity = tx => String(tx?.id ?? tx?.code ?? '');

  function analyze(data) {
    const sourceTransactions = Array.isArray(data?.transactions) ? data.transactions : [];
    // Settled invoice-return history remains in the cash ledger, but it must not be
    // re-opened as an orphan or unmatched invoice after its sale was intentionally voided.
    const transactions = sourceTransactions.filter(tx => !['invoice_return_history', 'invoice_return'].includes(String(tx.sourceKind || tx.source_kind || '')) && String(tx.category || '') !== 'مرتجع فاتورة');
    const sales = Array.isArray(data?.sales) ? data.sales : [];
    const installments = Array.isArray(data?.installments) ? data.installments : [];
    const customers = Array.isArray(data?.customers) ? data.customers : [];

    const customersById = new Map(customers.map(row => [numericId(row.id), row]));
    const salesById = new Map(sales.map(row => [numericId(row.id), row]));
    const salesByInvoice = new Map();
    sales.forEach(sale => {
      const invoice = String(sale.invoiceNo || '').trim().toUpperCase();
      if (!invoice) return;
      if (!salesByInvoice.has(invoice)) salesByInvoice.set(invoice, []);
      salesByInvoice.get(invoice).push(sale);
    });
    const installmentsById = new Map(installments.map(row => [numericId(row.id), row]));
    const orphanTransactionIds = new Set();
    const downpaymentIdentityConflictSaleIds = new Set();
    const installmentsBySaleNumber = new Map();
    installments.forEach(row => {
      const key = `${numericId(row.saleId) || ''}:${Number(row.installmentNumber) || ''}`;
      installmentsBySaleNumber.set(key, row);
    });

    const orphanTransactions = [];
    const identityConflicts = [];
    const downpaymentBySale = new Map();
    const downpaymentTransactionsBySale = new Map();
    const installmentReceiptById = new Map();
    const unmatchedInstallmentTransactions = [];
    const relevantDownpaymentTransactions = transactions.filter(tx => ['مقدم قسط', 'مبيعات كاش', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(String(tx.category || '')));

    function matchInvoiceSale(tx, invoice) {
      const options = salesByInvoice.get(invoice) || [];
      const txCustomer = customerFrom(tx.description);
      const ref = numericId(tx.saleId ?? tx.refId);
      if (ref && salesById.has(ref)) {
        const byId = salesById.get(ref);
        if (!invoice || String(byId.invoiceNo || '').toUpperCase() === invoice) {
          const stableCustomerName = customersById.get(numericId(byId.customerId))?.name || '';
          if (customerIdentityConflict(tx, byId, stableCustomerName, true)) return null;
          return byId;
        }
      }
      if (options.length === 1) {
        if (!txCustomer) return options[0];
        const currentName = customersById.get(numericId(options[0].customerId))?.name || '';
        if (normalizeName(txCustomer) === normalizeName(currentName)) return options[0];
        return null;
      }
      if (txCustomer && options.length > 1) {
        const matches = options.filter(sale => normalizeName(customersById.get(numericId(sale.customerId))?.name) === normalizeName(txCustomer));
        return matches.length === 1 ? matches[0] : null;
      }
      return null;
    }

    // Match down-payment / cash-sale receipts to a sale using the stable id first,
    // then the invoice number plus customer identity. Never match by invoice alone
    // when the customer named on the receipt contradicts the current sale.
    relevantDownpaymentTransactions.forEach(tx => {
      const invoice = invoiceFrom(tx.description);
      if (!invoice) return;
      const options = salesByInvoice.get(invoice) || [];
      if (!options.length) {
        const identity = txIdentity(tx);
        if (!orphanTransactionIds.has(identity)) { orphanTransactionIds.add(identity); orphanTransactions.push(tx); }
        return;
      }
      const sale = matchInvoiceSale(tx, invoice);
      if (!sale) {
        const conflictSaleId = options.length === 1 ? numericId(options[0].id) : null;
        if (conflictSaleId) downpaymentIdentityConflictSaleIds.add(conflictSaleId);
        identityConflicts.push({
          kind: 'identity', source: 'downpayment', invoiceNo: invoice, transaction: tx,
          currentSale: options.length === 1 ? options[0] : null,
          customerNameInReceipt: customerFrom(tx.description),
          reason: options.length > 1
            ? 'رقم الفاتورة مستخدم بأكثر من سجل حالي ولا يمكن تحديد العقد بأمان.'
            : 'اسم العميل في الإيصال لا يطابق اسم العميل في الفاتورة الحالية.'
        });
        return;
      }
      const saleId = numericId(sale.id);
      downpaymentBySale.set(saleId, (downpaymentBySale.get(saleId) || 0) + signedAmount(tx));
      if (!downpaymentTransactionsBySale.has(saleId)) downpaymentTransactionsBySale.set(saleId, []);
      downpaymentTransactionsBySale.get(saleId).push(tx);
    });

    // Identify transactions whose invoice is not represented by a current sales row.
    transactions.forEach(tx => {
      const invoice = invoiceFrom(tx.description);
      if (!invoice || (salesByInvoice.get(invoice) || []).length || !relevantLegacyCategories.has(String(tx.category || ''))) return;
      const identity = txIdentity(tx);
      if (!orphanTransactionIds.has(identity)) { orphanTransactionIds.add(identity); orphanTransactions.push(tx); }
    });

    // Reconcile installment collections. Prefer the exact installment ID. Older
    // imported rows without a stable ID are matched only by invoice + customer +
    // installment number; ambiguous or absent targets remain review items.
    transactions.forEach(tx => {
      const category = String(tx.category || '');
      if (category !== 'قسط شهري' && category !== 'عكس تحصيل قسط') return;
      const refId = numericId(tx.installmentId ?? tx.refId);
      let installment = refId ? installmentsById.get(refId) : null;
      if (!installment) {
        const invoice = invoiceFrom(tx.description);
        const number = installmentNumberFrom(tx.description);
        const sale = invoice ? matchInvoiceSale(tx, invoice) : null;
        if (sale && Number.isSafeInteger(number) && number > 0) {
          installment = installmentsBySaleNumber.get(`${numericId(sale.id)}:${number}`) || null;
        }
        if (!installment) {
          const options = invoice ? (salesByInvoice.get(invoice) || []) : [];
          // An invoice absent from the live sales list is already shown in the
          // orphan movement list, so do not duplicate it in unmatched installments.
          if (invoice && !options.length) return;
          const txCustomer = customerFrom(tx.description);
          if (invoice && options.length && txCustomer && !sale) {
            const currentSale = options.length === 1 ? options[0] : null;
            identityConflicts.push({
              kind: 'identity', source: 'installment', invoiceNo: invoice, transaction: tx, currentSale,
              customerNameInReceipt: txCustomer,
              reason: 'اسم العميل في إيصال القسط لا يطابق العميل المرتبط برقم الفاتورة الحالي؛ لم يتم ربط الإيصال بأي قسط.'
            });
            return;
          }
          unmatchedInstallmentTransactions.push({ transaction: tx, invoiceNo: invoice, installmentNumber: number, sale, reason: sale
            ? 'لا يوجد قسط محفوظ بهذا الرقم داخل جدول أقساط الفاتورة.'
            : 'تعذر ربط الإيصال بعقد وقسط محددين دون تخمين.' });
          return;
        }
      }
      const linkedSale = salesById.get(numericId(installment.saleId)) || null;
      const linkedCustomerName = linkedSale ? (customersById.get(numericId(linkedSale.customerId))?.name || '') : '';
      const statedInvoice = invoiceFrom(tx.description);
      const statedCustomer = customerFrom(tx.description);
      const invoiceIdentityConflict = Boolean(linkedSale && statedInvoice && statedInvoice !== String(linkedSale.invoiceNo || '').trim().toUpperCase());
      const stableInstallmentId = numericId(tx.installmentId ?? tx.refId);
      const hasStableInstallmentLink = Boolean(stableInstallmentId && installmentsById.has(stableInstallmentId));
      const hasStableSaleLink = Boolean(numericId(tx.saleId) && linkedSale && numericId(tx.saleId) === numericId(linkedSale.id));
      const hasStableIdentity = hasStableInstallmentLink || hasStableSaleLink;
      const customerMismatch = customerIdentityConflict(tx, linkedSale, linkedCustomerName, hasStableIdentity);
      if (invoiceIdentityConflict || customerMismatch) {
        identityConflicts.push({
          kind: 'identity', source: 'installment', invoiceNo: statedInvoice || String(linkedSale?.invoiceNo || ''),
          transaction: tx, currentSale: linkedSale, customerNameInReceipt: statedCustomer,
          reason: invoiceIdentityConflict
            ? 'مرجع القسط يشير إلى عقد مختلف عن رقم الفاتورة المكتوب في السند.'
            : 'معرف العميل الثابت في الإيصال يشير إلى عميل مختلف عن العميل المرتبط بالقسط.'
        });
        return;
      }
      const installmentId = numericId(installment.id);
      if (!installmentReceiptById.has(installmentId)) installmentReceiptById.set(installmentId, { installment, total: 0, transactions: [] });
      const aggregate = installmentReceiptById.get(installmentId);
      aggregate.total += signedAmount(tx);
      aggregate.transactions.push(tx);
    });

    const downpaymentIssues = [];
    sales.forEach(sale => {
      const expected = String(sale.type || '') === 'cash' ? money(sale.salePrice) : money(sale.downpayment);
      if (expected <= 0) return;
      const saleId = numericId(sale.id);
      // A receipt whose invoice number matches but whose customer identity does
      // not match is shown separately. Do not create a second false "missing
      // down-payment" difference for the same ambiguous receipt.
      const hasDownpaymentIdentityConflict = downpaymentIdentityConflictSaleIds.has(saleId);
      const actual = downpaymentBySale.get(saleId) || 0;
      if (hasDownpaymentIdentityConflict && !downpaymentTransactionsBySale.has(saleId)) return;
      const difference = actual - expected;
      if (Math.abs(difference) > 0.009) {
        downpaymentIssues.push({ sale, expected, actual, difference, transactions: downpaymentTransactionsBySale.get(saleId) || [] });
      }
    });

    const installmentIssues = [];
    // Inspect every installment, including installments that have no treasury
    // movement. An empty ledger is a review case, not proof that cash was never
    // collected; the UI therefore blocks automatic reconciliation without a receipt.
    installments.forEach(installment => {
      const aggregate = installmentReceiptById.get(numericId(installment.id)) || { installment, total: 0, transactions: [] };
      const paid = money(installment.paidAmount);
      const difference = aggregate.total - paid;
      if (Math.abs(difference) <= 0.009) return;
      const sale = salesById.get(numericId(installment.saleId)) || null;
      const customer = sale ? customersById.get(numericId(sale.customerId)) || null : null;
      installmentIssues.push({
        sale, customer, installment,
        collected: aggregate.total, recordedPaid: paid, difference,
        transactions: aggregate.transactions
      });
    });

    const invoiceGroups = new Map();
    orphanTransactions.forEach(tx => {
      const invoice = invoiceFrom(tx.description) || 'بدون رقم فاتورة';
      if (!invoiceGroups.has(invoice)) invoiceGroups.set(invoice, { invoiceNo: invoice, transactions: [], total: 0 });
      const group = invoiceGroups.get(invoice);
      group.transactions.push(tx);
      group.total += signedAmount(tx);
    });

    const totalIncome = transactions.reduce((sum, tx) => sum + (String(tx.type || tx.transactionType || '') === 'قبض' ? money(tx.amount) : 0), 0);
    const totalExpense = transactions.reduce((sum, tx) => sum + (String(tx.type || tx.transactionType || '') === 'قبض' ? 0 : money(tx.amount)), 0);
    const duplicateCodes = [];
    const codeMap = new Map();
    transactions.forEach(tx => {
      const code = String(tx.code || '').trim();
      if (!code) return;
      if (!codeMap.has(code)) codeMap.set(code, []);
      codeMap.get(code).push(tx);
    });
    codeMap.forEach((items, code) => { if (items.length > 1) duplicateCodes.push({ code, transactions: items }); });

    const orphanGroupsMap = new Map();
    orphanTransactions.forEach(tx => {
      const invoiceNo = invoiceFrom(tx.description) || 'بدون رقم فاتورة';
      const customerName = customerFrom(tx.description) || 'غير محدد';
      const key = `${invoiceNo}::${normalizeName(customerName)}`;
      if (!orphanGroupsMap.has(key)) orphanGroupsMap.set(key, { key, invoiceNo, customerName, transactions: [], total: 0 });
      const group = orphanGroupsMap.get(key);
      group.transactions.push(tx);
      group.total += signedAmount(tx);
    });
    const orphanGroups = [...orphanGroupsMap.values()].sort((a,b) => a.invoiceNo.localeCompare(b.invoiceNo, 'en') || a.customerName.localeCompare(b.customerName, 'ar'));
    const missingInvoiceTotal = orphanTransactions.reduce((sum, tx) => sum + signedAmount(tx), 0);
    const installmentDifferenceTotal = installmentIssues.reduce((sum, item) => sum + item.difference, 0);
    const downpaymentDifferenceTotal = downpaymentIssues.reduce((sum, item) => sum + item.difference, 0);

    return {
      transactionCount: transactions.length, salesCount: sales.length, installmentCount: installments.length,
      totalIncome, totalExpense, movementNet: totalIncome - totalExpense,
      orphanTransactions, orphanInvoices: [...invoiceGroups.values()].sort((a, b) => a.invoiceNo.localeCompare(b.invoiceNo, 'en')), orphanGroups,
      missingInvoiceTotal, downpaymentIssues, downpaymentDifferenceTotal,
      installmentIssues, installmentDifferenceTotal,
      identityConflicts, unmatchedInstallmentTransactions, duplicateCodes,
      issueRows: buildIssueRows({ orphanTransactions, downpaymentIssues, installmentIssues, identityConflicts, unmatchedInstallmentTransactions, duplicateCodes, customersById, salesById })
    };
  }

  function buildIssueRows(groups) {
    const rows = [];
    const { orphanTransactions, downpaymentIssues, installmentIssues, identityConflicts, unmatchedInstallmentTransactions, duplicateCodes, customersById, salesById } = groups;
    const orphanRows = new Map();
    orphanTransactions.forEach(tx => {
      const invoiceNo = invoiceFrom(tx.description) || 'غير محدد';
      const customerName = customerFrom(tx.description) || 'غير محدد';
      const orphanGroupKey = `${invoiceNo}::${normalizeName(customerName)}`;
      if (!orphanRows.has(orphanGroupKey)) orphanRows.set(orphanGroupKey, {
        key: `orphan:${orphanGroupKey}`, kind: 'orphan', kindLabel: 'حركات فاتورة غير موجودة', orphanGroupKey,
        invoiceNo, customerName, reference: [], date: '', amount: 0, expected: null, difference: null,
        reason: 'لا توجد فاتورة حالية تطابق هذه الحركات. راجع المجموعة قبل إزالتها من رصيد الخزينة.',
        saleId: null, transactions: []
      });
      const row = orphanRows.get(orphanGroupKey);
      row.transactions.push(tx);
      row.reference.push(tx.code || tx.id);
      row.amount += signedAmount(tx);
      const date = tx.date || tx.occurredAt || '';
      if (String(date).localeCompare(String(row.date)) > 0) row.date = date;
    });
    orphanRows.forEach(row => {
      row.reference = row.reference.join('، ');
      rows.push(row);
    });
    downpaymentIssues.forEach(item => {
      const customerName = customersById.get(numericId(item.sale.customerId))?.name || 'غير محدد';
      rows.push({
        key: `down:${item.sale.id}`, kind: 'downpayment', kindLabel: String(item.sale.type || '') === 'cash' ? 'اختلاف متحصلات البيع الكاش' : 'اختلاف مقدم البيع',
        invoiceNo: item.sale.invoiceNo || '-', customerName, reference: item.transactions.map(tx => tx.code || tx.id).join('، ') || 'لا يوجد إيصال مطابق',
        date: item.transactions.map(tx => tx.date || tx.occurredAt || '').filter(Boolean).sort().slice(-1)[0] || item.sale.saleDate || '',
        amount: item.actual, actual: item.actual, expected: item.expected, difference: item.difference,
        reason: 'صافي إيصالات المقدم المرتبطة باسم العميل لا يساوي المقدم المسجل في الفاتورة.', saleId: item.sale.id, sale: item.sale,
        transactions: item.transactions
      });
    });
    installmentIssues.forEach(item => rows.push({
      key: `installment:${item.installment.id}`, kind: 'installment', kindLabel: 'اختلاف تحصيل قسط',
      invoiceNo: item.sale?.invoiceNo || '-', customerName: item.customer?.name || 'غير محدد',
      reference: `القسط ${item.installment.installmentNumber} — ${item.transactions.map(tx => tx.code || tx.id).join('، ')}`,
      date: item.transactions.map(tx => tx.date || tx.occurredAt || '').filter(Boolean).sort().slice(-1)[0] || item.installment.dueDate || '',
      amount: item.collected, collected: item.collected, expected: item.recordedPaid, recordedPaid: item.recordedPaid, difference: item.difference,
      reason: `صافي الإيصالات (${item.transactions.length}) لا يساوي مبلغ السداد المسجل للقسط. هذا اختلاف يحتاج مراجعة وليس إثباتًا لتكرار أو فقدان نقدية.`,
      saleId: item.sale?.id || null, sale: item.sale || null, installmentId: item.installment.id, installment: item.installment,
      transactions: item.transactions
    }));
    identityConflicts.forEach(item => {
      const currentName = item.currentSale ? customersById.get(numericId(item.currentSale.customerId))?.name : '';
      rows.push({
        key: `identity:${txIdentity(item.transaction)}`, kind: 'identity', kindLabel: 'تعارض هوية فاتورة',
        invoiceNo: item.invoiceNo, customerName: item.customerNameInReceipt || 'غير محدد',
        reference: item.transaction.code || item.transaction.id, date: item.transaction.date || item.transaction.occurredAt || '',
        amount: signedAmount(item.transaction), expected: null, difference: null,
        reason: `${item.reason}${currentName ? ` اسم العميل الحالي: ${currentName}.` : ''}`,
        saleId: item.currentSale?.id || null, sale: item.currentSale || null, transactions: [item.transaction]
      });
    });
    unmatchedInstallmentTransactions.forEach(item => rows.push({
      key: `unmatched-installment:${txIdentity(item.transaction)}`, kind: 'unmatched-installment', kindLabel: 'إيصال بلا قسط مطابق',
      invoiceNo: item.invoiceNo || '-', customerName: customerFrom(item.transaction.description) || 'غير محدد',
      reference: `${item.transaction.code || item.transaction.id}${item.installmentNumber ? ` — القسط ${item.installmentNumber}` : ''}`,
      date: item.transaction.date || item.transaction.occurredAt || '', amount: signedAmount(item.transaction), expected: null,
      difference: null, reason: item.reason, saleId: item.sale?.id || null, sale: item.sale || null,
      transactions: [item.transaction]
    }));
    duplicateCodes.forEach(item => rows.push({
      key: `duplicate-code:${item.code}`, kind: 'duplicate-code', kindLabel: 'رمز سند مكرر', invoiceNo: '-',
      customerName: '-', reference: item.code, date: '', amount: item.transactions.reduce((sum, tx) => sum + signedAmount(tx), 0),
      expected: null, difference: null, reason: `يوجد ${item.transactions.length} حركات تحمل رمز السند نفسه. راجع السجلات قبل أي إجراء.`, saleId: null
    }));
    const priority = { orphan: 0, identity: 1, downpayment: 2, installment: 3, 'unmatched-installment': 4, 'duplicate-code': 5 };
    rows.sort((a, b) => (priority[a.kind] ?? 99) - (priority[b.kind] ?? 99) || String(b.date).localeCompare(String(a.date)));
    return rows;
  }

  const Engine = Object.freeze({ analyze, invoiceFrom, customerFrom, installmentNumberFrom, resolveLegacyInvoiceTransactions, customerIdentityConflict });
  window.BakryTreasuryReconciliationEngine = Engine;

  App.TreasuryReconciliation = {
    _report: null,
    _source: null,
    _cleaning: false,
    _cutoverSettling: false,
    _legacyReturnCutover: null,
    _legacyReturnCutoverMetrics: null,
    _request: 0,
    _page: 1,
    _pageSize: 10,
    _filter: 'all',
    _search: '',

    async render(forceRefresh) {
      const sequence = ++this._request;
      const body = document.getElementById('treasury-audit-table-body');
      if (body) body.innerHTML = '<tr><td colspan="9" class="text-center text-muted">جارٍ فحص سجلات الخزينة والفواتير والأقساط...</td></tr>';
      try {
        const read = store => App.PageData?.get
          ? App.PageData.get(store, forceRefresh === true ? { force: true } : {})
          : MotoDB.getAll(store);
        const adminAllowed = typeof currentRole !== 'undefined' && currentRole === 'admin';
        const [transactions, sales, installments, customers, purchases, audits, supplierDues] = await Promise.all([
          read('transactions'), read('sales'), read('installments'), read('customers'),
          adminAllowed ? read('purchases') : Promise.resolve([]),
          adminAllowed ? read('audit_logs') : Promise.resolve([]),
          adminAllowed ? read('supplier_dues') : Promise.resolve([])
        ]);
        if (sequence !== this._request) return;
        this._source = { transactions, sales, installments, customers, purchases, audits, supplierDues };
        this._report = Engine.analyze(this._source);
        const cutoverAnalyzer = window.BakryLiveMetrics?.analyzeLegacyReturnCutover;
        this._legacyReturnCutover = adminAllowed && typeof cutoverAnalyzer === 'function'
          ? cutoverAnalyzer(transactions, purchases, audits) : null;
        this._legacyReturnCutoverMetrics = adminAllowed && window.BakryLiveMetrics?.calculateTreasury
          ? window.BakryLiveMetrics.calculateTreasury(transactions, purchases, supplierDues) : null;
        this._page = 1;
        this.renderSummary();
        this.renderRows();
        this.renderLegacyReturnCutover();
      } catch (error) {
        console.error('Treasury reconciliation scan failed:', error);
        if (body) body.innerHTML = `<tr><td colspan="9" class="text-center text-danger">تعذر فحص البيانات: ${this.escape(error?.message || error)}</td></tr>`;
      }
    },

    renderLegacyReturnCutover() {
      const adminAllowed = typeof currentRole !== 'undefined' && currentRole === 'admin';
      const stateNode = document.getElementById('legacy-return-cutover-state');
      const summaryNode = document.getElementById('legacy-return-cutover-summary');
      const reviewNode = document.getElementById('legacy-return-cutover-review');
      const bodyNode = document.getElementById('legacy-return-cutover-body');
      const buttonNode = document.getElementById('legacy-return-cutover-settle');
      if (!adminAllowed) {
        if (stateNode) stateNode.textContent = 'هذا الكشف المالي التاريخي متاح لمدير النظام فقط.';
        if (summaryNode) summaryNode.textContent = 'يلزم تسجيل الدخول بصلاحية المدير لعرض تفاصيل الحركات.';
        if (reviewNode) reviewNode.textContent = 'لم يتم عرض بيانات العملاء أو مبالغ التسوية لهذه الصلاحية.';
        if (bodyNode) bodyNode.innerHTML = '<tr><td colspan="7" class="text-center text-muted">التفاصيل محجوبة حسب الصلاحية.</td></tr>';
        if (buttonNode) buttonNode.disabled = true;
        return;
      }
      const analysis = this._legacyReturnCutover;
      const metrics = this._legacyReturnCutoverMetrics || {};
      const state = document.getElementById('legacy-return-cutover-state');
      const summary = document.getElementById('legacy-return-cutover-summary');
      const review = document.getElementById('legacy-return-cutover-review');
      const body = document.getElementById('legacy-return-cutover-body');
      const button = document.getElementById('legacy-return-cutover-settle');
      const moneyText = value => this.formatMoney(Number(value) || 0);
      if (!analysis) {
        if (state) state.textContent = 'محرك تحليل الرصيد التاريخي غير متاح في هذه النسخة.';
        if (summary) summary.textContent = 'لم يتم تحميل بيانات التسوية.';
        if (body) body.innerHTML = '<tr><td colspan="7" class="text-center text-muted">تعذر تحميل تحليل المرتجعات التاريخية.</td></tr>';
        if (button) button.disabled = true;
        return;
      }

      let stateText = 'المعاينة جاهزة؛ لا تغيير على البيانات قبل تأكيد المدير.';
      if (analysis.settled) stateText = 'تم تنفيذ التسوية التاريخية من قبل — لا يمكن تكرار الخصم.';
      else if (analysis.requiresManualReview || !analysis.canSettle) stateText = 'موقوفة للمراجعة اليدوية — توجد حركات غير مؤكدة أو صافي غير صالح.';
      else if (Number(analysis.adjustmentDue) <= 0.009) stateText = 'لا يوجد خصم إضافي مطلوب؛ المبالغ المصروفة سابقًا غطّت الرصيد أو لا توجد قيود تاريخية مستحقة.';
      if (state) state.textContent = stateText;

      if (summary) summary.innerHTML = [
        '<div><span>إجمالي قبض المرتجعات القديمة</span><strong>' + moneyText(analysis.customerReturnCredits) + '</strong></div>',
        '<div><span>مرتجعات صُرفت بالفعل</span><strong>' + moneyText(analysis.customerReturnDebitsAlreadyApplied) + '</strong></div>',
        '<div><span>الخصم الصافي المقترح من النقدية</span><strong>' + moneyText(analysis.cashAdjustmentDue) + '</strong></div>',
        '<div><span>الخصم الصافي المقترح من البنك</span><strong>' + moneyText(analysis.bankAdjustmentDue) + '</strong></div>',
        '<div><span>إجمالي الخصم الصافي المقترح</span><strong>' + moneyText(analysis.adjustmentDue) + '</strong></div>',
        '<div><span>رصيد النقدية الحالي في الدفتر</span><strong>' + moneyText(metrics.cashBalance) + '</strong></div>',
        '<div><span>رصيد البنك الحالي في الدفتر</span><strong>' + moneyText(metrics.bankBalance) + '</strong></div>',
        '<div><span>مرتجعات موردين مستبعدة — رد نقدي</span><strong>' + moneyText(analysis.supplierCashReceipts) + '</strong></div>',
        '<div><span>تخفيض مديونية موردين مستبعد</span><strong>' + moneyText(analysis.supplierNonCashOffsets) + '</strong></div>'
      ].join('');

      const reviewItems = [];
      if (analysis.undatedTransactionIds?.length) reviewItems.push('حركات بلا تاريخ: ' + analysis.undatedTransactionIds.join('، '));
      if (analysis.unsupportedTransactionIds?.length) reviewItems.push('حركات بوسيلة دفع/بيانات غير مؤكدة: ' + analysis.unsupportedTransactionIds.join('، '));
      if (Number(analysis.cashAdjustmentDue) < -0.009 || Number(analysis.bankAdjustmentDue) < -0.009) {
        reviewItems.push('يوجد حساب نقدية أو بنك صافي عكوساته أكبر من المقبوضات.');
      }
      if (review) review.textContent = reviewItems.length
        ? 'يلزم فحص يدوي قبل التسوية: ' + reviewItems.join(' | ')
        : 'السندات التاريخية الأصلية ستظل محفوظة كما هي. التسوية — عند اعتمادها — ستضيف سند صرف واحدًا لكل حساب (نقدية/بنك) وسجل تدقيق في معاملة SQLite واحدة، مع نسخة احتياطية موثقة قبل الحفظ. مرتجعات الموردين لا تدخل في الخصم.';

      const canSettle = !this._cutoverSettling && !analysis.settled &&
        !analysis.requiresManualReview && analysis.canSettle && Number(analysis.adjustmentDue) > 0.009;
      if (button) {
        button.disabled = !canSettle;
        button.textContent = analysis.settled ? 'تمت التسوية بالفعل'
          : analysis.requiresManualReview || !analysis.canSettle ? 'التسوية موقوفة — راجع البيانات'
          : Number(analysis.adjustmentDue) <= 0.009 ? 'لا يوجد خصم إضافي'
          : this._cutoverSettling ? 'جارٍ تنفيذ التسوية…' : 'اعتماد خصم الرصيد التاريخي مرة واحدة';
      }

      const rows = Array.isArray(analysis.movementTransactions)
        ? analysis.movementTransactions
        : (Array.isArray(analysis.creditTransactions) ? analysis.creditTransactions : []);
      if (body) {
        const shown = rows.slice(0, 100);
        body.innerHTML = shown.length ? shown.map(row => '<tr>' +
          '<td>' + this.escape(row.date || row.dateKey) + '</td>' +
          '<td>' + this.escape(row.type || '—') + '</td>' +
          '<td>' + this.escape(row.code || row.id) + '</td>' +
          '<td>' + this.escape(row.invoiceNo || '—') + '</td>' +
          '<td>' + this.escape(row.customerName || '—') + '</td>' +
          '<td>' + this.escape(row.category) + '</td>' +
          '<td>' + this.escape(row.paymentMethod || '—') + '</td>' +
          '<td>' + moneyText(row.amount) + '</td></tr>').join('')
          : '<tr><td colspan="8" class="text-center text-muted">لا توجد حركات مرتجعات عملاء قديمة مؤهلة للمراجعة.</td></tr>';
        if (rows.length > shown.length) {
          body.innerHTML += '<tr><td colspan="8" class="text-center text-muted">يتم عرض أول ' +
            shown.length.toLocaleString('ar-EG') + ' من أصل ' + rows.length.toLocaleString('ar-EG') +
            ' حركة. صدّر التقرير الكامل للمراجعة.</td></tr>';
        }
      }
    },

    async settleLegacyReturnCutover() {
      if (typeof currentRole === 'undefined' || currentRole !== 'admin') {
        alert('تسوية الرصيد التاريخي متاحة لمدير النظام فقط.');
        return;
      }
      if (this._cutoverSettling) return;
      const analysis = this._legacyReturnCutover;
      if (!analysis || analysis.settled || !analysis.canSettle ||
          analysis.requiresManualReview || Number(analysis.adjustmentDue) <= 0.009) {
        alert('لا يمكن اعتماد التسوية قبل اكتمال المعاينة وخلوها من الحالات المطلوب فحصها يدويًا.');
        return;
      }
      const adminPassword = window.prompt('أدخل كلمة مرور Admin لاعتماد خصم الرصيد التاريخي مرة واحدة:');
      if (adminPassword === null) return;
      const confirmed = await BakryDialogs.confirm(
        'تسوية الرصيد التاريخي قبل ' + analysis.cutoffDate + '\\n' +
        'خصم نقدية: ' + this.formatMoney(analysis.cashAdjustmentDue) + '\\n' +
        'خصم بنك: ' + this.formatMoney(analysis.bankAdjustmentDue) + '\\n' +
        'الإجمالي: ' + this.formatMoney(analysis.adjustmentDue) + '\\n' +
        'المبالغ التي صُرفت سابقًا وخصمت من الدفتر: ' + this.formatMoney(analysis.customerReturnDebitsAlreadyApplied) + '\\n' +
        'مرتجعات الموردين المستبعدة: ' + this.formatMoney(analysis.supplierCashReceipts + analysis.supplierNonCashOffsets) + '\\n\\n' +
        'سيتم الاحتفاظ بكل السندات القديمة دون تعديل، وإضافة سند صرف منفصل للنقدية والبنك عند الحاجة، مع نسخة SQLite احتياطية موثقة وسجل تدقيق ذري. لن يتم ترحيل الخصم مرة أخرى. هل تؤكد؟'
      );
      if (!confirmed) return;
      this._cutoverSettling = true;
      this.renderLegacyReturnCutover();
      let committed = false;
      let result = null;
      try {
        result = await MotoDB.settleLegacyReturnCutover({
          expectedTransactionIds: analysis.creditTransactionIds,
          expectedCashDebitTransactionIds: analysis.cashDebitTransactionIds,
          expectedBankDebitTransactionIds: analysis.bankDebitTransactionIds,
          expectedAmount: analysis.adjustmentDue,
          expectedCashAmount: analysis.cashAdjustmentDue,
          expectedBankAmount: analysis.bankAdjustmentDue,
          adminPassword
        });
        committed = Boolean(result && (result.settled || result.noAdjustmentRequired || result.alreadySettled));
        try { await this.render(true); }
        catch (refreshError) { console.warn('Historical return cutover committed; display refresh failed:', refreshError); }
        try { await App.Accounting.updateSafeMetrics(); }
        catch (metricsError) { console.warn('Historical return cutover committed; accounting metrics refresh failed:', metricsError); }
        if (result?.alreadySettled) {
          await BakryDialogs.alert('تم تنفيذ التسوية التاريخية من قبل؛ لم يتم خصم أي مبلغ جديد.');
        } else if (result?.noAdjustmentRequired) {
          await BakryDialogs.alert('لا يوجد خصم إضافي مطلوب. لم يتم إنشاء سند أو تغيير أي رصيد.');
        } else {
          await BakryDialogs.alert(
            'تمت التسوية مرة واحدة بنجاح.\\nالنقدية: ' + this.formatMoney(result.cashAdjustmentAmount) +
            '\\nالبنك: ' + this.formatMoney(result.bankAdjustmentAmount) +
            '\\nالإجمالي: ' + this.formatMoney(result.adjustmentAmount) +
            '\\nعدد سندات الخصم الجديدة: ' + (result.transactionIds || []).length +
            '\\nتم الاحتفاظ بالسندات التاريخية الأصلية.'
          );
        }
      } catch (error) {
        const message = committed
          ? 'تم حفظ التسوية التاريخية بنجاح، لكن حدث خطأ بعد الحفظ أثناء تحديث العرض: ' + (error?.message || error)
          : 'تعذر اعتماد التسوية التاريخية قبل الحفظ: ' + (error?.message || error) +
            '\\nلم يتم إنشاء سند خصم أو تعديل أي رصيد.';
        await BakryDialogs.alert(message);
      } finally {
        this._cutoverSettling = false;
        this.renderLegacyReturnCutover();
      }
    },

    exportLegacyReturnCutover() {
      if (typeof currentRole === 'undefined' || currentRole !== 'admin') {
        alert('كشف المرتجعات التاريخية متاح لمدير النظام فقط.');
        return;
      }
      const analysis = this._legacyReturnCutover;
      if (!analysis) { alert('أعد فحص الخزينة أولًا.'); return; }
      const movements = Array.isArray(analysis.movementTransactions)
        ? analysis.movementTransactions
        : (analysis.creditTransactions || []);
      const rows = [
        ['التاريخ','نوع الحركة','رقم السند','رقم الفاتورة','اسم العميل','التصنيف','وسيلة الدفع','المبلغ'],
        ...movements.map(row => [
          row.date || row.dateKey, row.type || '—', row.code || row.id,
          row.invoiceNo, row.customerName, row.category, row.paymentMethod, row.amount
        ])
      ];
      const quote = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
      const csv = '\\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\\r\\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Bakry-Historical-Returns-Cutover-2026-12-25.csv';
      link.click();
      URL.revokeObjectURL(url);
    },

    escape(value) {
      return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    },

    formatMoney(value) {
      return `${money(value).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;
    },

    renderSummary() {
      const report = this._report;
      if (!report) return;
      const values = {
        'treasury-audit-balance': this.formatMoney(report.movementNet),
        'treasury-audit-movements': Number(report.transactionCount).toLocaleString('ar-EG'),
        'treasury-audit-orphans': `${report.orphanInvoices.length.toLocaleString('ar-EG')} فاتورة / ${report.orphanTransactions.length.toLocaleString('ar-EG')} حركة`,
        'treasury-audit-installment-issues': `${report.installmentIssues.length.toLocaleString('ar-EG')} قسط`,
        'treasury-audit-downpayment-issues': `${report.downpaymentIssues.length.toLocaleString('ar-EG')} فاتورة`,
        'treasury-audit-identity-issues': `${report.identityConflicts.length.toLocaleString('ar-EG')} حركة`
      };
      Object.entries(values).forEach(([id, value]) => {
        const node = document.getElementById(id);
        if (node) node.textContent = value;
      });
      const note = document.getElementById('treasury-audit-source-note');
      if (note) note.textContent = `فحص قراءة فقط من SQLite: ${report.salesCount.toLocaleString('ar-EG')} فاتورة، ${report.installmentCount.toLocaleString('ar-EG')} قسط، ${report.transactionCount.toLocaleString('ar-EG')} حركة. الأرقام تمثل سجلات البرنامج وليست جردًا نقديًا فعليًا.`;
    },

    setFilter(filter) {
      this._filter = filter || 'all';
      const select = document.getElementById('treasury-audit-filter');
      if (select && select.value !== this._filter) select.value = this._filter;
      this._page = 1;
      this.renderRows();
    },

    setSearch(value) {
      this._search = String(value || '').trim().toLocaleLowerCase('ar-EG');
      this._page = 1;
      this.renderRows();
    },

    filteredRows() {
      const rows = this._report?.issueRows || [];
      return rows.filter(row => {
        const matchesFilter = this._filter === 'all' || row.kind === this._filter;
        const haystack = [row.invoiceNo, row.customerName, row.reference, row.reason, row.kindLabel].join(' ').toLocaleLowerCase('ar-EG');
        return matchesFilter && (!this._search || haystack.includes(this._search));
      });
    },

    renderRows() {
      const body = document.getElementById('treasury-audit-table-body');
      if (!body) return;
      const rows = this.filteredRows();
      const pages = Math.max(1, Math.ceil(rows.length / this._pageSize));
      this._page = Math.min(Math.max(1, this._page), pages);
      const start = (this._page - 1) * this._pageSize;
      const visible = rows.slice(start, start + this._pageSize);
      if (!visible.length) {
        body.innerHTML = '<tr><td colspan="9" class="text-center text-muted">لا توجد نتائج ضمن التصفية الحالية.</td></tr>';
      } else {
        const invoiceActionSeen = new Set();
        body.innerHTML = visible.map(row => {
          const diff = row.difference === null ? '—' : `<strong class="${row.difference > 0 ? 'text-danger' : row.difference < 0 ? 'text-warning' : ''}">${this.formatMoney(row.difference)}</strong>`;
          const expected = row.expected === null ? '—' : this.formatMoney(row.expected);
          const amount = this.formatMoney(row.amount);
          const open = row.saleId && Number.isSafeInteger(Number(row.saleId))
            ? `<button type="button" class="btn btn-secondary btn-sm" onclick="App.Sales.viewInvoice(${Number(row.saleId)})">فتح الفاتورة</button>` : '—';
          let deleteAction = '';
          const safeInvoice = /^INV-[A-Z0-9-]+$/i.test(String(row.invoiceNo || ''));
          const hasVerifiedCustomer = row.customerName && row.customerName !== 'غير محدد';
          const saleIdentityMatches = row.sale && String(row.sale.invoiceNo || '').trim().toUpperCase() === String(row.invoiceNo || '').trim().toUpperCase();
          const hasVerifiedRelationship = row.kind === 'orphan' ||
            (['identity', 'unmatched-installment', 'downpayment', 'installment'].includes(row.kind) &&
             Number.isSafeInteger(Number(row.saleId)) && Number(row.saleId) > 0 && saleIdentityMatches);
          const canClean = ['orphan', 'identity', 'downpayment', 'installment', 'unmatched-installment'].includes(row.kind) && safeInvoice && hasVerifiedCustomer && hasVerifiedRelationship;
          if (canClean) {
            const isShortage = (row.kind === 'downpayment' || row.kind === 'installment') && Number(row.difference) < -0.009;
            const installmentWithoutReceipts = row.kind === 'installment' && !row.transactions?.length;
            const label = installmentWithoutReceipts
              ? 'لا يوجد سند — مراجعة فقط'
              : row.kind === 'installment'
                ? 'مطابقة / تنظيف فرق القسط'
                : row.kind === 'downpayment' && isShortage
                  ? 'نقص تحصيل — لا حذف'
                  : 'تنظيف حركات الخزينة';
            const disabled = (row.kind === 'downpayment' && isShortage) || installmentWithoutReceipts ? 'disabled aria-disabled="true"' : '';
            deleteAction = `<button type="button" class="btn ${isShortage ? 'btn-secondary' : 'btn-danger'} btn-sm mt-1" ${disabled} onclick="App.TreasuryReconciliation.cleanIssue('${this.escape(row.key)}')">${label}</button>`;
          }
          return `<tr>
            <td><span class="treasury-audit-badge ${this.escape(row.kind)}">${this.escape(row.kindLabel)}</span></td>
            <td><strong>${this.escape(row.invoiceNo)}</strong></td>
            <td>${this.escape(row.customerName)}</td>
            <td><span class="text-xs">${this.escape(row.reference)}</span></td>
            <td>${this.escape(row.date || '—')}</td>
            <td class="text-emerald font-bold">${amount}</td>
            <td>${expected}</td>
            <td>${diff}</td>
            <td><span class="treasury-audit-reason">${this.escape(row.reason)}</span>${open !== '—' ? `<div class="mt-1">${open}</div>` : ''}${deleteAction ? `<div class="mt-1">${deleteAction}</div>` : ''}</td>
          </tr>`;
        }).join('');
      }
      const info = document.getElementById('treasury-audit-pagination-info');
      const prev = document.getElementById('treasury-audit-prev');
      const next = document.getElementById('treasury-audit-next');
      if (info) info.textContent = `عرض ${rows.length ? start + 1 : 0}-${Math.min(start + visible.length, rows.length)} من ${rows.length} حالة — صفحة ${this._page} من ${pages}`;
      if (prev) prev.disabled = this._page <= 1;
      if (next) next.disabled = this._page >= pages;
    },

    previousPage() { if (this._page > 1) { this._page--; this.renderRows(); } },
    nextPage() { if (this._page < Math.ceil(this.filteredRows().length / this._pageSize)) { this._page++; this.renderRows(); } },

    async _createVerifiedCleanupBackup() {
      const settings = App.Settings;
      if (typeof settings?.createLocalBackupSnapshot !== 'function') {
        throw new Error('محرك النسخ الاحتياطي غير متاح؛ أوقفنا التنظيف قبل تعديل الخزينة.');
      }
      const backup = await settings.createLocalBackupSnapshot(true, {
        automatic: true, reason: 'pre-treasury-reconciliation-cleanup'
      });
      if (!backup?.sqlite_snapshot?.saved) {
        throw new Error('لم يتم إنشاء نسخة SQLite احتياطية مؤكدة؛ لم نغيّر أي حركة في الخزينة.');
      }
      return backup;
    },

    async cleanIssue(issueKey) {
      if (this._cleaning) return;
      if (typeof currentRole !== 'undefined' && currentRole !== 'admin') {
        alert('تنظيف حركات الخزينة متاح لمدير النظام فقط.');
        return;
      }
      const row = (this._report?.issueRows || []).find(item => item.key === String(issueKey));
      if (!row) { alert('حالة المراجعة لم تعد موجودة؛ أعد فحص الخزينة.'); return; }
      if (!/^INV-[A-Z0-9-]+$/i.test(String(row.invoiceNo || '')) || !row.customerName || row.customerName === 'غير محدد') {
        alert('لا توجد هوية فاتورة وعميل مؤكدة؛ لم نعرض إجراء تنظيف لحماية البيانات.');
        return;
      }

      const issueKind = row.kind;
      let mode = 'remove_movement';
      let selectedTransactions = [];
      let installmentId = null;
      let confirmation = '';

      if (issueKind === 'downpayment' && Number(row.difference) < -0.009) {
        alert('المقبوضات المسجلة في الخزينة أقل من المقدم المطلوب في الفاتورة. حذف أي سند سيزيد الفرق؛ لم نحذف شيئًا. راجع إيصال القبض الناقص أو سجل الحركة الصحيحة من الخزينة بعد التحقق.');
        return;
      }

      if (issueKind === 'installment') {
        if (!Array.isArray(row.transactions) || !row.transactions.length) {
          alert('لا توجد سندات خزينة موثقة لهذا القسط. لا يمكن اعتبار غياب السند دليلًا على عدم السداد؛ راجع المستندات الأصلية يدويًا.');
          return;
        }
        installmentId = Number(row.installmentId);
        const collected = Number(row.collected) || 0;
        const recorded = Number(row.recordedPaid) || 0;
        const options = [
          { value: 'sync', label: 'مطابقة المدفوع مع صافي الخزينة بعد مراجعة الأثر' },
          ...(Number(row.difference) > 0.009 ? [{ value: 'remove', label: 'إزالة سند قبض زائد أختاره بنفسي' }] : []),
          { value: 'review', label: 'ترك البيانات كما هي للمراجعة اليدوية' }
        ];
        const chosenMode = await BakryDialogs.select(
          `فرق تحصيل القسط ${row.installment?.installmentNumber ?? ''} للفاتورة ${row.invoiceNo}. صافي الخزينة ${this.formatMoney(collected)} والمدفوع المسجل ${this.formatMoney(recorded)}. اختر إجراءً بعد مراجعة المستندات:`,
          options,
          'review'
        );
        if (chosenMode === null || chosenMode === 'review') return;
        if (chosenMode === 'sync') {
          mode = 'sync_installment_to_ledger';
          selectedTransactions = row.transactions.slice();
          confirmation = [
            `مطابقة سداد القسط رقم ${row.installment?.installmentNumber ?? ''} للفاتورة ${row.invoiceNo}`,
            `المسجل كمدفوع حاليًا: ${this.formatMoney(recorded)}`,
            `صافي سندات الخزينة المرتبطة: ${this.formatMoney(collected)}`,
            `سيتم تعديل المدفوع إلى: ${this.formatMoney(collected)}`,
            `التغير في المتبقي على الفاتورة: ${this.formatMoney(recorded - collected)} (موجب يعني زيادة المتبقي)`,
            `التأثير على حركات الخزينة: لا يوجد تغيير.`,
            '', 'سيُحفظ سجل تدقيق قبل/بعد. لن تتغير قيمة القسط. إذا كان صافي الخزينة أقل من المدفوع الحالي فسيقل المدفوع المسجل ويزيد دين العميل؛ لا تعتمد ذلك إلا بعد التأكد من عدم وجود قبض غير مسجل.'
          ].join('\n');
        } else if (chosenMode !== 'remove') {
          return;
        }
      }

      if (mode !== 'sync_installment_to_ledger') {
        let candidates = Array.isArray(row.transactions) ? row.transactions.filter(Boolean) : [];
        if (issueKind === 'downpayment' || issueKind === 'installment') {
          if (issueKind === 'installment' && Number(row.difference) <= 0.009) {
            alert('لا يمكن حذف سند قسط عندما يكون صافي الخزينة أقل من أو مساويًا للمدفوع المسجل. استخدم المطابقة أو راجع المستندات.');
            return;
          }
          candidates = candidates.filter(tx => String(tx.type || tx.transactionType || '') === 'قبض' &&
            (issueKind === 'downpayment'
              ? ['مقدم قسط', 'مبيعات كاش'].includes(String(tx.category || ''))
              : String(tx.category || '') === 'قسط شهري'));
          if (!candidates.length) {
            alert('لا توجد حركة قبض زائدة واضحة يمكن اختيارها. لم نحذف أي سند.');
            return;
          }
          if (candidates.length === 1) selectedTransactions = [candidates[0]];
          else {
            const options = candidates.map(tx => ({
              value: Number(tx.id),
              label: `${tx.code || ('حركة #' + tx.id)} — ${this.formatMoney(tx.amount)} — ${tx.date || tx.occurredAt || 'بدون تاريخ'}`
            }));
            const chosen = await BakryDialogs.select(
              `اختر سند القبض الزائد الذي تريد إزالته من الخزينة للفاتورة ${row.invoiceNo}. سيتم الاحتفاظ بنسخة منه في سجل التدقيق.`,
              options,
              null
            );
            if (chosen === null) return;
            selectedTransactions = candidates.filter(tx => Number(tx.id) === Number(chosen));
          }
          const signedAmount = selectedTransactions.reduce((sum, tx) => sum + (String(tx.type || tx.transactionType || '') === 'قبض' ? Number(tx.amount) || 0 : -(Number(tx.amount) || 0)), 0);
          const after = (Number(issueKind === 'downpayment' ? row.actual : row.collected) || 0) - signedAmount;
          const target = Number(issueKind === 'downpayment' ? row.expected : row.recordedPaid) || 0;
          if (after < target - 0.009) {
            alert('السند المختار أكبر من الزيادة الظاهرة. لن نسمح بإزالة حركة تجعل صافي الخزينة أقل من المبلغ المسجل بالفاتورة/القسط. اختر سندًا أصغر أو راجع الحالة يدويًا.');
            return;
          }
        } else if (issueKind === 'orphan') {
          selectedTransactions = candidates;
          if (!selectedTransactions.length) { alert('لم تعد هناك حركات مرتبطة بهذه الحالة. أعد الفحص.'); return; }
        } else if (issueKind === 'identity' || issueKind === 'unmatched-installment') {
          if (candidates.length !== 1) { alert('تعذر تحديد حركة واحدة مؤكدة لهذه الحالة؛ أوقفنا التنظيف.'); return; }
          selectedTransactions = [candidates[0]];
        } else {
          alert('هذا النوع من الحالات لا يدعم التنظيف المباشر من الخزينة.');
          return;
        }
        const signedTotal = selectedTransactions.reduce((sum, tx) => sum + (String(tx.type || tx.transactionType || '') === 'قبض' ? Number(tx.amount) || 0 : -(Number(tx.amount) || 0)), 0);
        const cashDelta = -signedTotal;
        confirmation = [
          `تنظيف حركات الخزينة للفاتورة ${row.invoiceNo}`,
          `العميل المذكور في السند: ${row.customerName}`,
          `عدد الحركات التي ستُزال من سجل الخزينة التشغيلي: ${selectedTransactions.length}`,
          `السندات: ${selectedTransactions.map(tx => tx.code || tx.id).join('، ')}`,
          `صافي قيمة الحركات: ${this.formatMoney(signedTotal)}`,
          `تغير رصيد الخزينة المتوقع: ${cashDelta > 0 ? '+' : ''}${this.formatMoney(cashDelta)}`,
          '', 'سيتم حفظ نسخة كاملة من السندات في سجل التدقيق قبل إزالتها من الحركات التشغيلية. لن يتم حذف الفاتورة أو العميل أو الضامن أو تعديل المخزون.'
        ].join('\n');
      }

      const password = await BakryDialogs.password('تأكيد تنظيف مالي حساس: أدخل كلمة مرور مدير النظام (Admin).');
      if (password === null) return;
      if (password !== PWD_CONFIG.admin) { alert('كلمة مرور Admin غير صحيحة؛ لم يتم تغيير أي بيانات.'); return; }
      if (!await BakryDialogs.confirm(confirmation + '\n\nهل تعتمد هذه العملية؟')) return;

      let result;
      this._cleaning = true;
      const statusNode = document.getElementById('treasury-audit-operation-status');
      const setStatus = message => { if (statusNode) statusNode.textContent = message; };
      const actionButtons = [...document.querySelectorAll('#treasury-audit-table-body button')];
      actionButtons.forEach(button => { button.disabled = true; button.dataset.cleanupBusy = '1'; });
      try {
        setStatus('المرحلة 1/3: إنشاء نسخة SQLite احتياطية والتحقق منها…');
        await this._createVerifiedCleanupBackup();
        setStatus('المرحلة 2/3: التحقق النهائي وتنفيذ التنظيف داخل معاملة SQLite…');
        result = await MotoDB.cleanupTreasuryReconciliationIssue({
          mode, issueKind, invoiceNo: row.invoiceNo, customerName: row.customerName,
          transactions: selectedTransactions, installmentId,
          expectedInstallment: row.installment || null, expectedSale: row.sale || null,
          expectedNetAmount: Number(issueKind === 'downpayment' ? row.actual : issueKind === 'installment' ? row.collected : NaN)
        });
      } catch (error) {
        console.error('Treasury reconciliation cleanup failed before commit:', error);
        this._cleaning = false;
        setStatus('توقف التنظيف دون اعتماد أي تغيير مالي.');
        alert(`تعذر تنفيذ التنظيف: ${error?.message || error}\nلم يتم اعتماد أي تغيير مالي. أعد الفحص قبل المحاولة مرة أخرى.`);
        return;
      } finally {
        actionButtons.forEach(button => { if (button.isConnected && button.dataset.cleanupBusy) { button.disabled = false; delete button.dataset.cleanupBusy; } });
      }

      const postCommitWarnings = [];
      // The verified pre-operation SQLite snapshot and transactional audit are sufficient.
      // Avoid a second full backup and a full page reload/rescan after the commit.
      try {
        setStatus('المرحلة 3/3: تحديث التقرير والمؤشرات دون إعادة تحميل الصفحة…');
        if (this._source && mode === 'remove_movement') {
          const selectedIds = new Set(selectedTransactions.map(tx => Number(tx.id)));
          this._source.transactions = this._source.transactions.filter(tx => !selectedIds.has(Number(tx.id)));
          this._report = Engine.analyze(this._source);
          this._page = 1;
          this.renderSummary();
          this.renderRows();
        } else {
          // A correction to an installment changes derived figures; refresh those source stores only.
          const [transactions, sales, installments] = await Promise.all([
            MotoDB.getAll('transactions'), MotoDB.getAll('sales'), MotoDB.getAll('installments')
          ]);
          if (this._source) this._source = { ...this._source, transactions, sales, installments };
          this._report = Engine.analyze(this._source || { transactions, sales, installments, customers: [] });
          this.renderSummary(); this.renderRows();
        }
        await App.Accounting.updateSafeMetrics();
        setStatus('تم التنظيف والتحديث بنجاح دون إعادة تحميل الصفحة.');
      } catch (error) {
        console.warn('تم اعتماد التنظيف، لكن تحديث بعض مؤشرات الواجهة تعذر:', error);
        postCommitWarnings.push('تمت العملية، لكن تعذر تحديث بعض المؤشرات فورًا. أعد فتح التبويب لتحديثها.');
        setStatus('تم اعتماد العملية؛ تعذر تحديث بعض المؤشرات فورًا.');
      }
      this._cleaning = false;
      const warningText = postCommitWarnings.length ? `\n\nتنبيه: ${postCommitWarnings.join(' ')}` : '';
      if (mode === 'sync_installment_to_ledger') {
        alert(`تمت مطابقة القسط مع الخزينة بنجاح.\nالمدفوع قبل التصحيح: ${this.formatMoney(result.oldPaidAmount)}\nالمدفوع بعد التصحيح: ${this.formatMoney(result.newPaidAmount)}\nلم يتم حذف أو تعديل أي حركة خزينة.${warningText}`);
      } else {
        const balanceEffect = Number(result.cashBalanceDelta) || 0;
        alert(`تم تنظيف ${result.deletedTransactions} حركة من الخزينة للفاتورة ${result.invoiceNo}.\nأثر التنظيف على رصيد الخزينة: ${balanceEffect > 0 ? '+' : ''}${this.formatMoney(balanceEffect)}\nتم الاحتفاظ بالسندات المستبعدة في سجل التدقيق.\nالفاتورة وبيانات العميل والضامنين محفوظة.${warningText}`);
      }
    },

    async returnOrphanInvoiceGroup(groupKey) {
      if (typeof currentRole !== 'undefined' && currentRole !== 'admin') {
        alert('تسوية المرتجعات التاريخية متاحة لمدير النظام فقط.');
        return;
      }
      const group = (this._report?.orphanGroups || []).find(item => item.key === groupKey);
      if (!group || !group.transactions?.length) { alert('مجموعة الحركات لم تعد موجودة؛ أعد الفحص.'); return; }
      const invoice = String(group.invoiceNo || '').trim().toUpperCase();
      const customer = String(group.customerName || '').trim();
      if (!/^INV-[A-Z0-9-]+$/i.test(invoice) || !customer || customer === 'غير محدد') {
        alert('لا توجد هوية فاتورة وعميل مؤكدة؛ لم نعرض إجراء تسوية لحماية البيانات.'); return;
      }
      const localPassword = await BakryDialogs.password('مرتجع فاتورة تاريخية يتيمة: أدخل كلمة مرور مدير النظام.');
      if (localPassword === null) return;
      if (localPassword !== PWD_CONFIG.admin) { alert('كلمة مرور Admin غير صحيحة. لم يتم تغيير أي بيانات.'); return; }
      let invalidMovement = null;
      const netCents = group.transactions.reduce((sum, tx) => {
        const amount = Number(tx.amount);
        if (!Number.isFinite(amount) || amount < 0) {
          invalidMovement = tx.code || tx.id || 'غير معروف';
          return sum;
        }
        const category = String(tx.category || '');
        const type = String(tx.type || tx.transactionType || '');
        const isReceipt = ['مبيعات كاش', 'مقدم قسط', 'قسط شهري'].includes(category) && type === 'قبض';
        const isReversal = ['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(category) && type === 'صرف';
        if (!isReceipt && !isReversal) {
          invalidMovement = tx.code || tx.id || 'غير معروف';
          return sum;
        }
        return sum + (isReceipt ? 1 : -1) * Math.round(amount * 100);
      }, 0);
      if (invalidMovement) { alert(`الحركة ${invalidMovement} تحتوي مبلغًا أو تصنيفًا غير صالح؛ أوقفنا التسوية دون أي تغيير.`); return; }
      if (netCents < 0) { alert('صافي الحركات سالب بسبب عكوسات أكبر من المقبوضات؛ يلزم فحص يدوي.'); return; }
      const refund = netCents / 100;
      const confirmed = await BakryDialogs.confirm(
        `مرتجع فاتورة تاريخية غير موجودة حاليًا\nرقم الفاتورة: ${invoice}\nالعميل: ${customer}\nعدد الحركات التاريخية التي ستُؤرشف: ${group.transactions.length}\nصافي المبلغ المحصل فعليًا: ${this.formatMoney(refund)}\n\nستظل الإيصالات الأصلية محفوظة في دفتر الخزينة كحركات تاريخية مؤرشفة، وسيُسجل سند صرف مرتجع واحد بصافي المقبوضات الفعلية؛ وبذلك يتعادل أثر المقبوضات مع المرتجع دون حذف تاريخ الخزينة أو مضاعفة الخصم. ستختفي المجموعة من حالات المراجعة، ولن يُحذف ملف العميل.\n\nتنبيه: لا توجد فاتورة بيع حالية موثقة أو رابط آمن بدراجة؛ لذلك لن نغير المخزون أو حالة أي دراجة بالتخمين. هل تعتمد التسوية؟`
      );
      if (!confirmed) return;
      let committed = false;
      let result = null;
      const warnings = [];
      try {
        // MotoDB creates and verifies the SQLite snapshot inside its cross-tab
        // mutation lock, immediately before committing this financial reversal.
        result = await MotoDB.returnLegacyOrphanInvoiceGroup({ invoiceNo: invoice, customerName: customer, transactions: group.transactions });
        committed = true;
      } catch (error) {
        alert(`تعذر اعتماد المرتجع التاريخي قبل الحفظ: ${error?.message || error}\nلم يتم اعتماد أي تغيير مالي.`);
        return;
      }
      if (!committed || !result) return;
      try { await App.saveAutoBackup(); }
      catch (error) { console.warn('تم اعتماد المرتجع التاريخي، لكن تعذر إنشاء نسخة ما بعد العملية:', error); warnings.push('تعذر تحديث النسخة الاحتياطية اللاحقة؛ نسخة ما قبل العملية الموثقة محفوظة.'); }
      try {
        await this.render(true);
        await App.Accounting.updateSafeMetrics();
      } catch (error) {
        console.warn('تم اعتماد المرتجع التاريخي، لكن تعذر تحديث التقرير/المؤشرات فورًا:', error);
        warnings.push('تعذر تحديث التقرير أو المؤشرات فورًا؛ أعد فتح تبويب الخزنة لتحديثها.');
      }
      alert(`تمت تسوية الفاتورة التاريخية ${result.invoiceNo}.\nالمبلغ المرتجع من الخزينة: ${this.formatMoney(result.refundAmount)}\nالحركات المؤرشفة والمحفوظة في سجل التدقيق: ${result.archivedTransactions}\nملف العميل محفوظ. لم يتم تعديل المخزون لعدم وجود فاتورة بيع موثقة.${warnings.length ? '\n\nتنبيه: ' + warnings.join(' ') : ''}`);
    },

    async deleteInvoiceFromReview(saleId) {
      if (typeof currentRole !== 'undefined' && currentRole !== 'admin') {
        alert('حذف الفواتير المتضررة متاح لمدير النظام فقط.');
        return;
      }
      const confirmed = await BakryDialogs.confirm('سيتم فتح مراجعة مرتجع الفاتورة المحددة. سيُعاد للدراجة وضع متاح بالمخزون، وتُلغى الأقساط، ويُسجل صرف بصافي المقبوضات الفعلية فقط مع الاحتفاظ بحركات القبض القديمة في سجل التدقيق والخزينة. هل تريد المتابعة؟');
      if (!confirmed) return;
      await App.Sales.deleteInvoice(Number(saleId), { fromTreasuryReview: true });
      await this.render(true);
      await App.Accounting.updateSafeMetrics();
    },

    exportCsv() {
      const rows = this.filteredRows();
      if (!rows.length) { alert('لا توجد بيانات لتصديرها.'); return; }
      const header = ['نوع المراجعة', 'رقم الفاتورة', 'العميل', 'السند/القسط', 'التاريخ', 'المبلغ من الخزينة', 'المبلغ المسجل', 'الفرق', 'سبب المراجعة'];
      const matrix = [header, ...rows.map(row => [row.kindLabel, row.invoiceNo, row.customerName, row.reference, row.date, row.amount, row.expected ?? '', row.difference ?? '', row.reason])];
      const csv = '\uFEFF' + matrix.map(line => line.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `Bakry_Treasury_Audit_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
})();
