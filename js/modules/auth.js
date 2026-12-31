/* Bakry ERP V9.4.21 R6.5 HF65 — Auth business module. Load after js/app.js. */
App.Auth = {
        pendingRole: null,

        checkLicenseStatus: async function() {
            if (window.BakryRuntimePolicy?.isLocalOnly?.()) {
                App.isDemoMode = false;
                const banner=document.getElementById('demo-mode-banner'); if(banner) banner.style.display='none';
                document.body?.classList.remove('has-demo-banner');
                const actBtn=document.getElementById('sidebar-activate-btn'); if(actBtn) actBtn.style.display='none';
                return true;
            }
            try {
                const res = await fetch('/api/license/status');
                const data = await res.json();
                App.isDemoMode = !data.is_licensed;
                App.machineId = data.machine_id;
                
                if (App.isDemoMode) {
                    const banner = document.getElementById('demo-mode-banner');
                    if (banner) banner.style.display = 'flex';
                    document.body.classList.add('has-demo-banner');
                    const actBtn = document.getElementById('sidebar-activate-btn');
                    if (actBtn) actBtn.style.display = 'flex';
                    
                    // Override branding values with generic demo data to hide actual developer data
                    BRANDING.name = "Moto_ERP (نسخة تجريبية)";
                    BRANDING.logo = "";
                    BRANDING.phone = "01012345678";
                    BRANDING.address = "القاهرة، جمهورية مصر العربية";
                    BRANDING.invoiceFooter = "شكراً لتعاملكم معنا. هذه نسخة تجريبية محدودة لعرض إمكانيات نظام Moto_ERP لإدارة المعارض.";
                    BRANDING.receiptFooter = "تحصيل قسط تجريبي - نظام Moto_ERP";
                    
                    // Re-apply to ensure UI is updated with these demo defaults
                    App.Settings.applyBrandingToUI();
                } else {
                    const banner = document.getElementById('demo-mode-banner');
                    if (banner) banner.style.display = 'none';
                    document.body.classList.remove('has-demo-banner');
                    const actBtn = document.getElementById('sidebar-activate-btn');
                    if (actBtn) actBtn.style.display = 'none';
                }
            } catch (err) {
                console.error("Error checking license status:", err);
            }
        },

        openActivationModal: function() {
            const modal=document.getElementById('license-activation-modal');
            if(!modal) { console.error('Activation modal is missing from index.html'); return; }
            const key=document.getElementById('activation-modal-key'); if(key) key.value='';
            const error=document.getElementById('activation-error'); if(error){error.style.display='none';error.textContent='';}
            const success=document.getElementById('activation-success'); if(success){success.style.display='none';success.textContent='';}
            modal.classList.remove('hidden');
        },

        closeActivationModal: function() {
            document.getElementById('license-activation-modal').classList.add('hidden');
        },

        copyActivationHWID: function() { return false; },

        formatActivationKey: function(input) {
            let val = input.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
            let formatted = [];
            for (let i = 0; i < val.length; i += 4) {
                formatted.push(val.substring(i, i + 4));
            }
            input.value = formatted.join('-');
        },

        submitActivation: async function(e) {
            e.preventDefault();
            if (window.BakryRuntimePolicy?.isLocalOnly?.()) {
                const message='تفعيل المنشأة السحابي متوقف في وضع التشغيل المحلي. أكواد الاشتراك المحلية تُدار من أداة الترخيص المحلية.';
                const errorNode=document.getElementById('activation-error'); if(errorNode){errorNode.textContent=message;errorNode.style.display='block';}
                return false;
            }
            const errorEl=document.getElementById('activation-error');
            const successEl=document.getElementById('activation-success');
            if(errorEl){errorEl.style.display='none';errorEl.textContent='';} if(successEl){successEl.style.display='none';successEl.textContent='';}
            const code=document.getElementById('activation-modal-key').value.trim();
            const tenantName=document.getElementById('activation-tenant-name').value.trim();
            const adminUsername=document.getElementById('activation-admin-username').value.trim();
            const adminPassword=document.getElementById('activation-admin-password').value;
            try {
                const apiBase=CloudSync.normalizeBase(CloudSync.getConfiguredApiBase());
                if(code.length<15||tenantName.length<2||adminUsername.length<3||adminPassword.length<10) throw new Error('تأكد من إدخال كود صحيح واسم المنشأة واسم مدير وكلمة مرور لا تقل عن 10 أحرف.');
                const response=await fetch(`${apiBase}/api/license/activate`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,tenantName,adminUsername,adminPassword})});
                let result=await response.json().catch(()=>({}));
                if(!response.ok) throw new Error(({tenant_name_already_exists:'اسم المنشأة مستخدم بالفعل. اختر اسمًا مختلفًا أو راجع سجل المنشآت دون حذف بيانات.',invalid_or_used_code:'كود الاشتراك غير صحيح أو سبق استخدامه.',invalid_activation_details:'بيانات التفعيل غير مكتملة أو كلمة المرور لا تحقق الشروط.',subscription_schema_not_migrated:'قاعدة بيانات الاشتراكات غير مجهزة على السيرفر.'})[result.error]||result.error||'تعذر تفعيل الاشتراك.');
                localStorage.setItem('bakry_api_base_url',apiBase);
                localStorage.setItem('bakry_tenant_slug',result.tenant.slug);
                localStorage.setItem('bakry_tenant_username',adminUsername);
                localStorage.setItem('bakry_login_mode','cloud');
                document.getElementById('login-tenant-slug').value=result.tenant.slug;
                document.getElementById('login-cloud-username').value=adminUsername;
                document.getElementById('login-mode-select').value='cloud';
                this.closeActivationModal();
                try {
                    await MotoDB.ensureReady();
                    const deviceId=CloudSync.getDeviceIdentity();
                    const deviceLabel=CloudSync.getDeviceLabel();
                    const deviceLogin=await fetch(`${apiBase}/api/auth/tenant-login`,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({tenantSlug:result.tenant.slug,username:adminUsername,password:adminPassword,device_id:deviceId,device_label:deviceLabel})});
                    const deviceSession=await deviceLogin.json().catch(()=>({}));
                    if(!deviceLogin.ok || !deviceSession.token) throw new Error(deviceSession.error||`تعذر تسجيل الجهاز بعد التفعيل (HTTP ${deviceLogin.status}). الحساب تم إنشاؤه بالفعل ويمكنك تسجيل الدخول من الشاشة الرئيسية.`);
                    result={...result,...deviceSession};
                    result.tenant.device_id=result.device_id||deviceSession.tenant?.device_id||deviceId;
                    result.tenant.device_mode=result.device_mode||deviceSession.tenant?.device_mode||'cloud_only';
                    localStorage.setItem('bakry_device_identity_v1',deviceId);
                    localStorage.setItem('bakry_cloud_device_mode',result.tenant.device_mode);
                    if(result.tenant.device_mode==='primary') localStorage.setItem('bakry_paired_tenant_id',String(result.tenant.id));
                    else localStorage.removeItem('bakry_paired_tenant_id');
                    sessionStorage.setItem('bakry_tenant_token',result.token);
                    sessionStorage.setItem('motomax_session','admin');
                    await MotoDB.selectTenantPartition(result.tenant.id, result.tenant.data_generation);
                    CloudSync.configure({apiBase,token:result.token,user:result.user,tenant:result.tenant,deviceMode:result.tenant.device_mode,sessionMode:result.tenant.device_mode==='primary'?'primary':'cloud'});
                    await CloudSync.persistCloudSession(result.refresh_token,{paired:result.tenant.device_mode==='primary'});
                    await App.switchTab('dashboard');
                    CloudSync.bootstrap().catch(error=>CloudSync.setError(error.message));
                    CloudSync.startPolling();
                    window.BakryAuthSessionCoordinator?.start();
                    // Activation/login must never depend on a backup destination such as R2.
                    setTimeout(() => App.Settings.runAutomaticBackups({ silent: true }).catch(error => console.warn('Bakry automatic backup:', error.message)), 30000);
                    document.documentElement.classList.add('bakry-authenticated');
                    document.getElementById('app-wrapper')?.setAttribute('aria-hidden','false');
                    const loginOverlay=document.getElementById('login-overlay');if(loginOverlay)loginOverlay.style.display='none';
                    alert(`تم إنشاء المنشأة وتفعيل الاشتراك بنجاح.
كود المنشأة: ${result.tenant.slug}
اسم المستخدم: ${adminUsername}
احتفظ بكود المنشأة؛ ستحتاج إليه عند الدخول من أي جهاز.`);
                } catch(syncError) {
                    // The activation has already committed on the server. Keep its token and credentials.
                    const hint=document.getElementById('login-hint');
                    if(hint){hint.style.display='block';hint.textContent=`تم إنشاء المنشأة وتفعيل الاشتراك بالفعل، لكن تعذر إكمال مزامنة البيانات الآن: ${syncError.message}. بياناتك المحلية لم تُحذف؛ سجّل الدخول سحابيًا مرة أخرى بعد معالجة الاتصال.`;}
                    document.getElementById('login-mode-select').value='cloud';
                    this.onLoginModeChange('cloud');
                    const slug=document.getElementById('login-tenant-slug');if(slug)slug.value=result.tenant.slug;
                    const user=document.getElementById('login-cloud-username');if(user)user.value=adminUsername;
                    this.closeActivationModal();
                }
            } catch(error) {
                console.error('Subscription activation failed:',error);
                if(errorEl){errorEl.textContent=error.message||'حدث خطأ أثناء التفعيل.';errorEl.style.display='block';} else alert(error.message||'حدث خطأ أثناء التفعيل.');
            }
        },

        normalizePassword: function(input) {
            if (!input) return '';
            let s = input.toString();
            // Convert Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩) to standard ASCII digits
            s = s.replace(/[\u0660-\u0669]/g, d => (d.charCodeAt(0) - 1632).toString());
            // Convert Eastern Arabic-Indic / Persian digits (۰۱۲۳۴۵۶۷۸۹) to standard ASCII digits
            s = s.replace(/[\u06F0-\u06F9]/g, d => (d.charCodeAt(0) - 1776).toString());
            // Remove zero-width spaces, directional marks, and whitespace
            s = s.replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\s]/g, '');
            return s.trim();
        },

        checkPasswordMatch: function(role, input) {
            const clean = this.normalizePassword(input);
            if (!clean) return false;
            
            const localLicense = window.BakryLocalLicense;
            const localMode = localLicense?.shouldEnforceLocalMode?.() === true;
            const licenseState = localLicense?.getStatus?.() || { state: 'uninitialized' };
            // A failed SQLite read is not proof that the subscription is missing.
            // Do not silently switch the expected password to the demo/read-only PIN.
            if (localMode && ['uninitialized','storage-unavailable','verification-unavailable'].includes(licenseState.state)
                && !localLicense?.canWriteSync?.()) return false;
            const confirmedReadOnlyStates = new Set(['missing','expired','tampered','device-mismatch','clock-integrity-failed','integrity-key-missing','clock-tampered','clock-rollback','invalid-date']);
            const localNoLicense = localMode && !licenseState.active && confirmedReadOnlyStates.has(String(licenseState.state || ''));
            const expected = this.normalizePassword(localNoLicense ? '123456' : (PWD_CONFIG[role] || '123456'));
            return (clean === expected);
        },

        togglePasswordVisibility: function(inputId, iconId) {
            const input = document.getElementById(inputId);
            const icon = document.getElementById(iconId);
            if (!input) return;
            if (input.type === 'password') {
                input.type = 'text';
                if (icon) icon.className = 'fa-solid fa-eye-slash';
            } else {
                input.type = 'password';
                if (icon) icon.className = 'fa-solid fa-eye';
            }
        },

        init: async function() {
            let localLicenseStatus = null;
            try { localLicenseStatus = await window.BakryLocalLicense?.initialize?.(); }
            catch (licenseError) { console.warn('تعذر التحقق من الترخيص المحلي عند بدء التشغيل:', licenseError?.message || licenseError); }
            const localOnly = window.BakryRuntimePolicy?.isLocalOnly?.() === true;
            if (localOnly) { window.BakryRuntimePolicy.enforceLocalMode(); CloudSync?.stop?.(); }
            let cloudToken = localOnly ? '' : sessionStorage.getItem('bakry_tenant_token');
            const retryCloudLogin = !localOnly && sessionStorage.getItem('bakry_cloud_restore_retry_required') === '1';
            if (!localOnly && !cloudToken && !retryCloudLogin && CloudSync.restoreSharedSession) {
                try {
                    const sharedRestored = await CloudSync.restoreSharedSession();
                    if (sharedRestored) cloudToken = sessionStorage.getItem('bakry_tenant_token');
                    else if (['tenant_idle_timeout','tenant_session_invalid','refresh_session_invalid','refresh_token_invalid','tenant_device_revoked'].includes(CloudSync.lastRefreshError)) {
                        await window.BakryAuthSessionCoordinator?.expire(CloudSync.lastRefreshError === 'tenant_idle_timeout' ? 'idle' : 'logout');
                    }
                } catch (sharedRestoreError) {
                    console.warn('تعذر استعادة جلسة Bakry المشتركة بين التبويبات:', sharedRestoreError?.message || sharedRestoreError);
                }
            }
            if (retryCloudLogin) sessionStorage.removeItem('bakry_cloud_restore_retry_required');
            const restoreWithTimeout = (task, ms, label) => {
                let timer;
                return Promise.race([
                    Promise.resolve().then(task),
                    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })
                ]).finally(() => clearTimeout(timer));
            };
            if (!localOnly && cloudToken && !retryCloudLogin) {
                const diagnostics=window.BakryLoginDiagnostics;
                let sessionValidated = false;
                let validatedSession = null;
                diagnostics?.start('cloud_restore');
                try {
                    const apiBase = CloudSync.getConfiguredApiBase();
                    const pairedTenantId = localStorage.getItem('bakry_paired_tenant_id');
                    CloudSync.configure({apiBase,token:cloudToken,user:null,tenant:null,sessionMode:'cloud',deviceMode:localStorage.getItem('bakry_cloud_device_mode')||'cloud_only'});
                    diagnostics?.stage('restore_validate_session');
                    const me = await restoreWithTimeout(() => CloudSync.validateSession(), 20000, 'انتهت مهلة التحقق من الجلسة السحابية. تأكد من اتصال الإنترنت ثم سجّل الدخول مرة أخرى.');
                    sessionValidated = true;
                    validatedSession = me;
                    localStorage.setItem('bakry_login_mode', 'cloud');
                    CloudSync.user = me.user;
                    CloudSync.tenant = me.tenant;
                    CloudSync.deviceMode = me.tenant?.device_mode || 'cloud_only';
                    CloudSync.sessionMode = CloudSync.deviceMode==='primary'?'primary':'cloud';
                    localStorage.setItem('bakry_cloud_device_mode',CloudSync.deviceMode);
                    if(me.tenant?.device_id) localStorage.setItem('bakry_device_identity_v1',String(me.tenant.device_id));
                    if(CloudSync.deviceMode==='primary') localStorage.setItem('bakry_paired_tenant_id',String(me.tenant.id));
                    else localStorage.removeItem('bakry_paired_tenant_id');
                    await restoreWithTimeout(() => MotoDB.selectTenantPartition(me.tenant.id, me.tenant.data_generation), 30000, 'تعذر تجهيز مساحة التخزين المنفصلة للمنشأة. لم يتم دمج بيانات أي منشأة.');
                    await CloudSync.rememberSharedSession?.(cloudToken, me.user, me.tenant, 28800);
                    CloudSync.initialSyncReady=false; // bootstrap checks cursor + interrupted initial-sync marker atomically under the shared lock.
                    CloudSync.updateTrialBanner();
                    currentRole = me.user.role;
                    sessionStorage.setItem('motomax_session',currentRole);
                    diagnostics?.stage('restore_cloud_bootstrap');
                    await restoreWithTimeout(() => App.switchTab((location.hash||'').replace(/^#/,'') || localStorage.getItem('bakry_last_route') || 'dashboard'), 25000, 'تمت استعادة الحساب، لكن فتح لوحة التحكم تأخر. أعد تحميل الصفحة.');
                    CloudSync.bootstrap().then(()=>diagnostics?.stage('restore_cloud_bootstrap_completed')).catch(error=>{
                      CloudSync.setError(error.message);
                      diagnostics?.record('background_cloud_bootstrap_failed',{error_code:error.code||error.name||'Error',request_id:error.requestId||''});
                    });
                    CloudSync.startPolling();
                    window.BakryAuthSessionCoordinator?.start();
                    diagnostics?.finish(true, null, {mode:'cloud_restore'});
                    document.documentElement.classList.add('bakry-authenticated');
                    document.documentElement.classList.remove('bakry-auth-pending');
                    document.documentElement.removeAttribute('data-auth-restore');
                    document.getElementById('app-wrapper')?.setAttribute('aria-hidden','false');
                    const overlay=document.getElementById('login-overlay'); if(overlay) overlay.style.display='none';
                    App.Settings.applyBrandingToUI();
                    // Backups must never block restoring an already authenticated session.
                    setTimeout(() => App.Settings.runAutomaticBackups({ silent: true }).catch(error => console.warn('Bakry automatic backup:', error.message)), 30000);
                    return true;
                } catch(error) {
                    console.error('Cloud session restore failed:',error);
                    CloudSync.stop();
                    if (error?.payload?.error === 'tenant_idle_timeout') await window.BakryAuthSessionCoordinator?.expire('idle');
                    if (sessionValidated) {
                        // A valid credential followed by a bootstrap/storage failure is
                        // not an invalid login. Keep the token for diagnostics, but skip
                        // one automatic restore on the next reload so the cloud form is
                        // shown instead of silently falling back to local mode.
                        sessionStorage.setItem('bakry_cloud_restore_retry_required', '1');
                        localStorage.setItem('bakry_login_mode', 'cloud');
                        if (validatedSession?.tenant?.slug) localStorage.setItem('bakry_tenant_slug', validatedSession.tenant.slug);
                        if (validatedSession?.user?.username) localStorage.setItem('bakry_tenant_username', validatedSession.user.username);
                    } else {
                        sessionStorage.removeItem('bakry_tenant_token');
                        sessionStorage.removeItem('bakry_cloud_restore_retry_required');
                    }
                    sessionStorage.removeItem('motomax_session');
                    document.documentElement.classList.remove('bakry-auth-pending');
                    document.documentElement.removeAttribute('data-auth-restore');
                    const modeSelect=document.getElementById('login-mode-select');
                    if (sessionValidated && modeSelect) { modeSelect.value='cloud'; this.onLoginModeChange('cloud'); }
                    const hint=document.getElementById('login-hint');
                    diagnostics?.finish(false,error,{mode:'cloud_restore',stage:'restore'});
                    if(hint){hint.style.display='block';hint.textContent=error.message||'تعذر استعادة الجلسة السحابية.';diagnostics?.attachDownloadButton(hint);}
                    const overlay=document.getElementById('login-overlay'); if(overlay) overlay.style.display='flex';
                    document.documentElement.classList.remove('bakry-authenticated');
                    document.getElementById('app-wrapper')?.setAttribute('aria-hidden','true');
                    return false;
                }
            }
            if (localOnly && ['storage-unavailable','uninitialized'].includes(String(localLicenseStatus?.state || '')) && window.BakryLocalSession?.read?.()) {
                const hint = document.getElementById('login-hint');
                if (hint) { hint.textContent = 'تعذر الاتصال مؤقتًا بقاعدة SQLite للتحقق من الاشتراك. لم يتم اعتبار اشتراكك غير مفعل ولم يتم حذف أي بيانات. أعد المحاولة بعد لحظات.'; hint.style.display = 'block'; }
                document.documentElement.classList.remove('bakry-auth-pending');
                document.documentElement.removeAttribute('data-auth-restore');
                const overlay = document.getElementById('login-overlay'); if (overlay) overlay.style.display = 'flex';
                document.getElementById('app-wrapper')?.setAttribute('aria-hidden','true');
                return false;
            }
            // In local-only mode, the shared timestamped record is authoritative.
            // A stale per-tab sessionStorage value must never restore a session.
            let session = localOnly ? (window.BakryLocalSession?.read?.() || '') : sessionStorage.getItem('motomax_session');
            if (localOnly && !session) sessionStorage.removeItem('motomax_session');
            if (!session && !localOnly && (localStorage.getItem('bakry_login_mode') || 'local') !== 'cloud') {
                session = window.BakryLocalSession?.read?.() || '';
                if (session) sessionStorage.setItem('motomax_session', session);
            }
            if (session) {
                // Migrate existing local-only tab sessions to a same-origin shared
                // local session so a newly opened tab can restore the same role.
                if (!CloudSync?.isActive?.()) window.BakryLocalSession?.write?.(session);
                const savedDeviceMode=localOnly ? 'unregistered' : (localStorage.getItem('bakry_cloud_device_mode')||'unregistered');
                const pairedTenantId=!localOnly && savedDeviceMode==='primary'?localStorage.getItem('bakry_paired_tenant_id'):null;
                if (pairedTenantId) await restoreWithTimeout(() => MotoDB.selectTenantPartition(pairedTenantId, null), 18000, 'تعذر تحديد مساحة المنشأة المرتبطة بالمزامنة. لم يتم حذف أي بيانات.');
                else { localStorage.removeItem('bakry_paired_tenant_id'); await restoreWithTimeout(() => MotoDB.selectLocalPartition(), 18000, 'تعذر تحديد مساحة التخزين المحلية الآمنة. لم يتم حذف أي بيانات.'); }
                await restoreWithTimeout(() => MotoDB.ensureReady(), 35000, 'تأخر استعادة اتصال SQLite أثناء انتقال الملكية بين التبويبات. أعد المحاولة بعد لحظات؛ لم يتم حذف أي بيانات.');
                // Hydrate device-local showroom identity before the sidebar/page becomes visible.
                await restoreWithTimeout(() => App.Settings.loadSharedBranchConfiguration(), 12000, 'تعذر تحميل هوية المعرض المحلية. لم يتم تغيير أي بيانات؛ أعد المحاولة.');
                App.Settings.applyBrandingToUI();
                if (pairedTenantId) {
                    const storedSubscription = await MotoDB.getMeta('cloud_subscription').catch(()=>null);
                    let parsedSubscription = storedSubscription;
                    if (typeof storedSubscription === 'string') { try { parsedSubscription = JSON.parse(storedSubscription); } catch (_) { parsedSubscription = null; } }
                    if (parsedSubscription) { CloudSync.tenant = { id: pairedTenantId, subscription: parsedSubscription }; CloudSync.updateTrialBanner?.(); }
                }
                currentRole = session;
                const roleSelect=document.getElementById('role-select'); if(roleSelect) roleSelect.value=currentRole;
                App.switchUserRole(currentRole,true);
                const savedRoute=localStorage.getItem('bakry_last_route')||'';
                const hashRoute=(location.hash||'').replace(/^#/,'');
                const route=(hashRoute&&document.getElementById(hashRoute+'-page'))?hashRoute:savedRoute;
                await restoreWithTimeout(() => App.switchTab(route&&document.getElementById(route+'-page')?route:'dashboard'), 25000, 'تم فتح الجلسة المحلية، لكن تجهيز الشاشة تأخر. أعد تحميل الصفحة؛ بياناتك لم تُحذف.');
                if (pairedTenantId) {
                    setTimeout(async () => {
                        try {
                            const restored = await CloudSync.restorePairedSession(pairedTenantId, currentRole);
                            if (restored) { await CloudSync.bootstrap(); CloudSync.startPolling(); }
                            else CloudSync.enablePairedRetry(pairedTenantId, currentRole);
                        } catch (error) { CloudSync.setError(error.message); CloudSync.enablePairedRetry(pairedTenantId, currentRole); }
                    }, 100);
                }
                if(currentRole==='admin') setTimeout(() => App.Settings.runAutomaticBackups({ silent: true }).catch(error => console.warn('Bakry automatic backup:', error.message)), 30000);
                document.documentElement.classList.add('bakry-authenticated');
                document.documentElement.classList.remove('bakry-auth-pending');
                document.documentElement.removeAttribute('data-auth-restore');
                document.getElementById('app-wrapper')?.setAttribute('aria-hidden','false');
                const overlay=document.getElementById('login-overlay'); if(overlay) overlay.style.display='none';
                return true;
            }
            document.documentElement.classList.remove('bakry-authenticated');
            document.documentElement.classList.remove('bakry-auth-pending');
            document.documentElement.removeAttribute('data-auth-restore');
            document.getElementById('app-wrapper')?.setAttribute('aria-hidden','true');
            const overlay=document.getElementById('login-overlay'); if(overlay) overlay.style.display='flex';
            this.onLoginRoleChange('admin');
            const modeSelect=document.getElementById('login-mode-select');
            const apiBase=CloudSync.getConfiguredApiBase();
            const preferredMode=localOnly ? 'local' : (localStorage.getItem('bakry_login_mode')||'local');
            if(modeSelect) modeSelect.value=(preferredMode==='cloud'&&apiBase)?'cloud':'local';
            const slugField=document.getElementById('login-tenant-slug'); if(slugField) slugField.value=localStorage.getItem('bakry_tenant_slug')||'';
            const userField=document.getElementById('login-cloud-username'); if(userField) userField.value=localStorage.getItem('bakry_tenant_username')||'';
            this.onLoginModeChange(modeSelect?.value||'local');
            return false;
        },

        onLoginModeChange: function(mode) {
            if (window.BakryRuntimePolicy?.isLocalOnly?.()) { mode = 'local'; window.BakryRuntimePolicy.enforceLocalMode(); }
            const cloud = mode === 'cloud';
            const cloudFields=document.getElementById('login-cloud-fields');
            const localFields=document.getElementById('login-local-role-fields');
            if(cloudFields) cloudFields.style.display=cloud?'block':'none';
            if(localFields) localFields.style.display=cloud?'none':'block';
            const localActivationButton=document.getElementById('login-local-activate-btn');
            const cloudCreateButton=document.getElementById('login-cloud-create-btn');
            if(localActivationButton) localActivationButton.style.display=cloud?'none':'';
            if(cloudCreateButton) cloudCreateButton.style.display=cloud?'':'none';
            const label=document.querySelector('label[for="login-password"]');
            if(label) label.innerHTML='<i class="fa-solid fa-lock"></i> كلمة المرور:';
            try { localStorage.setItem('bakry_login_mode',mode); } catch(_) {}
            if (cloud && window.CloudSync) {
                // Warm the configured Cloudflare API while the user enters credentials; never block the UI.
                CloudSync.prewarm(CloudSync.getConfiguredApiBase());
            }
            const hint=document.getElementById('login-hint');
            if(hint){hint.style.display='none';hint.textContent='';hint.classList.remove('is-visible');hint.querySelector?.('[data-bakry-diagnostics-download]')?.remove();}
            const passwordInput=document.getElementById('login-password');
            if(passwordInput) passwordInput.setAttribute('autocomplete','off');
            window.BakryLocalLicense?.initialize?.().catch?.(error => console.warn('Local license UI refresh:', error));
        },

        onLoginRoleChange: function(role) {
            const hint = document.getElementById('login-hint');
            if (hint) hint.textContent = "";
        },

        login: function(e) { if (!window.BakryLoginController) throw new Error('تعذر تحميل وحدة تسجيل الدخول. حدّث الصفحة ثم حاول مرة أخرى.'); return window.BakryLoginController.login.call(this, e); },

        logout: async function() {
            if(await BakryDialogs.confirm('هل تريد تسجيل الخروج من النظام وتأمين الشاشة؟')) {
                if (!window.BakryRuntimePolicy?.isLocalOnly?.() && window.BakryAuthSessionCoordinator?.hasSharedCloudSessionHint?.()) {
                    await window.BakryAuthSessionCoordinator.logoutSharedSession();
                    this.onLoginRoleChange('admin');
                    return;
                }
                CloudSync.stop();
                try { await App.logActivity('تسجيل الخروج', `تسجيل خروج المستخدم من فئة ${currentRole || 'غير محدد'}.`); }
                catch (auditError) { console.error('تعذر حفظ سجل تسجيل الخروج:', auditError); }
                window.BakryLocalSession?.clear?.();
                sessionStorage.removeItem('motomax_session');
                sessionStorage.removeItem('bakry_tenant_token');
                document.documentElement.classList.remove('bakry-authenticated','bakry-auth-pending');
                document.documentElement.removeAttribute('data-auth-restore');
                const appWrapper=document.getElementById('app-wrapper');
                if(appWrapper) appWrapper.setAttribute('aria-hidden','true');
                const overlay=document.getElementById('login-overlay'); if(overlay) overlay.style.display='flex';
                this.onLoginRoleChange('admin');
            }
        },

        // Dropdown Role switcher verification
        triggerRoleChange: function(newRole) {
            if (newRole === currentRole) return;
            
            this.pendingRole = newRole;
            
            // Open password prompt modal
            const pwdInput = document.getElementById('role-prompt-password');
            if (pwdInput) pwdInput.value = '';
            
            const descEl = document.getElementById('pwd-prompt-desc');
            if (descEl) {
                const roleName = newRole === 'admin' ? 'Admin (مدير النظام)' : newRole === 'sales' ? 'موظف مبيعات' : newRole === 'accounting' ? 'موظف حسابات' : 'موظف إداري';
                descEl.innerHTML = `يرجى تأكيد الرقم السري الخاص بفئة <strong>(${roleName})</strong> للمتابعة:`;
            }
            
            const hintEl = document.getElementById('pwd-prompt-hint');
            if (hintEl) hintEl.textContent = "";
            
            const modal = document.getElementById('password-prompt-modal');
            if (modal) modal.classList.remove('hidden');
        },

        verifyRolePassword: function(e) {
            if (e) e.preventDefault();
            const pwdInput = document.getElementById('role-prompt-password');
            const password = pwdInput ? pwdInput.value : '';
            const targetRole = this.pendingRole || 'admin';

            if (this.checkPasswordMatch(targetRole, password)) {
                // Approved
                currentRole = targetRole;
                sessionStorage.setItem('motomax_session', targetRole);
                if (window.BakryRuntimePolicy?.isLocalOnly?.() === true) window.BakryLocalSession?.write?.(targetRole);
                
                const modal = document.getElementById('password-prompt-modal');
                if (modal) modal.classList.add('hidden');
                
                App.switchUserRole(targetRole);
                App.logActivity("تغيير الصلاحية", `تحويل صلاحيات النظام لمحاكاة الفئة: ${targetRole}`);
                this.pendingRole = null;
            } else {
                alert("خطأ: الرقم السري غير صحيح! تم إلغاء عملية تحويل الصلاحيات.");
                this.cancelRoleChange();
            }
        },

        cancelRoleChange: function() {
            const modal = document.getElementById('password-prompt-modal');
            if (modal) modal.classList.add('hidden');
            // Revert select dropdown to previous state
            const roleSelect = document.getElementById('role-select');
            if (roleSelect) roleSelect.value = currentRole;
            this.pendingRole = null;
        }
    };
