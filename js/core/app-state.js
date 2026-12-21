/* Shared application state and immutable configuration. Keep business behavior in feature modules. */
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

// ── Branches and business identity are hydrated only after the authenticated
// local tenant partition is selected. Do not read another tenant's legacy
// unscoped browser keys during application boot.
const LEGACY_DEFAULT_BRANCHES = new Set(['فرع طنطا (الرئيسي)', 'فرع القاهرة', 'فرع الجيزة', 'فرع الحفرية']);
let BRANCHES = [];

// Visual preferences remain per browser/PWA surface; business identity is
// stored in the active tenant's IndexedDB branch directory and in Neon.
const UI_PREFERENCES = window.BakryUIPreferences || {
    surface: 'browser',
    get: () => ({ theme: 'light', layout: 'auto' }),
    setTheme: () => {},
    setLayout: () => {}
};

window.BakryTenantDefaults = Object.freeze({
    mainBranchName: 'الفرع الرئيسي',
    branding(tenant = null) {
        const tenantName = String(tenant?.name || tenant?.display_name || '').trim();
        return {
            name: tenantName || 'معرض جديد',
            logo: '',
            address: '',
            phone: '',
            invoiceFooter: 'شكراً لتعاملكم معنا',
            receiptFooter: 'إيصال تحصيل',
            theme: UI_PREFERENCES.get().theme || 'light'
        };
    }
});

const BRANDING = window.BakryTenantDefaults.branding(window.CloudSync?.tenant || null);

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
