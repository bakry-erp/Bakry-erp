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

// ── Branches are user-defined. Retire legacy demo defaults without touching historical sales.
const LEGACY_DEFAULT_BRANCHES = new Set(['فرع طنطا (الرئيسي)', 'فرع القاهرة', 'فرع الجيزة', 'فرع الحفرية']);
let BRANCHES = (() => {
    const saved = localStorage.getItem('motomax_branches');
    if (!saved) return [];
    try {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed)
            ? [...new Set(parsed.map(value => String(value || '').trim()).filter(value => value && !LEGACY_DEFAULT_BRANCHES.has(value)))]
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
