/* Bakry ERP safe three-way merge planner. This module only proposes merges; it never writes data. */
(() => {
  const MISSING = Symbol('missing');
  const STRICT_IDENTITY = new Set(['id', '_cloudUuid', 'tenant_id', 'tenantId']);
  const DEFAULT_PROTECTED = new Set([
    'id', '_cloudUuid', '_cloudRevision', 'tenant_id', 'tenantId',
    'amount', 'total', 'paid', 'remaining', 'balance', 'price', 'cost',
    'payment', 'payment_amount', 'paid_amount', 'installment_amount',
    'quantity', 'stock', 'receipt_no', 'receipt_number', 'invoice_no',
    'sale_id', 'saleId', 'customer_id', 'customerId', 'status'
  ]);

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      Object.prototype.toString.call(value) === '[object Object]';
  }

  function equal(a, b) {
    if (a === MISSING || b === MISSING) return a === b;
    if (Object.is(a, b)) return true;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      return a.every((item, index) => equal(item, b[index]));
    }
    if (!isPlainObject(a) || !isPlainObject(b)) return false;
    const ak = Object.keys(a).sort();
    const bk = Object.keys(b).sort();
    if (ak.length !== bk.length || ak.some((key, index) => key !== bk[index])) return false;
    return ak.every(key => equal(a[key], b[key]));
  }

  function clone(value) {
    if (value === MISSING) return MISSING;
    if (Array.isArray(value)) return value.map(clone);
    if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
    return value;
  }

  function mergeThreeWay({ base, local, remote, protectedFields = DEFAULT_PROTECTED } = {}) {
    if (!isPlainObject(base) || !isPlainObject(local) || !isPlainObject(remote)) {
      return { safe: false, merged: null, conflicts: ['$'], reason: 'invalid_merge_input', merged_paths: [] };
    }
    const protectedSet = protectedFields instanceof Set ? protectedFields : new Set(protectedFields || []);
    const conflicts = [];
    const mergedPaths = [];

    function visit(b, l, r, path) {
      const key = path.split('.').pop();
      if (STRICT_IDENTITY.has(key) && (!equal(l, b) || !equal(r, b))) {
        conflicts.push(path || '$');
        return MISSING;
      }
      // Recurse through objects before whole-object equality shortcuts. This is
      // required to detect a protected identity field changed on one side while
      // allowing unrelated fields in the same record to merge independently.
      const protectedField = protectedSet.has(key);
      if (!protectedField && isPlainObject(b) && isPlainObject(l) && isPlainObject(r)) {
        const result = {};
        const keys = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]);
        for (const child of [...keys].sort()) {
          const value = visit(
            Object.prototype.hasOwnProperty.call(b, child) ? b[child] : MISSING,
            Object.prototype.hasOwnProperty.call(l, child) ? l[child] : MISSING,
            Object.prototype.hasOwnProperty.call(r, child) ? r[child] : MISSING,
            path ? `${path}.${child}` : child
          );
          if (value !== MISSING) result[child] = value;
        }
        return result;
      }
      if (equal(l, b)) { if (!equal(r, b)) mergedPaths.push(path); return clone(r); }
      if (equal(r, b)) { mergedPaths.push(path); return clone(l); }
      if (equal(l, r)) { mergedPaths.push(path); return clone(l); }

      conflicts.push(path || '$');
      return MISSING;
    }

    const merged = visit(base, local, remote, '');
    const safe = conflicts.length === 0 && merged !== MISSING;
    return {
      safe,
      merged: safe ? merged : null,
      conflicts: [...new Set(conflicts)].sort(),
      merged_paths: [...new Set(mergedPaths)].sort(),
      reason: safe ? 'disjoint_or_identical_changes' : 'overlapping_changes_require_review'
    };
  }

  window.BakrySyncMergeEngine = Object.freeze({ mergeThreeWay, defaultProtectedFields: [...DEFAULT_PROTECTED] });
})();
