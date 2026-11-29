/* Bakry-branded dialogs: replaces browser-native alerts/confirmations. */
(function installBakryDialogs() {
    const queue = [];
    let active = false;

    function showNext() {
        if (active || !queue.length) return;
        if (!document.body) {
            document.addEventListener('DOMContentLoaded', showNext, { once: true });
            return;
        }
        active = true;
        const request = queue.shift();
        const overlay = document.createElement('div');
        overlay.className = 'bakry-dialog-overlay';
        overlay.setAttribute('dir', 'rtl');
        overlay.innerHTML = `
            <section class="bakry-dialog-panel" role="alertdialog" aria-modal="true" aria-labelledby="bakry-dialog-title" aria-describedby="bakry-dialog-message">
                <header class="bakry-dialog-header">
                    <span class="bakry-dialog-mark" aria-hidden="true"><i class="fa-solid fa-motorcycle"></i></span>
                    <div class="bakry-dialog-brand-wrap">
                        <strong id="bakry-dialog-title">معرض البكري</strong>
                        <small>تنبيه النظام</small>
                    </div>
                </header>
                <div class="bakry-dialog-message" id="bakry-dialog-message"></div>
                <footer class="bakry-dialog-actions"></footer>
            </section>`;
        const message = overlay.querySelector('.bakry-dialog-message');
        message.textContent = String(request.message ?? '');
        const actions = overlay.querySelector('.bakry-dialog-actions');

        const finish = (value) => {
            document.removeEventListener('keydown', onKeyDown, true);
            overlay.remove();
            active = false;
            request.resolve(value);
            showNext();
        };
        let passwordInput = null;
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                finish(request.kind === 'confirm' ? false : (request.kind === 'password' ? null : true));
            } else if (event.key === 'Enter' && request.kind === 'alert') {
                event.preventDefault();
                finish(true);
            } else if (event.key === 'Enter' && request.kind === 'password') {
                event.preventDefault();
                finish(passwordInput?.value ?? '');
            }
        };

        if (request.kind === 'confirm') {
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'bakry-dialog-btn bakry-dialog-btn-secondary';
            cancel.textContent = 'إلغاء';
            cancel.addEventListener('click', () => finish(false));
            const accept = document.createElement('button');
            accept.type = 'button';
            accept.className = 'bakry-dialog-btn bakry-dialog-btn-primary';
            accept.textContent = 'تأكيد';
            accept.addEventListener('click', () => finish(true));
            actions.append(cancel, accept);
            requestAnimationFrame(() => accept.focus());
        } else if (request.kind === 'password') {
            passwordInput = document.createElement('input');
            passwordInput.type = 'password';
            passwordInput.autocomplete = 'current-password';
            passwordInput.className = 'form-control';
            passwordInput.dir = 'ltr';
            passwordInput.style.cssText = 'width:100%;margin-top:12px;padding:12px;border:1px solid var(--border-color,#cbd5e1);border-radius:10px;background:var(--bg-input,#fff);color:var(--text-primary,#111827);';
            passwordInput.setAttribute('aria-label', 'كلمة المرور');
            message.appendChild(passwordInput);
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'bakry-dialog-btn bakry-dialog-btn-secondary';
            cancel.textContent = 'إلغاء';
            cancel.addEventListener('click', () => finish(null));
            const accept = document.createElement('button');
            accept.type = 'button';
            accept.className = 'bakry-dialog-btn bakry-dialog-btn-primary';
            accept.textContent = 'تأكيد';
            accept.addEventListener('click', () => finish(passwordInput.value));
            actions.append(cancel, accept);
            requestAnimationFrame(() => passwordInput.focus());
        } else {
            const ok = document.createElement('button');
            ok.type = 'button';
            ok.className = 'bakry-dialog-btn bakry-dialog-btn-primary';
            ok.textContent = 'حسنًا';
            ok.addEventListener('click', () => finish(true));
            actions.append(ok);
            requestAnimationFrame(() => ok.focus());
        }
        document.addEventListener('keydown', onKeyDown, true);
        document.body.appendChild(overlay);
    }

    function enqueue(kind, message) {
        return new Promise(resolve => {
            queue.push({ kind, message, resolve });
            showNext();
        });
    }

    window.BakryDialogs = {
        alert(message) { enqueue('alert', message); },
        confirm(message) { return enqueue('confirm', message).then(Boolean); },
        password(message) { return enqueue('password', message); }
    };
    window.alert = function(message) { window.BakryDialogs.alert(message); };
})();

/* Date controls use a visible DD/MM/YYYY text field while exposing ISO values
   through .value to the existing business logic and database. */
(function installBakryDateFields() {
    const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
    const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
    const digitMap = value => String(value || '').replace(/[٠-٩۰-۹]/g, ch => {
        const a = arabicDigits.indexOf(ch);
        return String(a >= 0 ? a : persianDigits.indexOf(ch));
    });
    const pad2 = n => String(n).padStart(2, '0');
    const parseDate = rawValue => {
        const raw = digitMap(rawValue).trim();
        if (!raw) return '';
        let day, month, year;
        const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (iso) { year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]); }
        else {
            const dmy = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
            if (dmy) { day = Number(dmy[1]); month = Number(dmy[2]); year = Number(dmy[3]); }
            else {
                const digits = raw.replace(/\D/g, '');
                if (digits.length !== 8) return '';
                day = Number(digits.slice(0, 2)); month = Number(digits.slice(2, 4)); year = Number(digits.slice(4));
            }
        }
        if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return '';
        const check = new Date(year, month - 1, day);
        if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) return '';
        return `${year}-${pad2(month)}-${pad2(day)}`;
    };
    const toDmy = iso => {
        const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
    };

    function install(input) {
        if (!input || input.dataset.bakryDateReady === '1') return;
        const initialValue = nativeValue.get.call(input) || '';
        const initialIso = parseDate(initialValue);
        input.type = 'text';
        input.classList.add('bakry-date-control');
        input.setAttribute('inputmode', 'numeric');
        input.setAttribute('maxlength', '10');
        input.setAttribute('placeholder', 'يوم/شهر/سنة');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('dir', 'ltr');
        input.setAttribute('lang', 'en-GB');
        input.setAttribute('pattern', '\\d{1,2}/\\d{1,2}/\\d{4}');
        input.dataset.bakryDateReady = '1';

        const wrapper = document.createElement('div');
        wrapper.className = 'bakry-date-field';
        input.parentNode.insertBefore(wrapper, input);
        wrapper.appendChild(input);

        const picker = document.createElement('input');
        picker.type = 'date';
        picker.className = 'bakry-date-native-picker';
        picker.tabIndex = -1;
        picker.setAttribute('aria-hidden', 'true');
        picker.lang = 'en-GB';
        wrapper.appendChild(picker);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'bakry-date-picker-button';
        button.setAttribute('aria-label', 'اختيار التاريخ من التقويم');
        button.title = 'اختيار التاريخ من التقويم';
        button.innerHTML = '<i class="fa-regular fa-calendar"></i>';
        wrapper.appendChild(button);

        let isoValue = initialIso;
        const setDisplay = value => nativeValue.set.call(input, toDmy(value));
        Object.defineProperty(input, 'value', {
            configurable: true,
            enumerable: false,
            get() { return isoValue; },
            set(value) {
                isoValue = parseDate(value);
                setDisplay(isoValue);
                input.setCustomValidity(value && !isoValue ? 'أدخل التاريخ بالترتيب يوم/شهر/سنة.' : '');
                picker.value = isoValue;
            }
        });
        input.value = initialIso;

        input.addEventListener('input', () => {
            const raw = nativeValue.get.call(input);
            const western = digitMap(raw);
            if (/^\d+$/.test(western) && western.length > 2) {
                const digits = western.slice(0, 8);
                const formatted = digits.length <= 4
                    ? `${digits.slice(0, 2)}/${digits.slice(2)}`
                    : `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
                if (formatted !== raw) nativeValue.set.call(input, formatted);
            } else if (western !== raw) {
                nativeValue.set.call(input, western);
            }
            const displayed = nativeValue.get.call(input);
            isoValue = parseDate(displayed);
            input.setCustomValidity(displayed && !isoValue ? 'أدخل التاريخ بالترتيب يوم/شهر/سنة.' : '');
            picker.value = isoValue;
        });

        button.addEventListener('click', () => {
            picker.value = isoValue || '';
            try {
                if (typeof picker.showPicker === 'function') picker.showPicker();
                else picker.click();
            } catch (error) { picker.click(); }
        });
        picker.addEventListener('change', () => {
            isoValue = picker.value || '';
            setDisplay(isoValue);
            input.setCustomValidity('');
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    function installAll() {
        document.querySelectorAll('input[type="date"]').forEach(install);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installAll, { once: true });
    else installAll();
    window.BakryDateFields = { installAll, parseDate, toDmy };
})();

window.onerror = function(message, source, lineno, colno, error) {
    const errorDetail = `حدث خطأ في النظام:\n\nالرسالة: ${message}\nالملف: ${source}\nالسطر: ${lineno}\nالعامود: ${colno}\nالخطأ: ${error ? error.stack : ''}`;
    alert(errorDetail);
    console.error(errorDetail);
    return false;
};

/* ==========================================================================
   MotoMax Application Core v3.0 - Business Logic & UI Coordinator
   ========================================================================== */

// Global State
let currentRole = 'admin'; // admin, sales, accounting, viewer
let allProducts = [];
let allSuppliers = [];
let allCustomers = [];
let allUnits = [];
let syncIntervalId = null;

// ── Password Config (loaded from localStorage on boot)
const PWD_CONFIG = (() => {
    const defaultPwds = { admin: '123456', sales: '123456', accounting: '123456', viewer: '123456' };
    const saved = localStorage.getItem('motomax_passwords');
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            return {
                admin: parsed.admin || '123456',
                sales: parsed.sales || '123456',
                accounting: parsed.accounting || '123456',
                viewer: parsed.viewer || '123456'
            };
        } catch(e) {}
    }
    return defaultPwds;
})();

// ── User-defined branches only. Legacy sample branches are retired on every device.
function normalizeBranchLabel(value) {
    return String(value || '')
        .normalize('NFKC')
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/[\u0640]/g, '')
        .replace(/[ـ()（）]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLocaleLowerCase('ar-EG');
}
const LEGACY_DEFAULT_BRANCHES = new Set([
    'فرع طنطا (الرئيسي)', 'فرع طنطا الرئيسي', 'طنطا', 'طنطا الرئيسي',
    'فرع القاهرة', 'القاهرة', 'فرع الجيزة', 'فرع الجيزه', 'الجيزة', 'الجيزه',
    'فرع الحفرية', 'الحفرية'
].map(normalizeBranchLabel));
function isLegacyDefaultBranch(value) {
    return LEGACY_DEFAULT_BRANCHES.has(normalizeBranchLabel(value));
}
let BRANCHES = (() => {
    const saved = localStorage.getItem('motomax_branches');
    if (!saved) return [];
    try {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed)
            ? [...new Set(parsed.map(value => String(value || '').trim()).filter(value => value && !isLegacyDefaultBranch(value)))]
            : [];
    } catch(e) { return []; }
})();

// ── Business branding is shared; visual preferences are stored per browser/PWA surface.
const UI_PREFERENCES = window.BakryUIPreferences || {
    surface: 'browser',
    get: () => ({ theme: 'light', layout: 'auto' }),
    setTheme: () => {},
    setLayout: () => {}
};
const BRANDING = (() => {
    const saved = localStorage.getItem('motomax_branding');
    const prefs = UI_PREFERENCES.get();
    if (saved) {
        try { const cfg = JSON.parse(saved); cfg.logo = ''; cfg.theme = prefs.theme; return cfg; } catch(e) {}
    }
    return { name: 'Moto_ERP', logo: '', address: '', phone: '', theme: prefs.theme || 'light' };
})();

// Main Initialization
window.addEventListener('DOMContentLoaded', async () => {
    document.documentElement.classList.add('bakry-booting');
    try {
        document.addEventListener('wheel', function(e) {
            if (document.activeElement && document.activeElement.type === 'number') document.activeElement.blur();
        });
        // Multiple tabs/devices are supported. Data isolation is tenant-scoped by the server, not a tab lock.
        App.isDemoMode = false;
        App.Settings.applyTheme(BRANDING.theme || 'light', false);
        App.Settings.applyBrandingToUI();
        let startupDbTimer;
        await Promise.race([
            MotoDB.ensureReady(),
            new Promise((_, reject) => {
                startupDbTimer = setTimeout(() => reject(new Error('تأخر فتح قاعدة البيانات المحلية. أغلق تبويبات Bakry ERP القديمة ثم أعد المحاولة؛ لم يتم حذف أي بيانات.')), 18000);
            })
        ]).finally(() => clearTimeout(startupDbTimer));
        const pendingLocalChanges = await MotoDB.getOutbox().catch(() => []);
        window.__bakryPendingCount = pendingLocalChanges.length;
        document.addEventListener('keydown', function(e) {
            if (e.key === 'F2') {
                e.preventDefault();
                const modal = document.getElementById('installment-calculator-modal');
                if (modal && !modal.classList.contains('hidden')) App.Calculator.closeModal();
                else App.Calculator.openModal();
            }
        });
        App.initNavigation();
        App.updateCurrentDate();
        App.Settings.populateBranchDropdowns();
        await App.Auth.init();
    } catch (error) {
        console.error('Bakry startup failed:', error);
        const loginOverlay = document.getElementById('login-overlay');
        const hint = document.getElementById('login-hint');
        document.documentElement.classList.remove('bakry-auth-pending');
        document.documentElement.removeAttribute('data-auth-restore');
        if (loginOverlay) loginOverlay.style.display = 'flex';
        if (hint) { hint.style.display='block'; hint.textContent='تعذر بدء النظام: '+(error.message||error); }
    } finally {
        document.documentElement.classList.remove('bakry-booting');
        document.documentElement.classList.add('bakry-booted');
        if (document.documentElement.classList.contains('bakry-auth-pending') && !document.documentElement.classList.contains('bakry-authenticated')) {
            document.documentElement.classList.remove('bakry-auth-pending');
            document.documentElement.removeAttribute('data-auth-restore');
            const overlay = document.getElementById('login-overlay');
            if (overlay) overlay.style.display = 'flex';
        }
    }
});

const parseLocalDateISO = (value) => {
    if (!value) return null;
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()); }
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

const getLocalDateISO = (date = new Date()) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const App = {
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
    },

initNavigation: function() {
        const menuItems = document.querySelectorAll('.menu-item');
        menuItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const tabId = item.getAttribute('data-tab');
                if (!tabId || !document.getElementById(`${tabId}-page`)) return;
                this.switchTab(tabId);
                menuItems.forEach(i => i.classList.remove('active'));
                item.classList.add('active');
                document.querySelector('.sidebar')?.classList.remove('open');
                document.body.classList.remove('sidebar-open');
            });
        });
    },

_tabSwitchSequence: 0,

_dataLoadSequence: 0,

switchTab: async function(tabId) {
        const roleAllowed = {
            admin: ['dashboard', 'customers', 'guarantors', 'suppliers', 'products', 'sales', 'installments', 'traffic', 'calculator', 'accounting', 'reports', 'settings', 'audit', 'defaults'],
            sales: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'calculator', 'defaults'],
            accounting: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'calculator', 'accounting', 'defaults'],
            viewer: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'calculator', 'accounting', 'reports', 'defaults']
        };

        const allowedList = roleAllowed[currentRole] || roleAllowed['viewer'];
        if (!allowedList.includes(tabId)) {
            tabId = 'dashboard';
        }

        const switchSequence = ++this._tabSwitchSequence;

        // Keep the URL in sync with the visible page so refresh/back navigation restores the correct section.
        if (location.hash !== `#${tabId}`) history.replaceState(null, '', `#${tabId}`);
        try { localStorage.setItem('bakry_last_route', tabId); } catch (e) {}
        document.querySelectorAll('.menu-item').forEach(item => item.classList.toggle('active', item.dataset.tab === tabId));

        const appWrapper = document.getElementById('app-wrapper');
        appWrapper?.classList.add('is-navigating');
        // Set the destination active while the content layer is visually covered; render only after one fresh snapshot.
        const pages = document.querySelectorAll('.page');
        pages.forEach(page => page.classList.remove('active'));
        const activePage = document.getElementById(`${tabId}-page`);
        if (activePage) activePage.classList.add('active');
        try {
            await this.loadAllData();
            if (switchSequence !== this._tabSwitchSequence) return;
            switch(tabId) {
            case 'calculator':
                if (App.Calculator && typeof App.Calculator.pageCalc === 'function') {
                    App.Calculator.pageCalc();
                }
                break;
            case 'dashboard':
                await this.Dashboard.render();
                break;
            case 'customers':
                await this.Customers.render();
                break;
            case 'guarantors':
                await this.Guarantors.render();
                break;
            case 'suppliers':
                await this.Suppliers.render();
                break;
            case 'products':
                await this.Products.render();
                break;
            case 'sales':
                await this.Sales.render();
                break;
            case 'installments':
                await this.Installments.render();
                break;
            case 'traffic':
                await this.Traffic.render();
                break;
            case 'accounting':
                await this.Accounting.render();
                break;
            case 'reports':
                await this.Reports.render();
                break;
            case 'defaults':
                await this.Defaults.render();
                break;
            case 'settings':
                await this.Settings.render();
                break;
            case 'audit':
                await this.Audit.render();
                break;
            }
            if (switchSequence !== this._tabSwitchSequence) return;
            this.applyPermissions();
        } finally {
            if (switchSequence === this._tabSwitchSequence) appWrapper?.classList.remove('is-navigating');
        }
    },

switchUserRole: function(role, preserveRoute = false) {
        currentRole = role;
        // Update header role display
        const roleNames = {
            admin: 'مدير النظام (Admin)',
            sales: 'موظف مبيعات (Sales)',
            accounting: 'موظف حسابات (Accounting)',
            viewer: 'موظف إداري (Viewer)'
        };
        const roleEl = document.getElementById('current-role-display');
        if (roleEl) roleEl.textContent = roleNames[role] || role;
        
        // Update the dropdown too
        const selectEl = document.getElementById('role-select');
        if (selectEl) selectEl.value = role;
        
        // A manual role change goes to the dashboard; startup can preserve the current route.
        if (!preserveRoute) this.switchTab('dashboard');
    },

updateCurrentDate: function() {
        const today = new Date();
        const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        document.getElementById('current-date').innerHTML = `<i class="fa-regular fa-calendar-days"></i> ` + today.toLocaleDateString('ar-EG', options);
    },

loadAllData: async function() {
        const loadSequence = ++this._dataLoadSequence;
        if (!this.Settings._backupDirectoryStatusLoaded) {
            this.Settings._backupDirectoryStatusLoaded = true;
            this.Settings.refreshBackupDirectoryStatus().catch(error => console.warn('تعذر قراءة حالة مجلد النسخ:', error.message));
        }
        await this.Settings.loadSharedBranchConfiguration();
        const dataSnapshot = await MotoDB.getSnapshot(['products', 'suppliers', 'customers', 'units', 'installments', 'sales']);
        if (loadSequence !== this._dataLoadSequence) return { overdueCount: 0, overdueSum: 0, stale: true };
        allProducts = dataSnapshot.products;
        allSuppliers = dataSnapshot.suppliers;
        const rawCustomers = dataSnapshot.customers;
        allCustomers = rawCustomers.map(c => ({
            ...c,
            phone: this.Security.decrypt(c.phone),
            nid: this.Security.decrypt(c.nid)
        }));
        const rawUnits = dataSnapshot.units;
        let needsDbMigration = false;
        const healedUnits = rawUnits.map(u => {
            if (u.status === 'غير متاح') {
                u.status = 'متاح';
                needsDbMigration = true;
            }
            return u;
        });
        if (needsDbMigration) {
            try {
                await MotoDB.updateBatch('units', healedUnits);
            } catch (e) {
                console.error("Failed to migrate units status:", e);
            }
        }

        const savedLocalBranch = localStorage.getItem('motomax_local_branch') || '';
        const localBranch = BRANCHES.includes(savedLocalBranch) ? savedLocalBranch : (BRANCHES[0] || '');
        if (savedLocalBranch && !BRANCHES.includes(savedLocalBranch)) localStorage.removeItem('motomax_local_branch');
        allUnits = healedUnits.map(u => {
            if (localBranch && u.branch && u.branch !== localBranch && u.status === 'متاح') {
                return { ...u, status: 'غير متاح' };
            }
            return u;
        });
        
        // Check overdue installments for count (in-memory update to avoid heavy disk I/O at startup)
        const installments = dataSnapshot.installments;
        const todayStr = getLocalDateISO();
        
        let overdueCount = 0;
        let overdueSum = 0;
        
        installments.forEach(inst => {
            if (inst.status === 'overdue' || (inst.status === 'pending' && inst.dueDate < todayStr)) {
                overdueCount++;
                overdueSum += inst.amount;
                // Mark overdue in-memory for the UI rendering
                if (inst.status === 'pending') {
                    inst.status = 'overdue';
                }
            }
        });
        
        // Check traffic letters overdue count for sidebar badge
        try {
            const sales = dataSnapshot.sales;
            let criticalTrafficCount = 0;
            sales.forEach(s => {
                if (s.traffic_letter_status !== 'received' && s.saleDate) {
                    const bDays = App.Traffic && typeof App.Traffic.calculateBusinessDays === 'function' ? App.Traffic.calculateBusinessDays(s.saleDate, todayStr) : 0;
                    if (bDays >= 12) criticalTrafficCount++;
                }
            });
            const sbTrafficBadge = document.getElementById('sidebar-traffic-badge');
            if (sbTrafficBadge) {
                if (criticalTrafficCount > 0) {
                    sbTrafficBadge.textContent = criticalTrafficCount;
                    sbTrafficBadge.style.display = 'inline-block';
                } else {
                    sbTrafficBadge.style.display = 'none';
                }
            }
        } catch (tErr) {
            console.warn("Traffic badge check warning:", tErr);
        }

        document.getElementById('overdue-alerts-count').textContent = overdueCount;
        return { overdueCount, overdueSum };
    },

applyPermissions: function() {
        const roleAllowed = {
            admin: ['dashboard', 'customers', 'guarantors', 'suppliers', 'products', 'sales', 'installments', 'traffic', 'accounting', 'reports', 'settings', 'audit', 'defaults'],
            sales: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'defaults'],
            accounting: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'accounting', 'defaults'],
            viewer: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'accounting', 'reports', 'defaults']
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
    },

handleGlobalSearch: async function(e) {
        if (e.key === 'Enter') {
            const query = e.target.value.trim().toLowerCase();
            if (!query) return;
            
            const cust = allCustomers.find(c => c.name.toLowerCase().includes(query) || c.phone.includes(query) || c.nid.includes(query) || c.code.toLowerCase().includes(query));
            const sup = allSuppliers.find(s => s.name.toLowerCase().includes(query) || s.phone.includes(query) || s.code.toLowerCase().includes(query));
            const unit = allUnits.find(u => u.chassis.toLowerCase().includes(query) || u.motor.toLowerCase().includes(query));
            
            if (cust) {
                this.switchTab('customers');
                document.getElementById('cust-search-term').value = cust.name;
                this.Customers.search();
            } else if (sup) {
                this.switchTab('suppliers');
                document.getElementById('sup-search-term').value = sup.name;
                this.Suppliers.search();
            } else if (unit) {
                this.switchTab('products');
                this.Products.switchSubTab('units');
                document.getElementById('unit-search-term').value = unit.chassis;
                this.Products.searchUnits();
            } else {
                alert("لم يتم العثور على أي نتائج مطابقة في العملاء أو الموردين أو الشاسيهات.");
            }
        }
    },

showNotifications: async function() {
        const snapshot = await MotoDB.getSnapshot(['installments', 'customers']);
        const installments = snapshot.installments;
        const customersById = new Map(snapshot.customers.map(c => [Number(c.id), c]));
        const today = new Date();
        const todayStr = getLocalDateISO(today);
        const in7Days = new Date();
        in7Days.setDate(today.getDate() + 7);
        const in7DaysStr = getLocalDateISO(in7Days);

        const overdues = installments.filter(i => i.status === 'overdue' || (i.status === 'pending' && i.dueDate < todayStr));
        const dueSoon = installments.filter(i => i.status === 'pending' && i.dueDate >= todayStr && i.dueDate <= in7DaysStr);

        overdues.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '') || (a.installmentNumber || 0) - (b.installmentNumber || 0));
        dueSoon.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '') || (a.installmentNumber || 0) - (b.installmentNumber || 0));

        let overduesHtml = '';
        if (overdues.length === 0) {
            overduesHtml = '<p class="text-emerald font-bold mb-4"><i class="fa-solid fa-circle-check"></i> لا يوجد عملاء متأخرين عن السداد حالياً.</p>';
        } else {
            overduesHtml = `
                <table class="data-table small-table red-borders mb-4" style="font-size:12px;">
                    <thead>
                        <tr>
                            <th>العميل</th>
                            <th>الموبايل</th>
                            <th>القسط</th>
                            <th>المبلغ</th>
                            <th>تاريخ الاستحقاق</th>
                        </tr>
                    </thead>
                    <tbody>
            `;
            for (let inst of overdues) {
                const cust = customersById.get(Number(inst.customerId));
                const custName = cust ? cust.name : 'عميل مجهول';
                const custPhone = cust ? App.Security.decrypt(cust.phone) : '-';
                overduesHtml += `
                    <tr>
                        <td><strong>${custName}</strong></td>
                        <td class="font-bold text-cyan">${custPhone}</td>
                        <td>قسط ${inst.installmentNumber}</td>
                        <td class="text-crimson font-bold">${inst.amount.toLocaleString('ar-EG')} ج.م</td>
                        <td><span class="badge-status danger">${inst.dueDate}</span></td>
                    </tr>
                `;
            }
            overduesHtml += '</tbody></table>';
        }

        let dueSoonHtml = '';
        if (dueSoon.length === 0) {
            dueSoonHtml = '<p class="text-muted text-xs mb-4">لا يوجد أقساط تستحق اليوم أو خلال الـ 7 أيام القادمة.</p>';
        } else {
            dueSoonHtml = `
                <table class="data-table small-table mb-4" style="font-size:12px;">
                    <thead>
                        <tr>
                            <th>العميل</th>
                            <th>الموبايل</th>
                            <th>القسط</th>
                            <th>المبلغ</th>
                            <th>تاريخ الاستحقاق</th>
                        </tr>
                    </thead>
                    <tbody>
            `;
            for (let inst of dueSoon) {
                const cust = customersById.get(Number(inst.customerId));
                const custName = cust ? cust.name : 'عميل مجهول';
                const custPhone = cust ? App.Security.decrypt(cust.phone) : '-';
                dueSoonHtml += `
                    <tr>
                        <td><strong>${custName}</strong></td>
                        <td class="font-bold text-cyan">${custPhone}</td>
                        <td>قسط ${inst.installmentNumber}</td>
                        <td class="text-orange font-bold">${inst.amount.toLocaleString('ar-EG')} ج.م</td>
                        <td><span class="badge-status warning">${inst.dueDate}</span></td>
                    </tr>
                `;
            }
            dueSoonHtml += '</tbody></table>';
        }

        const html = `
            <div class="details-summary-header">
                <h2>🔔 تنبيهات ومتابعة الأقساط العاجلة والمستحقة</h2>
                <p class="text-muted text-xs">قائمة بمتابعة العملاء المتأخرين والأقساط التي تقترب من موعد السداد.</p>
            </div>
            
            <div class="details-section-title"><i class="fa-solid fa-triangle-exclamation text-crimson"></i> 1. أقساط متأخرة ومستحقة الدفع (تحصيل فوري)</div>
            ${overduesHtml}

            <div class="details-section-title"><i class="fa-solid fa-bell text-cyan"></i> 2. أقساط تستحق اليوم وقريباً (خلال 7 أيام)</div>
            ${dueSoonHtml}
        `;

        App.openDetailsViewer("تنبيهات ومتابعة تحصيل الأقساط", html);
    },

showOverdueInstallmentsTab: function() {
        this.switchTab('installments');
        this.Installments.switchSubTab('overdues');
    },

openDetailsViewer: function(title, contentHtml) {
        document.getElementById('viewer-modal-title').textContent = title;
        document.getElementById('viewer-modal-body').innerHTML = contentHtml;
        document.getElementById('details-viewer-modal').classList.remove('hidden');
    },

closeDetailsViewer: function() {
        document.getElementById('details-viewer-modal').classList.add('hidden');
    },

closeReceipt: function() {
        document.getElementById('receipt-print-modal').classList.add('hidden');
        const printStyle = document.getElementById('receipt-page-style');
        if (printStyle) printStyle.remove();
    },

printReceiptModal: function() {
        window.print();
    }
};;
