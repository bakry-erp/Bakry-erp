/* Bakry ERP V9.4.17 R6.1 — shared installment completion rules for dashboard and fully-paid page. */
(() => {
  'use strict';
  const cents = value => Math.round((Number(value) || 0) * 100);
  function assessContract(sale, schedule) {
    if (!sale || sale.type !== 'installment') return { fullyPaid: false, hasOutstanding: false, inconsistent: false, outstandingCents: 0 };
    const rows = Array.isArray(schedule) ? schedule : [];
    if (!rows.length) {
      const storedRemaining = Math.max(0, cents(sale.remainingAmount || 0));
      return { fullyPaid: false, hasOutstanding: storedRemaining > 1, inconsistent: false, outstandingCents: storedRemaining, missingSchedule: true };
    }
    let outstandingCents = 0;
    let scheduleTotalCents = 0;
    let allPaid = true;
    let unsettledStatus = false;
    for (const inst of rows) {
      const amountCents = Math.max(0, cents(inst.amount));
      let paidAmountCents = inst.paidAmount == null
        ? (inst.status === 'paid' ? amountCents : 0)
        : Math.max(0, cents(inst.paidAmount));
      paidAmountCents = Math.min(amountCents, paidAmountCents);
      const remaining = Math.max(0, amountCents - paidAmountCents);
      scheduleTotalCents += amountCents;
      outstandingCents += remaining;
      if (remaining > 1 || inst.status !== 'paid') allPaid = false;
      if (remaining > 1 || inst.status !== 'paid') unsettledStatus = true;
    }
    const saleTotal = Number(sale.salePrice) || Number(sale.totalAmount) || 0;
    const expectedScheduleCents = Math.max(0, cents(saleTotal) - cents(sale.downpayment || 0));
    const scheduleMismatch = expectedScheduleCents > 0 && Math.abs(scheduleTotalCents - expectedScheduleCents) > 1;
    const storedRemainingCents = Math.max(0, cents(sale.remainingAmount || 0));
    const balanceMismatch = storedRemainingCents > 1;
    const inconsistent = scheduleMismatch || balanceMismatch;
    const fullyPaid = allPaid && outstandingCents <= 1 && !inconsistent;
    return {
      fullyPaid,
      hasOutstanding: outstandingCents > 1 || unsettledStatus || storedRemainingCents > 1,
      inconsistent,
      outstandingCents: Math.max(outstandingCents, storedRemainingCents),
      scheduleTotalCents,
      expectedScheduleCents,
      storedRemainingCents
    };
  }
  function summarizeCustomers(customers, sales, installments) {
    const customerRows = Array.isArray(customers) ? customers : [];
    const saleRows = Array.isArray(sales) ? sales : [];
    const installmentRows = Array.isArray(installments) ? installments : [];
    const schedules = new Map();
    for (const inst of installmentRows) {
      const key = Number(inst.saleId);
      if (!schedules.has(key)) schedules.set(key, []);
      schedules.get(key).push(inst);
    }
    const byCustomer = new Map();
    for (const sale of saleRows) {
      if (sale.type !== 'installment') continue;
      const customerId = Number(sale.customerId);
      if (!Number.isFinite(customerId) || customerId <= 0) continue;
      if (!byCustomer.has(customerId)) byCustomer.set(customerId, []);
      byCustomer.get(customerId).push(assessContract(sale, schedules.get(Number(sale.id)) || []));
    }
    const remainingIds = [];
    const fullyPaidIds = [];
    for (const customerId of byCustomer.keys()) {
      const contracts = byCustomer.get(customerId);
      if (contracts.some(item => item.hasOutstanding)) remainingIds.push(customerId);
      else if (contracts.length && contracts.every(item => item.fullyPaid)) fullyPaidIds.push(customerId);
    }
    const ids = new Set(customerRows.map(row => Number(row.id)).filter(id => Number.isSafeInteger(id) && id > 0));
    const validRemaining = remainingIds.filter(id => ids.has(id));
    const validPaid = fullyPaidIds.filter(id => ids.has(id) && !validRemaining.includes(id));
    return {
      totalCustomers: ids.size,
      customersWithRemaining: validRemaining.length,
      customersFullyPaid: validPaid.length,
      remainingCustomerIds: validRemaining,
      fullyPaidCustomerIds: validPaid
    };
  }
  window.BakryCustomerInstallmentStatus = Object.freeze({ assessContract, summarizeCustomers });
})();
