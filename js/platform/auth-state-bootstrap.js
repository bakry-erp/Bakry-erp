// Decide before first paint whether an existing per-tab session is being restored.
        // This prevents the login card flashing over the authenticated workspace on reload.
        (function () {
            try {
                const root = document.documentElement;
                const validRoles = ['admin', 'sales', 'accounting', 'viewer'];
                const runtimePolicy = globalThis.window?.BakryRuntimePolicy || globalThis.BakryRuntimePolicy;
                const localOnly = runtimePolicy?.isLocalOnly?.() === true;
                const cloudToken = localOnly ? '' : (sessionStorage.getItem('bakry_tenant_token') || '');
                const sharedTenant = localStorage.getItem('bakry_cloud_session_tenant_id') || '';
                const sharedActivity = Number(localStorage.getItem('bakry_cloud_last_activity_v1')) || 0;
                const sharedCloudSession = !localOnly && /^[0-9a-f-]{36}$/i.test(sharedTenant) && sharedActivity > 0 && (Date.now() - sharedActivity) < 60 * 60 * 1000;
                const localRole = sessionStorage.getItem('motomax_session') || '';
                let sharedLocalRole = '';
                if (localOnly || (!cloudToken && (localStorage.getItem('bakry_login_mode') || 'local') !== 'cloud')) {
                    try {
                        const sharedLocal = JSON.parse(localStorage.getItem('bakry_local_shared_session_v1') || 'null');
                        if (sharedLocal && validRoles.includes(sharedLocal.role)) sharedLocalRole = sharedLocal.role;
                    } catch (_) {}
                }
                if (cloudToken || sharedCloudSession || validRoles.includes(localRole) || validRoles.includes(sharedLocalRole)) {
                    root.classList.add('bakry-auth-pending');
                    root.setAttribute('data-auth-restore', 'pending');
                    // Fail open: a stale session must never hide both the login and app surfaces.
                    globalThis.window?.setTimeout?.(() => {
                        if (root.classList.contains('bakry-auth-pending') && !root.classList.contains('bakry-authenticated')) {
                            root.classList.remove('bakry-auth-pending');
                            root.removeAttribute('data-auth-restore');
                            const overlay = document.getElementById('login-overlay');
                            if (overlay) overlay.style.display = 'flex';
                            const hint = document.getElementById('login-hint');
                            if (hint) { hint.style.display = 'block'; hint.textContent = 'تعذرت استعادة الجلسة تلقائيًا. يمكنك تسجيل الدخول مرة أخرى؛ لم يتم حذف أي بيانات.'; }
                        }
                    }, 22000);
                }
            } catch (_) {}
        })();
