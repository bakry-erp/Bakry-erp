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
  const isoDate = value => {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return false;
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return day <= maxDay;
  };
  const addMonths = (iso, offset) => {
    if (!isoDate(iso)) throw new Error('تاريخ أول قسط غير صحيح.');
    const [year, month, day] = iso.split('-').map(Number);
    const first = new Date(Date.UTC(year, month - 1 + offset, 1));
    const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const result = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, lastDay)));
    return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2,'0')}-${String(result.getUTCDate()).padStart(2,'0')}`;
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
  // Custom-plan only: the first installment becomes the recurring target;
  // following rows use the same amount and the final row receives the exact remainder.
  const customFromFirstInstallment = (total, items, firstAmount, firstDate) => {
    const target = toMinor(total);
    const first = toMinor(firstAmount);
    if (!Array.isArray(items) || !items.length) throw new Error('جدول الأقساط فارغ.');
    if (target <= 0 || first <= 0) throw new Error('قيمة المديونية والقسط الأول يجب أن تكون أكبر من صفر.');
    const schedule = items.map((item, index) => ({
      installmentNumber: index + 1,
      amount: 0,
      dueDate: isoDate(item?.dueDate) ? item.dueDate : addMonths(firstDate, index),
      locked: index === 0 ? true : item?.locked === true
    }));
    if (schedule.length === 1) {
      if (first !== target) throw new Error('عند وجود قسط واحد يجب أن تساوي قيمته كامل المديونية.');
      schedule[0].amount = fromMinor(first);
    } else {
      const hasOtherLocked = schedule.slice(1).some(item => item.locked);
      if (hasOtherLocked) {
        schedule[0].amount = fromMinor(first);
        for (let i = 1; i < schedule.length; i++) {
          schedule[i].amount = fromMinor(toMinor(items[i]?.amount || 0));
        }
        const lockedTotal = schedule.filter(item => item.locked).reduce((sum, item) => sum + toMinor(item.amount), 0);
        if (lockedTotal > target) throw new Error('مجموع الأقساط المثبتة أكبر من المديونية. فك تثبيت قسط أو عدّل قيمته.');
        const unlocked = schedule.filter((item, index) => index > 0 && !item.locked);
        if (!unlocked.length) {
          if (lockedTotal !== target) throw new Error('كل الأقساط التالية مثبتة ولا يوجد قسط متاح لتوزيع المتبقي.');
        } else {
          const remaining = target - lockedTotal;
          const baseForUnlocked = first;
          const lastAmount = remaining - baseForUnlocked * (unlocked.length - 1);
          if (lastAmount <= 0) throw new Error('الأقساط المثبتة مع قيمة القسط الأول لا تترك مبلغًا موجبًا للقسط الأخير. عدّل قسطًا أو فك تثبيته.');
          unlocked.forEach((item, index) => {
            item.amount = fromMinor(index === unlocked.length - 1 ? lastAmount : baseForUnlocked);
          });
        }
      } else {
        const last = target - first * (schedule.length - 1);
        if (last <= 0) throw new Error('قيمة القسط الأول كبيرة على عدد الشهور؛ سيصبح القسط الأخير صفرًا أو بالسالب. قلل قيمة القسط الأول أو زِد مدة التقسيط.');
        schedule.forEach((item, index) => { item.amount = fromMinor(index === 0 ? first : index === schedule.length - 1 ? last : first); });
      }
    }
    const validation = validateTotal(schedule, total);
    return { schedule, ...validation, monthly: fromMinor(first), last: schedule[schedule.length - 1].amount, months: schedule.length };
  };
  // Keep every explicitly locked/manual installment unchanged and distribute
  // only the remaining debt across the unlocked installments in exact piastres.
  const redistributeKeepingLocked = (total, items, firstDate) => {
    const target = toMinor(total);
    if (target <= 0) throw new Error('المبلغ المتبقي يجب أن يكون أكبر من صفر.');
    if (!Array.isArray(items) || !items.length) throw new Error('جدول الأقساط فارغ.');
    const schedule = items.map((item, index) => ({
      installmentNumber: index + 1,
      amount: roundMoney(item.amount || 0),
      dueDate: item.locked === true && isoDate(item.dueDate) ? item.dueDate : addMonths(firstDate, index),
      locked: item.locked === true
    }));
    const lockedTotal = schedule.reduce((sum, item) => item.locked ? sum + toMinor(item.amount) : sum, 0);
    const unlocked = schedule.filter(item => !item.locked);
    const remaining = target - lockedTotal;
    if (remaining < 0) throw new Error('مجموع الأقساط المثبتة أكبر من المديونية. فك تثبيت قسط أو عدّل قيمته.');
    if (!unlocked.length) {
      if (remaining !== 0) throw new Error('كل الأقساط مثبتة ولا يوجد قسط متاح لتوزيع الفرق.');
      validateTotal(schedule, total);
      return { schedule, total: fromMinor(target), count: schedule.length, lockedTotal: fromMinor(lockedTotal) };
    }
    if (remaining < unlocked.length) throw new Error('المبلغ المتبقي لا يكفي لتكوين قسط موجب لكل الأقساط غير المثبتة.');
    const base = Math.floor(remaining / unlocked.length);
    let remainder = remaining - base * unlocked.length;
    for (const item of unlocked) {
      const amount = base + (remainder > 0 ? 1 : 0);
      item.amount = fromMinor(amount);
      if (remainder > 0) remainder--;
    }
    validateTotal(schedule, total);
    return { schedule, total: fromMinor(target), count: schedule.length, lockedTotal: fromMinor(lockedTotal) };
  };
  // Custom-plan redistribution only: keep the first installment as the target
  // amount for every unlocked installment except the final remainder row.
  const redistributeCustomKeepingLocked = (total, items, firstDate) => {
    const target = toMinor(total);
    if (target <= 0) throw new Error('المبلغ المتبقي يجب أن يكون أكبر من صفر.');
    if (!Array.isArray(items) || !items.length) throw new Error('جدول الأقساط فارغ.');
    const schedule = items.map((item, index) => ({
      installmentNumber: index + 1,
      amount: roundMoney(item.amount || 0),
      dueDate: item.locked === true && isoDate(item.dueDate) ? item.dueDate : addMonths(firstDate, index),
      locked: item.locked === true
    }));
    if (schedule[0].locked !== true) return redistributeKeepingLocked(total, items, firstDate);
    const lockedTotal = schedule.reduce((sum, item) => item.locked ? sum + toMinor(item.amount) : sum, 0);
    const unlocked = schedule.filter(item => !item.locked);
    const remaining = target - lockedTotal;
    if (remaining < 0) throw new Error('مجموع الأقساط المثبتة أكبر من المديونية. فك تثبيت قسط أو عدّل قيمته.');
    if (!unlocked.length) {
      if (remaining !== 0) throw new Error('كل الأقساط مثبتة ولا يوجد قسط متاح لتوزيع الفرق.');
      validateTotal(schedule, total);
      return { schedule, total: fromMinor(target), count: schedule.length, lockedTotal: fromMinor(lockedTotal) };
    }
    const base = toMinor(schedule[0].amount);
    const finalAmount = remaining - base * (unlocked.length - 1);
    if (finalAmount <= 0) throw new Error('قيمة الأقساط المثبتة مع القسط الأول لا تترك متبقيًا موجبًا للقسط الأخير. عدّل القيم أو فك تثبيت قسط.');
    unlocked.forEach((item, index) => { item.amount = fromMinor(index === unlocked.length - 1 ? finalAmount : base); });
    validateTotal(schedule, total);
    return { schedule, total: fromMinor(target), count: schedule.length, lockedTotal: fromMinor(lockedTotal) };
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
    const transactionTotal = (transactions || []).filter(tx => tx.category === 'قسط شهري' && !tx.reversedAt && !tx.reversedByTransactionId).reduce((sum, tx) => sum + toMinor(tx.amount || 0), 0);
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
  window.BakryInstallmentEngine = Object.freeze({ toMinor, fromMinor, roundMoney, addMonths, byMonths, byMonthly, custom, customFromFirstInstallment, validateTotal, redistributeKeepingLocked, redistributeCustomKeepingLocked, outstanding, paidFromRows, audit });
})();
