/* Bakry ERP modular application component. */
Object.assign(App, {
logActivity: async function(action, details) {
        const eventName = String(action || 'عملية إدارية');
        try {
            const recent = window.__bakryRecentSqliteAudits || [];
            const nowMs = Date.now();
            const equivalentActions = new Map([
                ['حركة خزينة يدوية', 'حركة خزينة'],
                ['حذف فاتورة', 'حذف فاتورة بيع']
            ]);
            const dedupeName = equivalentActions.get(eventName) || eventName;
            const duplicate = recent.find(item => !item.consumed && item.action === dedupeName && (nowMs - Number(item.timestampMs || 0)) <= 8000);
            if (duplicate) {
                duplicate.consumed = true;
                return { saved: true, deduplicated: true, auditId: duplicate.id };
            }

            const now = new Date();
            const dateStr = now.getFullYear() + '-' +
                            String(now.getMonth()+1).padStart(2,'0') + '-' +
                            String(now.getDate()).padStart(2,'0') + ' ' +
                            String(now.getHours()).padStart(2,'0') + ':' +
                            String(now.getMinutes()).padStart(2,'0') + ':' +
                            String(now.getSeconds()).padStart(2,'0');
            let auditRole = 'admin';
            try { if (typeof currentRole !== 'undefined' && currentRole) auditRole = String(currentRole); } catch (_) {}
            try { if (sessionStorage.getItem('motomax_session')) auditRole = String(sessionStorage.getItem('motomax_session')); } catch (_) {}
            const logEntry = {
                timestamp: dateStr,
                user: auditRole,
                accountCategory: auditRole,
                accountType: auditRole,
                role: auditRole,
                action: eventName,
                details: String(details || ''),
                operationOutcome: 'success',
                auditSource: 'application-event'
            };
            await MotoDB.add('audit_logs', logEntry);
            return { saved: true };
        } catch (error) {
            console.error('فشل حفظ سجل تدقيق التطبيق:', error);
            try {
                window.dispatchEvent(new CustomEvent('bakry:audit-write-failed', {
                    detail: { action: eventName, message: String(error?.message || error), occurredAt: new Date().toISOString() }
                }));
            } catch (_) {}
            return { saved: false, error };
        }
    },

saveAutoBackup: function() {
        // Legacy call sites now feed the debounced full local-backup coordinator.
        // It runs only in the standalone local workspace and never touches cloud auth.
        window.BakryLocalBackupCoordinator?.schedule('legacy-save-trigger', 1800);
    }
});
