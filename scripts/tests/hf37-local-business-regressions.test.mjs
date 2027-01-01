import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const root = process.cwd();
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('completed-contract classification includes a customer with a completed contract and another open contract', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(read('js/data/customer-installment-status.js'), sandbox);
  const classifier = sandbox.window.BakryCustomerInstallmentStatus;
  const result = classifier.summarizeCustomers(
    [{ id: 1 }],
    [
      { id: 10, customerId: 1, type: 'installment', salePrice: 1000, downpayment: 0, remainingAmount: 0 },
      { id: 11, customerId: 1, type: 'installment', salePrice: 1000, downpayment: 0, remainingAmount: 500 }
    ],
    [
      { id: 100, saleId: 10, amount: 1000, paidAmount: 1000, status: 'paid' },
      { id: 110, saleId: 11, amount: 1000, paidAmount: 500, status: 'partial' }
    ]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(result.customersWithCompletedContractsIds)), [1]);
  assert.equal(result.customersWithCompletedContracts, 1);
  assert.equal(result.customersFullyPaid, 0);
});

test('completed-contract page uses ten-row pagination and renders completed and outstanding contracts per customer', () => {
  const source = read('js/modules/fully-paid-customers.js');
  assert.match(source, /pageSize:\s*10/);
  assert.match(source, /MotoDB\.getSnapshot\(\['sales','installments','customers','units','products','transactions'\]\)/);
  assert.match(source, /stats\.customersWithCompletedContractsIds/);
  assert.match(source, /contractsByCustomer/);
  assert.match(source, /remainingAmount/);
  assert.match(source, /عقود غير مكتملة/);
});

test('purchases page is linked as an ordinary menu page', () => {
  const html = read('index.html');
  const link = html.match(/<a href="#purchases"[^>]*id="menu-purchases"[^>]*>/);
  assert.ok(link);
  assert.doesNotMatch(link[0], /\bhidden\b|display\s*:\s*none|aria-hidden="true"/);
  assert.match(html, /id="purchases-page" class="page"/);
});

test('guarantor risk view resets disclosures when leaving the route', () => {
  const feature = read('js/modules/hf9-features.js');
  const navigation = read('js/core/app-navigation.js');
  assert.match(feature, /function onLeaveGuarantorRisk\s*\(/);
  assert.match(feature, /querySelectorAll\('details\[open\]'\)/);
  assert.match(feature, /onLeaveGuarantorRisk/);
  assert.match(navigation, /previousActivePage\?\.id === 'guarantor-risk-page'.*onLeaveGuarantorRisk/);
});

test('license startup awaits local SQLite readiness and retries transient startup locks', () => {
  const source = read('js/modules/local-license.js');
  assert.match(source, /await window\.MotoDB\?\.ensureReady\?\.\(\)/);
  assert.match(source, /database is locked|SQLITE_BUSY/);
  assert.match(source, /لم يتم اعتبار الاشتراك منتهيًا أو غير مفعل/);
});

test('Bakry AI can retrieve customer data, contracts, guarantors and payments locally', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /async function queryLocalCustomerAnswer/);
  assert.match(source, /async function readLocalStore/);
  assert.match(source, /App\.PageData\?\.get\?\.\(name\)/);
  for (const store of ['customers','sales','installments','transactions','units','products']) {
    assert.ok(source.includes("readLocalStore('" + store + "')"), 'missing local store: ' + store);
  }
  assert.match(source, /sale\['g'\+n\+'_name'\]/);
  assert.match(source, /آخر الحركات المالية المرتبطة/);
  assert.match(source, /البيانات معروضة للقراءة فقط/);
});

test('monthly installment dues statement is additive, local, exportable and paged by ten', () => {
  const report = read('js/modules/reports.js');
  const html = read('index.html');
  assert.match(report, /async calculateMonthlyDuesReport\s*\(/);
  assert.match(report, /monthlyDuesPageSize:\s*10/);
  assert.match(report, /_buildInstallmentReceiptIndex\(data\.transactions/);
  for (const method of ['exportMonthlyDuesWord','exportMonthlyDuesExcel','exportMonthlyDuesPdf','printMonthlyDues']) {
    assert.ok(report.includes(method), 'missing report output: ' + method);
  }
  assert.match(html, /tab-rep-monthly-dues/);
  assert.match(html, /rep-monthly-dues-table-body/);
  assert.match(html, /rep-monthly-dues-rate/);
  assert.match(html, /rep-monthly-dues-filter/);
});

test('trial activation banner is shown only when the local license is genuinely missing', () => {
  const license = read('js/modules/local-license.js');
  const html = read('index.html');
  assert.match(license, /local && lastStatus\.state === 'missing' && !lastStatus\.active/);
  assert.match(license, /trialBanner\.classList\.toggle\('hidden', !trial\)/);
  assert.match(license, /local && !allowed && !trial/);
  for (const id of ['trial-mode-login-banner','trial-mode-banner']) assert.ok(html.includes('id="' + id + '"'));
  assert.match(html, /تفعيل النسخة الكاملة/);
  assert.match(html, /معرض البكري — النسخة التجريبية/);
  assert.match(html, /نسخة تجريبية محدودة للتقييم والدعاية لتفعيل النسخة الكاملة بدون قيود يرجى التواصل مع Hossam Hamaki/);
  assert.match(html, /local-license-device-code/);
  assert.doesNotMatch(html, /local-license-device-fingerprint/);
});

test('Bakry AI resolves guarantor records independently from client records', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /async function queryLocalGuarantorAnswer/);
  assert.match(source, /sale\['g'\+slot\+'_name'\]/);
  assert.match(source, /async function queryLocalProgramAnswer/);
  assert.match(source, /queryLocalGuarantorAnswer\(question\)/);
  assert.match(source, /async function queryLocalProgramEntityAnswer/);
});
test('Bakry AI can query supplier, stock, purchase and treasury records through SQLite snapshots', () => {
  const source = read('js/modules/bakry-ai.js');
  for (const store of ['suppliers','supplier_dues','purchases','purchase_items','units','products','transactions','branches']) {
    assert.ok(source.includes("readLocalStore('" + store + "')"), 'missing program data store: ' + store);
  }
  assert.match(source, /async function queryLocalProgramEntityAnswer\(question\)/);
  assert.match(source, /async function queryLocalProgramAnswer\(question\)/);
  assert.match(source, /const asksSupplier=/);
  assert.match(source, /const asksProduct=/);
  assert.match(source, /const asksPurchase=/);
  assert.match(source, /const asksTreasury=/);
  assert.match(source, /readOnly: true/);
  assert.doesNotMatch(source, /desktopRequest|\/api\/local-ai\//);
});

test('Bakry AI classifies detail and guarantor questions as local showroom data requests', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /تفاصيل\|بيانات\|معلومات\|ملف/);
  assert.match(source, /ضامن\|كفيل\|فرع\|فروع/);
  assert.match(source, /async function queryLocalGuarantorAnswer/);
});

test('treasury voucher deletion requires administrator password before any deletion path', () => {
  const source = read('js/modules/accounting.js');
  const start = source.indexOf('deleteTransaction: async function(id)');
  const end = source.indexOf('renderSupplierDues: async function()', start);
  const method = source.slice(start, end);
  assert.match(method, /window\.prompt\('تأكيد أمني: أدخل كلمة مرور المدير/);
  assert.match(method, /App\.Auth\?\.checkPasswordMatch\?\.\('admin', adminPassword\)/);
  const passwordAt = method.indexOf('adminPasswordValid');
  const lockAt = method.indexOf('MotoDB._withUserMutationLock(async () =>');
  const backupAt = method.indexOf('verifiedBackup.call(App.TreasuryReconciliation)');
  const deleteAt = method.indexOf("MotoDB._deleteUnlocked('transactions', id)");
  assert.ok(passwordAt >= 0 && lockAt > passwordAt && backupAt > lockAt && deleteAt > backupAt);
  assert.match(method, /_createVerifiedCleanupBackup/);
  assert.match(method, /hasLinkedRecord/);
});

test('Bakry AI recognises common Egyptian Arabic record lookup phrasing', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /جيبلي\|اعرض\|وريني/);
  assert.match(source, /اسم المورد\|اسم الضامن\|اسم الفرع/);
  assert.match(source, /اخر\|آخر\|احدث\|أحدث/);
  assert.match(source, /خزنة\|الخزنة/);
  assert.match(source, /بنك\|البنك/);
  assert.match(source, /const asksClosingBalance=/);
});

test('Bakry AI resolves named records and report-style phrasing without a leading verb', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /const namedRecord =/);
  assert.match(source, /\(\?:العميل\|عميل\|الضامن\|ضامن\|المورد\|مورد/);
  assert.match(source, /تقرير\|ملخص\|حساب/);
  assert.ok(source.indexOf('const detailedAnswer=needsData?await queryLocalProgramAnswer(question):null') < source.indexOf('const summary=needsData&&!detailedAnswer'));
});

test('monthly dues report defaults to current month on first open', () => {
  const report = read('js/modules/reports.js');
  assert.match(report, /const periodInput = document\.getElementById\('rep-monthly-dues-period'\)/);
  assert.match(report, /if \(!period\)[\s\S]{0,180}periodInput\.value = period/);
});

test('historical returns stay in treasury balance but are excluded from the reset reversal KPI', () => {
  const source = read('js/modules/live-metrics.js');
  assert.match(source, /REVERSAL_METRICS_CUTOVER_DATE = '2026-12-25'/);
  assert.match(source, /historicalReversals/);
  assert.match(source, /cashOutflow \+= amount/);
  assert.match(source, /historicalReversalCount/);
  assert.match(source, /reversalMetricsCutoverDate/);
  assert.match(source, /dateKey && dateKey >= REVERSAL_METRICS_CUTOVER_DATE/);
});

test('treasury reversal cutoff is behaviorally verified without double deduction', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const metrics = sandbox.window.BakryLiveMetrics.calculateTreasury([
    { id: 1, type: 'قبض', category: 'مبيعات كاش', amount: 500, date: '2026-12-24' },
    { id: 2, type: 'صرف', category: 'عكس تحصيل قسط', amount: 100, date: '2026-12-24' },
    { id: 3, type: 'صرف', category: 'مرتجع تحصيل', amount: 25, date: '25/12/2026' },
    { id: 4, type: 'صرف', category: 'مرتجع فاتورة', amount: 10, createdAt: '2026-12-26T09:00:00', date: '2026-04-01' }
  ]);
  assert.equal(metrics.reversals, 35);
  assert.equal(metrics.reversalCount, 2);
  assert.equal(metrics.historicalReversals, 100);
  assert.equal(metrics.historicalReversalCount, 1);
  assert.equal(metrics.cashOutflow, 135);
  assert.equal(metrics.safeBalance, 365);
  assert.equal(metrics.cashBalance, 365);
  assert.equal(metrics.reversalMetricsCutoverDate, '2026-12-25');
});

test('Bakry AI resolves guarantors from both the separate guarantor directory and invoice slots', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /readLocalStore\('guarantors'\)/);
  assert.match(source, /readLocalStore\('sale_guarantors'\)/);
  assert.match(source, /guarantorsById/);
  assert.match(source, /const addMatch\s*=/);
  assert.match(source, /match\.guarantor\?\.workplace/);
});

test('customer profile includes both legacy invoice guarantor fields and linked guarantor SQLite records', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /readLocalStore\('guarantors'\)/);
  assert.match(source, /readLocalStore\('sale_guarantors'\)/);
  assert.match(source, /const printedGuarantors = new Set/);
  assert.match(source, /const adminView = currentAiRole\(\)==='admin'/);
  assert.match(source, /الضامن .*المهنة/);
});

test('Bakry AI can query cases, outgoing register, payment promises and admin-only audit logs', () => {
  const source = read('js/modules/bakry-ai.js');
  for (const store of ['cases_records','outgoing_records','collection_notes','audit_logs']) {
    assert.ok(source.includes("readLocalStore('" + store + "')"), 'missing local store: ' + store);
  }
  assert.match(source, /const asksCases/);
  assert.match(source, /const asksOutgoing/);
  assert.match(source, /const asksPromises/);
  assert.match(source, /const asksAudit/);
  assert.match(source, /if\(!admin\)[\s\S]{0,100}سجل العمليات متاح للمدير فقط/);
});

test('AI routes case, outgoing, payment-promise and audit questions through local context intent', () => {
  const source = read('js/modules/bakry-ai.js');
  for (const phrase of ['قضية', 'قضايا', 'رقم صادر', 'وعد سداد', 'سجل العمليات']) {
    assert.ok(source.includes(phrase), 'missing local context intent phrase: ' + phrase);
  }
  assert.match(source, /const asksCases/);
  assert.match(source, /const asksOutgoing/);
  assert.match(source, /const asksPromises/);
  assert.match(source, /const asksAudit/);
});

test('Bakry AI never guesses when supplier, product or purchase matches are tied', () => {
  const sandbox = {
    window: {},
    App: {},
    document: { readyState: 'loading', addEventListener() {}, getElementById() { return null; } },
    MotoDB: {},
    document: { getElementById: () => null, readyState: 'loading', addEventListener: () => {} },
    sessionStorage: { getItem: () => '' },
    console
  };
  vm.runInNewContext(read('js/modules/bakry-ai.js'), sandbox);
  const resolve = sandbox.window.BakryAI.resolveEntityMatches;
  const ambiguous = resolve([
    { row: { id: 1 }, score: 4 },
    { row: { id: 2 }, score: 7 },
    { row: { id: 3 }, score: 7 },
    { row: { id: 4 }, score: 3 }
  ]);
  assert.equal(ambiguous.match, null);
  assert.deepEqual(
    JSON.parse(JSON.stringify(ambiguous.ambiguous.map(item => item.row.id))),
    [2, 3]
  );
  const unique = resolve([
    { row: { id: 1 }, score: 4 },
    { row: { id: 2 }, score: 9 },
    { row: { id: 3 }, score: 2 }
  ]);
  assert.equal(unique.match.row.id, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(unique.ambiguous)), []);
  assert.equal(resolve([{ row: { id: 1 }, score: 0 }]).match, null);
});

test('supplier cash purchase returns enter the reset return KPI as positive treasury receipts', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const metrics = sandbox.window.BakryLiveMetrics.calculateTreasury([
    { id: 21, type: 'قبض', category: 'مرتجع مشتريات', amount: 100, date: '2026-12-24' },
    { id: 22, type: 'قبض', category: 'مرتجع مشتريات', amount: 200, date: '25/12/2026' },
    { id: 23, type: 'قبض', category: 'مبيعات كاش', amount: 300, date: '2026-12-25' }
  ]);
  assert.equal(metrics.reversals, 200);
  assert.equal(metrics.reversalCount, 1);
  assert.equal(metrics.historicalReversals, 100);
  assert.equal(metrics.historicalReversalCount, 1);
  assert.equal(metrics.income, 600);
  assert.equal(metrics.cashOutflow, 0);
  assert.equal(metrics.cashBalance, 600);
  assert.equal(metrics.safeBalance, 600);
});

test('new Windows licenses carry signed device binding through the native API and SQLite gate', () => {
  const license = read('js/modules/local-license.js');
  const bridge = read('js/data/sqlite-desktop-runtime-bridge.js');
  const html = read('index.html');
  const api = read('desktop/backend/api.py');
  const native = read('desktop/backend/native_sqlite.py');
  const issuer = read('tools/issue-local-license.mjs');
  assert.match(license, /payload\.deviceFingerprint/);
  assert.match(license, /getCurrentDeviceFingerprint/);
  assert.match(bridge, /api\/local-sqlite\/device-identity/);
  assert.match(html, /local-license-device-code/);
  assert.ok(html.includes('App.LocalLicense.copyDeviceCode()'));
  assert.doesNotMatch(html, /local-license-device-fingerprint/);
  assert.ok(license.includes('BKRYREQ1.'));
  assert.match(license, /deviceFingerprint:\s*fingerprint/);
  assert.match(api, /get_device_fingerprint/);
  assert.match(native, /_assert_license_device_binding/);
  assert.match(issuer, /device-fingerprint/);
  assert.match(issuer, /deviceFingerprint/);
});

test('single installment voucher reversal updates only that receipt and commits the ledger atomically', () => {
  const installments = read('js/modules/installments.js');
  const accounting = read('js/modules/accounting.js');
  const records = read('js/data/moto-db-records.js');
  const start = installments.indexOf('deletePaymentVoucher: async function(transactionId, adminPassword)');
  assert.ok(start >= 0);
  const end = installments.indexOf('openEditPayment: async function(instId)', start);
  assert.ok(end > start);
  const method = installments.slice(start, end);
  assert.match(method, /reversalOfTransactionId/);
  assert.match(method, /reversedByTransactionId/);
  assert.match(method, /updatedTransactions:\s*\[updatedReceipt\]/);
  assert.match(method, /transactions:\s*\[reversal\]/);
  assert.match(method, /applyInstallmentPaymentBatch/);
  assert.match(method, /_assertStoredBalanceMatchesSchedule/);
  assert.match(method, /checkPasswordMatch\?\.\('admin', adminPassword\)/);
  assert.match(accounting, /App\.Installments\.deletePaymentVoucher\(id, adminPassword\)/);
  assert.match(records, /preparedUpdatedTransactions\.map/);
  assert.match(records, /preparedTransactions\.map/);
});

test('supplier return debt offsets enter the returns KPI without touching treasury cash', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const metrics = sandbox.window.BakryLiveMetrics.calculateTreasury([], [
    { id: 1, returnHistory: [
      { id: 11, returnStatus: 'committed', date: '2026-12-25T10:00:00Z', cashRefund: 0, dueOffset: 75 },
      { id: 12, returnStatus: 'committed', date: '2026-12-24T10:00:00Z', cashRefund: 0, dueOffset: 25 },
      { id: 13, returnStatus: 'draft', date: '2026-12-25T10:00:00Z', cashRefund: 0, dueOffset: 500 }
    ] }
  ]);
  assert.equal(metrics.reversals, 75);
  assert.equal(metrics.reversalCount, 1);
  assert.equal(metrics.supplierReturnOffsets, 75);
  assert.equal(metrics.historicalReversals, 25);
  assert.equal(metrics.historicalSupplierReturnOffsets, 25);
  assert.equal(metrics.safeBalance, 0);
  assert.equal(metrics.cashBalance, 0);
  assert.equal(metrics.cashOutflow, 0);
  const accounting = read('js/modules/accounting.js');
  assert.match(accounting, /calculateTreasury\(txs, purchases, supplierDues\)/);
  assert.match(accounting, /get\('purchases'\)/);
});

test('historical orphan invoice return requires a verified pre-commit SQLite backup under the mutation lock', () => {
  const source = read('js/modules/treasury-reconciliation.js');
  const start = source.indexOf('async returnOrphanInvoiceGroup(groupKey)');
  const end = source.indexOf('async deleteInvoiceFromReview(saleId)', start);
  assert.ok(start >= 0 && end > start);
  const method = source.slice(start, end);
  assert.match(method, /MotoDB\.returnLegacyOrphanInvoiceGroup/);
  assert.doesNotMatch(method, /_createVerifiedCleanupBackup/);
  assert.match(method, /invalidMovement/);
  assert.match(method, /if \(!committed \|\| !result\) return/);
  assert.match(method, /تم اعتماد المرتجع التاريخي، لكن تعذر إنشاء نسخة ما بعد العملية/);
  assert.match(method, /تعذر تحديث التقرير أو المؤشرات فورًا/);
  const records = read('js/data/moto-db-records.js');
  const wrapperStart = records.indexOf('async returnLegacyOrphanInvoiceGroup(...args)');
  const wrapperEnd = records.indexOf('async clearTenantReplicaForCloudRestore', wrapperStart);
  const wrapper = records.slice(wrapperStart, wrapperEnd);
  const lockAt = wrapper.indexOf('this._withUserMutationLock(async () =>');
  const backupAt = wrapper.indexOf('await settings.createLocalBackupSnapshot(true');
  const commitAt = wrapper.indexOf('this._returnLegacyOrphanInvoiceGroupUnlocked(...args)');
  assert.ok(lockAt >= 0 && backupAt > lockAt && commitAt > backupAt);
  assert.match(wrapper, /reason: 'pre-legacy-orphan-invoice-return'/);
});

test('supplier payment reversal is atomic and refuses any due-to-ledger mismatch', () => {
  const accounting = read('js/modules/accounting.js');
  const metrics = read('js/modules/live-metrics.js');
  const start = accounting.indexOf('reverseSupplierPaymentVoucher: async function(transactionId, adminPassword)');
  const end = accounting.indexOf('deleteTransaction: async function(id)', start);
  assert.ok(start >= 0 && end > start);
  const method = accounting.slice(start, end);
  const lockAt = method.indexOf('MotoDB._withUserMutationLock(async () =>');
  const backupAt = method.indexOf('await verifiedBackup.call(App.TreasuryReconciliation)');
  const commitAt = method.indexOf('getStorageDriver().commitBatch');
  assert.ok(lockAt >= 0 && backupAt > lockAt && commitAt > backupAt);
  assert.match(method, /dueSupplierId/);
  assert.match(method, /txSupplierId !== dueSupplierId/);
  assert.match(method, /netPaymentLedgerCents !== paidCents/);
  assert.match(method, /purchaseReturnCashCents/);
  assert.match(method, /reversalOfTransactionId/);
  assert.match(method, /category: 'عكس سداد مورد'/);
  assert.match(method, /commitBatch/);
  assert.match(method, /transactions', method: 'put', value: updatedOriginal/);
  assert.match(method, /transactions', method: 'add', value: reversal/);
  assert.match(accounting, /reverseSupplierPaymentVoucher\(id, adminPassword\)/);
  assert.match(accounting, /sourceKind: 'supplier-due-payment'/);
  assert.match(accounting, /commitBatch/);
  assert.match(metrics, /'عكس سداد مورد'/);
});

test('reversed supplier payment is a positive treasury receipt and a new reversal metric', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const metrics = sandbox.window.BakryLiveMetrics.calculateTreasury([
    { id: 91, type: 'قبض', category: 'عكس سداد مورد', amount: 125, date: '2026-12-25', sourceKind: 'supplier-payment-reversal' }
  ]);
  assert.equal(metrics.income, 125);
  assert.equal(metrics.reversals, 125);
  assert.equal(metrics.reversalCount, 1);
  assert.equal(metrics.cashBalance, 125);
  assert.equal(metrics.cashOutflow, 0);
  assert.equal(metrics.safeBalance, 125);
});

test('supplier payment writes due, treasury receipt and audit in one SQLite commit', async () => {
  const values = {
    'pay-sup-due-id': '17',
    'pay-sup-actual-amount': '50.55',
    'pay-sup-notes': 'دفعة اختبار',
    'pay-sup-payment-method': 'نقدي'
  };
  const writes = [];
  let lockCalls = 0;
  let committedBatch = null;
  const due = { id: 17, supplierId: 9, supplierName: 'مورد تجريبي', invoiceNo: 'INV-9', totalAmount: 500, paidAmount: 100, remainingAmount: 400 };
  const sandbox = {
    App: {
      invalidateDataSnapshot: () => {},
      logActivity: () => {},
      showDesktopToast: () => {},
      saveAutoBackup: async () => {},
      PageData: { get: async () => [] }
    },
    window: { CloudSync: { isActive: () => false } },
    document: { getElementById: id => values[id] === undefined ? null : { value: values[id] } },
    MotoDB: {
      _withUserMutationLock: async callback => { lockCalls++; return callback(); },
      _assertUserWriteAllowed: () => {},
      getById: async (store,id) => store === 'supplier_dues' && Number(id) === 17 ? { ...due } : null,
      getAll: async store => store === 'suppliers' ? [{ id: 9, name: 'مورد تجريبي' }] : [],
      makeCloudLocalId: () => 101,
      makeRecordUuid: () => 'test-operation-uuid',
      generateNextTxCode: async () => 'TX-TEST-1',
      _createAutomaticAudit: (store,method,row,meta) => ({ id: 77, store, method, row, meta }),
      _auditWrite: audit => ({ store: 'audit_logs', method: 'put', value: audit }),
      getStorageDriver: () => ({
        commitBatch: async batch => { committedBatch = batch; writes.push(...batch.writes); }
      }),
      _rememberAutomaticAudit: () => {}
    },
    BakryDialogs: { alert: async () => {}, confirm: async () => true },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/modules/accounting.js'), sandbox);
  const api = sandbox.App.Accounting;
  api.closePaySupplierModal = () => {};
  api.render = async () => {};
  await api.submitSupplierPayment({ preventDefault() {} });
  assert.equal(lockCalls, 1);
  assert.ok(committedBatch);
  assert.deepEqual(writes.map(x => [x.store,x.method]), [
    ['supplier_dues','put'], ['transactions','add'], ['audit_logs','put']
  ]);
  assert.equal(writes[0].value.paidAmount, 150.55);
  assert.equal(writes[0].value.remainingAmount, 349.45);
  assert.equal(writes[1].value.amount, 50.55);
  assert.equal(writes[1].value.supplierDueId, 17);
  assert.equal(writes[1].value.supplierId, 9);
  assert.equal(writes[1].value.sourceKind, 'supplier-due-payment');
  assert.equal(writes[2].value.supplierPaymentSnapshot.dueBefore.paidAmount, 100);
  assert.equal(writes[2].value.supplierPaymentSnapshot.dueAfter.paidAmount, 150.55);
});

test('supplier payment overpayment is rejected before any SQLite commit', async () => {
  const values = {
    'pay-sup-due-id': '17',
    'pay-sup-actual-amount': '999',
    'pay-sup-notes': '',
    'pay-sup-payment-method': 'نقدي'
  };
  let committed = false;
  const due = { id: 17, supplierId: 9, totalAmount: 500, paidAmount: 100 };
  const alerts = [];
  const sandbox = {
    App: { invalidateDataSnapshot: () => {}, PageData: { get: async () => [] } },
    window: { CloudSync: { isActive: () => false } },
    document: { getElementById: id => values[id] === undefined ? null : { value: values[id] } },
    MotoDB: {
      _withUserMutationLock: async callback => callback(),
      _assertUserWriteAllowed: () => {},
      getById: async () => ({ ...due }),
      getAll: async store => store === 'suppliers' ? [{ id: 9, name: 'مورد تجريبي' }] : [],
      makeCloudLocalId: () => 101,
      generateNextTxCode: async () => 'TX-TEST-2',
      getStorageDriver: () => ({ commitBatch: async () => { committed = true; } })
    },
    BakryDialogs: { alert: async message => alerts.push(message) },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/modules/accounting.js'), sandbox);
  const api = sandbox.App.Accounting;
  await api.submitSupplierPayment({ preventDefault() {} });
  assert.equal(committed, false);
  assert.ok(alerts.some(message => /يتجاوز المتبقي/.test(message)));
});

test('single supplier payment reversal updates due, original voucher and treasury receipt atomically', async () => {
  const due = { id: 17, supplierId: 9, supplierName: 'مورد تجريبي', invoiceNo: 'INV-9', totalAmount: 500, paidAmount: 150.55, remainingAmount: 349.45, status: 'partial' };
  const selected = {
    id: 44, code: 'TX-44', category: 'شراء بضاعة', type: 'صرف', amount: 50.55,
    description: 'سداد دفعة مالية للمورد (مورد تجريبي) - فاتورة رقم (INV-9)',
    supplierDueId: 17, supplierId: 9, paymentMethod: 'نقدي'
  };
  const other = { id: 45, code: 'TX-45', category: 'شراء بضاعة', type: 'صرف', amount: 100,
    description: 'سداد دفعة مالية للمورد (مورد تجريبي) - فاتورة رقم (INV-9)', supplierDueId: 17, supplierId: 9 };
  const writes = [];
  let batch = null, backupCount = 0, lockCalls = 0;
  const sandbox = {
    App: {
      Auth: { checkPasswordMatch: (role,password) => role === 'admin' && password === '1234' },
      TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => { backupCount++; return true; } },
      invalidateDataSnapshot: () => {},
      logActivity: () => {},
      saveAutoBackup: async () => {}
    },
    window: { CloudSync: { isActive: () => false } },
    MotoDB: {
      _withUserMutationLock: async callback => { lockCalls++; return callback(); },
      _assertUserWriteAllowed: () => {},
      getById: async (store,id) => store === 'transactions' && Number(id) === 44 ? { ...selected }
        : store === 'supplier_dues' && Number(id) === 17 ? { ...due } : null,
      getAll: async store => store === 'transactions' ? [{ ...selected }, { ...other }] : [],
      makeCloudLocalId: () => 99,
      makeRecordUuid: () => 'supplier-reversal-uuid',
      generateNextTxCode: async () => 'TX-REV-99',
      _createAutomaticAudit: (store,method,row,meta) => ({ id: 88, store, method, row, meta }),
      _auditWrite: audit => ({ store: 'audit_logs', method: 'put', value: audit }),
      getStorageDriver: () => ({ commitBatch: async input => { batch = input; writes.push(...input.writes); } }),
      _rememberAutomaticAudit: () => {}
    },
    BakryDialogs: { confirm: async () => true, alert: async () => {} },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/modules/accounting.js'), sandbox);
  const api = sandbox.App.Accounting;
  api.updateSafeMetrics = async () => {};
  api.renderTransactions = async () => {};
  assert.equal(await api.reverseSupplierPaymentVoucher(44, '1234'), true);
  assert.equal(backupCount, 1);
  assert.equal(lockCalls, 1);
  assert.ok(batch);
  assert.deepEqual(writes.map(x => [x.store,x.method]), [
    ['supplier_dues','put'], ['transactions','put'], ['transactions','add'], ['audit_logs','put']
  ]);
  assert.equal(writes[0].value.paidAmount, 100);
  assert.equal(writes[0].value.remainingAmount, 400);
  assert.equal(writes[1].value.reversedByTransactionId, 99);
  assert.equal(writes[2].value.type, 'قبض');
  assert.equal(writes[2].value.category, 'عكس سداد مورد');
  assert.equal(writes[2].value.amount, 50.55);
  assert.equal(writes[2].value.reversalOfTransactionId, 44);
  assert.equal(writes[3].value.supplierPaymentReversalSnapshot.originalTransaction.id, 44);
});

test('supplier payment reversal rejects ledger mismatches before SQLite commit', async () => {
  const due = { id: 17, supplierId: 9, invoiceNo: 'INV-9', totalAmount: 500, paidAmount: 200 };
  const selected = { id: 44, code: 'TX-44', category: 'شراء بضاعة', type: 'صرف', amount: 50,
    description: 'سداد دفعة مالية للمورد - فاتورة رقم (INV-9)', supplierDueId: 17, supplierId: 9 };
  let committed = false;
  const alerts = [];
  const sandbox = {
    App: {
      Auth: { checkPasswordMatch: () => true },
      TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => true }
    },
    window: { CloudSync: { isActive: () => false } },
    MotoDB: {
      _withUserMutationLock: async callback => callback(),
      _assertUserWriteAllowed: () => {},
      getById: async (store,id) => store === 'transactions' ? { ...selected } : { ...due },
      getAll: async store => store === 'transactions' ? [{ ...selected }] : [],
      makeCloudLocalId: () => 99,
      generateNextTxCode: async () => 'TX-REV-99',
      getStorageDriver: () => ({ commitBatch: async () => { committed = true; } })
    },
    BakryDialogs: { confirm: async () => true, alert: async message => alerts.push(message) },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/modules/accounting.js'), sandbox);
  const api = sandbox.App.Accounting;
  assert.equal(await api.reverseSupplierPaymentVoucher(44, '1234'), false);
  assert.equal(committed, false);
  assert.ok(alerts.some(message => /لا يطابق المدفوع المسجل/.test(message)));
});

test('Bakry AI can inspect a sale invoice, its installments, guarantors and linked receipts read-only', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /asksSales/);
  assert.match(source, /asksSupplierReturns/);
  assert.match(source, /asksTreasury=.*asksSupplierReturns/);
  assert.match(source, /readLocalStore\('sales'\)/);
  assert.match(source, /readLocalStore\('installments'\)/);
  assert.match(source, /readLocalStore\('sale_guarantors'\)/);
  assert.match(source, /readLocalStore\('guarantors'\)/);
  assert.match(source, /صافي المقبوضات والعكوسات المرتبطة/);
  assert.match(source, /if \(admin\) \{[\s\S]*الضامن/);
  assert.match(source, /resolveEntityMatches\(candidates\)/);
});

test('Bakry AI can inspect committed supplier returns and separate cash refunds from due offsets', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /asksSupplierReturns/);
  assert.match(source, /purchase\.returnHistory/);
  assert.match(source, /returnStatus \|\| ''\) === 'committed'/);
  assert.match(source, /cashRefund/);
  assert.match(source, /dueOffset/);
  assert.match(source, /purchase_return_cash_refund/);
  assert.match(source, /resolveEntityMatches\(matches\)/);
});

test('Windows GUI and CLI license issuers require a signed device fingerprint for new licenses', () => {
  const gui = read('tools/license-issuer-update/LicenseIssuer.ps1');
  const cli = read('tools/issue-local-license.mjs');
  const docs = read('docs/LOCAL_LICENSE_C1_SECURITY_AND_USAGE_AR.md');
  assert.ok(gui.includes('$deviceFingerprint ='));
  assert.ok(gui.includes('"deviceFingerprint":"'));
  assert.ok(gui.includes('$deviceFingerprint.Length -ne 64'));
  assert.match(cli, /args\['device-fingerprint'\]/);
  assert.match(cli, /deviceFingerprint,/);
  assert.match(docs, /الأكواد القديمة التي لا تحتوي deviceFingerprint/);
  assert.match(docs, /PWA/);
});

test('single downpayment reversal atomically reallocates only unpaid installments', async () => {
  const sale = {
    id: 17, type: 'installment', invoiceNo: 'INV-17', customerId: 7,
    salePrice: 1000, downpayment: 200, remainingAmount: 800, _cloudRevision: 2,
    monthlyPayment: 400, lastInstallment: 400,
    installmentSchedule: [
      { installmentNumber: 1, amount: 400, dueDate: '2027-01-01', locked: true },
      { installmentNumber: 2, amount: 400, dueDate: '2027-02-01', locked: false }
    ]
  };
  const selected = {
    id: 44, code: 'TX-44', category: 'مقدم قسط', type: 'قبض', amount: 100,
    saleId: 17, refId: 17, customerId: 7, paymentMethod: 'نقدي', _cloudRevision: 1
  };
  const other = { id: 45, code: 'TX-45', category: 'مقدم قسط', type: 'قبض', amount: 100, saleId: 17, refId: 17 };
  const rows = [
    { id: 71, saleId: 17, installmentNumber: 1, amount: 400, paidAmount: 0, status: 'pending', dueDate: '2027-01-01', _cloudRevision: 3 },
    { id: 72, saleId: 17, installmentNumber: 2, amount: 400, paidAmount: 0, status: 'pending', dueDate: '2027-02-01', _cloudRevision: 4 }
  ];
  let captured = null, backupCount = 0, lockCalls = 0;
  const sandbox = {
    App: {
      Auth: { checkPasswordMatch: (role,password) => role === 'admin' && password === '1234' },
      TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => { backupCount++; return { sqlite_snapshot: { saved: true } }; } },
      invalidateDataSnapshot: () => {},
      Accounting: { updateSafeMetrics: async () => {}, renderTransactions: async () => {} },
      logActivity: () => {},
      saveAutoBackup: async () => {}
    },
    window: { addEventListener() {},
      BakryInstallmentEngine: {
        toMinor: value => Math.round(Number(value) * 100),
        fromMinor: cents => cents / 100,
        redistributeKeepingLocked: (total, items, firstDate) => {
          const target = Math.round(Number(total) * 100);
          const locked = items.filter(item => item.locked);
          const unlocked = items.filter(item => !item.locked);
          const lockedTotal = locked.reduce((sum,item) => sum + Math.round(Number(item.amount) * 100), 0);
          const remaining = target - lockedTotal;
          if (remaining < 0) throw new Error('Locked installments exceed debt');
          if (!unlocked.length && remaining !== 0) throw new Error('All installments are locked');
          if (unlocked.length && remaining < unlocked.length) throw new Error('Insufficient remaining amount');
          const base = unlocked.length ? Math.floor(remaining / unlocked.length) : 0;
          let remainder = unlocked.length ? remaining - base * unlocked.length : 0;
          const schedule = items.map((item,index) => ({
            ...item,
            amount: item.locked ? item.amount : (base + (remainder-- > 0 ? 1 : 0)) / 100,
            dueDate: item.locked ? item.dueDate : item.dueDate || firstDate
          }));
          return { schedule };
        }
      }
    },
    document: { readyState: 'loading', addEventListener() {}, getElementById() { return null; } },
    MotoDB: {
      _withUserMutationLock: async callback => { lockCalls++; return callback(); },
      _assertUserWriteAllowed: () => {},
      getById: async (store,id) => store === 'transactions' && Number(id) === 44 ? { ...selected }
        : store === 'sales' && Number(id) === 17 ? { ...sale } : null,
      getAll: async store => store === 'transactions' ? [{ ...selected }, { ...other }]
        : store === 'installments' ? rows.map(row => ({ ...row })) : [],
      makeCloudLocalId: () => 99,
      makeRecordUuid: () => 'downpayment-reversal-uuid',
      generateNextTxCode: async () => 'TX-REV-99',
      _applyInstallmentScheduleChangeUnlocked: async payload => { captured = payload; }
    },
    BakryDialogs: { confirm: async () => true, alert: async () => {} },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/core/installment-engine.js'), sandbox);
  vm.runInNewContext(read('js/modules/sales.js'), sandbox);
  assert.equal(await sandbox.App.Sales.reverseDownpaymentVoucher(44, '1234'), true);
  assert.equal(lockCalls, 1);
  assert.equal(backupCount, 1);
  assert.ok(captured);
  assert.equal(captured.sale.downpayment, 100);
  assert.equal(captured.sale.remainingAmount, 900);
  assert.deepEqual(
    JSON.parse(JSON.stringify(captured.additionalUpdates
      .filter(x => x.store === 'installments').map(x => x.row.amount))),
    [400, 500]
  );
  assert.equal(captured.additionalUpdates.find(x => x.store === 'transactions').row.reversedByTransactionId, 99);
  assert.equal(captured.additionalTransactions[0].row.category, 'مقدم قسط');
  assert.equal(captured.additionalTransactions[0].row.type, 'صرف');
  assert.equal(captured.additionalTransactions[0].row.reversalOfTransactionId, 44);
  assert.equal(captured.expectedInstallmentRows.length, 2);
});

test('downpayment reversal refuses collected installments or mismatched deposit totals', async () => {
  async function attempt({ paid = 0, secondDeposit = 100, locked = false, changedTx = false, changedSale = false } = {}) {
    const sale = {
      id: 17, type: 'installment', salePrice: 1000, downpayment: 200, remainingAmount: 800, _cloudRevision: 2,
      installmentSchedule: [
        { installmentNumber: 1, amount: 400, dueDate: '2027-01-01', locked },
        { installmentNumber: 2, amount: 400, dueDate: '2027-02-01', locked }
      ]
    };
    const selected = { id: 44, category: 'مقدم قسط', type: 'قبض', amount: 100, saleId: 17, refId: 17, _cloudRevision: 1 };
    let committed = false, backupCount = 0, transactionReads = 0, saleReads = 0;
    const rows = [
      { id: 71, saleId: 17, installmentNumber: 1, amount: 400, paidAmount: paid, status: paid > 0 ? 'partial' : 'pending', dueDate: '2027-01-01' },
      { id: 72, saleId: 17, installmentNumber: 2, amount: 400, paidAmount: 0, status: 'pending', dueDate: '2027-02-01' }
    ];
    const sandbox = {
      App: {
        Auth: { checkPasswordMatch: () => true },
        TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => { backupCount++; return { sqlite_snapshot: { saved: true } }; } }
      },
      window: { addEventListener() {}, BakryInstallmentEngine: {
        toMinor: value => Math.round(Number(value) * 100),
        fromMinor: cents => cents / 100,
        redistributeKeepingLocked: (total,items) => {
          const target = Math.round(Number(total) * 100);
          const lockedTotal = items.filter(item => item.locked).reduce((sum,item) => sum + Math.round(Number(item.amount) * 100),0);
          const unlocked = items.filter(item => !item.locked);
          const remaining = target - lockedTotal;
          if (remaining < 0) throw new Error('Locked installments exceed debt');
          if (!unlocked.length && remaining !== 0) throw new Error('All installments are locked');
          if (unlocked.length && remaining < unlocked.length) throw new Error('Insufficient remaining amount');
          const base = unlocked.length ? Math.floor(remaining / unlocked.length) : 0;
          let remainder = unlocked.length ? remaining - base * unlocked.length : 0;
          return { schedule: items.map(item => ({ ...item, amount: item.locked ? item.amount : (base + (remainder-- > 0 ? 1 : 0))/100 })) };
        }
      } },
      document: { readyState: 'loading', addEventListener() {}, getElementById() { return null; } },
      MotoDB: {
        _withUserMutationLock: async callback => callback(),
        _assertUserWriteAllowed: () => {},
        getById: async (store,id) => {
          if (store === 'transactions') {
            transactionReads++;
            return changedTx && transactionReads > 1 ? { ...selected, amount: 101 } : { ...selected };
          }
          if (store === 'sales') {
            saleReads++;
            return changedSale && saleReads > 1 ? { ...sale, _cloudRevision: 3 } : { ...sale };
          }
          return null;
        },
        getAll: async store => store === 'transactions'
          ? [selected, { id: 45, category: 'مقدم قسط', type: 'قبض', amount: secondDeposit, saleId: 17, refId: 17 }]
          : rows,
        makeCloudLocalId: () => 99,
        generateNextTxCode: async () => 'TX-REV-99',
        makeRecordUuid: () => 'downpayment-reversal-uuid',
        _applyInstallmentScheduleChangeUnlocked: async () => { committed = true; }
      },
      BakryDialogs: { confirm: async () => true, alert: async () => {} },
      currentRole: 'admin',
      console
    };
    vm.runInNewContext(read('js/core/installment-engine.js'), sandbox);
  vm.runInNewContext(read('js/modules/sales.js'), sandbox);
    const result = await sandbox.App.Sales.reverseDownpaymentVoucher(44, '1234');
    return { result, committed, backupCount };
  }
  const collected = await attempt({ paid: 25, secondDeposit: 100 });
  assert.equal(collected.result, false);
  assert.equal(collected.committed, false);
  assert.equal(collected.backupCount, 0);
  const mismatch = await attempt({ paid: 0, secondDeposit: 50 });
  assert.equal(mismatch.result, false);
  assert.equal(mismatch.committed, false);
  assert.equal(mismatch.backupCount, 0);
  const locked = await attempt({ paid: 0, secondDeposit: 100, locked: true });
  assert.equal(locked.result, false);
  assert.equal(locked.committed, false);
  assert.equal(locked.backupCount, 0);
  const changedVoucher = await attempt({ paid: 0, secondDeposit: 100, changedTx: true });
  assert.equal(changedVoucher.result, false);
  assert.equal(changedVoucher.committed, false);
  assert.equal(changedVoucher.backupCount, 0);
  const changedContract = await attempt({ paid: 0, secondDeposit: 100, changedSale: true });
  assert.equal(changedContract.result, false);
  assert.equal(changedContract.committed, false);
  assert.equal(changedContract.backupCount, 0);
});

test('Bakry AI subtracts new downpayment reversal receipts from invoice net collections', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /sale-initial-payment-reversal/);
  assert.match(source, /type === 'صرف'[\s\S]*sale-initial-payment-reversal/);
});

test('accounting routes downpayment receipts and cash sale receipts to safe invoice reversals', () => {
  const accounting = read('js/modules/accounting.js');
  assert.match(accounting, /App\.Sales\.reverseDownpaymentVoucher\(id, adminPassword\)/);
  assert.match(accounting, /App\.Sales\.deleteInvoice\(saleId, \{/);
  assert.match(accounting, /requiredTransactionId: Number\(id\)/);
  const sales = read('js/modules/sales.js');
  assert.match(sales, /requiredTransactionId/);
  assert.match(sales, /selectedVoucher/);
  assert.match(sales, /selectedVoucher\.category \|\| ''\) !== 'مبيعات كاش'/);
  assert.match(sales, /_applyInstallmentScheduleChangeUnlocked/);
  assert.match(sales, /sale-initial-payment-reversal/);
});

test('cash invoice voucher return requires a unique cash sale and selected receipt match', () => {
  const accounting = read('js/modules/accounting.js');
  assert.match(accounting, /const uniqueSaleRefs = \[\.\.\.new Set\(saleRefs\)\]/);
  assert.match(accounting, /String\(sale\.type \|\| ''\) !== 'cash'/);
  assert.match(accounting, /requiredTransactionId: Number\(id\)/);
  const sales = read('js/modules/sales.js');
  assert.match(sales, /find\(row => Number\(row\.id\) === requiredTransactionId\)/);
  assert.match(sales, /selectedVoucher\.invoiceNo/);
  assert.match(sales, /selectedVoucher\.category/);
  assert.match(sales, /treasuryPasswordVerified/);
  assert.match(sales, /options\.adminPassword !== undefined[\s\S]*passwordValid/);
  assert.match(sales, /App\.Auth\.checkPasswordMatch\('admin', localPassword\)/);
});

test('expense voucher deletion routes through partial treasury refund without a second password prompt', () => {
  const accounting = read('js/modules/accounting.js');
  const ledger = read('js/modules/financial-ledger-tools.js');
  assert.match(accounting, /FinancialLedgerTools\.reverseExpense\(id, adminPassword\)/);
  assert.match(ledger, /async function reverseExpense\(transactionId, providedAdminPassword = null\)/);
  assert.match(ledger, /providedAdminPassword === null/);
  assert.match(ledger, /المبلغ الذي عاد فعليًا إلى الخزينة/);
  assert.match(ledger, /expense_reversal/);
  const lockAt = ledger.indexOf('MotoDB._withUserMutationLock(async () =>');
  const backupAt = ledger.indexOf('await settings.createLocalBackupSnapshot(true');
  const commitAt = ledger.indexOf('getStorageDriver().commitBatch');
  assert.ok(lockAt >= 0 && backupAt > lockAt && commitAt > backupAt);
  assert.match(ledger, /reason: 'pre-expense-reversal'/);
  assert.match(ledger, /if \(!backup\?\.sqlite_snapshot\?\.saved\)/);
  assert.match(ledger, /catch \(error\)[\s\S]*لم يتم اعتماد أي تغيير مالي/);
  assert.match(ledger, /await App\.saveAutoBackup\?\.\(\)/);
  assert.match(ledger, /App\.Auth\.checkPasswordMatch\('admin', password\)/);
});

test('manual standalone voucher deletion rechecks and backs up under one SQLite write lock', () => {
  const source = read('js/modules/accounting.js');
  const start = source.indexOf('deleteTransaction: async function(id)');
  const end = source.indexOf('renderSupplierDues: async function()', start);
  assert.ok(start >= 0 && end > start);
  const method = source.slice(start, end);
  const lockAt = method.indexOf('MotoDB._withUserMutationLock(async () =>');
  const backupAt = method.indexOf('verifiedBackup.call(App.TreasuryReconciliation)');
  const deleteAt = method.indexOf("MotoDB._deleteUnlocked('transactions', id)");
  const committedAt = method.indexOf('committed = true', deleteAt);
  assert.ok(lockAt >= 0 && backupAt > lockAt && deleteAt > backupAt && committedAt > deleteAt);
  assert.match(method, /const current = await MotoDB\.getById\('transactions', id\)/);
  assert.match(method, /currentLinked/);
  assert.match(method, /if \(!committed\) return/);
  assert.match(method, /تم حذف السند اليدوي المستقل وتسجيل التدقيق بنجاح/);
  assert.match(method, /تعذر تحديث النسخة الاحتياطية اللاحقة/);
  assert.match(method, /تعذر تحديث شاشة الخزنة فورًا/);
});

test('a later downpayment reversal excludes earlier reversal vouchers from the active receipt total', async () => {
  const sale = {
    id: 17, type: 'installment', salePrice: 1000, downpayment: 100, remainingAmount: 900,
    _cloudRevision: 4,
    installmentSchedule: [
      { installmentNumber: 1, amount: 400, dueDate: '2027-01-01', locked: true },
      { installmentNumber: 2, amount: 500, dueDate: '2027-02-01', locked: false }
    ]
  };
  const oldReceipt = {
    id: 44, category: 'مقدم قسط', type: 'قبض', amount: 100, saleId: 17, refId: 17,
    reversedAt: '2026-12-24T10:00:00Z', reversedByTransactionId: 99
  };
  const currentReceipt = {
    id: 45, category: 'مقدم قسط', type: 'قبض', amount: 100, saleId: 17, refId: 17, _cloudRevision: 2
  };
  const previousReversal = {
    id: 99, category: 'مقدم قسط', type: 'صرف', amount: 100, saleId: 17, refId: 17,
    reversalOfTransactionId: 44, sourceKind: 'sale-initial-payment-reversal'
  };
  const rows = [
    { id: 71, saleId: 17, installmentNumber: 1, amount: 400, paidAmount: 0, status: 'pending', dueDate: '2027-01-01', _cloudRevision: 3 },
    { id: 72, saleId: 17, installmentNumber: 2, amount: 500, paidAmount: 0, status: 'pending', dueDate: '2027-02-01', _cloudRevision: 4 }
  ];
  let captured = null, backupCount = 0;
  const sandbox = {
    App: {
      Auth: { checkPasswordMatch: () => true },
      TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => ({ sqlite_snapshot: { saved: true } }) },
      invalidateDataSnapshot: () => {},
      Accounting: { updateSafeMetrics: async () => {}, renderTransactions: async () => {} },
      logActivity: () => {},
      saveAutoBackup: async () => {}
    },
    window: { addEventListener() {} },
    document: { readyState: 'loading', addEventListener() {}, getElementById() { return null; } },
    MotoDB: {
      _withUserMutationLock: async callback => callback(),
      _assertUserWriteAllowed: () => {},
      getById: async (store,id) => store === 'transactions' && Number(id) === 45 ? { ...currentReceipt }
        : store === 'sales' && Number(id) === 17 ? { ...sale } : null,
      getAll: async store => store === 'transactions'
        ? [{ ...oldReceipt }, { ...currentReceipt }, { ...previousReversal }]
        : store === 'installments' ? rows.map(row => ({ ...row })) : [],
      makeCloudLocalId: () => 100,
      makeRecordUuid: () => 'downpayment-reversal-uuid-2',
      generateNextTxCode: async () => 'TX-REV-100',
      _applyInstallmentScheduleChangeUnlocked: async payload => { captured = payload; }
    },
    BakryDialogs: { confirm: async () => true, alert: async () => {} },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/core/installment-engine.js'), sandbox);
  vm.runInNewContext(read('js/modules/sales.js'), sandbox);
  assert.equal(await sandbox.App.Sales.reverseDownpaymentVoucher(45, '1234'), true);
  assert.ok(captured);
  assert.equal(captured.sale.downpayment, 0);
  assert.equal(captured.sale.remainingAmount, 1000);
  const updatedRows = captured.additionalUpdates.filter(row => row.store === 'installments');
  assert.deepEqual(JSON.parse(JSON.stringify(updatedRows.map(row => row.row.amount))), [400, 600]);
  assert.equal(captured.sale.installmentSchedule[0].locked, true);
  assert.equal(captured.sale.installmentSchedule[0].amount, 400);
  assert.equal(captured.additionalTransactions[0].row.reversalOfTransactionId, 45);
});

test('historical orphan invoice return snapshots SQLite under the same mutation lock before financial commit', () => {
  const records = read('js/data/moto-db-records.js');
  const start = records.indexOf('async returnLegacyOrphanInvoiceGroup(...args)');
  const end = records.indexOf('async clearTenantReplicaForCloudRestore', start);
  assert.ok(start >= 0 && end > start);
  const wrapper = records.slice(start, end);
  const lockAt = wrapper.indexOf('this._withUserMutationLock(async () =>');
  const readyAt = wrapper.indexOf('await this.ensureReady()');
  const backupAt = wrapper.indexOf('await settings.createLocalBackupSnapshot(true');
  const verifiedAt = wrapper.indexOf('if (!backup?.sqlite_snapshot?.saved)');
  const commitAt = wrapper.indexOf('this._returnLegacyOrphanInvoiceGroupUnlocked(...args)');
  assert.ok(lockAt >= 0 && readyAt > lockAt && backupAt > readyAt && verifiedAt > backupAt && commitAt > verifiedAt);
  assert.match(wrapper, /reason: 'pre-legacy-orphan-invoice-return'/);
  const treasury = read('js/modules/treasury-reconciliation.js');
  const callerStart = treasury.indexOf('async returnOrphanInvoiceGroup(groupKey)');
  const callerEnd = treasury.indexOf('async deleteInvoiceFromReview(saleId)', callerStart);
  const caller = treasury.slice(callerStart, callerEnd);
  assert.match(caller, /MotoDB\.returnLegacyOrphanInvoiceGroup/);
  assert.doesNotMatch(caller, /_createVerifiedCleanupBackup/);
});

test('full invoice return and cancellation remain atomic without forcing a backup', () => {
  const records = read('js/data/moto-db-records.js');
  const returnStart = records.indexOf('async returnSaleInvoice(...args)');
  const cancelStart = records.indexOf('async cancelSaleInvoiceCompletely(...args)', returnStart);
  const cleanupStart = records.indexOf('async deleteLegacyOrphanTransactions(...args)', cancelStart);
  assert.ok(returnStart >= 0 && cancelStart > returnStart && cleanupStart > cancelStart);
  const returnWrapper = records.slice(returnStart, cancelStart);
  const cancelWrapper = records.slice(cancelStart, cleanupStart);
  for (const [wrapper, target] of [
    [returnWrapper, '_returnSaleInvoiceUnlocked(...args)'],
    [cancelWrapper, '_cancelSaleInvoiceCompletelyUnlocked(...args)']
  ]) {
    const lockAt = wrapper.indexOf('this._withUserMutationLock(async () =>');
    const readyAt = wrapper.indexOf('await this.ensureReady()');
    const commitAt = wrapper.indexOf(target);
    assert.ok(lockAt >= 0 && readyAt > lockAt && commitAt > readyAt);
    assert.doesNotMatch(wrapper, /createLocalBackupSnapshot/);
  }
});

test('confirmed Windows clock rollback and clock-ledger tampering block the whole local app', () => {
  const source = read('js/modules/local-license.js');
  assert.match(source, /\['clock-rollback', 'clock-tampered', 'clock-integrity-failed'\]/);
  assert.match(source, /local-license-clock-lock/);
  assert.match(source, /aria-modal', 'true'/);
  assert.match(source, /position: 'fixed', inset: '0', zIndex: '2147483647'/);
  assert.match(source, /إعادة التحقق بعد ضبط الساعة/);
  assert.match(source, /await this\.initialize\(\)/);
  assert.match(source, /لم يتم حذف الترخيص أو بيانات SQLite/);
  assert.match(source, /clock-rollback/);
  assert.match(source, /clock-tampered/);
});

test('purchase-linked supplier payment reversal reconciles committed returns and updates invoice, due and cash atomically', async () => {
  const due = {
    id: 17, supplierId: 9, invoiceNo: 'INV-12', purchaseId: 12,
    totalAmount: 800, paidAmount: 250, remainingAmount: 550, status: 'partial'
  };
  const purchase = {
    id: 12, supplierId: 9, invoiceNo: 'INV-12', purchaseNumber: 'INV-12',
    totalAmount: 1000, netTotalAmount: 800, paidAmount: 250, remainingAmount: 550,
    returnedAmount: 200, returnedPaidRefund: 50, returnedDueOffset: 150,
    _cloudRevision: 3,
    returnHistory: [{ id: 555, purchaseId: 12, returnStatus: 'committed', amount: 200, cashRefund: 50, dueOffset: 150 }]
  };
  const selected = {
    id: 44, code: 'TX-44', category: 'شراء بضاعة', type: 'صرف', amount: 50,
    description: 'سداد دفعة مالية للمورد (مورد تجريبي) - فاتورة رقم (INV-12)',
    supplierDueId: 17, supplierId: 9, paymentMethod: 'نقدي'
  };
  const other = { ...selected, id: 45, code: 'TX-45', amount: 250 };
  const refund = {
    id: 90, category: 'مرتجع مشتريات', type: 'قبض', amount: 50,
    purchaseId: 12, supplierDueId: 17,
    sourceKind: 'purchase_return_cash_refund', sourceId: '555'
  };
  let batch = null;
  let backupCount = 0;
  let lockCalls = 0;
  const sandbox = {
    App: {
      Auth: { checkPasswordMatch: (role, password) => role === 'admin' && password === '1234' },
      TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => { backupCount++; return true; } },
      invalidateDataSnapshot: () => {},
      logActivity: () => {},
      saveAutoBackup: async () => {},
      HF9Features: { renderPurchases: async () => {} }
    },
    window: { CloudSync: { isActive: () => false } },
    MotoDB: {
      _withUserMutationLock: async callback => { lockCalls++; return callback(); },
      _assertUserWriteAllowed: () => {},
      getById: async (store, id) => {
        if (store === 'transactions' && Number(id) === 44) return { ...selected };
        if (store === 'supplier_dues' && Number(id) === 17) return { ...due };
        if (store === 'purchases' && Number(id) === 12) return { ...purchase };
        return null;
      },
      getAll: async store => store === 'transactions' ? [{ ...selected }, { ...other }, { ...refund }] : [],
      makeCloudLocalId: () => 99,
      makeRecordUuid: () => 'purchase-linked-reversal-uuid',
      generateNextTxCode: async () => 'TX-REV-99',
      _createAutomaticAudit: (store, method, row, meta) => ({ id: 88, store, method, row, meta }),
      _auditWrite: audit => ({ store: 'audit_logs', method: 'put', value: audit }),
      getStorageDriver: () => ({ commitBatch: async input => { batch = input; } }),
      _rememberAutomaticAudit: () => {}
    },
    BakryDialogs: { confirm: async () => true, alert: async () => {} },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/modules/accounting.js'), sandbox);
  const api = sandbox.App.Accounting;
  api.updateSafeMetrics = async () => {};
  api.renderTransactions = async () => {};
  assert.equal(await api.reverseSupplierPaymentVoucher(44, '1234'), true);
  assert.equal(backupCount, 1);
  assert.equal(lockCalls, 1);
  assert.ok(batch);
  const purchaseWrite = batch.writes.find(write => write.store === 'purchases');
  const dueWrite = batch.writes.find(write => write.store === 'supplier_dues');
  assert.equal(dueWrite.value.paidAmount, 200);
  assert.equal(dueWrite.value.remainingAmount, 600);
  assert.equal(purchaseWrite.value.paidAmount, 200);
  assert.equal(purchaseWrite.value.remainingAmount, 600);
  assert.equal(batch.writes.find(write => write.store === 'transactions' && write.method === 'add').value.amount, 50);
  assert.ok(batch.writes.some(write => write.store === 'audit_logs'));
});

test('purchase-linked supplier payment reversal stops on unmatched cash refund history', async () => {
  const due = { id: 17, supplierId: 9, invoiceNo: 'INV-12', purchaseId: 12, totalAmount: 800, paidAmount: 250 };
  const purchase = {
    id: 12, supplierId: 9, invoiceNo: 'INV-12', totalAmount: 1000,
    returnHistory: [{ id: 555, returnStatus: 'committed', amount: 200, cashRefund: 50, dueOffset: 150 }]
  };
  const selected = {
    id: 44, category: 'شراء بضاعة', type: 'صرف', amount: 50,
    description: 'سداد دفعة مالية للمورد - فاتورة رقم (INV-12)', supplierDueId: 17, supplierId: 9
  };
  let committed = false;
  const alerts = [];
  const sandbox = {
    App: {
      Auth: { checkPasswordMatch: () => true },
      TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => true }
    },
    window: { CloudSync: { isActive: () => false } },
    MotoDB: {
      _withUserMutationLock: async callback => callback(),
      _assertUserWriteAllowed: () => {},
      getById: async (store, id) => store === 'transactions' ? { ...selected }
        : store === 'supplier_dues' ? { ...due }
        : store === 'purchases' ? { ...purchase } : null,
      getAll: async store => store === 'transactions' ? [selected] : [],
      makeCloudLocalId: () => 99,
      generateNextTxCode: async () => 'TX-REV-99',
      getStorageDriver: () => ({ commitBatch: async () => { committed = true; } })
    },
    BakryDialogs: { confirm: async () => true, alert: async message => alerts.push(message) },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/modules/accounting.js'), sandbox);
  const api = sandbox.App.Accounting;
  assert.equal(await api.reverseSupplierPaymentVoucher(44, '1234'), false);
  assert.equal(committed, false);
  assert.ok(alerts.some(message => /عدد سندات رد مرتجعات فاتورة الشراء/.test(message)));
});

test('purchase-linked supplier payment reversal stops on an unbalanced cash and payable return split', async () => {
  const due = { id: 17, supplierId: 9, invoiceNo: 'INV-12', purchaseId: 12, totalAmount: 800, paidAmount: 250 };
  const purchase = {
    id: 12, supplierId: 9, invoiceNo: 'INV-12', totalAmount: 1000,
    returnedAmount: 200, returnedPaidRefund: 50, returnedDueOffset: 150,
    returnHistory: [{ id: 555, returnStatus: 'committed', amount: 200, cashRefund: 40, dueOffset: 150 }]
  };
  const selected = {
    id: 44, category: 'شراء بضاعة', type: 'صرف', amount: 50,
    description: 'سداد دفعة مالية للمورد - فاتورة رقم (INV-12)', supplierDueId: 17, supplierId: 9
  };
  const refund = {
    id: 90, category: 'مرتجع مشتريات', type: 'قبض', amount: 40,
    purchaseId: 12, supplierDueId: 17,
    sourceKind: 'purchase_return_cash_refund', sourceId: '555'
  };
  let committed = false;
  const alerts = [];
  const sandbox = {
    App: {
      Auth: { checkPasswordMatch: () => true },
      TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => true }
    },
    window: { CloudSync: { isActive: () => false } },
    MotoDB: {
      _withUserMutationLock: async callback => callback(),
      _assertUserWriteAllowed: () => {},
      getById: async (store, id) => store === 'transactions' ? { ...selected }
        : store === 'supplier_dues' ? { ...due }
        : store === 'purchases' ? { ...purchase } : null,
      getAll: async store => store === 'transactions' ? [selected, refund] : [],
      makeCloudLocalId: () => 99,
      generateNextTxCode: async () => 'TX-REV-99',
      getStorageDriver: () => ({ commitBatch: async () => { committed = true; } })
    },
    BakryDialogs: { confirm: async () => true, alert: async message => alerts.push(message) },
    currentRole: 'admin',
    console
  };
  vm.runInNewContext(read('js/modules/accounting.js'), sandbox);
  const api = sandbox.App.Accounting;
  assert.equal(await api.reverseSupplierPaymentVoucher(44, '1234'), false);
  assert.equal(committed, false);
  assert.ok(alerts.some(message => /تقسيم أحد مرتجعات فاتورة الشراء/.test(message)));
});

test('purchase return cash receipt reverses the complete return atomically and restores stock from its audit snapshot', () => {
  const purchaseReturns = read('js/modules/purchase-returns.js');
  const accounting = read('js/modules/accounting.js');
  const metrics = read('js/modules/live-metrics.js');
  const start = purchaseReturns.indexOf('async function reverseReturnVoucher(transactionId, adminPassword)');
  const end = purchaseReturns.indexOf('async function showHistory(purchaseId)', start);
  assert.ok(start >= 0 && end > start);
  const method = purchaseReturns.slice(start, end);
  assert.match(method, /purchase_return_cash_refund/);
  assert.match(method, /returnStatus\|\|''\)===\s*'committed'/);
  assert.match(method, /purchaseReturnSnapshot/);
  assert.match(method, /itemsBefore/);
  assert.match(method, /unitsBefore/);
  assert.match(method, /sales\.some\(sale=>Number\(sale\.unitId\)===Number\(unit\.id\)\)/);
  assert.match(method, /returnStatus:'reversed'/);
  assert.match(method, /returnedAmountAfter/);
  assert.match(method, /reversalOfTransactionId/);
  assert.match(method, /category:'عكس مرتجع مشتريات'/);
  assert.match(method, /getStorageDriver\(\)\.commitBatch/);
  assert.match(method, /await verifiedBackup\.call\(App\.TreasuryReconciliation\)/);
  assert.match(method, /if\(!committed\|\|!result\)return false/);
  assert.match(accounting, /App\.PurchaseReturns\.reverseReturnVoucher\(id, adminPassword\)/);
  assert.match(metrics, /'عكس مرتجع مشتريات'/);
});

test('supplier purchase return reversal restores stock, invoice, due and cash in one verified transaction', async () => {
  const purchaseReturnModule = read('js/modules/purchase-returns.js');
  const returnId = 555;
  const purchase = {
    id: 12, supplierId: 9, purchaseNumber: 'PINV-12', invoiceNo: 'PINV-12',
    totalAmount: 1000, netTotalAmount: 800, paidAmount: 200, remainingAmount: 600,
    returnedAmount: 200, returnedPaidRefund: 50, returnedDueOffset: 150,
    returnedUnitIds: [77], _cloudRevision: 3,
    returnHistory: [{
      id: returnId, returnNumber: 'PR-555', purchaseId: 12, supplierId: 9,
      returnStatus: 'committed', amount: 200, cashRefund: 50, dueOffset: 150,
      returnedItemIds: [33], returnedUnitIds: [77]
    }]
  };
  const due = { id: 17, supplierId: 9, purchaseId: 12, totalAmount: 800, paidAmount: 200, remainingAmount: 600, status: 'partial' };
  const item = { id: 33, purchaseId: 12, unitId: 77, lineTotal: 200, unitCost: 200, returnStatus: 'returned', purchaseReturnId: returnId, _cloudRevision: 1 };
  const unit = { id: 77, status: 'مرتجع للمورد', purchaseReturnId: returnId, _cloudRevision: 1 };
  const itemBefore = { id: 33, purchaseId: 12, unitId: 77, lineTotal: 200, unitCost: 200 };
  const unitBefore = { id: 77, status: 'متاح' };
  const receipt = {
    id: 90, code: 'TX-90', category: 'مرتجع مشتريات', type: 'قبض', amount: 50,
    purchaseId: 12, supplierDueId: 17, sourceKind: 'purchase_return_cash_refund', sourceId: String(returnId)
  };
  const originalPayment = {
    id: 80, category: 'شراء بضاعة', type: 'صرف', amount: 250, supplierDueId: 17,
    description: 'سداد دفعة مالية للمورد — فاتورة شراء PINV-12'
  };
  const auditSnapshot = {
    id: 70,
    purchaseReturnSnapshot: {
      returnRecord: { ...purchase.returnHistory[0] },
      itemsBefore: [itemBefore], unitsBefore: [unitBefore]
    }
  };
  let committedBatch = null;
  let backupCount = 0;
  let lockDepth = 0;
  let backupObservedInsideLock = false;
  const alerts = [];
  const app = {
    Auth: { checkPasswordMatch: (role, password) => role === 'admin' && password === '1234' },
    TreasuryReconciliation: {
      _createVerifiedCleanupBackup: async () => {
        backupCount++;
        backupObservedInsideLock = lockDepth === 1;
        return true;
      }
    },
    Accounting: { updateSafeMetrics: async () => {} },
    HF9Features: { renderPurchases: async () => {} },
    saveAutoBackup: async () => {},
    invalidateDataSnapshot: () => {},
    showDesktopToast: () => {}
  };
  const db = {
    _withUserMutationLock: async callback => {
      lockDepth++;
      try { return await callback(); } finally { lockDepth--; }
    },
    _assertUserWriteAllowed: () => {},
    getById: async (store, id) => {
      if (store === 'transactions' && Number(id) === 90) return { ...receipt };
      if (store === 'purchases' && Number(id) === 12) return structuredClone(purchase);
      return null;
    },
    getAll: async store => {
      if (store === 'transactions') return [ { ...receipt }, { ...originalPayment } ];
      if (store === 'purchase_items') return [ { ...item } ];
      if (store === 'units') return [ { ...unit } ];
      if (store === 'sales') return [];
      if (store === 'supplier_dues') return [ { ...due } ];
      if (store === 'audit_logs') return [ structuredClone(auditSnapshot) ];
      return [];
    },
    makeCloudLocalId: () => 99,
    makeRecordUuid: () => 'purchase-return-reversal-test-uuid',
    generateNextTxCode: async () => 'TX-REV-99',
    _createAutomaticAudit: (store, method, row, meta) => ({ id: 71, store, method, row, meta }),
    _rememberAutomaticAudit: () => {},
    getStorageDriver: () => ({
      commitBatch: async batch => { committedBatch = batch; }
    })
  };
  const sandbox = {
    window: { App: app, MotoDB: db, currentRole: 'admin', CloudSync: { isActive: () => false } },
    App: app, MotoDB: db, BakryDialogs: {
      confirm: async () => true,
      alert: async message => alerts.push(String(message))
    },
    currentRole: 'admin', console, structuredClone
  };
  vm.runInNewContext(purchaseReturnModule, sandbox);
  assert.equal(await app.PurchaseReturns.reverseReturnVoucher(90, '1234'), true);
  assert.equal(backupCount, 1);
  assert.equal(backupObservedInsideLock, true);
  assert.ok(committedBatch);
  const writes = committedBatch.writes;
  const purchaseWrite = writes.find(write => write.store === 'purchases').value;
  const dueWrite = writes.find(write => write.store === 'supplier_dues').value;
  const itemWrite = writes.find(write => write.store === 'purchase_items').value;
  const unitWrite = writes.find(write => write.store === 'units').value;
  const receiptWrite = writes.find(write => write.store === 'transactions' && write.method === 'put').value;
  const reversalWrite = writes.find(write => write.store === 'transactions' && write.method === 'add').value;
  assert.equal(purchaseWrite.returnedAmount, 0);
  assert.equal(purchaseWrite.returnedPaidRefund, 0);
  assert.equal(purchaseWrite.returnedDueOffset, 0);
  assert.equal(purchaseWrite.netTotalAmount, 1000);
  assert.equal(purchaseWrite.paidAmount, 250);
  assert.equal(purchaseWrite.remainingAmount, 750);
  assert.equal(purchaseWrite.returnHistory[0].returnStatus, 'reversed');
  assert.equal(dueWrite.totalAmount, 1000);
  assert.equal(dueWrite.paidAmount, 250);
  assert.equal(dueWrite.remainingAmount, 750);
  assert.equal(itemWrite.returnStatus, undefined);
  assert.equal(itemWrite.purchaseReturnId, undefined);
  assert.equal(unitWrite.status, 'متاح');
  assert.equal(unitWrite.purchaseReturnId, undefined);
  assert.ok(receiptWrite.reversedAt);
  assert.equal(reversalWrite.amount, 50);
  assert.equal(reversalWrite.type, 'صرف');
  assert.equal(reversalWrite.category, 'عكس مرتجع مشتريات');
  assert.equal(reversalWrite.reversalOfTransactionId, 90);
  assert.ok(writes.some(write => write.store === 'audit_logs'));
  assert.ok(alerts.some(message => /تم عكس مرتجع المشتريات بنجاح/.test(message)));
});

test('supplier purchase return reversal refuses missing audit snapshot before any backup or financial write', async () => {
  const purchase = {
    id: 12, supplierId: 9, totalAmount: 1000, returnedAmount: 200, returnedPaidRefund: 50,
    returnedDueOffset: 150, returnedUnitIds: [77], _cloudRevision: 3,
    returnHistory: [{
      id: 555, returnNumber: 'PR-555', purchaseId: 12, supplierId: 9,
      returnStatus: 'committed', amount: 200, cashRefund: 50, dueOffset: 150,
      returnedItemIds: [33], returnedUnitIds: [77]
    }]
  };
  const receipt = {
    id: 90, category: 'مرتجع مشتريات', type: 'قبض', amount: 50,
    purchaseId: 12, sourceKind: 'purchase_return_cash_refund', sourceId: '555'
  };
  let backupCount = 0;
  let commitCount = 0;
  const app = {
    Auth: { checkPasswordMatch: () => true },
    TreasuryReconciliation: { _createVerifiedCleanupBackup: async () => { backupCount++; return true; } }
  };
  const db = {
    _withUserMutationLock: async callback => callback(),
    _assertUserWriteAllowed: () => {},
    getById: async (store, id) => store === 'transactions' ? { ...receipt } : store === 'purchases' ? structuredClone(purchase) : null,
    getAll: async store => {
      if (store === 'transactions') return [{ ...receipt }];
      if (store === 'purchase_items') return [{ id: 33, purchaseId: 12, unitId: 77, lineTotal: 200, returnStatus: 'returned', purchaseReturnId: 555 }];
      if (store === 'units') return [{ id: 77, status: 'مرتجع للمورد', purchaseReturnId: 555 }];
      if (store === 'sales') return [];
      if (store === 'supplier_dues') return [];
      if (store === 'audit_logs') return [];
      return [];
    },
    getStorageDriver: () => ({ commitBatch: async () => { commitCount++; } })
  };
  const sandbox = {
    window: { App: app, MotoDB: db, currentRole: 'admin', CloudSync: { isActive: () => false } },
    App: app, MotoDB: db,
    BakryDialogs: { confirm: async () => true, alert: async () => {} },
    currentRole: 'admin', console
  };
  vm.runInNewContext(read('js/modules/purchase-returns.js'), sandbox);
  assert.equal(await app.PurchaseReturns.reverseReturnVoucher(90, '1234'), false);
  assert.equal(backupCount, 0);
  assert.equal(commitCount, 0);
});

test('historical return cutover nets old receipts against payouts per treasury account', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const analyze = sandbox.window.BakryLiveMetrics.analyzeLegacyReturnCutover;
  assert.equal(typeof analyze, 'function');
  const result = analyze([
    { id: 101, type: 'قبض', category: 'عكس تحصيل قسط', amount: 100, paymentMethod: 'نقدي', date: '2026-12-24' },
    { id: 102, type: 'قبض', category: 'استرداد عميل', amount: 60, paymentMethod: 'تحويل بنكي', date: '2026-12-23' },
    { id: 103, type: 'صرف', category: 'عكس تحصيل قسط', amount: 20, paymentMethod: 'نقدي', date: '2026-12-22' },
    { id: 104, type: 'صرف', category: 'استرداد عميل', amount: 10, paymentMethod: 'بنك', date: '2026-12-21' },
    { id: 105, type: 'قبض', category: 'عكس تحصيل قسط', amount: 500, paymentMethod: 'نقدي', date: '2026-12-25' },
    { id: 107, type: 'قبض', category: 'مرتجع مشتريات', amount: 150, paymentMethod: 'نقدي', date: '2026-12-24' }
  ], [
    { id: 8, returnHistory: [
      { id: 'ret-1', returnStatus: 'committed', date: '2026-12-24', dueOffset: 40, cashRefund: 20 }
    ] }
  ]);
  assert.equal(result.customerReturnCredits, 160);
  assert.equal(result.customerReturnCashCredits, 100);
  assert.equal(result.customerReturnBankCredits, 60);
  assert.equal(result.customerReturnDebitsAlreadyApplied, 30);
  assert.equal(result.customerReturnCashDebitsAlreadyApplied, 20);
  assert.equal(result.customerReturnBankDebitsAlreadyApplied, 10);
  assert.equal(result.cashAdjustmentDue, 80);
  assert.equal(result.bankAdjustmentDue, 50);
  assert.equal(result.adjustmentDue, 130);
  assert.equal(result.supplierCashReceipts, 150);
  assert.equal(result.supplierNonCashOffsets, 40);
  assert.equal(result.canSettle, true);
  assert.equal(result.requiresManualReview, false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.creditTransactionIds)), [101, 102]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.cashDebitTransactionIds)), [103]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.bankDebitTransactionIds)), [104]);
  assert.equal(result.movementTransactions.length, 4);
  assert.deepEqual(
    JSON.parse(JSON.stringify(result.movementTransactions.map(row => [row.id, row.type]))),
    [[104, 'صرف'], [103, 'صرف'], [102, 'قبض'], [101, 'قبض']]
  );
});



test('historical return cutover nets partial and full pre-cutover reversals instead of ignoring both sides', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const analyze = sandbox.window.BakryLiveMetrics.analyzeLegacyReturnCutover;
  const partial = analyze([
    { id: 501, type: 'قبض', category: 'عكس تحصيل قسط', amount: 100, paymentMethod: 'نقدي', date: '2026-12-24', reversedByTransactionId: 502 },
    { id: 502, type: 'صرف', category: 'عكس تحصيل قسط', amount: 30, paymentMethod: 'نقدي', date: '2026-12-24', reversalOfTransactionId: 501 }
  ]);
  assert.equal(partial.customerReturnCredits, 100);
  assert.equal(partial.customerReturnDebitsAlreadyApplied, 30);
  assert.equal(partial.cashAdjustmentDue, 70);
  assert.equal(partial.adjustmentDue, 70);
  assert.equal(partial.canSettle, true);
  assert.deepEqual(JSON.parse(JSON.stringify(partial.creditTransactionIds)), [501]);
  assert.deepEqual(JSON.parse(JSON.stringify(partial.cashDebitTransactionIds)), [502]);

  const full = analyze([
    { id: 511, type: 'قبض', category: 'مرتجع تحصيل', amount: 80, paymentMethod: 'تحويل بنكي', date: '2026-12-24', reversedByTransactionId: 512 },
    { id: 512, type: 'صرف', category: 'مرتجع تحصيل', amount: 80, paymentMethod: 'تحويل بنكي', date: '2026-12-24', reversalOfTransactionId: 511 }
  ]);
  assert.equal(full.bankAdjustmentDue, 0);
  assert.equal(full.adjustmentDue, 0);
  assert.equal(full.requiresManualReview, false);
  assert.equal(full.canSettle, true);
});

test('historical return cutover blocks an old receipt reversed after the cutoff to prevent a second debit', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const analyze = sandbox.window.BakryLiveMetrics.analyzeLegacyReturnCutover;
  const result = analyze([
    { id: 701, type: 'قبض', category: 'عكس تحصيل قسط', amount: 100, paymentMethod: 'نقدي', date: '2026-12-24', reversedByTransactionId: 702 },
    { id: 702, type: 'صرف', category: 'عكس تحصيل قسط', amount: 30, paymentMethod: 'نقدي', date: '2026-12-26', reversalOfTransactionId: 701 }
  ]);
  assert.equal(result.requiresManualReview, true);
  assert.equal(result.canSettle, false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.unsupportedTransactionIds)), [701, 702]);

  // Some legacy rows store only reversalOfTransactionId on the reversal row,
  // without a reversedByTransactionId on the original receipt.
  const oneWayLink = analyze([
    { id: 703, type: 'قبض', category: 'عكس تحصيل قسط', amount: 90, paymentMethod: 'نقدي', date: '2026-12-24' },
    { id: 704, type: 'صرف', category: 'عكس تحصيل قسط', amount: 25, paymentMethod: 'نقدي', date: '2026-12-26', reversalOfTransactionId: 703 }
  ]);
  assert.equal(oneWayLink.requiresManualReview, true);
  assert.equal(oneWayLink.canSettle, false);
  assert.deepEqual(JSON.parse(JSON.stringify(oneWayLink.unsupportedTransactionIds)), [703, 704]);
});

test('historical return cutover blocks pre-cutover reversals with a mismatched treasury account or amount', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const analyze = sandbox.window.BakryLiveMetrics.analyzeLegacyReturnCutover;
  const result = analyze([
    { id: 711, type: 'قبض', category: 'عكس تحصيل قسط', amount: 100, paymentMethod: 'نقدي', date: '2026-12-24', reversedByTransactionId: 712 },
    { id: 712, type: 'صرف', category: 'عكس تحصيل قسط', amount: 120, paymentMethod: 'تحويل بنكي', date: '2026-12-24', reversalOfTransactionId: 711 }
  ]);
  assert.equal(result.requiresManualReview, true);
  assert.equal(result.canSettle, false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.unsupportedTransactionIds)), [711, 712]);
});

test('historical return cutover stops on broken reversal references instead of excluding linked movements silently', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const analyze = sandbox.window.BakryLiveMetrics.analyzeLegacyReturnCutover;
  const result = analyze([
    { id: 601, type: 'قبض', category: 'عكس تحصيل قسط', amount: 100, paymentMethod: 'نقدي', date: '2026-12-24', reversedByTransactionId: 699 }
  ]);
  assert.equal(result.cashAdjustmentDue, 0);
  assert.equal(result.requiresManualReview, true);
  assert.equal(result.canSettle, false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.unsupportedTransactionIds)), [601, 699]);
});

test('historical return cutover blocks unknown methods, missing dates and already over-debited accounts', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const analyze = sandbox.window.BakryLiveMetrics.analyzeLegacyReturnCutover;
  const unknownMethod = analyze([
    { id: 201, type: 'قبض', category: 'مرتجع تحصيل', amount: 100, paymentMethod: 'غير معروف', date: '2026-12-24' }
  ]);
  assert.equal(unknownMethod.adjustmentDue, 0);
  assert.equal(unknownMethod.requiresManualReview, true);
  assert.equal(unknownMethod.canSettle, false);
  assert.deepEqual(JSON.parse(JSON.stringify(unknownMethod.unsupportedTransactionIds)), [201]);

  const missingDate = analyze([
    { id: 202, type: 'قبض', category: 'مرتجع تحصيل', amount: 100, paymentMethod: 'نقدي', date: '' }
  ]);
  assert.equal(missingDate.requiresManualReview, true);
  assert.equal(missingDate.canSettle, false);
  assert.deepEqual(JSON.parse(JSON.stringify(missingDate.undatedTransactionIds)), [202]);

  const overDebited = analyze([
    { id: 203, type: 'قبض', category: 'مرتجع تحصيل', amount: 50, paymentMethod: 'نقدي', date: '2026-12-24' },
    { id: 204, type: 'صرف', category: 'استرداد عميل', amount: 80, paymentMethod: 'نقدي', date: '2026-12-23' }
  ]);
  assert.equal(overDebited.cashAdjustmentDue, -30);
  assert.equal(overDebited.requiresManualReview, true);
  assert.equal(overDebited.canSettle, false);
});

test('historical return cutover recognizes an existing settlement and never proposes it twice', () => {
  const sandbox = { window: {}, console };
  vm.runInNewContext(read('js/modules/live-metrics.js'), sandbox);
  const analyze = sandbox.window.BakryLiveMetrics.analyzeLegacyReturnCutover;
  const result = analyze([
    { id: 301, type: 'قبض', category: 'عكس تحصيل قسط', amount: 300, paymentMethod: 'نقدي', date: '2026-12-24' },
    { id: 302, type: 'صرف', category: 'تسوية مرتجعات تاريخية', amount: 300, sourceKind: 'historical-return-cutover-settlement', date: '2026-12-25' }
  ]);
  assert.equal(result.settled, true);
  assert.equal(result.cashAdjustmentDue, 0);
  assert.equal(result.bankAdjustmentDue, 0);
  assert.equal(result.adjustmentDue, 0);
  assert.equal(result.canSettle, false);
  const auditMarked = analyze(
    [{ id: 303, type: 'قبض', category: 'مرتجع تحصيل', amount: 90, paymentMethod: 'نقدي', date: '2026-12-24' }],
    [],
    [{ action: 'تسوية رصيد المرتجعات التاريخية — 25/12/2026',
       legacyReturnCutoverSnapshot: { cutoffDate: '2026-12-25' } }]
  );
  assert.equal(auditMarked.settled, true);
  assert.equal(auditMarked.cashAdjustmentDue, 0);
});

test('historical return cutover settlement is admin-only, idempotent and backed up before one atomic ledger commit', () => {
  const records = read('js/data/moto-db-records.js');
  const start = records.indexOf('async _settleLegacyReturnCutoverUnlocked({');
  const wrapper = records.indexOf('async settleLegacyReturnCutover(...args)', start);
  const end = records.indexOf('async returnLegacyOrphanInvoiceGroup(...args)', wrapper);
  assert.ok(start >= 0 && wrapper > start && end > wrapper);
  const method = records.slice(start, wrapper);
  const publicWrapper = records.slice(wrapper, end);
  assert.match(method, /checkPasswordMatch\?\.\('admin', adminPassword\)/);
  assert.match(method, /analysis\.settled/);
  assert.match(method, /analysis\.requiresManualReview \|\| !analysis\.canSettle/);
  assert.match(method, /expectedCashDebitTransactionIds/);
  assert.match(method, /expectedBankDebitTransactionIds/);
  assert.match(method, /sameIds\(expectedCashDebitIds, currentCashDebitIds\)/);
  assert.match(method, /sameIds\(expectedBankDebitIds, currentBankDebitIds\)/);
  assert.match(method, /backupService\.call\(window\.App\.TreasuryReconciliation\)/);
  assert.match(method, /sourceRowsEdited: false/);
  assert.match(method, /alreadyDeductedCashTransactionIds/);
  assert.match(method, /alreadyDeductedBankTransactionIds/);
  const backupAt = method.indexOf('await backupService.call');
  const commitAt = method.indexOf('getStorageDriver().commitBatch');
  assert.ok(backupAt >= 0 && commitAt > backupAt);
  assert.match(method, /method: 'add'/);
  assert.doesNotMatch(method, /store: 'transactions', method: 'delete'/);
  assert.match(method, /sourceKind: 'historical-return-cutover-settlement'/);
  assert.match(publicWrapper, /this\._withUserMutationLock\(\(\) => this\._settleLegacyReturnCutoverUnlocked\(\.\.\.args\)\)/);
});

test('historical return cutover UI is admin-only, preview-first and requires a password and confirmation', () => {
  const html = read('index.html');
  const controller = read('js/modules/treasury-reconciliation.js');
  assert.match(html, /id="legacy-return-cutover-panel" data-permission="admin"/);
  assert.match(html, /legacy-return-cutover-settle/);
  assert.match(html, /legacy-return-cutover-body/);
  assert.match(controller, /const adminAllowed = typeof currentRole !== 'undefined' && currentRole === 'admin'/);
  assert.match(controller, /cutoverAnalyzer\(transactions, purchases, audits\)/);
  assert.match(controller, /window\.prompt\('أدخل كلمة مرور Admin/);
  assert.match(controller, /BakryDialogs\.confirm/);
  assert.match(controller, /expectedCashDebitTransactionIds: analysis\.cashDebitTransactionIds/);
  assert.match(controller, /expectedBankDebitTransactionIds: analysis\.bankDebitTransactionIds/);
  assert.match(controller, /MotoDB\.settleLegacyReturnCutover/);
  assert.match(controller, /exportLegacyReturnCutover/);
});

test('historical returns review and CSV show both eligible receipts and already-applied payouts', () => {
  const treasury = read('js/modules/treasury-reconciliation.js');
  const html = read('index.html');
  assert.match(treasury, /analysis\.movementTransactions/);
  assert.match(treasury, /row\.type \|\| '—'/);
  assert.match(treasury, /movements\.map\(row => \[/);
  assert.match(treasury, /'نوع الحركة'/);
  assert.match(html, /<th>نوع الحركة<\/th>/);
  assert.match(html, /colspan="8"[^>]*>جارٍ تحميل حركات القبض والصرف التاريخية/);
});

test('historical cutover reports a committed settlement as successful even when display refresh fails', () => {
  const controller = read('js/modules/treasury-reconciliation.js');
  assert.match(controller, /let committed = false/);
  assert.match(controller, /committed = Boolean\(result && \(result\.settled \|\| result\.noAdjustmentRequired \|\| result\.alreadySettled\)\)/);
  assert.match(controller, /تم حفظ التسوية التاريخية بنجاح، لكن حدث خطأ بعد الحفظ/);
  assert.doesNotMatch(controller, /لم يتم حذف أو تعديل أي سند تاريخي/);
});


test('completed-contract page uses the same SQLite snapshot and exact customer IDs as dashboard', () => {
  const source = read('js/modules/fully-paid-customers.js');
  assert.match(source, /MotoDB\.getSnapshot\(\['sales','installments','customers','units','products','transactions'\]\)/);
  assert.match(source, /classifier\.summarizeCustomers\(customers,sales,installments\)/);
  assert.match(source, /stats\.customersWithCompletedContractsIds/);
  assert.match(source, /new Set\(stats\.customersWithCompletedContractsIds\.map\(Number\)\)/);
  assert.match(source, /for\(const sale of sales\)/);
  assert.doesNotMatch(source, /Promise\.all\(\[\s*MotoDB\.getAll\('sales'\)/);
});

test('dashboard and completed-contract page share a disjoint customer-level classification', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(read('js/data/customer-installment-status.js'), sandbox);
  const api = sandbox.window.BakryCustomerInstallmentStatus;
  const customers = [{id:1},{id:2},{id:3},{id:4}];
  const sales = [
    {id:10,customerId:1,type:'Installment',salePrice:100,downpayment:0,remainingAmount:0},
    {id:20,customerId:2,type:'installment',salePrice:100,downpayment:0,remainingAmount:0},
    {id:21,customerId:2,type:'installment',salePrice:100,downpayment:0,remainingAmount:50},
    {id:30,customerId:3,type:'cash',salePrice:75,remainingAmount:0}
  ];
  const installments = [
    {id:100,saleId:10,amount:100,paidAmount:100,status:'paid'},
    {id:200,saleId:20,amount:100,paidAmount:100,status:'paid'},
    {id:210,saleId:21,amount:100,paidAmount:50,status:'partial'}
  ];
  const stats = api.summarizeCustomers(customers,sales,installments);
  assert.equal(stats.customersFullyPaid,1);
  assert.deepEqual(JSON.parse(JSON.stringify(stats.fullyPaidCustomerIds)),[1]);
  assert.deepEqual(JSON.parse(JSON.stringify(stats.remainingCustomerIds)),[2]);
  assert.deepEqual(JSON.parse(JSON.stringify(stats.cashOnlyCustomerIds)),[3]);
  assert.deepEqual(JSON.parse(JSON.stringify(stats.unclassifiedCustomerIds)),[4]);
  assert.equal(stats.classificationIsDisjoint,true);
  assert.equal(stats.classificationDifference,0);
});

test('HF53 page containment preserves HF31 shell geometry and confines overflow to inner tables', () => {
  const css = read('css/bakry-hf38-page-repair.css');
  assert.match(css, /\.main-content,\s*\.content-wrapper,\s*\.main-content \.page,\s*\.main-content \.page\.active/);
  assert.match(css, /overflow-x: auto/);
  assert.match(css, /min-width: 0/);
  assert.doesNotMatch(css, /\.page-title-row\s*\{[^}]*flex-wrap\s*:/s);
  assert.doesNotMatch(css, /\.main-content\s*\{[^}]*max-width\s*:/s);
  assert.doesNotMatch(css, /\.content-wrapper\s*\{[^}]*max-width\s*:/s);
  assert.doesNotMatch(css, /\.sidebar\s*\{/);
  assert.doesNotMatch(css, /width:\s*580px|grid-template-columns:\s*repeat\(2|min-width:\s*130px/);
  assert.doesNotMatch(css, /\.content-wrapper\s*\{[^}]*padding\s*:/s);
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(uncommented, /\.main-content\s*\{[^}]*margin-right\s*:/s);
});

test('dark and blue-gold themes style purchase tabs, credit profile and supplier sales controls', () => {
  const css = read('css/bakry-hf38-page-repair.css');
  for (const theme of ['dark','bluegold']) {
    assert.ok(css.includes(`html[data-theme="${theme}"] .hf31-purchase-tabs button.active`));
    assert.ok(css.includes(`html[data-theme="${theme}"] .hf31-credit-dashboard`));
    assert.ok(css.includes(`html[data-theme="${theme}"] .hf31-supplier-sale-panel input`));
    assert.ok(css.includes(`html[data-theme="${theme}"] .hf31-sale-history-card`));
  }
});

test('local customer lookup matches multiple Arabic name tokens and natural payment questions', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /function normalizedArabicWords/);
  assert.match(source, /matchedNameWords\.length >= 2/);
  assert.match(source, /لم أجد سجل عميل مطابقًا/);
  assert.match(source, /بياناته|بياناتها|حسابه/);
  assert.match(source, /namedPersonDataQuestion/);
  const start = source.indexOf('function explicitlyGeneralQuestion(');
  const end = source.indexOf('function isFollowUpQuestion(', start);
  assert.ok(start >= 0 && end > start);
  const contextDetector = vm.runInNewContext(`(() => { ${source.slice(start, end)}; return needsShowroomContext; })()`);
  assert.equal(contextDetector('محمود دفع كام؟'), true);
  assert.equal(contextDetector('محمود طارق عليه كام؟'), true);
  assert.equal(contextDetector('كم موديل متاح في المخزون؟'), true);
  assert.equal(contextDetector('محمود اشترى امتى؟'), true);
  assert.equal(contextDetector('اشرح معنى المحاسبة بشكل عام'), false);
  assert.equal(contextDetector('ما الفرق بين البيع النقدي والتقسيط؟'), false);
  assert.equal(contextDetector('اشرح قسم المبيعات'), false);
  assert.match(source, /إجمالي المدفوع حسب بيانات العقود/);
  assert.match(source, /إجمالي قيمة العقود المسجل/);
  assert.match(source, /دفع\|دفعته\|سدد\|سدّد\|سداد\|عليه\|عليها/);
});

test('Bakry AI hides private contact numbers for non-admin users and keeps SQLite answers authoritative', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /reveal\(customer\.phone\)/);
  assert.match(source, /reveal\(match\.phone\)/);
  assert.match(source, /reveal\(customer\?\.phone\)/);
  assert.match(source, /maskPlain\(phone\)/);
  assert.match(source, /maskPlain\(address\)/);
  assert.match(source, /reveal\(row\.phone\)/);
  assert.match(source, /currentAiRole\(\)==='admin'.*الهاتف محجوب حسب الصلاحية/);
  assert.match(source, /const reveal = value => adminView/);
  assert.match(source, /currentAiRole\(\)==='admin'/);
  assert.match(source, /الهاتف محجوب حسب الصلاحية/);
  assert.match(source, /async function queryLocalProgramAnswer\(question\)/);
  assert.match(source, /await queryLocalCustomerAnswer\(question\)/);
  assert.doesNotMatch(source, /desktopRequest|dataContext:needsData|verifiedLocalAnswer/);
  assert.doesNotMatch(source, /detailedCustomerAnswer \+ '\\\\n\\\\n'/);
});

test('duplicated HF10 page navigation is removed while central breadcrumbs remain', () => {
  const followup = read('js/modules/hf9-followup-ux.js');
  const navigation = read('js/core/app-navigation.js');
  assert.doesNotMatch(followup, /function decorateBreadcrumbs/);
  assert.doesNotMatch(followup, /hf10-page-nav/);
  assert.match(navigation, /bakry-breadcrumbs/);
});

test('P&L customer-return adjustment excludes supplier returns and is date filtered', () => {
  const source = read('js/modules/live-metrics.js');
  const reports = read('js/modules/reports.js');
  assert.match(source, /function calculateCustomerReturnAdjustments/);
  assert.match(reports, /calculateCustomerReturnAdjustments\(transactions, fromDate, toDate\)/);
  const sandbox = { window: {}, console };
  vm.runInNewContext(source, sandbox);
  const result = sandbox.window.BakryLiveMetrics.calculateCustomerReturnAdjustments([
    { id: 1, type: 'صرف', category: 'عكس تحصيل قسط', amount: 100, date: '2026-12-10', saleId: 10 },
    { id: 2, type: 'صرف', category: 'مرتجع فاتورة', amount: 50, reversedAmount: 10, date: '2026-12-11', saleId: 10 },
    { id: 3, type: 'قبض', category: 'مرتجع مشتريات', amount: 500, date: '2026-12-11', purchaseId: 20 },
    { id: 4, type: 'صرف', category: 'عكس سداد مورد', amount: 30, date: '2026-12-11', supplierId: 4 },
    { id: 5, type: 'صرف', category: 'عكس مقدم بيع', amount: 20, date: '2026-11-30', saleId: 10 }
  ], '2026-12-01', '2026-12-31');
  assert.equal(result.amount, 140);
  assert.equal(result.count, 2);
});


test('Bakry AI resolves a bare Arabic customer name through local clarification and lookup', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.match(source, /function isCustomerNameFollowUp/);
  assert.match(source, /clarificationAsked/);
  assert.match(source, /const customerFollowUpAnswer\s*=\s*needsData\s*&&\s*customerNameFollowUp/);
  assert.match(source, /customerFollowUpAnswer\s*=\s*needsData\s*&&\s*customerNameFollowUp[\s\S]{0,140}queryLocalCustomerAnswer\(question,\s*true\)/);
  assert.match(source, /allowBareName\s*\|\|/);
  assert.match(source, /return words\.every\(word => \/\^\[\\u0600-\\u06FF\]\+\$\/\.test\(word\)\)/);
  assert.doesNotMatch(source, /desktopRequest|\/api\/local-ai\//);
});
