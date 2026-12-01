/* Exact-money installment calculations and schedule validation for Bakry ERP. */
(() => {
  'use strict';
  const toMinor = value => {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error('قيمة مالية غير صحيحة.');
    const minor = Math.round((number + Number.EPSILON) * 100);
    if (!Number.isSafeInteger(minor)) throw new Error('القيمة المالية أكبر من النطاق المسموح.');
    return minor;
  };
  const fromMinor = value => Number((Number(value || 0) / 100).toFixed(2));
  const roundMoney = value => fromMinor(toMinor(value));
  const isoDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
  const addMonths = (iso, offset) => {
    if (!isoDate(iso)) throw new Error('تاريخ أول قسط غير صحيح.');
    const [year, month, day] = iso.split('-').map(Number);
    const first = new Date(year, month - 1 + offset, 1);
    const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const result = new Date(first.getFullYear(), first.getMonth(), Math.min(day, lastDay));
    return `${result.getFullYear()}-${String(result.getMonth() + 1).padStart(2,'0')}-${String(result.getDate()).padStart(2,'0')}`;
  };
  const attachDates = (amounts, firstDate) => amounts.map((amount, index) => ({
    installmentNumber: index + 1,
    amount: fromMinor(amount),
    dueDate: addMonths(firstDate, index)
  }));
  const validateTotal = (schedule, target) => {
    if (!Array.isArray(schedule) || !schedule.length) throw new Error('جدول الأقساط فارغ.');
    const amounts = schedule.map(item => toMinor(item.amount));
    if (amounts.some(amount => amount <= 0)) throw new Error('قيمة كل قسط يجب أن تكون أكبر من صفر.');
    const sum = amounts.reduce((total, amount) => total + amount, 0);
    const expected = toMinor(target);
    if (sum !== expected) {
      throw new Error(`إجمالي جدول الأقساط (${fromMinor(sum).toLocaleString('ar-EG')} ج.م) لا يساوي المديونية (${fromMinor(expected).toLocaleString('ar-EG')} ج.م). الفرق ${fromMinor(expected - sum).toLocaleString('ar-EG')} ج.م.`);
    }
    for (const item of schedule) if (!isoDate(item.dueDate)) throw new Error('يوجد تاريخ استحقاق غير صحيح داخل الجدول.');
    return { total: fromMinor(sum), count: schedule.length, amounts };
  };
  const byMonths = (total, months, firstDate) => {
    const cents = toMinor(total);
    const count = Math.floor(Number(months));
    if (cents <= 0) throw new Error('المبلغ المتبقي يجب أن يكون أكبر من صفر.');
    if (!Number.isInteger(count) || count < 1 || count > 120) throw new Error('عدد الشهور يجب أن يكون بين 1 و120 شهرًا.');
    // Divide in integer piastres; the last installment receives the exact remainder.
    const base = Math.floor(cents / count);
    const amounts = Array(count).fill(base);
    amounts[count - 1] = cents - base * (count - 1);
    const schedule = attachDates(amounts, firstDate);
    validateTotal(schedule, total);
    return { schedule, monthly: fromMinor(base), last: schedule[count - 1].amount, months: count, total: fromMinor(cents) };
  };
  const byMonthly = (total, monthly, firstDate) => {
    const cents = toMinor(total);
    const per = toMinor(monthly);
    if (cents <= 0 || per <= 0) throw new Error('المبلغ المتبقي وقيمة القسط الشهري يجب أن يكونا أكبر من صفر.');
    const full = Math.floor(cents / per);
    const remainder = cents % per;
    const count = full + (remainder > 0 ? 1 : 0);
    if (count < 1 || count > 120) throw new Error('عدد الأقساط الناتج يجب أن يكون بين 1 و120.');
    const amounts = Array(full).fill(per);
    if (remainder > 0) amounts.push(remainder);
    const schedule = attachDates(amounts, firstDate);
    validateTotal(schedule, total);
    return { schedule, monthly: fromMinor(per), last: schedule[count - 1].amount, months: count, total: fromMinor(cents) };
  };
  const custom = (items, total) => {
    const schedule = (items || []).map((item, index) => ({
      installmentNumber: index + 1,
      amount: roundMoney(item.amount),
      dueDate: String(item.dueDate || '')
    }));
    const validation = validateTotal(schedule, total);
    return { schedule, ...validation, monthly: schedule[0].amount, last: schedule[schedule.length - 1].amount, months: schedule.length };
  };
  const outstanding = rows => (rows || []).reduce((sum, row) => {
    const amount = toMinor(row.amount || 0);
    const paid = row.status === 'paid' && (row.paidAmount === null || row.paidAmount === undefined)
      ? amount : Math.max(0, Math.min(amount, toMinor(row.paidAmount || 0)));
    return sum + Math.max(0, amount - paid);
  }, 0);
  const paidFromRows = rows => (rows || []).reduce((sum, row) => {
    const amount = toMinor(row.amount || 0);
    const paid = row.status === 'paid' && (row.paidAmount === null || row.paidAmount === undefined)
      ? amount : Math.max(0, Math.min(amount, toMinor(row.paidAmount || 0)));
    return sum + paid;
  }, 0);
  const audit = (sale, rows, transactions = []) => {
    const scheduleTotal = (rows || []).reduce((sum, row) => sum + toMinor(row.amount || 0), 0);
    const paidTotal = paidFromRows(rows);
    const computedOutstanding = Math.max(0, scheduleTotal - paidTotal);
    const storedOutstanding = toMinor(sale?.remainingAmount || 0);
    const statusErrors = (rows || []).filter(row => {
      const paid = row.status === 'paid' && (row.paidAmount === null || row.paidAmount === undefined)
        ? toMinor(row.amount || 0) : toMinor(row.paidAmount || 0);
      const amount = toMinor(row.amount || 0);
      return (paid >= amount && row.status !== 'paid') ||
        (paid > 0 && paid < amount && row.status !== 'partial') ||
        (paid === 0 && row.status === 'partial') ||
        (paid < amount && row.status === 'paid');
    });
    const transactionTotal = (transactions || []).filter(tx => tx.category === 'قسط شهري').reduce((sum, tx) => sum + toMinor(tx.amount || 0), 0);
    return {
      saleId: sale?.id ?? null,
      scheduleTotal: fromMinor(scheduleTotal),
      paidTotal: fromMinor(paidTotal),
      computedOutstanding: fromMinor(computedOutstanding),
      storedOutstanding: fromMinor(storedOutstanding),
      transactionTotal: fromMinor(transactionTotal),
      outstandingMismatch: computedOutstanding !== storedOutstanding,
      paidTransactionMismatch: transactionTotal > 0 && transactionTotal !== paidTotal,
      statusErrors: statusErrors.map(row => Number(row.id)),
      valid: computedOutstanding === storedOutstanding && !(transactionTotal > 0 && transactionTotal !== paidTotal) && statusErrors.length === 0
    };
  };
  window.BakryInstallmentEngine = Object.freeze({ toMinor, fromMinor, roundMoney, addMonths, byMonths, byMonthly, custom, validateTotal, outstanding, paidFromRows, audit });
})();
