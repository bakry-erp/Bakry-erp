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

saveAutoBackup: async function() {
        // Run in background with a slight delay to prevent blocking the UI thread
        setTimeout(async () => {
            try {
                if (App.Settings && typeof App.Settings.createLocalBackupSnapshot === 'function' && App.Settings._storageSettings?.backup?.backup_local_enable !== false) {
                    await App.Settings.createLocalBackupSnapshot(false).catch(error => console.warn('Bakry local backup snapshot failed:', error.message));
                }
                const stores = ['customers', 'suppliers', 'products', 'units', 'sales', 'installments', 'transactions', 'audit_logs'];
                const backup = {
                    _meta: {
                        app: 'Moto_ERP',
                        version: '3.0',
                        exportDate: new Date().toISOString(),
                        branding: BRANDING,
                        branches: BRANCHES,
                        exportedBy: 'SystemAutoBackup'
                    }
                };

                for (const store of stores) {
                    backup[store] = await MotoDB.getAll(store);
                }

                const json = JSON.stringify(backup);
                
                if (window.pywebview && window.pywebview.api && window.pywebview.api.save_backup_auto) {
                    window.pywebview.api.save_backup_auto(json).then(res => {
                        if (res && res.success) {
                            console.log("Automatic backup saved successfully.");
                        } else {
                            console.warn("Auto-backup status: ", res);
                        }
                    }).catch(e => {
                        console.error("Error saving automatic backup:", e);
                    });
                } else {
                    // Browser/PWA snapshots are persisted independently in MotoDB's backup_snapshots store.
                    console.info('Bakry ERP browser backup snapshot retained in local IndexedDB.');
                }
            } catch (err) {
                console.error("Auto-backup creation failed:", err);
            }
        }, 100);
    }
});
