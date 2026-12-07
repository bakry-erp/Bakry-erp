/* Bakry ERP V9.3.8 — Settings business module. Load after js/app.js. */
App.Settings = {

        /* ─────────── THEME ENGINE ─────────────────────────────────────── */
        applyTheme: function(themeName, animate = true) {
            const validThemes = ['light', 'dark', 'bluegold'];
            // Legacy palettes are retired; old saved selections safely fall back to the unchanged white theme.
            const theme = validThemes.includes(themeName) ? themeName : 'light';
            const html = document.documentElement;

            if (animate) html.style.transition = 'background-color 0.5s ease';
            html.setAttribute('data-theme', theme);

            document.querySelectorAll('.theme-swatch').forEach(sw => {
                sw.classList.toggle('selected', sw.dataset.theme === theme);
            });

            const sel = document.getElementById('set-theme-select');
            if (sel) sel.value = theme;

            BRANDING.theme = theme;
            // Theme belongs to this runtime surface only (browser or installed PWA).
            UI_PREFERENCES.setTheme(theme);
        },

        onThemeDropdownChange: function(val) {
            this.applyTheme(val, true);
        },

        applyLayoutMode: function(mode) {
            UI_PREFERENCES.setLayout(mode);
            const select = document.getElementById('set-layout-mode');
            if (select) select.value = UI_PREFERENCES.get().layout;
        },

        onLayoutModeChange: function(mode) {
            this.applyLayoutMode(mode);
        },

        handleLogoUpload: function(input) {
            const file = input.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = function(e) {
                    document.getElementById('set-logo-url').value = e.target.result;
                };
                reader.readAsDataURL(file);
            }
        },

        clearDatabase: async function() {
            if (window.BakryRuntimePolicy?.isLocalOnly?.()) {
                alert('مسح بيانات السيرفر متوقف في الإصدار المحلي. لن يتم إرسال أي طلب خارجي.');
                return false;
            }
            if (window.BakryLocalLicense?.shouldEnforceLocalMode?.() && !window.BakryLocalLicense?.canWriteSync?.()) {
                alert('مسح البيانات متوقف في وضع القراءة فقط. فعّل اشتراكاً محلياً صالحاً أولاً.');
                return;
            }
            if (App.isDemoMode) {
                alert('عذراً، مسح قاعدة البيانات غير متاح في النسخة التجريبية.');
                return;
            }
            if (currentRole !== 'admin') {
                alert('غير مسموح بمسح قاعدة البيانات إلا لمدير النظام فقط.');
                return;
            }
            if (!await BakryDialogs.confirm('تحذير: يمكنك مسح بيانات الجهاز فقط، أو مسح بيانات منشأة محددة على السيرفر. عند اختيار منشأة، سيستخدم النظام كود المنشأة واسم مديرها وكلمة مروره لمسح قاعدة هذه المنشأة وحدها دون لمس بيانات منشأة أخرى.')) return;

            const localPassword = await BakryDialogs.password('تأكيد هوية مدير البرنامج: أدخل كلمة مرور Admin المحلية.');
            if (localPassword === null) return;
            if (localPassword !== PWD_CONFIG.admin) {
                alert('كلمة المرور المحلية غير صحيحة. لم يتم حذف أي بيانات.');
                return;
            }

            const tenantTokenKey = 'bakry_tenant_token';
            const cloudWasActive = Boolean(CloudSync?.isActive?.());
            const activeTenantId = cloudWasActive ? String(CloudSync?.tenant?.id || '') : '';
            const activeLocalRole = sessionStorage.getItem('motomax_session');
            const activeCloudUser = cloudWasActive ? CloudSync.user : null;
            const activeCloudTenant = cloudWasActive ? CloudSync.tenant : null;
            const activeCloudToken = cloudWasActive ? (sessionStorage.getItem(tenantTokenKey) || '') : '';
            const activeCloudApiBase = cloudWasActive ? (CloudSync.apiBase || CloudSync.getConfiguredApiBase()) : '';
            let targetMatchesActive = false;
            const apiBase = window.BakryApiConfig?.primaryBase || 'https://bakry-erp-api.cinajone222.workers.dev';
            let remoteCleared = false;
            let localCleared = false;
            let activeLocalCleared = false;
            let selectedTenant = null;

            const apiRequest = async (path, options = {}) => {
                let response;
                try {
                    response = await fetch(`${apiBase}${path}`, {
                        cache: 'no-store', credentials: 'omit', ...options,
                        headers: { 'Accept': 'application/json', ...(options.headers || {}) }
                    });
                } catch (_) {
                    throw new Error(`تعذر الاتصال بخادم المنشآت أثناء الطلب ${path}. تحقق من Cloudflare Worker؛ لم يتم حذف أي بيانات.`);
                }
                const result = await response.json().catch(() => ({}));
                if (!response.ok) {
                    const messages = {
                        invalid_credentials: 'كود المنشأة أو اسم مستخدم المدير غير صحيح.',
                        invalid_password: 'كلمة مرور مدير المنشأة غير صحيحة.',
                        forbidden: 'الحساب المحدد ليس مدير منشأة ولا يملك صلاحية المسح.',
                        tenant_unauthorized: 'تعذر اعتماد جلسة المنشأة. أعد تسجيل الدخول.',
                        license_inactive: 'ترخيص المنشأة غير نشط؛ لم يتم تنفيذ المسح.',
                        tenant_suspended: 'المنشأة موقوفة؛ لم يتم تنفيذ المسح.',
                        subscription_expired: 'اشتراك المنشأة منتهٍ؛ لم يتم تنفيذ المسح.'
                    };
                    if (response.status === 404) {
                        const requestId = response.headers.get('X-Request-Id') || result.request_id || 'غير متاح';
                        throw new Error(`خادم المنشآت أعاد HTTP 404 للمسار ${path}. عنوان API المستخدم: ${apiBase}. تأكد من نشر Backend الذي يحتوي مساري /api/auth/tenant-login و/api/admin/data/clear. رقم المتابعة: ${requestId}. لم يتم حذف أي بيانات.`);
                    }
                    throw new Error(messages[result.error] || result.error || `تعذر تنفيذ الطلب ${path} (HTTP ${response.status}). لم يتم حذف أي بيانات.`);
                }
                return result;
            };

            try {
                const includeRemote = await BakryDialogs.confirm('هل تريد مسح بيانات منشأة محددة من السيرفر؟ اختر «موافق» لإدخال كود المنشأة واسم مستخدم المدير وكلمة مروره. اختر «إلغاء» لمسح قاعدة هذا الجهاز الحالي فقط.');
                if (!includeRemote) {
                    if (!await BakryDialogs.confirm('التأكيد الأخير: سيتم مسح بيانات التشغيل من قاعدة الجهاز الحالية فقط. لن تُحذف بيانات السيرفر، وقد تعود عند تسجيل الدخول السحابي. هل تتابع؟')) return;
                    if (cloudWasActive) CloudSync.stop();
                    await MotoDB.clearAll();
                    localCleared = true;
                    activeLocalCleared = true;

                    await new Promise((resolve, reject) => {
                        const request = indexedDB.deleteDatabase('MotoMaxDB');
                        request.onsuccess = () => resolve(true);
                        request.onerror = () => reject(request.error || new Error('تعذر حذف قاعدة البيانات المحلية القديمة.'));
                        request.onblocked = () => reject(new Error('قاعدة البيانات القديمة مفتوحة في تبويب آخر. أغلق التبويبات الأخرى ثم أعد المحاولة.'));
                    });
                    if (window.BakryTenantStorage) {
                        window.BakryTenantStorage.remove('motomax_branches');
                        window.BakryTenantStorage.remove('motomax_local_branch');
                    } else {
                        localStorage.removeItem('motomax_branches');
                        localStorage.removeItem('motomax_local_branch');
                    }
                    localStorage.setItem('motomax_seeded', 'true');
                    localStorage.setItem('motomax_seeded_v4', 'true');
                    sessionStorage.removeItem('motomax_session');
                    sessionStorage.removeItem(tenantTokenKey);
                    localStorage.removeItem(tenantTokenKey);
                    alert('تم مسح بيانات التشغيل المحلية من هذا الجهاز. بيانات المنشأة على السيرفر لم تتغير، وستعود عند تسجيل الدخول السحابي التالي.');
                    window.location.reload();
                    return;
                }

                const tenantSlug = (prompt('أدخل كود المنشأة المسجل على السيرفر (Tenant Code):') || '').trim().toLowerCase();
                if (!tenantSlug) return;
                const username = (prompt('أدخل اسم مستخدم مدير هذه المنشأة (Admin Username):') || '').trim();
                if (!username) return;
                const serverPassword = await BakryDialogs.password(`أدخل كلمة مرور مدير المنشأة ${tenantSlug}. سيتم التحقق منها على السيرفر قبل الحذف.`);
                if (serverPassword === null || !serverPassword) return;

                const login = await apiRequest('/api/auth/tenant-login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ tenantSlug, username, password: serverPassword })
                });
                if (login.user?.role !== 'admin' || !login.token || !login.tenant?.id) {
                    throw new Error('لم يؤكد السيرفر أن الحساب المحدد هو مدير المنشأة. لم يتم حذف أي بيانات.');
                }
                if (String(login.tenant.slug || '').toLowerCase() !== tenantSlug) {
                    throw new Error('كود المنشأة الذي أعاده السيرفر لا يطابق الكود المدخل. أوقفنا الحذف لحماية بيانات المنشآت.');
                }
                selectedTenant = login.tenant;
                const activeTenantMatches = activeTenantId && String(activeTenantId).toLowerCase() === String(selectedTenant.id).toLowerCase();
                targetMatchesActive = Boolean(activeTenantMatches);
                if (!await BakryDialogs.confirm(`تأكيد نهائي لمسح بيانات المنشأة التالية من السيرفر ومساحتها المحلية المرتبطة بها فقط؟\n\nالمنشأة: ${selectedTenant.name}\nكود المنشأة: ${selectedTenant.slug}\nاسم المدير: ${username}\n\nبيانات أي منشأة أخرى مفتوحة على هذا الجهاز ستظل كما هي. ستبقى حسابات الدخول والاشتراك وسجلات التدقيق محفوظة.`)) return;

                // Pause the active cloud poller before changing IndexedDB partitions.
                // The one-time deletion token is never saved as the active user session.
                if (cloudWasActive) CloudSync.stop();
                const cleared = await apiRequest('/api/admin/data/clear', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${login.token}` },
                    body: JSON.stringify({ password: serverPassword })
                });
                remoteCleared = Boolean(cleared?.ok);
                if (!remoteCleared) throw new Error('السيرفر لم يؤكد اكتمال المسح. لم يتم تغيير قاعدة أي جهاز.');
                if (activeTenantMatches && cleared.token) sessionStorage.setItem(tenantTokenKey, cleared.token);
                localStorage.setItem('bakry_api_base_url', apiBase);

                // Clean only the UUID-scoped local partition for the authenticated
                // target tenant. Do not clear the currently open tenant if it differs.
                await MotoDB.clearVerifiedTenantPartition(selectedTenant.id, cleared.data_generation);
                localCleared = true;
                if (activeTenantId) {
                    if (activeTenantMatches) activeLocalCleared = true;
                    else await MotoDB.selectTenantPartition(activeTenantId);
                } else {
                    await MotoDB.selectLocalPartition();
                }

                if (!activeTenantId && !activeLocalRole) {
                    localStorage.setItem('bakry_login_mode', 'cloud');
                    localStorage.setItem('bakry_tenant_slug', selectedTenant.slug);
                    localStorage.setItem('bakry_tenant_username', username);
                }
                if (activeLocalCleared) {
                    localStorage.setItem('motomax_seeded', 'true');
                    localStorage.setItem('motomax_seeded_v4', 'true');
                }
                alert(`تم مسح بيانات المنشأة ${selectedTenant.slug} من السيرفر ومساحتها المحلية المرتبطة بها بنجاح.\nلم يتم لمس بيانات منشآت أخرى. تم الإبقاء على حسابات الدخول والترخيص وسجلات التدقيق.`);
                window.location.reload();
            } catch (error) {
                console.error('Database clear failed:', error);
                const partialStatus = remoteCleared && !localCleared
                    ? '\nتنبيه مهم: تم حذف بيانات المنشأة على السيرفر بالفعل، لكن تعذر تنظيف مساحتها المحلية. لا تسجل الدخول إلى هذه المنشأة من هذا الجهاز قبل مراجعة المساحة المحلية.'
                    : '';
                if (!remoteCleared && cloudWasActive && activeCloudToken && activeCloudUser && activeCloudTenant) {
                    // The server refused the destructive request; resume the original
                    // tenant's sync session without touching its local partition.
                    CloudSync.configure({ apiBase: activeCloudApiBase, token: activeCloudToken, user: activeCloudUser, tenant: activeCloudTenant });
                    CloudSync.startPolling();
                } else if (remoteCleared && !localCleared && cloudWasActive && targetMatchesActive) {
                    // A matching tenant was deleted remotely but its local partition
                    // could not be cleaned. Do not auto-sync these stale rows back.
                    sessionStorage.setItem('bakry_cloud_restore_retry_required', '1');
                }
                alert('لم تكتمل عملية المسح: ' + (error.message || error) + partialStatus);
            }
        },

        /* ─────────── BRANDING ENGINE ───────────────────────────────── */
        applyBrandingToUI: function() {
            const name = String(BRANDING.name || 'معرض جديد').trim() || 'معرض جديد';
            BRANDING.name = name;

            const buildBrandMarkup = (target) => {
                if (!target) return;
                target.replaceChildren();
                const words = name.split(/\s+/).filter(Boolean);
                if (words.length >= 2) {
                    const last = words.pop();
                    target.append(document.createTextNode(words.join(' ') + ' '));
                    const accent = document.createElement('span');
                    accent.className = '';
                    accent.textContent = last;
                    target.append(accent);
                } else target.textContent = name;
            };
            buildBrandMarkup(document.getElementById('sidebar-brand-name'));
            buildBrandMarkup(document.getElementById('login-brand-name'));

            // Brand identity belongs to the authenticated tenant. Logo uploads
            // remain intentionally disabled until tenant-scoped media is enabled.
            BRANDING.logo = '';
            const loginLogoEl = document.getElementById('login-logo-img');
            const loginDefaultIcon = document.getElementById('login-default-icon');
            if (loginLogoEl) loginLogoEl.style.display = 'none';
            if (loginDefaultIcon) loginDefaultIcon.style.display = 'inline-flex';

            document.querySelectorAll('#sidebar-logo-img, #header-brand-logo').forEach(el => el.remove());
            const headerNameEl = document.getElementById('header-brand-name');
            if (headerNameEl) headerNameEl.remove();
            document.title = name + ' - نظام إدارة المعرض';
        },

        saveBranding: async function(e) {
            e.preventDefault();
            if (window.BakryLocalLicense?.shouldEnforceLocalMode?.() && !window.BakryLocalLicense?.canWriteSync?.()) {
                alert('تعديل هوية المعرض والإعدادات متوقف في وضع القراءة فقط. فعّل اشتراكاً محلياً صالحاً أولاً.');
                return false;
            }
            if (App.isDemoMode) {
                alert("عذراً، لا يمكن تغيير هوية المعرض أو الإعدادات في النسخة التجريبية.");
                return;
            }

            const name    = document.getElementById('set-brand-name').value.trim();
            const logo    = '';
            const address = document.getElementById('set-address').value.trim();
            const phone   = document.getElementById('set-phone').value.trim();
            const theme   = document.getElementById('set-theme-select').value;
            const invoiceFooter = document.getElementById('set-invoice-footer').value.trim();
            const receiptFooter = document.getElementById('set-receipt-footer').value.trim();
            const localBranch = document.getElementById('set-local-branch').value;

            // Update global branding object
            BRANDING.name    = name    || BRANDING.name;
            BRANDING.logo    = '';
            BRANDING.address = address;
            BRANDING.phone   = phone;
            BRANDING.theme   = theme;
            BRANDING.invoiceFooter = invoiceFooter;
            BRANDING.receiptFooter = receiptFooter;

            // Tenant business identity is persisted in the active tenant's
            // IndexedDB branch directory (and synced through app_records). The
            // old global key is retained only for a standalone local workspace.
            const tenantStorage = window.BakryTenantStorage || {
                isTenantPartition: () => Boolean(CloudSync?.tenant?.id),
                set: (key, value) => localStorage.setItem(key, value),
                remove: key => localStorage.removeItem(key)
            };
            const sharedBranding = { ...BRANDING };
            delete sharedBranding.theme;
            if (!CloudSync?.isActive?.()) {
                // Persist to the device's own IndexedDB preference store first; the
                // local business_settings row is a secondary shared-data mirror.
                await window.BakryLocalPreferences?.setBranding?.(sharedBranding);
                if (!tenantStorage.isTenantPartition()) { try { localStorage.setItem('motomax_branding', JSON.stringify(sharedBranding)); } catch (_) {} }
            }
            UI_PREFERENCES.setTheme(theme);
            try {
                if (localBranch && BRANCHES.includes(localBranch)) {
                    if (window.BakryLocalPreferences?.setDefaultBranch) await window.BakryLocalPreferences.setDefaultBranch(localBranch, BRANCHES);
                    else tenantStorage.set('motomax_local_branch', localBranch);
                } else if (window.BakryLocalPreferences?.clearDefaultBranch) {
                    await window.BakryLocalPreferences.clearDefaultBranch();
                } else {
                    tenantStorage.remove('motomax_local_branch');
                }
            } catch (branchError) {
                this._showStorageStatus(`تعذر تثبيت الفرع الافتراضي محلياً: ${branchError.message}`, 'error');
                throw branchError;
            }
            let sharedSettingsSaved = false;
            try {
                const branchRows = await MotoDB.getAll('branches');
                const existingSettings = branchRows.find(row => row && row.configType === 'business_settings');
                const sharedSettings = { ...BRANDING };
                delete sharedSettings.theme;
                delete sharedSettings.logo;
                if (existingSettings) await MotoDB.update('branches', { ...existingSettings, settings: sharedSettings });
                else await MotoDB.add('branches', { configType: 'business_settings', settings: sharedSettings, active: true });
                sharedSettingsSaved = true;
            } catch (error) {
                console.error('تعذر حفظ هوية المعرض المشتركة:', error);
                alert('تم تطبيق الإعدادات على هذا الجهاز، لكن تعذر حفظها في قاعدة البيانات المشتركة. تحقق من الاتصال ثم أعد الضغط على حفظ التعديل.');
            }

            App.logActivity("تعديل هوية المعرض", `تحديث اسم المعرض إلى (${name}) وثيم المظهر إلى (${theme})`);
            App.saveAutoBackup();

            // Apply immediately
            this.applyTheme(theme, true);
            this.applyBrandingToUI();

            // Visual feedback
            const btn = e.target.querySelector('button[type="submit"]');
            if (btn) {
                const orig = btn.innerHTML;
                btn.innerHTML = sharedSettingsSaved ? '<i class="fa-solid fa-circle-check"></i> تم الحفظ بنجاح!' : '<i class="fa-solid fa-circle-exclamation"></i> تم الحفظ محلياً فقط';
                btn.style.background = 'var(--emerald)';
                setTimeout(() => { btn.innerHTML = orig; btn.style.background = ''; }, 2000);
            }
        },

        /* ─────────── PASSWORDS ENGINE ─────────────────────────────── */
        savePasswords: function(e) {
            e.preventDefault();
            const localLicensingMode = Boolean(window.BakryLocalLicense?.shouldEnforceLocalMode?.());
            if (localLicensingMode && currentRole !== 'admin') { alert('تغيير كلمات مرور المستخدمين متاح لمدير النظام فقط.'); return false; }
            if (localLicensingMode && !window.BakryLocalLicense?.canWriteSync?.()) {
                alert('تغيير كلمات مرور المستخدمين متاح بعد تفعيل اشتراك محلي صالح.');
                return false;
            }

            const newAdmin = document.getElementById('pwd-admin').value.trim();
            const newSales = document.getElementById('pwd-sales').value.trim();
            const newAcc   = document.getElementById('pwd-acc').value.trim();
            const newView  = document.getElementById('pwd-view').value.trim();

            if (!newAdmin || !newSales || !newAcc || !newView) {
                alert('يجب ملء جميع حقول كلمات المرور الأربعة.');
                return;
            }
            if (newAdmin.length < 4 || newSales.length < 4 || newAcc.length < 4 || newView.length < 4) {
                alert('كلمة المرور يجب أن تكون 4 أحرف على الأقل لكل دور.');
                return;
            }

            // Update the live PWD_CONFIG object
            PWD_CONFIG.admin      = newAdmin;
            PWD_CONFIG.sales      = newSales;
            PWD_CONFIG.accounting = newAcc;
            PWD_CONFIG.viewer     = newView;

            // Local-mode credentials remain browser-local (not server-hashed); use cloud accounts for real multi-device authentication.
            localStorage.setItem('motomax_passwords', JSON.stringify(PWD_CONFIG));

            App.logActivity("تغيير كلمات المرور", "تحديث كلمات مرور أدوار وصلاحيات النظام للجميع");
            App.saveAutoBackup();

            // Clear login hint
            const hintEl = document.getElementById('login-hint');
            if (hintEl) {
                hintEl.textContent = "";
            }

            // Visual feedback
            const btn = e.target.querySelector('button[type="submit"]');
            if (btn) {
                const orig = btn.innerHTML;
                btn.innerHTML = '<i class="fa-solid fa-lock"></i> تم تحديث كلمات المرور!';
                btn.style.background = 'var(--emerald)';
                setTimeout(() => { btn.innerHTML = orig; btn.style.background = ''; }, 2500);
            }

            // Log for session security notification
            alert(`✅ تم تحديث كلمات مرور الأدوار المحلية على هذا الجهاز.\n\nملاحظة: كلمات مرور الحسابات السحابية مستقلة وتُدار من مستخدمي المنشأة على الخادم.`);
        },

        /* ─────────── PERMANENT BRANCH IDENTITY ─────────────────────── */
        _branchRows: [],
        _inactiveBranchRows: [],
        loadSharedBranchConfiguration: async function() {
            const partitionId = await MotoDB.getMeta('tenant_partition_id').catch(() => null);
            const activeTenantId = String(partitionId || CloudSync?.tenant?.id || '').trim().toLowerCase();
            const partitionKey = activeTenantId ? `tenant:${activeTenantId}` : 'local';
            if (this._branchConfigurationPartition !== partitionKey) {
                this._branchConfigurationLoaded = false;
                this._branchRows = [];
                this._inactiveBranchRows = [];
                this._branchConfigurationPartition = partitionKey;
            }
            if (this._branchConfigurationLoaded) return;
            if (this._branchConfigurationLoading) return this._branchConfigurationPromise;
            this._branchConfigurationLoading = true;
            this._branchConfigurationPromise = (async () => {
                const rows = await MotoDB.getAll('branches');
                const businessRow = rows.find(row => row && row.configType === 'business_settings' && row.settings && typeof row.settings === 'object');
                const defaults = window.BakryTenantDefaults?.branding?.(CloudSync?.tenant || null) || {
                    name: CloudSync?.tenant?.name || 'معرض جديد', logo: '', address: '', phone: '',
                    invoiceFooter: 'شكراً لتعاملكم معنا', receiptFooter: 'إيصال تحصيل', theme: UI_PREFERENCES.get().theme || 'light'
                };
                const replaceBranding = (next) => {
                    Object.keys(BRANDING).forEach(key => delete BRANDING[key]);
                    Object.assign(BRANDING, next || defaults);
                    BRANDING.logo = '';
                    BRANDING.theme = UI_PREFERENCES.get().theme || 'light';
                };
                if (CloudSync?.isActive?.()) {
                    // Cloud tenant identity remains isolated and authoritative in its tenant DB row.
                    if (businessRow) {
                        const saved = { ...defaults, ...businessRow.settings };
                        delete saved.theme;
                        replaceBranding(saved);
                    } else replaceBranding(defaults);
                } else {
                    // In standalone local mode the device-local preference is canonical.
                    // A stale business_settings row must never overwrite a newer locally saved showroom name.
                    const localBranding = await Promise.resolve(window.BakryLocalPreferences?.getBranding?.()).catch(() => null);
                    if (localBranding) replaceBranding({ ...defaults, ...localBranding });
                    else if (businessRow) {
                        const saved = { ...defaults, ...businessRow.settings };
                        delete saved.theme;
                        replaceBranding(saved);
                    } else replaceBranding(defaults);
                }

                const branchState = await window.BakryBranchIdentity.load();
                this._branchRows = branchState.rows.map(row => ({ ...row }));
                this._inactiveBranchRows = (branchState.inactiveRows || []).map(row => ({ ...row }));
                BRANCHES = [...branchState.names];
                this.populateBranchDropdowns();
                this.renderBranchesList();
                this._branchConfigurationLoaded = true;
                return true;
            })().finally(() => {
                this._branchConfigurationLoading = false;
                this._branchConfigurationPromise = null;
            });
            return this._branchConfigurationPromise;
        },

        refreshTenantConfiguration: async function() {
            this._branchConfigurationLoaded = false;
            await this.loadSharedBranchConfiguration();
            this.populateBranchDropdowns();
            this.renderBranchesList();
            this.applyBrandingToUI();
            return true;
        },

        saveBranches: async function() {
            // Compatibility entry point for legacy import: only ensure listed rows exist.
            // An incomplete import must never deactivate unrelated permanent branches.
            const requested = [...new Set((BRANCHES || []).map(name => String(name || '').trim()).filter(name => name && !LEGACY_DEFAULT_BRANCHES.has(name)))];
            await window.BakryBranchIdentity.ensureNames(requested);
            this._branchConfigurationLoaded = false;
            await this.loadSharedBranchConfiguration();
            this.populateBranchDropdowns();
            this.renderBranchesList();
            App.logActivity("تعديل الفروع", "تحديث دليل الفروع ذي الهوية الثابتة");
            App.saveAutoBackup();
        },

        addBranch: async function() {
            if (currentRole !== 'admin') { alert('إضافة الفروع متاحة لمدير النظام فقط.'); return; }
            const input = document.getElementById('settings-new-branch-input');
            const name = input ? input.value.trim() : '';
            if (!name) { alert('يرجى إدخال اسم الفرع الجديد.'); return; }
            try {
                await window.BakryBranchIdentity.add(name);
                await this.loadBranchesAfterMutation();
                if (input) input.value = '';
                App.logActivity("إضافة فرع", `إضافة الفرع (${name}) بهوية ثابتة`);
                App.saveAutoBackup();
            } catch (error) {
                alert('تعذر حفظ الفرع. لم يتم مسح حقل الإدخال: ' + error.message);
            }
        },

        loadBranchesAfterMutation: async function() {
            this._branchConfigurationLoaded = false;
            await this.loadSharedBranchConfiguration();
        },

        deleteBranch: async function(idx) {
            if (currentRole !== 'admin') { alert('حذف الفروع متاح لمدير النظام فقط.'); return; }
            const branch = this._branchRows[Number(idx)];
            if (!branch) return;
            if (!await BakryDialogs.confirm(`إيقاف الفرع "${branch.name}"؟ ستظل الفواتير والسجلات التاريخية المرتبطة به محفوظة، ويمكن استعادته بإضافة الاسم نفسه.`)) return;
            try {
                await window.BakryBranchIdentity.deactivate(branch.branchUuid);
                await this.loadBranchesAfterMutation();
                App.logActivity("إيقاف فرع", `إيقاف الفرع (${branch.name}) مع الحفاظ على هويته وارتباطاته`);
                App.saveAutoBackup();
            } catch (error) { alert('تعذر حفظ إيقاف الفرع: ' + error.message); }
        },

        saveBranchRename: async function(idx) {
            if (currentRole !== 'admin') { alert('تعديل الفروع متاح لمدير النظام فقط.'); return; }
            const branch = this._branchRows[Number(idx)];
            const input = document.getElementById(`branch-rename-${idx}`);
            const newName = input ? input.value.trim() : '';
            if (!branch) return;
            try {
                await window.BakryBranchIdentity.rename(branch.branchUuid, newName);
                await this.loadBranchesAfterMutation();
                App.logActivity("تعديل اسم فرع", `تغيير اسم الفرع من (${branch.name}) إلى (${newName}) مع الاحتفاظ بالهوية والارتباطات`);
                App.saveAutoBackup();
            } catch (error) { alert('تعذر حفظ تعديل اسم الفرع: ' + error.message); }
        },

        renderBranchesList: function() {
            const tbody = document.getElementById('settings-branches-list');
            if (!tbody) return;
            tbody.innerHTML = '';
            (this._branchRows || []).forEach((branch, idx) => {
                const tr = document.createElement('tr');
                const nameCell = document.createElement('td');
                const input = document.createElement('input');
                input.type = 'text';
                input.id = `branch-rename-${idx}`;
                input.value = branch.name;
                input.style.cssText = 'background:var(--bg-input);color:var(--text-primary);border:1px solid var(--border-color);border-radius:6px;padding:6px 10px;width:100%;font-family:inherit;font-size:13px;';
                nameCell.appendChild(input);
                const actionsCell = document.createElement('td');
                actionsCell.style.textAlign = 'center';
                const actions = document.createElement('div');
                actions.className = 'action-buttons';
                actions.style.justifyContent = 'center';
                const save = document.createElement('button');
                save.type = 'button'; save.className = 'btn btn-secondary btn-sm'; save.title = 'حفظ التعديل'; save.style.whiteSpace = 'nowrap';
                save.innerHTML = '<i class="fa-solid fa-check text-emerald"></i> حفظ التعديل';
                save.addEventListener('click', () => this.saveBranchRename(idx));
                const deactivate = document.createElement('button');
                deactivate.type = 'button'; deactivate.className = 'btn btn-danger btn-icon-only'; deactivate.title = 'إيقاف الفرع';
                deactivate.innerHTML = '<i class="fa-solid fa-trash" style="font-size:11px;"></i>';
                deactivate.addEventListener('click', () => this.deleteBranch(idx));
                actions.append(save, deactivate);
                actionsCell.appendChild(actions);
                tr.append(nameCell, actionsCell);
                tbody.appendChild(tr);
            });
            (this._inactiveBranchRows || []).forEach(branch => {
                const tr = document.createElement('tr');
                const nameCell = document.createElement('td');
                nameCell.textContent = `${branch.name} (غير نشط)`;
                nameCell.style.opacity = '.7';
                const actionsCell = document.createElement('td');
                actionsCell.style.textAlign = 'center';
                const restore = document.createElement('button');
                restore.type = 'button'; restore.className = 'btn btn-secondary btn-sm';
                restore.textContent = 'استعادة';
                restore.addEventListener('click', async () => {
                    if (currentRole !== 'admin') { alert('استعادة الفروع متاحة لمدير النظام فقط.'); return; }
                    try {
                        await window.BakryBranchIdentity.reactivate(branch.branchUuid);
                        await this.loadBranchesAfterMutation();
                        App.logActivity('استعادة فرع', `استعادة الفرع (${branch.name}) بهويته السابقة`);
                        App.saveAutoBackup();
                    } catch (error) { alert('تعذر استعادة الفرع: ' + error.message); }
                });
                actionsCell.appendChild(restore);
                tr.append(nameCell, actionsCell);
                tbody.appendChild(tr);
            });
        },

        populateBranchDropdowns: function() {
            // Map of selector ID -> whether it has an "all branches" first option
            const dropdowns = {
                'sale-branch-select':      false,  // in new sale form
                'sale-direct-branch':      false,  // in new sale form (direct unit entry)
                'sales-log-filter-branch': true,   // in sales log filter
                'unit-branch':             false,  // in add unit modal
                'batch-branch':            false,  // in batch add modal
                'unified-branch':          false,  // in unified add modal
                'transfer-target-branch':  false,  // in transfer branch modal
                'set-local-branch':        false   // in settings local branch
            };

            Object.entries(dropdowns).forEach(([id, hasAll]) => {
                const el = document.getElementById(id);
                if (!el) return;
                const currentVal = el.value;
                el.innerHTML = hasAll
                    ? '<option value="all">كل الفروع</option>'
                    : `<option value="">${BRANCHES.length ? 'اختر الفرع' : 'أضف فرعاً من الإعدادات أولاً'}</option>`;
                BRANCHES.forEach(b => {
                    const opt = document.createElement('option');
                    opt.value = b;
                    opt.textContent = b;
                    el.appendChild(opt);
                });
                if (currentVal && Array.from(el.options).some(o => o.value === currentVal)) {
                    el.value = currentVal;
                }
            });
        },

        /* ─────────── OFF-THREAD EXPORT ENGINE ─────────────────────── */
        _exportWorker: null,
        _exportCancel: null,
        _exportProgressStart: function(title) {
            this._exportProgressEnd();
            const panel = document.createElement('div');
            panel.id = 'db-export-progress';
            panel.dir = 'rtl';
            panel.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(15,23,42,.62);backdrop-filter:blur(3px)';
            panel.innerHTML = '<section style="width:min(460px,100%);background:var(--card-bg,#fff);color:var(--text-primary,#111827);border:1px solid var(--border-color,#d1d5db);border-radius:16px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.25)"><div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:12px"><strong id="db-export-title" style="font-size:14px"></strong><strong id="db-export-value" style="font-size:14px">0%</strong></div><div style="height:10px;border-radius:20px;background:var(--border-color,#e5e7eb);overflow:hidden"><div id="db-export-bar" style="height:100%;width:0%;background:var(--primary,#2563eb);transition:width .18s ease"></div></div><p id="db-export-detail" style="font-size:12px;line-height:1.7;color:var(--text-secondary,#64748b);margin:10px 0 14px">جارٍ بدء التصدير...</p><button type="button" id="db-export-cancel" class="btn btn-danger btn-block">إلغاء التصدير</button></section>';
            document.body.appendChild(panel);
            panel.querySelector('#db-export-title').textContent = title;
            panel.querySelector('#db-export-cancel').addEventListener('click', () => this._cancelExport());
        },
        _exportProgressUpdate: function(percent, detail) {
            const panel = document.getElementById('db-export-progress');
            if (!panel) return;
            const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
            panel.querySelector('#db-export-value').textContent = `${value}%`;
            panel.querySelector('#db-export-bar').style.width = `${value}%`;
            panel.querySelector('#db-export-detail').textContent = detail || 'جارٍ تجهيز الملف...';
        },
        _exportProgressEnd: function() {
            document.getElementById('db-export-progress')?.remove();
        },
        _cancelExport: function() {
            if (typeof this._exportCancel === 'function') {
                this._exportCancel();
                return;
            }
            const worker = this._exportWorker;
            if (worker) worker.terminate();
            this._exportWorker = null;
            this._exportProgressEnd();
        },
        _runExportWorker: function(mode, metadata = {}) {
            return new Promise((resolve, reject) => {
                if (this._exportWorker) return reject(new Error('توجد عملية تصدير أخرى قيد التنفيذ.'));
                let worker;
                let settled = false;
                try {
                    worker = new Worker(new URL('js/excel-export-worker.js?v=9.3.88', document.baseURI));
                } catch (error) {
                    reject(new Error('متصفحك لا يدعم تشغيل التصدير في عملية مستقلة: ' + (error.message || error)));
                    return;
                }
                this._exportWorker = worker;
                const cleanup = () => {
                    worker.terminate();
                    if (this._exportWorker === worker) this._exportWorker = null;
                    this._exportCancel = null;
                    this._exportProgressEnd();
                };
                const fail = error => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    reject(error);
                };
                const cancel = () => fail(new DOMException('تم إلغاء التصدير بناءً على طلب المستخدم.', 'AbortError'));
                this._exportCancel = cancel;
                worker.onmessage = event => {
                    const message = event.data || {};
                    if (message.type === 'progress') {
                        this._exportProgressUpdate(message.percent, message.detail);
                        return;
                    }
                    if (message.type === 'error') {
                        fail(new Error(message.message || 'فشل إنشاء ملف التصدير.'));
                        return;
                    }
                    if (message.type === 'done' && !settled) {
                        settled = true;
                        cleanup();
                        resolve(message);
                    }
                };
                worker.onerror = event => {
                    event.preventDefault?.();
                    fail(new Error(event.message || 'حدث خطأ داخل عامل التصدير.'));
                };
                worker.postMessage({ mode, metadata: {
                    ...metadata,
                    databaseName: metadata.databaseName || MotoDB.dbName || MotoDB.db?.name || 'bakry_erp_local',
                    databaseVersion: metadata.databaseVersion || MotoDB.version || MotoDB.db?.version || null,
                    storeNames: metadata.storeNames || [...(MotoDB.stores || [])]
                } });
            });
        },
        _downloadExportFile: function(blob, filename) {
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = filename;
            anchor.style.display = 'none';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 30000);
        },

        chooseBackupDirectory: async function() {
            try {
                if (!window.BakryBackupDirectory?.choose) throw new Error('وحدة إدارة مجلد النسخ الاحتياطية غير محمّلة.');
                const appFolderName = `${String(BRANDING.name || 'معرض جديد').trim() || 'معرض جديد'} - Bakry ERP`;
                const status = await window.BakryBackupDirectory.choose(appFolderName);
                await this.refreshBackupDirectoryStatus();
                this._showStorageStatus(`تم حفظ اختيار المجلد (${status.name}) داخل إعدادات هذا الجهاز. سيظل الاختيار محفوظاً بعد إعادة التحميل؛ وقد يطلب المتصفح إعادة تفعيل إذن الكتابة عند فتح جلسة جديدة.`, 'success');
                // Create a first verified file while the user has just granted permission.
                window.BakryLocalBackupCoordinator?.schedule('backup-directory-selected', 900);
            } catch (error) {
                if (error?.name !== 'AbortError') this._showStorageStatus(`تعذر تحديد مجلد الحفظ: ${error.message || error}`, 'error');
                await this.refreshBackupDirectoryStatus().catch(() => {});
            }
        },
        refreshBackupDirectoryStatus: async function() {
            const statusEl = document.getElementById('backup-directory-status');
            const reconnectButton = document.getElementById('backup-directory-reconnect');
            if (!statusEl) return;
            try {
                const status = await window.BakryBackupDirectory?.getStatus?.();
                if (!status) {
                    statusEl.textContent = 'تعذر قراءة حالة مجلد النسخ الاحتياطية.';
                    if (reconnectButton) reconnectButton.classList.add('hidden');
                    return;
                }
                if (!status.local) {
                    statusEl.textContent = 'حفظ المجلد الخارجي متاح في مساحة الدخول المحلي المستقلة فقط. النسخ السحابي له إعداداته المنفصلة.';
                    if (reconnectButton) reconnectButton.classList.add('hidden');
                    return;
                }
                if (!status.supported) {
                    statusEl.textContent = status.info?.name
                        ? `سبق اختيار مجلد باسم «${status.info.name}»، لكن هذا المتصفح لا يدعم الوصول المباشر إليه الآن. زر «تصدير قاعدة البيانات بالكامل» سينزّل ملف JSON.`
                        : 'هذا المتصفح لا يدعم اختيار مجلد مباشر؛ استخدم زر «تصدير قاعدة البيانات بالكامل» لتنزيل نسخة كاملة على الجهاز.';
                    if (reconnectButton) reconnectButton.classList.add('hidden');
                    return;
                }
                if (!status.selected) {
                    statusEl.textContent = status.info?.name
                        ? `كان مجلد «${status.info.name}» محدداً سابقاً، لكن مقبض المجلد غير متاح في قاعدة هذا الجهاز. أعد اختيار المجلد مرة واحدة؛ لن تُحذف أي نسخة قديمة.`
                        : 'لم يتم تحديد مجلد حفظ بعد. اختر المجلد مرة واحدة، وسيتم حفظ مرجعه في قاعدة البيانات المحلية.';
                    if (reconnectButton) reconnectButton.classList.add('hidden');
                    return;
                }
                const permissionText = status.permission === 'granted'
                    ? 'الإذن نشط — النسخ التلقائي جاهز'
                    : status.permission === 'denied'
                        ? 'الإذن مرفوض — أعد تفعيله من الزر أو أذونات المتصفح'
                        : 'المجلد محفوظ — يحتاج تفعيل إذن الكتابة بعد إعادة فتح المتصفح';
                statusEl.textContent = `المجلد المحفوظ: ${status.name} — ${permissionText}. زر «تصدير قاعدة البيانات بالكامل» سيحفظ النسخة هنا عند نشاط الإذن، وإلا سينزّلها إلى الجهاز.`;
                if (reconnectButton) reconnectButton.classList.toggle('hidden', status.permission === 'granted');
            } catch (error) {
                statusEl.textContent = `تعذر قراءة مجلد النسخ المحفوظ: ${error.message || error}`;
                if (reconnectButton) reconnectButton.classList.remove('hidden');
            }
        },
        reconnectBackupDirectoryPermission: async function() {
            const button = document.getElementById('backup-directory-reconnect');
            if (button) button.disabled = true;
            try {
                const status = await window.BakryBackupDirectory?.reconnectPermission?.();
                if (!status?.selected || status.permission !== 'granted') throw new Error('لم يتم تفعيل إذن المجلد.');
                await this.refreshBackupDirectoryStatus();
                // Run one real verified backup immediately after the user grants access.
                const result = await this.createLocalBackupSnapshot(true, { silent: true, reason: 'backup-directory-permission-restored' });
                this._showStorageStatus(result.saved_to_folder
                    ? 'تمت إعادة تفعيل إذن المجلد وحفظ نسخة JSON كاملة والتحقق منها. سيستمر الحفظ التلقائي ما دام الإذن نشطاً.'
                    : 'تم تفعيل الإذن، لكن تعذر حفظ الملف الخارجي الآن. النسخة الآمنة ما زالت محفوظة داخل قاعدة النسخ المحلية.', result.saved_to_folder ? 'success' : 'warning');
            } catch (error) {
                this._showStorageStatus(`تعذر إعادة تفعيل مجلد النسخ: ${error.message || error}`, 'error');
            } finally {
                if (button) button.disabled = false;
                await this.refreshBackupDirectoryStatus().catch(() => {});
            }
        },
        clearBackupDirectory: async function() {
            try {
                if (window.BakryBackupDirectory?.clear) await window.BakryBackupDirectory.clear();
                else await MotoDB.clearBackupDirectoryHandle();
                await this.refreshBackupDirectoryStatus();
                this._showStorageStatus('تم إلغاء ربط مجلد الحفظ من هذا الجهاز. لم يتم حذف أي ملف JSON موجود داخل المجلد.', 'success');
            } catch (error) {
                this._showStorageStatus(`تعذر إلغاء اختيار المجلد: ${error.message || error}`, 'error');
            }
        },

        _saveBackupToChosenDirectory: async function(blob, filename, quiet = false, requestPermission = false) {
            if (!window.BakryBackupDirectory?.writeVerified) return false;
            try {
                const result = await window.BakryBackupDirectory.writeVerified(blob, filename, { requestPermission });
                if (!result.saved && !quiet && result.reason === 'permission-required') {
                    this._showStorageStatus('مجلد النسخ محفوظ، لكنه يحتاج إذن كتابة. اضغط إعادة تفعيل الإذن ثم أعد المحاولة.', 'warning');
                }
                return Boolean(result.saved);
            } catch (error) {
                console.warn('Bakry verified directory backup failed:', error);
                if (!quiet) this._showStorageStatus(`تعذر حفظ النسخة داخل المجلد المحدد: ${error.message || error}`, 'error');
                return false;
            }
        },

        /* ─────────── DATABASE EXPORT ─────────────────────────────── */
        exportDatabase: async function() {
            if (this._exportWorker) {
                alert('توجد عملية تصدير قيد التنفيذ بالفعل.');
                return;
            }
            this._exportProgressStart('تصدير نسخة احتياطية كاملة');
            try {
                // Initialize the active local/tenant database before the worker opens it.
                // The worker now opens the existing database without pinning an obsolete version.
                await MotoDB.ensureReady();
                const expectedStores = [...(MotoDB.stores || [])];
                if (!expectedStores.length) throw new Error('لم يتم العثور على قائمة جداول قاعدة البيانات الحالية.');
                const activeDatabaseName = String(MotoDB.db?.name || MotoDB.dbName || 'bakry_erp_local');
                const payload = await this._runExportWorker('json', {
                    branding: BRANDING,
                    branches: BRANCHES,
                    exportedBy: currentRole,
                    databaseName: activeDatabaseName,
                    databaseVersion: Number(MotoDB.db?.version || MotoDB.version || 0),
                    storeNames: expectedStores
                });

                const missingCounts = expectedStores.filter(name => !Object.prototype.hasOwnProperty.call(payload.counts || {}, name));
                if (missingCounts.length) throw new Error(`النسخة غير مكتملة؛ لم تُقرأ الجداول التالية: ${missingCounts.join('، ')}. لم يتم تنزيل الملف.`);
                const totalRecords = expectedStores.reduce((sum, name) => {
                    const count = Number(payload.counts[name]);
                    if (!Number.isSafeInteger(count) || count < 0) throw new Error(`تعذر التحقق من عدد سجلات جدول ${name}.`);
                    return sum + count;
                }, 0);
                if (Number(payload.totalRecords) !== totalRecords) throw new Error('فشل التحقق من إجمالي السجلات قبل تنزيل النسخة الاحتياطية.');

                const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
                const filename = `Bakry_ERP_Backup_${dateStr}.json`;
                const backupBlob = payload.blob instanceof Blob
                    ? payload.blob
                    : new Blob([payload.json || ''], { type: 'application/json;charset=utf-8' });
                if (!backupBlob.size) throw new Error('ملف النسخة الاحتياطية فارغ؛ أوقفنا التنزيل لحماية بياناتك.');

                const sizeMB = (backupBlob.size / (1024 * 1024)).toFixed(2);
                const summary = `الحجم: ${sizeMB} ميجابايت\nإجمالي السجلات: ${totalRecords.toLocaleString('ar-EG')}\nعدد الجداول: ${expectedStores.length}\nقاعدة البيانات: ${payload.databaseVersion || MotoDB.version}`;
                if (window.pywebview?.api?.save_backup_manual) {
                    const backupText = await backupBlob.text();
                    const result = await window.pywebview.api.save_backup_manual(backupText, filename);
                    if (result?.success) {
                        alert(`✅ تم تصدير النسخة الاحتياطية الكاملة بنجاح!\n\n${summary}\n\nالمسار: ${result.filepath}`);
                    } else if (!result?.cancelled) {
                        throw new Error(result?.error || 'تعذر حفظ النسخة الاحتياطية.');
                    }
                } else {
                    // The folder permission must already be granted. Permission renewal
                    // is provided by the adjacent explicit button, not a delayed worker prompt.
                    const savedInFolder = await this._saveBackupToChosenDirectory(backupBlob, filename, true, false).catch(() => false);
                    if (!savedInFolder) this._downloadExportFile(backupBlob, filename);
                    const destination = savedInFolder ? 'تم حفظ الملف في مجلد النسخ الاحتياطية المحدد.' : 'تم تنزيل الملف إلى مجلد التنزيلات؛ لم يكن إذن مجلد النسخ نشطاً.';
                    alert(`✅ تم إنشاء نسخة احتياطية كاملة والتحقق من جداولها!\n\n${summary}\n\n${destination}\n\nيحتوي حقل _meta.recordCounts داخل الملف على عدد السجلات في كل جدول للمراجعة.`);
                }
            } catch (error) {
                if (error?.name !== 'AbortError') {
                    console.error('Database export failed:', error);
                    alert('فشل تصدير قاعدة البيانات: ' + (error.message || error));
                }
            } finally {
                this._exportWorker = null;
                this._exportProgressEnd();
            }
        },

        _jsonImportProgressStart: function(file) {
            this._jsonImportProgressEnd();
            const panel = document.createElement('div');
            panel.id = 'db-json-import-progress';
            panel.dir = 'rtl';
            panel.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(15,23,42,.68);backdrop-filter:blur(3px)';
            panel.innerHTML = '<section style="width:min(460px,100%);background:var(--card-bg,#fff);color:var(--text-primary,#111827);border:1px solid var(--border-color,#d1d5db);border-radius:16px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.25)"><div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:12px"><strong id="db-json-import-title" style="font-size:14px">جارٍ قراءة النسخة الاحتياطية...</strong><strong id="db-json-import-value" style="font-size:14px">0%</strong></div><div style="height:11px;border-radius:20px;background:var(--border-color,#e5e7eb);overflow:hidden"><div id="db-json-import-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#d7a941,#f1cf73);transition:width .15s ease"></div></div><p id="db-json-import-detail" style="font-size:12px;line-height:1.8;color:var(--text-secondary,#64748b);margin:10px 0 0">سيتم دمج السجلات دون مسح البيانات الحالية.</p></section>';
            document.body.appendChild(panel);
            this._jsonImportProgressUpdate(0, 'جارٍ قراءة الملف من الجهاز: ' + String(file?.name || 'نسخة JSON'));
        },
        _jsonImportProgressUpdate: function(percent, detail, stage) {
            const panel = document.getElementById('db-json-import-progress');
            if (!panel) return;
            const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
            panel.querySelector('#db-json-import-value').textContent = `${value}%`;
            panel.querySelector('#db-json-import-bar').style.width = `${value}%`;
            panel.querySelector('#db-json-import-detail').textContent = detail || 'جارٍ تجهيز الملف...';
            if (stage) panel.querySelector('#db-json-import-title').textContent = stage;
        },
        _jsonImportProgressEnd: function() {
            document.getElementById('db-json-import-progress')?.remove();
        },

        /* ─────────── DATABASE IMPORT (SMART NON-DESTRUCTIVE MERGE) ────── */
        importDatabase: async function() {
            const fileInput = document.getElementById('db-import-file');
            if (!fileInput || !fileInput.files.length) {
                alert('يرجى اختيار ملف JSON للاستيراد أولاً.');
                return;
            }
            if (this._jsonImportActive) return;
            const file = fileInput.files[0];
            if (!/\.json$/i.test(file.name)) {
                alert('يجب أن يكون الملف بصيغة JSON (.json)');
                return;
            }
            if (CloudSync.isActive?.() && CloudSync.isCloudOnlyDevice?.()) {
                alert('استيراد النسخ الاحتياطية إلى بيانات المنشأة المشتركة متاح من الجهاز الأساسي فقط. هذا الجهاز سحابي فقط؛ يمكنك استخدام وضعه المحلي المستقل دون ربطه بالمنشأة.');
                return;
            }
            this._jsonImportActive = true;
            let importGuardOwner = '';
            let importGuardTimer = null;
            this._jsonImportProgressStart(file);
            const reader = new FileReader();
            reader.onprogress = event => {
                if (event.lengthComputable && event.total > 0) {
                    const percent = Math.round((event.loaded / event.total) * 30);
                    this._jsonImportProgressUpdate(percent, `تمت قراءة ${(event.loaded / 1024 / 1024).toFixed(2)} من ${(event.total / 1024 / 1024).toFixed(2)} ميجابايت من الملف.`, 'قراءة ملف النسخة الاحتياطية');
                }
            };
            reader.onload = async event => {
                try {
                    this._jsonImportProgressUpdate(32, 'اكتملت قراءة الملف. جارٍ فحص البنية والسجلات قبل أي كتابة.', 'فحص النسخة الاحتياطية');
                    await new Promise(resolve => setTimeout(resolve, 0));
                    const parsed = JSON.parse(event.target.result);
                    const normalized = window.BakryBackupCompat?.normalize(parsed, MotoDB.stores);
                    if (!normalized?.ok) throw new Error(normalized?.error || 'صيغة النسخة الاحتياطية غير مدعومة أو لا تحتوي على جداول بيانات معروفة.');
                    const importEntries = Object.entries(normalized.tables);
                    const totalRecords = importEntries.reduce((sum, [, rows]) => sum + rows.length, 0);
                    if (!totalRecords) throw new Error('النسخة الاحتياطية لا تحتوي على سجلات قابلة للاستيراد.');

                    if (CloudSync.isActive() && !CloudSync.initialSyncReady) {
                        this._jsonImportProgressUpdate(33, 'جارٍ إكمال المزامنة الأولية للجهاز الأساسي قبل دمج النسخة...', 'تجهيز الجهاز الأساسي');
                        await CloudSync.bootstrap();
                    }
                    importGuardOwner = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
                    const writeImportGuard = () => localStorage.setItem('bakry_import_guard_v1', JSON.stringify({ owner: importGuardOwner, databaseName: String(MotoDB.dbName||MotoDB.db?.name||''), expiresAt: Date.now() + 120000 }));
                    writeImportGuard();
                    CloudSync._authorizedImport = true;
                    importGuardTimer = setInterval(() => { try { writeImportGuard(); } catch (_) {} }, 30000);
                    this._jsonImportProgressUpdate(35, 'جارٍ انتظار انتهاء أي مزامنة أو استعادة تعمل في تبويب آخر...', 'تأمين عملية الاستيراد');
                    const lockTask = async () => {
                    if (CloudSync.isActive()) {
                        this._jsonImportProgressUpdate(34, 'جارٍ توحيد نسخة هذا الجهاز مع السحابة قبل دمج الملف...', 'مراجعة بيانات المنشأة');
                        // Reconcile first, under the same exclusive lock used by polling,
                        // login bootstrap and cloud restore. Progress is surfaced while
                        // the full snapshot or incremental pages are being reconciled.
                        await CloudSync._syncExclusive({onProgress: progress => {
                            if (progress.stage === 'snapshot') {
                                const pct = 34 + Math.round((progress.completed / Math.max(1, progress.total)) * 4);
                                this._jsonImportProgressUpdate(pct, `جارٍ توحيد بيانات السحابة: اكتمل ${progress.completed} من ${progress.total} جدول.`, 'مراجعة بيانات المنشأة');
                            } else if (progress.stage === 'incremental') {
                                this._jsonImportProgressUpdate(37, `جارٍ استلام التغييرات السحابية (${progress.records || 0} سجل في الدفعة ${progress.page}).`, 'مراجعة بيانات المنشأة');
                            } else if (progress.stage === 'outbox-start') {
                                this._jsonImportProgressUpdate(35, `جارٍ تجهيز ${Number(progress.total||0).toLocaleString('ar-EG')} عملية معلقة قبل الاستيراد...`, 'مراجعة بيانات المنشأة');
                            } else if (progress.stage === 'outbox') {
                                const ratio = progress.total ? progress.completed / progress.total : 1;
                                this._jsonImportProgressUpdate(35 + Math.round(ratio * 3), `تمت مراجعة/رفع ${Number(progress.completed||0).toLocaleString('ar-EG')} من ${Number(progress.total||0).toLocaleString('ar-EG')} عملية معلقة.`, 'مراجعة بيانات المنشأة');
                            }
                        }});
                    }
                    const conflicts = [];
                    let addedCount = 0;
                    let skippedCount = 0;
                    let processedCount = 0;
                    const naturalKeyStores = ['customers', 'suppliers', 'products', 'units', 'sales', 'installments', 'transactions', 'branches'];
                    const importOrder = ['suppliers', 'products', 'customers', 'guarantors', 'units', 'sales', 'installments', 'supplier_dues', 'transactions', 'collection_notes', 'defaults', 'traffic', 'notifications', 'audit_logs', 'outgoing_records', 'branches'];
                    const naturalKeysByStore = new Map(naturalKeyStores.map(store => [store, new Set()]));
                    const cloudIdentityByStore = new Map(importOrder.map(store => [store, new Set()]));
                    const usedIdsByStore = new Map(importOrder.map(store => [store, new Set()]));
                    const initialCountsByStore = new Map();
                    const addedCountsByStore = new Map(importOrder.map(store => [store, 0]));
                    const normalizeImportKey = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
                    const importNaturalKeys = (store, record) => {
                        const keys = [];
                        const add = (label, value) => { const key = normalizeImportKey(value); if (key) keys.push(`${store}:${label}:${key}`); };
                        if (store === 'customers' || store === 'suppliers') {
                            add('code', record.code);
                            if (record.nid) {
                                let nid = record.nid;
                                try { nid = App.Security.decrypt(record.nid) || record.nid; } catch (_) {}
                                const digits = String(nid).replace(/[^0-9]/g, '');
                                if (digits.length === 14) add('national-id', digits);
                            }
                        } else if (store === 'products') {
                            add('code', record.code);
                            if (record.brand && record.year) add('model', `${record.brand}|${record.year}|${record.cc || ''}`);
                        } else if (store === 'units') {
                            // Chassis/motor values may repeat in legacy exports or separate sale histories.
                            // Unit identity is protected by its primary ID / cloud UUID, never by serial text alone.
                            // Keep the branch explicit so serial collisions do not silently skip valid units.
                        } else if (store === 'sales') {
                            add('invoice', record.invoiceNo);
                        } else if (store === 'installments') {
                            if (record.saleId !== undefined && record.installmentNumber !== undefined) add('sale-installment', `${record.saleId}|${record.installmentNumber}`);
                        } else if (store === 'transactions') {
                            add('code', record.code);
                        } else if (store === 'branches') {
                            if (record.configType === 'business_settings') add('settings', 'business_settings');
                            else if (record.configType === 'operating_branch') add('branch', record.name);
                        }
                        return keys;
                    };
                    const rememberImportRecord = (store, record) => {
                        const target = naturalKeysByStore.get(store);
                        if (!target) return;
                        importNaturalKeys(store, record).forEach(key => target.add(key));
                    };
                    for (const store of importOrder) {
                        const existingRows = await MotoDB.getAll(store);
                        initialCountsByStore.set(store, existingRows.length);
                        existingRows.forEach(row => {
                            if (naturalKeyStores.includes(store)) rememberImportRecord(store, row);
                            if (row?._cloudUuid) cloudIdentityByStore.get(store)?.add(String(row._cloudUuid).toLowerCase());
                            const id = Number(row?.id);
                            if (Number.isSafeInteger(id) && id > 0) usedIdsByStore.get(store)?.add(id);
                        });
                    }
                    if (CloudSync.isActive()) {
                        // Include remote tombstones too: a backup must not silently
                        // resurrect a record deliberately deleted on another device.
                        this._jsonImportProgressUpdate(39, 'تمت مراجعة النسخة المحلية. جارٍ التحقق من هويات السجلات المحذوفة بالسحابة...', 'التحقق من هوية السجلات السحابية');
                        const remoteSnapshot = await CloudSync.fetchAll({onProgress: progress => {
                            const pct = 39 + Math.round((progress.completed / Math.max(1, progress.total)) * 3);
                            this._jsonImportProgressUpdate(pct, `تم فحص ${progress.completed} من ${progress.total} جدول سحابي؛ ${Number(progress.records||0).toLocaleString('ar-EG')} سجل في آخر جدول.`, 'التحقق من هوية السجلات السحابية');
                        }});
                        for (const store of importOrder) {
                            for (const remoteRow of (remoteSnapshot[store] || [])) {
                                if (remoteRow?.record_uuid) cloudIdentityByStore.get(store)?.add(String(remoteRow.record_uuid).toLowerCase());
                            }
                        }
                    }
                    const storeArabic = {
                        customers: 'العملاء', suppliers: 'الموردين', products: 'المنتجات', units: 'وحدات المخزون',
                        sales: 'المبيعات', installments: 'جداول الأقساط', transactions: 'حركة الخزينة', guarantors: 'الضامنين',
                        supplier_dues: 'مستحقات الموردين', audit_logs: 'سجل العمليات', branches: 'الفروع', defaults: 'إخطارات المرور',
                        traffic: 'متابعة المرور', notifications: 'الإشعارات', collection_notes: 'ملاحظات التحصيل'
                    };
                    const IMPORT_BATCH_SIZE = 100;
                    const describeImportFailure = (store, record, error) => {
                        const errMsg = String(error?.message || error || 'تعذر حفظ السجل');
                        const isConstraint = error?.name === 'ConstraintError' || /constraint|مكرر|فريدة/i.test(errMsg);
                        let conflictDesc = record.code || record.name || `سجل رقم (${record.id ?? 'بدون رقم'})`;
                        if (store === 'customers' && record.nid) conflictDesc = `الرقم القومي: ${record.nid} | الاسم: ${record.name || ''}`;
                        else if (store === 'units' && record.chassis) conflictDesc = `الشاسيه: ${record.chassis}`;
                        else if (store === 'sales' && record.invoiceNo) conflictDesc = `رقم الفاتورة: ${record.invoiceNo}`;
                        return { store: storeArabic[store] || store, desc: String(conflictDesc), reason: isConstraint ? 'السجل موجود بالفعل أو توجد قيمة فريدة مكررة؛ تم تخطيه دون حذف البيانات الحالية.' : errMsg.slice(0, 140) };
                    };
                    const flushImportBatch = async (store, batch) => {
                        if (!batch.length) return;
                        const entries = batch.splice(0, batch.length);
                        try {
                            // Import owns the exclusive data lock already. Use the
                            // unlocked batch primitive to avoid a nested Web Lock.
                            const ids = await MotoDB._addBatchUnlocked(store, entries.map(entry => entry.record), {freshIdentities: true});
                            entries.forEach((entry, index) => {
                                const id = Number(ids?.[index] ?? entry.record.id);
                                if (Number.isSafeInteger(id) && id > 0) usedIdsByStore.get(store)?.add(id);
                                addedCountsByStore.set(store, (addedCountsByStore.get(store) || 0) + 1);
                                addedCount++;
                            });
                        } catch (batchError) {
                            // A single IndexedDB constraint must not discard the other
                            // rows in the batch. Retry row-by-row under the same import
                            // lock, preserving the old non-destructive behavior.
                            for (const entry of entries) {
                                try {
                                    const id = await MotoDB._addUnlocked(store, entry.record);
                                    if (Number.isSafeInteger(Number(id)) && Number(id) > 0) usedIdsByStore.get(store)?.add(Number(id));
                                    addedCountsByStore.set(store, (addedCountsByStore.get(store) || 0) + 1);
                                    addedCount++;
                                } catch (rowError) {
                                    skippedCount++;
                                    conflicts.push(describeImportFailure(store, entry.source, rowError || batchError));
                                }
                            }
                        }
                    };
                    for (const store of importOrder) {
                        const rows = normalized.tables[store] || [];
                        const importBatch = [];
                        for (const record of rows) {
                            const recCopy = { ...record };
                            const originalId = recCopy.id;
                            const naturalKeys = importNaturalKeys(store, record);
                            const importedCloudUuid = String(record?._cloudUuid || '').trim().toLowerCase();
                            const duplicateCloudIdentity = Boolean(importedCloudUuid && cloudIdentityByStore.get(store)?.has(importedCloudUuid));
                            const duplicateKey = naturalKeys.find(key => naturalKeysByStore.get(store)?.has(key));
                            const numericId = recCopy.id === undefined || recCopy.id === null || recCopy.id === '' ? null : Number(recCopy.id);
                            const invalidId = numericId !== null && (!Number.isSafeInteger(numericId) || numericId <= 0);
                            const duplicateId = numericId !== null && !invalidId && usedIdsByStore.get(store)?.has(numericId);
                            if (duplicateCloudIdentity) {
                                skippedCount++;
                                const conflictDesc = record.invoiceNo || record.chassis || record.motor || record.code || record.name || `سجل رقم (${originalId ?? 'بدون رقم'})`;
                                conflicts.push({ store: storeArabic[store] || store, desc: String(conflictDesc), reason: 'تم تخطي السجل لأن هويته السحابية موجودة بالفعل على هذا الجهاز أو السيرفر؛ احتفظنا بالنسخة الأحدث ولم ننشئ سجلاً مكرراً.' });
                            } else if (duplicateKey) {
                                skippedCount++;
                                const conflictDesc = record.invoiceNo || record.chassis || record.motor || record.code || record.name || `سجل رقم (${originalId ?? 'بدون رقم'})`;
                                conflicts.push({ store: storeArabic[store] || store, desc: String(conflictDesc), reason: 'تم تخطي السجل لأنه يطابق رقمًا أو هوية موجودة بالفعل؛ لم يتم إنشاء نسخة مكررة أو تعديل السجل الحالي.' });
                            } else if (duplicateId) {
                                skippedCount++;
                                conflicts.push({ store: storeArabic[store] || store, desc: String(record.code || record.name || `سجل رقم (${originalId})`), reason: 'رقم السجل الداخلي مستخدم بالفعل في هذا الجدول؛ تم تخطيه لحماية الروابط بين السجلات وعدم استبدال بيانات موجودة.' });
                            } else {
                                // Cloud UUID/revision values inside a portable JSON
                                // backup are not live concurrency credentials. Give
                                // genuinely new imported rows fresh identities at revision zero.
                                delete recCopy._cloudUuid;
                                delete recCopy._cloudRevision;
                                recCopy._cloudUuid = MotoDB.makeRecordUuid();
                                recCopy._cloudRevision = 0;
                                if (invalidId) {
                                    // Preserve legacy handling for malformed/non-numeric
                                    // IDs instead of coercing them through the batch path.
                                    await flushImportBatch(store, importBatch);
                                    try {
                                        const id = await MotoDB._addUnlocked(store, recCopy);
                                        if (Number.isSafeInteger(Number(id)) && Number(id) > 0) usedIdsByStore.get(store)?.add(Number(id));
                                        if (importedCloudUuid) cloudIdentityByStore.get(store)?.add(importedCloudUuid);
                                        cloudIdentityByStore.get(store)?.add(String(recCopy._cloudUuid).toLowerCase());
                                        naturalKeys.forEach(key => naturalKeysByStore.get(store)?.add(key));
                                        addedCountsByStore.set(store, (addedCountsByStore.get(store) || 0) + 1);
                                        addedCount++;
                                    } catch (addError) {
                                        skippedCount++;
                                        conflicts.push(describeImportFailure(store, record, addError));
                                    }
                                } else {
                                    importBatch.push({record: recCopy, source: record});
                                    if (numericId !== null) usedIdsByStore.get(store)?.add(numericId);
                                    if (importedCloudUuid) cloudIdentityByStore.get(store)?.add(importedCloudUuid);
                                    cloudIdentityByStore.get(store)?.add(String(recCopy._cloudUuid).toLowerCase());
                                    naturalKeys.forEach(key => naturalKeysByStore.get(store)?.add(key));
                                    if (importBatch.length >= IMPORT_BATCH_SIZE) await flushImportBatch(store, importBatch);
                                }
                            }
                            processedCount++;
                            if (processedCount % IMPORT_BATCH_SIZE === 0 || processedCount === totalRecords) {
                                await flushImportBatch(store, importBatch);
                                const pct = 42 + Math.round((processedCount / totalRecords) * 58);
                                this._jsonImportProgressUpdate(pct, `تمت معالجة ${processedCount.toLocaleString('ar-EG')} من ${totalRecords.toLocaleString('ar-EG')} سجل — أضيف ${addedCount.toLocaleString('ar-EG')} وتُخطي ${skippedCount.toLocaleString('ar-EG')}.`, 'دمج سجلات النسخة الاحتياطية على دفعات');
                                await new Promise(resolve => setTimeout(resolve, 0));
                            }
                        }
                        await flushImportBatch(store, importBatch);
                    }

                    const importedBranches = normalized.branches;
                    if (Array.isArray(importedBranches) && importedBranches.length) {
                        importedBranches.forEach(branch => {
                            const name = typeof branch === 'string' ? branch : (branch?.name || branch?.branchName);
                            if (name && !LEGACY_DEFAULT_BRANCHES.has(String(name).trim()) && !BRANCHES.includes(String(name).trim())) BRANCHES.push(String(name).trim());
                        });
                        await this.saveBranches();
                    }
                    // Restore the local branch preference from a full portable backup
                    // only in standalone local mode. A cloud tenant keeps its own branch identity.
                    if (!CloudSync.isActive() && normalized.defaultBranch && BRANCHES.includes(normalized.defaultBranch)) {
                        await window.BakryLocalPreferences?.setDefaultBranch?.(normalized.defaultBranch, BRANCHES);
                    }
                    const importCountAudit = {};
                    for (const store of importOrder) {
                        if (store === 'branches') continue; // Branch names are reconciled by BakryBranchIdentity above.
                        const before = Number(initialCountsByStore.get(store) || 0);
                        const added = Number(addedCountsByStore.get(store) || 0);
                        const actual = (await MotoDB.getAll(store)).length;
                        const expected = before + added;
                        importCountAudit[store] = { before, added, after: actual, expected };
                        if (actual !== expected) {
                            throw new Error(`فشل تحقق أعداد السجلات بعد الاستيراد في جدول ${store}: قبل ${before} + أضيف ${added} = متوقع ${expected}، لكن الموجود ${actual}. لم نحذف أو نستبدل أي سجل قائم.`);
                        }
                    }
                    this._lastJsonImportCountAudit = Object.freeze(importCountAudit);
                    await App.loadAllData();
                    fileInput.value = '';
                    App.logActivity('استيراد قاعدة بيانات', `دمج نسخة ${normalized.sourceFormat} بنجاح (تم إضافة ${addedCount} سجل وتخطي ${skippedCount} تعارض)`);
                    App.saveAutoBackup();
                    this._jsonImportProgressUpdate(100, `اكتمل الدمج: ${addedCount.toLocaleString('ar-EG')} سجل جديد، وتم تخطي ${skippedCount.toLocaleString('ar-EG')} سجل موجود أو مكرر دون حذف البيانات الحالية.`, 'اكتمل الاستيراد بنجاح');
                    this.showConflictReport(conflicts, addedCount);
                    };
                    const importLockOptions = { timeoutMs: 300000, databaseName: String(MotoDB.dbName || MotoDB.db?.name || 'bakry_erp_local') };
                    const lockOutcome = CloudSync.isActive()
                        ? await CloudSync.withImportLock(lockTask, importLockOptions)
                        : await window.BakryBackupImportCoordinator.withImportLock(lockTask, importLockOptions);
                    if (!lockOutcome?.acquired) throw new Error('تعذر الحصول على قفل آمن لقاعدة البيانات. لم نبدأ دمج الملف.');
                    if (CloudSync.isActive()) CloudSync.schedule(350);
                    setTimeout(() => this._jsonImportProgressEnd(), 1400);
                } catch (importError) {
                    console.error('Database import failed:', importError);
                    this._jsonImportProgressUpdate(100, 'توقف الاستيراد: ' + (importError?.message || importError) + '. قد تكون بعض السجلات أضيفت قبل التوقف؛ لم يتم حذف أو استبدال السجلات الحالية.', 'تعذر إكمال الاستيراد');
                    setTimeout(() => this._jsonImportProgressEnd(), 3500);
                    alert('تعذر استيراد النسخة الاحتياطية: ' + (importError?.message || importError) + '\n\nقد تكون بعض السجلات أضيفت قبل التوقف. لم يتم حذف أو استبدال السجلات الحالية. راجع تقرير التعارضات ثم أعد المحاولة عند الحاجة.');
                } finally {
                    if (importGuardTimer) clearInterval(importGuardTimer);
                    if (importGuardOwner) { try { const current=JSON.parse(localStorage.getItem('bakry_import_guard_v1')||'null'); if(current?.owner===importGuardOwner) localStorage.removeItem('bakry_import_guard_v1'); } catch (_) {} }
                    if (CloudSync) CloudSync._authorizedImport = false;
                    this._jsonImportActive = false;
                }
            };
            reader.onerror = () => {
                this._jsonImportProgressUpdate(100, 'تعذر قراءة ملف النسخة الاحتياطية من الجهاز.', 'فشل قراءة الملف');
                setTimeout(() => this._jsonImportProgressEnd(), 2500);
                this._jsonImportActive = false;
                alert('تعذر قراءة ملف النسخة الاحتياطية من الجهاز.');
            };
            reader.onabort = () => {
                this._jsonImportProgressEnd();
                this._jsonImportActive = false;
            };
            try { reader.readAsText(file); }
            catch (error) {
                this._jsonImportProgressEnd();
                this._jsonImportActive = false;
                alert('تعذر بدء قراءة ملف النسخة الاحتياطية: ' + (error.message || error));
            }
        },

        _cleanText: function(value) {
            if (value === null || value === undefined) return '';
            return String(value).replace(/\s+/g, ' ').trim();
        },

        _digitsOnly: function(value) {
            const text = this._cleanText(value);
            const digits = text.replace(/[^\d]/g, '');
            return digits;
        },

        _toNumber: function(value) {
            if (value === null || value === undefined || value === '') return null;
            const cleaned = String(value).replace(/[^\d.-]/g, '').trim();
            if (!cleaned) return null;
            const num = Number(cleaned);
            return Number.isFinite(num) ? num : null;
        },

        _isPhone: function(value) {
            const digits = this._digitsOnly(value);
            return /^01\d{9,10}$/.test(digits);
        },

        _isNid: function(value) {
            const digits = this._digitsOnly(value);
            return /^\d{14}$/.test(digits);
        },

        _looksLikeLocation: function(text) {
            const val = this._cleanText(text);
            if (!val) return false;
            return /(الجيزة|القاهرة|المنصورة|الوراق|البراجيل|أوسيم|اوسيم|الحوامدية|البدراشين|مركز|قرية|امبابه|إمبابة|عزت|عزيز|ش|شارع|مصر|الجيزه)/.test(val);
        },

        _looksLikePersonName: function(text) {
            const val = this._cleanText(text);
            if (!val) return false;
            if (this._isPhone(val) || this._isNid(val)) return false;
            if (/\d/.test(val)) return false;
            if (this._looksLikeLocation(val)) return false;
            const words = val.split(/\s+/).filter(Boolean);
            return words.length >= 2;
        },

        _dateToYmd: function(value) {
            if (!value) return '';
            if (value instanceof Date && !isNaN(value.getTime())) {
                const yyyy = value.getFullYear();
                const mm = String(value.getMonth() + 1).padStart(2, '0');
                const dd = String(value.getDate()).padStart(2, '0');
                return `${yyyy}-${mm}-${dd}`;
            }
            const text = this._cleanText(value);
            if (!text) return '';
            const parsed = new Date(text);
            if (!isNaN(parsed.getTime())) {
                const yyyy = parsed.getFullYear();
                const mm = String(parsed.getMonth() + 1).padStart(2, '0');
                const dd = String(parsed.getDate()).padStart(2, '0');
                return `${yyyy}-${mm}-${dd}`;
            }
            return '';
        },

        _firstNonEmpty: function(values) {
            for (const v of values || []) {
                const txt = this._cleanText(v);
                if (txt) return txt;
            }
            return '';
        },

        _firstNumber: function(values) {
            for (const v of values || []) {
                const num = this._toNumber(v);
                if (num !== null) return num;
            }
            return null;
        },

        _firstDate: function(values) {
            for (const v of values || []) {
                const ymd = this._dateToYmd(v);
                if (ymd) return ymd;
            }
            return '';
        },

        _generateUniqueDigits: function(existingSet, length = 14, prefixDigit = '9') {
            const now = String(Date.now());
            const base = (prefixDigit + now).replace(/\D/g, '').slice(0, length);
            let candidate = base.padEnd(length, '0').slice(0, length);
            let counter = 0;
            while (existingSet.has(candidate)) {
                counter += 1;
                const suffix = String(counter).padStart(3, '0');
                candidate = (prefixDigit + now + suffix).replace(/\D/g, '').slice(0, length).padEnd(length, '0');
            }
            existingSet.add(candidate);
            return candidate;
        },

        _generateUniqueChassis: function(existingSet) {
            return this._generateUniqueDigits(existingSet, 14, '9');
        },

        _generateUniqueMotor: function(existingSet) {
            return this._generateUniqueDigits(existingSet, 14, '8');
        },

        /* ───── Smart Excel import: safe worker parsing + responsive progress ───── */
        _importRun: null,

        _importNormalizeHeader: function(value) {
            return String(value == null ? '' : value)
                .normalize('NFKD')
                .replace(/[\u064B-\u065F\u0670]/g, '')
                .replace(/\u0640/g, '')
                .replace(/[أإآ]/g, 'ا')
                .replace(/ى/g, 'ي')
                .replace(/[ؤ]/g, 'و')
                .replace(/[ئ]/g, 'ي')
                .toLowerCase()
                .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
                .trim()
                .replace(/\s+/g, ' ');
        },

        _importPick: function(row, aliases, fallback = '') {
            if (!row || typeof row !== 'object') return fallback;
            const wanted = new Set((Array.isArray(aliases) ? aliases : [aliases]).map(a => this._importNormalizeHeader(a)));
            for (const key of Object.keys(row)) {
                if (wanted.has(this._importNormalizeHeader(key))) {
                    const value = row[key];
                    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
                }
            }
            return fallback;
        },

        _importProgressStart: function(file) {
            const input = document.getElementById('db-import-excel-file');
            const host = input && (input.closest('.form-group') || input.parentElement);
            if (!host) return;
            let panel = document.getElementById('db-import-progress');
            if (!panel) {
                panel = document.createElement('div');
                panel.id = 'db-import-progress';
                panel.style.cssText = 'display:none;margin-top:12px;padding:12px;border:1px solid var(--border-color);border-radius:10px;background:var(--card-bg,rgba(0,0,0,.025));';
                panel.innerHTML = '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:8px"><strong id="db-import-progress-title" style="font-size:12px">جارٍ تجهيز ملف Excel...</strong><span id="db-import-progress-value" style="font-size:12px;font-weight:700">0%</span></div><div style="height:9px;border-radius:20px;background:var(--border-color);overflow:hidden"><div id="db-import-progress-bar" style="height:100%;width:0%;background:var(--primary,#2563eb);transition:width .15s ease"></div></div><div id="db-import-progress-detail" style="font-size:11px;color:var(--text-secondary);margin-top:7px">سيظل بإمكانك استخدام بقية النظام أثناء الاستيراد.</div><button type="button" id="db-import-cancel" class="btn btn-danger btn-sm" style="margin-top:9px;padding:6px 12px">إلغاء الاستيراد</button>';
                host.appendChild(panel);
            }
            panel.style.display = 'block';
            const title = document.getElementById('db-import-progress-title');
            const detail = document.getElementById('db-import-progress-detail');
            const bar = document.getElementById('db-import-progress-bar');
            const val = document.getElementById('db-import-progress-value');
            const cancel = document.getElementById('db-import-cancel');
            if (title) title.textContent = 'جارٍ تجهيز: ' + (file && file.name ? file.name : 'ملف Excel');
            if (detail) detail.textContent = 'سيظل بإمكانك استخدام بقية النظام. الإلغاء يوقف المعالجة بعد السجل الجاري، ولا يحذف ما تم حفظه بالفعل.';
            if (bar) bar.style.width = '0%';
            if (val) val.textContent = '0%';
            if (cancel) {
                cancel.disabled = false;
                cancel.textContent = 'إلغاء الاستيراد';
                cancel.onclick = () => {
                    if (!this._importRun) return;
                    this._importRun.cancelled = true;
                    if (typeof this._importRun.cancelWorker === 'function') this._importRun.cancelWorker();
                    cancel.disabled = true;
                    cancel.textContent = 'جارٍ الإيقاف الآمن...';
                    if (detail) detail.textContent = 'سيتم التوقف بعد انتهاء السجل الجاري. السجلات التي حُفظت بالفعل ستظل محفوظة.';
                };
            }
        },

        _importProgress: function(done, total, stage) {
            const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
            const bar = document.getElementById('db-import-progress-bar');
            const val = document.getElementById('db-import-progress-value');
            const title = document.getElementById('db-import-progress-title');
            const detail = document.getElementById('db-import-progress-detail');
            if (bar) bar.style.width = pct + '%';
            if (val) val.textContent = pct + '%';
            if (title) title.textContent = stage || 'جارٍ الاستيراد...';
            if (detail) detail.textContent = total ? `تمت معالجة ${done.toLocaleString('ar-EG')} من ${total.toLocaleString('ar-EG')} سجل. يمكنك استخدام بقية النظام أثناء العملية.` : 'جارٍ فحص الملف...';
        },

        _importYield: async function(done, total, stage, force = false) {
            const run = this._importRun;
            if (run && run.cancelled) {
                const error = new Error('تم إلغاء الاستيراد بناءً على طلب المستخدم.');
                error.code = 'IMPORT_CANCELLED';
                throw error;
            }
            if (force || done % 10 === 0) {
                this._importProgress(done, total, stage);
                await new Promise(resolve => setTimeout(resolve, 0));
                if (run && run.cancelled) {
                    const error = new Error('تم إلغاء الاستيراد بناءً على طلب المستخدم.');
                    error.code = 'IMPORT_CANCELLED';
                    throw error;
                }
            }
        },

        _importProgressEnd: function() {
            const panel = document.getElementById('db-import-progress');
            if (panel) panel.style.display = 'none';
            const cancel = document.getElementById('db-import-cancel');
            if (cancel) cancel.onclick = null;
            this._importRun = null;
        },

        _readWorkbookOffThread: async function(file, run = this._importRun) {
            if (typeof XLSX === 'undefined') throw new Error('مكتبة Excel غير متوفرة حالياً.');
            if (typeof Worker === 'undefined') throw new Error('هذا المتصفح لا يدعم تشغيل قراءة Excel في عملية منفصلة. استخدم إصداراً حديثاً من Chrome أو Edge أو Firefox حتى لا تتجمد الواجهة.');
            const buffer = await file.arrayBuffer();
            if (run && run.cancelled) {
                const error = new Error('تم إلغاء الاستيراد.'); error.code = 'IMPORT_CANCELLED'; throw error;
            }
            return new Promise((resolve, reject) => {
                let worker;
                let settled = false;
                const cleanup = () => {
                    if (run) run.cancelWorker = null;
                    try { worker && worker.terminate(); } catch (_) {}
                };
                const fail = error => {
                    if (settled) return;
                    settled = true; cleanup(); reject(error);
                };
                try {
                    worker = new Worker(new URL('js/excel-import-worker.js', window.location.href));
                } catch (error) {
                    fail(new Error('تعذر تشغيل عامل قراءة Excel. لم يتم تشغيل التحليل على الواجهة الرئيسية حتى لا يتوقف الموقع: ' + (error.message || '')));
                    return;
                }
                if (run) run.cancelWorker = () => {
                    const error = new Error('تم إلغاء الاستيراد.'); error.code = 'IMPORT_CANCELLED'; fail(error);
                };
                worker.onmessage = event => {
                    if (settled) return;
                    const result = event.data || {};
                    if (!result.ok) { fail(new Error(result.error || 'تعذر تحليل ملف Excel.')); return; }
                    try {
                        const workbook = { SheetNames: result.sheetNames || [], Sheets: {}, _rowsBySheet: {}, _recordsBySheet: {} };
                        workbook.SheetNames.forEach(name => {
                            const parsedSheet = (result.sheets && result.sheets[name]) || {};
                            workbook._rowsBySheet[name] = parsedSheet.rows || [];
                            workbook._recordsBySheet[name] = parsedSheet.records || [];
                        });
                        settled = true; cleanup(); resolve(workbook);
                    } catch (error) { fail(error); }
                };
                worker.onerror = error => fail(new Error('تعذر تشغيل عامل قراءة Excel: ' + (error.message || 'خطأ غير معروف')));
                try { worker.postMessage(buffer, [buffer]); }
                catch (error) { fail(new Error('تعذر إرسال ملف Excel إلى عملية القراءة المنفصلة: ' + error.message)); }
            });
        },

        _findSmartHeaderMap: function(rows) {
            const aliases = {
                customerName: ['اسم العميل', 'اسم العميل بالكامل', 'الاسم الكامل', 'العميل'],
                customerNid: ['الرقم القومي للعميل', 'رقم قومي العميل', 'الرقم القومي', 'رقم بطاقة العميل'],
                customerPhone: ['رقم موبايل العميل', 'هاتف العميل', 'رقم الهاتف للعميل', 'رقم الموبايل', 'موبايل العميل'],
                customerAddress: ['عنوان العميل', 'محل الإقامة والسكن', 'عنوان السكن للعميل', 'العنوان بالتفصيل'],
                brand: ['الموديل', 'الماركة والنوع', 'الماركة والموديل', 'نوع المركبة', 'الماركة'],
                modelYear: ['سنة الموديل', 'عام الموديل', 'سنة الصنع', 'موديل السنة'],
                salePrice: ['سعر البيع الفعلي', 'سعر البيع', 'ثمن البيع'],
                downpayment: ['المقدم المدفوع', 'المقدم'],
                remainingAmount: ['المبلغ المتبقي', 'الباقي', 'المتبقي'],
                monthlyPayment: ['القسط الشهري', 'قسط الشهر', 'قيمة القسط'],
                months: ['عدد أشهر التقسيط', 'عدد الشهور', 'مدة التقسيط'],
                saleDate: ['تاريخ البيع', 'تاريخ البيع yyyy mm dd'],
                firstInstallmentDate: ['تاريخ أول قسط', 'تاريخ اول قسط', 'بداية الأقساط'],
                branch: ['الفرع', 'الفرع المباع منه'],
                invoiceNo: ['رقم الفاتورة', 'رقم العقد'],
                type: ['نوع البيع', 'نوع البيع (كاش/تقسيط)', 'نوع المعاملة'],
                chassis: ['رقم الشاسيه', 'رقم الشاسية', 'الشاسيه', 'الشاسية', 'شاسيه', 'شاسية'],
                motor: ['رقم الموتور', 'الموتور', 'رقم المحرك'],
                g1Name: ['اسم الضامن 1', 'الضامن 1 الاسم الكامل', 'اسم الضامن الأول'],
                g1Phone: ['هاتف الضامن 1', 'رقم هاتف الضامن 1', 'رقم الضامن 1', 'هاتف الضامن الأول'],
                g1Nid: ['رقم بطاقة الضامن 1', 'الرقم القومي للضامن 1', 'رقم قومي الضامن 1'],
                g1Address: ['عنوان الضامن 1', 'محل إقامة الضامن 1'],
                g2Name: ['اسم الضامن 2', 'الضامن 2 الاسم الكامل', 'اسم الضامن الثاني'],
                g2Phone: ['هاتف الضامن 2', 'رقم هاتف الضامن 2', 'رقم الضامن 2', 'هاتف الضامن الثاني'],
                g2Nid: ['رقم بطاقة الضامن 2', 'الرقم القومي للضامن 2', 'رقم قومي الضامن 2'],
                g2Address: ['عنوان الضامن 2', 'محل إقامة الضامن 2'],
                notes: ['ملاحظات', 'ملاحظات الفاتورة والضمان']
            };
            const normalizedAliases = {};
            Object.keys(aliases).forEach(key => normalizedAliases[key] = aliases[key].map(a => this._importNormalizeHeader(a)));
            const limit = Math.min((rows || []).length, 50);
            for (let rowIndex = 0; rowIndex < limit; rowIndex++) {
                const row = rows[rowIndex] || [];
                const headers = row.map(value => this._importNormalizeHeader(value));
                const map = {};
                // Match complete normalized header names only. Substring matching can
                // confuse (for example) a guarantor NID with the customer's NID.
                for (const key of Object.keys(normalizedAliases)) {
                    const colIndex = headers.findIndex(header => header && normalizedAliases[key].includes(header));
                    if (colIndex >= 0) map[key] = colIndex;
                }
                if (map.customerPhone === undefined) {
                    const genericPhone = headers.findIndex(header => header === 'رقم الهاتف');
                    if (genericPhone >= 0) map.customerPhone = genericPhone;
                }
                if (map.customerAddress === undefined) {
                    const genericAddress = headers.findIndex(header => header === 'العنوان');
                    if (genericAddress >= 0) map.customerAddress = genericAddress;
                }
                if (map.customerName !== undefined && (map.chassis !== undefined || map.motor !== undefined) && (map.brand !== undefined || map.salePrice !== undefined)) {
                    return { headerIndex: rowIndex, columns: map };
                }
            }
            return null;
        },

        _normalizeWorkbookRows: function(worksheet) {
            return XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: false, defval: '' });
        },

        _looksLikeSmartImportSheet: function(rows) {
            const preview = rows.slice(0, 20).flat().map(v => this._cleanText(v)).join(' | ');
            return preview.includes('اسم العميل') && (preview.includes('شاسية') || preview.includes('شاسيه') || preview.includes('موتور') || preview.includes('الضامنين'));
        },

        _extractSmartGroups: function(rows, startIndex, headerMap = null) {
            const groups = [];
            let current = [];
            const columns = headerMap && headerMap.columns ? headerMap.columns : null;
            const val = (row, key, fallbackIndex) => this._cleanText(row && row[columns && columns[key] !== undefined ? columns[key] : fallbackIndex]);
            const isStartRow = (row) => {
                if (!row) return false;
                const name = val(row, 'customerName', 1);
                if (!name || this._isPhone(name) || this._isNid(name)) return false;
                const hasSaleData = !!(
                    val(row, 'brand', 3) || val(row, 'chassis', 13) || val(row, 'motor', 14) ||
                    this._toNumber(val(row, 'salePrice', 4)) !== null ||
                    this._dateToYmd(val(row, 'saleDate', 9))
                );
                return hasSaleData;
            };
            for (let i = startIndex; i < rows.length; i++) {
                const row = rows[i] || [];
                const anyVisible = row.some(cell => this._cleanText(cell));
                if (!anyVisible) continue;
                if (isStartRow(row) && current.length) {
                    groups.push(current);
                    current = [];
                }
                current.push(row);
            }
            if (current.length) groups.push(current);
            return groups;
        },

        _parseSmartGroup: function(group, fallbackBranch, existingNids, existingPhones, existingChassis, existingMotors, importIndex, headerMap = null) {
            const columns = headerMap && headerMap.columns ? headerMap.columns : null;
            if (!columns) {
                const main = group[0] || [];
                const col11Texts = group.map(r => this._cleanText(r[10])).filter(Boolean);
                const col12Texts = group.map(r => this._cleanText(r[11])).filter(Boolean);
                const allTexts = group.flat().map(v => this._cleanText(v)).filter(Boolean);
                const customerName = this._firstNonEmpty([main[1], ...group.slice(1).map(r => r[1])]) || `عميل مستورد ${importIndex + 1}`;
                const brand = this._firstNonEmpty([main[3], ...group.slice(1).map(r => r[3])]) || 'غير محدد';
                let customerAddress = this._firstNonEmpty([main[2], ...group.slice(1).map(r => r[2])]) || fallbackBranch;
                const salePrice = this._firstNumber([main[4], ...group.slice(1).map(r => r[4])]) || 0;
                const downpayment = this._firstNumber([main[5], ...group.slice(1).map(r => r[5])]) || 0;
                const remainingAmount = this._firstNumber([main[6], ...group.slice(1).map(r => r[6])]);
                const monthlyPayment = this._firstNumber([main[7], ...group.slice(1).map(r => r[7])]) || 0;
                let months = this._firstNumber([main[8], ...group.slice(1).map(r => r[8])]) || 0;
                const saleDate = this._firstDate([main[9], ...group.slice(1).map(r => r[9])]) || new Date().toISOString().slice(0, 10);
                const nid = allTexts.map(t => this._digitsOnly(t)).find(v => /^\d{14}$/.test(v)) || this._generateUniqueDigits(existingNids, 14, '9');
                const phones = allTexts.map(t => (String(t).match(/01\d{9,10}/g) || [])[0]).filter(Boolean);
                const phone = phones[0] || this._generateUniqueDigits(existingPhones, 11, '01').slice(0, 11);
                const chassis = this._firstNonEmpty([main[13], ...group.slice(1).map(r => r[13])]) || this._generateUniqueChassis(existingChassis);
                const motor = this._firstNonEmpty([main[14], ...group.slice(1).map(r => r[14])]) || this._generateUniqueMotor(existingMotors);
                if (!months && monthlyPayment && remainingAmount) months = Math.max(Math.round(remainingAmount / monthlyPayment), 0);
                return { customer: { name: customerName, nid, address: customerAddress, phone }, sale: { brand, salePrice, downpayment, remainingAmount: remainingAmount == null ? Math.max(salePrice - downpayment, 0) : remainingAmount, monthlyPayment, months, saleDate, firstInstallmentDate: saleDate, chassis, motor, g1Name: col11Texts[0] || customerName, g1Phone: phones[0] || phone, g1Nid: '', g1Address: customerAddress, g2Name: col11Texts[1] || '', g2Phone: phones[1] || '', g2Nid: '', g2Address: '', notes: 'مستورد من Excel الذكي', type: (months > 0 || (remainingAmount || 0) > 0) ? 'installment' : 'cash', branch: fallbackBranch, invoiceNo: '' } };
            }

            const getValues = key => columns[key] === undefined ? [] : group.map(row => this._cleanText(row[columns[key]])).filter(Boolean);
            const first = key => getValues(key)[0] || '';
            const firstNumber = key => {
                for (const value of getValues(key)) { const n = this._toNumber(value); if (n !== null) return n; }
                return 0;
            };
            const customerName = first('customerName') || `عميل مستورد ${importIndex + 1}`;
            const brand = first('brand') || 'غير محدد';
            const modelYear = firstNumber('modelYear');
            const customerAddress = first('customerAddress');
            const salePrice = firstNumber('salePrice');
            const downpayment = firstNumber('downpayment');
            const remainingRaw = getValues('remainingAmount').map(v => this._toNumber(v)).find(v => v !== null);
            const remainingAmount = remainingRaw === undefined ? Math.max(salePrice - downpayment, 0) : remainingRaw;
            const monthlyPayment = firstNumber('monthlyPayment');
            let months = firstNumber('months');
            if (!months && monthlyPayment && remainingAmount) months = Math.max(Math.round(remainingAmount / monthlyPayment), 0);
            const saleDate = this._dateToYmd(first('saleDate')) || new Date().toISOString().slice(0, 10);
            const firstInstallmentDate = this._dateToYmd(first('firstInstallmentDate')) || saleDate;
            const validNid = getValues('customerNid').map(v => this._digitsOnly(v)).find(v => /^\d{14}$/.test(v));
            const customerNid = validNid || '';
            const validPhone = getValues('customerPhone').map(v => this._digitsOnly(v)).find(v => /^01\d{9,10}$/.test(v));
            const customerPhone = validPhone || '';
            const sourceChassis = first('chassis');
            const sourceMotor = first('motor');
            const chassis = sourceChassis || this._generateUniqueChassis(existingChassis);
            const motor = sourceMotor || this._generateUniqueMotor(existingMotors);
            const typeRaw = this._importNormalizeHeader(first('type'));
            const saleType = typeRaw.includes('كاش') || typeRaw.includes('cash') ? 'cash' : ((months > 0 || remainingAmount > 0) ? 'installment' : 'cash');
            return {
                customer: { name: customerName, nid: customerNid, address: customerAddress, phone: customerPhone },
                sale: {
                    brand, modelYear, salePrice, downpayment, remainingAmount, monthlyPayment, months, saleDate,
                    firstInstallmentDate, chassis, motor, sourceHasSerial: !!(sourceChassis || sourceMotor),
                    g1Name: first('g1Name') || customerName,
                    g1Phone: this._digitsOnly(first('g1Phone')) || customerPhone,
                    g1Nid: this._digitsOnly(first('g1Nid')),
                    g1Address: first('g1Address') || customerAddress,
                    g2Name: first('g2Name'), g2Phone: this._digitsOnly(first('g2Phone')),
                    g2Nid: this._digitsOnly(first('g2Nid')), g2Address: first('g2Address'),
                    notes: first('notes') || 'مستورد من Excel الذكي',
                    type: saleType, branch: first('branch') || fallbackBranch,
                    invoiceNo: first('invoiceNo')
                }
            };
        },

        exportSmartExcel: async function() {
            if (this._exportWorker) {
                alert('توجد عملية تصدير قيد التنفيذ بالفعل.');
                return;
            }
            if (typeof Worker === 'undefined') {
                alert('متصفحك لا يدعم التصدير في عملية مستقلة. حدّث المتصفح ثم أعد المحاولة حتى لا يتجمد الموقع.');
                return;
            }
            this._exportProgressStart('تصدير ملف Excel');
            try {
                const payload = await this._runExportWorker('xlsx', { branding: BRANDING });
                if (!(payload.arrayBuffer instanceof ArrayBuffer) || payload.arrayBuffer.byteLength < 100) {
                    throw new Error('الملف الناتج غير مكتمل أو فارغ. لم يتم تنزيله.');
                }
                const date = new Date().toISOString().slice(0, 10);
                const blob = new Blob([payload.arrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
                this._exportProgressUpdate(100, 'اكتمل إنشاء ملف Excel. جارٍ بدء التنزيل...');
                this._downloadExportFile(blob, `Bakry_ERP_Export_${date}.xlsx`);
                await App.logActivity('تصدير Excel', 'تصدير نسخة Excel كاملة من بيانات النظام');
                alert('✅ تم تصدير نسخة Excel بنجاح.');
            } catch (error) {
                if (error?.name !== 'AbortError') {
                    console.error('Smart Excel export failed:', error);
                    alert('فشل تصدير نسخة Excel: ' + (error.message || error));
                }
            } finally {
                this._exportWorker = null;
                this._exportProgressEnd();
            }
        },

        downloadExcelTemplate: function() {
            return this.exportSmartExcel();
        },

        importSmartExcel: async function() {
            const fileInput = document.getElementById('db-import-excel-file');
            if (!fileInput || !fileInput.files || !fileInput.files.length) {
                alert('يرجى اختيار ملف إكسل للاستيراد أولاً.');
                return;
            }
            if (this._importRun) {
                alert('توجد عملية استيراد قيد التنفيذ بالفعل.');
                return;
            }
            const file = fileInput.files[0];
            if (!/\.xlsx?$|\.xls$/i.test(file.name || '')) {
                alert('يجب أن يكون الملف بصيغة إكسل (.xlsx أو .xls)');
                return;
            }
            const run = { cancelled: false, fileName: file.name };
            this._importRun = run;
            this._importProgressStart(file);
            this._importProgress(0, 0, 'جارٍ قراءة ملف Excel في عملية مستقلة...');
            try {
                const workbook = await this._readWorkbookOffThread(file, run);
                if (run.cancelled) {
                    const e = new Error('تم إلغاء الاستيراد.'); e.code = 'IMPORT_CANCELLED'; throw e;
                }
                const firstSheetName = workbook.SheetNames && workbook.SheetNames[0];
                const worksheet = firstSheetName && workbook.Sheets[firstSheetName];
                const rows = workbook._rowsBySheet ? (workbook._rowsBySheet[firstSheetName] || []) : (worksheet ? this._normalizeWorkbookRows(worksheet) : []);
                if (!rows || !rows.length) throw new Error('ملف الإكسل فارغ أو لا يحتوي على ورقة بيانات.');

                const headerMap = this._findSmartHeaderMap(rows);
                if (!headerMap) {
                    await this.importExcelTemplateLegacy(workbook, run);
                    fileInput.value = '';
                    return;
                }

                const groups = this._extractSmartGroups(rows, headerMap.headerIndex + 1, headerMap);
                if (!groups.length) throw new Error('لم يتم العثور على سجلات قابلة للاستيراد أسفل صف أسماء الأعمدة.');

                const [existingCustomers, existingProducts, existingUnits, existingSales, existingInstallments] = await Promise.all([
                    MotoDB.getAll('customers'), MotoDB.getAll('products'), MotoDB.getAll('units'),
                    MotoDB.getAll('sales'), MotoDB.getAll('installments')
                ]);
                const decrypt = value => {
                    if (!value) return '';
                    try { return App.Security.decrypt(value) || value; } catch (_) { return value; }
                };
                const norm = value => this._importNormalizeHeader(value);
                const digits = value => this._digitsOnly(decrypt(value));
                const nidMap = new Map();
                const phoneNameMap = new Map();
                const nameMap = new Map();
                const productCandidates = new Map();
                const productById = new Map(existingProducts.map(product => [String(product.id), product]));
                const customerByIdForImport = new Map(existingCustomers.map(customer => [String(customer.id), customer]));
                const unitByIdForImport = new Map(existingUnits.map(unit => [String(unit.id), unit]));
                const unitChassisMap = new Map();
                const unitMotorMap = new Map();
                const soldUnitIds = new Set(existingSales.map(s => String(s.unitId)));
                const invoiceSet = new Set(existingSales.map(s => String(s.invoiceNo || '').trim()).filter(Boolean));
                const installmentKeys = new Set(existingInstallments.map(i => `${i.saleId}|${i.installmentNumber}`));
                const existingNids = new Set();
                const existingPhones = new Set();
                const existingChassis = new Set();
                const existingMotors = new Set();
                existingCustomers.forEach(c => {
                    const nid = digits(c.nid); const phone = digits(c.phone); const name = norm(c.name);
                    if (/^\d{14}$/.test(nid)) { nidMap.set(nid, c); existingNids.add(nid); }
                    if (/^01\d{9,10}$/.test(phone)) { phoneNameMap.set(`${phone}|${name}`, c); existingPhones.add(phone); }
                    if (name) { const items = nameMap.get(name) || []; items.push(c); nameMap.set(name, items); }
                });
                existingProducts.forEach(product => {
                    const key = norm(product.brand);
                    const candidates = productCandidates.get(key) || [];
                    candidates.push(product);
                    productCandidates.set(key, candidates);
                });
                existingUnits.forEach(u => {
                    const chassis = this._cleanText(u.chassis); const motor = this._cleanText(u.motor);
                    if (chassis) { unitChassisMap.set(chassis, u); existingChassis.add(chassis); }
                    if (motor) { unitMotorMap.set(motor, u); existingMotors.add(motor); }
                });
                const makeSmartSaleFingerprint = (customerRecord, saleRecord, brandValue) => JSON.stringify([
                    norm(customerRecord && customerRecord.name),
                    digits(customerRecord && customerRecord.nid),
                    digits(customerRecord && customerRecord.phone),
                    norm(customerRecord && customerRecord.address),
                    norm(brandValue || (saleRecord && saleRecord.brand)),
                    this._dateToYmd(saleRecord && saleRecord.saleDate) || this._cleanText(saleRecord && saleRecord.saleDate),
                    Number(saleRecord && saleRecord.salePrice) || 0,
                    Number(saleRecord && saleRecord.downpayment) || 0,
                    Number(saleRecord && saleRecord.remainingAmount) || 0,
                    Number(saleRecord && saleRecord.monthlyPayment) || 0,
                    Number(saleRecord && saleRecord.months) || 0,
                    this._dateToYmd(saleRecord && saleRecord.firstInstallmentDate) || this._cleanText(saleRecord && saleRecord.firstInstallmentDate)
                ]);
                const saleFingerprintSet = new Set();
                existingSales.forEach(existingSale => {
                    const customerRecord = customerByIdForImport.get(String(existingSale.customerId));
                    const unitRecord = unitByIdForImport.get(String(existingSale.unitId));
                    const productRecord = unitRecord ? productById.get(String(unitRecord.productId)) : null;
                    if (customerRecord && productRecord && productRecord.brand) {
                        saleFingerprintSet.add(makeSmartSaleFingerprint(customerRecord, existingSale, productRecord.brand));
                    }
                });

                const maxCode = (items, prefix) => items.reduce((max, item) => {
                    const match = String(item.code || '').match(new RegExp('^' + prefix + '-(\\d+)$', 'i'));
                    return match ? Math.max(max, Number(match[1])) : max;
                }, 1000);
                let nextCustomer = maxCode(existingCustomers, 'C') + 1;
                let nextProduct = maxCode(existingProducts, 'P') + 1;
                let nextInvoice = existingSales.reduce((max, item) => {
                    const match = String(item.invoiceNo || '').match(/^INV-(\d+)$/i);
                    return match ? Math.max(max, Number(match[1])) : max;
                }, 1000) + 1;
                let nextTx = maxCode(await MotoDB.getAll('transactions'), 'TX') + 1;
                const branchFallback = (typeof BRANCHES !== 'undefined' && BRANCHES && BRANCHES.length) ? BRANCHES[0] : '';
                const conflicts = [];
                let addedCount = 0, importedCustomers = 0, importedSales = 0, processed = 0;
                const total = groups.length;
                this._importProgress(0, total, 'جارٍ مطابقة العملاء والمركبات والفواتير...');

                for (let idx = 0; idx < groups.length; idx++) {
                    if (run.cancelled) { const e = new Error('تم إلغاء الاستيراد.'); e.code = 'IMPORT_CANCELLED'; throw e; }
                    const parsed = this._parseSmartGroup(groups[idx], branchFallback, existingNids, existingPhones, existingChassis, existingMotors, idx, headerMap);
                    const customer = parsed.customer;
                    const sale = parsed.sale;
                    const requestedInvoiceEarly = String(sale.invoiceNo || '').trim();
                    const earlyChassis = this._cleanText(sale.chassis);
                    const earlyMotor = this._cleanText(sale.motor);
                    const earlyUnitByChassis = earlyChassis ? unitChassisMap.get(earlyChassis) : null;
                    const earlyUnitByMotor = earlyMotor ? unitMotorMap.get(earlyMotor) : null;
                    if (requestedInvoiceEarly && invoiceSet.has(requestedInvoiceEarly)) {
                        conflicts.push({ store: 'المبيعات', desc: requestedInvoiceEarly, reason: 'الفاتورة موجودة بالفعل؛ تم تخطي المجموعة بالكامل لمنع إنشاء عميل مكرر.' });
                        processed++; await this._importYield(processed, total, 'منع تكرار الفواتير والعملاء...');
                        continue;
                    }
                    if (earlyUnitByChassis && earlyUnitByMotor && String(earlyUnitByChassis.id) !== String(earlyUnitByMotor.id)) {
                        conflicts.push({ store: 'المخزون', desc: earlyChassis || earlyMotor, reason: 'الشاسيه والموتور مرتبطان بمركبتين مختلفتين؛ تم تخطي المجموعة لمنع خلط البيانات.' });
                        processed++; await this._importYield(processed, total, 'فحص تطابق هوية المركبة...');
                        continue;
                    }
                    const earlyUnit = earlyUnitByChassis || earlyUnitByMotor;
                    const earlyUnitAlreadySold = Boolean(earlyUnit && (soldUnitIds.has(String(earlyUnit.id)) || String(earlyUnit.status || '') === 'مباع'));
                    const forceNewUnitForSale = Boolean(earlyUnitAlreadySold && requestedInvoiceEarly && !invoiceSet.has(requestedInvoiceEarly));
                    if (earlyUnitAlreadySold && !forceNewUnitForSale) {
                        conflicts.push({ store: 'المبيعات', desc: earlyChassis || earlyMotor, reason: 'الشاسيه/الموتور مرتبط بوحدة مباعة، ولا يوجد رقم فاتورة جديد يثبت أنها عملية مستقلة؛ تم تحويل الحالة للمراجعة بدل إعادة استخدام الوحدة أو تخمين عملية بيع جديدة.' });
                        processed++; await this._importYield(processed, total, 'مراجعة تشابه هوية الوحدة والفاتورة...');
                        continue;
                    }
                    const earlyBrandCandidates = productCandidates.get(norm(sale.brand)) || [];
                    if ((!sale.modelYear && earlyBrandCandidates.length > 1) ||
                        (sale.modelYear && earlyBrandCandidates.filter(item => Number(item.year) === Number(sale.modelYear)).length > 1)) {
                        conflicts.push({ store: 'الموديلات', desc: sale.brand, reason: 'اسم الموديل لا يحدد سجلًا واحدًا بصورة آمنة؛ تم تخطي السجل قبل إضافة العميل أو الفاتورة.' });
                        processed++; await this._importYield(processed, total, 'فحص الموديلات المتشابهة...');
                        continue;
                    }
                    if (earlyUnit) {
                        const earlyUnitProduct = productById.get(String(earlyUnit.productId));
                        if (earlyUnitProduct && (norm(earlyUnitProduct.brand) !== norm(sale.brand) || (sale.modelYear && Number(earlyUnitProduct.year) !== Number(sale.modelYear)))) {
                            conflicts.push({ store: 'المخزون', desc: earlyChassis || earlyMotor, reason: 'المركبة مرتبطة بموديل أو سنة مختلفة عن بيانات الملف؛ تم تخطي المجموعة قبل إضافة العميل.' });
                            processed++; await this._importYield(processed, total, 'فحص هوية المركبة والموديل...');
                            continue;
                        }
                    }
                    const incomingFingerprint = makeSmartSaleFingerprint(customer, sale, sale.brand);
                    if (!requestedInvoiceEarly && !sale.sourceHasSerial && saleFingerprintSet.has(incomingFingerprint)) {
                        conflicts.push({ store: 'المبيعات', desc: customer.name, reason: 'تم العثور على بيع مطابق في العميل والموديل والتاريخ والقيم المالية، ولا يوجد رقم فاتورة أو رقم مركبة يميز سجلًا جديدًا؛ تم تخطيه لمنع تكرار الاستيراد.' });
                        processed++; await this._importYield(processed, total, 'منع تكرار عمليات البيع غير المرقمة...');
                        continue;
                    }
                    const customerNid = this._digitsOnly(customer.nid);
                    const customerPhone = this._digitsOnly(customer.phone);
                    const customerNameKey = norm(customer.name);
                    const nidCandidate = /^\d{14}$/.test(customerNid) ? nidMap.get(customerNid) || null : null;
                    const phoneCandidate = /^01\d{9,10}$/.test(customerPhone) ? phoneNameMap.get(`${customerPhone}|${customerNameKey}`) || null : null;
                    if (nidCandidate && phoneCandidate && String(nidCandidate.id) !== String(phoneCandidate.id)) {
                        conflicts.push({ store: 'العملاء', desc: customer.name, reason: 'الرقم القومي ورقم الهاتف يشيران إلى عميلين مختلفين؛ تم تخطي الفاتورة لمنع دمج شخصين.' });
                        processed++; await this._importYield(processed, total, 'فحص تعارض هوية العميل...');
                        continue;
                    }
                    if (phoneCandidate && /^\d{14}$/.test(customerNid)) {
                        const storedNid = digits(phoneCandidate.nid);
                        if (storedNid && storedNid !== customerNid) {
                            conflicts.push({ store: 'العملاء', desc: customer.name, reason: 'رقم الهاتف يطابق عميلاً لكن الرقم القومي مختلف؛ تم تخطي الفاتورة لحماية هوية العميل.' });
                            processed++; await this._importYield(processed, total, 'فحص تعارض الرقم القومي والهاتف...');
                            continue;
                        }
                    }
                    let matchedCustomer = nidCandidate || phoneCandidate;
                    if (!matchedCustomer && customerNameKey) {
                        const sameName = nameMap.get(customerNameKey) || [];
                        const incomingAddress = norm(customer.address);
                        const sameAddress = sameName.filter(item => norm(item.address) === incomingAddress);
                        if (sameAddress.length > 1) {
                            conflicts.push({ store: 'العملاء', desc: customer.name, reason: 'توجد عدة سجلات بالاسم والعنوان نفسيهما ولا توجد هوية أو وسيلة اتصال تحسم المطابقة؛ تم تخطي الفاتورة لمنع إنشاء نسخة مكررة أو ربطها خطأ.' });
                            processed++; await this._importYield(processed, total, 'فحص تشابه العملاء...');
                            continue;
                        }
                        if (sameAddress.length === 1) matchedCustomer = sameAddress[0];
                    }
                    let customerId;
                    let resolvedCustomer = matchedCustomer || null;
                    if (matchedCustomer) {
                        customerId = matchedCustomer.id;
                    } else {
                        const custObj = {
                            code: `C-${nextCustomer++}`,
                            name: customer.name,
                            phone: App.Security.encrypt(customer.phone || ''),
                            nid: App.Security.encrypt(customer.nid || ''),
                            address: customer.address || '',
                            type: sale.type === 'cash' ? 'cash' : 'installment',
                            notes: 'مستورد من Excel الذكي'
                        };
                        try {
                            customerId = await MotoDB.add('customers', custObj);
                            const saved = { id: customerId, ...custObj };
                            resolvedCustomer = saved;
                            existingCustomers.push(saved);
                            customerByIdForImport.set(String(customerId), saved);
                            if (/^\d{14}$/.test(customerNid)) { nidMap.set(customerNid, saved); existingNids.add(customerNid); }
                            if (/^01\d{9,10}$/.test(customerPhone)) { phoneNameMap.set(`${customerPhone}|${customerNameKey}`, saved); existingPhones.add(customerPhone); }
                            const items = nameMap.get(customerNameKey) || []; items.push(saved); nameMap.set(customerNameKey, items);
                            importedCustomers++; addedCount++;
                        } catch (error) {
                            conflicts.push({ store: 'العملاء', desc: customer.name, reason: String(error) });
                            processed++; await this._importYield(processed, total, 'جارٍ استيراد العملاء...');
                            continue;
                        }
                    }

                    const brandKey = norm(sale.brand);
                    const brandCandidates = productCandidates.get(brandKey) || [];
                    const matchingProducts = sale.modelYear
                        ? brandCandidates.filter(item => Number(item.year) === Number(sale.modelYear))
                        : brandCandidates;
                    if (!sale.modelYear && brandCandidates.length > 1) {
                        conflicts.push({ store: 'الموديلات', desc: sale.brand, reason: 'يوجد أكثر من موديل بنفس الاسم وبسنوات مختلفة، ولم يحدد الملف سنة الموديل؛ تم تخطي السجل لتجنب ربط المركبة بموديل غير صحيح.' });
                        processed++; await this._importYield(processed, total, 'فحص تطابق اسم وسنة الموديل...');
                        continue;
                    }
                    if (matchingProducts.length > 1) {
                        conflicts.push({ store: 'الموديلات', desc: sale.brand, reason: 'توجد سجلات متعددة للموديل والسنة نفسيهما؛ يلزم تحديد الموديل بدقة قبل الاستيراد.' });
                        processed++; await this._importYield(processed, total, 'فحص الموديلات المتشابهة...');
                        continue;
                    }
                    let product = matchingProducts[0] || null;
                    let productId;
                    if (product) productId = product.id;
                    else {
                        const prodObj = { code: `P-${nextProduct++}`, brand: sale.brand || 'غير محدد', year: Number(sale.modelYear) || new Date(sale.saleDate || Date.now()).getFullYear(), cc: '', price: sale.salePrice || 0, supplierId: null, notes: 'مستورد من Excel الذكي' };
                        try {
                            productId = await MotoDB.add('products', prodObj);
                            product = { id: productId, ...prodObj }; existingProducts.push(product); brandCandidates.push(product); productCandidates.set(brandKey, brandCandidates); productById.set(String(productId), product); addedCount++;
                        } catch (error) {
                            conflicts.push({ store: 'الموديلات', desc: sale.brand, reason: String(error) });
                            processed++; await this._importYield(processed, total, 'جارٍ استيراد الموديلات...');
                            continue;
                        }
                    }

                    const chassis = this._cleanText(sale.chassis);
                    const motor = this._cleanText(sale.motor);
                    const unitByChassis = chassis ? unitChassisMap.get(chassis) : null;
                    const unitByMotor = motor ? unitMotorMap.get(motor) : null;
                    const chassisMotorMismatch = unitByChassis && motor && this._cleanText(unitByChassis.motor) && this._cleanText(unitByChassis.motor) !== motor;
                    const motorChassisMismatch = unitByMotor && chassis && this._cleanText(unitByMotor.chassis) && this._cleanText(unitByMotor.chassis) !== chassis;
                    if (chassisMotorMismatch || motorChassisMismatch) {
                        conflicts.push({ store: 'المخزون', desc: chassis || motor, reason: 'رقم الشاسيه أو الموتور يطابق سجلًا لكن الرقم المقابل مختلف؛ تم تخطي السجل لمنع خلط مركبتين.' });
                        processed++; await this._importYield(processed, total, 'فحص تطابق أرقام المركبات...');
                        continue;
                    }
                    if (unitByChassis && unitByMotor && unitByChassis.id !== unitByMotor.id) {
                        conflicts.push({ store: 'المخزون', desc: chassis, reason: 'رقم الشاسيه ورقم الموتور مرتبطان بمركبتين مختلفتين؛ تم تخطي الفاتورة للحماية.' });
                        processed++; await this._importYield(processed, total, 'جارٍ فحص تكرار المركبات...');
                        continue;
                    }
                    let unit = forceNewUnitForSale ? null : (unitByChassis || unitByMotor);
                    let unitId;
                    if (unit) {
                        const linkedProduct = productById.get(String(unit.productId));
                        if (linkedProduct && (norm(linkedProduct.brand) !== norm(sale.brand) || (sale.modelYear && Number(linkedProduct.year) !== Number(sale.modelYear)))) {
                            conflicts.push({ store: 'المخزون', desc: chassis || motor, reason: 'المركبة موجودة بالفعل لكنها مرتبطة بموديل مختلف عن الموديل الموجود في صف الاستيراد؛ تم تخطي السجل لمنع خلط الحقول.' });
                            processed++; await this._importYield(processed, total, 'فحص تطابق الموديل مع المركبة...');
                            continue;
                        }
                        unitId = unit.id;
                    } else {
                        const importedBranch = sale.branch || branchFallback;
                        const unitObj = {
                            productId, branch: importedBranch, branchUuid: window.BakryBranchIdentity?.uuidForName(importedBranch) || null,
                            chassis, motor, color: '', cost: 0, status: forceNewUnitForSale ? 'مباع' : 'متاح',
                            soldPrice: forceNewUnitForSale ? Number(sale.salePrice || 0) : 0, soldDate: forceNewUnitForSale ? (sale.saleDate || '') : '',
                            ...(forceNewUnitForSale ? { createdFromSale: true, legacySerialCollision: true, legacyDuplicateOfUnitId: earlyUnit?.id || null } : {})
                        };
                        try {
                            unitId = await MotoDB.add('units', unitObj);
                            unit = { id: unitId, ...unitObj };
                            existingUnits.push(unit); unitChassisMap.set(chassis, unit); unitMotorMap.set(motor, unit);
                            existingChassis.add(chassis); existingMotors.add(motor); addedCount++;
                        } catch (error) {
                            conflicts.push({ store: 'المخزون', desc: chassis, reason: String(error) });
                            processed++; await this._importYield(processed, total, 'جارٍ إضافة المركبات...');
                            continue;
                        }
                    }

                    const requestedInvoice = String(sale.invoiceNo || '').trim();
                    if ((requestedInvoice && invoiceSet.has(requestedInvoice)) || soldUnitIds.has(String(unitId))) {
                        conflicts.push({ store: 'المبيعات', desc: requestedInvoice || sale.chassis, reason: 'الفاتورة أو المركبة مسجلة كمباعة بالفعل؛ تم منع إنشاء فاتورة مكررة.' });
                        processed++; await this._importYield(processed, total, 'جارٍ منع الفواتير المكررة...');
                        continue;
                    }
                    const invoiceNo = requestedInvoice || `INV-${nextInvoice++}`;
                    const saleObj = {
                        invoiceNo, customerId, unitId, type: sale.type, branch: sale.branch || branchFallback,
                        branchUuid: window.BakryBranchIdentity?.uuidForName(sale.branch || branchFallback) || null,
                        originalPrice: sale.salePrice || 0, salePrice: sale.salePrice || 0,
                        downpayment: sale.downpayment || 0, months: sale.months || 0,
                        monthlyPayment: sale.monthlyPayment || 0, remainingAmount: sale.remainingAmount || 0,
                        firstInstallmentDate: sale.firstInstallmentDate || sale.saleDate || '', saleDate: sale.saleDate || '',
                        notes: sale.notes || '', g1_name: sale.g1Name || customer.name,
                        g1_phone: sale.g1Phone ? App.Security.encrypt(sale.g1Phone) : '',
                        g1_nid: sale.g1Nid ? App.Security.encrypt(sale.g1Nid) : '',
                        g1_address: sale.g1Address || customer.address || branchFallback,
                        g1_rel: 'ضامن أول', g2_name: sale.g2Name || '',
                        g2_phone: sale.g2Phone ? App.Security.encrypt(sale.g2Phone) : '',
                        g2_nid: sale.g2Nid ? App.Security.encrypt(sale.g2Nid) : '',
                        g2_address: sale.g2Address || '', g2_rel: 'ضامن ثان',
                        guaranteeNotes: 'مستورد من Excel الذكي'
                    };
                    try {
                        const saleId = await MotoDB.add('sales', saleObj);
                        existingSales.push({ id: saleId, ...saleObj });
                        invoiceSet.add(invoiceNo); soldUnitIds.add(String(unitId));
                        if (resolvedCustomer) saleFingerprintSet.add(makeSmartSaleFingerprint(resolvedCustomer, sale, sale.brand));
                        importedSales++; addedCount++;
                        unit.status = 'مباع'; unit.soldPrice = sale.salePrice || 0; unit.soldDate = sale.saleDate || '';
                        await MotoDB.update('units', unit);
                        if (sale.type === 'installment' && sale.months > 0 && sale.monthlyPayment > 0) {
                            const firstDue = new Date((sale.firstInstallmentDate || sale.saleDate) + 'T12:00:00');
                            for (let m = 1; m <= Math.min(Number(sale.months) || 0, 600); m++) {
                                const due = new Date(firstDue.getFullYear(), firstDue.getMonth() + m - 1, firstDue.getDate());
                                const dueDate = `${due.getFullYear()}-${String(due.getMonth()+1).padStart(2,'0')}-${String(due.getDate()).padStart(2,'0')}`;
                                const key = `${saleId}|${m}`;
                                if (installmentKeys.has(key)) continue;
                                await MotoDB.add('installments', { saleId, customerId, installmentNumber: m, amount: sale.monthlyPayment, dueDate, status: 'pending', paidAmount: null, paidDate: null, notes: 'مجدول تلقائياً من Excel الذكي' });
                                installmentKeys.add(key); addedCount++;
                                if (m % 15 === 0) await this._importYield(processed, total, 'جارٍ إنشاء الأقساط... ', true);
                            }
                        }
                        const txAmount = sale.type === 'cash' ? (sale.salePrice || 0) : (sale.downpayment || 0);
                        if (txAmount > 0) {
                            await MotoDB.add('transactions', { code: `TX-${nextTx++}`, date: `${sale.saleDate || new Date().toISOString().slice(0,10)} 12:00`, type: 'قبض', category: sale.type === 'cash' ? 'مبيعات كاش' : 'مقدم قسط', amount: txAmount, description: `استيراد Excel ذكي للفواتير رقم ${invoiceNo}`, refId: saleId, user: currentRole === 'admin' ? 'Admin' : 'موظف مبيعات', paymentMethod: 'نقدي' });
                            addedCount++;
                        }
                    } catch (error) {
                        conflicts.push({ store: 'المبيعات', desc: invoiceNo, reason: String(error) });
                    }
                    processed++;
                    await this._importYield(processed, total, 'جارٍ حفظ العملاء والمبيعات والأقساط...');
                }

                await App.loadAllData();
                App.logActivity('استيراد Excel ذكي', `تم استيراد ${importedCustomers} عميل و ${importedSales} فاتورة من Excel الذكي`);
                App.saveAutoBackup();
                this.showConflictReport(conflicts, addedCount);
                this._importProgress(100, 100, 'اكتمل الاستيراد الذكي');
                fileInput.value = '';
                alert(`✅ اكتمل الاستيراد الذكي\n\nتمت إضافة ${importedCustomers} عميل و ${importedSales} فاتورة\nإجمالي السجلات المضافة: ${addedCount}\nالتعارضات/السجلات المتخطاة: ${conflicts.length}`);
            } catch (error) {
                console.error('Bakry Excel import:', error);
                if (error && error.code === 'IMPORT_CANCELLED') {
                    try { await App.loadAllData(); App.saveAutoBackup(); } catch (_) {}
                    alert('تم إيقاف الاستيراد بأمان. السجلات التي حُفظت قبل الإيقاف ما زالت موجودة ولم يتم حذفها.');
                } else {
                    try { await App.loadAllData(); } catch (_) {}
                    alert('تعذر إكمال الاستيراد: ' + (error && error.message ? error.message : error) + '\n\nتم الاحتفاظ بأي سجلات حُفظت بنجاح قبل ظهور الخطأ.');
                }
            } finally {
                this._importProgressEnd();
            }
        },

        importExcelTemplateLegacy: async function(workbook, run = this._importRun) {
            const conflicts = [];
            let addedCount = 0;
            const customerMap = Object.create(null), supplierMap = Object.create(null), productMap = Object.create(null), unitMap = Object.create(null);
            const customerByNid = new Map(), customerByPhoneName = new Map(), customerByName = new Map();
            const productByBrandYear = new Map(), unitByMotor = new Map();
            const invoiceToSale = new Map();
            const salesRows = name => (workbook._recordsBySheet && workbook._recordsBySheet[name]) || (workbook.Sheets[name] ? XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '' }) : []);
            const findSheet = names => names.find(name => (workbook.SheetNames || []).includes(name) || (workbook.Sheets && workbook.Sheets[name])) || null;
            const sheetCustomers = findSheet(['العملاء والضامنين', 'العملاء']);
            const sheetSuppliers = findSheet(['الموردين', 'الموردون']);
            const sheetProducts = findSheet(['الموديلات', 'المنتجات']);
            const sheetStock = findSheet(['المركبات المخزون', 'المخزون', 'المخزون والمركبات']);
            const sheetSales = findSheet(['المبيعات والأقساط', 'المبيعات']);
            const sheetInstallments = findSheet(['الأقساط', 'الاقساط']);
            const sheetTransactions = findSheet(['الحركات', 'المعاملات']);
            const rowsCustomers = sheetCustomers ? salesRows(sheetCustomers) : [];
            const rowsSuppliers = sheetSuppliers ? salesRows(sheetSuppliers) : [];
            const rowsProducts = sheetProducts ? salesRows(sheetProducts) : [];
            const rowsStock = sheetStock ? salesRows(sheetStock) : [];
            const rowsSales = sheetSales ? salesRows(sheetSales) : [];
            const rowsInstallments = sheetInstallments ? salesRows(sheetInstallments) : [];
            const rowsTransactions = sheetTransactions ? salesRows(sheetTransactions) : [];
            if (![sheetCustomers, sheetSuppliers, sheetProducts, sheetStock, sheetSales, sheetInstallments, sheetTransactions].some(Boolean)) {
                throw new Error('لم يتم العثور على أوراق معروفة للاستيراد. استخدم ملف تصدير Bakry ERP أو نموذج Excel المعتمد.');
            }
            const total = rowsCustomers.length + rowsSuppliers.length + rowsProducts.length + rowsStock.length + rowsSales.length + rowsInstallments.length + rowsTransactions.length;
            let processed = 0;
            const step = async stage => { processed++; await this._importYield(processed, Math.max(total, 1), stage); };
            const clean = value => String(value == null ? '' : value).trim();
            const norm = value => this._importNormalizeHeader(value);
            const decrypt = value => { if (!value) return ''; try { return App.Security.decrypt(value) || value; } catch (_) { return value; } };
            const digits = value => this._digitsOnly(decrypt(value));
            const identityPhoneName = (phone, name) => `${phone}|${norm(name)}`;
            const key14 = value => { const d = digits(value); return /^\d{14}$/.test(d) ? d : ''; };
            const keyPhone = value => { const d = digits(value); return /^01\d{9,10}$/.test(d) ? d : ''; };
            const maxSuffix = (items, prefix) => items.reduce((max, item) => { const m = String(item.code || '').match(new RegExp('^' + prefix + '-(\\d+)$', 'i')); return m ? Math.max(max, Number(m[1])) : max; }, 1000);
            const existingCustomers = await MotoDB.getAll('customers');
            const existingSuppliers = await MotoDB.getAll('suppliers');
            const existingProducts = await MotoDB.getAll('products');
            const existingUnits = await MotoDB.getAll('units');
            const existingSales = await MotoDB.getAll('sales');
            const existingInstallments = await MotoDB.getAll('installments');
            const existingTransactions = await MotoDB.getAll('transactions');
            const customerById = new Map(existingCustomers.map(c => [String(c.id), c]));
            const supplierById = new Map(existingSuppliers.map(s => [String(s.id), s]));
            const productById = new Map(existingProducts.map(p => [String(p.id), p]));
            existingCustomers.forEach(c => {
                if (c.code) customerMap[c.code] = c.id;
                const nid = key14(c.nid), phone = keyPhone(c.phone), name = norm(c.name);
                if (nid) customerByNid.set(nid, c.id);
                if (phone && name) customerByPhoneName.set(identityPhoneName(phone, name), c.id);
                if (name) { const ids = customerByName.get(name) || []; ids.push(c.id); customerByName.set(name, ids); }
            });
            existingSuppliers.forEach(s => { if (s.code) supplierMap[s.code] = s.id; });
            existingProducts.forEach(p => {
                if (p.code) productMap[p.code] = p.id;
                productByBrandYear.set(`${norm(p.brand)}|${Number(p.year) || ''}`, p.id);
            });
            const unitById = new Map(existingUnits.map(u => [String(u.id), u]));
            existingUnits.forEach(u => {
                if (u.chassis) unitMap[clean(u.chassis)] = u.id;
                if (u.motor) unitByMotor.set(clean(u.motor), u.id);
            });
            const invoiceSet = new Set(existingSales.map(s => clean(s.invoiceNo)).filter(Boolean));
            const soldUnitIds = new Set(existingSales.map(s => String(s.unitId)));
            existingSales.forEach(s => { if (s.invoiceNo) invoiceToSale.set(clean(s.invoiceNo), s); });
            const installmentKeys = new Set(existingInstallments.map(i => `${i.saleId}|${i.installmentNumber}`));
            const installmentIdByKey = new Map(existingInstallments.map(i => [`${i.saleId}|${i.installmentNumber}`, i.id]));
            const transactionCodes = new Set(existingTransactions.map(t => clean(t.code)).filter(Boolean));
            let nextCustomer = maxSuffix(existingCustomers, 'C') + 1;
            let nextSupplier = maxSuffix(existingSuppliers, 'S') + 1;
            let nextProduct = maxSuffix(existingProducts, 'P') + 1;
            let nextTx = maxSuffix(existingTransactions, 'TX') + 1;
            const generatedInstallments = [];
            const generatedTransactions = [];

            // 1. Customers: recognize both the old template headers and the current export headers.
            for (const row of rowsCustomers) {
                const code = clean(this._importPick(row, ['كود العميل']));
                const name = clean(this._importPick(row, ['الاسم الكامل', 'اسم العميل', 'الاسم']));
                if (!name) { await step('فحص بيانات العملاء...'); continue; }
                const phoneRaw = this._importPick(row, ['رقم الموبايل', 'رقم الهاتف', 'رقم الهاتف المحمول']);
                const nidRaw = this._importPick(row, ['الرقم القومي', 'الرقم القومي (البطاقة)', 'الرقم القومي للعميل', 'رقم البطاقة']);
                const nid = key14(nidRaw), phone = keyPhone(phoneRaw);
                const codeId = code && customerMap[code] ? customerMap[code] : null;
                const nidId = nid ? customerByNid.get(nid) || null : null;
                const phoneId = phone ? customerByPhoneName.get(identityPhoneName(phone, name)) || null : null;
                const identityMatches = [...new Set([codeId, nidId, phoneId].filter(Boolean).map(String))];
                if (identityMatches.length > 1) {
                    conflicts.push({ store: 'العملاء', desc: `${code || ''} | ${name}`, reason: 'كود العميل والرقم القومي/الهاتف يشيرون إلى سجلات مختلفة؛ تم إيقاف ربط هذا العميل لتجنب خلط البيانات.' });
                    await step('فحص تعارض هويات العملاء...');
                    continue;
                }
                let matchId = codeId || nidId || phoneId || null;
                if (codeId && nid) {
                    const codedCustomer = customerById.get(String(codeId));
                    const storedNid = codedCustomer ? key14(codedCustomer.nid) : '';
                    if (storedNid && storedNid !== nid) {
                        conflicts.push({ store: 'العملاء', desc: `${code} | ${name}`, reason: 'كود العميل موجود لكن الرقم القومي مختلف؛ لم يتم دمج السجلين.' });
                        await step('فحص تعارض هويات العملاء...');
                        continue;
                    }
                }
                if (matchId) {
                    if (code) customerMap[code] = matchId;
                    await step('مطابقة العملاء ومنع التكرار...');
                    continue;
                }
                const customerCode = code || `C-${nextCustomer++}`;
                const custObj = {
                    code: customerCode, name,
                    phone: App.Security.encrypt(clean(phoneRaw)),
                    nid: App.Security.encrypt(clean(nidRaw)),
                    address: clean(this._importPick(row, ['محل الإقامة والسكن', 'العنوان', 'العنوان بالتفصيل'])),
                    type: norm(this._importPick(row, ['نوع المعاملة', 'نوع المعاملة (كاش/تقسيط)'])) === 'كاش' || norm(this._importPick(row, ['نوع المعاملة'])) === 'cash' ? 'cash' : 'installment',
                    notes: clean(this._importPick(row, ['ملاحظات']))
                };
                try {
                    const id = await MotoDB.add('customers', custObj);
                    customerMap[customerCode] = id; if (code) customerMap[code] = id;
                    if (nid) customerByNid.set(nid, id);
                    if (phone) customerByPhoneName.set(identityPhoneName(phone, name), id);
                    customerById.set(String(id), custObj);
                    const ids = customerByName.get(norm(name)) || []; ids.push(id); customerByName.set(norm(name), ids);
                    addedCount++;
                } catch (error) { conflicts.push({ store: 'العملاء', desc: `${customerCode} | ${name}`, reason: String(error) }); }
                await step('استيراد العملاء...');
            }

            // 2. Suppliers.
            for (const row of rowsSuppliers) {
                const code = clean(this._importPick(row, ['كود المورد']));
                const name = clean(this._importPick(row, ['اسم المورد/الشركة', 'اسم المورد', 'الشركة']));
                if (!name) { await step('فحص الموردين...'); continue; }
                if (code && supplierMap[code]) {
                    const codedSupplier = supplierById.get(String(supplierMap[code]));
                    if (codedSupplier && norm(codedSupplier.name) !== norm(name)) {
                        conflicts.push({ store: 'الموردين', desc: code, reason: 'كود المورد موجود باسم مختلف؛ تم تخطي السجل لمنع ربطه بمورد آخر.' });
                    }
                    await step('مطابقة الموردين...');
                    continue;
                }
                const supplierCode = code || `S-${nextSupplier++}`;
                const supObj = {
                    code: supplierCode, name,
                    type: clean(this._importPick(row, ['نوع المورد (موتوسيكلات/قطع غيار/خدمات)', 'النوع', 'نوع المورد'])),
                    phone: App.Security.encrypt(clean(this._importPick(row, ['رقم الهاتف', 'رقم الموبايل']))),
                    nid: App.Security.encrypt(clean(this._importPick(row, ['السجل التجاري/البطاقة', 'الرقم القومي/السجل', 'السجل التجاري', 'رقم السجل']))),
                    address: clean(this._importPick(row, ['العنوان بالتفصيل', 'العنوان'])),
                    notes: clean(this._importPick(row, ['ملاحظات']))
                };
                try { const id = await MotoDB.add('suppliers', supObj); supplierMap[supplierCode] = id; if (code) supplierMap[code] = id; addedCount++; }
                catch (error) { conflicts.push({ store: 'الموردين', desc: `${supplierCode} | ${name}`, reason: String(error) }); }
                await step('استيراد الموردين...');
            }

            // 3. Products/models, deduplicated by code and normalized brand/year.
            for (const row of rowsProducts) {
                const code = clean(this._importPick(row, ['كود الموديل']));
                const brand = clean(this._importPick(row, ['الماركة والنوع', 'الموديل', 'الماركة', 'اسم الموديل']));
                if (!brand) { await step('فحص الموديلات...'); continue; }
                const year = Number(this._importPick(row, ['سنة الموديل'])) || new Date().getFullYear();
                if (code && productMap[code]) {
                    const codedProduct = productById.get(String(productMap[code]));
                    if (codedProduct && (norm(codedProduct.brand) !== norm(brand) || (Number(codedProduct.year) || new Date().getFullYear()) !== year)) {
                        conflicts.push({ store: 'الموديلات', desc: code, reason: 'كود الموديل موجود لكنه مرتبط بموديل أو سنة مختلفة؛ لم يتم دمج البيانات.' });
                    }
                    await step('مطابقة الموديلات...');
                    continue;
                }
                const brandYearKey = `${norm(brand)}|${year}`;
                const matchedId = productByBrandYear.get(brandYearKey);
                if (matchedId) { if (code) productMap[code] = matchedId; await step('منع تكرار الموديلات...'); continue; }
                const productCode = code || `P-${nextProduct++}`;
                const supplierCode = clean(this._importPick(row, ['كود المورد المرتبط', 'كود المورد']));
                const product = {
                    code: productCode, brand, year,
                    cc: clean(this._importPick(row, ['السعة (CC)', 'السعة/CC', 'السعة'])),
                    price: Number(this._importPick(row, ['السعر الافتراضي', 'السعر'])) || 0,
                    supplierId: supplierMap[supplierCode] || null,
                    notes: clean(this._importPick(row, ['ملاحظات']))
                };
                try { const id = await MotoDB.add('products', product); productMap[productCode] = id; if (code) productMap[code] = id; productById.set(String(id), product); productByBrandYear.set(brandYearKey, id); addedCount++; }
                catch (error) { conflicts.push({ store: 'الموديلات', desc: `${productCode} | ${brand}`, reason: String(error) }); }
                await step('استيراد الموديلات...');
            }

            // 4. Stock, checking both chassis and motor identities.
            for (const row of rowsStock) {
                const chassis = clean(this._importPick(row, ['رقم الشاسيه', 'رقم الشاسية', 'الشاسيه']));
                const motor = clean(this._importPick(row, ['رقم الموتور', 'رقم المحرك', 'الموتور']));
                if (!chassis && !motor) { await step('فحص المخزون...'); continue; }
                const matchChassis = chassis ? unitMap[chassis] : null;
                const matchMotor = motor ? unitByMotor.get(motor) : null;
                const productCode = clean(this._importPick(row, ['كود الموديل']));
                const incomingProductId = productMap[productCode] || null;
                const chassisRecord = matchChassis ? unitById.get(String(matchChassis)) : null;
                const motorRecord = matchMotor ? unitById.get(String(matchMotor)) : null;
                const chassisMismatch = chassisRecord && motor && chassisRecord.motor && clean(chassisRecord.motor) !== motor;
                const motorMismatch = motorRecord && chassis && motorRecord.chassis && clean(motorRecord.chassis) !== chassis;
                if (chassisMismatch || motorMismatch) {
                    conflicts.push({ store: 'المخزون', desc: chassis || motor, reason: 'الشاسيه أو الموتور يطابق سجلًا لكن الرقم المقابل مختلف؛ تم تخطي السجل لمنع خلط المركبات.' });
                    await step('فحص تطابق أرقام المركبات...'); continue;
                }
                if (matchChassis && matchMotor && matchChassis !== matchMotor) {
                    conflicts.push({ store: 'المخزون', desc: chassis, reason: 'الشاسيه والموتور مرتبطان بسجلين مختلفين؛ لم يتم الدمج.' });
                    await step('فحص تكرار المخزون...'); continue;
                }
                if (matchChassis || matchMotor) {
                    const existingId = matchChassis || matchMotor;
                    const existingUnit = unitById.get(String(existingId));
                    if (existingUnit && incomingProductId && String(existingUnit.productId) !== String(incomingProductId)) {
                        conflicts.push({ store: 'المخزون', desc: chassis || motor, reason: 'رقم المركبة موجود بالفعل لكنه مرتبط بموديل مختلف؛ تم تخطي السجل لمنع خلط البيانات.' });
                        await step('فحص تطابق موديل المركبة...'); continue;
                    }
                    if (chassis) unitMap[chassis] = existingId;
                    if (motor) unitByMotor.set(motor, existingId);
                    await step('منع تكرار المركبات...'); continue;
                }
                const productId = incomingProductId;
                if (!productId) {
                    conflicts.push({ store: 'المخزون', desc: chassis || motor, reason: `كود الموديل المرتبط (${productCode}) غير موجود.` });
                    await step('فحص ارتباط المخزون...'); continue;
                }
                const unitObj = {
                    productId,
                    branch: clean(this._importPick(row, ['الفرع المستودع', 'الفرع'])),
                    branchUuid: window.BakryBranchIdentity?.uuidForName(clean(this._importPick(row, ['الفرع المستودع', 'الفرع']))) || null,
                    chassis, motor,
                    color: clean(this._importPick(row, ['اللون الخارجي', 'اللون'])),
                    cost: Number(this._importPick(row, ['تكلفة الشراء'])) || 0,
                    status: clean(this._importPick(row, ['حالة القطعة (متاح/مباع)', 'الحالة'])) || 'متاح',
                    soldPrice: Number(this._importPick(row, ['سعر البيع الفعلي (للمباع)', 'سعر البيع'])) || 0,
                    soldDate: clean(this._importPick(row, ['تاريخ البيع (للمباع - YYYY-MM-DD)', 'تاريخ البيع']))
                };
                try { const id = await MotoDB.add('units', unitObj); unitById.set(String(id), unitObj); if (chassis) unitMap[chassis] = id; if (motor) unitByMotor.set(motor, id); addedCount++; }
                catch (error) { conflicts.push({ store: 'المخزون', desc: chassis || motor, reason: String(error) }); }
                await step('استيراد المخزون...');
            }

            // 5. Sales. Support both historic template labels and labels generated by exportSmartExcel().
            const currentInstallmentRows = rowsInstallments;
            const hasExplicitInstallments = currentInstallmentRows.some(row =>
                clean(this._importPick(row, ['رقم الفاتورة'])) && Number(this._importPick(row, ['رقم القسط'])) > 0
            );
            const hasExplicitTransactions = rowsTransactions.some(row =>
                clean(this._importPick(row, ['كود الحركة', 'الوصف', 'رقم الفاتورة المرتبط'])) ||
                Number(this._importPick(row, ['المبلغ'])) > 0
            );
            for (const row of rowsSales) {
                const invoiceNo = clean(this._importPick(row, ['رقم الفاتورة', 'رقم العقد']));
                if (!invoiceNo) { await step('فحص فواتير المبيعات...'); continue; }
                const custCode = clean(this._importPick(row, ['كود العميل']));
                const customerNid = key14(this._importPick(row, ['الرقم القومي للعميل', 'الرقم القومي', 'رقم بطاقة العميل']));
                const customerName = clean(this._importPick(row, ['اسم العميل', 'العميل', 'الاسم الكامل']));
                let customerId = custCode ? customerMap[custCode] : null;
                if (customerId && customerNid) {
                    const codedCustomer = customerById.get(String(customerId));
                    const storedNid = codedCustomer ? key14(codedCustomer.nid) : '';
                    if (storedNid && storedNid !== customerNid) {
                        conflicts.push({ store: 'المبيعات', desc: `فاتورة: ${invoiceNo}`, reason: 'كود العميل يشير إلى عميل رقمه القومي مختلف عن الموجود في الفاتورة؛ تم منع ربط الفاتورة بعميل خاطئ.' });
                        await step('فحص تطابق هوية العميل مع الفاتورة...');
                        continue;
                    }
                }
                if (customerId && customerNid) {
                    const nidMatchId = customerByNid.get(customerNid) || null;
                    if (nidMatchId && String(nidMatchId) !== String(customerId)) {
                        conflicts.push({ store: 'المبيعات', desc: `فاتورة: ${invoiceNo}`, reason: 'كود العميل والرقم القومي يشيران إلى عميلين مختلفين؛ تم منع الربط الخاطئ.' });
                        await step('فحص تطابق هوية العميل...');
                        continue;
                    }
                }
                if (!customerId && customerNid) customerId = customerByNid.get(customerNid) || null;
                if (!customerId && customerName) {
                    const matches = customerByName.get(norm(customerName)) || [];
                    if (matches.length === 1) customerId = matches[0];
                }
                if (!customerId) {
                    conflicts.push({ store: 'المبيعات', desc: `فاتورة: ${invoiceNo}`, reason: `تعذر مطابقة العميل (${customerName || custCode || customerNid || 'غير محدد'}).` });
                    await step('مطابقة عملاء الفواتير...'); continue;
                }
                const chassis = clean(this._importPick(row, ['رقم الشاسيه', 'رقم الشاسية', 'الشاسيه']));
                const unitId = unitMap[chassis];
                if (!unitId) {
                    conflicts.push({ store: 'المبيعات', desc: `فاتورة: ${invoiceNo}`, reason: `رقم الشاسيه (${chassis}) غير موجود بالمخزون.` });
                    await step('مطابقة مركبات الفواتير...'); continue;
                }
                let saleUnit = unitById.get(String(unitId));
                const saleModelName = clean(this._importPick(row, ['الموديل', 'الماركة', 'اسم الموديل']));
                const saleModelCode = clean(this._importPick(row, ['كود الموديل']));
                const saleProduct = saleUnit ? productById.get(String(saleUnit.productId)) : null;
                const saleProductCodeConflict = saleModelCode && productMap[saleModelCode] && saleUnit && String(productMap[saleModelCode]) !== String(saleUnit.productId);
                const saleProductNameConflict = saleModelName && saleProduct && norm(saleModelName) !== norm(saleProduct.brand);
                if (saleProductCodeConflict || saleProductNameConflict) {
                    conflicts.push({ store: 'المبيعات', desc: `فاتورة: ${invoiceNo}`, reason: 'موديل الفاتورة لا يطابق موديل المركبة المرتبطة بها؛ تم تخطي الفاتورة لمنع خلط الحقول.' });
                    await step('فحص تطابق موديل الفاتورة...'); continue;
                }
                const existingInvoice = invoiceToSale.get(invoiceNo);
                if (existingInvoice) {
                    if (String(existingInvoice.customerId) === String(customerId) && String(existingInvoice.unitId) === String(unitId)) {
                        await step('منع تكرار الفواتير...');
                        continue;
                    }
                    conflicts.push({ store: 'المبيعات', desc: `فاتورة: ${invoiceNo}`, reason: 'رقم الفاتورة موجود مسبقًا لكنه مرتبط بعميل أو مركبة مختلفة؛ تم منع الاستبدال.' });
                    await step('فحص تعارض الفواتير...');
                    continue;
                }
                if (soldUnitIds.has(String(unitId)) || String(saleUnit?.status || '') === 'مباع') {
                    if (!invoiceNo || invoiceToSale.has(invoiceNo)) {
                        conflicts.push({ store: 'المبيعات', desc: `فاتورة: ${invoiceNo || 'بدون رقم'}`, reason: 'الشاسيه مرتبط بوحدة مباعة ولا يوجد رقم فاتورة جديد وفريد يثبت استقلال العملية؛ تم إيقافها للمراجعة دون دمج أو تخطي صامت.' });
                        await step('مراجعة تشابه هوية الوحدة والفاتورة...'); continue;
                    }
                    const duplicateUnit = { ...saleUnit };
                    delete duplicateUnit.id; delete duplicateUnit._cloudUuid; delete duplicateUnit._cloudRevision;
                    duplicateUnit.status = 'مباع'; duplicateUnit.createdFromSale = true;
                    duplicateUnit.legacySerialCollision = true; duplicateUnit.legacyDuplicateOfUnitId = Number(saleUnit.id);
                    try {
                        const duplicateUnitId = await MotoDB.add('units', duplicateUnit);
                        saleUnit = { ...duplicateUnit, id: duplicateUnitId };
                        unitId = duplicateUnitId; unitById.set(String(unitId), saleUnit);
                        addedCount++;
                    } catch (error) {
                        conflicts.push({ store: 'المخزون', desc: `فاتورة: ${invoiceNo}`, reason: `تعذر إنشاء هوية وحدة مستقلة لتصادم رقم الشاسيه/الموتور: ${String(error)}` });
                        await step('إيقاف آمن عند تعارض أرقام الوحدة...'); continue;
                    }
                }
                const rawType = norm(this._importPick(row, ['نوع البيع (كاش/تقسيط)', 'نوع البيع', 'النوع']));
                const type = rawType.includes('تقسيط') || rawType.includes('installment') ? 'installment' : 'cash';
                const salePrice = Number(this._importPick(row, ['سعر البيع الفعلي', 'سعر البيع'])) || 0;
                const downpayment = Number(this._importPick(row, ['المقدم المدفوع', 'المقدم'])) || 0;
                const months = Number(this._importPick(row, ['عدد أشهر التقسيط', 'عدد الشهور'])) || 0;
                const monthlyPayment = Number(this._importPick(row, ['قسط الشهر', 'القسط الشهري'])) || 0;
                const remainingValue = this._importPick(row, ['الباقي', 'المبلغ المتبقي']);
                const remainingAmount = type === 'installment' ? (remainingValue !== '' ? Number(remainingValue) || Math.max(salePrice - downpayment, 0) : Math.max(salePrice - downpayment, 0)) : 0;
                const saleDate = this._dateToYmd(this._importPick(row, ['تاريخ البيع (YYYY-MM-DD)', 'تاريخ البيع'])) || new Date().toISOString().slice(0, 10);
                const firstInstallmentDate = this._dateToYmd(this._importPick(row, ['تاريخ أول قسط', 'تاريخ اول قسط'])) || saleDate;
                const saleObj = {
                    invoiceNo, customerId, unitId, type,
                    branch: clean(this._importPick(row, ['الفرع المباع منه', 'الفرع'])) || 'الفرع الرئيسي',
                    branchUuid: window.BakryBranchIdentity?.uuidForName(clean(this._importPick(row, ['الفرع المباع منه', 'الفرع'])) || 'الفرع الرئيسي') || null,
                    originalPrice: salePrice, salePrice, downpayment, months, monthlyPayment, remainingAmount,
                    firstInstallmentDate, saleDate,
                    notes: clean(this._importPick(row, ['ملاحظات الفاتورة والضمان', 'ملاحظات'])),
                    g1_name: clean(this._importPick(row, ['الضامن 1 - الاسم الكامل', 'اسم الضامن 1'])) || '-',
                    g1_phone: App.Security.encrypt(clean(this._importPick(row, ['الضامن 1 - رقم الهاتف', 'هاتف الضامن 1', 'رقم الهاتف 1']))),
                    g1_nid: App.Security.encrypt(clean(this._importPick(row, ['الضامن 1 - رقم البطاقة', 'رقم بطاقة الضامن 1', 'الرقم القومي 1']))),
                    g1_address: clean(this._importPick(row, ['الضامن 1 - محل الإقامة', 'عنوان الضامن 1', 'العنوان 1'])) || '-',
                    g1_rel: clean(this._importPick(row, ['الضامن 1 - صلة القرابة', 'صلة القرابة 1'])) || 'ضامن أول',
                    g2_name: clean(this._importPick(row, ['الضامن 2 - الاسم الكامل', 'اسم الضامن 2'])) || '-',
                    g2_phone: App.Security.encrypt(clean(this._importPick(row, ['الضامن 2 - رقم الهاتف', 'هاتف الضامن 2', 'رقم الهاتف 2']))),
                    g2_nid: App.Security.encrypt(clean(this._importPick(row, ['الضامن 2 - رقم البطاقة', 'رقم بطاقة الضامن 2', 'الرقم القومي 2']))),
                    g2_address: clean(this._importPick(row, ['الضامن 2 - محل الإقامة', 'عنوان الضامن 2', 'العنوان 2'])) || '-',
                    g2_rel: clean(this._importPick(row, ['الضامن 2 - صلة القرابة', 'صلة القرابة 2'])) || 'ضامن ثان',
                    guaranteeNotes: 'مستورد من نموذج Excel'
                };
                try {
                    const saleId = await MotoDB.add('sales', saleObj);
                    const savedSale = { id: saleId, ...saleObj };
                    invoiceToSale.set(invoiceNo, savedSale); invoiceSet.add(invoiceNo); soldUnitIds.add(String(unitId)); addedCount++;
                    const unitObj = await MotoDB.getById('units', unitId);
                    if (unitObj) { unitObj.status = 'مباع'; unitObj.soldPrice = salePrice; unitObj.soldDate = saleDate; await MotoDB.update('units', unitObj); }
                    if (!hasExplicitInstallments && type === 'installment' && months > 0 && monthlyPayment > 0) {
                        const startDate = new Date(firstInstallmentDate + 'T12:00:00');
                        for (let m = 1; m <= Math.min(months, 600); m++) {
                            const due = new Date(startDate.getFullYear(), startDate.getMonth() + m - 1, startDate.getDate());
                            generatedInstallments.push({ saleId, customerId, installmentNumber: m, amount: monthlyPayment, dueDate: `${due.getFullYear()}-${String(due.getMonth()+1).padStart(2,'0')}-${String(due.getDate()).padStart(2,'0')}`, status: 'pending', paidAmount: null, paidDate: null, notes: 'مجدول تلقائياً من الإكسل' });
                        }
                    }
                    if (!hasExplicitTransactions) {
                        if (type === 'cash' && salePrice > 0) generatedTransactions.push({ date: `${saleDate} 12:00`, type: 'قبض', category: 'مبيعات كاش', amount: salePrice, description: `إيراد فاتورة بيع كاش رقم ${invoiceNo}`, refId: saleId, user: currentRole });
                        else if (downpayment > 0) generatedTransactions.push({ date: `${saleDate} 12:00`, type: 'قبض', category: 'مقدم قسط', amount: downpayment, description: `مقدم عقد بيع بالتقسيط رقم ${invoiceNo}`, refId: saleId, user: currentRole });
                    }
                } catch (error) { conflicts.push({ store: 'المبيعات', desc: `فاتورة: ${invoiceNo}`, reason: String(error) }); }
                await step('استيراد فواتير المبيعات...');
            }

            // 6. Import exported installment records exactly when provided; otherwise use generated schedule.
            if (hasExplicitInstallments) {
                for (const row of rowsInstallments) {
                    const invoiceNo = clean(this._importPick(row, ['رقم الفاتورة']));
                    const sale = invoiceToSale.get(invoiceNo);
                    if (!sale) { await step('مطابقة الأقساط...'); continue; }
                    const number = Number(this._importPick(row, ['رقم القسط'])) || 0;
                    if (!number || installmentKeys.has(`${sale.id}|${number}`)) { await step('منع تكرار الأقساط...'); continue; }
                    const inst = {
                        saleId: sale.id, customerId: sale.customerId, installmentNumber: number,
                        amount: Number(this._importPick(row, ['المبلغ', 'قيمة القسط'])) || 0,
                        dueDate: this._dateToYmd(this._importPick(row, ['تاريخ الاستحقاق'])) || sale.saleDate,
                        status: clean(this._importPick(row, ['الحالة'])) || 'pending',
                        paidAmount: Number(this._importPick(row, ['المبلغ المدفوع'])) || null,
                        paidDate: this._dateToYmd(this._importPick(row, ['تاريخ السداد'])) || null,
                        notes: clean(this._importPick(row, ['ملاحظات']))
                    };
                    try { const instId = await MotoDB.add('installments', inst); installmentKeys.add(`${sale.id}|${number}`); installmentIdByKey.set(`${sale.id}|${number}`, instId); addedCount++; }
                    catch (error) { conflicts.push({ store: 'الأقساط', desc: `${invoiceNo} / ${number}`, reason: String(error) }); }
                    await step('استيراد الأقساط...');
                }
            } else {
                for (const inst of generatedInstallments) {
                    const key = `${inst.saleId}|${inst.installmentNumber}`;
                    if (installmentKeys.has(key)) continue;
                    try { const instId = await MotoDB.add('installments', inst); installmentKeys.add(key); installmentIdByKey.set(key, instId); addedCount++; }
                    catch (error) { conflicts.push({ store: 'الأقساط', desc: key, reason: String(error) }); }
                    await step('إنشاء جدول الأقساط...');
                }
            }

            // 7. Import exported transactions when available, otherwise create only the sale-related receipts.
            if (hasExplicitTransactions) {
                for (const row of rowsTransactions) {
                    const originalCode = clean(this._importPick(row, ['كود الحركة']));
                    const rowDescription = clean(this._importPick(row, ['الوصف']));
                    const rowAmount = Number(this._importPick(row, ['المبلغ'])) || 0;
                    const rowInvoiceLink = clean(this._importPick(row, ['رقم الفاتورة المرتبط']));
                    if (!originalCode && !rowDescription && !rowAmount && !rowInvoiceLink) {
                        await step('تجاوز صفوف الحركات الفارغة...');
                        continue;
                    }
                    if (originalCode && transactionCodes.has(originalCode)) {
                        await step('منع تكرار الحركات المالية...');
                        continue;
                    }
                    const code = originalCode || `TX-${nextTx++}`;
                    const txCategory = clean(this._importPick(row, ['الفئة'])) || 'أخرى';
                    const linkedInvoiceNo = rowInvoiceLink;
                    const linkedInstallmentNo = Number(this._importPick(row, ['رقم القسط المرتبط'])) || 0;
                    const linkedSale = linkedInvoiceNo ? invoiceToSale.get(linkedInvoiceNo) : null;
                    let mappedRefId = null;
                    if (linkedSale) {
                        mappedRefId = txCategory === 'قسط شهري' && linkedInstallmentNo
                            ? (installmentIdByKey.get(`${linkedSale.id}|${linkedInstallmentNo}`) || null)
                            : linkedSale.id;
                    }
                    const tx = {
                        code,
                        date: clean(this._importPick(row, ['التاريخ'])) || new Date().toISOString().slice(0,10),
                        type: clean(this._importPick(row, ['النوع'])) || 'قبض',
                        category: txCategory,
                        amount: rowAmount,
                        description: rowDescription,
                        refId: mappedRefId !== null ? mappedRefId : (linkedInvoiceNo ? null : (clean(this._importPick(row, ['المرجع'])) || null)),
                        user: clean(this._importPick(row, ['المستخدم'])) || currentRole,
                        paymentMethod: clean(this._importPick(row, ['طريقة الدفع'])) || ''
                    };
                    try { await MotoDB.add('transactions', tx); transactionCodes.add(code); addedCount++; }
                    catch (error) { conflicts.push({ store: 'الحركات', desc: originalCode || tx.description, reason: String(error) }); }
                    await step('استيراد الحركات المالية...');
                }
            } else {
                for (const tx of generatedTransactions) {
                    const code = `TX-${nextTx++}`;
                    try { await MotoDB.add('transactions', { ...tx, code }); addedCount++; }
                    catch (error) { conflicts.push({ store: 'الحركات', desc: tx.description, reason: String(error) }); }
                    await step('تسجيل حركات المبيعات...');
                }
            }

            await App.loadAllData();
            App.logActivity('استيراد إكسل موحد', `تم دمج واستيراد Excel (أضيف ${addedCount} سجل وتخطى ${conflicts.length} تعارض)`);
            App.saveAutoBackup();
            this.showConflictReport(conflicts, addedCount);
            this._importProgress(processed, Math.max(total, processed, 1), 'اكتمل استيراد ملف Excel');
        },

        importExcelTemplate: async function() {
            return this.importSmartExcel();
        },

        showConflictReport: function(conflicts, addedCount) {
            const tbody = document.getElementById('conflict-report-table-body');
            if (!tbody) return;

            tbody.innerHTML = '';
            if (conflicts.length === 0) {
                tbody.innerHTML = `<tr><td colspan="3" class="text-center" style="color: var(--emerald); padding:20px;">
                    <i class="fa-solid fa-circle-check"></i> تم دمج جميع السجلات بنجاح كامل! لم يتم اكتشاف أي تعارضات.
                </td></tr>`;
            } else {
                conflicts.forEach(c => {
                    const tr = document.createElement('tr');
                    const storeCell = document.createElement('td');
                    const badge = document.createElement('span');
                    badge.className = 'badge-status warning';
                    badge.textContent = String(c.store || '');
                    storeCell.appendChild(badge);
                    const descCell = document.createElement('td');
                    descCell.style.fontSize = '12px';
                    descCell.textContent = String(c.desc || '');
                    const reasonCell = document.createElement('td');
                    reasonCell.style.cssText = 'font-size:11px;color:var(--amber);';
                    reasonCell.textContent = String(c.reason || '');
                    tr.append(storeCell, descCell, reasonCell);
                    tbody.appendChild(tr);
                });
            }

            // Update header summary
            const headerEl = document.querySelector('#conflict-report-modal .alert-content h3');
            if (headerEl) headerEl.textContent = `اكتمل الاستيراد والدمج! تم إضافة ${addedCount} سجل جديد`;

            document.getElementById('conflict-report-modal').classList.remove('hidden');
        },

        /* ─────────── RENDER (MAIN ENTRY POINT FOR SETTINGS PAGE) ────── */
        render: async function() {
            // ── ADMIN LOCK: Non-admins see the lock screen
            const lockScreen   = document.getElementById('settings-lock-screen');
            const adminWrapper = document.getElementById('settings-admin-wrapper');

            if (currentRole !== 'admin') {
                if (lockScreen)   lockScreen.classList.remove('hidden');
                if (adminWrapper) adminWrapper.style.display = 'none';
                return;
            } else {
                if (lockScreen)   lockScreen.classList.add('hidden');
                if (adminWrapper) adminWrapper.style.display = '';
            }

            // Refresh the currently authenticated tenant's identity before
            // displaying settings; never render a previous tenant's cached values.
            await this.loadSharedBranchConfiguration();

            // ── Load saved branding into form fields
            const brandName = document.getElementById('set-brand-name');
            const logoUrl   = document.getElementById('set-logo-url');
            const addrEl    = document.getElementById('set-address');
            const phoneEl   = document.getElementById('set-phone');
            const themeEl   = document.getElementById('set-theme-select');
            const localBranchEl = document.getElementById('set-local-branch');

            if (brandName) brandName.value = BRANDING.name || '';
            if (logoUrl)   logoUrl.value   = BRANDING.logo || '';
            if (addrEl)    addrEl.value    = BRANDING.address || '';
            if (phoneEl)   phoneEl.value   = BRANDING.phone || '';
            if (themeEl)   themeEl.value   = UI_PREFERENCES.get().theme || 'light';
            const layoutModeEl = document.getElementById('set-layout-mode');
            if (layoutModeEl) layoutModeEl.value = UI_PREFERENCES.get().layout || 'auto';
            if (localBranchEl) {
                const savedDefaultBranch = await (window.BakryLocalPreferences?.getDefaultBranch(BRANCHES)
                    || Promise.resolve(window.BakryTenantStorage?.get('motomax_local_branch') || '')).catch(() => '');
                localBranchEl.value = BRANCHES.includes(savedDefaultBranch) ? savedDefaultBranch : (BRANCHES[0] || '');
            }

            const invoiceFooterEl = document.getElementById('set-invoice-footer');
            const receiptFooterEl = document.getElementById('set-receipt-footer');
            if (invoiceFooterEl) invoiceFooterEl.value = BRANDING.invoiceFooter || '';
            if (receiptFooterEl) receiptFooterEl.value = BRANDING.receiptFooter || '';

            // Update swatch selection
            this.applyTheme(UI_PREFERENCES.get().theme || 'light', false);
            this.applyLayoutMode(UI_PREFERENCES.get().layout || 'auto');
            this.lockSettingsIfDemo();

            // ── Load current passwords into form fields
            const pwdAdmin = document.getElementById('pwd-admin');
            const pwdSales = document.getElementById('pwd-sales');
            const pwdAcc   = document.getElementById('pwd-acc');
            const pwdView  = document.getElementById('pwd-view');

            if (pwdAdmin) pwdAdmin.value = PWD_CONFIG.admin      || '';
            if (pwdSales) pwdSales.value = PWD_CONFIG.sales      || '';
            if (pwdAcc)   pwdAcc.value   = PWD_CONFIG.accounting || '';
            if (pwdView)  pwdView.value  = PWD_CONFIG.viewer     || '';

            // ── Render branches list
            this.renderBranchesList();

            // Load tenant-scoped settings from authenticated backend (or safe local preferences).
            await this.loadStorageSettings();
            await this.refreshBackupDirectoryStatus();
            window.BakryLocalLicense?.renderManagementCard?.();
            // Automatic backup work is maintenance, not part of settings-page rendering.
            setTimeout(() => this.runAutomaticBackups({ silent: true }), 250);
        },

        lockSettingsIfDemo: function() {
            if (App.isDemoMode) {
                // Disable customization fields
                ['set-brand-name', 'set-logo-url', 'set-address', 'set-phone', 'set-invoice-footer', 'set-receipt-footer', 'set-theme-select', 'set-local-branch'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.disabled = true;
                });
                
                // Disable password fields
                ['pwd-admin', 'pwd-sales', 'pwd-acc', 'pwd-view'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.disabled = true;
                });
                
                // Disable database config fields
                ['settings-db-engine', 'settings-db-sqlite-file', 'settings-db-host', 'settings-db-port', 'settings-db-name', 'settings-db-user', 'settings-db-password'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.disabled = true;
                });

                // Disable backup config fields
                ['settings-cloud-provider', 'settings-webhook-url', 'settings-s3-endpoint', 'settings-s3-bucket', 'settings-s3-access-key', 'settings-s3-secret-key', 'settings-s3-region'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.disabled = true;
                });

                // Disable backup radio inputs
                document.querySelectorAll('input[name="backup_local"], input[name="backup_cloud"]').forEach(r => {
                    r.disabled = true;
                });
                
                // Disable local logo file upload button
                const fileBtn = document.querySelector('button[onclick*="set-logo-file"]');
                if (fileBtn) fileBtn.disabled = true;
                
                // Disable all submit buttons inside customization forms in settings
                const submitBtns = document.querySelectorAll('#settings-admin-wrapper form button[type="submit"]');
                submitBtns.forEach(btn => btn.disabled = true);
                
                // Disable branches actions
                const addBranchBtn = document.querySelector('button[onclick*="addBranch"]');
                if (addBranchBtn) addBranchBtn.disabled = true;
                
                // Disable clear database button
                const clearDbBtn = document.querySelector('button[onclick*="clearDatabase"]');
                if (clearDbBtn) clearDbBtn.disabled = true;
            }
        },

        /* ─────────── REAL STORAGE SETTINGS / BACKUP OPERATIONS ─────────── */
        _storageDefaults: function() {
            return {
                db: { preferred_engine: CloudSync?.isActive?.() ? 'postgres' : 'sqlite', sqlite_file: 'bakry-erp.db', host: '', port: 5432, database: '', user: '' },
                backup: { backup_local_enable: true, backup_cloud_enable: false, backup_cloud_provider: 'r2', webhook_url: '', s3_endpoint: '', s3_bucket: '', s3_region: 'auto', s3_credentials_configured: false, r2_binding_available: false }
            };
        },

        _showStorageStatus: function(text, kind = 'info') {
            const el = document.getElementById('storage-settings-status');
            if (!el) return;
            el.textContent = String(text || '');
            el.style.color = kind === 'error' ? 'var(--danger, #dc3545)' : kind === 'success' ? 'var(--emerald, #16a34a)' : 'var(--text-secondary, #94a3b8)';
        },

        _storageFormData: function() {
            const checked = name => document.querySelector(`input[name="${name}"]:checked`)?.value === 'yes';
            return {
                db: {
                    preferred_engine: document.getElementById('settings-db-engine')?.value || 'postgres',
                    sqlite_file: document.getElementById('settings-db-sqlite-file')?.value || 'bakry-erp.db',
                    host: document.getElementById('settings-db-host')?.value || '',
                    port: Number(document.getElementById('settings-db-port')?.value || 0),
                    database: document.getElementById('settings-db-name')?.value || '',
                    user: document.getElementById('settings-db-user')?.value || '',
                    password: document.getElementById('settings-db-password')?.value || ''
                },
                backup: {
                    backup_local_enable: checked('backup_local'),
                    backup_cloud_enable: checked('backup_cloud'),
                    backup_cloud_provider: document.getElementById('settings-cloud-provider')?.value || 'r2',
                    webhook_url: document.getElementById('settings-webhook-url')?.value || '',
                    s3_endpoint: document.getElementById('settings-s3-endpoint')?.value || '',
                    s3_bucket: document.getElementById('settings-s3-bucket')?.value || '',
                    s3_region: document.getElementById('settings-s3-region')?.value || 'auto',
                    s3_access_key: document.getElementById('settings-s3-access-key')?.value || '',
                    s3_secret_key: document.getElementById('settings-s3-secret-key')?.value || ''
                }
            };
        },

        loadStorageSettings: async function() {
            let data = this._storageDefaults();
            const localSaved = (() => { try { return JSON.parse(localStorage.getItem('bakry_storage_settings') || 'null'); } catch (_) { return null; } })();
            if (localSaved) data = { ...data, ...localSaved, db: { ...data.db, ...(localSaved.db || {}) }, backup: { ...data.backup, ...(localSaved.backup || {}) } };
            const localOnlyRuntime = window.BakryRuntimePolicy?.isLocalOnly?.() === true;
            if (localOnlyRuntime) data.backup = { ...data.backup, backup_cloud_enable: false };
            if (!localOnlyRuntime && CloudSync?.isActive?.() && CloudSync.user?.role === 'admin') {
                try {
                    const remote = await CloudSync.request('/api/settings/storage');
                    data = { ...data, ...remote, db: { ...data.db, ...(remote.db || {}) }, backup: { ...data.backup, ...(remote.backup || {}) } };
                    localStorage.setItem('bakry_storage_settings', JSON.stringify({ db: data.db, backup: { backup_local_enable: data.backup.backup_local_enable } }));
                } catch (error) {
                    this._showStorageStatus(`تعذر تحميل الإعدادات السحابية: ${error.message}`, 'error');
                }
            }
            this._storageSettings = data;
            const db = data.db || {};
            const backup = data.backup || {};
            const setValue = (id, value) => { const el = document.getElementById(id); if (el && value !== undefined && value !== null) el.value = value; };
            setValue('settings-db-engine', db.preferred_engine || db.engine || (CloudSync?.isActive?.() ? 'postgres' : 'sqlite'));
            setValue('settings-db-sqlite-file', db.sqlite_file || 'bakry-erp.db');
            setValue('settings-db-host', db.host || '');
            setValue('settings-db-port', db.port || 5432);
            setValue('settings-db-name', db.database || '');
            setValue('settings-db-user', db.user || '');
            setValue('settings-db-password', '');
            setValue('settings-cloud-provider', backup.backup_cloud_provider || 'r2');
            setValue('settings-webhook-url', backup.webhook_url || '');
            setValue('settings-s3-endpoint', backup.s3_endpoint || '');
            setValue('settings-s3-bucket', backup.s3_bucket || '');
            setValue('settings-s3-region', backup.s3_region || 'auto');
            setValue('settings-s3-access-key', '');
            setValue('settings-s3-secret-key', '');
            document.querySelectorAll('input[name="backup_local"]').forEach(r => { r.checked = r.value === (backup.backup_local_enable === false ? 'no' : 'yes'); });
            document.querySelectorAll('input[name="backup_cloud"]').forEach(r => { r.checked = r.value === (backup.backup_cloud_enable ? 'yes' : 'no'); });
            this.toggleBackupLocal(backup.backup_local_enable === false ? 'no' : 'yes');
            this.onBackupCloudToggle(Boolean(backup.backup_cloud_enable));
            this.onCloudProviderChange(backup.backup_cloud_provider || 'r2');
            this._activeDbEngine = data.current_engine || (CloudSync?.isActive?.() ? 'postgres' : 'indexeddb');
            const runtimeStatus = document.getElementById('db-runtime-status');
            if (runtimeStatus) runtimeStatus.textContent = this._activeDbEngine === 'postgres'
                ? 'محرك التشغيل الفعلي: PostgreSQL على Neon عبر Cloudflare Worker. بيانات الاتصال الحالية تدار من إعدادات بيئة الخادم.'
                : 'محرك التشغيل الفعلي: IndexedDB داخل هذا المتصفح. SQLite ما زال خيارًا محفوظًا للتفعيل المستقبلي وليس محرك SQL نشطًا.';
            this.onDbEngineChange(db.preferred_engine || db.engine || (CloudSync?.isActive?.() ? 'postgres' : 'sqlite'));
            if (backup.s3_credentials_configured) {
                const secret = document.getElementById('settings-s3-secret-key');
                const access = document.getElementById('settings-s3-access-key');
                if (secret) secret.placeholder = 'مفتاح محفوظ بالفعل — اتركه فارغًا للاحتفاظ به';
                if (access) access.placeholder = 'مفتاح محفوظ بالفعل — اتركه فارغًا للاحتفاظ به';
            }
            if (backup.webhook_url_configured) {
                const webhook = document.getElementById('settings-webhook-url');
                if (webhook) webhook.placeholder = 'رابط محفوظ ومشفّر — اتركه فارغًا للاحتفاظ به';
            }
            if (db.password_configured) {
                const dbPassword = document.getElementById('settings-db-password');
                if (dbPassword) dbPassword.placeholder = 'كلمة مرور محفوظة ومشفّرة — اتركه فارغًا للاحتفاظ بها';
            }
            const last = data.last_backup_at ? `آخر نسخة سحابية ناجحة: ${new Date(data.last_backup_at).toLocaleString('ar-EG')}` : 'لم يتم رفع نسخة سحابية حتى الآن.';
            const r2Runtime = backup.backup_cloud_provider === 'r2'
                ? (backup.r2_binding_available ? 'ربط Cloudflare R2 متاح على الخادم.' : 'Cloudflare R2 غير مربوط في بيئة Worker المنشورة بعد؛ لم يبدأ أي رفع سحابي.')
                : '';
            this._showStorageStatus(`${last} ${r2Runtime} ${backup.s3_credentials_configured ? 'بيانات التخزين السحابي محفوظة ومشفّرة على الخادم.' : ''}`);
            this.lockSettingsIfDemo();
            return data;
        },

        saveDbAndBackupConfig: async function(event) {
            event.preventDefault();
            const config = this._storageFormData();
            if (window.BakryRuntimePolicy?.isLocalOnly?.()) config.backup.backup_cloud_enable = false;
            if (!window.BakryRuntimePolicy?.isLocalOnly?.() && config.backup.backup_cloud_enable && (!CloudSync?.isActive?.() || CloudSync.user?.role !== 'admin')) {
                this._showStorageStatus('النسخ السحابي يحتاج جلسة دخول سحابية بحساب مدير المنشأة. النسخ المحلي يظل متاحًا.', 'error');
                return;
            }
            const button = event?.target?.querySelector('button[type="submit"]');
            if (button) button.disabled = true;
            try {
                if (CloudSync?.isActive?.() && CloudSync.user?.role === 'admin') {
                    const result = await CloudSync.request('/api/settings/storage', {
                        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config)
                    });
                    this._activeDbEngine = result.current_engine || 'postgres';
                    this._showStorageStatus(`${result.engine_note || 'تم حفظ الإعدادات.'} إعدادات النسخ المحلي والسحابي محفوظة للمنشأة.`, 'success');
                } else {
                    const safeLocal = { db: { preferred_engine: config.db.preferred_engine, sqlite_file: config.db.sqlite_file }, backup: { backup_local_enable: config.backup.backup_local_enable, backup_cloud_enable: false, backup_cloud_provider: config.backup.backup_cloud_provider } };
                    localStorage.setItem('bakry_storage_settings', JSON.stringify(safeLocal));
                    this._activeDbEngine = 'indexeddb';
                    this._showStorageStatus('تم حفظ تفضيلات النسخ المحلي على هذا الجهاز. إعدادات الاتصال السحابي لا تُحفظ محليًا.', 'success');
                }
                if (config.backup.backup_local_enable) {
                    const localBackupTask = () => window.BakryLocalBackupCoordinator?.schedule('backup-settings-saved', 900);
                    if ('requestIdleCallback' in window) window.requestIdleCallback(localBackupTask, { timeout: 5000 });
                    else setTimeout(localBackupTask, 900);
                }
                await this.loadStorageSettings();
                this._showStorageStatus('تم حفظ الإعدادات. PostgreSQL يظل محرك التشغيل الفعلي على الخادم، واختيارات SQLite وMySQL محفوظة للتفعيل المستقبلي.', 'success');
                if (config.backup.backup_cloud_enable && config.backup.backup_cloud_provider === 'r2' && this._storageSettings?.backup?.r2_binding_available === true) {
                    // Kick off the first R2 upload after the settings form has settled.
                    // The request runs in the background and is not awaited by the UI.
                    setTimeout(() => this.runAutomaticBackups({ silent: true }).catch(error => console.warn('Bakry R2 background backup:', error.message)), 900);
                }
            } catch (error) {
                this._showStorageStatus(`فشل حفظ الإعدادات: ${error.message}`, 'error');
            } finally { if (button) button.disabled = false; }
        },

        testDbConnection: async function() {
            const engine = document.getElementById('settings-db-engine')?.value || 'postgres';
            try {
                if (CloudSync?.isActive?.() && CloudSync.user?.role === 'admin') {
                    const result = await CloudSync.request('/api/settings/db/test', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ engine })
                    });
                    this._showStorageStatus(result.message || 'اتصال PostgreSQL يعمل بنجاح.', 'success');
                    return;
                }
                if (engine !== 'sqlite') throw new Error('فحص قواعد البيانات الخارجية يحتاج تسجيل دخول سحابي؛ لم يتم تغيير محرك التشغيل.');
                await MotoDB.ensureReady();
                this._showStorageStatus('التخزين المحلي IndexedDB يعمل. خيار SQLite محفوظ للمستقبل ولا يعمل كمحرك SQL في هذا الإصدار.', 'success');
            } catch (error) {
                this._showStorageStatus(`فشل فحص الاتصال: ${error.message}`, 'error');
            }
        },

        migrateLocalData: async function() {
            if (!CloudSync?.isActive?.() || CloudSync.user?.role !== 'admin') {
                this._showStorageStatus('نقل البيانات إلى الخادم يحتاج تسجيل دخول سحابي بحساب مدير المنشأة.', 'error');
                return;
            }
            if (!await BakryDialogs.confirm('سيتم تشغيل مزامنة الدمج الآمن بين بيانات هذا الجهاز وبيانات المنشأة السحابية. لا يتم تفريغ قاعدة البيانات أو استبدالها. هل تريد المتابعة؟')) return;
            try {
                await CloudSync.bootstrap();
                this._showStorageStatus('اكتملت المزامنة الآمنة. تم الاحتفاظ بالسجلات المحلية والسحابية، وأي تعارض يوقف النقل بدل حذف البيانات.', 'success');
            } catch (error) { this._showStorageStatus(`توقفت المزامنة لحماية البيانات: ${error.message}`, 'error'); }
        },

        _serializeLocalBackupPayload: async function(payload) {
            const workerUrl = new URL('js/backup/local-backup-hash-worker.js?v=9.3.45', document.baseURI);
            if (typeof Worker === 'function') {
                try {
                    return await new Promise((resolve, reject) => {
                        const worker = new Worker(workerUrl);
                        const timeout = setTimeout(() => { worker.terminate(); reject(new Error('انتهت مهلة تجهيز ملف النسخة.')); }, 90000);
                        worker.onmessage = event => {
                            clearTimeout(timeout);
                            worker.terminate();
                            if (event.data?.ok && typeof event.data.json === 'string') resolve(event.data.json);
                            else reject(new Error(event.data?.error || 'تعذر تحويل بيانات النسخة إلى JSON.'));
                        };
                        worker.onerror = event => {
                            clearTimeout(timeout);
                            worker.terminate();
                            reject(new Error(event.message || 'تعذر تشغيل عامل تجهيز ملف النسخة.'));
                        };
                        worker.postMessage({ mode: 'serialize', payload });
                    });
                } catch (error) {
                    console.warn('Bakry backup serializer worker unavailable; using idle fallback.', error);
                }
            }
            return JSON.stringify(payload);
        },
        _buildPortableLocalBackup: async function(snapshot) {
            const defaultBranch = await MotoDB.getLocalPreference('default-branch').catch(() => '');
            const createdAt = snapshot.created_at || new Date().toISOString();
            const payload = {
                ...(snapshot.stores || {}),
                _meta: {
                    app: 'Bakry_ERP',
                    version: '9.3.47',
                    exportDate: createdAt,
                    branding: snapshot.branding || { ...BRANDING },
                    branches: Array.isArray(snapshot.branches) ? snapshot.branches : [...(BRANCHES || [])],
                    defaultBranch: defaultBranch || '',
                    exportedBy: 'AutomaticLocalBackup',
                    backupType: 'full-local-json',
                    recordCounts: snapshot.integrity?.counts?.record_counts || {}
                },
                _bakry_backup: {
                    format: snapshot.format,
                    format_version: snapshot.format_version,
                    created_at: snapshot.created_at,
                    tenant: snapshot.tenant || null,
                    pending_cloud_operations: snapshot.pending_cloud_operations || [],
                    integrity: snapshot.integrity || null
                }
            };
            return payload;
        },
        _saveVerifiedAutomaticBackupToChosenDirectory: async function(blob, filename, expectedText) {
            if (!window.BakryBackupDirectory?.writeVerified) return false;
            try {
                const result = await window.BakryBackupDirectory.writeVerified(blob, filename, {
                    requestPermission: false,
                    prunePrefix: 'Bakry_ERP_Auto_'
                });
                if (!result.saved) return false;
                if (result.cleanupWarning) console.warn('تم حفظ النسخة الجديدة، لكن تعذر تنظيف بعض النسخ القديمة:', result.cleanupWarning);
                // Keep the exact serializer text as a second defensive check.
                if (typeof expectedText === 'string' && await blob.text() !== expectedText) {
                    console.warn('Bakry backup serializer text differs from the expected payload.');
                    return false;
                }
                return true;
            } catch (error) {
                console.warn('Bakry external auto-backup was not committed:', error);
                return false;
            }
        },
        createLocalBackupSnapshot: async function(force = false, options = {}) {
            await MotoDB.ensureReady();
            if (window.CloudSync?.isActive?.() || window.BakryTenantStorage?.isTenantPartition?.()) {
                return { skipped: true, reason: 'not-standalone-local-workspace' };
            }
            const last = await MotoDB.getMeta('bakry_local_backup_last_at');
            if (!force && last && Date.now() - new Date(last).getTime() < 24 * 60 * 60 * 1000) return { skipped: true, last };
            if (!window.BakryLocalBackupEngine?.createVerifiedSnapshot) throw new Error('محرك النسخ المحلي الآمن غير محمّل؛ لم يتم إنشاء نسخة أو حذف نسخة سابقة.');
            const result = await window.BakryLocalBackupEngine.createVerifiedSnapshot({
                tenant: null,
                branding: (typeof BRANDING !== 'undefined' ? { ...BRANDING } : null),
                branches: (typeof BRANCHES !== 'undefined' && Array.isArray(BRANCHES) ? [...BRANCHES] : []),
                uiPreferences: (window.UI_PREFERENCES?.get?.() || null)
            });
            const payload = await this._buildPortableLocalBackup(result.snapshot);
            const json = await this._serializeLocalBackupPayload(payload);
            const backupBlob = new Blob([json], { type: 'application/json;charset=utf-8' });
            const now = new Date();
            const pad = value => String(value).padStart(2, '0');
            const filename = `Bakry_ERP_Auto_${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3,'0')}.json`;
            let savedToFolder = false;
            let savedNatively = false;
            let savedPrivately = false;
            if (!options.skipExternalSave) savedToFolder = await this._saveVerifiedAutomaticBackupToChosenDirectory(backupBlob, filename, json);
            if (!options.skipExternalSave && !savedToFolder && window.pywebview?.api?.save_backup_auto) {
                try {
                    const nativeResult = await window.pywebview.api.save_backup_auto(json);
                    savedNatively = Boolean(nativeResult?.success);
                } catch (error) { console.warn('Native automatic backup failed:', error); }
            }
            if (!options.skipExternalSave && !savedToFolder && !savedNatively && window.BakryLocalBackupCoordinator?.writePrivateBackup) {
                try {
                    const privateResult = await window.BakryLocalBackupCoordinator.writePrivateBackup(backupBlob, filename);
                    savedPrivately = Boolean(privateResult?.saved);
                } catch (error) { console.warn('Private-origin auto-backup failed:', error); }
            }
            if (!options.skipExternalSave && (savedToFolder || savedNatively || savedPrivately)) {
                await MotoDB.putMeta('bakry_local_backup_last_external_at', new Date().toISOString()).catch(() => {});
            }
            if (!options.skipExternalSave && !savedToFolder && !savedNatively && !savedPrivately && !options.silent) {
                this._showStorageStatus('تم التحقق من النسخة الكاملة وحفظها داخل قاعدة النسخ المحلية. لم تتوفر صلاحية مجلد خارجي أو مساحة الملفات الخاصة؛ لم نحذف أي نسخة خارجية قديمة.', 'warning');
            }
            return { ...result, filename, saved_to_folder: savedToFolder, saved_natively: savedNatively, saved_privately: savedPrivately, reason: options.reason || 'manual' };
        },

        downloadLocalBackup: async function() {
            return this.exportDatabase();
        },

        runCloudBackupManually: async function() {
            if (!CloudSync?.isActive?.() || CloudSync.user?.role !== 'admin') {
                this._showStorageStatus('ارفع النسخة السحابية بعد تسجيل الدخول بحساب مدير المنشأة.', 'error'); return;
            }
            try {
                const result = await CloudSync.request('/api/settings/backups/cloud', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: true })
                });
                await this.loadStorageSettings();
                this._showStorageStatus(result.skipped ? 'تم تجاوز الرفع لأن نسخة يومية حديثة موجودة بالفعل.' : `تم رفع النسخة السحابية بنجاح. عدد السجلات: ${result.record_count}.`, 'success');
            } catch (error) { this._showStorageStatus(`فشل النسخ السحابي: ${error.message}`, 'error'); }
        },

        runAutomaticBackups: async function(options = {}) {
            if (this._automaticBackupsRunning || App.isDemoMode) return;
            this._automaticBackupsRunning = true;
            try {
                const config = this._storageSettings || await this.loadStorageSettings();
                const backup = config.backup || {};
                if (backup.backup_local_enable !== false) {
                    const localBackupTask = () => window.BakryLocalBackupCoordinator?.schedule('settings-opened', 900);
                    if ('requestIdleCallback' in window) window.requestIdleCallback(localBackupTask, { timeout: 7000 });
                    else setTimeout(localBackupTask, 1500);
                }
                const provider = String(backup.backup_cloud_provider || 'r2');
                const s3Ready = provider === 's3'
                    && Boolean(backup.s3_endpoint && backup.s3_bucket && backup.s3_credentials_configured === true);
                const webhookReady = provider === 'webhook'
                    && backup.webhook_url_configured === true;
                const r2Ready = provider === 'r2' && backup.r2_binding_available === true;
                // Cloud storage is strictly opt-in. No R2/S3/Webhook request is made
                // until the user enables cloud backups and saves a complete destination.
                if (backup.backup_cloud_enable === true && (s3Ready || webhookReady || r2Ready)
                    && CloudSync?.isActive?.() && CloudSync.user?.role === 'admin') {
                    await CloudSync.request('/api/settings/backups/cloud', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: false })
                    });
                }
            } catch (error) {
                if (!options.silent) this._showStorageStatus(`تعذر إكمال النسخ التلقائي: ${error.message}`, 'error');
                else console.warn('Bakry automatic backup:', error.message);
            } finally { this._automaticBackupsRunning = false; }
        },

        /* ─────────── DATABASE & BACKUP UI LOGIC ──────────────────────── */
        onDbEngineChange: function(engine) {
            const sqliteField = document.getElementById('db-field-sqlite');
            const serverFields = document.getElementById('db-fields-server');
            const portField = document.getElementById('settings-db-port');
            const note = document.getElementById('db-engine-runtime-note');
            const activeEngine = this._activeDbEngine || (CloudSync?.isActive?.() ? 'postgres' : 'indexeddb');
            if (note) {
                const current = activeEngine === 'postgres' ? 'PostgreSQL على خادم PostgreSQL السحابي' : 'IndexedDB داخل المتصفح';
                note.textContent = engine === activeEngine
                    ? `محرك التشغيل الفعلي: ${current}.`
                    : `المحرك المختار (${engine}) محفوظ كخيار مستقبلي فقط؛ التشغيل الفعلي مستمر على ${current} ولن تتغير قاعدة البيانات الحالية.`;
            }
            
            if (engine === 'sqlite') {
                if (sqliteField) sqliteField.classList.remove('hidden');
                if (serverFields) serverFields.classList.add('hidden');
            } else {
                if (sqliteField) sqliteField.classList.add('hidden');
                if (serverFields) serverFields.classList.remove('hidden');
                if (portField) {
                    portField.value = (engine === 'mysql') ? 3306 : 5432;
                }
            }
        },

        toggleBackupLocal: function(val) {
            document.querySelectorAll('#settings-page #btn-backup-local-yes, #settings-page #btn-backup-local-no').forEach(btn => {
                btn.classList.remove('active');
            });
            if (val === 'yes') {
                document.getElementById('btn-backup-local-yes').classList.add('active');
            } else {
                document.getElementById('btn-backup-local-no').classList.add('active');
            }
        },

        onBackupCloudToggle: function(enabled) {
            const fields = document.getElementById('cloud-backup-fields');
            document.querySelectorAll('#settings-page #btn-backup-cloud-yes, #settings-page #btn-backup-cloud-no').forEach(btn => {
                btn.classList.remove('active');
            });
            if (enabled) {
                document.getElementById('btn-backup-cloud-yes').classList.add('active');
                if (fields) fields.classList.remove('hidden');
            } else {
                document.getElementById('btn-backup-cloud-no').classList.add('active');
                if (fields) fields.classList.add('hidden');
            }
        },

        onCloudProviderChange: function(provider) {
            const webhookField = document.getElementById('cloud-field-webhook');
            const s3Fields = document.getElementById('cloud-fields-s3');
            const r2Fields = document.getElementById('cloud-fields-r2');
            const r2Status = document.getElementById('cloud-r2-status');
            const r2Available = this._storageSettings?.backup?.r2_binding_available === true;
            if (r2Fields) r2Fields.classList.toggle('hidden', provider !== 'r2');
            if (r2Status) r2Status.textContent = r2Available
                ? 'اتصال R2 جاهز على الخادم. سيتم حفظ النسخ داخل حاوية خاصة بكل منشأة دون مفاتيح داخل المتصفح.'
                : 'لم يتم ربط حاوية R2 بهذا الخادم بعد. احفظ الإعدادات بعد اكتمال ربط Worker وR2؛ لن يبدأ أي رفع قبل ظهور حالة الاتصال الجاهز.';
            
            if (provider === 'webhook') {
                if (webhookField) webhookField.classList.remove('hidden');
                if (s3Fields) s3Fields.classList.add('hidden');
            } else if (provider === 'r2') {
                if (webhookField) webhookField.classList.add('hidden');
                if (s3Fields) s3Fields.classList.add('hidden');
            } else {
                if (webhookField) webhookField.classList.add('hidden');
                if (s3Fields) s3Fields.classList.remove('hidden');
            }
        },

        /* ─────────── BACKUP BEFORE EXIT ───────────────────────────────── */
        shutdownApp: async function() {
            if (!await BakryDialogs.confirm('سيتم إنشاء نسخة محلية ومحاولة رفع نسخة سحابية إذا كانت مفعّلة. لن يتم تغيير اتصال Cloudflare أو حذف أي بيانات. هل تريد المتابعة؟')) return;
            const progressModal = document.getElementById('backup-progress-modal');
            const progressTitle = document.getElementById('backup-progress-title');
            const progressMsg = document.getElementById('backup-progress-message');
            if (progressModal) {
                progressTitle.textContent = 'جاري تنفيذ النسخ الاحتياطي...';
                progressMsg.textContent = 'يرجى إبقاء الصفحة مفتوحة حتى انتهاء النسخ.';
                progressModal.classList.remove('hidden');
            }
            try {
                await this.createLocalBackupSnapshot(true);
                if (CloudSync?.isActive?.() && CloudSync.user?.role === 'admin' && this._storageSettings?.backup?.backup_cloud_enable) {
                    await this.runCloudBackupManually();
                }
                if (progressTitle) progressTitle.textContent = 'اكتمل النسخ الاحتياطي';
                if (progressMsg) progressMsg.textContent = 'تم حفظ نسخة محلية. وتمت محاولة النسخ السحابي إذا كان مفعّلًا. يمكنك إغلاق الصفحة بأمان.';
            } catch (error) {
                if (progressTitle) progressTitle.textContent = 'تعذر إكمال النسخ';
                if (progressMsg) progressMsg.textContent = error.message || 'حدث خطأ غير متوقع.';
            }
            setTimeout(() => progressModal?.classList.add('hidden'), 2500);
        }
    };
