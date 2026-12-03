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
        allUnits = healedUnits.map(u => {
            if (localBranch && u.branch && u.branch !== localBranch && u.status === 'متاح') {
                return { ...u, status: 'غير متاح' };
            }
            return u;
        });
        
        // Check overdue installments for count (in-memory update to avoid heavy disk I/O at startup)
        const installments = dataSnapshot.installments;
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

    invalidateDataSnapshot: function(storeName) {
        if (this._suspendDataInvalidation) return;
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
