/* Application lifecycle coordinator. Loaded after all feature modules. */
// Main Initialization
window.addEventListener('DOMContentLoaded', async () => {
    document.documentElement.classList.add('bakry-booting');
    const retryButton = document.getElementById('login-retry-local-db');
    if (retryButton && !retryButton.dataset.bound) {
        retryButton.dataset.bound = '1';
        retryButton.addEventListener('click', async () => {
            retryButton.disabled = true;
            retryButton.textContent = 'جارٍ إعادة الاتصال بمحرك SQLite…';
            const hint = document.getElementById('login-hint');
            try {
                await MotoDB.ensureReady();
                retryButton.textContent = 'تم الاتصال؛ جارٍ إعادة تشغيل البرنامج…';
                if (hint) hint.style.display = 'none';
                location.reload();
            } catch (error) {
                if (hint) { hint.style.display = 'block'; hint.textContent = 'لم يكتمل الاتصال بقاعدة SQLite: ' + (error?.message || error); }
                retryButton.disabled = false;
                retryButton.textContent = 'إعادة محاولة فتح قاعدة البيانات';
            }
        });
    }
    try {
        document.addEventListener('wheel', function(e) {
            if (document.activeElement && document.activeElement.type === 'number') document.activeElement.blur();
        });
        // Multiple tabs/devices are supported. Data isolation is tenant-scoped by the server, not a tab lock.
        App.isDemoMode = false;
        App.Settings.applyTheme(BRANDING.theme || 'light', false);
        App.Settings.applyBrandingToUI();
        // The SQLite bridge has its own bounded owner-discovery, Worker and
        // database-open timeouts. Do not race it against an 18-second page timer:
        // throttled Android tabs and slow first-load devices can complete normally
        // after that threshold, so the old timer showed a false startup failure.
        try {
            await MotoDB.ensureReady();
        } catch (firstError) {
            const transientOwnerErrors = new Set(['OwnerUnavailableError', 'OwnerTimeoutError', 'OwnerLostError', 'TimeoutError', 'AbortError']);
            if (!transientOwnerErrors.has(String(firstError?.name || ''))) throw firstError;
            // One bounded retry covers a tab handoff race without silently switching
            // engines, opening a second database, or changing any stored data.
            await new Promise(resolve => setTimeout(resolve, 450));
            await MotoDB.ensureReady();
        }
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
        if (hint) { hint.style.display='block'; hint.textContent='تعذر بدء النظام مؤقتًا: '+(error.message||error)+' لم يتم إنهاء جلسة الدخول أو حذف البيانات أو تغيير الاشتراك.'; }
        const retryButton = document.getElementById('login-retry-local-db');
        if (retryButton) {
            retryButton.hidden = false;
            retryButton.disabled = false;
            retryButton.textContent = 'إعادة محاولة فتح قاعدة البيانات';
        }
    } finally {
        document.documentElement.classList.remove('bakry-booting');
        document.documentElement.classList.add('bakry-booted');
        // Request durable origin storage only after the UI is booted. This is
        // best-effort and never blocks login, SQLite, navigation or offline use.
        setTimeout(() => {
            try { void window.BakryLocalPreferences?.requestPersistentStorage?.(); } catch (_) {}
        }, 2500);
        try { window.dispatchEvent(new CustomEvent('bakry:app-booted', { detail: { localReady: Boolean(MotoDB?.dbName) } })); } catch (_) {}
        if (document.documentElement.classList.contains('bakry-auth-pending') && !document.documentElement.classList.contains('bakry-authenticated')) {
            document.documentElement.classList.remove('bakry-auth-pending');
            document.documentElement.removeAttribute('data-auth-restore');
            const overlay = document.getElementById('login-overlay');
            if (overlay) overlay.style.display = 'flex';
        }
    }
});
