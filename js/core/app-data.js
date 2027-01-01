/* Bakry ERP modular application component. */
Object.assign(App, {
loadAllData: async function() {
        if (this._dataSnapshotLoaded && !this._dataSnapshotDirty) return this._dataSnapshotResult || { overdueCount: 0, overdueSum: 0 };
        if (this._dataLoadPromise) return this._dataLoadPromise;
        const loadRevision = Number(this._dataRevision) || 0;
        const loadTask = (async () => {
        if (!this.Settings._backupDirectoryStatusLoaded) {
            this.Settings._backupDirectoryStatusLoaded = true;
            this.Settings.refreshBackupDirectoryStatus().catch(error => console.warn('تعذر قراءة حالة مجلد النسخ:', error.message));
        }
        await this.Settings.loadSharedBranchConfiguration();
        window.BakryLocalPreferences?.requestPersistentStorage?.().catch(() => {});
        const dataSnapshot = await MotoDB.getSnapshot(['products', 'suppliers', 'customers', 'units', 'installments', 'sales']);
        allProducts = dataSnapshot.products;
        allSuppliers = dataSnapshot.suppliers;
        const rawCustomers = dataSnapshot.customers;
        allCustomers = rawCustomers.map(c => ({
            ...c,
            phone: this.Security.decrypt(c.phone),
            nid: this.Security.decrypt(c.nid)
        }));
        const rawUnits = dataSnapshot.units;
        let needsDbMigration = false;
        const healedUnits = rawUnits.map(u => {
            if (u.status === 'غير متاح') {
                u.status = 'متاح';
                needsDbMigration = true;
            }
            return u;
        });
        if (needsDbMigration) {
            try {
                this._suspendDataInvalidation = true;
                await MotoDB.updateBatch('units', healedUnits);
            } catch (e) {
                console.error("Failed to migrate units status:", e);
            } finally {
                this._suspendDataInvalidation = false;
            }
        }

        const savedLocalBranch = await (window.BakryLocalPreferences?.getDefaultBranch(BRANCHES)
            || Promise.resolve(window.BakryTenantStorage?.get('motomax_local_branch') || '')).catch(() => '');
        const localBranch = BRANCHES.includes(savedLocalBranch) ? savedLocalBranch : (BRANCHES[0] || '');
        // Keep an unmatched saved preference until the branch directory is fully repaired;
        // a transient branch read must never reset a user's saved local branch.
        // A branch preference must never rewrite the canonical inventory status.
        // Sales pickers already filter by branch identity; keep availability intact
        // so a returned unit does not flip from available to unavailable on refresh.
        allUnits = healedUnits.map(u => ({
            ...u,
            isOutsideLocalBranch: Boolean(localBranch && u.branch && u.branch !== localBranch)
        }));
        
        // Check overdue installments for count (in-memory update to avoid heavy disk I/O at startup)
        const installments = dataSnapshot.installments;
        // Prime the read cache from the single startup SQLite snapshot so first
        // navigation to Sales/Installments/Search does not immediately reread it.
        this.PageData?.set?.('products', dataSnapshot.products);
        this.PageData?.set?.('suppliers', dataSnapshot.suppliers);
        this.PageData?.set?.('customers', rawCustomers);
        this.PageData?.set?.('units', healedUnits);
        this.PageData?.set?.('installments', installments);
        this.PageData?.set?.('sales', dataSnapshot.sales);
        // Warm the remaining stores used by first-entry business pages without
        // blocking the initial dashboard paint. Navigation joins this same promise.
        this.preloadBusinessPageData().catch(error=>console.warn('تعذر تجهيز بيانات الصفحات مسبقًا:',error));
        const todayStr = getLocalDateISO();
        
        let overdueCount = 0;
        let overdueSum = 0;
        
        installments.forEach(inst => {
            if (inst.status === 'overdue' || (inst.status === 'pending' && inst.dueDate < todayStr)) {
                overdueCount++;
                overdueSum += inst.amount;
                // Mark overdue in-memory for the UI rendering
                if (inst.status === 'pending') {
                    inst.status = 'overdue';
                }
            }
        });
        
        // Check traffic letters overdue count for sidebar badge
        try {
            const sales = dataSnapshot.sales;
            let criticalTrafficCount = 0;
            sales.forEach(s => {
                if (s.traffic_letter_status !== 'received' && s.saleDate) {
                    const bDays = App.Traffic && typeof App.Traffic.calculateBusinessDays === 'function' ? App.Traffic.calculateBusinessDays(s.saleDate, todayStr) : 0;
                    if (bDays >= 12) criticalTrafficCount++;
                }
            });
            const sbTrafficBadge = document.getElementById('sidebar-traffic-badge');
            if (sbTrafficBadge) {
                if (criticalTrafficCount > 0) {
                    sbTrafficBadge.textContent = criticalTrafficCount;
                    sbTrafficBadge.style.display = 'inline-block';
                } else {
                    sbTrafficBadge.style.display = 'none';
                }
            }
        } catch (tErr) {
            console.warn("Traffic badge check warning:", tErr);
        }

        window.BakryLocalBackupCoordinator?.schedule('local-workspace-opened', 12000);
        const result = { overdueCount, overdueSum };
        const countElement = document.getElementById('overdue-alerts-count');
        if (countElement) countElement.textContent = overdueCount;
        this._dataSnapshotResult = result;
        if ((Number(this._dataRevision) || 0) === loadRevision) {
            this._dataSnapshotLoaded = true;
            this._dataSnapshotDirty = false;
        }
        return result;
        })();
        this._dataLoadPromise = loadTask;
        try { return await loadTask; }
        finally { if (this._dataLoadPromise === loadTask) this._dataLoadPromise = null; }
    },


    preloadBusinessPageData: function() {
        const stores = ['transactions','collection_notes','sale_guarantors','guarantors','branches','purchases','purchase_items','supplier_dues','defaults'];
        if (stores.every(name=>this.PageData?.has?.(name))) return Promise.resolve();
        if (this._businessPageWarmupPromise) return this._businessPageWarmupPromise;
        const task = Promise.all(stores.map(async name => [name, await this.PageData.get(name)]))
            .then(entries => Object.fromEntries(entries));
        this._businessPageWarmupPromise = task;
        return task.finally(() => { if (this._businessPageWarmupPromise === task) this._businessPageWarmupPromise = null; });
    },

    loadSalesPageData: async function() {
        if (this._salesPageDataPromise) return this._salesPageDataPromise;
        const loadTask = (async () => {
            await MotoDB.ensureReady();
            if (!this.Settings._backupDirectoryStatusLoaded) {
                this.Settings._backupDirectoryStatusLoaded = true;
                this.Settings.refreshBackupDirectoryStatus().catch(error => console.warn('تعذر قراءة حالة مجلد النسخ:', error.message));
            }
            await this.Settings.loadSharedBranchConfiguration();
            window.BakryLocalPreferences?.requestPersistentStorage?.().catch(() => {});

            // Sales checkout needs master data only. Installments and the full sales
            // history remain lazy-loaded by their own tabs, using revision-aware cache.
            const [products, suppliers, rawCustomers, rawUnits] = await Promise.all([
                this.PageData.get('products'),
                this.PageData.get('suppliers'),
                this.PageData.get('customers'),
                this.PageData.get('units')
            ]);
            allProducts = products;
            allSuppliers = suppliers;
            allCustomers = rawCustomers.map(customer => ({
                ...customer,
                phone: this.Security.decrypt(customer.phone),
                nid: this.Security.decrypt(customer.nid)
            }));

            const needsHealing = rawUnits.filter(unit => unit.status === 'غير متاح');
            let normalizedUnits = rawUnits;
            if (needsHealing.length) {
                normalizedUnits = rawUnits.map(unit => unit.status === 'غير متاح' ? { ...unit, status: 'متاح' } : unit);
                try {
                    this._suspendDataInvalidation = true;
                    await MotoDB.updateBatch('units', needsHealing.map(unit => ({ ...unit, status: 'متاح' })));
                } catch (error) {
                    console.error('Failed to migrate units status:', error);
                    normalizedUnits = rawUnits;
                } finally {
                    this._suspendDataInvalidation = false;
                }
                this.PageData.set('units', normalizedUnits);
            }

            const savedLocalBranch = await (window.BakryLocalPreferences?.getDefaultBranch(BRANCHES)
                || Promise.resolve(window.BakryTenantStorage?.get('motomax_local_branch') || '')).catch(() => '');
            const localBranch = BRANCHES.includes(savedLocalBranch) ? savedLocalBranch : (BRANCHES[0] || '');
            // Keep the inventory status authoritative; branch scoping is metadata,
            // not a status mutation. Checkout independently checks the selected branch.
            allUnits = normalizedUnits.map(unit => ({
                ...unit,
                isOutsideLocalBranch: Boolean(localBranch && unit.branch && unit.branch !== localBranch)
            }));
            window.BakryLocalBackupCoordinator?.schedule('local-workspace-opened', 12000);
            return { products: products.length, suppliers: suppliers.length, customers: rawCustomers.length, units: normalizedUnits.length };
        })();
        this._salesPageDataPromise = loadTask;
        try { return await loadTask; }
        finally { if (this._salesPageDataPromise === loadTask) this._salesPageDataPromise = null; }
    },

    invalidateDataSnapshot: function(storeName) {
        if (this._suspendDataInvalidation) return;
        this.PageData?.invalidate?.(storeName);
        if (storeName === 'branches' && this.Settings?._branchConfigurationLoading) return;
        // Every committed business-table write schedules a debounced full JSON
        // backup in local mode. Cloud tenant partitions are explicitly excluded.
        if (storeName && Array.isArray(MotoDB?.stores) && MotoDB.stores.includes(storeName)) {
            window.BakryLocalBackupCoordinator?.schedule(`store:${storeName}`);
            const auditPage = document.getElementById('inventory-audit-page');
            if (auditPage && !auditPage.classList.contains('active')) window.App?.InventoryAudit?.invalidateCache?.();
        }
        const trackedStores = new Set(['products', 'suppliers', 'customers', 'units', 'installments', 'sales', 'branches']);
        if (storeName && !trackedStores.has(storeName)) return;
        this._dataRevision = (Number(this._dataRevision) || 0) + 1;
        this._dataSnapshotDirty = true;
        if (storeName === 'branches' && this.Settings) this.Settings._branchConfigurationLoaded = false;
    }
});


/* Revision-aware per-store memory cache. SQLite writes invalidate only affected stores;
   cross-tab SQLite notifications do the same without forcing a full workspace reload. */
App.PageData = App.PageData || (() => {
  const cache = new Map();
  const pending = new Map();
  const revisions = new Map();
  function invalidate(store) {
    if (store) {
      const key = String(store);
      revisions.set(key, (revisions.get(key) || 0) + 1);
      cache.delete(key);
      pending.delete(key);
      return;
    }
    cache.clear(); pending.clear();
  }
  function set(store, rows) {
    const key = String(store || '').trim();
    if (!key || !Array.isArray(rows)) return false;
    const revision = (revisions.get(key) || 0) + 1;
    revisions.set(key, revision);
    cache.set(key, { revision, rows });
    pending.delete(key);
    return true;
  }
  async function get(store, options = {}) {
    const key = String(store || '').trim();
    if (!key) throw new TypeError('اسم جدول البيانات مطلوب.');
    const revision = revisions.get(key) || 0;
    const saved = cache.get(key);
    if (!options.force && saved?.revision === revision) return saved.rows.slice();
    if (!options.force && pending.has(key)) return (await pending.get(key)).slice();
    const task = Promise.resolve().then(() => MotoDB.getAll(key)).then(async rows => {
      // A write can invalidate this store while its read is still in flight. Do
      // not stamp old rows with the new revision or poison the fresh cache.
      if ((revisions.get(key) || 0) !== revision) return get(key);
      const result = Array.isArray(rows) ? rows : [];
      cache.set(key, { revision, rows: result });
      return result;
    }).finally(() => { if (pending.get(key) === task) pending.delete(key); });
    pending.set(key, task);
    return (await task).slice();
  }
  window.addEventListener('bakry:sqlite-change', event => {
    const stores = event?.detail?.stores || [];
    if (!stores.length) invalidate(); else stores.forEach(invalidate);
  });
  window.addEventListener('storage', event => {
    if (event.key === 'bakry:desktop-sqlite-change-v1' && event.newValue) {
      try { (JSON.parse(event.newValue).stores || []).forEach(invalidate); } catch (_) { invalidate(); }
    }
  });
  async function getSnapshot(names, options = {}) {
    const selected = [...new Set((Array.isArray(names) ? names : []).map(String).filter(Boolean))];
    if (!selected.length) return Object.create(null);
    if (!options.force && selected.every(name => cache.has(name))) {
      const entries = await Promise.all(selected.map(async name => [name, await get(name)]));
      return Object.fromEntries(entries);
    }
    // A cross-tab or local write may invalidate one of these stores while the
    // SQLite snapshot is being read. Never publish that older snapshot under
    // the newer cache revision; retry those stores through the guarded reader.
    const before = new Map(selected.map(name => [name, revisions.get(name) || 0]));
    const snapshot = await MotoDB.getSnapshot(selected);
    const invalidatedDuringRead = selected.some(name => (revisions.get(name) || 0) !== before.get(name));
    if (invalidatedDuringRead) {
      const fresh = await Promise.all(selected.map(async name => [name, await get(name)]));
      return Object.fromEntries(fresh);
    }
    for (const name of selected) set(name, Array.isArray(snapshot?.[name]) ? snapshot[name] : []);
    return snapshot;
  }
  return Object.freeze({ get, getSnapshot, set, invalidate, clear: () => invalidate(), has: store => cache.has(String(store)), version: store => revisions.get(String(store || '').trim()) || 0 });
})();
