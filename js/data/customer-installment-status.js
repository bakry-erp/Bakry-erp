/* Bakry ERP V9.4.18 R6.2 HF62 — single source of truth for customer/installment dashboard classifications. */
(() => {
  'use strict';
  const cents = value => Math.round((Number(value) || 0) * 100);
  const normalizedSaleType = sale => String(sale?.type || '').trim().toLowerCase();

  function assessContract(sale, schedule) {
    if (!sale || normalizedSaleType(sale) !== 'installment') {
      return { fullyPaid: false, hasOutstanding: false, inconsistent: false, outstandingCents: 0, issueTypes: [] };
    }

    const rows = Array.isArray(schedule) ? schedule : [];
    const saleTotal = Number(sale.salePrice) || Number(sale.totalAmount) || 0;
    const expectedScheduleCents = Math.max(0, cents(saleTotal) - cents(sale.downpayment || 0));
    const storedRemainingCents = Math.max(0, cents(sale.remainingAmount || 0));

    // An installment contract with an outstanding balance but no repayment rows
    // cannot be reconciled safely and must be surfaced for a human review.
    if (!rows.length) {
      const missingSchedule = storedRemainingCents > 1 && expectedScheduleCents > 1;
      return {
        fullyPaid: false,
        hasOutstanding: storedRemainingCents > 1,
        inconsistent: missingSchedule,
        unresolved: storedRemainingCents <= 1,
        outstandingCents: storedRemainingCents,
        scheduleTotalCents: 0,
        expectedScheduleCents,
        storedRemainingCents,
        scheduledRemainingCents: null,
        balanceDifferenceCents: null,
        balanceMismatch: false,
        scheduleMismatch: false,
        missingSchedule,
        issueTypes: missingSchedule ? ['missing-schedule'] : []
      };
    }

    let outstandingCents = 0;
    let scheduleTotalCents = 0;
    let allPaid = true;
    let unsettledStatus = false;
    for (const inst of rows) {
      const amountCents = Math.max(0, cents(inst.amount));
      let paidAmountCents = inst.paidAmount == null
        ? (String(inst.status || '').toLowerCase() === 'paid' ? amountCents : 0)
        : Math.max(0, cents(inst.paidAmount));
      paidAmountCents = Math.min(amountCents, paidAmountCents);
      const remaining = Math.max(0, amountCents - paidAmountCents);
      scheduleTotalCents += amountCents;
      outstandingCents += remaining;
      if (remaining > 1 || String(inst.status || '').toLowerCase() !== 'paid') allPaid = false;
      if (remaining > 1 || String(inst.status || '').toLowerCase() !== 'paid') unsettledStatus = true;
    }

    const scheduleMismatch = expectedScheduleCents > 1 && Math.abs(scheduleTotalCents - expectedScheduleCents) > 1;
    // A positive balance by itself is normal. It is a problem only when the
    // sale header's remaining amount differs from the unpaid schedule total.
    const balanceDifferenceCents = storedRemainingCents - outstandingCents;
    const balanceMismatch = Math.abs(balanceDifferenceCents) > 1;
    const issueTypes = [];
    if (balanceMismatch) issueTypes.push('balance-mismatch');
    if (scheduleMismatch) issueTypes.push('schedule-total-mismatch');
    const inconsistent = issueTypes.length > 0;
    const fullyPaid = allPaid && outstandingCents <= 1 && storedRemainingCents <= 1 && !inconsistent;
    const hasOutstanding = outstandingCents > 1 || unsettledStatus || storedRemainingCents > 1;

    return {
      fullyPaid,
      hasOutstanding,
      inconsistent,
      unresolved: !fullyPaid && !hasOutstanding,
      outstandingCents: Math.max(outstandingCents, storedRemainingCents),
      scheduledRemainingCents: outstandingCents,
      scheduleTotalCents,
      expectedScheduleCents,
      storedRemainingCents,
      balanceDifferenceCents,
      balanceMismatch,
      scheduleMismatch,
      missingSchedule: false,
      issueTypes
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
    const customersWithCompletedContractsIds = [];
    const cashOnlyCustomerIds = [];
    const unclassifiedCustomerIds = [];
    const unclassifiedReasons = [];
    const noSalesCustomerIds = [];
    const unresolvedInstallmentCustomerIds = [];
    const unknownSaleTypeCustomerIds = [];
    const balanceMismatchCustomerIds = [];
    const balanceMismatchContracts = [];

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
        const contracts = installmentSales.map(sale => ({
          sale,
          assessment: assessContract(sale, schedules.get(Number(sale.id)) || [])
        }));
        if (contracts.some(item => item.assessment.fullyPaid)) customersWithCompletedContractsIds.push(customerId);
        const mismatched = contracts.filter(item => item.assessment.inconsistent);
        if (mismatched.length) {
          balanceMismatchCustomerIds.push(customerId);
          unclassifiedCustomerIds.push(customerId);
          unclassifiedReasons.push({ customerId, reason: 'balance-mismatch' });
          for (const item of mismatched) {
            const sale = item.sale;
            const assessment = item.assessment;
            balanceMismatchContracts.push({
              customerId,
              saleId: Number(sale.id),
              invoiceNo: sale.invoiceNo || sale.id,
              saleDate: sale.saleDate || '',
              issueTypes: assessment.issueTypes || [],
              missingSchedule: Boolean(assessment.missingSchedule),
              storedRemainingCents: assessment.storedRemainingCents,
              scheduledRemainingCents: assessment.scheduledRemainingCents,
              balanceDifferenceCents: assessment.balanceDifferenceCents,
              scheduleTotalCents: assessment.scheduleTotalCents,
              expectedScheduleCents: assessment.expectedScheduleCents
            });
          }
        } else if (contracts.some(item => item.assessment.hasOutstanding)) {
          remainingCustomerIds.push(customerId);
        } else if (contracts.every(item => item.assessment.fullyPaid)) {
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
      customersWithCompletedContracts: customersWithCompletedContractsIds.length,
      customersCashOnly: cashOnlyCustomerIds.length,
      customersUnclassified: unclassifiedCustomerIds.length,
      customersWithoutSales: noSalesCustomerIds.length,
      customersWithUnresolvedInstallments: unresolvedInstallmentCustomerIds.length,
      customersWithUnknownSaleType: unknownSaleTypeCustomerIds.length,
      customersWithBalanceMismatch: balanceMismatchCustomerIds.length,
      balanceMismatchContractCount: balanceMismatchContracts.length,
      orphanSalesCount: orphanSales.length,
      classificationTotal,
      classificationDifference: customerIds.size - classificationTotal,
      classificationIsDisjoint: idsDisjoint.size === classificationTotal,
      remainingCustomerIds,
      fullyPaidCustomerIds,
      customersWithCompletedContractsIds,
      cashOnlyCustomerIds,
      unclassifiedCustomerIds,
      unclassifiedReasons,
      noSalesCustomerIds,
      unresolvedInstallmentCustomerIds,
      unknownSaleTypeCustomerIds,
      balanceMismatchCustomerIds,
      balanceMismatchContracts,
      orphanSales
    };
  }

  window.BakryCustomerInstallmentStatus = Object.freeze({ assessContract, summarizeCustomers });
})();
