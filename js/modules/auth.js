/* Bakry ERP V9.3.8 — Auth business module. Load after js/app.js. */
App.Auth = {
        pendingRole: null,

        checkLicenseStatus: async function() {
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
            const api=document.getElementById('activation-api-url'); if(api) api.value=CloudSync.getConfiguredApiBase();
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
            const errorEl=document.getElementById('activation-error');
            const successEl=document.getElementById('activation-success');
            if(errorEl){errorEl.style.display='none';errorEl.textContent='';} if(successEl){successEl.style.display='none';successEl.textContent='';}
            const apiBaseInput=document.getElementById('activation-api-url');
            const code=document.getElementById('activation-modal-key').value.trim();
            const tenantName=document.getElementById('activation-tenant-name').value.trim();
            const adminUsername=document.getElementById('activation-admin-username').value.trim();
            const adminPassword=document.getElementById('activation-admin-password').value;
            try {
                const apiBase=CloudSync.normalizeBase(apiBaseInput?.value||CloudSync.DEFAULT_API_BASE);
                if(code.length<15||tenantName.length<2||adminUsername.length<3||adminPassword.length<10) throw new Error('تأكد من إدخال كود صحيح واسم المنشأة واسم مدير وكلمة مرور لا تقل عن 10 أحرف.');
                const response=await fetch(`${apiBase}/api/license/activate`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,tenantName,adminUsername,adminPassword})});
                const result=await response.json().catch(()=>({}));
                if(!response.ok) throw new Error(({invalid_or_used_code:'كود الاشتراك غير صحيح أو سبق استخدامه.',invalid_activation_details:'بيانات التفعيل غير مكتملة أو كلمة المرور لا تحقق الشروط.',subscription_schema_not_migrated:'قاعدة بيانات الاشتراكات غير مجهزة على السيرفر.'})[result.error]||result.error||'تعذر تفعيل الاشتراك.');
                localStorage.setItem('bakry_api_base_url',apiBase);
                localStorage.setItem('bakry_tenant_slug',result.tenant.slug);
                localStorage.setItem('bakry_tenant_username',adminUsername);
                localStorage.setItem('bakry_login_mode','cloud');
                sessionStorage.setItem('bakry_tenant_token',result.token);
                sessionStorage.setItem('motomax_session','admin');
                document.getElementById('login-api-url').value=apiBase;
                document.getElementById('login-tenant-slug').value=result.tenant.slug;
                document.getElementById('login-cloud-username').value=adminUsername;
                document.getElementById('login-mode-select').value='cloud';
                this.closeActivationModal();
                CloudSync.configure({apiBase,token:result.token,user:{role:'admin',username:adminUsername},tenant:result.tenant});
                try {
                    await MotoDB.ensureReady();
                    await CloudSync.bootstrap();
                    await App.switchTab('dashboard');
                    CloudSync.startPolling();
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
                    const url=document.getElementById('login-api-url');if(url)url.value=apiBase;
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
            
            const expected = this.normalizePassword(PWD_CONFIG[role] || '123456');
            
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
            const cloudToken = sessionStorage.getItem('bakry_tenant_token');
            const restoreWithTimeout = (task, ms, label) => {
                let timer;
                return Promise.race([
                    Promise.resolve().then(task),
                    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })
                ]).finally(() => clearTimeout(timer));
            };
            if (cloudToken) {
                const diagnostics=window.BakryLoginDiagnostics;
                diagnostics?.start('cloud_restore');
                try {
                    const apiBase = CloudSync.getConfiguredApiBase() || document.getElementById('login-api-url')?.value || CloudSync.DEFAULT_API_BASE;
                    CloudSync.configure({apiBase,token:cloudToken,user:null,tenant:null});
                    diagnostics?.stage('restore_validate_session');
                    const me = await restoreWithTimeout(() => CloudSync.validateSession(), 20000, 'انتهت مهلة التحقق من الجلسة السحابية. تأكد من اتصال الإنترنت ثم سجّل الدخول مرة أخرى.');
                    CloudSync.user = me.user;
                    CloudSync.tenant = me.tenant;
                    currentRole = me.user.role;
                    sessionStorage.setItem('motomax_session',currentRole);
                    diagnostics?.stage('restore_cloud_bootstrap');
                    await restoreWithTimeout(() => CloudSync.bootstrap(), 60000, 'تم التحقق من الحساب، لكن مزامنة البيانات استغرقت أكثر من دقيقة. افتح الدخول السحابي مرة أخرى؛ بياناتك لم تُحذف.');
                    diagnostics?.stage('restore_cloud_bootstrap_completed');
                    await restoreWithTimeout(() => App.switchTab((location.hash||'').replace(/^#/,'') || localStorage.getItem('bakry_last_route') || 'dashboard'), 25000, 'تمت استعادة الحساب، لكن فتح لوحة التحكم تأخر. أعد تحميل الصفحة.');
                    CloudSync.startPolling();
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
                    sessionStorage.removeItem('bakry_tenant_token');
                    sessionStorage.removeItem('motomax_session');
                    document.documentElement.classList.remove('bakry-auth-pending');
                    document.documentElement.removeAttribute('data-auth-restore');
                    const hint=document.getElementById('login-hint');
                    diagnostics?.finish(false,error,{mode:'cloud_restore',stage:'restore'});
                    if(hint){hint.style.display='block';hint.textContent=error.message||'تعذر استعادة الجلسة السحابية.';diagnostics?.attachDownloadButton(hint);}
                    const overlay=document.getElementById('login-overlay'); if(overlay) overlay.style.display='flex';
                    document.documentElement.classList.remove('bakry-authenticated');
                    document.getElementById('app-wrapper')?.setAttribute('aria-hidden','true');
                    return false;
                }
            }
            const session = sessionStorage.getItem('motomax_session');
            if (session) {
                await restoreWithTimeout(() => MotoDB.ensureReady(), 18000, 'تعذر فتح قاعدة البيانات المحلية أثناء استعادة الجلسة. أغلق تبويبات Bakry ERP القديمة ثم أعد المحاولة؛ بياناتك لم تُحذف.');
                currentRole = session;
                const roleSelect=document.getElementById('role-select'); if(roleSelect) roleSelect.value=currentRole;
                App.switchUserRole(currentRole,true);
                const savedRoute=localStorage.getItem('bakry_last_route')||'';
                const hashRoute=(location.hash||'').replace(/^#/,'');
                const route=(hashRoute&&document.getElementById(hashRoute+'-page'))?hashRoute:savedRoute;
                await restoreWithTimeout(() => App.switchTab(route&&document.getElementById(route+'-page')?route:'dashboard'), 25000, 'تم فتح الجلسة المحلية، لكن تجهيز الشاشة تأخر. أعد تحميل الصفحة؛ بياناتك لم تُحذف.');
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
            const savedApiBase=localStorage.getItem('bakry_api_base_url')||'';
            const hadValidSavedApi=Boolean(savedApiBase && !/example\.com/i.test(savedApiBase));
            if(!hadValidSavedApi) localStorage.setItem('bakry_api_base_url',CloudSync.DEFAULT_API_BASE);
            const apiBase=hadValidSavedApi?savedApiBase:CloudSync.DEFAULT_API_BASE;
            const preferredMode=localStorage.getItem('bakry_login_mode')||(hadValidSavedApi?'cloud':'local');
            if(modeSelect) modeSelect.value=(preferredMode==='cloud'&&apiBase)?'cloud':'local';
            const apiField=document.getElementById('login-api-url'); if(apiField&&!apiField.value) apiField.value=apiBase;
            const slugField=document.getElementById('login-tenant-slug'); if(slugField) slugField.value=localStorage.getItem('bakry_tenant_slug')||'';
            const userField=document.getElementById('login-cloud-username'); if(userField) userField.value=localStorage.getItem('bakry_tenant_username')||'';
            this.onLoginModeChange(modeSelect?.value||'local');
            return false;
        },

        onLoginModeChange: function(mode) {
            const cloud = mode === 'cloud';
            const cloudFields=document.getElementById('login-cloud-fields');
            const localFields=document.getElementById('login-local-role-fields');
            const apiInput=document.getElementById('login-api-url');
            if(cloudFields) cloudFields.style.display=cloud?'block':'none';
            if(localFields) localFields.style.display=cloud?'none':'block';
            if(apiInput && (!apiInput.value || /example\.com/i.test(apiInput.value))) apiInput.value=CloudSync.getConfiguredApiBase();
            const label=document.querySelector('label[for="login-password"]');
            if(label) label.innerHTML='<i class="fa-solid fa-lock"></i> كلمة المرور:';
            try { localStorage.setItem('bakry_login_mode',mode); } catch(_) {}
            if (cloud && window.CloudSync) {
                // Warm the configured Cloudflare API while the user enters credentials; never block the UI.
                CloudSync.prewarm(apiInput?.value || CloudSync.DEFAULT_API_BASE);
            }
            const hint=document.getElementById('login-hint');
            if(hint){hint.style.display='none';hint.textContent='';hint.classList.remove('is-visible');hint.querySelector?.('[data-bakry-diagnostics-download]')?.remove();}
            const passwordInput=document.getElementById('login-password');
            if(passwordInput) passwordInput.setAttribute('autocomplete','current-password');
        },

        onLoginRoleChange: function(role) {
            const hint = document.getElementById('login-hint');
            if (hint) hint.textContent = "";
        },

        login: function(e) { if (!window.BakryLoginController) throw new Error('تعذر تحميل وحدة تسجيل الدخول. حدّث الصفحة ثم حاول مرة أخرى.'); return window.BakryLoginController.login.call(this, e); },

        logout: async function() {
            if(await BakryDialogs.confirm('هل تريد تسجيل الخروج من النظام وتأمين الشاشة؟')) {
                CloudSync.stop();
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
