/* Bakry ERP modular application component. */
Object.assign(App, {
applyPermissions: function() {
        const roleAllowed = {
            admin: ['dashboard', 'customers', 'guarantors', 'suppliers', 'products', 'sales', 'installments', 'traffic', 'accounting', 'reports', 'inventory-audit', 'outgoing-register', 'six-month-audit', 'fully-paid-customers', 'settings', 'audit', 'defaults', 'cases', 'purchases', 'customer-credit', 'guarantor-risk', 'unclassified-customers'],
            sales: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'defaults', 'customer-credit', 'unclassified-customers'],
            accounting: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'accounting', 'inventory-audit', 'six-month-audit', 'fully-paid-customers', 'outgoing-register', 'defaults', 'purchases', 'customer-credit', 'guarantor-risk', 'unclassified-customers'],
            viewer: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'accounting', 'reports', 'defaults', 'customer-credit', 'unclassified-customers']
        };

        const allowedList = roleAllowed[currentRole] || roleAllowed['viewer'];

        // 1. Hide/Show Sidebar Links
        const menuItems = document.querySelectorAll('.menu-item');
        menuItems.forEach(item => {
            const tab = item.getAttribute('data-tab');
            if (allowedList.includes(tab)) {
                item.style.display = '';
            } else {
                item.style.display = 'none';
            }
        });

        // Full invoice cancellation is a destructive financial operation and is admin-only.
        document.querySelectorAll('[data-permission="admin"]').forEach(el => {
            el.style.display = currentRole === 'admin' ? '' : 'none';
        });

        // 2. Control Write/Delete/Edit operations based on role
        const writeElements = document.querySelectorAll('[data-permission="write"]');
        writeElements.forEach(el => {
            if (currentRole === 'viewer') {
                el.style.display = 'none'; // Viewer has read-only access
            } else {
                el.style.display = '';
            }
        });

        // Delete buttons: Admin & Accountant if allowed, else Admin ONLY
        const deleteButtons = document.querySelectorAll('.btn-delete-row, [data-permission="delete"]');
        deleteButtons.forEach(btn => {
            const allowAcc = btn.classList.contains('allow-acc-delete') || btn.getAttribute('data-allow-accounting') === 'true';
            if (currentRole === 'admin' || (currentRole === 'accounting' && allowAcc)) {
                btn.style.display = '';
            } else {
                btn.style.display = 'none';
            }
        });

        // Edit buttons: Admin, Accounting, and Sales if allowed, else Admin ONLY (except follow-up note edits)
        const editButtons = document.querySelectorAll('.btn-edit-row, [data-permission="edit"]');
        editButtons.forEach(btn => {
            const allowAcc = btn.classList.contains('allow-acc-edit') || btn.getAttribute('data-allow-accounting') === 'true';
            const isSalesNote = btn.classList.contains('allow-sales-edit');
            if (currentRole === 'admin' || currentRole === 'sales' || isSalesNote || (currentRole === 'accounting' && allowAcc)) {
                btn.style.display = '';
            } else {
                btn.style.display = 'none';
            }
        });

        const menuAudit = document.getElementById('menu-audit');
        if (menuAudit) {
            if (currentRole === 'admin') {
                menuAudit.style.display = '';
            } else {
                menuAudit.style.display = 'none';
            }
        }
        document.querySelectorAll("[data-role-allow]").forEach(el => {
            const allowedRoles = String(el.getAttribute("data-role-allow") || "").split(",").map(role => role.trim()).filter(Boolean);
            el.style.display = allowedRoles.includes(currentRole) ? "" : "none";
        });
        window.BakryLocalLicense?.applyUi?.();
    }
});
