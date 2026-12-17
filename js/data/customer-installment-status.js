/* Bakry ERP V9.4.17 R6.1 — single source of truth for customer/installment dashboard classifications. */
(() => {
  'use strict';
  const cents = value => Math.round((Number(value) || 0) * 100);
  const normalizedSaleType = sale => String(sale?.type || '').trim().toLowerCase();

  function assessContract(sale, schedule) {
    if (!sale || normalizedSaleType(sale) !== 'installment') {
      return { fullyPaid: false, hasOutstanding: false, inconsistent: false, outstandingCents: 0 };
    }
    const rows = Array.isArray(schedule) ? schedule : [];
    if (!rows.length) {
      const storedRemaining = Math.max(0, cents(sale.remainingAmount || 0));
      return {
        fullyPaid: false,
        hasOutstanding: storedRemaining > 1,
        inconsistent: false,
        outstandingCents: storedRemaining,
        missingSchedule: true,
        unresolved: storedRemaining <= 1
      };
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
    const hasOutstanding = outstandingCents > 1 || unsettledStatus || storedRemainingCents > 1;
    return {
      fullyPaid,
      hasOutstanding,
      inconsistent,
      unresolved: !fullyPaid && !hasOutstanding,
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
    const customerIds = new Set(customerRows
      .map(row => Number(row?.id))
      .filter(id => Number.isSafeInteger(id) && id > 0));

    const schedules = new Map();
    for (const inst of installmentRows) {
      const key = Number(inst.saleId);
      if (!Number.isSafeInteger(key) || key <= 0) continue;
      if (!schedules.has(key)) schedules.set(key, []);
      schedules.get(key).push(inst);
    }

    const salesByCustomer = new Map();
    const orphanSales = [];
    for (const sale of saleRows) {
      const customerId = Number(sale?.customerId);
      if (!Number.isSafeInteger(customerId) || customerId <= 0 || !customerIds.has(customerId)) {
        orphanSales.push(Number(sale?.id) || null);
        continue;
      }
      if (!salesByCustomer.has(customerId)) salesByCustomer.set(customerId, []);
      salesByCustomer.get(customerId).push(sale);
    }

    const remainingCustomerIds = [];
    const fullyPaidCustomerIds = [];
    const cashOnlyCustomerIds = [];
    const unclassifiedCustomerIds = [];
    const unclassifiedReasons = [];
    const noSalesCustomerIds = [];
    const unresolvedInstallmentCustomerIds = [];
    const unknownSaleTypeCustomerIds = [];

    for (const customerId of customerIds) {
      const customerSales = salesByCustomer.get(customerId) || [];
      if (!customerSales.length) {
        noSalesCustomerIds.push(customerId);
        unclassifiedCustomerIds.push(customerId);
        unclassifiedReasons.push({ customerId, reason: 'no-sales' });
        continue;
      }

      const installmentSales = customerSales.filter(sale => normalizedSaleType(sale) === 'installment');
      if (installmentSales.length) {
        const contracts = installmentSales.map(sale => assessContract(sale, schedules.get(Number(sale.id)) || []));
        if (contracts.some(item => item.hasOutstanding)) {
          remainingCustomerIds.push(customerId);
        } else if (contracts.every(item => item.fullyPaid)) {
          fullyPaidCustomerIds.push(customerId);
        } else {
          unresolvedInstallmentCustomerIds.push(customerId);
          unclassifiedCustomerIds.push(customerId);
          unclassifiedReasons.push({ customerId, reason: 'unresolved-installment-contract' });
        }
        continue;
      }

      if (customerSales.every(sale => normalizedSaleType(sale) === 'cash')) {
        cashOnlyCustomerIds.push(customerId);
      } else {
        unknownSaleTypeCustomerIds.push(customerId);
        unclassifiedCustomerIds.push(customerId);
        unclassifiedReasons.push({ customerId, reason: 'unknown-sale-type' });
      }
    }

    const classificationTotal = remainingCustomerIds.length + fullyPaidCustomerIds.length
      + cashOnlyCustomerIds.length + unclassifiedCustomerIds.length;
    const idsDisjoint = new Set([
      ...remainingCustomerIds, ...fullyPaidCustomerIds,
      ...cashOnlyCustomerIds, ...unclassifiedCustomerIds
    ]);

    return {
      totalCustomers: customerIds.size,
      customersWithRemaining: remainingCustomerIds.length,
      customersFullyPaid: fullyPaidCustomerIds.length,
      customersCashOnly: cashOnlyCustomerIds.length,
      customersUnclassified: unclassifiedCustomerIds.length,
      customersWithoutSales: noSalesCustomerIds.length,
      customersWithUnresolvedInstallments: unresolvedInstallmentCustomerIds.length,
      customersWithUnknownSaleType: unknownSaleTypeCustomerIds.length,
      orphanSalesCount: orphanSales.length,
      classificationTotal,
      classificationDifference: customerIds.size - classificationTotal,
      classificationIsDisjoint: idsDisjoint.size === classificationTotal,
      remainingCustomerIds,
      fullyPaidCustomerIds,
      cashOnlyCustomerIds,
      unclassifiedCustomerIds,
      unclassifiedReasons,
      noSalesCustomerIds,
      unresolvedInstallmentCustomerIds,
      unknownSaleTypeCustomerIds,
      orphanSales
    };
  }

  window.BakryCustomerInstallmentStatus = Object.freeze({ assessContract, summarizeCustomers });
})();
