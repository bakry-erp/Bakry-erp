/* Application lifecycle coordinator. Loaded after all feature modules. */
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
