/* Bakry ERP modular application component. */
Object.assign(App, {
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
            admin: ['dashboard', 'customers', 'guarantors', 'suppliers', 'products', 'sales', 'installments', 'traffic', 'calculator', 'accounting', 'reports', 'inventory-audit', 'outgoing-register', 'six-month-audit', 'fully-paid-customers', 'settings', 'audit', 'defaults', 'cases', 'purchases', 'customer-credit', 'guarantor-risk', 'unclassified-customers'],
            sales: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'calculator', 'defaults', 'customer-credit', 'unclassified-customers'],
            accounting: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'calculator', 'accounting', 'inventory-audit', 'six-month-audit', 'fully-paid-customers', 'outgoing-register', 'defaults', 'purchases', 'customer-credit', 'guarantor-risk', 'unclassified-customers'],
            viewer: ['dashboard', 'customers', 'guarantors', 'products', 'sales', 'installments', 'traffic', 'calculator', 'accounting', 'reports', 'defaults', 'customer-credit', 'unclassified-customers']
        };

        if (tabId === 'cases' && window.BakryDesktopRuntime?.isDesktop !== true) tabId = 'dashboard';
        const allowedList = roleAllowed[currentRole] || roleAllowed['viewer'];
        if (!allowedList.includes(tabId)) {
            tabId = 'dashboard';
        }

        const switchSequence = ++this._tabSwitchSequence;
        const previousActivePage = document.querySelector('.page.active');
        if (previousActivePage?.id === 'customer-credit-page' && tabId !== 'customer-credit') this.HF9Features?.hideCustomerCredit?.();
        if (previousActivePage?.id === 'guarantor-risk-page' && tabId !== 'guarantor-risk') this.HF9Features?.onLeaveGuarantorRisk?.();
        if (previousActivePage?.id === 'inventory-audit-page' && tabId !== 'inventory-audit') {
            this.InventoryAudit?.onLeave?.();
        }

        // Keep the URL in sync with the visible page so refresh/back navigation restores the correct section.
        if (location.hash !== `#${tabId}`) history.replaceState(null, '', `#${tabId}`);
        try { localStorage.setItem('bakry_last_route', tabId); } catch (e) {}
        document.querySelectorAll('.menu-item').forEach(item => item.classList.toggle('active', item.dataset.tab === tabId));

        const appWrapper = document.getElementById('app-wrapper');
        // Keep the last rendered content visible while the destination refreshes.
        appWrapper?.classList.add('is-navigating');
        const pages = document.querySelectorAll('.page');
        pages.forEach(page => page.classList.remove('active'));
        const activePage = document.getElementById(`${tabId}-page`);
        if (activePage) activePage.classList.add('active');

        // Each route starts at its own top. The shared content wrapper is the
        // scrolling viewport; retaining the previous page's scrollTop can make
        // a short/new page look completely empty after navigation.
        const contentViewport = document.querySelector('.content-wrapper');
        if (contentViewport) contentViewport.scrollTop = 0;
        const mainViewport = document.querySelector('.main-content');
        if (mainViewport && mainViewport.scrollTop) mainViewport.scrollTop = 0;
        if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);

        try {
            if (tabId === 'inventory-audit') {
                // The audit owns its read-only snapshot. Do not load the normal
                // dashboard snapshot first and then read every store a second time.
                await MotoDB.ensureReady();
                if (!this.Settings?._branchConfigurationLoaded) await this.Settings.loadSharedBranchConfiguration();
            } else if (['audit', 'outgoing-register', 'six-month-audit', 'fully-paid-customers', 'cases', 'purchases', 'customer-credit', 'guarantor-risk', 'unclassified-customers'].includes(tabId)) {
                // These pages read only their own IndexedDB stores. Loading the
                // six-store dashboard snapshot first caused unnecessary work and
                // delayed the page without contributing data to its renderer.
                await MotoDB.ensureReady();
            } else if (tabId === 'sales') {
                await this.loadSalesPageData();
            } else {
                await this.loadAllData();
            }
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
            case 'inventory-audit':
                await this.InventoryAudit.render();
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
            case 'outgoing-register':
                await this.OutgoingRegister.render();
                break;
            case 'six-month-audit':
                await this.SixMonthAudit.render();
                break;
            case 'fully-paid-customers':
                await this.FullyPaidCustomers.render();
                break;
            case 'cases':
                await this.Cases.render();
                break;
            case 'purchases':
            case 'customer-credit':
            case 'guarantor-risk':
            case 'unclassified-customers':
                await App.HF9Features?.renderRoute?.(tabId);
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
        document.getElementById('current-date').innerHTML = `<i class="fa-regular fa-calendar-days"></i> ` + (window.BakryDateFields?.formatDate(getLocalDateISO(today)) || today.toLocaleDateString('ar-EG', options));
    }
});
