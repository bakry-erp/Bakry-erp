import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

function loadHf9() {
  const App = { Security: { decrypt: value => value || '' } };
  const document = { readyState: 'complete', addEventListener() {}, getElementById() { return null; }, querySelectorAll() { return []; } };
  const window = { App, addEventListener() {}, BakryDateFields: { formatDate: value => value || '—' } };
  const context = { window, document, App, console, Date, Map, Set, Number, String, Math, Object, Promise, Intl, alert() {}, confirm() { return true; }, setTimeout, clearTimeout };
  vm.runInNewContext(read('js/modules/hf9-features.js'), context, { filename: 'js/modules/hf9-features.js' });
  return App.HF9Features;
}

test('HF62 customer statement calculates all contracts and splits due/future balances', () => {
  const api = loadHf9();
  const result = api.getCustomerStatementData({ sales: [
    { id: 11, customerId: 7, type: 'installment', invoiceNo: 'I-11', saleDate: '2026-09-01', salePrice: 10000, downpayment: 2000, remainingAmount: 3000, g1_name: 'ضامن قديم', g1_phone: '0101' },
    { id: 12, customerId: 7, type: 'cash', invoiceNo: 'C-12', saleDate: '2026-10-01', salePrice: 5000, remainingAmount: 0 }
  ] }, {
    installments: [
      { id: 101, saleId: 11, installmentNumber: 1, amount: 1000, paidAmount: 1000, dueDate: '2026-10-01', status: 'paid' },
      { id: 102, saleId: 11, installmentNumber: 2, amount: 2000, paidAmount: 500, dueDate: '2026-12-01', status: 'partial' },
      { id: 103, saleId: 11, installmentNumber: 3, amount: 1000, paidAmount: 0, dueDate: '2099-01-01', status: 'pending' }
    ],
    transactions: [
      { id: 1, saleId: 11, type: 'قبض', category: 'مقدم قسط', amount: 2000, date: '2026-09-01' },
      { id: 2, saleId: 11, installmentId: 101, refId: 101, type: 'قبض', category: 'قسط شهري', amount: 1000, date: '2026-10-01' },
      { id: 3, saleId: 11, installmentId: 102, refId: 102, type: 'قبض', category: 'قسط شهري', amount: 500, date: '2026-12-01' },
      { id: 4, returnSaleId: 11, returnToken: 'return-11', type: 'صرف', category: 'مرتجع فاتورة', amount: 500, date: '2026-12-10', sourceKind: 'invoice_return' },
      { id: 5, returnToken: 'return-11', type: 'قبض', category: 'مقدم قسط', amount: 2000, sourceKind: 'invoice_return_history' },
      { id: 6, saleId: 12, refId: 12, type: 'قبض', category: 'مبيعات كاش', amount: 5000, sourceKind: 'sale-initial-payment' }
    ],
    saleGuarantors: [{ sale_id: 11, guarantor_id: 91, relation: 'أخ' }],
    guarantors: [{ id: 91, name: 'أحمد الضامن', phone: '0102', nid: '123' }]
  });
  assert.equal(result.contracts.length, 2);
  const installmentContract = result.contracts.find(row => row.saleId === 11);
  const cashContract = result.contracts.find(row => row.saleId === 12);
  assert.equal(installmentContract.paidInstallments, 1500);
  assert.equal(installmentContract.remaining, 2500);
  assert.equal(installmentContract.dueNow, 1500);
  assert.equal(installmentContract.futureRemaining, 1000);
  assert.equal(installmentContract.payments.length, 5, 'return receipt history must join only through its verified return token');
  assert.equal(installmentContract.returnTransactions.length, 1, 'only the active return voucher is counted as a return');
  assert.equal(installmentContract.historicalTransactions.length, 1, 'archived original receipt is shown as history, not counted again');
  assert.equal(installmentContract.receiptTransactions.reduce((sum, tx) => sum + Number(tx.amount || 0), 0), 3500, 'archived receipt history is excluded from active receipts');
  assert.equal(result.totals.returns, 500);
  assert.equal(installmentContract.guarantors.length, 2, 'modern linked and legacy guarantors are both retained');
  assert.equal(cashContract.cashCollected, 5000);
  assert.equal(result.totals.contractValue, 15000);
  assert.equal(result.totals.downpayment, 2000);
  assert.equal(result.totals.paidInstallments, 1500);
  assert.equal(result.totals.cashCollected, 5000);
  assert.equal(result.totals.paidTotal, 8500);
  assert.equal(result.totals.remaining, 2500);
  assert.equal(result.totals.dueNow, 1500);
  assert.equal(result.totals.futureRemaining, 1000);
});

test('HF62 search clear and hide keep the cached customer directory intact', () => {
  const source = read('js/modules/hf9-features.js');
  assert.match(source, /function collapseCustomerCreditProfile\(\)[\s\S]*host\.classList\.add\('is-collapsing'\)/);
  assert.match(source, /function filterCreditCustomers\(\)[\s\S]*if\(!String\(query\)\.trim\(\)\)collapseCustomerCreditProfile\(\)/);
  assert.match(source, /function hideCustomerCredit\(\)[\s\S]*collapseCustomerCreditProfile\(\)[\s\S]*renderCreditCustomerOptions\(''\)/);
  assert.doesNotMatch(source, /window\.__hf9CreditCustomers\s*=\s*null/);
  assert.match(source, /host\.classList\.add\('is-opening'\)[\s\S]*requestAnimationFrame/);
  assert.match(read('css/hf9-customer-statement.css'), /#hf9-credit-profile\.is-opening/);
  assert.match(read('css/hf9-customer-statement.css'), /\.hf9-credit-tabs-nav button\.is-active/);
});

test('HF67 comprehensive statement prints the account summary and contract tables without movement sections', () => {
  const source = read('js/modules/hf9-features.js');
  const dataStart = source.indexOf('function customerStatementData(profile, data)');
  const printStart = source.indexOf('function renderCustomerStatement(profile,data)');
  const dataEnd = source.indexOf('function renderCustomerStatement(profile,data)', dataStart);
  const printEnd = source.indexOf('async function getCreditPageData', printStart);
  assert.ok(dataStart >= 0 && dataEnd > dataStart && printEnd > printStart);
  const dataModel = source.slice(dataStart, dataEnd);
  const printable = source.slice(printStart, printEnd);
  for (const phrase of ['receiptTransactions', 'returnTransactions', 'reversalTransactions', 'historicalTransactions']) {
    assert.ok(dataModel.includes(phrase), `internal account data missing: ${phrase}`);
  }
  for (const phrase of ['كشف الحساب الشامل للعميل', 'إجمالي العقود', 'المقدم المسجل', 'الأقساط المسددة', 'المستحق حتى اليوم', 'الأقساط القادمة', 'الضامن المرتبط بهذا العقد']) {
    assert.ok(printable.includes(phrase), `missing printed statement detail: ${phrase}`);
  }
  assert.match(printable, /hf9-statement-summary-page/);
  assert.match(printable, /hf9-statement-contracts-page/);
  assert.match(printable, /const contractMarkup=statement\.contracts\.map/);
  assert.match(printable, /hf9-statement-signatures/);
  assert.match(printable, /const onScreenMovementSummary=\`<div class="hf9-statement-summary no-print">/);
  assert.match(printable, /const onScreenMovementNote=\`<div class="hf9-statement-note no-print">/);
  assert.match(printable, /const onScreenMovementLedger=\`<section class="hf9-statement-section no-print">/);
  assert.match(printable, /\$\{onScreenMovementSummary\}/);
  assert.match(printable, /\$\{onScreenMovementNote\}/);
  assert.match(printable, /\$\{onScreenMovementLedger\}/);
  const hiddenFromPrint = read('css/hf66-unified-print.css');
  assert.match(hiddenFromPrint, /\.no-print[\\s\\S]*?display:\s*none\s*!important/);
  assert.match(source, /printCustomerStatement\(\)[\s\S]*BakryPrintManager\?\.printElement/);
  const printCss = read('css/hf66-unified-print.css');
  assert.match(printCss, /hf9-statement-summary-page[\s\S]*page-break-after:always/);
  assert.match(printCss, /hf9-statement-signatures[\s\S]*break-inside:avoid/);
});
