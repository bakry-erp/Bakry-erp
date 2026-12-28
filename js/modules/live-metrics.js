/* V9.4.17 R6.1 — HF26+HF29 live finance metrics with expense-only classification. No schema changes. */
(function (global) {
  'use strict';

  const REVERSAL_CATEGORIES = new Set([
    'عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع',
    'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة', 'عكس مصروف', 'عكس مرتجع مشتريات'
  ]);
  // Supplier cash refunds are receipts, so count them as returns without
  // treating them as cash outflow or reducing the treasury balance.
  const RETURN_RECEIPT_CATEGORIES = new Set(['مرتجع مشتريات', 'عكس سداد مورد']);
  // HF37 cutover: keep all old cash movements in the treasury balance, but start
  // the reversal KPI afresh on the release date. No historical transaction is edited.
  const REVERSAL_METRICS_CUTOVER_DATE = '2026-12-25';
  function transactionDateKey(tx) {
    for (const rawValue of [tx?.createdAt, tx?.created_at, tx?.date, tx?.timestamp]) {
      if (rawValue == null) continue;
      const raw = String(rawValue).trim();
      const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
      if (iso) return iso[1];
      const dmy = raw.match(/^(\d{1,2})[\\/-](\d{1,2})[\\/-](\d{4})$/);
      if (dmy) return dmy[3] + '-' + dmy[2].padStart(2,'0') + '-' + dmy[1].padStart(2,'0');
    }
    return '';
  }
  // One-time pre-release customer-return balance review. Supplier returns are
  // deliberately separated: their cash refunds are real receipts and their due
  // offsets do not move cash.
  const LEGACY_CUSTOMER_RETURN_CATEGORIES = new Set([
    'عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع',
    'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة'
  ]);
  const LEGACY_RETURN_CUTOVER_SOURCE = 'historical-return-cutover-settlement';

  function legacyTransactionDateKey(tx) {
    for (const rawValue of [tx?.date, tx?.occurredAt, tx?.timestamp, tx?.createdAt, tx?.created_at]) {
      if (rawValue == null || rawValue === '') continue;
      const key = transactionDateKey({ date: rawValue });
      if (key) return key;
    }
    return '';
  }

  function paymentMethodIsCash(method) {
    return /نقد|كاش|cash/i.test(String(method || ''));
  }

  function analyzeLegacyReturnCutover(transactions = [], purchases = [], audits = []) {
    let customerReturnCredits = 0;
    let customerReturnCashCredits = 0;
    let customerReturnBankCredits = 0;
    let customerReturnDebitsAlreadyApplied = 0;
    let customerReturnCashDebitsAlreadyApplied = 0;
    let customerReturnBankDebitsAlreadyApplied = 0;
    let supplierCashReceipts = 0;
    let supplierNonCashOffsets = 0;
    const creditTransactionIds = [];
    const cashCreditTransactionIds = [];
    const bankCreditTransactionIds = [];
    const cashDebitTransactionIds = [];
    const bankDebitTransactionIds = [];
    const creditTransactions = [];
    const movementTransactions = [];
    const undatedTransactionIds = [];
    const unsupportedTransactionIds = [];
    let settled = false;

    const rows = Array.isArray(transactions) ? transactions : [];
    const rowsById = new Map(rows.map(row => [Number(row?.id), row])
      .filter(([id]) => Number.isSafeInteger(id) && id > 0));
    const reversalsByOriginalId = new Map();
    const brokenReversalLinkOriginalIds = new Set();
    for (const row of rows) {
      const originalId = Number(row?.reversalOfTransactionId);
      if (!Number.isSafeInteger(originalId) || originalId <= 0) continue;
      const reversalId = Number(row?.id);
      if (!Number.isSafeInteger(reversalId) || reversalId <= 0) {
        brokenReversalLinkOriginalIds.add(originalId);
        continue;
      }
      const linked = reversalsByOriginalId.get(originalId) || [];
      linked.push(row);
      reversalsByOriginalId.set(originalId, linked);
    }
    const priorAdjustment = rows.some(row =>
      String(row?.sourceKind || row?.source_kind || '') === LEGACY_RETURN_CUTOVER_SOURCE);
    const priorAudit = (Array.isArray(audits) ? audits : []).some(row =>
      String(row?.legacyReturnCutoverSnapshot?.cutoffDate || '') === REVERSAL_METRICS_CUTOVER_DATE ||
      String(row?.action || '') === 'تسوية رصيد المرتجعات التاريخية — 25/12/2026');
    settled = priorAdjustment || priorAudit;

    for (const tx of rows) {
      const sourceKind = String(tx?.sourceKind || tx?.source_kind || '').trim();
      if (sourceKind === LEGACY_RETURN_CUTOVER_SOURCE) continue;
      const category = String(tx?.category || '').trim();
      const type = movementType(tx);
      const rawAmount = Number(tx?.amount);

      if (RETURN_RECEIPT_CATEGORIES.has(category) || sourceKind === 'purchase_return_cash_refund') {
        if (type !== 'قبض') continue;
        const dateKey = legacyTransactionDateKey(tx);
        if (!dateKey || dateKey < REVERSAL_METRICS_CUTOVER_DATE) {
          supplierCashReceipts += Math.max(0, number(rawAmount));
        }
        continue;
      }
      if (!LEGACY_CUSTOMER_RETURN_CATEGORIES.has(category)) continue;
      // Some historical records reused customer-facing return labels for supplier
      // documents. Supplier/purchase-linked movements are never part of this cutover.
      const supplierLinked = [
        tx?.purchaseId, tx?.purchase_id, tx?.supplierDueId, tx?.supplier_due_id,
        tx?.supplierId, tx?.supplier_id
      ].some(value => Number.isSafeInteger(Number(value)) && Number(value) > 0);
      const supplierSource = /^(?:purchase[_-]return|supplier[-_])/i.test(sourceKind);
      if (supplierLinked || supplierSource) {
        if (type === 'قبض') {
          const dateKey = legacyTransactionDateKey(tx);
          if (!dateKey || dateKey < REVERSAL_METRICS_CUTOVER_DATE) {
            supplierCashReceipts += Math.max(0, number(rawAmount));
          }
        }
        continue;
      }

      const id = Number(tx?.id);
      if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(rawAmount) || rawAmount <= 0) {
        unsupportedTransactionIds.push(Number.isSafeInteger(id) && id > 0 ? id : String(tx?.code || 'معرف غير صالح'));
        continue;
      }
      const dateKey = legacyTransactionDateKey(tx);
      if (!dateKey) {
        undatedTransactionIds.push(id);
        continue;
      }
      if (dateKey >= REVERSAL_METRICS_CUTOVER_DATE) continue;

      // Preserve partial/full reversals in the net calculation. Both the original
      // return receipt and each matching pre-cutover payout remain real ledger rows.
      // Broken or inconsistent links stop settlement instead of silently dropping
      // either side and under/overstating the treasury adjustment.
      const reversalOfId = Number(tx?.reversalOfTransactionId);
      if (Number.isSafeInteger(reversalOfId) && reversalOfId > 0) {
        const original = rowsById.get(reversalOfId);
        if (!original) {
          unsupportedTransactionIds.push(id);
          continue;
        }
        const originalReversedBy = Number(original.reversedByTransactionId);
        if (originalReversedBy > 0 && originalReversedBy !== id) {
          unsupportedTransactionIds.push(id);
          continue;
        }
      }
      const reversedById = Number(tx?.reversedByTransactionId);
      const linkedReversals = reversalsByOriginalId.get(id) || [];
      if (brokenReversalLinkOriginalIds.has(id) || linkedReversals.length > 1 ||
          (reversedById > 0 && (linkedReversals.length !== 1 ||
            Number(linkedReversals[0]?.id) !== reversedById))) {
        unsupportedTransactionIds.push(id, ...(reversedById > 0 ? [reversedById] : []));
        continue;
      }
      const counterpartId = reversedById > 0
        ? reversedById
        : (linkedReversals.length === 1 ? Number(linkedReversals[0].id) : 0);
      if (counterpartId > 0) {
        const counterpart = rowsById.get(counterpartId);
        if (!counterpart || Number(counterpart.reversalOfTransactionId) !== id) {
          unsupportedTransactionIds.push(id, counterpartId);
          continue;
        }
        const counterpartDate = legacyTransactionDateKey(counterpart);
        if (!counterpartDate) {
          undatedTransactionIds.push(counterpartId);
          continue;
        }
        // A reversal after the cutover has already changed the current-period
        // treasury balance. Do not guess its effect on the historical amount: require
        // a manual review instead of charging the original receipt a second time.
        if (counterpartDate >= REVERSAL_METRICS_CUTOVER_DATE) {
          unsupportedTransactionIds.push(id, counterpartId);
          continue;
        }
        const expectedCounterpartType = type === 'قبض' ? 'صرف' : type === 'صرف' ? 'قبض' : '';
        const originalMethod = String(tx?.paymentMethod || '').trim();
        const reversalMethod = String(counterpart?.paymentMethod || '').trim();
        const sameTreasuryAccount =
          (paymentMethodIsCash(originalMethod) && paymentMethodIsCash(reversalMethod)) ||
          (paymentMethodIsBank(originalMethod) && paymentMethodIsBank(reversalMethod));
        const reversalAmount = Number(counterpart?.amount);
        if (!expectedCounterpartType ||
            movementType(counterpart) !== expectedCounterpartType ||
            !LEGACY_CUSTOMER_RETURN_CATEGORIES.has(String(counterpart.category || '').trim()) ||
            !Number.isFinite(reversalAmount) || reversalAmount <= 0 || reversalAmount > rawAmount + 0.009 ||
            !sameTreasuryAccount) {
          unsupportedTransactionIds.push(id, counterpartId);
          continue;
        }
      } else if (tx?.reversedAt) {
        unsupportedTransactionIds.push(id);
        continue;
      }

      const movementRow = Object.freeze({
        id,
        code: String(tx?.code || ''),
        date: String(tx?.date || tx?.occurredAt || ''),
        dateKey,
        type,
        category,
        amount: roundMoney(rawAmount),
        paymentMethod: String(tx?.paymentMethod || ''),
        invoiceNo: String(tx?.invoiceNo || tx?.invoice_no || ''),
        customerName: String(tx?.customerName || tx?.customer_name || ''),
        description: String(tx?.description || tx?.note || '')
      });
      movementTransactions.push(movementRow);

      if (type === 'صرف') {
        // Historical customer refunds already debited the ledger. Subtract them
        // from the proposed cutover adjustment so we never debit the same refund twice.
        customerReturnDebitsAlreadyApplied += rawAmount;
        const method = String(tx?.paymentMethod || '').trim();
        if (paymentMethodIsBank(method)) {
          customerReturnBankDebitsAlreadyApplied += rawAmount;
          bankDebitTransactionIds.push(id);
        } else if (paymentMethodIsCash(method)) {
          customerReturnCashDebitsAlreadyApplied += rawAmount;
          cashDebitTransactionIds.push(id);
        } else {
          // The debit exists, but its cash/bank destination is unknown.
          // Block a one-time adjustment rather than guessing the treasury account.
          unsupportedTransactionIds.push(id);
        }
        continue;
      }
      if (type !== 'قبض') {
        unsupportedTransactionIds.push(id);
        continue;
      }

      const method = String(tx?.paymentMethod || '').trim();
      if (paymentMethodIsBank(method)) {
        customerReturnBankCredits += rawAmount;
        bankCreditTransactionIds.push(id);
      } else if (paymentMethodIsCash(method)) {
        customerReturnCashCredits += rawAmount;
        cashCreditTransactionIds.push(id);
      } else {
        // Missing or unknown methods must be reviewed; never guess cash vs bank.
        unsupportedTransactionIds.push(id);
        continue;
      }
      customerReturnCredits += rawAmount;
      creditTransactionIds.push(id);
      creditTransactions.push(Object.freeze({
        id,
        code: String(tx?.code || ''),
        date: String(tx?.date || tx?.occurredAt || ''),
        dateKey,
        category,
        amount: roundMoney(rawAmount),
        paymentMethod: method,
        invoiceNo: String(tx?.invoiceNo || tx?.invoice_no || ''),
        customerName: String(tx?.customerName || tx?.customer_name || ''),
        description: String(tx?.description || tx?.note || '')
      }));
    }

    for (const purchase of Array.isArray(purchases) ? purchases : []) {
      for (const item of Array.isArray(purchase?.returnHistory) ? purchase.returnHistory : []) {
        if (String(item?.returnStatus || '') !== 'committed') continue;
        const offset = Math.max(0, number(item?.dueOffset));
        if (offset <= 0.009) continue;
        const dateKey = legacyTransactionDateKey({ date: item?.date });
        if (!dateKey || dateKey < REVERSAL_METRICS_CUTOVER_DATE) supplierNonCashOffsets += offset;
      }
    }

    const unique = values => [...new Set(values)].sort((a,b) => Number(a)-Number(b));
    return Object.freeze({
      cutoffDate: REVERSAL_METRICS_CUTOVER_DATE,
      customerReturnCredits: roundMoney(customerReturnCredits),
      customerReturnCashCredits: roundMoney(customerReturnCashCredits),
      customerReturnBankCredits: roundMoney(customerReturnBankCredits),
      customerReturnDebitsAlreadyApplied: roundMoney(customerReturnDebitsAlreadyApplied),
      customerReturnCashDebitsAlreadyApplied: roundMoney(customerReturnCashDebitsAlreadyApplied),
      customerReturnBankDebitsAlreadyApplied: roundMoney(customerReturnBankDebitsAlreadyApplied),
      supplierCashReceipts: roundMoney(supplierCashReceipts),
      supplierNonCashOffsets: roundMoney(supplierNonCashOffsets),
      creditTransactionIds: Object.freeze(unique(creditTransactionIds)),
      cashCreditTransactionIds: Object.freeze(unique(cashCreditTransactionIds)),
      bankCreditTransactionIds: Object.freeze(unique(bankCreditTransactionIds)),
      cashDebitTransactionIds: Object.freeze(unique(cashDebitTransactionIds)),
      bankDebitTransactionIds: Object.freeze(unique(bankDebitTransactionIds)),
      creditTransactions: Object.freeze(creditTransactions.slice().sort((a,b)=>a.dateKey.localeCompare(b.dateKey)||a.id-b.id)),
      movementTransactions: Object.freeze(movementTransactions.slice().sort((a,b)=>a.dateKey.localeCompare(b.dateKey)||a.id-b.id)),
      undatedTransactionIds: Object.freeze(unique(undatedTransactionIds)),
      unsupportedTransactionIds: Object.freeze(unique(unsupportedTransactionIds)),
      settled,
      requiresManualReview: undatedTransactionIds.length > 0 || unsupportedTransactionIds.length > 0 ||
        (!settled && (customerReturnCashCredits - customerReturnCashDebitsAlreadyApplied < -0.009 ||
          customerReturnBankCredits - customerReturnBankDebitsAlreadyApplied < -0.009)),
      cashAdjustmentDue: settled ? 0 : roundMoney(customerReturnCashCredits - customerReturnCashDebitsAlreadyApplied),
      bankAdjustmentDue: settled ? 0 : roundMoney(customerReturnBankCredits - customerReturnBankDebitsAlreadyApplied),
      adjustmentDue: settled ? 0 : roundMoney(customerReturnCredits - customerReturnDebitsAlreadyApplied),
      canSettle: !settled && undatedTransactionIds.length === 0 && unsupportedTransactionIds.length === 0 &&
        customerReturnCashCredits - customerReturnCashDebitsAlreadyApplied >= -0.009 &&
        customerReturnBankCredits - customerReturnBankDebitsAlreadyApplied >= -0.009
    });
  }

  const EXPENSE_CATEGORIES = new Set([
    'مصاريف تشغيلية', 'رواتب وأجور', 'خدمات وصيانة', 'مصاريف أخرى'
  ]);
  const NON_EXPENSE_CATEGORIES = new Set([
    'شراء بضاعة', 'سداد مشتريات', 'مرتجع مشتريات', 'مقدم قسط',
    'مبيعات كاش', 'قسط شهري', 'سداد مورد', 'دفعة مورد',
    'سداد فاتورة مورد', 'عكس سداد مورد', 'تسوية رصيد مرتجعات تاريخية', 'تحويل بين الخزائن', 'تحويل خزينة'
  ]);
  const hasPositiveId = value => value !== null && value !== undefined && value !== '' && Number(value) > 0;
  function isOperatingExpense(tx) {
    if (movementType(tx) !== 'صرف' || !(number(tx?.amount) > 0)) return false;
    const category = String(tx?.category || '').trim();
    const description = String(tx?.description || tx?.note || '').trim();
    const sourceKind = String(tx?.sourceKind || tx?.source_kind || '').trim();
    if (REVERSAL_CATEGORIES.has(category) || NON_EXPENSE_CATEGORIES.has(category)) return false;
    if (hasPositiveId(tx?.reversalOfTransactionId) || hasPositiveId(tx?.purchaseId ?? tx?.purchase_id) ||
        hasPositiveId(tx?.supplierDueId ?? tx?.supplier_due_id) || hasPositiveId(tx?.supplierId ?? tx?.supplier_id) ||
        hasPositiveId(tx?.saleId ?? tx?.sale_id) || hasPositiveId(tx?.installmentId ?? tx?.installment_id) ||
        hasPositiveId(tx?.unitId ?? tx?.unit_id) || hasPositiveId(tx?.refId ?? tx?.ref_id)) return false;
    if (sourceKind && !['expense','manual_expense','legacy_expense'].includes(sourceKind)) return false;
    if (/عكس|مرتجع|استرداد|رد فرق المقدم|تحصيل قسط|مقدم قسط|شراء بضاعة|سداد مورد|سداد مشتريات/i.test(description)) return false;
    if (EXPENSE_CATEGORIES.has(category) || /مصروف|مصاريف|رواتب|أجور|صيانة|إيجار|كهرباء|خدمات|expense/i.test(category)) return true;
    // Legacy standalone cash outflows with no business relation are surfaced for manual review,
    // rather than silently disappearing because an older category/destination was not recorded.
    return true;
  }
  function expenseDisplayCategory(tx) {
    const category = String(tx?.category || '').trim();
    return category || 'مصروف قديم غير محدد';
  }
  const number = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const roundMoney = value => Math.round((number(value) + Number.EPSILON) * 100) / 100;
  const formatMoney = value => `${roundMoney(value).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;
  const formatCount = value => number(value).toLocaleString('ar-EG');
  const movementType = tx => String(tx?.type || tx?.transactionType || '').trim();
  const paymentMethodIsBank = method => /بنك|بنكي|فيزا|visa|bank|card/i.test(String(method || ''));

  function calculateTreasury(transactions = [], purchases = [], supplierDues = []) {
    let income = 0;
    let cashOutflow = 0;
    let operatingOutflow = 0;
    let reversals = 0;
    let historicalReversals = 0;
    let historicalReversalCount = 0;
    let receiptCount = 0;
    let paymentCount = 0;
    let reversalCount = 0;
    let cashBalance = 0;
    let bankBalance = 0;

    for (const tx of Array.isArray(transactions) ? transactions : []) {
      const amount = Math.max(0, number(tx?.amount));
      const type = movementType(tx);
      const bank = paymentMethodIsBank(tx?.paymentMethod);
      if (type === 'قبض') {
        income += amount;
        receiptCount += 1;
        if (RETURN_RECEIPT_CATEGORIES.has(String(tx?.category || '').trim()) ||
            String(tx?.sourceKind || tx?.source_kind || '').trim() === 'purchase_return_cash_refund') {
          const dateKey = transactionDateKey(tx);
          if (dateKey && dateKey >= REVERSAL_METRICS_CUTOVER_DATE) {
            reversals += amount;
            reversalCount += 1;
          } else {
            historicalReversals += amount;
            historicalReversalCount += 1;
          }
        }
        if (bank) bankBalance += amount; else cashBalance += amount;
      } else if (type === 'صرف') {
        cashOutflow += amount;
        paymentCount += 1;
        if (REVERSAL_CATEGORIES.has(String(tx?.category || '').trim()) || hasPositiveId(tx?.reversalOfTransactionId) || String(tx?.sourceKind || tx?.source_kind || '').trim() === 'sale-initial-payment-reversal') {
          // Reversal/refund amounts were already included in cashOutflow above.
          // Only new reversals appear in the reset KPI; historic rows remain part
          // of the ledger and therefore continue to affect cashBalance/netMovement.
          const dateKey = transactionDateKey(tx);
          if (dateKey && dateKey >= REVERSAL_METRICS_CUTOVER_DATE) {
            reversals += amount;
            reversalCount += 1;
          } else {
            historicalReversals += amount;
            historicalReversalCount += 1;
          }
        } else if (isOperatingExpense(tx)) {
          // Only true/legacy standalone operating expenses affect this KPI.
          // Customer refunds, installment reversals and supplier payments remain in cashOutflow
          // but must not be mislabeled as operating expenses.
          const reversed = Math.min(amount, Math.max(0, number(tx?.reversedAmount)));
          operatingOutflow += Math.max(0, amount - reversed);
        }
        if (bank) bankBalance -= amount; else cashBalance -= amount;
      }
    }

    // Supplier return offsets reduce the supplier's payable balance without
    // moving cash. Count only the non-cash offset component in the returns KPI;
    // cash refunds are already represented by their treasury receipt transaction.
    let supplierReturnOffsets = 0;
    let historicalSupplierReturnOffsets = 0;
    let supplierReturnOffsetCount = 0;
    let historicalSupplierReturnOffsetCount = 0;
    for (const purchase of Array.isArray(purchases) ? purchases : []) {
      for (const item of Array.isArray(purchase?.returnHistory) ? purchase.returnHistory : []) {
        if (String(item?.returnStatus || '') !== 'committed') continue;
        const offset = Math.max(0, number(item?.dueOffset));
        if (offset <= 0.009) continue;
        const dateKey = transactionDateKey({ date: item?.date });
        if (dateKey && dateKey >= REVERSAL_METRICS_CUTOVER_DATE) {
          supplierReturnOffsets += offset;
          supplierReturnOffsetCount += 1;
        } else {
          historicalSupplierReturnOffsets += offset;
          historicalSupplierReturnOffsetCount += 1;
        }
      }
    }
    reversals += supplierReturnOffsets;
    reversalCount += supplierReturnOffsetCount;
    historicalReversals += historicalSupplierReturnOffsets;
    historicalReversalCount += historicalSupplierReturnOffsetCount;

    // Purchases are counted at their net invoice value. Supplier payments linked
    // to those purchases are excluded here to prevent counting the same purchase twice.
    const purchaseRows = Array.isArray(purchases) ? purchases : [];
    const purchaseById = new Map(purchaseRows.map(row => [Number(row.id), row]));
    const supplierDueById = new Map((Array.isArray(supplierDues) ? supplierDues : []).map(row => [Number(row.id), row]));
    let purchaseExpense = 0;
    for (const purchase of purchaseRows) {
      if (String(purchase?.status || '').toLowerCase() === 'cancelled' || purchase?.deletedAt) continue;
      const gross = Math.max(0, number(purchase?.totalAmount));
      const returned = Math.min(gross, Math.max(0, number(purchase?.returnedAmount)));
      purchaseExpense += Math.max(0, gross - returned);
    }
    let standaloneSupplierPayments = 0;
    const countedSupplierPayments = new Set();
    for (const tx of Array.isArray(transactions) ? transactions : []) {
      if (movementType(tx) !== 'صرف') continue;
      const category = String(tx?.category || '').trim();
      const sourceKind = String(tx?.sourceKind || tx?.source_kind || '').trim();
      const dueId = Number(tx?.supplierDueId ?? tx?.supplier_due_id ?? 0);
      const due = dueId > 0 ? supplierDueById.get(dueId) : null;
      const linkedPurchaseId = Number(tx?.purchaseId ?? tx?.purchase_id ?? due?.purchaseId ?? due?.purchase_id ?? 0);
      const supplierPayment = sourceKind === 'supplier-due-payment' || dueId > 0 ||
        hasPositiveId(tx?.supplierId ?? tx?.supplier_id) || /مورد/.test(category);
      if (!supplierPayment || (linkedPurchaseId > 0 && purchaseById.has(linkedPurchaseId))) continue;
      const uniqueKey = String(tx?.id ?? tx?.code ?? tx?.sourceId ?? (category + '|' + String(tx?.date || '') + '|' + String(number(tx?.amount))));
      if (countedSupplierPayments.has(uniqueKey)) continue;
      countedSupplierPayments.add(uniqueKey);
      const amount = Math.max(0, number(tx?.amount));
      const reversed = Math.min(amount, Math.max(0, number(tx?.reversedAmount)));
      standaloneSupplierPayments += Math.max(0, amount - reversed);
    }
    purchaseExpense = roundMoney(purchaseExpense);
    standaloneSupplierPayments = roundMoney(standaloneSupplierPayments);
    const actualExpenseAndPurchases = roundMoney(operatingOutflow + purchaseExpense + standaloneSupplierPayments);

    income = roundMoney(income);
    cashOutflow = roundMoney(cashOutflow);
    supplierReturnOffsets = roundMoney(supplierReturnOffsets);
    historicalSupplierReturnOffsets = roundMoney(historicalSupplierReturnOffsets);
    operatingOutflow = roundMoney(operatingOutflow);
    reversals = roundMoney(reversals);
    historicalReversals = roundMoney(historicalReversals);
    cashBalance = roundMoney(cashBalance);
    bankBalance = roundMoney(bankBalance);
    const netMovement = roundMoney(income - cashOutflow);
    return Object.freeze({
      income, cashOutflow, operatingOutflow, purchaseExpense, standaloneSupplierPayments, actualExpenseAndPurchases, reversals, reversalCount,
      historicalReversals, historicalReversalCount,
      supplierReturnOffsets, supplierReturnOffsetCount,
      historicalSupplierReturnOffsets, historicalSupplierReturnOffsetCount,
      reversalMetricsCutoverDate: REVERSAL_METRICS_CUTOVER_DATE,
      receiptCount, paymentCount, transactionCount: receiptCount + paymentCount,
      netMovement, safeBalance: netMovement, cashBalance, bankBalance
    });
  }

  function calculateInstallments(installments = []) {
    let totalDue = 0;
    let collected = 0;
    let remaining = 0;
    let remainingCount = 0;
    let fullyPaidCount = 0;
    for (const item of Array.isArray(installments) ? installments : []) {
      const amount = Math.max(0, number(item?.amount));
      const status = String(item?.status || item?.paymentStatus || item?.payment_status || '').toLowerCase();
      const rawPaid = item?.paidAmount ?? item?.paid_amount;
      const paid = rawPaid == null
        ? (status === 'paid' || status === 'مسدد' ? amount : 0)
        : Math.min(amount, Math.max(0, number(rawPaid)));
      const balance = Math.max(0, amount - paid);
      totalDue += amount;
      collected += paid;
      remaining += balance;
      if (balance > 0.009) remainingCount += 1;
      else fullyPaidCount += 1;
    }
    return Object.freeze({
      totalDue: roundMoney(totalDue), collected: roundMoney(collected),
      remaining: roundMoney(remaining), remainingCount, fullyPaidCount
    });
  }

  function calculateSales(sales = [], now = new Date()) {
    const rows = Array.isArray(sales) ? sales : [];
    const year = String(now.getFullYear());
    const monthPrefix = `${year}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    let totalValue = 0;
    let monthCount = 0;
    let yearCount = 0;
    const activeMonths = new Set();
    const branchMap = new Map();
    for (const sale of rows) {
      const date = String(sale?.saleDate || '');
      const price = Math.max(0, number(sale?.salePrice));
      totalValue += price;
      if (date.startsWith(monthPrefix)) monthCount += 1;
      if (date.startsWith(year)) yearCount += 1;
      if (date.length >= 7) activeMonths.add(date.slice(0, 7));
      const branchName = String(sale?.branch || sale?.invoiceBranch || '').trim() || 'غير محدد';
      const current = branchMap.get(branchName) || { name: branchName, count: 0, value: 0 };
      current.count += 1;
      current.value += price;
      branchMap.set(branchName, current);
    }
    const branches = [...branchMap.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'ar'));
    const visibleMonths = Math.max(1, activeMonths.size);
    return Object.freeze({
      totalValue: roundMoney(totalValue), monthCount, yearCount,
      monthlyAverage: roundMoney(totalValue / visibleMonths),
      branchCount: branches.filter(item => item.name !== 'غير محدد').length,
      branchSalesCount: rows.length,
      branches: Object.freeze(branches.map(item => Object.freeze({ ...item, value: roundMoney(item.value) })))
    });
  }

  function calculateSupplierDues(dues = [], now = new Date()) {
    const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    let totalDue = 0;
    let dueThisMonth = 0;
    let openCount = 0;
    for (const item of Array.isArray(dues) ? dues : []) {
      const balance = roundMoney(Math.max(0, number(item?.totalAmount) - number(item?.paidAmount)));
      if (balance <= 0.009) continue;
      totalDue += balance;
      openCount += 1;
      if (String(item?.dueDate || '').startsWith(monthPrefix)) dueThisMonth += balance;
    }
    return Object.freeze({ totalDue: roundMoney(totalDue), dueThisMonth: roundMoney(dueThisMonth), openCount });
  }

  function calculateCustomerStats(customers = [], sales = [], installments = []) {
    const engine = global.BakryCustomerInstallmentStatus;
    if (!engine || typeof engine.summarizeCustomers !== 'function') return null;
    return engine.summarizeCustomers(customers, sales, installments);
  }

  // This adjustment is used by the profit-and-loss report only. Treasury cash
  // movements remain untouched and supplier purchase returns are not sales returns.
  function calculateCustomerReturnAdjustments(transactions = [], fromDate = '', toDate = '') {
    const entries = [];
    let amount = 0;
    for (const tx of Array.isArray(transactions) ? transactions : []) {
      if (movementType(tx) !== 'صرف') continue;
      const category = String(tx?.category || '').trim();
      const sourceKind = String(tx?.sourceKind || tx?.source_kind || '').trim();
      const isCustomerReturn = LEGACY_CUSTOMER_RETURN_CATEGORIES.has(category)
        || sourceKind === 'sale-initial-payment-reversal';
      if (!isCustomerReturn) continue;
      if (hasPositiveId(tx?.purchaseId) || hasPositiveId(tx?.supplierId)
          || hasPositiveId(tx?.supplierDueId) || /purchase|supplier/i.test(sourceKind)) continue;
      const dateKey = legacyTransactionDateKey(tx);
      if (!dateKey || (fromDate && dateKey < fromDate) || (toDate && dateKey > toDate)) continue;
      const gross = Math.max(0, number(tx?.amount));
      const alreadyReversed = Math.min(gross, Math.max(0, number(tx?.reversedAmount)));
      const net = Math.max(0, gross - alreadyReversed);
      if (!net) continue;
      amount += net;
      entries.push({ id: tx?.id ?? null, date: dateKey, category, amount: roundMoney(net) });
    }
    return Object.freeze({ amount: roundMoney(amount), count: entries.length, entries: Object.freeze(entries) });
  }

  global.BakryLiveMetrics = Object.freeze({
    REVERSAL_CATEGORIES,
    EXPENSE_CATEGORIES,
    isOperatingExpense,
    expenseDisplayCategory,
    roundMoney,
    formatMoney,
    formatCount,
    calculateTreasury,
    calculateCustomerReturnAdjustments,
    analyzeLegacyReturnCutover,
    calculateInstallments,
    calculateSales,
    calculateSupplierDues,
    calculateCustomerStats
  });

  const App = global.App;
  if (!App || global.__BAKRY_LIVE_METRICS_BOUND__) return;
  global.__BAKRY_LIVE_METRICS_BOUND__ = true;

  function readStore(name, force = false) {
    if (App.PageData?.get) return App.PageData.get(name, force ? { force: true } : {});
    return MotoDB.getAll(name);
  }
  function setText(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  }
  function dashboardActive() {
    return Boolean(document.getElementById('dashboard-page')?.classList.contains('active'));
  }
  function accountingActive() {
    return Boolean(document.getElementById('accounting-page')?.classList.contains('active'));
  }

  let dashboardSequence = 0;
  let dashboardTimer = null;
  let accountingTimer = null;
  let pendingDashboardStores = new Set();
  let pendingAccountingStores = new Set();

  async function refreshDashboardMetrics(requestedStores = null, force = false) {
    if (!dashboardActive()) return false;
    const all = !requestedStores || requestedStores.size === 0 || requestedStores.has('*');
    const stores = requestedStores || new Set(['sales', 'installments', 'transactions', 'supplier_dues', 'customers']);
    const refreshSales = all || stores.has('sales') || stores.has('branches');
    const refreshInstallments = all || stores.has('installments');
    const refreshTreasury = all || stores.has('transactions');
    const refreshSuppliers = all || stores.has('supplier_dues') || stores.has('purchases');
    const refreshCustomers = all || stores.has('customers') || stores.has('sales') || stores.has('installments');
    const sequence = ++dashboardSequence;
    const requests = [];
    const keys = [];
    if (refreshSales) { keys.push('sales'); requests.push(readStore('sales', force)); }
    if (refreshInstallments) { keys.push('installments'); requests.push(readStore('installments', force)); }
    if (refreshTreasury) { keys.push('transactions'); requests.push(readStore('transactions', force)); }
    if (refreshSuppliers) { keys.push('supplier_dues'); requests.push(readStore('supplier_dues', force)); }
    if (refreshCustomers) {
      for (const key of ['customers', 'sales', 'installments']) {
        if (!keys.includes(key)) { keys.push(key); requests.push(readStore(key, force)); }
      }
    }
    const values = await Promise.all(requests);
    if (sequence !== dashboardSequence || !dashboardActive()) return false;
    const data = Object.fromEntries(keys.map((key, index) => [key, values[index]]));
    const now = new Date();

    if (refreshSales && data.sales) {
      const sales = calculateSales(data.sales, now);
      setText('metric-sales-month-count', `${formatCount(sales.monthCount)} قطعة`);
      setText('metric-sales-year-count', `${formatCount(sales.yearCount)} قطعة`);
      setText('metric-sales-total-value', formatMoney(sales.totalValue));
      setText('metric-sales-monthly-avg', formatMoney(sales.monthlyAverage));
      setText('metric-sales-branches', `${formatCount(sales.branchCount)} فرع`);
      const details = sales.branches.slice(0, 4).map(item => `${item.name}: ${formatMoney(item.value)} (${formatCount(item.count)} عملية)`).join(' • ');
      const detailNode = document.getElementById('metric-sales-branches-detail');
      if (detailNode) {
        detailNode.textContent = details || 'لا توجد مبيعات مسجلة حسب الفرع';
        detailNode.title = sales.branches.map(item => `${item.name}: ${formatMoney(item.value)} — ${formatCount(item.count)} عملية`).join('\n');
      }
    }

    if (refreshInstallments && data.installments) {
      const metrics = calculateInstallments(data.installments);
      setText('metric-inst-total-due', formatMoney(metrics.totalDue));
      setText('metric-inst-collected', formatMoney(metrics.collected));
      setText('metric-inst-remaining', formatMoney(metrics.remaining));
    }

    if (refreshTreasury && data.transactions) {
      const metrics = calculateTreasury(data.transactions);
      setText('metric-treasury-balance', formatMoney(metrics.safeBalance));
      setText('metric-treasury-cash', formatMoney(metrics.cashBalance));
      setText('metric-treasury-bank', formatMoney(metrics.bankBalance));
    }

    if (refreshSuppliers && data.supplier_dues) {
      const metrics = calculateSupplierDues(data.supplier_dues, now);
      setText('metric-suppliers-total-due', formatMoney(metrics.totalDue));
      setText('metric-suppliers-due-month', formatMoney(metrics.dueThisMonth));
    }

    if (refreshCustomers && data.customers && data.sales && data.installments) {
      const stats = calculateCustomerStats(data.customers, data.sales, data.installments);
      if (stats) {
        setText('dashboard-customer-total', formatCount(stats.totalCustomers));
        setText('dashboard-customer-remaining', formatCount(stats.customersWithRemaining));
        setText('dashboard-customer-paid', formatCount(stats.customersFullyPaid));
        setText('dashboard-customer-cash-only', formatCount(stats.customersCashOnly));
        const status = document.getElementById('dashboard-customer-stats-status');
        if (status) {
          const gap = stats.customersUnclassified;
          const formatLink = (reason, count) => `<button type="button" class="hf9-dashboard-status-link" onclick="App.HF9Features.openUnclassified('${reason}')">${formatCount(count)}</button>`;
          const gapText = gap
            ? ` — غير مصنف: ${formatLink('all', gap)} (بدون مبيعات: ${formatLink('no-sales', stats.customersWithoutSales)}، عقود تحتاج مراجعة: ${formatLink('unresolved-installment-contract', stats.customersWithUnresolvedInstallments)}، اختلاف تطابق الرصيد: ${formatLink('balance-mismatch', stats.customersWithBalanceMismatch)}، نوع بيع غير معروف: ${formatLink('unknown-sale-type', stats.customersWithUnknownSaleType)})`
            : ' — كل العملاء مصنفون دون تداخل';
          const integrityText = stats.classificationIsDisjoint && stats.classificationDifference === 0
            ? ' — إجمالي التصنيفات مطابق للإجمالي'
            : ` — يلزم مراجعة المطابقة (فرق ${formatCount(stats.classificationDifference)})`;
          status.innerHTML = `إحصائيات مباشرة من SQLite${gapText}${integrityText}`;
          status.title = `مبيعات يتيمة غير مرتبطة بعميل: ${stats.orphanSalesCount}`;
        }
      }
    }
    return true;
  }

  async function refreshAccountingMetrics(stores = new Set(['transactions'])) {
    if (!accountingActive()) return;
    const transactionRelated = !stores.size || stores.has('*') || stores.has('transactions') || stores.has('purchases');
    const supplierRelated = !stores.size || stores.has('*') || stores.has('supplier_dues') || stores.has('suppliers');
    if (transactionRelated) await App.Accounting?.updateSafeMetrics?.();
    if (supplierRelated && App.Accounting?.activeSubTab === 'supplier-dues') {
      await App.Accounting.renderSupplierDues?.();
    }
    if (transactionRelated && App.Accounting?.activeSubTab === 'transactions') {
      await App.Accounting.renderTransactions?.(true);
    }
    if ((transactionRelated || supplierRelated) && App.Accounting?.activeSubTab === 'treasury-audit') {
      await App.TreasuryReconciliation?.render?.();
    }
  }

  function queueDashboardRefresh(stores) {
    for (const store of stores) pendingDashboardStores.add(store);
    if (dashboardTimer) clearTimeout(dashboardTimer);
    dashboardTimer = setTimeout(() => {
      dashboardTimer = null;
      const queued = pendingDashboardStores;
      pendingDashboardStores = new Set();
      refreshDashboardMetrics(queued).catch(error => console.warn('Live dashboard metrics update failed:', error));
    }, 90);
  }
  function queueAccountingRefresh(stores) {
    for (const store of stores) pendingAccountingStores.add(store);
    if (accountingTimer) clearTimeout(accountingTimer);
    accountingTimer = setTimeout(() => {
      accountingTimer = null;
      const queued = pendingAccountingStores;
      pendingAccountingStores = new Set();
      refreshAccountingMetrics(queued).catch(error => console.warn('Live accounting metrics update failed:', error));
    }, 110);
  }

  if (App.Dashboard) {
    // Initial page render already owns a consistent SQLite snapshot and updates
    // its metrics from that snapshot in dashboard.js. Avoid a duplicate read.
    // This entry point is for explicit/manual refresh only; normal updates are event-driven.
    App.Dashboard.refreshLiveMetrics = (options = {}) => refreshDashboardMetrics(null, options.force === true);
  }

  global.addEventListener('bakry:sqlite-change', event => {
    const reported = Array.isArray(event?.detail?.stores) ? event.detail.stores.map(String) : [];
    const stores = reported.length ? new Set(reported) : new Set(['*']);
    const dashboardStores = ['sales', 'installments', 'transactions', 'supplier_dues', 'purchases', 'customers', 'branches'];
    if ([...stores].some(store => store === '*' || dashboardStores.includes(store)) && dashboardActive()) {
      queueDashboardRefresh(stores);
    }
    const accountingStores = ['transactions', 'purchases', 'supplier_dues', 'suppliers'];
    if ([...stores].some(store => store === '*' || accountingStores.includes(store)) && accountingActive()) {
      queueAccountingRefresh(stores);
    }
  });

  global.BakryLiveMetricsController = Object.freeze({ refreshDashboardMetrics, refreshAccountingMetrics });
})(window);
