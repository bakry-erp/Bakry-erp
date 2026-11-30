// Decide before first paint whether an existing per-tab session is being restored.
        // This prevents the login card flashing over the authenticated workspace on reload.
        (function () {
            try {
                const root = document.documentElement;
                const validRoles = ['admin', 'sales', 'accounting', 'viewer'];
                const cloudToken = sessionStorage.getItem('bakry_tenant_token') || '';
                const localRole = sessionStorage.getItem('motomax_session') || '';
                if (cloudToken || validRoles.includes(localRole)) {
                    root.classList.add('bakry-auth-pending');
                    root.setAttribute('data-auth-restore', 'pending');
                }
            } catch (_) {}
        })();
