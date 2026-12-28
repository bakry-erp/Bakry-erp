import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

function loadBrowserScript(path) {
  const window = { addEventListener() {}, removeEventListener() {}, App: {} };
  const document = { addEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, visibilityState: 'visible' };
  const context = { window, App: window.App, document, console, Date, Math, Number, String, Object, Array, Map, Set, JSON, Intl, Promise, RegExp, parseInt };
  vm.createContext(context);
  vm.runInContext(read(path), context, { filename: path });
  return window;
}

test('dashboard completion metric counts a customer with one completed and one open contract once', () => {
  const window = loadBrowserScript('js/data/customer-installment-status.js');
  const classifier = window.BakryCustomerInstallmentStatus;
  const customers = [{ id: 1, name: 'عميل اختبار' }];
  const sales = [
    { id: 11, customerId: 1, type: 'installment', salePrice: 1000, downpayment: 0, remainingAmount: 0 },
    { id: 12, customerId: 1, type: 'installment', salePrice: 1000, downpayment: 0, remainingAmount: 500 }
  ];
  const installments = [
    { id: 111, saleId: 11, amount: 1000, paidAmount: 1000, status: 'paid' },
    { id: 121, saleId: 12, amount: 1000, paidAmount: 500, status: 'partial' }
  ];
  const result = classifier.summarizeCustomers(customers, sales, installments);
  assert.equal(result.customersWithCompletedContracts, 1);
  assert.deepEqual(Array.from(result.customersWithCompletedContractsIds), [1]);
  assert.equal(result.customersFullyPaid, 0);
});

test('treasury expense metric includes net purchases and independent supplier payments without double counting invoice payments', () => {
  const window = loadBrowserScript('js/modules/live-metrics.js');
  const calculate = window.BakryLiveMetrics.calculateTreasury;
  const transactions = [
    { id: 1, type: 'صرف', category: 'شراء بضاعة', sourceKind: 'supplier-due-payment', purchaseId: 10, supplierDueId: 100, amount: 500, date: '2026-12-01' },
    { id: 2, type: 'صرف', category: 'سداد مورد', sourceKind: 'supplier-due-payment', supplierDueId: 101, amount: 200, date: '2026-12-02' },
    { id: 2, type: 'صرف', category: 'سداد مورد', sourceKind: 'supplier-due-payment', supplierDueId: 101, amount: 200, date: '2026-12-02' },
    { id: 3, type: 'صرف', category: 'مصروفات تشغيلية', sourceKind: 'expense', amount: 50, date: '2026-12-03' }
  ];
  const purchases = [{ id: 10, totalAmount: 1000, returnedAmount: 100 }];
  const supplierDues = [{ id: 100, purchaseId: 10 }, { id: 101, purchaseId: null }];
  const result = calculate(transactions, purchases, supplierDues);
  assert.equal(result.purchaseExpense, 900);
  assert.equal(result.standaloneSupplierPayments, 200);
  assert.equal(result.operatingOutflow, 50);
  assert.equal(result.actualExpenseAndPurchases, 1150);
});

test('a single on-time guarantor contract does not automatically produce a high risk level', () => {
  const source = read('js/modules/hf9-features.js');
  const start = source.indexOf('  function calculateGuarantorRisk(input={}) {');
  const end = source.indexOf('  window.BakryGuarantorRiskMath', start);
  assert.ok(start >= 0 && end > start, 'risk scoring helper must exist');
  const context = { Math, Number };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end) + '\nthis.calculate = calculateGuarantorRisk;', context);
  const result = context.calculate({ debt: 1000, limit: 1500, overdueBalance: 0, contractCount: 1, totalInstallmentAmount: 1000, paidAmount: 0 });
  assert.equal(result.level, 'متوسط');
  assert.ok(result.score < 50);
  const paid = context.calculate({ debt: 0, limit: 1500, overdueBalance: 0, contractCount: 1, totalInstallmentAmount: 1000, paidAmount: 1000 });
  assert.equal(paid.level, 'منخفض');
});

test('full invoice return and cancellation no longer require automatic backup snapshots', () => {
  const source = read('js/data/moto-db-records.js');
  const returnStart = source.indexOf('async returnSaleInvoice');
  const cancelStart = source.indexOf('async cancelSaleInvoiceCompletely');
  const returnEnd = source.indexOf('async cancelSaleInvoiceCompletely', returnStart);
  const cancelEnd = source.indexOf('_cancelSaleInvoiceCompletelyUnlocked', cancelStart);
  assert.ok(returnStart >= 0 && returnEnd > returnStart && cancelEnd > cancelStart);
  assert.doesNotMatch(source.slice(returnStart, returnEnd), /createLocalBackupSnapshot/);
  assert.doesNotMatch(source.slice(cancelStart, cancelEnd), /createLocalBackupSnapshot/);
});

test('completed-installment page keeps ten customers per page and separates single/multiple contracts', () => {
  const source = read('js/modules/fully-paid-customers.js');
  const html = read('index.html');
  assert.match(source, /pageSize:10/);
  assert.match(source, /switchTab\(tab\)/);
  assert.match(html, /fully-paid-tab-single/);
  assert.match(html, /fully-paid-tab-multiple/);
  assert.match(html, /colspan="11"/);
});
