/* Bakry ERP collection ledger utilities — pure, read-only helpers. */
(function attachCollectionLedger(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BakryCollectionLedgerUtils = api;
})(typeof globalThis === 'object' ? globalThis : this, function createCollectionLedgerUtils() {
  'use strict';
  const RECEIPT_CATEGORY = 'قسط شهري';
  const RECEIPT_CATEGORIES = new Set(['مبيعات كاش', 'مقدم قسط', RECEIPT_CATEGORY]);
  const REVERSAL_CATEGORIES = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة']);
  function safeId(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  function receiptInstallmentId(tx) {
    if (!tx || typeof tx !== 'object') return null;
    // Explicit installment fields always outrank the legacy refId alias.
    return safeId(tx.installmentId) || safeId(tx.installment_id)
      || safeId(tx.refId) || safeId(tx.ref_id) || null;
  }
  function isActiveInstallmentReceipt(tx) {
    return Boolean(tx) && String(tx.type || tx.transactionType || '') === 'قبض'
      && String(tx.category || '') === RECEIPT_CATEGORY && !tx.reversedAt && !tx.reversedByTransactionId;
  }
  function describedInstallmentNumber(tx) {
    const direct = safeId(tx?.installmentNumber);
    if (direct) return direct;
    const match = String(tx?.description || '').match(/القسط\s*(?:رقم)?\s*\(?\s*(\d+)\s*\)?/u);
    return match ? safeId(match[1]) : null;
  }
  function buildInstallmentReceiptIndex(transactions, installments, sales) {
    const byId = new Map(), bySaleNumber = new Map();
    for (const inst of Array.isArray(installments) ? installments : []) {
      const id = safeId(inst?.id), saleId = safeId(inst?.saleId ?? inst?.sale_id), number = safeId(inst?.installmentNumber);
      if (id) byId.set(id, inst);
      if (saleId && number) bySaleNumber.set(saleId + ':' + number, inst);
    }
    const saleIds = new Set((Array.isArray(sales) ? sales : []).map(s => safeId(s?.id)).filter(Boolean));
    const result = new Map();
    for (const tx of Array.isArray(transactions) ? transactions : []) {
      if (!isActiveInstallmentReceipt(tx)) continue;
      let inst = null;
      const explicit = safeId(tx.installmentId) || safeId(tx.installment_id);
      if (explicit) inst = byId.get(explicit) || null;
      const ref = safeId(tx.refId) || safeId(tx.ref_id);
      if (!inst && ref && byId.has(ref)) {
        const candidate = byId.get(ref), saleRef = safeId(tx.saleId ?? tx.sale_id);
        const referencedSaleId = safeId(candidate.saleId ?? candidate.sale_id);
        // refId historically meant either sale ID or installment ID. Do not guess
        // when it collides with a real sale ID and the transaction has no saleId.
        if ((saleRef && saleRef === referencedSaleId) || (!saleRef && !saleIds.has(ref))) inst = candidate;
      }
      if (!inst) {
        const saleRef = safeId(tx.saleId ?? tx.sale_id ?? tx.refId ?? tx.ref_id);
        const number = describedInstallmentNumber(tx);
        if (saleRef && saleIds.has(saleRef) && number) inst = bySaleNumber.get(saleRef + ':' + number) || null;
      }
      const id = safeId(inst?.id);
      if (!id) continue;
      if (!result.has(id)) result.set(id, []);
      result.get(id).push(tx);
    }
    return result;
  }
  function buildMonthlyCollectionSummary(transactions, month) {
    const selected = String(month || '').trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selected))
      return { month: selected, receiptAmount: 0, reversalAmount: 0, netAmount: 0, count: 0, entries: [] };
    const seen = new Set(), entries = [];
    let receipts = 0, reversals = 0;
    for (const tx of Array.isArray(transactions) ? transactions : []) {
      if (!tx || tx.reversedAt || tx.reversedByTransactionId) continue;
      const source = String(tx.sourceKind || tx.source_kind || '');
      if (source === 'invoice_return_history' || source === 'invoice-return-history') continue;
      const category = String(tx.category || ''), type = String(tx.type || tx.transactionType || '');
      const isReceipt = RECEIPT_CATEGORIES.has(category) && type === 'قبض';
      const isReversal = REVERSAL_CATEGORIES.has(category) && type === 'صرف';
      if (!isReceipt && !isReversal) continue;
      const amount = Number(tx.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const date = String(tx.date || tx.occurredAt || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.slice(0, 7) !== selected) continue;
      const identity = tx.id !== undefined && tx.id !== null ? 'id:' + String(tx.id) : (tx.code ? 'code:' + String(tx.code) : '');
      if (identity && seen.has(identity)) continue;
      if (identity) seen.add(identity);
      const cents = Math.round(amount * 100);
      if (isReceipt) receipts += cents;
      if (isReversal) reversals += cents;
      entries.push(Object.freeze({ transaction: tx, date, category, direction: isReceipt ? 'receipt' : 'reversal',
        amount: cents / 100, signedAmount: (isReceipt ? cents : -cents) / 100 }));
    }
    entries.sort((a, b) => b.date.localeCompare(a.date) || Number(b.transaction?.id || 0) - Number(a.transaction?.id || 0));
    return Object.freeze({ month: selected, receiptAmount: receipts / 100, reversalAmount: reversals / 100,
      netAmount: (receipts - reversals) / 100, count: entries.length, entries: Object.freeze(entries) });
  }
  return Object.freeze({ receiptInstallmentId, isActiveInstallmentReceipt, buildInstallmentReceiptIndex, buildMonthlyCollectionSummary });
});
