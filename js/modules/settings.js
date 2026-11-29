/* Bakry ERP V9.4.0 — Settings, branches, branding and backup import module. Load after js/app.js. */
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
            if (App.isDemoMode) {
                alert('عذراً، مسح قاعدة البيانات غير متاح في النسخة التجريبية.');
                return;
            }
            if (currentRole !== 'admin') {
                alert('غير مسموح بمسح قاعدة البيانات إلا لمدير النظام فقط.');
                return;
            }
            if (!await BakryDialogs.confirm('تحذير خطير: سيتم حذف جميع بيانات التشغيل نهائياً من قاعدة البيانات المحلية، وقد يشمل ذلك بيانات المنشأة على السيرفر. لن يمكن التراجع عن الحذف.')) return;

            const localPassword = await BakryDialogs.password('تأكيد هوية مدير البرنامج: أدخل كلمة مرور Admin المحلية.');
            if (localPassword === null) return;
            if (localPassword !== PWD_CONFIG.admin) {
                alert('كلمة المرور المحلية غير صحيحة. لم يتم حذف أي بيانات.');
                return;
            }
            if (!await BakryDialogs.confirm('التأكيد الأخير: هل توافق على الحذف النهائي؟ تأكد من وجود نسخة احتياطية قبل المتابعة.')) return;

            const tenantTokenKey = 'bakry_tenant_token';
            let tenantToken = '';
            const existingTenantToken = sessionStorage.getItem(tenantTokenKey) || localStorage.getItem(tenantTokenKey) || '';
            let apiBase = (localStorage.getItem('bakry_api_base_url') || '').trim();
            const syncMode = localStorage.getItem('motomax_sync_mode') || 'local';
            let remoteCleared = false;
            let localCleared = false;

            const normalizeApiBase = value => {
                let parsed;
                try { parsed = new URL(String(value || '').trim()); }
                catch (_) { throw new Error('رابط السيرفر غير صحيح.'); }
                const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
                if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
                    throw new Error('يجب استخدام HTTPS عند الاتصال بسيرفر خارجي.');
                }
                parsed.hash = '';
                parsed.search = '';
                parsed.pathname = parsed.pathname.replace(/\/+$/, '').replace(/\/api$/i, '');
                return parsed.origin + parsed.pathname;
            };

            const apiRequest = async (path, options = {}) => {
                const response = await fetch(`${apiBase}${path}`, {
                    cache: 'no-store',
                    credentials: 'omit',
                    ...options,
                    headers: { ...(options.headers || {}) }
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok) {
                    const messages = {
                        invalid_credentials: 'بيانات دخول المنشأة غير صحيحة.',
                        invalid_password: 'كلمة مرور Admin الخاصة بالسيرفر غير صحيحة.',
                        forbidden: 'حساب السيرفر الحالي ليس مدير منشأة ولا يملك صلاحية المسح.',
                        tenant_unauthorized: 'جلسة السيرفر غير صالحة أو انتهت. سجّل الدخول مرة أخرى.',
                        license_inactive: 'ترخيص المنشأة غير نشط؛ لم يتم تنفيذ المسح.'
                    };
                    if (response.status === 404) {
                        const requestId = response.headers.get('X-Request-Id') || result.request_id || 'غير متاح';
                        throw new Error(`خادم ${apiBase} أعاد HTTP 404 للمسار ${path}. مسار المسح موجود في ملفات Backend V9.3.7؛ يرجح أن نسخة Backend المنشورة أقدم أو أن رابط السيرفر غير صحيح. رقم المتابعة: ${requestId}. لم يتم حذف البيانات المحلية.`);
                    }
                    throw new Error(messages[result.error] || result.error || `تعذر الاتصال بالسيرفر (HTTP ${response.status}) للمسار ${path}.`);
                }
                return result;
            };

            try {
                const activeCloudSession = Boolean(CloudSync?.isActive?.());
                let includeRemote = activeCloudSession;
                if (activeCloudSession && CloudSync.user?.role !== 'admin') {
                    throw new Error('الحذف السحابي متاح لمدير المنشأة فقط. لم يتم حذف أي بيانات.');
                }
                if (!activeCloudSession) {
                    if (syncMode === 'cloud') throw new Error('وضع السحابة محفوظ، لكن جلسة الخادم غير نشطة. سجّل الدخول سحابيًا قبل مسح بيانات المنشأة. لم يتم حذف أي بيانات.');
                    includeRemote = await BakryDialogs.confirm('هل تريد مسح بيانات المنشأة الموجودة على السيرفر أيضاً؟ اختر «موافق» لمسح البيانات السحابية بعد التحقق من حساب المدير، أو «إلغاء» لمسح البيانات المحلية فقط.');
                }

                if (includeRemote) {
                    const serverPassword = await BakryDialogs.password('أدخل كلمة مرور مدير المنشأة على السيرفر. سيعاد التحقق منها قبل تنفيذ الحذف.');
                    if (serverPassword === null || !serverPassword) return;
                    let cleared;
                    if (activeCloudSession) {
                        try {
                            cleared = await CloudSync.request('/api/admin/data/clear', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ password: serverPassword })
                            });
                        } catch (requestError) {
                            if (requestError?.status === 404) {
                                const requestId = requestError.requestId || requestError.payload?.request_id || 'غير متاح';
                                throw new Error(`الخادم ${CloudSync.apiBase} أعاد HTTP 404 للمسار /api/admin/data/clear. المسار موجود في Backend V9.3.7؛ تحقق من نشر مجلد backend/ على Render ومن رابط الخادم. رقم المتابعة: ${requestId}. لم يتم حذف البيانات المحلية.`);
                            }
                            throw requestError;
                        }
                        apiBase = CloudSync.apiBase;
                    } else {
                        apiBase = apiBase ? normalizeApiBase(apiBase) : normalizeApiBase(CloudSync?.DEFAULT_API_BASE || 'https://bakry-erp.onrender.com');
                        const tenantSlug = prompt('أدخل كود/اسم المنشأة (Tenant Slug) المسجل على السيرفر.');
                        if (tenantSlug === null || !tenantSlug.trim()) return;
                        const username = prompt('أدخل اسم مستخدم مدير المنشأة على السيرفر.');
                        if (username === null || !username.trim()) return;
                        const login = await apiRequest('/api/auth/tenant-login', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ tenantSlug: tenantSlug.trim(), username: username.trim(), password: serverPassword })
                        });
                        if (login.user?.role !== 'admin' || !login.token) throw new Error('يجب تسجيل الدخول بحساب مدير المنشأة على السيرفر حتى يسمح النظام بالمسح.');
                        tenantToken = login.token;
                        sessionStorage.setItem(tenantTokenKey, tenantToken);
                        cleared = await apiRequest('/api/admin/data/clear', {
                            method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${tenantToken}` },
                            body: JSON.stringify({ password: serverPassword })
                        });
                    }
                    remoteCleared = Boolean(cleared?.ok);
                    if (!remoteCleared) throw new Error('السيرفر لم يؤكد اكتمال المسح. لم يتم حذف البيانات المحلية.');
                    localStorage.setItem('bakry_api_base_url', apiBase);
                }

                // Clear all active IndexedDB stores together in a single read-write transaction.
                await MotoDB.clearAll();
                localCleared = true;

                // Remove the legacy database used by older releases, if it exists.
                await new Promise((resolve, reject) => {
                    const request = indexedDB.deleteDatabase('MotoMaxDB');
                    request.onsuccess = () => resolve(true);
                    request.onerror = () => reject(request.error || new Error('تعذر حذف قاعدة البيانات المحلية القديمة.'));
                    request.onblocked = () => reject(new Error('قاعدة البيانات القديمة مفتوحة في تبويب آخر. أغلق التبويبات الأخرى ثم أعد المحاولة.'));
                });

                // Keep security credentials and visual preferences; clear transient session credentials.
                localStorage.removeItem('motomax_branches');
                localStorage.removeItem('motomax_local_branch');
                localStorage.setItem('motomax_seeded', 'true');
                localStorage.setItem('motomax_seeded_v4', 'true');
                sessionStorage.removeItem(tenantTokenKey);
                localStorage.removeItem(tenantTokenKey);
                alert(remoteCleared
                    ? 'تم مسح بيانات التشغيل المحلية وبيانات المنشأة على السيرفر بنجاح. تم الإبقاء على حسابات الدخول والترخيص وسجل التدقيق. سيُعاد تحميل النظام.'
                    : 'تم مسح بيانات التشغيل المحلية بنجاح. لم يتم الاتصال بالسيرفر أو حذف بيانات سحابية. سيُعاد تحميل النظام.');
                window.location.reload();
            } catch (error) {
                console.error('Database clear failed:', error);
                const partialStatus = remoteCleared && !localCleared
                    ? '\nتنبيه مهم: تم حذف بيانات السيرفر بالفعل، لكن تعذر إكمال مسح البيانات المحلية. لا تستخدم المزامنة قبل مراجعة النسخة المحلية.'
                    : '';
                alert('لم تكتمل عملية المسح: ' + (error.message || error) + partialStatus);
            }
        },

        /* ─────────── BRANDING ENGINE ───────────────────────────────── */
        applyBrandingToUI: function() {
            // The saved business identity is authoritative; never replace it with a hard-coded title.
            const name = String(BRANDING.name || 'معرض البكري').trim() || 'معرض البكري';
            BRANDING.name = name;

            const buildBrandMarkup = (target) => {
                if (!target) return;
                const words = name.split(/\s+/).filter(Boolean);
                target.replaceChildren();
                if (words.length >= 2) {
                    const last = words.pop();
                    target.append(document.createTextNode(words.join(' ') + ' '));
                    const accent = document.createElement('span');
                    accent.className = 'bakry-brand-surname';
                    accent.textContent = last;
                    target.append(accent);
                } else {
                    target.textContent = name;
                }
                target.setAttribute('aria-label', name);
            };
            buildBrandMarkup(document.getElementById('sidebar-brand-name'));
            buildBrandMarkup(document.getElementById('login-brand-name'));

            BRANDING.logo = '';
            const loginLogoEl = document.getElementById('login-logo-img');
            const loginDefaultIcon = document.getElementById('login-default-icon');
            if (loginLogoEl) loginLogoEl.style.display = 'none';
            if (loginDefaultIcon) loginDefaultIcon.style.display = 'inline-flex';

            document.querySelectorAll('#sidebar-logo-img, #header-brand-logo').forEach(el => el.remove());
            document.getElementById('header-brand-name')?.remove();
            document.title = name + ' - نظام إدارة المعرض';
        },

        saveBranding: async function(e) {
            e.preventDefault();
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

            // Persist business identity independently from this browser/PWA's visual preferences.
            const sharedBranding = { ...BRANDING };
            delete sharedBranding.theme;
            localStorage.setItem('motomax_branding', JSON.stringify(sharedBranding));
            UI_PREFERENCES.setTheme(theme);
            if (BRANCHES.includes(localBranch)) localStorage.setItem('motomax_local_branch', localBranch);
            else localStorage.removeItem('motomax_local_branch');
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

        /* ─────────── BRANCHES ENGINE ──────────────────────────────── */
        _branchMutationActive: false,
        _cleanBranchName: function(value) {
            return String(value || '').normalize('NFKC').replace(/[\u064B-\u065F\u0670]/g, '').replace(/\s+/g, ' ').trim();
        },
        loadSharedBranchConfiguration: async function() {
            const rows = await MotoDB.getAll('branches').catch(() => []);
            const configRows = rows.filter(row => row && row.configType === 'operating_branch' && row.name);
            const businessRow = rows.find(row => row && row.configType === 'business_settings' && row.settings && typeof row.settings === 'object');

            if (businessRow) {
                const saved = { ...businessRow.settings };
                delete saved.theme;
                Object.assign(BRANDING, saved);
                BRANDING.logo = '';
            }

            if (configRows.length) {
                const activeRows = configRows.filter(row => row.active !== false && !isLegacyDefaultBranch(row.name));
                const staleRows = configRows.filter(row => row.active !== false && isLegacyDefaultBranch(row.name));
                BRANCHES = [...new Set(activeRows.map(row => this._cleanBranchName(row.name)).filter(Boolean))];
                if (currentRole === 'admin') {
                    for (const row of staleRows) {
                        await MotoDB.update('branches', { ...row, active: false }).catch(error => console.warn('تعذر تعطيل فرع افتراضي قديم:', error.message));
                    }
                }
            } else {
                // Migrate only genuine user-created names from this device. No sample branch is seeded.
                BRANCHES = [...new Set(BRANCHES.map(name => this._cleanBranchName(name)).filter(name => name && !isLegacyDefaultBranch(name)))];
                if (currentRole === 'admin' && BRANCHES.length) {
                    for (const name of BRANCHES) {
                        await MotoDB.add('branches', { configType: 'operating_branch', name, active: true }).catch(error => console.warn('تعذر ترحيل إعداد الفرع للمزامنة:', error.message));
                    }
                }
            }
            localStorage.setItem('motomax_branches', JSON.stringify(BRANCHES));
            const localBranch = localStorage.getItem('motomax_local_branch') || '';
            if (localBranch && (!BRANCHES.includes(localBranch) || isLegacyDefaultBranch(localBranch))) localStorage.removeItem('motomax_local_branch');
            this.populateBranchDropdowns();
            this.renderBranchesList();
            this.applyBrandingToUI();
        },

        saveBranches: async function(nextNames = BRANCHES) {
            const desired = [...new Set((Array.isArray(nextNames) ? nextNames : []).map(name => this._cleanBranchName(name)).filter(name => name && !isLegacyDefaultBranch(name)))];
            const rows = await MotoDB.getAll('branches');
            const configRows = rows.filter(row => row && row.configType === 'operating_branch');
            const grouped = new Map();
            for (const row of configRows) {
                const name = this._cleanBranchName(row.name);
                if (!name) continue;
                if (!grouped.has(name)) grouped.set(name, []);
                grouped.get(name).push(row);
            }

            // Preserve historical branch records: retire obsolete/default rows instead of deleting them.
            for (const [name, records] of grouped.entries()) {
                const keep = desired.includes(name) ? records.find(row => row.active !== false) || records[0] : null;
                for (const row of records) {
                    const shouldBeActive = Boolean(keep && row.id === keep.id);
                    if ((row.active !== false) !== shouldBeActive) {
                        await MotoDB.update('branches', { ...row, active: shouldBeActive });
                    }
                }
            }

            for (const name of desired) {
                const records = grouped.get(name) || [];
                if (!records.length) {
                    await MotoDB.add('branches', { configType: 'operating_branch', name, active: true });
                } else if (!records.some(row => row.active !== false)) {
                    await MotoDB.update('branches', { ...records[0], name, active: true });
                }
            }

            BRANCHES = desired;
            localStorage.setItem('motomax_branches', JSON.stringify(BRANCHES));
            const localBranch = localStorage.getItem('motomax_local_branch') || '';
            if (localBranch && !BRANCHES.includes(localBranch)) localStorage.removeItem('motomax_local_branch');
            this.renderBranchesList();
            this.populateBranchDropdowns();
            await App.logActivity('تعديل الفروع', 'تحديث قائمة أو أسماء الفروع التشغيلية للمعرض');
            App.saveAutoBackup();
            return true;
        },

        _setBranchActionsBusy: function(busy) {
            this._branchMutationActive = Boolean(busy);
            const addButton = document.getElementById('settings-add-branch-button');
            if (addButton) addButton.disabled = Boolean(busy);
            const body = document.getElementById('settings-branches-list');
            if (body) body.querySelectorAll('button').forEach(button => { button.disabled = Boolean(busy); });
        },
        _reportBranchError: function(error, fallback) {
            console.error('Branch settings operation failed:', error);
            const detail = String(error?.message || error || 'خطأ غير معروف');
            alert(`${fallback}\n\nالتفاصيل: ${detail}\nلم يتم حذف أي سجل تاريخي.`);
        },
        addBranch: async function() {
            if (this._branchMutationActive) return;
            if (currentRole !== 'admin' || App.isDemoMode) { alert('إضافة الفروع متاحة لمدير النظام في النسخة المفعّلة فقط.'); return; }
            const input = document.getElementById('settings-new-branch-input');
            const name = this._cleanBranchName(input?.value);
            if (!name) { alert('اكتب اسم الفرع أولاً.'); input?.focus(); return; }
            if (isLegacyDefaultBranch(name)) { alert('هذا الاسم من أسماء الفروع الافتراضية القديمة ولا يمكن إعادته كفرع افتراضي. اختر اسم الفرع الفعلي الذي تريده.'); return; }
            if (BRANCHES.some(existing => normalizeBranchLabel(existing) === normalizeBranchLabel(name))) { alert('هذا الفرع موجود بالفعل.'); return; }
            this._setBranchActionsBusy(true);
            try {
                await this.saveBranches([...BRANCHES, name]);
                if (input) input.value = '';
            } catch (error) {
                await this.loadSharedBranchConfiguration().catch(() => {});
                this._reportBranchError(error, 'تعذر إضافة الفرع. تحقق من قاعدة البيانات والمزامنة ثم أعد المحاولة.');
            } finally { this._setBranchActionsBusy(false); }
        },

        deleteBranch: async function(idx) {
            if (this._branchMutationActive) return;
            const branchName = BRANCHES[idx];
            if (!branchName) return;
            if (currentRole !== 'admin' || App.isDemoMode) { alert('حذف الفروع متاح لمدير النظام في النسخة المفعّلة فقط.'); return; }
            const ask = window.BakryDialogs?.confirm
                ? await BakryDialogs.confirm(`إخفاء فرع "${branchName}" من قائمة الفروع النشطة؟ ستظل الفواتير والسجلات التاريخية المرتبطة به محفوظة.`)
                : window.confirm(`إخفاء فرع "${branchName}"؟ ستظل السجلات التاريخية محفوظة.`);
            if (!ask) return;
            this._setBranchActionsBusy(true);
            try { await this.saveBranches(BRANCHES.filter((_, index) => index !== idx)); }
            catch (error) { await this.loadSharedBranchConfiguration().catch(() => {}); this._reportBranchError(error, 'تعذر حذف الفرع من القائمة النشطة.'); }
            finally { this._setBranchActionsBusy(false); }
        },

        saveBranchRename: async function(idx) {
            if (this._branchMutationActive) return;
            const input = document.getElementById(`branch-rename-${idx}`);
            const newName = this._cleanBranchName(input?.value);
            const oldName = BRANCHES[idx];
            if (!oldName) return;
            if (!newName) { alert('اسم الفرع لا يمكن أن يكون فارغاً.'); input?.focus(); return; }
            if (isLegacyDefaultBranch(newName)) { alert('لا يمكن استخدام اسم من أسماء الفروع الافتراضية القديمة.'); return; }
            if (BRANCHES.some((name, index) => index !== idx && normalizeBranchLabel(name) === normalizeBranchLabel(newName))) {
                alert('اسم الفرع موجود بالفعل. يرجى اختيار اسم آخر.'); return;
            }
            if (oldName === newName) return;
            this._setBranchActionsBusy(true);
            const wasCurrentLocalBranch = localStorage.getItem('motomax_local_branch') === oldName;
            try {
                await this.saveBranches(BRANCHES.map((name, index) => index === idx ? newName : name));
                if (wasCurrentLocalBranch) localStorage.setItem('motomax_local_branch', newName);
                this.populateBranchDropdowns();
            } catch (error) {
                await this.loadSharedBranchConfiguration().catch(() => {});
                this._reportBranchError(error, 'تعذر حفظ اسم الفرع الجديد.');
            } finally { this._setBranchActionsBusy(false); }
        },

        renderBranchesList: function() {
            const tbody = document.getElementById('settings-branches-list');
            if (!tbody) return;
            tbody.replaceChildren();
            BRANCHES.forEach((branch, idx) => {
                const tr = document.createElement('tr');
                const nameCell = document.createElement('td');
                const input = document.createElement('input');
                input.type = 'text'; input.id = `branch-rename-${idx}`; input.value = branch;
                input.className = 'branch-rename-input'; input.setAttribute('aria-label', `اسم الفرع ${branch}`);
                input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); this.saveBranchRename(idx); } });
                nameCell.appendChild(input);
                const actionCell = document.createElement('td'); actionCell.className = 'branch-actions-cell';
                const actions = document.createElement('div'); actions.className = 'action-buttons branch-actions';
                const save = document.createElement('button'); save.type = 'button'; save.className = 'btn btn-secondary btn-sm'; save.title = 'حفظ التعديل';
                save.innerHTML = '<i class="fa-solid fa-check text-emerald"></i> حفظ التعديل';
                save.addEventListener('click', () => this.saveBranchRename(idx));
                const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-danger btn-icon-only'; remove.title = 'إخفاء الفرع'; remove.setAttribute('aria-label', `حذف الفرع ${branch}`);
                remove.innerHTML = '<i class="fa-solid fa-trash" style="font-size:11px;"></i>';
                remove.addEventListener('click', () => this.deleteBranch(idx));
                actions.append(save, remove); actionCell.appendChild(actions); tr.append(nameCell, actionCell); tbody.appendChild(tr);
            });
            const empty = document.getElementById('settings-branches-empty');
            if (empty) empty.hidden = BRANCHES.length > 0;
        },

        populateBranchDropdowns: function() {
            const dropdowns = {
                'sale-branch-select': false, 'sale-direct-branch': false,
                'sales-log-filter-branch': true, 'unit-branch': false,
                'batch-branch': false, 'unified-branch': false,
                'transfer-target-branch': false, 'set-local-branch': false
            };
            Object.entries(dropdowns).forEach(([id, hasAll]) => {
                const el = document.getElementById(id);
                if (!el) return;
                const currentVal = el.value;
                el.innerHTML = hasAll
                    ? '<option value="all">كل الفروع</option>'
                    : `<option value="">${BRANCHES.length ? 'اختر الفرع' : 'أضف فرعاً من الإعدادات أولاً'}</option>`;
                BRANCHES.forEach(branch => {
                    const option = document.createElement('option'); option.value = branch; option.textContent = branch; el.appendChild(option);
                });
                if (currentVal && [...el.options].some(option => option.value === currentVal)) el.value = currentVal;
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
                    worker = new Worker(new URL('js/excel-export-worker.js', document.baseURI));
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
                worker.postMessage({ mode, metadata });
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
            if (typeof window.showDirectoryPicker !== 'function') {
                this._showStorageStatus('هذا المتصفح لا يوفر اختيار مجلد مباشر. استخدم تنزيل الملف ثم اختر مكانه من نافذة الحفظ.', 'error');
                return;
            }
            try {
                const selectedRoot = await window.showDirectoryPicker({ mode: 'readwrite' });
                const handle = await selectedRoot.getDirectoryHandle('معرض البكري - Bakry ERP', { create: true });
                let permission = await handle.queryPermission({ mode: 'readwrite' });
                if (permission !== 'granted') permission = await handle.requestPermission({ mode: 'readwrite' });
                if (permission !== 'granted') throw new Error('لم يمنح المتصفح إذن الكتابة داخل مجلد معرض البكري.');
                await MotoDB.saveBackupDirectoryHandle(handle);
                const status = document.getElementById('backup-directory-status');
                if (status) status.textContent = `مجلد النسخ جاهز: ${handle.name} — سيتم استخدامه على هذا الجهاز فقط.`;
                this._showStorageStatus(`تم تجهيز مجلد النسخ الاحتياطية: ${handle.name}.`, 'success');
            } catch (error) {
                if (error?.name !== 'AbortError') this._showStorageStatus(`تعذر تحديد مجلد الحفظ: ${error.message || error}`, 'error');
            }
        },
        refreshBackupDirectoryStatus: async function() {
            const status = document.getElementById('backup-directory-status');
            if (!status) return;
            if (typeof window.showDirectoryPicker !== 'function') {
                status.textContent = 'اختيار المجلد غير مدعوم هنا؛ سيتم تنزيل النسخ عبر المتصفح.';
                return;
            }
            const handle = await MotoDB.getBackupDirectoryHandle().catch(() => null);
            if (!handle) {
                status.textContent = 'لم يتم تحديد مجلد حفظ بعد.';
                return;
            }
            const permission = await handle.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt');
            status.textContent = `المجلد المحدد: ${handle.name} — ${permission === 'granted' ? 'جاهز للحفظ على هذا الجهاز' : 'قد يطلب المتصفح تجديد إذن الحفظ'}.`;
        },
        _saveBackupToChosenDirectory: async function(blob, filename, quiet = false) {
            if (typeof window.showDirectoryPicker !== 'function') return false;
            const handle = await MotoDB.getBackupDirectoryHandle().catch(() => null);
            if (!handle) return false;
            let permission = await handle.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt');
            if (permission !== 'granted') permission = await handle.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
            if (permission !== 'granted') {
                if (!quiet) this._showStorageStatus('يحتاج مجلد الحفظ إلى إذن جديد. اختر المجلد مرة أخرى من الإعدادات.', 'error');
                return false;
            }
            const fileHandle = await handle.getFileHandle(filename, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(blob);
            await writable.close();
            if (!quiet) this._showStorageStatus(`تم حفظ النسخة داخل المجلد المحدد باسم ${filename}.`, 'success');
            return true;
        },
        clearBackupDirectory: async function() {
            await MotoDB.clearBackupDirectoryHandle();
            const status = document.getElementById('backup-directory-status');
            if (status) status.textContent = 'لم يتم تحديد مجلد حفظ بعد.';
            this._showStorageStatus('تم إلغاء اختيار مجلد الحفظ على هذا الجهاز.', 'success');
        },

        /* ─────────── DATABASE EXPORT ─────────────────────────────── */
        exportDatabase: async function() {
            if (this._exportWorker) {
                alert('توجد عملية تصدير قيد التنفيذ بالفعل.');
                return;
            }
            this._exportProgressStart('تصدير نسخة احتياطية كاملة');
            try {
                const payload = await this._runExportWorker('json', {
                    branding: BRANDING,
                    branches: BRANCHES,
                    exportedBy: currentRole
                });
                const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
                const filename = `Bakry_ERP_Backup_${dateStr}.json`;
                const backupBlob = payload.blob instanceof Blob
                    ? payload.blob
                    : new Blob([payload.json || ''], { type: 'application/json;charset=utf-8' });
                if (window.pywebview?.api?.save_backup_manual) {
                    const backupText = await backupBlob.text();
                    const result = await window.pywebview.api.save_backup_manual(backupText, filename);
                    if (result?.success) {
                        alert(`✅ تم تصدير قاعدة البيانات بنجاح!\n\nالمسار: ${result.filepath}`);
                    } else if (!result?.cancelled) {
                        throw new Error(result?.error || 'تعذر حفظ النسخة الاحتياطية.');
                    }
                } else {
                    const savedInFolder = await this._saveBackupToChosenDirectory(backupBlob, filename, true).catch(() => false);
                    if (!savedInFolder) this._downloadExportFile(backupBlob, filename);
                    const totalRecords = Object.values(payload.counts || {}).reduce((sum, value) => sum + value, 0);
                    alert(`✅ تم تصدير النسخة الاحتياطية بنجاح!\n\nالإجمالي: ${totalRecords} سجل من ${Object.keys(payload.counts || {}).length} جدول.\n${savedInFolder ? 'تم حفظها في المجلد الذي اخترته.' : 'تم تنزيلها إلى مجلد التنزيلات أو نافذة الحفظ.'}`);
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

        /* ─────────── DATABASE IMPORT (SMART BATCHED NON-DESTRUCTIVE MERGE) ────── */
        importDatabase: async function() {
            const fileInput = document.getElementById('db-import-file');
            if (!fileInput || !fileInput.files.length) { alert('يرجى اختيار ملف JSON للاستيراد أولاً.'); return; }
            if (this._jsonImportActive) return;
            const file = fileInput.files[0];
            if (!/\.json$/i.test(file.name)) { alert('يجب أن يكون الملف بصيغة JSON (.json)'); return; }
            this._jsonImportActive = true;
            this._jsonImportProgressStart(file);
            const reader = new FileReader();
            reader.onprogress = event => {
                if (event.lengthComputable && event.total > 0) {
                    const percent = Math.round((event.loaded / event.total) * 24);
                    this._jsonImportProgressUpdate(percent, `تمت قراءة ${(event.loaded / 1024 / 1024).toFixed(2)} من ${(event.total / 1024 / 1024).toFixed(2)} ميجابايت من الملف.`, 'قراءة ملف النسخة الاحتياطية');
                }
            };
            reader.onload = async event => {
                try {
                    this._jsonImportProgressUpdate(26, 'اكتملت قراءة الملف. جارٍ فحص الجداول وأعداد السجلات قبل أي كتابة.', 'فحص النسخة الاحتياطية');
                    await new Promise(resolve => setTimeout(resolve, 0));
                    const parsed = JSON.parse(event.target.result);
                    const normalized = window.BakryBackupCompat?.normalize(parsed, MotoDB.stores);
                    if (!normalized?.ok) throw new Error(normalized?.error || 'صيغة النسخة الاحتياطية غير مدعومة أو لا تحتوي على جداول بيانات معروفة.');

                    const importOrder = ['suppliers','products','customers','guarantors','units','sales','installments','supplier_dues','transactions','collection_notes','defaults','traffic','notifications','audit_logs','branches'];
                    const sourceCounts = Object.fromEntries(importOrder.map(store => [store, (normalized.tables[store] || []).length]));
                    const totalRecords = Object.values(sourceCounts).reduce((sum, value) => sum + value, 0);
                    if (!totalRecords) throw new Error('النسخة الاحتياطية لا تحتوي على سجلات قابلة للاستيراد.');

                    const salesSource = normalized.tables.sales || [];
                    const customerSource = normalized.tables.customers || [];
                    const saleIdsInFile = new Set(salesSource.map(row => String(row.id ?? '')).filter(Boolean));
                    const orphanNotes = (normalized.tables.collection_notes || []).filter(note => note.saleId !== undefined && !saleIdsInFile.has(String(note.saleId))).length;
                    const missingSections = [];
                    if (!customerSource.length) missingSections.push('العملاء (0)');
                    if (!salesSource.length) missingSections.push('فواتير البيع (0)');
                    if (!normalized.tables.units?.length) missingSections.push('وحدات المخزون (0)');
                    const summaryText = importOrder.filter(store => sourceCounts[store] > 0).map(store => `${store}: ${sourceCounts[store]}`).join('، ');
                    const preflightMessage = `تم فحص الملف (${(file.size / 1024).toFixed(1)} كيلوبايت).\nالسجلات الموجودة: ${summaryText || 'لا توجد'}.` +
                        (missingSections.length ? `\n\nتنبيه: الملف نفسه لا يحتوي على ${missingSections.join('، ')}. لن يستطيع الاستيراد إنشاء بيانات غير موجودة داخل الملف.` : '') +
                        (orphanNotes ? `\nيوجد ${orphanNotes} ملاحظة تحصيل تشير إلى رقم فاتورة غير موجود داخل الملف؛ قد تكون الفاتورة موجودة بالفعل في قاعدة البيانات الحالية.` : '') +
                        `\n\nسيتم دمج السجلات المتاحة فقط، دون مسح أو استبدال أي بيانات حالية. هل تريد المتابعة؟`;
                    const approved = window.BakryDialogs?.confirm ? await BakryDialogs.confirm(preflightMessage) : window.confirm(preflightMessage);
                    if (!approved) { fileInput.value = ''; this._jsonImportProgressEnd(); return; }
                    // Pause cloud polling while the multi-table import is in progress; resume once all local batches are committed.
                    if (window.CloudSync) CloudSync.bulkImportInProgress = true;

                    const conflicts = [];
                    let addedCount = 0, skippedCount = 0, processedCount = 0;
                    const naturalKeyStores = ['customers','suppliers','products','units','sales','installments','transactions','branches'];
                    const naturalKeysByStore = new Map(naturalKeyStores.map(store => [store, new Set()]));
                    const seenIdsByStore = new Map(importOrder.map(store => [store, new Set()]));
                    const normalizeImportKey = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
                    const importNaturalKeys = (store, record) => {
                        const keys = [];
                        const add = (label, value) => { const key = normalizeImportKey(value); if (key) keys.push(`${store}:${label}:${key}`); };
                        if (store === 'customers' || store === 'suppliers') {
                            add('code', record.code);
                            if (record.nid) { let nid = record.nid; try { nid = App.Security.decrypt(record.nid) || record.nid; } catch (_) {} const digits = String(nid).replace(/[^0-9]/g, ''); if (digits.length === 14) add('national-id', digits); }
                        } else if (store === 'products') {
                            add('code', record.code); if (record.brand && record.year) add('model', `${record.brand}|${record.year}|${record.cc || ''}`);
                        } else if (store === 'units') {
                            add('chassis', record.chassis); add('motor', record.motor);
                        } else if (store === 'sales') add('invoice', record.invoiceNo);
                        else if (store === 'installments' && record.saleId !== undefined && record.installmentNumber !== undefined) add('sale-installment', `${record.saleId}|${record.installmentNumber}`);
                        else if (store === 'transactions') add('code', record.code);
                        else if (store === 'branches') {
                            if (record.configType === 'business_settings') add('settings', 'business_settings');
                            else if (record.configType === 'operating_branch') add('branch', record.name);
                        }
                        return keys;
                    };
                    const storeArabic = { customers:'العملاء', suppliers:'الموردين', products:'المنتجات', units:'وحدات المخزون', sales:'فواتير البيع', installments:'جداول الأقساط', transactions:'حركة الخزينة', guarantors:'الضامنين', supplier_dues:'مستحقات الموردين', audit_logs:'سجل العمليات', branches:'الفروع', defaults:'إخطارات المرور', traffic:'متابعة المرور', notifications:'الإشعارات', collection_notes:'ملاحظات التحصيل' };

                    this._jsonImportProgressUpdate(29, 'جارٍ قراءة قاعدة البيانات الحالية وفحص المعرفات ومفاتيح منع التكرار.', 'فحص التعارضات');
                    const existingSnapshot = await MotoDB.getSnapshot(importOrder);
                    const existingIdsByStore = new Map(importOrder.map(store => [store, new Set((existingSnapshot[store] || []).map(row => String(row.id)))]));
                    for (const store of naturalKeyStores) {
                        (existingSnapshot[store] || []).forEach(row => importNaturalKeys(store, row).forEach(key => naturalKeysByStore.get(store).add(key)));
                    }

                    const chunkSize = 240;
                    const addChunk = async (store, chunk) => {
                        if (!chunk.length) return;
                        try {
                            await MotoDB.addBatch(store, chunk);
                            addedCount += chunk.length;
                        } catch (batchError) {
                            // A rare IDB constraint conflict should not cancel the remaining valid rows.
                            if (batchError?.name !== 'ConstraintError') throw batchError;
                            for (const record of chunk) {
                                try { await MotoDB.add(store, record); addedCount++; }
                                catch (addError) {
                                    skippedCount++;
                                    conflicts.push({ store: storeArabic[store] || store, desc: String(record.code || record.invoiceNo || record.name || `سجل ${record.id ?? ''}`), reason: `تعذر حفظ السجل دون استبدال البيانات الحالية: ${String(addError?.message || addError).slice(0,120)}` });
                                }
                            }
                        }
                    };

                    for (const store of importOrder) {
                        const rows = normalized.tables[store] || [];
                        let chunk = [];
                        for (const record of rows) {
                            const idKey = record.id === undefined || record.id === null ? '' : String(record.id);
                            if (store === 'branches' && record.configType === 'operating_branch' && isLegacyDefaultBranch(record.name)) {
                                skippedCount++;
                                conflicts.push({ store: storeArabic[store] || store, desc: String(record.name || 'فرع افتراضي قديم'), reason: 'تم استبعاد اسم فرع افتراضي قديم حتى لا يعود للظهور على جهاز جديد.' });
                                processedCount++;
                                if (processedCount % 120 === 0 || processedCount === totalRecords) {
                                    const pct = 30 + Math.round((processedCount / totalRecords) * 68);
                                    this._jsonImportProgressUpdate(pct, `تم فحص ${processedCount.toLocaleString('ar-EG')} من ${totalRecords.toLocaleString('ar-EG')} سجل — أضيف ${addedCount.toLocaleString('ar-EG')} وتُخطي ${skippedCount.toLocaleString('ar-EG')}. يتم الحفظ على دفعات آمنة.`, 'فحص ودمج النسخة الاحتياطية');
                                    await new Promise(resolve => setTimeout(resolve, 0));
                                }
                                continue;
                            }
                            const naturalKeys = importNaturalKeys(store, record);
                            const duplicateNatural = naturalKeys.find(key => naturalKeysByStore.get(store)?.has(key));
                            const duplicateId = idKey && (existingIdsByStore.get(store)?.has(idKey) || seenIdsByStore.get(store)?.has(idKey));
                            if (duplicateNatural || duplicateId) {
                                skippedCount++;
                                const desc = record.invoiceNo || record.chassis || record.motor || record.code || record.name || `سجل رقم (${record.id ?? 'بدون رقم'})`;
                                conflicts.push({ store: storeArabic[store] || store, desc: String(desc), reason: duplicateNatural ? 'تم تخطي السجل لأنه يطابق هوية موجودة بالفعل.' : 'تم تخطي السجل لأن رقم السجل موجود بالفعل في قاعدة البيانات.' });
                            } else {
                                chunk.push({ ...record });
                                if (idKey) seenIdsByStore.get(store).add(idKey);
                                naturalKeys.forEach(key => naturalKeysByStore.get(store)?.add(key));
                            }
                            processedCount++;
                            if (chunk.length >= chunkSize) {
                                await addChunk(store, chunk); chunk = [];
                            }
                            if (processedCount % 120 === 0 || processedCount === totalRecords) {
                                const pct = 30 + Math.round((processedCount / totalRecords) * 68);
                                this._jsonImportProgressUpdate(pct, `تم فحص ${processedCount.toLocaleString('ar-EG')} من ${totalRecords.toLocaleString('ar-EG')} سجل — أضيف ${addedCount.toLocaleString('ar-EG')} وتُخطي ${skippedCount.toLocaleString('ar-EG')}. يتم الحفظ على دفعات آمنة.`, 'فحص ودمج النسخة الاحتياطية');
                                await new Promise(resolve => setTimeout(resolve, 0));
                            }
                        }
                        await addChunk(store, chunk);
                    }

                    const importedBranches = normalized.branches;
                    if (Array.isArray(importedBranches) && importedBranches.length) {
                        const nextBranches = [...BRANCHES];
                        importedBranches.forEach(branch => {
                            const name = typeof branch === 'string' ? this._cleanBranchName(branch) : this._cleanBranchName(branch?.name || branch?.branchName);
                            if (name && !isLegacyDefaultBranch(name) && !nextBranches.includes(name)) nextBranches.push(name);
                        });
                        await this.saveBranches(nextBranches);
                    }
                    await App.loadAllData();
                    fileInput.value = '';
                    await App.logActivity('استيراد قاعدة بيانات', `دمج نسخة ${normalized.sourceFormat} بنجاح (تم إضافة ${addedCount} سجل وتخطي ${skippedCount} تعارض)`);
                    App.saveAutoBackup();
                    const sourceCustomerCount = sourceCounts.customers || 0;
                    const sourceSalesCount = sourceCounts.sales || 0;
                    const sourceSummary = `بيانات الملف: ${sourceCustomerCount} عميل، ${sourceSalesCount} فاتورة، ${sourceCounts.suppliers || 0} مورد، ${sourceCounts.products || 0} موديل، ${sourceCounts.units || 0} قطعة مخزون.`;
                    this._jsonImportProgressUpdate(100, `اكتمل الدمج: ${addedCount.toLocaleString('ar-EG')} سجل جديد، وتم تخطي ${skippedCount.toLocaleString('ar-EG')} تعارض. ${sourceSummary}`, 'اكتمل الاستيراد بنجاح');
                    this.showConflictReport(conflicts, addedCount);
                    alert(`اكتمل الاستيراد.\n${sourceSummary}\nأُضيف ${addedCount} سجل، وتُخطي ${skippedCount} سجل مكرر أو متعارض.${missingSections.length ? `\n\nملاحظة: العملاء والفواتير غير موجودين داخل ملف النسخة المرفوع؛ راجع نسخة أقدم تحتوي عليهم إذا كنت تحتاج استعادتهما.` : ''}${orphanNotes ? `\nيوجد ${orphanNotes} ملاحظة تحصيل تشير إلى رقم فاتورة غير موجود داخل الملف؛ راجع ارتباطها بقاعدة البيانات الحالية.` : ''}`);
                    setTimeout(() => this._jsonImportProgressEnd(), 1800);
                } catch (importError) {
                    console.error('Database import failed:', importError);
                    this._jsonImportProgressUpdate(100, 'توقف الاستيراد: ' + (importError?.message || importError) + '. ربما أضيفت دفعات سابقة قبل التوقف؛ لم يتم حذف أو استبدال البيانات الحالية.', 'تعذر إكمال الاستيراد');
                    setTimeout(() => this._jsonImportProgressEnd(), 4000);
                    alert('تعذر استيراد النسخة الاحتياطية: ' + (importError?.message || importError) + '\n\nقد تكون بعض الدفعات أضيفت قبل التوقف. لم يتم حذف أو استبدال البيانات الحالية. راجع نتيجة الفحص قبل إعادة المحاولة.');
                } finally {
                    if (window.CloudSync) {
                        CloudSync.bulkImportInProgress = false;
                        if (CloudSync.isActive?.()) {
                            const shouldResume = CloudSync.needsSync;
                            CloudSync.needsSync = false;
                            if (shouldResume) CloudSync.schedule(700);
                        }
                    }
                    this._jsonImportActive = false;
                }
            };
            reader.onerror = () => {
                this._jsonImportProgressUpdate(100, 'تعذر قراءة ملف النسخة الاحتياطية من الجهاز.', 'فشل قراءة الملف');
                setTimeout(() => this._jsonImportProgressEnd(), 2500);
                this._jsonImportActive = false;
                alert('تعذر قراءة ملف النسخة الاحتياطية من الجهاز.');
            };
            reader.onabort = () => { this._jsonImportProgressEnd(); this._jsonImportActive = false; };
            reader.readAsText(file, 'UTF-8');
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
                localBranchEl.value = localStorage.getItem('motomax_local_branch') || BRANCHES[0] || '';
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
            await this.runAutomaticBackups({ silent: true });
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
                backup: { backup_local_enable: true, backup_cloud_enable: false, backup_cloud_provider: 's3', webhook_url: '', s3_endpoint: '', s3_bucket: '', s3_region: 'auto', s3_credentials_configured: false }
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
                    backup_cloud_provider: document.getElementById('settings-cloud-provider')?.value || 's3',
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
            if (CloudSync?.isActive?.() && CloudSync.user?.role === 'admin') {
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
            setValue('settings-cloud-provider', backup.backup_cloud_provider || 's3');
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
            this.onCloudProviderChange(backup.backup_cloud_provider || 's3');
            this._activeDbEngine = data.current_engine || (CloudSync?.isActive?.() ? 'postgres' : 'indexeddb');
            const runtimeStatus = document.getElementById('db-runtime-status');
            if (runtimeStatus) runtimeStatus.textContent = this._activeDbEngine === 'postgres'
                ? 'محرك التشغيل الفعلي: PostgreSQL على خادم Render. بيانات الاتصال الحالية تدار من إعدادات بيئة الخادم.'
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
            this._showStorageStatus(`${last} ${backup.s3_credentials_configured ? 'بيانات التخزين السحابي محفوظة ومشفّرة على الخادم.' : ''}`);
            this.lockSettingsIfDemo();
            return data;
        },

        saveDbAndBackupConfig: async function(event) {
            event.preventDefault();
            const config = this._storageFormData();
            if (config.backup.backup_cloud_enable && (!CloudSync?.isActive?.() || CloudSync.user?.role !== 'admin')) {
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
                if (config.backup.backup_local_enable) await this.createLocalBackupSnapshot(true);
                await this.loadStorageSettings();
                this._showStorageStatus('تم حفظ الإعدادات. PostgreSQL يظل محرك التشغيل الفعلي على الخادم، واختيارات SQLite وMySQL محفوظة للتفعيل المستقبلي.', 'success');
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

        createLocalBackupSnapshot: async function(force = false) {
            await MotoDB.ensureReady();
            const last = await MotoDB.getMeta('bakry_local_backup_last_at');
            if (!force && last && Date.now() - new Date(last).getTime() < 24 * 60 * 60 * 1000) return { skipped: true, last };
            const stores = await MotoDB.getSnapshot(MotoDB.stores);
            const outbox = await MotoDB.getOutbox();
            const snapshot = {
                format: 'bakry-erp-local-backup', format_version: 1,
                created_at: new Date().toISOString(),
                tenant: CloudSync?.tenant ? { id: CloudSync.tenant.id, slug: CloudSync.tenant.slug, name: CloudSync.tenant.name } : null,
                branding: (typeof BRANDING !== 'undefined' ? { ...BRANDING } : null),
                branches: (typeof BRANCHES !== 'undefined' && Array.isArray(BRANCHES) ? [...BRANCHES] : []),
                ui_preferences: (window.UI_PREFERENCES?.get?.() || null),
                stores, pending_cloud_operations: outbox
            };
            const id = await MotoDB.addBackupSnapshot(snapshot);
            await MotoDB.pruneBackupSnapshots(7);
            const createdAt = new Date().toISOString();
            await MotoDB.putMeta('bakry_local_backup_last_at', createdAt);
            const filename = `Bakry_ERP_Auto_${createdAt.replace(/[:.]/g, '-')}.json`;
            const backupBlob = new Blob([JSON.stringify(snapshot)], { type: 'application/json;charset=utf-8' });
            await this._saveBackupToChosenDirectory(backupBlob, filename, true).catch(error => console.warn('تعذر الحفظ في المجلد المختار:', error.message));
            return { id, created_at: createdAt, snapshot };
        },

        downloadLocalBackup: async function() {
            try {
                const result = await this.createLocalBackupSnapshot(true);
                const payload = result.snapshot || result;
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
                const filename = `Bakry_ERP_Backup_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
                const savedInFolder = await this._saveBackupToChosenDirectory(blob, filename, true).catch(() => false);
                if (!savedInFolder) this._downloadExportFile(blob, filename);
                this._showStorageStatus(savedInFolder ? `تم حفظ النسخة داخل المجلد المحدد: ${filename}.` : 'تم إنشاء وتنزيل نسخة محلية قابلة للاحتفاظ بها خارج المتصفح.', 'success');
            } catch (error) { this._showStorageStatus(`تعذر إنشاء النسخة المحلية: ${error.message}`, 'error'); }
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
                if (config.backup?.backup_local_enable !== false) await this.createLocalBackupSnapshot(false);
                const backup = config.backup || {};
                const provider = String(backup.backup_cloud_provider || 's3');
                const s3Ready = provider === 's3'
                    && Boolean(backup.s3_endpoint && backup.s3_bucket && backup.s3_credentials_configured === true);
                const webhookReady = provider === 'webhook'
                    && backup.webhook_url_configured === true;
                // Cloud storage is strictly opt-in. No R2/S3/Webhook request is made
                // until the user enables cloud backups and saves a complete destination.
                if (backup.backup_cloud_enable === true && (s3Ready || webhookReady)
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
                const current = activeEngine === 'postgres' ? 'PostgreSQL على خادم Render' : 'IndexedDB داخل المتصفح';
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
            
            if (provider === 'webhook') {
                if (webhookField) webhookField.classList.remove('hidden');
                if (s3Fields) s3Fields.classList.add('hidden');
            } else {
                if (webhookField) webhookField.classList.add('hidden');
                if (s3Fields) s3Fields.classList.remove('hidden');
            }
        },

        /* ─────────── BACKUP BEFORE EXIT ───────────────────────────────── */
        shutdownApp: async function() {
            if (!await BakryDialogs.confirm('سيتم إنشاء نسخة محلية ومحاولة رفع نسخة سحابية إذا كانت مفعّلة. لن يتم إيقاف خادم Render أو حذف أي بيانات. هل تريد المتابعة؟')) return;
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
