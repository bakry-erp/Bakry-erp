import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ledger = require(resolve(root, 'js/core/collection-ledger-utils.js'));

test('receipt ID normalizes all supported installment reference aliases', () => {
  assert.equal(ledger.receiptInstallmentId({ installmentId: 71, refId: 999 }), 71);
  assert.equal(ledger.receiptInstallmentId({ refId: 72 }), null, 'refId alone is ambiguous without invoice context');
  assert.equal(ledger.receiptInstallmentId({ installment_id: 73 }), 73);
  assert.equal(ledger.receiptInstallmentId({ installment_id: 73, refId: 999 }), 73);
  assert.equal(ledger.receiptInstallmentId(null), null);
  assert.equal(ledger.receiptInstallmentId({ refId: 'not-an-id' }), null);
});

test('installment receipt index safely resolves IDs and legacy sale references', () => {
  const installments = [
    { id: 7101, saleId: 7001, installmentNumber: 1 },
    { id: 7102, saleId: 7001, installmentNumber: 2 },
    { id: 7201, saleId: 7002, installmentNumber: 1 }
  ];
  const sales = [{ id: 7001 }, { id: 7002 }];
  const transactions = [
    { id: 1, type: 'قبض', category: 'قسط شهري', amount: 100, installmentId: 7101, refId: 7001 },
    { id: 2, type: 'قبض', category: 'قسط شهري', amount: 150, installment_id: 7102 },
    { id: 3, type: 'قبض', category: 'قسط شهري', amount: 120, refId: 7201 },
    { id: 4, type: 'قبض', category: 'قسط شهري', amount: 90, saleId: 7001, refId: 7001, description: 'تحصيل القسط رقم (2)' },
    { id: 5, type: 'قبض', category: 'قسط شهري', amount: 900, saleId: 7001, refId: 7001, description: 'القسط رقم (9)' },
    { id: 6, type: 'قبض', category: 'قسط شهري', amount: 80, installmentId: 7101, reversedAt: '2026-12-01' },
    { id: 7, type: 'صرف', category: 'عكس تحصيل قسط', amount: 30, installmentId: 7101 },
    { id: 8, type: 'قبض', category: 'قسط شهري', amount: 75, installment_id: 7101, refId: 7001 },
    { id: 9, type: 'قبض', category: 'قسط شهري', amount: 55, refId: 7001 }
  ];
  const indexed = ledger.buildInstallmentReceiptIndex(transactions, installments, sales);
  assert.deepEqual(indexed.get(7101).map(row => row.id), [1, 8]);
  assert.deepEqual(indexed.get(7102).map(row => row.id), [2, 4]);
  assert.deepEqual(indexed.get(7201).map(row => row.id), [3]);
  assert.equal(indexed.has(7103), false);
});

test('monthly summary adds client receipts and subtracts verified reversals only', () => {
  const transactions = [
    { id: 1, type: 'قبض', category: 'مبيعات كاش', amount: 500, date: '2026-12-02 10:00' },
    { id: 2, type: 'قبض', category: 'مقدم قسط', amount: 300, date: '2026-12-03' },
    { id: 3, type: 'قبض', category: 'قسط شهري', amount: 200.25, date: '2026-12-04' },
    { id: 4, type: 'صرف', category: 'عكس تحصيل قسط', amount: 50.25, date: '2026-12-05' },
    { id: 5, type: 'صرف', category: 'مرتجع فاتورة', amount: 100, date: '2026-12-06' },
    { id: 6, type: 'قبض', category: 'قسط شهري', amount: 999, date: '2026-12-07', reversedAt: '2026-12-08' },
    { id: 7, type: 'قبض', category: 'قسط شهري', amount: 700, date: '2026-11-30' },
    { id: 8, type: 'صرف', category: 'مرتجع مشتريات', amount: 600, date: '2026-12-08' },
    { id: 9, type: 'قبض', category: 'قسط شهري', amount: 400, date: '2026-12-09', sourceKind: 'invoice_return_history' },
    { id: 10, type: 'قبض', category: 'قسط شهري', amount: -1, date: '2026-12-10' },
    { id: 11, type: 'قبض', category: 'إيرادات أخرى', amount: 90, date: '2026-12-10' },
    { id: 12, type: 'صرف', category: 'استرداد عميل', amount: 25, date: '2026-12-11' }
  ];
  const before = structuredClone(transactions);
  const summary = ledger.buildMonthlyCollectionSummary(transactions, '2026-12');
  assert.equal(summary.receiptAmount, 1000.25);
  assert.equal(summary.reversalAmount, 175.25);
  assert.equal(summary.netAmount, 825);
  assert.equal(summary.count, 6);
  assert.deepEqual(transactions, before, 'report calculation must never mutate transaction data');
});

test('invalid period and malformed movements produce an empty safe report', () => {
  assert.deepEqual(ledger.buildMonthlyCollectionSummary([], '2026-13'), {
    month: '2026-13', receiptAmount: 0, reversalAmount: 0, netAmount: 0, count: 0, entries: []
  });
  const result = ledger.buildMonthlyCollectionSummary([
    { type: 'قبض', category: 'قسط شهري', amount: 'invalid', date: '2026-12-01' },
    { type: 'صرف', category: 'مرتجع مشتريات', amount: 200, date: '2026-12-01' },
    { type: 'قبض', category: 'مقدم قسط', amount: 30, date: 'invalid-date' }
  ], '2026-12');
  assert.equal(result.count, 0);
  assert.equal(result.netAmount, 0);
});
