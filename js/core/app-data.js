/* Bakry ERP modular application component. */
Object.assign(App, {
loadAllData: async function() {
        const loadSequence = ++this._dataLoadSequence;
        if (!this.Settings._backupDirectoryStatusLoaded) {
            this.Settings._backupDirectoryStatusLoaded = true;
            this.Settings.refreshBackupDirectoryStatus().catch(error => console.warn('تعذر قراءة حالة مجلد النسخ:', error.message));
        }
        await this.Settings.loadSharedBranchConfiguration();
        const dataSnapshot = await MotoDB.getSnapshot(['products', 'suppliers', 'customers', 'units', 'installments', 'sales']);
        if (loadSequence !== this._dataLoadSequence) return { overdueCount: 0, overdueSum: 0, stale: true };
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
                await MotoDB.updateBatch('units', healedUnits);
            } catch (e) {
                console.error("Failed to migrate units status:", e);
            }
        }

        const savedLocalBranch = localStorage.getItem('motomax_local_branch') || '';
        const localBranch = BRANCHES.includes(savedLocalBranch) ? savedLocalBranch : (BRANCHES[0] || '');
        if (savedLocalBranch && !BRANCHES.includes(savedLocalBranch)) localStorage.removeItem('motomax_local_branch');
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

        document.getElementById('overdue-alerts-count').textContent = overdueCount;
        return { overdueCount, overdueSum };
    }
});
