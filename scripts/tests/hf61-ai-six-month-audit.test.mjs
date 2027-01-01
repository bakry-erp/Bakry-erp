import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

function loadSixMonthAudit() {
  const source = read('js/modules/six-month-audit.js');
  const context = {
    App: { Security: { decrypt: value => value || '' } },
    window: { BakryDateFields: { formatDate: value => value } },
    console,
    Date,
    Map,
    Set,
    Number,
    String,
    Math
  };
  vm.runInNewContext(source, context, { filename: 'js/modules/six-month-audit.js' });
  return context.App.SixMonthAudit;
}

const customer = { id: 7, code: 'C-7', name: 'محمود طارق', phone: '01000000000' };
const sale = (id, customerId = 7) => ({
  id, customerId, type: 'installment', invoiceNo: 'INV-' + id,
  salePrice: 12000, remainingAmount: 12000, unitId: id
});
const installment = (id, saleId, number, dueDate, amount = 1000, paidAmount = 0, status = 'pending') => ({
  id, saleId, installmentNumber: number, dueDate, amount, paidAmount, status
});

test('six-month cutoff is calendar-exact and excludes anything under six months', () => {
  const audit = loadSixMonthAudit();
  const result = audit.compute(
    [sale(1), sale(2)],
    [
      installment(1, 1, 1, '2026-06-28'),
      installment(2, 2, 1, '2026-06-29')
    ],
    [customer], [{id:1,productId:1},{id:2,productId:1}], [{id:1,brand:'Test'}],
    new Date(2026, 11, 28)
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].invoiceNo, 'INV-1');
  assert.equal(result[0].firstDue, '2026-06-28');
  assert.equal(result[0].months, 6);
});

test('month-end six-month anniversary is calculated with calendar clamping', () => {
  const audit = loadSixMonthAudit();
  const result = audit.compute(
    [sale(1)],
    [installment(1, 1, 1, '2026-08-29', 1000, 0)],
    [customer], [{id:1,productId:1}], [{id:1,brand:'Test'}],
    new Date(2027, 1, 28)
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].months, 6);
});

test('delay starts from the oldest still-unpaid installment after actual paid installments', () => {
  const audit = loadSixMonthAudit();
  const result = audit.compute(
    [sale(1)],
    [
      installment(1, 1, 1, '2026-01-28', 1000, 1000, 'paid'),
      installment(2, 1, 2, '2026-06-28', 1000, 0, 'pending'),
      installment(3, 1, 3, '2026-07-28', 1000, 0, 'pending')
    ],
    [customer], [{id:1,productId:1}], [{id:1,brand:'Test'}],
    new Date(2026, 11, 28)
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].firstDue, '2026-06-28');
  assert.equal(result[0].installmentCount, 2);
  assert.equal(result[0].remaining, 2000);
});

test('partial payment remains outstanding and only the unpaid balance is counted', () => {
  const audit = loadSixMonthAudit();
  const result = audit.compute(
    [sale(1)],
    [installment(1, 1, 1, '2026-06-28', 1000, 250, 'partial')],
    [customer], [{id:1,productId:1}], [{id:1,brand:'Test'}],
    new Date(2026, 11, 28)
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].remaining, 750);
  assert.equal(result[0].installmentCount, 1);
});

test('multiple qualifying contracts remain separate rows for one unique customer', () => {
  const audit=loadSixMonthAudit();
  const result=audit.compute([sale(1),sale(2)],[
    installment(1,1,1,'2026-06-28',1000,0),installment(2,2,1,'2026-05-28',2000,500,'partial')
  ],[customer],[{id:1,productId:1},{id:2,productId:1}],[{id:1,brand:'Test'}],new Date(2026,11,28));
  assert.equal(result.length,2);
  assert.equal(result.map(row=>row.invoiceNo).sort().join(','),'INV-1,INV-2');
  assert.equal(result.reduce((sum,row)=>sum+row.remaining,0),2500);
  assert.equal(new Set(result.map(row=>row.customerId)).size,1);
});

test('future installments, fully paid installments and under-six-month balances are excluded', () => {
  const audit = loadSixMonthAudit();
  const result = audit.compute(
    [sale(1), sale(2), sale(3)],
    [
      installment(1, 1, 1, '2026-06-28', 1000, 1000, 'paid'),
      installment(2, 2, 1, '2026-07-01', 1000, 0),
      installment(3, 3, 1, '2027-01-28', 1000, 0)
    ],
    [customer], [{id:1,productId:1},{id:2,productId:1},{id:3,productId:1}], [{id:1,brand:'Test'}],
    new Date(2026, 11, 28)
  );
  assert.equal(result.length, 0);
});

test('future installments add to debt but cannot start the six-month delay', () => {
  const audit=loadSixMonthAudit();
  const result=audit.compute([sale(1),sale(2)],[
    installment(1,1,1,'2026-06-28',1000,0),installment(2,1,2,'2027-01-28',2000,0),installment(3,2,1,'2027-01-28',3000,0)
  ],[customer],[{id:1,productId:1},{id:2,productId:1}],[{id:1,brand:'Test'}],new Date(2026,11,28));
  assert.equal(result.length,1); assert.equal(result[0].firstDue,'2026-06-28');
  assert.equal(result[0].remaining,3000); assert.equal(result[0].unpaidCount,2);
});

test('one customer only exposes individually eligible contracts', () => {
  const audit=loadSixMonthAudit();
  const result=audit.compute([sale(1),sale(2)],[
    installment(1,1,1,'2026-06-28',1000,0),installment(2,2,1,'2026-10-28',2000,0)
  ],[customer],[{id:1,productId:1},{id:2,productId:1}],[{id:1,brand:'Test'}],new Date(2026,11,28));
  assert.equal(result.length,1); assert.equal(result[0].invoiceNo,'INV-1');
});

test('AI source parses and keeps offline SQLite lookup independent of model readiness', () => {
  const source = read('js/modules/bakry-ai.js');
  assert.doesNotThrow(() => new vm.Script(source, { filename: 'js/modules/bakry-ai.js' }));
  assert.match(source, /async function readLocalStore\(name\)/);
  assert.match(source, /async function queryLocalUnitSupplierAnswer\(question\)/);
  assert.match(source, /function formatLocalAnswerForQuestion\(question, answer\)/);
  assert.match(source, /رقم الهاتف\|رقم الموبايل/);
  assert.match(source, /العنوان\|عنوان/);
  assert.match(source, /function localInstallmentCalculation\(question\)/);
  assert.match(source, /function localInstallmentBalance\(row\)/);
  assert.match(source, /const pageHelpAnswer\s*=\s*!needsData\s*\?\s*localProgramHelpAnswer\(question\)\s*:\s*null/);
  assert.match(source, /async function queryLocalProgramAnswer\(question\)/);
  assert.match(source, /MotoDB\.getAll\(name\)/);
  assert.match(source, /const detailedAnswer=needsData\?await queryLocalProgramAnswer\(question\):null/);
  assert.match(source, /const summary=needsData&&!detailedAnswer/);
});

test('offline installment calculator handles totals, division and arithmetic without a model', () => {
  const source = read('js/modules/bakry-ai.js');
  const start = source.indexOf('function localInstallmentCalculation(question)');
  const end = source.indexOf('\n  function localProgramHelpAnswer', start);
  assert.ok(start >= 0 && end > start, 'local calculator function must be present');
  const snippet = source.slice(start, end);
  const context = {
    normalizeIntentText: value => String(value).toLowerCase()
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[أإآ]/g, 'ا')
  };
  vm.runInNewContext(snippet + '\nthis.calculate = localInstallmentCalculation;', context);
  const toLatin = value => String(value).replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[٬,]/g, '');
  assert.match(toLatin(context.calculate('لو عندي 6 اقساط كل قسط 500')), /3000/);
  assert.match(toLatin(context.calculate('اقسم 12000 على 12 قسط')), /1000/);
  assert.match(toLatin(context.calculate('احسب 10*500')), /5000/);
});

test('customer phone and address questions are routed to local records and formatted narrowly', () => {
  const source = read('js/modules/bakry-ai.js');
  const start = source.indexOf('function needsShowroomContext(question)');
  const end = source.indexOf('\n  function isFollowUpQuestion', start);
  assert.ok(start >= 0 && end > start);
  const needsData = new Function('explicitlyGeneralQuestion',
    source.slice(start, end) + '\nreturn needsShowroomContext;')(() => false);
  assert.equal(needsData('رقم موبايل محمود طارق'), true);
  assert.equal(needsData('رقم هاتف محمود طارق'), true);
  assert.equal(needsData('عنوان محمود طارق'), true);

  const formatStart = source.indexOf('function formatLocalAnswerForQuestion(question, answer)');
  const formatEnd = source.indexOf('\n  async function queryLocalUnitSupplierAnswer', formatStart);
  assert.ok(formatStart >= 0 && formatEnd > formatStart);
  const format = new Function(source.slice(formatStart, formatEnd) +
    '\nreturn formatLocalAnswerForQuestion;')();
  assert.equal(format('رقم موبايل محمود', 'كود العميل: 15 | الهاتف: 01012345678\nالعنوان: شارع النيل'),
    'رقم الهاتف: 01012345678');
  assert.equal(format('عنوان محمود', 'الرقم القومي: 123 | العنوان: شارع النيل'),
    'العنوان: شارع النيل');
});

test('six-month report labels its real unpaid-installment start date', () => {
  const html = read('index.html');
  assert.match(html, /أول قسط غير مسدد/);
  assert.match(html, /بلغ تأخيره الفعلي ستة أشهر تقويمية أو أكثر/);
});
