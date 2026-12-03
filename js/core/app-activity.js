/* Bakry ERP modular application component. */
Object.assign(App, {
logActivity: async function(action, details) {
        try {
            const now = new Date();
            const dateStr = now.getFullYear() + '-' + 
                            String(now.getMonth()+1).padStart(2,'0') + '-' + 
                            String(now.getDate()).padStart(2,'0') + ' ' + 
                            String(now.getHours()).padStart(2,'0') + ':' + 
                            String(now.getMinutes()).padStart(2,'0');
            
            const logEntry = {
                timestamp: dateStr,
                user: currentRole,
                action: action,
                details: details
            };
            
            await MotoDB.add('audit_logs', logEntry);
        } catch (e) {
            console.error("Failed to log activity:", e);
        }
    },

saveAutoBackup: function() {
        // Legacy call sites now feed the debounced full local-backup coordinator.
        // It runs only in the standalone local workspace and never touches cloud auth.
        window.BakryLocalBackupCoordinator?.schedule('legacy-save-trigger', 1800);
    }
});
