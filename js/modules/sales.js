/* Bakry ERP V9.4.19 R6.3 HF63 — Sales business module. Load after js/app.js. */
App.Sales = {
        activeSubTab: 'checkout',
        salesLogPage: 1, salesLogPageSize: 10, _salesLogRows: [], _salesLogMaps: null,
        customerMode: 'search',
        unitMode: 'select',
        selectedCustomerId: null,
        selectedProductId: null,
        selectedUnitId: null,
        isSubmitting: false,
        guarantorsCount: 0,
        editGuarantorsCount: 0,
        customInstallmentSchedule: [],
        _customScheduleOriginal: [],
        _customScheduleMonths: 0,

        setGuarantorsCount: function(count) {
            this.guarantorsCount = Math.max(0, Math.min(3, Number(count) || 0));
            for (let number = 0; number <= 3; number++) {
                const button = document.getElementById(`btn-guar-count-${number}`);
                if (button) button.classList.toggle('active', number === this.guarantorsCount);
            }
            for (let number = 1; number <= 3; number++) {
                const box = document.getElementById(`g${number}-box`);
                if (box) box.classList.toggle('hidden', number > this.guarantorsCount);
                const title = document.getElementById(`g${number}-box-title`);
                if (title) title.textContent = `الضامن ${['الأول','الثاني','الثالث'][number - 1]}`;
            }
            const sectionTitle = document.getElementById('guarantors-section-title');
            if (sectionTitle) {
                const labels = ['بدون ضامنين', 'ضامن واحد', 'ضامنان', 'ثلاثة ضامنين'];
                sectionTitle.innerHTML = `<i class="fa-solid fa-people-arrows header-icon"></i> 3. بيانات الضامنين (${labels[this.guarantorsCount]} — اختيارية)`;
            }
        },

        toggleEditGuarantorsCount: function(count) {
            this.editGuarantorsCount = Math.max(0, Math.min(3, Number(count) || 0));
            for (let number = 1; number <= 3; number++) {
                const box = document.getElementById(`edit-sale-g${number}-box`);
                if (box) box.style.display = number <= this.editGuarantorsCount ? 'block' : 'none';
            }
            const title = document.getElementById('edit-sale-g1-title');
            if (title) title.textContent = this.editGuarantorsCount === 1 ? 'بيانات الضامن (اختياري):' : 'بيانات الضامن الأول (اختياري):';
        },

        onNewCustNidInput: function() {
            const input = document.getElementById('sale-new-cust-nid');
            if (!input) return;
            App.DuplicateChecker.onNidInput(input, 'sale-new-cust-nid-alert', 'المشتري', (nid) => {
                for (let number = 1; number <= this.guarantorsCount; number++) {
                    const guarantorNid = (document.getElementById(`g${number}-nid`)?.value || '').trim();
                    if (guarantorNid && guarantorNid === nid) return `لا يمكن أن يكون المشتري هو نفس الضامن ${number} في نفس العملية!`;
                }
                return null;
            });
        },

        onGuarNidInput: function(guarNum) {
            const number = Number(guarNum);
            if (number < 1 || number > 3) return;
            const input = document.getElementById(`g${number}-nid`);
            if (!input) return;
            const names = ['الضامن الأول','الضامن الثاني','الضامن الثالث'];
            App.DuplicateChecker.onNidInput(input, `g${number}-nid-alert`, names[number - 1], nid => {
                let customerNid = '';
                if (this.customerMode === 'direct') {
                    customerNid = (document.getElementById('sale-new-cust-nid')?.value || '').trim();
                } else if (this.selectedCustomerId) {
                    const customer = allCustomers.find(item => Number(item.id) === Number(this.selectedCustomerId));
                    if (customer) customerNid = (App.Security.decrypt(customer.nid) || customer.nid || '').trim();
                }
                if (customerNid && customerNid === nid) return 'لا يمكن أن يكون الضامن هو نفس المشتري في الفاتورة!';
                for (let other = 1; other <= this.guarantorsCount; other++) {
                    if (other === number) continue;
                    const otherNid = (document.getElementById(`g${other}-nid`)?.value || '').trim();
                    if (otherNid && otherNid === nid) return 'لا يمكن تكرار الرقم القومي بين الضامنين.';
                }
                return null;
            });
        },

        onEditGuarNidInput: function(guarNum) {
            const number = Number(guarNum);
            if (number < 1 || number > 3) return;
            const input = document.getElementById(`edit-sale-g${number}-nid`);
            if (!input) return;
            const names = ['الضامن الأول','الضامن الثاني','الضامن الثالث'];
            App.DuplicateChecker.onNidInput(input, `edit-sale-g${number}-nid-alert`, names[number - 1], nid => {
                for (let other = 1; other <= this.editGuarantorsCount; other++) {
                    if (other === number) continue;
                    const otherNid = (document.getElementById(`edit-sale-g${other}-nid`)?.value || '').trim();
                    if (otherNid && otherNid === nid) return 'لا يمكن تكرار الرقم القومي بين الضامنين.';
                }
                return null;
            });
        },

        setCustomerMode: function(mode) {
            this.customerMode = mode;
            const searchContainer = document.getElementById('sale-cust-search-container');
            const directContainer = document.getElementById('sale-cust-direct-container');
            const btnSearch = document.getElementById('btn-sale-cust-mode-search');
            const btnDirect = document.getElementById('btn-sale-cust-mode-direct');

            if (mode === 'direct') {
                if (searchContainer) searchContainer.classList.add('hidden');
                if (directContainer) directContainer.classList.remove('hidden');
                if (btnSearch) btnSearch.classList.remove('active');
                if (btnDirect) btnDirect.classList.add('active');
                const nameInput = document.getElementById('sale-new-cust-name');
                if (nameInput) nameInput.focus();
            } else {
                if (searchContainer) searchContainer.classList.remove('hidden');
                if (directContainer) directContainer.classList.add('hidden');
                if (btnSearch) btnSearch.classList.add('active');
                if (btnDirect) btnDirect.classList.remove('active');
            }
        },

        setUnitMode: function(mode) {
            this.unitMode = mode;
            const selectContainer = document.getElementById('sale-unit-select-container');
            const directContainer = document.getElementById('sale-unit-direct-container');

            if (mode === 'direct') {
                if (selectContainer) selectContainer.classList.add('hidden');
                if (directContainer) directContainer.classList.remove('hidden');
                this.populateDirectUnitDropdowns();
                const dateInput = document.getElementById('sale-direct-purchase-date');
                if (dateInput && !dateInput.value) {
                    dateInput.value = getLocalDateISO();
                }
                const mainBranch = document.getElementById('sale-branch-select')?.value;
                const dirBranch = document.getElementById('sale-direct-branch');
                if (dirBranch && mainBranch) dirBranch.value = mainBranch;
            } else {
                if (selectContainer) selectContainer.classList.remove('hidden');
                if (directContainer) directContainer.classList.add('hidden');
            }
        },

        populateDirectUnitDropdowns: function() {
            // Build large option lists once and retain them while their source data is unchanged.
            const branchSelect = document.getElementById('sale-direct-branch');
            if (branchSelect) {
                const currentBranch = branchSelect.value;
                const branchSignature = JSON.stringify(BRANCHES);
                if (branchSelect.dataset.optionsSignature !== branchSignature) {
                    branchSelect.innerHTML = BRANCHES.map(branch => `<option value="${branch}">${branch}</option>`).join('');
                    branchSelect.dataset.optionsSignature = branchSignature;
                }
                const mainBranch = document.getElementById('sale-branch-select')?.value;
                if (mainBranch && BRANCHES.includes(mainBranch)) branchSelect.value = mainBranch;
                else if (currentBranch && BRANCHES.includes(currentBranch)) branchSelect.value = currentBranch;
            }

            const modelSelect = document.getElementById('sale-direct-model-select');
            if (modelSelect) {
                const currentModel = modelSelect.value || '__new__';
                const signature = JSON.stringify(allProducts.map(product => [product.id, product.brand, product.year, product.cc]));
                if (modelSelect.dataset.optionsSignature !== signature) {
                    modelSelect.innerHTML = '<option value="__new__">➕ كتابة موديل جديد يدوي...</option>' +
                        allProducts.map(product => `<option value="${product.id}">${product.brand} (${product.year}) - ${product.cc}</option>`).join('');
                    modelSelect.dataset.optionsSignature = signature;
                }
                modelSelect.value = Array.from(modelSelect.options).some(option => option.value === currentModel) ? currentModel : '__new__';
                this.onDirectModelSelectChange();
            }

            const supplierSelect = document.getElementById('sale-direct-supplier-select');
            if (supplierSelect) {
                const currentSupplier = supplierSelect.value || '__new__';
                const signature = JSON.stringify(allSuppliers.map(supplier => [supplier.id, supplier.name, supplier.type]));
                if (supplierSelect.dataset.optionsSignature !== signature) {
                    supplierSelect.innerHTML = '<option value="__new__">➕ كتابة مورد جديد يدوي...</option>' +
                        allSuppliers.map(supplier => `<option value="${supplier.id}">${supplier.name} (${supplier.type || 'مورد'})</option>`).join('');
                    supplierSelect.dataset.optionsSignature = signature;
                }
                supplierSelect.value = Array.from(supplierSelect.options).some(option => option.value === currentSupplier) ? currentSupplier : '__new__';
                this.onDirectSupplierSelectChange();
            }
        },

        onDirectModelSelectChange: function() {
            const modelSelect = document.getElementById('sale-direct-model-select');
            const modelInput = document.getElementById('sale-direct-model-new');
            if (!modelSelect || !modelInput) return;

            if (modelSelect.value === '__new__') {
                modelInput.style.display = 'block';
                modelInput.focus();
            } else {
                modelInput.style.display = 'none';
                const prodId = Number(modelSelect.value);
                const prod = allProducts.find(p => p.id === prodId);
                if (prod) {
                    const priceInput = document.getElementById('sale-price-input');
                    if (priceInput) {
                        priceInput.value = prod.price;
                        const hint = document.getElementById('sale-original-price-hint');
                        if (hint) hint.textContent = `السعر الافتراضي: ${prod.price.toLocaleString('ar-EG')} ج.م`;
                        this.calculateInstallments();
                    }
                    if (prod.supplierId) {
                        const supSelect = document.getElementById('sale-direct-supplier-select');
                        if (supSelect && supSelect.querySelector(`option[value="${prod.supplierId}"]`)) {
                            supSelect.value = prod.supplierId;
                            this.onDirectSupplierSelectChange();
                        }
                    }
                }
            }
        },

        onDirectSupplierSelectChange: function() {
            const supSelect = document.getElementById('sale-direct-supplier-select');
            const supInput = document.getElementById('sale-direct-supplier-new');
            if (!supSelect || !supInput) return;

            if (supSelect.value === '__new__') {
                supInput.style.display = 'block';
                supInput.focus();
            } else {
                supInput.style.display = 'none';
            }
        },

        onDirectBranchChange: function() {
            const dirBranch = document.getElementById('sale-direct-branch');
            const mainBranch = document.getElementById('sale-branch-select');
            if (dirBranch && mainBranch && dirBranch.value) {
                mainBranch.value = dirBranch.value;
            }
        },

        onDirectChassisInput: function() {
            const input = document.getElementById('sale-direct-chassis');
            const alertBox = document.getElementById('sale-direct-chassis-alert');
            if (!input || !alertBox) return;
            const val = input.value.trim().toLowerCase();
            if (!val) {
                alertBox.innerHTML = '';
                alertBox.classList.add('hidden');
                return;
            }
            const match = allUnits.find(u => u.chassis && u.chassis.toLowerCase() === val);
            if (match) {
                alertBox.innerHTML = `<div style="color: #ef4444; font-size: 12px; margin-top: 4px; font-weight: bold;"><i class="fa-solid fa-triangle-exclamation"></i> تنبيه: رقم الشاسيه مسجل مسبقاً في النظام (حالته: ${match.status} - فرع: ${match.branch || 'غير محدد'})!</div>`;
                alertBox.classList.remove('hidden');
            } else {
                alertBox.innerHTML = `<div style="color: #22c55e; font-size: 12px; margin-top: 4px;"><i class="fa-solid fa-circle-check"></i> رقم الشاسيه متاح وجديد.</div>`;
                alertBox.classList.remove('hidden');
            }
        },

        onDirectMotorInput: function() {
            const input = document.getElementById('sale-direct-motor');
            const alertBox = document.getElementById('sale-direct-motor-alert');
            if (!input || !alertBox) return;
            const val = input.value.trim().toLowerCase();
            if (!val) {
                alertBox.innerHTML = '';
                alertBox.classList.add('hidden');
                return;
            }
            const match = allUnits.find(u => u.motor && u.motor.toLowerCase() === val);
            if (match) {
                alertBox.innerHTML = `<div style="color: #ef4444; font-size: 12px; margin-top: 4px; font-weight: bold;"><i class="fa-solid fa-triangle-exclamation"></i> تنبيه: رقم الماتور مسجل مسبقاً في النظام (حالته: ${match.status} - فرع: ${match.branch || 'غير محدد'})!</div>`;
                alertBox.classList.remove('hidden');
            } else {
                alertBox.innerHTML = `<div style="color: #22c55e; font-size: 12px; margin-top: 4px;"><i class="fa-solid fa-circle-check"></i> رقم الماتور متاح وجديد.</div>`;
                alertBox.classList.remove('hidden');
            }
        },

        clearSelectedCustomer: function() {
            this.selectedCustomerId = null;
            const searchInput = document.getElementById('sale-cust-search');
            if (searchInput) searchInput.value = '';
            const div = document.getElementById('selected-customer-details');
            if (div) {
                div.innerHTML = '';
                div.classList.add('hidden');
            }
        },

        switchToDirectWithQuery: function(query) {
            const dropdown = document.getElementById('sale-cust-results');
            if (dropdown) dropdown.classList.add('hidden');
            this.setCustomerMode('direct');
            if (query) {
                const trimmed = query.trim();
                if (/^\d+$/.test(trimmed)) {
                    if (trimmed.length === 14) {
                        const nidInput = document.getElementById('sale-new-cust-nid');
                        if (nidInput) {
                            nidInput.value = trimmed;
                            this.onNewCustNidInput();
                        }
                    } else {
                        const phoneInput = document.getElementById('sale-new-cust-phone');
                        if (phoneInput) phoneInput.value = trimmed;
                    }
                } else {
                    const nameInput = document.getElementById('sale-new-cust-name');
                    if (nameInput) nameInput.value = trimmed;
                }
            }
        },

        render: async function() {
            this.switchSubTab(this.activeSubTab);

            // Populate Products dropdown
            const prodSelect = document.getElementById('sale-product-select');
            if (prodSelect) {
                const selectedProduct = prodSelect.value;
                const signature = JSON.stringify(allProducts.map(product => [product.id, product.brand, product.year, product.cc]));
                if (prodSelect.dataset.optionsSignature !== signature) {
                    prodSelect.innerHTML = '<option value="">-- اختر موديل الدراجة النارية --</option>' +
                        allProducts.map(product => `<option value="${product.id}">${product.brand} (${product.year}) - ${product.cc}</option>`).join('');
                    prodSelect.dataset.optionsSignature = signature;
                }
                if (selectedProduct && Array.from(prodSelect.options).some(option => option.value === selectedProduct)) prodSelect.value = selectedProduct;
            }

            this.populateDirectUnitDropdowns();
        },

        switchSubTab: function(subTabId) {
            this.activeSubTab = subTabId;
            
            document.querySelectorAll('#sales-page .sub-tab').forEach(btn => {
                btn.classList.remove('active');
            });
            document.getElementById(`tab-sales-${subTabId}`).classList.add('active');

            document.querySelectorAll('#sales-page .subtab-content').forEach(div => div.classList.remove('active'));
            document.getElementById(`sales-${subTabId}-subpage`).classList.add('active');

            if (subTabId === 'checkout') {
                this.resetForm();
            } else {
                this.searchSalesLog();
            }
        },

        resetForm: function() {
            this.selectedCustomerId = null;
            this.selectedProductId = null;
            this.selectedUnitId = null;
            this.setCustomerMode('search');
            this.setUnitMode('select');

            document.getElementById('sale-cust-search').value = '';
            document.getElementById('selected-customer-details').innerHTML = '';
            document.getElementById('selected-customer-details').classList.add('hidden');

            // Reset direct customer inputs
            const directFields = document.querySelectorAll('.cust-direct-field');
            directFields.forEach(f => f.value = '');

            // Reset direct unit inputs
            ['sale-direct-chassis', 'sale-direct-motor', 'sale-direct-model-new', 'sale-direct-supplier-new', 'sale-direct-color'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            const directCost = document.getElementById('sale-direct-cost');
            if (directCost) directCost.value = 0;
            const directDate = document.getElementById('sale-direct-purchase-date');
            if (directDate) directDate.value = getLocalDateISO();
            
            // Reset all transaction-scoped identity checks (including the third guarantor)
            // and invalidate pending asynchronous responses so an older transaction cannot repaint.
            const identityCheckTargets = [
                ['sale-new-cust-nid', 'sale-new-cust-nid-alert'],
                ['g1-nid', 'g1-nid-alert'], ['g2-nid', 'g2-nid-alert'], ['g3-nid', 'g3-nid-alert']
            ];
            identityCheckTargets.forEach(([inputId, alertId]) => {
                const input = document.getElementById(inputId);
                App.DuplicateChecker?.clearInput?.(input, alertId);
                App.HF9Features?.renderCreditForNid?.('', `${alertId}-hf9-credit`, inputId);
                const creditSlot = document.getElementById(`${alertId}-hf9-credit`);
                if (creditSlot) { creditSlot.innerHTML = ''; creditSlot.classList.add('hidden'); }
            });
            ['sale-new-cust-nid-alert', 'g1-nid-alert', 'g2-nid-alert', 'g3-nid-alert', 'sale-direct-chassis-alert', 'sale-direct-motor-alert'].forEach(id => {
                const el = document.getElementById(id);
                if (el) { el.innerHTML = ''; el.classList.add('hidden'); }
                const credit = document.getElementById(`${id}-hf9-credit`);
                if (credit) { credit.innerHTML = ''; credit.classList.add('hidden'); }
            });

            document.getElementById('sale-unit-select').innerHTML = '<option value="">-- اختر رقم الشاسيه والموتور المتاحين --</option>';
            document.getElementById('selected-unit-details').innerHTML = '';
            document.getElementById('selected-unit-details').classList.add('hidden');

            document.getElementById('sale-price-input').value = 0;
            document.getElementById('sale-original-price-hint').textContent = 'السعر الافتراضي: 0.00 ج.م';
            document.getElementById('sale-downpayment').value = 0;
            if (document.getElementById('sale-rate-input')) document.getElementById('sale-rate-input').value = 0;
            if (document.getElementById('sale-increase-group')) document.getElementById('sale-increase-group').style.display = 'none';
            document.getElementById('sale-monthly-payment').value = 0;
            document.getElementById('sale-remaining-total').textContent = '0.00 ج.م';
            document.getElementById('sale-due-today').textContent = '0.00 ج.م';
            document.getElementById('sale-first-inst-date').value = '';
            
            document.getElementById('sale-general-notes').value = '';
            
            // Reset Guarantor Fields & count
            const gFields = document.querySelectorAll('.g-field');
            gFields.forEach(f => f.value = '');
            document.getElementById('g1-rel').value = '';
            document.getElementById('g2-rel').value = '';
            document.getElementById('sale-guarantee-notes').value = '';
            this.setGuarantorsCount(0);

            // Reset type
            this.toggleSaleType('cash');
            document.querySelectorAll('input[name="sale_type"]').forEach(r => {
                if (r.value === 'cash') r.checked = true;
            });
            document.querySelectorAll('#sales-checkout-subpage .radio-pill-btn').forEach(btn => {
                btn.classList.remove('active');
                if (btn.innerHTML.includes('cash')) btn.classList.add('active');
            });
        },

        searchCustomers: function(query) {
            const dropdown = document.getElementById('sale-cust-results');
            dropdown.innerHTML = '';
            
            if (query.trim().length === 0) {
                dropdown.classList.add('hidden');
                return;
            }

            const matches = allCustomers.filter(c => {
                const decPhone = String(c.phone || '');
                const decNid = String(c.nid || '');
                return String(c.name || '').toLocaleLowerCase('ar-EG').includes(query.toLocaleLowerCase('ar-EG')) ||
                       decPhone.includes(query) ||
                       decNid.includes(query) ||
                       (c.code && String(c.code).toLocaleLowerCase('ar-EG').includes(query.toLocaleLowerCase('ar-EG')));
            });

            if (matches.length === 0) {
                dropdown.classList.remove('hidden');
                const safeQuery = query.replace(/'/g, "\\'");
                dropdown.innerHTML = `
                    <div class="autocomplete-item" onclick="App.Sales.switchToDirectWithQuery('${safeQuery}')" style="color: var(--primary); text-align: center; padding: 12px; cursor: pointer; font-weight: bold;">
                        <i class="fa-solid fa-user-plus"></i> لا يوجد عميل مسجل بهذا الاسم - اضغط هنا لكتابة بياناته كعميل جديد مباشرة
                    </div>
                `;
                return;
            }

            dropdown.classList.remove('hidden');
            matches.forEach(c => {
                const decPhone = String(c.phone || '');
                const decNid = String(c.nid || '');
                const item = document.createElement('div');
                item.className = 'autocomplete-item';
                item.innerHTML = `
                    <div>
                        <div class="title">${c.name}</div>
                        <div class="desc">كود: ${c.code} | موبايل: ${decPhone} | بطاقة: ${decNid}</div>
                    </div>
                `;
                item.onclick = () => {
                    this.selectCustomer(c);
                    dropdown.classList.add('hidden');
                };
                dropdown.appendChild(item);
            });
        },

        selectCustomer: async function(customer) {
            this.selectedCustomerId = customer.id;
            document.getElementById('sale-cust-search').value = customer.name;

            const decPhone = App.Security.decrypt(customer.phone) || customer.phone || '';
            const decNid = App.Security.decrypt(customer.nid) || customer.nid || '';

            const div = document.getElementById('selected-customer-details');
            div.classList.remove('hidden');
            div.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 6px;">
                    <strong class="text-cyan"><i class="fa-solid fa-check-circle"></i> العميل المختار للفاتورة:</strong>
                    <button type="button" class="btn btn-secondary btn-sm" onclick="App.Sales.clearSelectedCustomer()" style="font-size: 11px; padding: 3px 8px;">
                        <i class="fa-solid fa-xmark"></i> إلغاء التحديد / تغيير
                    </button>
                </div>
                <div class="form-grid" style="gap: 8px;">
                    <div class="detail-label-value"><span>كود العميل:</span> <strong>${customer.code}</strong></div>
                    <div class="detail-label-value"><span>الاسم الكامل:</span> <strong>${customer.name}</strong></div>
                    <div class="detail-label-value"><span>رقم الموبايل:</span> <strong>${decPhone}</strong></div>
                    <div class="detail-label-value"><span>رقم البطاقة الشخصية:</span> <strong>${decNid}</strong></div>
                    <div class="detail-label-value col-span-2"><span>محل الإقامة والسكن:</span> <strong>${customer.address}</strong></div>
                </div>
                <div id="selected-cust-dup-report" class="mt-2"></div>
            `;

            // Check history for selected customer
            if (decNid && decNid.length === 14) {
                const reportDiv = document.getElementById('selected-cust-dup-report');
                if (reportDiv) {
                    const res = await App.DuplicateChecker.checkNid(decNid);
                    if (res && res.hasHistory) {
                        reportDiv.innerHTML = App.DuplicateChecker.renderAlertHtml(res, 'المشتري');
                    }
                }
            }
        },

        onBranchChange: function() {
            // Trigger recalculation of available units based on product model and newly selected branch
            if (this.selectedProductId) {
                this.onProductChange(this.selectedProductId);
            }
        },

        onProductChange: function(prodId) {
            this.selectedProductId = Number(prodId);
            this.selectedUnitId = null;
            
            const unitSelect = document.getElementById('sale-unit-select');
            unitSelect.innerHTML = '<option value="">-- اختر رقم الشاسيه والموتور المتاحين --</option>';
            document.getElementById('selected-unit-details').classList.add('hidden');

            if (!prodId) return;

            const prod = allProducts.find(p => p.id === this.selectedProductId);
            if (prod) {
                document.getElementById('sale-price-input').value = prod.price;
                document.getElementById('sale-original-price-hint').textContent = `السعر الافتراضي: ${prod.price.toLocaleString('ar-EG')} ج.م`;
                this.calculateInstallments();
            }

            // Filter available units ONLY in the currently selected Branch!
            const activeBranch = document.getElementById('sale-branch-select').value;
            const availUnits = allUnits.filter(u => u.productId === this.selectedProductId && u.status === 'متاح' &&
                (window.BakryBranchIdentity?.matchesBranch?.(u, activeBranch) || String(u.branch || '').trim() === activeBranch));
            
            if (availUnits.length === 0) {
                unitSelect.innerHTML = '<option value="">⚠️ لا يوجد شاسيهات متاحة حالياً بهذا الفرع!</option>';
            } else {
                availUnits.forEach(u => {
                    unitSelect.innerHTML += `<option value="${u.id}">شاسيه: ${u.chassis} | اللون: ${u.color}</option>`;
                });
            }
        },

        onUnitChange: function(unitId) {
            this.selectedUnitId = Number(unitId);
            const div = document.getElementById('selected-unit-details');
            
            if (!unitId) {
                div.classList.add('hidden');
                return;
            }

            const unit = allUnits.find(u => u.id === this.selectedUnitId);
            if (unit) {
                div.classList.remove('hidden');
                div.innerHTML = `
                    <div class="detail-label-value"><span>رقم الشاسيه الفعلي:</span> <strong class="text-cyan">${unit.chassis}</strong></div>
                    <div class="detail-label-value"><span>رقم الموتور / المحرك:</span> <strong>${unit.motor}</strong></div>
                    <div class="detail-label-value"><span>اللون الخارجي:</span> <strong>${unit.color}</strong></div>
                    <div class="detail-label-value"><span>تكلفة التوريد (المعرض):</span> <strong>${unit.cost.toLocaleString('ar-EG')} ج.م</strong></div>
                `;
            }
        },

        toggleSaleType: function(type) {
            const pGroup = document.getElementById('sale-installment-fields');
            const gSection = document.getElementById('guarantors-selection-section');
            
            document.querySelectorAll('#sales-checkout-subpage .radio-pill-btn').forEach(btn => {
                btn.classList.remove('active');
                if (btn.querySelector(`input[value="${type}"]`)) btn.classList.add('active');
            });

            if (type === 'installment') {
                pGroup.classList.remove('hidden');
                gSection.classList.remove('hidden');
            } else {
                pGroup.classList.add('hidden');
                gSection.classList.add('hidden');
            }

            this.calculateInstallments();
        },

        onCalcModeChange: function() {
            const mode = document.getElementById('sale-calc-mode')?.value || 'normal';
            const monthsInput = document.getElementById('sale-months');
            const paymentInput = document.getElementById('sale-monthly-payment');
            const lastInstGroup = document.getElementById('sale-last-installment-group');
            const customWrap = document.getElementById('sale-custom-schedule-wrap');
            const paymentHint = document.getElementById('sale-payment-hint');
            const custom = mode === 'custom';
            const reverse = mode === 'reverse';
            if (monthsInput) {
                monthsInput.readOnly = reverse;
                monthsInput.classList.toggle('readonly-input', reverse);
            }
            if (paymentInput) {
                paymentInput.readOnly = !reverse;
                paymentInput.classList.toggle('readonly-input', !reverse);
            }
            if (lastInstGroup) lastInstGroup.classList.toggle('hidden', !reverse);
            if (customWrap) customWrap.classList.toggle('hidden', !custom);
            if (paymentHint) paymentHint.style.display = reverse ? 'none' : (custom ? 'none' : 'block');
            if (custom) this.customInstallmentSchedule = [];
            this.calculateInstallments();
        },

        renderCustomScheduleEditor: function(reset = false) {
            const wrap = document.getElementById('sale-custom-schedule-wrap');
            const table = document.getElementById('sale-custom-schedule-table');
            if (!wrap || !table || document.getElementById('sale-calc-mode')?.value !== 'custom') return;
            const months = Math.max(1, Math.min(120, Math.floor(Number(document.getElementById('sale-months')?.value) || 1)));
            const firstDate = document.getElementById('sale-first-inst-date')?.value || getLocalDateISO();
            const total = Number(document.getElementById('sale-remaining-total')?.dataset?.amount || 0);
            const existingCustomTotal = Array.isArray(this.customInstallmentSchedule) ? this.customInstallmentSchedule.reduce((sum,item)=>{ try{return sum+window.BakryInstallmentEngine.toMinor(item.amount||0);}catch(_){return sum;} },0) : 0;
            if (reset || !Array.isArray(this.customInstallmentSchedule) || this.customInstallmentSchedule.length !== months || (existingCustomTotal === 0 && total > 0)) {
                try {
                    const generated = window.BakryInstallmentEngine.byMonths(total, months, firstDate);
                    this.customInstallmentSchedule = generated.schedule.map((item, index) => ({ ...item, locked: index === 0 }));
                    this._customScheduleOriginal = this.customInstallmentSchedule.map(item => ({ ...item }));
                    this._customScheduleMonths = months;
                } catch (_) {
                    this.customInstallmentSchedule = Array.from({ length: months }, (_, index) => ({ installmentNumber: index + 1, amount: 0, dueDate: window.BakryInstallmentEngine.addMonths(firstDate, index), locked: index === 0 }));
                    this._customScheduleMonths = months;
                }
            }
            table.innerHTML = `<table class="data-table" style="width:100%;min-width:520px"><thead><tr><th>رقم القسط</th><th>قيمة القسط (ج.م)</th><th>تاريخ الاستحقاق</th><th>تثبيت</th></tr></thead><tbody>${this.customInstallmentSchedule.map((item,index)=>`<tr><td>${index+1}</td><td><input type="number" min="0.01" step="0.01" value="${Number(item.amount||0).toFixed(2)}" style="width:120px" onchange="App.Sales.onCustomScheduleChange(${index},'amount',this.value)" aria-label="قيمة القسط ${index+1}"></td><td><input type="date" value="${item.dueDate||''}" onchange="App.Sales.onCustomScheduleChange(${index},'dueDate',this.value)" aria-label="تاريخ القسط ${index+1}"></td><td><label style="display:flex;align-items:center;gap:6px;white-space:nowrap"><input type="checkbox" ${item.locked ? 'checked' : ''} ${index === 0 ? 'disabled' : ''} onchange="App.Sales.onCustomScheduleChange(${index},'locked',this.checked)"> مثبت</label></td></tr>`).join('')}</tbody></table>`;
            window.BakryDateFields?.installAll(table);
            this.updateCustomScheduleSummary();
        },

        onCustomScheduleChange: function(index, field, value) {
            const row = this.customInstallmentSchedule?.[Number(index)];
            if (!row || !['amount','dueDate','locked'].includes(field)) return;
            if (field === 'amount') {
                row.amount = Number(value);
                row.locked = true; // Manual amount edits are retained during automatic redistribution.
                if (Number(index) === 0) {
                    const total = Number(document.getElementById('sale-remaining-total')?.dataset?.amount || 0);
                    const firstDate = document.getElementById('sale-first-inst-date')?.value || getLocalDateISO();
                    try {
                        const result = window.BakryInstallmentEngine.customFromFirstInstallment(
                            total, this.customInstallmentSchedule, row.amount, firstDate
                        );
                        this.customInstallmentSchedule = result.schedule.map(item => ({ ...item }));
                    } catch (error) {
                        this.renderCustomScheduleEditor(false);
                        alert(error.message || 'تعذر توزيع الأقساط انطلاقًا من القسط الأول.');
                        return;
                    }
                }
            } else if (field === 'dueDate') {
                row.dueDate = String(value || '');
                row.locked = true;
            } else {
                row.locked = Boolean(value);
            }
            this.updateCustomScheduleSummary();
            if (field !== 'locked') this.renderCustomScheduleEditor(false);
        },

        updateCustomScheduleSummary: function() {
            const summary = document.getElementById('sale-custom-schedule-summary');
            if (!summary) return;
            const engine = window.BakryInstallmentEngine;
            const debt = Number(document.getElementById('sale-remaining-total')?.dataset?.amount || 0);
            let sum = 0;
            try { sum = this.customInstallmentSchedule.reduce((total,item)=>total+engine.toMinor(item.amount||0),0); } catch (_) {}
            const difference = engine.fromMinor(engine.toMinor(debt) - sum);
            const valid = Math.abs(difference) < 0.005 && this.customInstallmentSchedule.length > 0 && this.customInstallmentSchedule.every(item => /^\d{4}-\d{2}-\d{2}$/.test(String(item.dueDate||'')) && Number(item.amount)>0);
            summary.textContent = `إجمالي الجدول: ${engine.fromMinor(sum).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2})} ج.م — المديونية: ${debt.toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2})} ج.م — ${valid ? 'الإجمالي متطابق' : `الفرق: ${difference.toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2})} ج.م`}`;
            summary.style.color = valid ? '#059669' : '#b45309';
            summary.dataset.valid = valid ? 'true' : 'false';
        },

        rebalanceCustomSchedule: function() {
            const months = Math.max(1, Math.min(120, Math.floor(Number(document.getElementById('sale-months')?.value) || 1)));
            const total = Number(document.getElementById('sale-remaining-total')?.dataset?.amount || 0);
            const firstDate = document.getElementById('sale-first-inst-date')?.value || getLocalDateISO();
            try {
                const result = window.BakryInstallmentEngine.redistributeCustomKeepingLocked(
                    total, this.customInstallmentSchedule, firstDate
                );
                this.customInstallmentSchedule = result.schedule.map(item => ({ ...item }));
                this.renderCustomScheduleEditor(false);
            } catch (error) { alert(error.message || 'تعذر إعادة توزيع الأقساط.'); }
        },

        restoreOriginalCustomSchedule: function() {
            if (!Array.isArray(this._customScheduleOriginal) || !this._customScheduleOriginal.length) {
                alert('لا يوجد توزيع أصلي محفوظ لاستعادته.');
                return;
            }
            this.customInstallmentSchedule = this._customScheduleOriginal.map((item, index) => ({ ...item, locked: index === 0 }));
            this.renderCustomScheduleEditor(false);
        },

        onFirstInstallmentDateChange: function() {
            if (document.getElementById('sale-calc-mode')?.value === 'custom') {
                const firstDate = document.getElementById('sale-first-inst-date')?.value || getLocalDateISO();
                if (Array.isArray(this.customInstallmentSchedule) && this.customInstallmentSchedule[0]) {
                    this.customInstallmentSchedule[0].dueDate = firstDate;
                }
                this.rebalanceCustomSchedule();
            } else this.calculateInstallments();
        },

        calculateInstallments: function() {
            const engine = window.BakryInstallmentEngine;
            if (!engine) return;
            const isInstallment = document.querySelector('input[name="sale_type"]:checked')?.value === 'installment';
            const price = Number(document.getElementById('sale-price-input')?.value) || 0;
            if (!isInstallment) {
                const due = document.getElementById('sale-due-today');
                if (due) due.textContent = price.toLocaleString('ar-EG') + ' ج.م';
                const incGrp = document.getElementById('sale-increase-group');
                if (incGrp) incGrp.style.display = 'none';
                return;
            }
            const downpayment = Number(document.getElementById('sale-downpayment')?.value) || 0;
            const rate = Number(document.getElementById('sale-rate-input')?.value) || 0;
            const remainingBeforeRate = Math.max(0, price - downpayment);
            const increase = engine.roundMoney(remainingBeforeRate * (rate / 100));
            const remaining = engine.roundMoney(remainingBeforeRate + increase);
            const incGrp = document.getElementById('sale-increase-group');
            const incVal = document.getElementById('sale-increase-val');
            if (incGrp && incVal) {
                incGrp.style.display = rate > 0 ? 'block' : 'none';
                if (rate > 0) incVal.textContent = `${increase.toLocaleString('ar-EG',{maximumFractionDigits:2})} ج.م (${rate}%)`;
            }
            const remainingEl = document.getElementById('sale-remaining-total');
            if (remainingEl) {
                remainingEl.dataset.amount = String(remaining);
                remainingEl.textContent = remaining.toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' ج.م';
            }
            const dueToday = document.getElementById('sale-due-today');
            if (dueToday) dueToday.textContent = downpayment.toLocaleString('ar-EG') + ' ج.م';
            const monthsEl = document.getElementById('sale-months');
            const monthlyEl = document.getElementById('sale-monthly-payment');
            const lastEl = document.getElementById('sale-last-installment-val');
            if (downpayment >= price) {
                if (monthlyEl) monthlyEl.value = '0';
                if (monthsEl) monthsEl.value = '0';
                if (remainingEl) { remainingEl.dataset.amount='0'; remainingEl.textContent='0.00 ج.م'; }
                if (dueToday) dueToday.textContent = price.toLocaleString('ar-EG') + ' ج.م';
                this.customInstallmentSchedule = [];
                return;
            }
            const mode = document.getElementById('sale-calc-mode')?.value || 'normal';
            const firstDate = document.getElementById('sale-first-inst-date')?.value || getLocalDateISO();
            try {
                let calculated;
                if (mode === 'reverse') {
                    const monthly = Number(monthlyEl?.value) || 0;
                    if (monthly <= 0) { if (monthsEl) monthsEl.value='0'; if (lastEl) lastEl.textContent='0.00 ج.م'; return; }
                    calculated = engine.byMonthly(remaining, monthly, firstDate);
                    if (monthsEl) monthsEl.value = String(calculated.months);
                    if (lastEl) lastEl.textContent = calculated.last.toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' ج.م';
                } else if (mode === 'normal') {
                    const months = Number(monthsEl?.value) || 12;
                    if (months < 1) return;
                    calculated = engine.byMonths(remaining, months, firstDate);
                    if (monthlyEl) monthlyEl.value = calculated.monthly.toFixed(2);
                    if (monthsEl) monthsEl.style.borderColor = '';
                } else {
                    const months = Math.max(1, Math.min(120, Math.floor(Number(monthsEl?.value) || 12)));
                    if (monthsEl) monthsEl.value = String(months);
                    if (monthlyEl) monthlyEl.value = '';
                    const wrap = document.getElementById('sale-custom-schedule-wrap');
                    if (wrap) wrap.classList.remove('hidden');
                    this.renderCustomScheduleEditor(false);
                    return;
                }
                if (mode !== 'reverse' && monthlyEl && calculated) monthlyEl.value = calculated.monthly.toFixed(2);
                if (lastEl && calculated) lastEl.textContent = calculated.last.toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' ج.م';
            } catch (error) {
                if (monthsEl) { monthsEl.style.borderColor = '#dc2626'; monthsEl.title = error.message; }
            }
        },

        submitInvoice: async function() {
            if (this.isSubmitting) return;

            // Disable submit button & set flag at the very start
            this.isSubmitting = true;
            const btn = document.querySelector('button[onclick="App.Sales.submitInvoice()"]');
            let originalBtnHtml = "";
            if (btn) {
                originalBtnHtml = btn.innerHTML;
                btn.disabled = true;
                btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري تسجيل الفاتورة...';
            }

            let debtWarningsAlreadyConfirmed = false;
            let newlyCreatedCustId = null, newlyCreatedUnitId = null, newlyCreatedProdId = null, newlyCreatedSupId = null;
            let invoiceBundleCommitted = false;
            const pendingInvoiceWrites = [], pendingInvoiceActivities = [];
            let nextTxCounter = null;
            const reserveInvoiceTxCode = async () => {
                if (nextTxCounter === null) {
                    const first = await MotoDB.generateNextTxCode();
                    const match = String(first).match(/-(\d+)$/);
                    if (!match) throw new Error('تعذر تجهيز رقم إيصال الخزينة للفاتورة.');
                    nextTxCounter = Number(match[1]);
                }
                return `TX-${nextTxCounter++}`;
            };
            const stageInvoiceRecord = (store, value, method = 'add') => {
                const row = { ...value };
                if (row.id === undefined || row.id === null || row.id === '') row.id = MotoDB.makeCloudLocalId();
                row._cloudUuid ||= MotoDB.makeRecordUuid();
                row._cloudRevision = Number(row._cloudRevision) || 0;
                pendingInvoiceWrites.push({ store, method, value: row });
                return row;
            };
            const rejectBeforeSave = (message) => {
                if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                this.isSubmitting = false;
                alert(message);
                return false;
            };

            try {
                if (App.isDemoMode) {
                    const sales = await MotoDB.getAll('sales');
                    if (sales.length >= 3) {
                        alert("عذراً، هذه نسخة تجريبية محدودة بـ 3 عمليات بيع فقط. لتفعيل النسخة الكاملة يرجى التواصل مع Hossam Hamaki.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }
                }

                // Preflight: validate every required value before the first database write.
                const preType = document.querySelector('input[name="sale_type"]:checked')?.value || 'cash';
                const preSalePrice = Number(document.getElementById('sale-price-input')?.value) || 0;
                if (!Number.isFinite(preSalePrice) || preSalePrice <= 0) { rejectBeforeSave("سعر البيع المسجل للفاتورة غير صحيح."); return; }
                const preBranch = (document.getElementById('sale-branch-select')?.value || document.getElementById('sale-direct-branch')?.value || '').trim();
                if (!preBranch) { rejectBeforeSave('يرجى اختيار فرع البيع قبل تسجيل الفاتورة.'); return; }

                let preBuyerNid = '';
                if (this.customerMode === 'direct') {
                    const n = (document.getElementById('sale-new-cust-name')?.value || '').trim();
                    const p = (document.getElementById('sale-new-cust-phone')?.value || '').trim();
                    preBuyerNid = (document.getElementById('sale-new-cust-nid')?.value || '').trim();
                    const a = (document.getElementById('sale-new-cust-address')?.value || '').trim();
                    if (!n) { rejectBeforeSave('يرجى إدخال اسم العميل الجديد كاملاً.'); return; }
                    if (!p) { rejectBeforeSave('يرجى إدخال رقم هاتف العميل الجديد.'); return; }
                    if (!/^\d{14}$/.test(preBuyerNid)) { rejectBeforeSave('يرجى إدخال الرقم القومي للعميل صحيحاً ومكوناً من 14 رقماً بالتمام.'); return; }
                    if (!a) { rejectBeforeSave('يرجى إدخال محل إقامة وسكن العميل بالتفصيل.'); return; }
                } else {
                    if (!this.selectedCustomerId) { rejectBeforeSave('يرجى البحث عن واختيار العميل المشتري أولاً، أو التبديل إلى (كتابة عميل جديد مباشرة).'); return; }
                    const preCustomer = allCustomers.find(c => Number(c.id) === Number(this.selectedCustomerId));
                    if (!preCustomer) { rejectBeforeSave('بيانات العميل المختار غير متاحة. أعد اختيار العميل وحاول مرة أخرى.'); return; }
                    preBuyerNid = (App.Security.decrypt(preCustomer.nid) || preCustomer.nid || '').trim();
                }

                if (this.unitMode === 'direct') {
                    const preChassis = (document.getElementById('sale-direct-chassis')?.value || '').trim();
                    const preMotor = (document.getElementById('sale-direct-motor')?.value || '').trim();
                    if (!preChassis) { rejectBeforeSave('يرجى إدخال رقم الشاسيه للمكنة.'); return; }
                    if (!preMotor) { rejectBeforeSave('يرجى إدخال رقم الماتور / المحرك للمكنة.'); return; }
                    const matchingSerialUnits = allUnits.filter(u =>
                        (String(u.chassis || '').trim().toLowerCase() === preChassis.toLowerCase()) ||
                        (String(u.motor || '').trim().toLowerCase() === preMotor.toLowerCase())
                    );
                    if (matchingSerialUnits.length) {
                        const samples = matchingSerialUnits.slice(0, 5).map(u => `وحدة ${u.id}${u.status ? ` (${u.status})` : ''}`).join('، ');
                        const more = matchingSerialUnits.length > 5 ? `، و${matchingSerialUnits.length - 5} وحدات أخرى` : '';
                        const accepted = await BakryDialogs.confirm(
                            `تنبيه مراجعة أرقام الوحدة\nالشاسيه أو الموتور موجود مسبقًا في ${matchingSerialUnits.length} سجل: ${samples}${more}.\n\nتشابه الرقم وحده لا يعني أن عملية البيع مكررة. إذا كانت هذه عملية بيع مستقلة فعلًا، يمكن تسجيلها بوحدة وهوية وفاتورة منفصلة. هل تؤكد أنها عملية مستقلة وتريد المتابعة؟`
                        );
                        if (!accepted) { rejectBeforeSave('تم إلغاء التسجيل بعد مراجعة أرقام الشاسيه والموتور؛ لم يتم حفظ أي بيانات.'); return; }
                    }

                    const preSupplier = document.getElementById('sale-direct-supplier-select')?.value || '';
                    if (!preSupplier) { rejectBeforeSave('يرجى اختيار المورد أو كتابة مورد جديد.'); return; }
                    if (preSupplier === '__new__') {
                        if (!(document.getElementById('sale-direct-supplier-new')?.value || '').trim()) { rejectBeforeSave('يرجى إدخال اسم المورد أو اختياره من القائمة.'); return; }
                    } else if (!allSuppliers.some(s => Number(s.id) === Number(preSupplier))) {
                        rejectBeforeSave('المورد المحدد غير موجود. يرجى اختياره مرة أخرى.'); return;
                    }

                    const preModel = document.getElementById('sale-direct-model-select')?.value || '';
                    if (!preModel) { rejectBeforeSave('يرجى اختيار الموديل أو كتابة موديل جديد.'); return; }
                    if (preModel === '__new__') {
                        if (!(document.getElementById('sale-direct-model-new')?.value || '').trim()) { rejectBeforeSave('يرجى إدخال اسم الموديل أو اختياره من القائمة.'); return; }
                    } else if (!allProducts.some(p => Number(p.id) === Number(preModel))) {
                        rejectBeforeSave('الموديل المحدد غير موجود. يرجى اختياره مرة أخرى.'); return;
                    }
                } else {
                    const preUnit = allUnits.find(u => Number(u.id) === Number(this.selectedUnitId));
                    if (!preUnit || preUnit.status !== 'متاح') { rejectBeforeSave('يرجى تحديد دراجة متاحة وصالحة للبيع من المخزون.'); return; }
                    if (!(String(preUnit.chassis || '').trim())) { rejectBeforeSave('رقم الشاسيه غير مسجل لهذه الوحدة؛ لم يتم حفظ الفاتورة. أكمل بيانات الشاسيه أولاً.'); return; }
                    if (!(String(preUnit.motor || '').trim())) { rejectBeforeSave('رقم الموتور غير مسجل لهذه الوحدة؛ لم يتم حفظ الفاتورة. أكمل بيانات الموتور أولاً.'); return; }
                }

                if (preType === 'installment') {
                    const preMonths = Number(document.getElementById('sale-months')?.value) || 0;
                    const preFirstDate = document.getElementById('sale-first-inst-date')?.value || '';
                    if (preMonths > 120) { rejectBeforeSave('خطأ: مدة التقسيط كبيرة جداً (أكثر من 10 سنوات / 120 شهراً).'); return; }
                    if (preMonths <= 0) { rejectBeforeSave('خطأ: مدة التقسيط يجب أن تكون شهراً واحداً على الأقل.'); return; }
                    if (!preFirstDate) { rejectBeforeSave('خطأ: يرجى تحديد تاريخ أول قسط قبل حفظ الفاتورة.'); return; }
                    const preDownpayment = Number(document.getElementById('sale-downpayment')?.value);
                    if (!Number.isFinite(preDownpayment) || preDownpayment < 0 || preDownpayment >= preSalePrice) {
                        rejectBeforeSave('المقدم يجب أن يكون صفراً أو أكثر وأقل من سعر البيع حتى يتبقى مبلغ صالح للتقسيط.');
                        return;
                    }
                    const preRate = Number(document.getElementById('sale-rate-input')?.value) || 0;
                    const preRemaining = window.BakryInstallmentEngine.roundMoney((preSalePrice - preDownpayment) * (1 + preRate / 100));
                    const preCalcMode = document.getElementById('sale-calc-mode')?.value || 'normal';
                    try {
                        let preScheduleResult;
                        if (preCalcMode === 'custom') {
                            preScheduleResult = window.BakryInstallmentEngine.custom(this.customInstallmentSchedule, preRemaining);
                        } else if (preCalcMode === 'reverse') {
                            const preMonthly = Number(document.getElementById('sale-monthly-payment')?.value) || 0;
                            preScheduleResult = window.BakryInstallmentEngine.byMonthly(preRemaining, preMonthly, preFirstDate);
                        } else {
                            preScheduleResult = window.BakryInstallmentEngine.byMonths(preRemaining, preMonths, preFirstDate);
                        }
                        if (Number(preScheduleResult?.months) > 120) {
                            rejectBeforeSave('مدة جدول الأقساط الناتج تتجاوز 120 شهراً؛ لم يتم حفظ أي بيانات.');
                            return;
                        }
                    } catch (scheduleError) {
                        rejectBeforeSave(`جدول الأقساط غير صالح؛ لم يتم حفظ أي بيانات: ${scheduleError.message}`);
                        return;
                    }

                    const preParties = [
                        { role: 'المشتري', nid: preBuyerNid, name: this.customerMode === 'direct' ? (document.getElementById('sale-new-cust-name')?.value || 'المشتري') : (allCustomers.find(c => Number(c.id) === Number(this.selectedCustomerId))?.name || 'المشتري') }
                    ];
                    const seenGuarantorNids = new Set();
                    for (let number = 1; number <= this.guarantorsCount; number++) {
                        const nid = (document.getElementById(`g${number}-nid`)?.value || '').trim();
                        const name = (document.getElementById(`g${number}-name`)?.value || '').trim();
                        // Guarantors are optional. If a national ID is supplied, validate
                        // it and prevent conflicts; empty guarantor fields never block a sale.
                        if (nid && (!/^\d{14}$/.test(nid))) {
                            rejectBeforeSave(`الرقم القومي للضامن ${number} يجب أن يكون 14 رقماً، أو اتركه فارغاً.`);
                            return;
                        }
                        if (nid && preBuyerNid && nid === preBuyerNid) {
                            rejectBeforeSave(`لا يمكن أن يكون الضامن ${number} هو نفس المشتري في نفس العملية.`);
                            return;
                        }
                        if (nid && seenGuarantorNids.has(nid)) {
                            rejectBeforeSave('لا يمكن تكرار الرقم القومي بين الضامنين.');
                            return;
                        }
                        if (nid) {
                            seenGuarantorNids.add(nid);
                            preParties.push({
                                role: `الضامن ${number}`,
                                nid,
                                name: name || `الضامن ${number}`
                            });
                        }
                    }

                    const preDebtWarnings = [];
                    const partiesWithNid = preParties.filter(party => /^\d{14}$/.test(party.nid || ''));
                    if (partiesWithNid.length) {
                        // One fresh SQLite snapshot for every party in this invoice; no repeated table reads.
                        const nidSnapshot = await App.DuplicateChecker.getSnapshot();
                        const reports = await Promise.all(partiesWithNid.map(party =>
                            App.DuplicateChecker.checkNid(party.nid, { snapshot: nidSnapshot })
                        ));
                        reports.forEach((report, index) => {
                            const party = partiesWithNid[index];
                            if (report && report.hasActiveDebts) {
                                const totalDebt = report.activeRecords.reduce((sum, record) => sum + record.unpaidAmount, 0);
                                preDebtWarnings.push(`• ${party.role} (${party.name}): لديه (${report.activeCount}) عملية سارية/فعالة متبقي عليها (${totalDebt.toLocaleString('ar-EG')} ج.م)`);
                            }
                        });
                    }
                    if (preDebtWarnings.length) {
                        const preDebtMsg = `⚠️ تنبيه سجل المعاملات السابقة:\nتم العثور على مديونيات/عمليات سارية فعالة للأطراف التالية:\n\n${preDebtWarnings.join('\n')}\n\nهل ترغب في الاستمرار وتأكيد حفظ الفاتورة بالرغم من وجود عمليات فعالة سابقة؟`;
                        if (!(await BakryDialogs.confirm(preDebtMsg))) {
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            this.isSubmitting = false;
                            return;
                        }
                    }
                    // The debt check has already been completed before any writes.
                    debtWarningsAlreadyConfirmed = true;
                }

                // Determine and validate Customer
                let finalCustomerId = this.selectedCustomerId;

                if (this.customerMode === 'direct') {
                    const custName = document.getElementById('sale-new-cust-name') ? document.getElementById('sale-new-cust-name').value.trim() : '';
                    const custPhone = document.getElementById('sale-new-cust-phone') ? document.getElementById('sale-new-cust-phone').value.trim() : '';
                    const custNid = document.getElementById('sale-new-cust-nid') ? document.getElementById('sale-new-cust-nid').value.trim() : '';
                    const custAddress = document.getElementById('sale-new-cust-address') ? document.getElementById('sale-new-cust-address').value.trim() : '';
                    const custNotes = document.getElementById('sale-new-cust-notes') ? document.getElementById('sale-new-cust-notes').value.trim() : '';

                    if (!custName) {
                        alert("يرجى إدخال اسم العميل الجديد كاملاً.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }
                    if (!custPhone) {
                        alert("يرجى إدخال رقم هاتف العميل الجديد.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }
                    if (!/^\d{14}$/.test(custNid)) {
                        alert("يرجى إدخال الرقم القومي للعميل صحيحاً ومكوناً من 14 رقماً بالتمام.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }
                    if (!custAddress) {
                        alert("يرجى إدخال محل إقامة وسكن العميل بالتفصيل.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    if (App.isDemoMode && allCustomers.length >= 3) {
                        alert("عذراً، هذه نسخة تجريبية محدودة بـ 3 عملاء فقط. لتفعيل النسخة الكاملة يرجى التواصل مع Hossam Hamaki.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    // Check if customer with this NID already exists
                    const existingWithNid = allCustomers.find(c => (c.nid || '').trim() === custNid);
                    if (existingWithNid) {
                        // If it's the exact same customer name (or user retry), link to his account directly
                        if (existingWithNid.name && existingWithNid.name.trim() === custName) {
                            finalCustomerId = existingWithNid.id;
                        } else {
                            const useExisting = await BakryDialogs.confirm(`الرقم القومي المدخل مسجل مسبقاً باسم العميل (${existingWithNid.name}). هل تريد استخدام حسابه المسجل وإتمام البيع باسمه؟`);
                            if (useExisting) {
                                finalCustomerId = existingWithNid.id;
                            } else {
                                if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                                this.isSubmitting = false;
                                return;
                            }
                        }
                    } else {
                        const newCode = await MotoDB.generateNextCode('customers', 'C');
                        const encryptedPhone = App.Security.encrypt(custPhone);
                        const encryptedNid = App.Security.encrypt(custNid);
                        const currentSaleType = document.querySelector('input[name="sale_type"]:checked').value;
                        const newCustomerObj = {
                            code: newCode,
                            name: custName,
                            phone: encryptedPhone,
                            nid: encryptedNid,
                            address: custAddress,
                            type: currentSaleType,
                            notes: custNotes
                        };
                        const stagedCustomer = stageInvoiceRecord('customers', newCustomerObj);
                        newlyCreatedCustId = stagedCustomer.id;
                        allCustomers.push({ ...newCustomerObj, id: stagedCustomer.id, phone: custPhone, nid: custNid });
                        pendingInvoiceActivities.push(["إضافة عميل", `إضافة عميل جديد تلقائياً أثناء البيع: ${custName} (كود: ${newCode})`]);
                        finalCustomerId = stagedCustomer.id;
                    }
                } else {
                    if (!finalCustomerId) {
                        alert("يرجى البحث عن واختيار العميل المشتري أولاً، أو التبديل إلى (كتابة عميل جديد مباشرة).");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }
                }

                // Resolve customer object early to prevent TDZ ReferenceError later
                let cust = allCustomers.find(c => c.id === finalCustomerId);
                if (!cust) {
                    cust = {
                        id: finalCustomerId,
                        name: (document.getElementById('sale-new-cust-name')?.value || 'المشتري').trim(),
                        phone: (document.getElementById('sale-new-cust-phone')?.value || '').trim(),
                        nid: (document.getElementById('sale-new-cust-nid')?.value || '').trim(),
                        address: (document.getElementById('sale-new-cust-address')?.value || '').trim()
                    };
                }


                const type = document.querySelector('input[name="sale_type"]:checked').value;
                const salePrice = Number(document.getElementById('sale-price-input').value) || 0;

                if (salePrice <= 0) {
                    alert("سعر البيع المسجل للفاتورة غير صحيح.");
                    if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                    this.isSubmitting = false;
                    return;
                }

                let branch = document.getElementById('sale-branch-select').value;
                let originalPrice = 0;

                if (this.unitMode === 'direct') {
                    const chassis = (document.getElementById('sale-direct-chassis')?.value || '').trim();
                    const motor = (document.getElementById('sale-direct-motor')?.value || '').trim();
                    const typeVal = document.getElementById('sale-direct-type')?.value || 'موتوسيكل';
                    const dirBranch = document.getElementById('sale-direct-branch')?.value;
                    if (dirBranch) branch = dirBranch;
                    const purchaseDate = document.getElementById('sale-direct-purchase-date')?.value || getLocalDateISO();
                    const color = (document.getElementById('sale-direct-color')?.value || '').trim() || 'أسود';
                    const cost = Number(document.getElementById('sale-direct-cost')?.value) || 0;

                    // All mandatory chassis/motor fields and duplicate checks were
                    // completed in the no-write preflight before any customer or unit record is created.

                    // 1. Resolve Supplier
                    const supSelectVal = document.getElementById('sale-direct-supplier-select')?.value;
                    let finalSupplierId = null;
                    let supplierName = '';
                    if (supSelectVal === '__new__') {
                        supplierName = (document.getElementById('sale-direct-supplier-new')?.value || '').trim();
                        if (!supplierName) {
                            alert("يرجى إدخال اسم المورد أو اختياره من القائمة.");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            this.isSubmitting = false;
                            return;
                        }
                        const existingSup = allSuppliers.find(s => s.name && s.name.trim().toLowerCase() === supplierName.toLowerCase());
                        if (existingSup) {
                            finalSupplierId = existingSup.id;
                            supplierName = existingSup.name;
                        } else {
                            const newSupCode = await MotoDB.generateNextCode('suppliers', 'S');
                            const newSupObj = {
                                code: newSupCode,
                                name: supplierName,
                                phone: '',
                                nid: '',
                                address: '',
                                type: typeVal === 'تروسيكل' ? 'تروسيكلات' : 'موتوسيكلات',
                                notes: 'تمت إضافته تلقائياً أثناء تسجيل فاتورة بيع'
                            };
                            const stagedSupplier = stageInvoiceRecord('suppliers', newSupObj);
                            finalSupplierId = stagedSupplier.id;
                            newlyCreatedSupId = stagedSupplier.id;
                            allSuppliers.push({ ...stagedSupplier });
                            pendingInvoiceActivities.push(["إضافة مورد", `إضافة مورد جديد تلقائياً أثناء البيع: ${supplierName} (${newSupCode})`]);
                        }
                    } else {
                        finalSupplierId = Number(supSelectVal);
                        const existingSup = allSuppliers.find(s => s.id === finalSupplierId);
                        if (existingSup) supplierName = existingSup.name;
                    }

                    // 2. Resolve Product Model
                    const modelSelectVal = document.getElementById('sale-direct-model-select')?.value;
                    let finalProductId = null;
                    let modelName = '';
                    if (modelSelectVal === '__new__') {
                        modelName = (document.getElementById('sale-direct-model-new')?.value || '').trim();
                        if (!modelName) {
                            alert("يرجى إدخال اسم الموديل أو اختياره من القائمة.");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            this.isSubmitting = false;
                            return;
                        }
                        const existingProd = allProducts.find(p => p.brand && p.brand.trim().toLowerCase() === modelName.toLowerCase());
                        if (existingProd) {
                            finalProductId = existingProd.id;
                            modelName = existingProd.brand;
                            originalPrice = existingProd.price || salePrice;
                        } else {
                            const newProdCode = await MotoDB.generateNextCode('products', 'P');
                            const newProdObj = {
                                code: newProdCode,
                                brand: modelName,
                                year: new Date().getFullYear(),
                                cc: typeVal,
                                price: salePrice,
                                supplierId: finalSupplierId,
                                notes: 'تمت إضافته تلقائياً أثناء تسجيل فاتورة بيع'
                            };
                            const stagedProduct = stageInvoiceRecord('products', newProdObj);
                            finalProductId = stagedProduct.id;
                            newlyCreatedProdId = stagedProduct.id;
                            allProducts.push({ ...stagedProduct });
                            originalPrice = salePrice;
                            pendingInvoiceActivities.push(["إضافة موديل", `إضافة موديل جديد تلقائياً أثناء البيع: ${modelName} (${newProdCode})`]);
                        }
                    } else {
                        finalProductId = Number(modelSelectVal);
                        const existingProd = allProducts.find(p => p.id === finalProductId);
                        if (existingProd) {
                            modelName = existingProd.brand;
                            originalPrice = existingProd.price || salePrice;
                        }
                    }

                    // 3. Create Unit directly
                    const dateStrNow = getLocalDateISO();
                    const newUnitObj = {
                        productId: finalProductId,
                        chassis: chassis,
                        motor: motor,
                        color: color,
                        cost: cost,
                        branch: branch,
                        branchUuid: window.BakryBranchIdentity?.uuidForName(branch) || null,
                        status: 'مباع',
                        createdFromSale: true,
                        soldPrice: salePrice,
                        soldDate: dateStrNow,
                        purchaseDate: purchaseDate,
                        supplierId: finalSupplierId
                    };
                    const stagedUnit = stageInvoiceRecord('units', newUnitObj);
                    const newUnitId = stagedUnit.id;
                    newlyCreatedUnitId = newUnitId;
                    allUnits.push({ ...stagedUnit });
                    pendingInvoiceActivities.push(["إضافة مكنة", `تسجيل مكنة جديدة برقم شاسيه (${chassis}) وماتور (${motor}) للموديل (${modelName}) أثناء البيع`]);

                    if (cost > 0) {
                        const txCode = await reserveInvoiceTxCode();
                        const nowObj = new Date();
                        const nowStr = nowObj.getFullYear() + '-' + String(nowObj.getMonth()+1).padStart(2,'0') + '-' + String(nowObj.getDate()).padStart(2,'0') + ' ' + String(nowObj.getHours()).padStart(2,'0') + ':' + String(nowObj.getMinutes()).padStart(2,'0');
                        const txObj = {
                            code: txCode,
                            date: nowStr,
                            type: 'صرف',
                            category: 'شراء بضاعة',
                            amount: cost,
                            description: `شراء مكنة موديل (${modelName}) شاسيه (${chassis}) من المورد (${supplierName}) - فرع (${branch})`,
                            refId: newUnitId,
                            user: currentRole === 'admin' ? 'Admin' : 'موظف مبيعات'
                        };
                        stageInvoiceRecord('transactions', txObj);
                    }

                    this.selectedUnitId = newUnitId;
                    this.selectedProductId = finalProductId;
                } else {
                    if (!this.selectedUnitId) {
                        alert("يرجى تحديد الدراجة البخارية المراد بيعها واختيار الشاسيه المتاح بالفرع، أو التبديل إلى (كتابة بيانات مكنة وشاسيه جديد مباشرة).");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }
                    const product = allProducts.find(p => p.id === this.selectedProductId);
                    originalPrice = product ? product.price : 0;
                }

                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];

                const saleId = MotoDB.makeCloudLocalId();
                let invoiceObj = {
                    id: saleId,
                    _cloudUuid: MotoDB.makeRecordUuid(),
                    _cloudRevision: 0,
                    invoiceNo: await MotoDB.generateNextInvoiceNo(),
                    customerId: finalCustomerId,
                    unitId: this.selectedUnitId,
                    unitCreatedFromSale: this.unitMode === 'direct',
                    type: type,
                    branch: branch,
                    branchUuid: window.BakryBranchIdentity?.uuidForName(branch) || null,
                    originalPrice: originalPrice,
                    salePrice: salePrice,
                    saleDate: dateStr,
                    notes: document.getElementById('sale-general-notes').value.trim(),
                    traffic_letter_status: 'pending',
                    traffic_letter_date: '',
                    traffic_letter_notes: ''
                };

                if (type === 'installment') {
                    const downpayment = window.BakryInstallmentEngine.roundMoney(Number(document.getElementById('sale-downpayment').value) || 0);
                    let months = Number(document.getElementById('sale-months').value) || 12;
                    let monthlyPayment = Number(document.getElementById('sale-monthly-payment').value) || 0;
                    const rate = Number(document.getElementById('sale-rate-input') ? document.getElementById('sale-rate-input').value : 0) || 0;
                    const remainingBeforeRate = Math.max(0, salePrice - downpayment);
                    const increaseAmount = window.BakryInstallmentEngine.roundMoney(remainingBeforeRate * (rate / 100));
                    const remainingAmount = window.BakryInstallmentEngine.roundMoney(remainingBeforeRate + increaseAmount);
                    const firstInstallmentDate = document.getElementById('sale-first-inst-date').value;
                    const calcMode = document.getElementById('sale-calc-mode')?.value || 'normal';
                    let scheduleResult;
                    try {
                        if (calcMode === 'custom') {
                            scheduleResult = window.BakryInstallmentEngine.custom(this.customInstallmentSchedule, remainingAmount);
                        } else if (calcMode === 'reverse') {
                            scheduleResult = window.BakryInstallmentEngine.byMonthly(remainingAmount, monthlyPayment, firstInstallmentDate);
                        } else {
                            scheduleResult = window.BakryInstallmentEngine.byMonths(remainingAmount, months, firstInstallmentDate);
                        }
                    } catch (scheduleError) {
                        throw new Error(`جدول الأقساط غير صالح: ${scheduleError.message}`);
                    }
                    months = scheduleResult.months;
                    monthlyPayment = scheduleResult.monthly;
                    const lastInstallment = scheduleResult.last;
                    const installmentSchedule = scheduleResult.schedule;

                    if (months > 120) {
                        alert("خطأ: مدة التقسيط كبيرة جداً (أكثر من 10 سنوات / 120 شهراً). يرجى زيادة قيمة القسط الشهري.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }
                    if (months <= 0) {
                        alert("خطأ: مدة التقسيط يجب أن تكون شهراً واحداً على الأقل.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }
                    if (!firstInstallmentDate) {
                        alert("خطأ: يرجى تحديد تاريخ أول قسط قبل حفظ الفاتورة.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    // Get buyer NID for conflict check
                    let buyerNid = '';
                    if (this.customerMode === 'direct') {
                        buyerNid = document.getElementById('sale-new-cust-nid').value.trim();
                    } else {
                        const bCust = allCustomers.find(c => c.id === finalCustomerId);
                        if (bCust) buyerNid = (App.Security.decrypt(bCust.nid) || bCust.nid || '').trim();
                    }

                    // All guarantor fields are optional. Preserve only the fields entered
                    // by the user, and validate a supplied national ID before any write.
                    const guarantorValues = {};
                    for (let number = 1; number <= 3; number++) {
                        const active = number <= this.guarantorsCount;
                        const read = field => active ? (document.getElementById(`g${number}-${field}`)?.value || '').trim() : '';
                        const values = {
                            name: read('name'), phone: read('phone'), nid: read('nid'),
                            address: read('address'), rel: read('rel')
                        };
                        if (values.nid && !/^\d{14}$/.test(values.nid)) {
                            throw new Error(`الرقم القومي للضامن ${number} يجب أن يكون 14 رقماً، أو اتركه فارغاً.`);
                        }
                        guarantorValues[number] = values;
                    }
                    const g1_name = guarantorValues[1].name, g1_phone = guarantorValues[1].phone, g1_nid = guarantorValues[1].nid, g1_address = guarantorValues[1].address, g1_rel = guarantorValues[1].rel;
                    const g2_name = guarantorValues[2].name, g2_phone = guarantorValues[2].phone, g2_nid = guarantorValues[2].nid, g2_address = guarantorValues[2].address, g2_rel = guarantorValues[2].rel;
                    const g3_name = guarantorValues[3].name, g3_phone = guarantorValues[3].phone, g3_nid = guarantorValues[3].nid, g3_address = guarantorValues[3].address, g3_rel = guarantorValues[3].rel;

                    // Duplicate-debt review was already completed once from a shared fresh SQLite snapshot during preflight.

                    invoiceObj = {
                        ...invoiceObj,
                        downpayment,
                        months,
                        monthlyPayment,
                        remainingAmount,
                        lastInstallment,
                        installmentScheduleType: calcMode,
                        installmentSchedule: installmentSchedule.map(item => ({ ...item })),
                        firstInstallmentDate,
                        g1_name, g1_phone: g1_phone ? App.Security.encrypt(g1_phone) : '', g1_nid: g1_nid ? App.Security.encrypt(g1_nid) : '', g1_address, g1_rel,
                        g2_name, g2_phone: g2_phone ? App.Security.encrypt(g2_phone) : '', g2_nid: g2_nid ? App.Security.encrypt(g2_nid) : '', g2_address, g2_rel,
                        g3_name, g3_phone: g3_phone ? App.Security.encrypt(g3_phone) : '', g3_nid: g3_nid ? App.Security.encrypt(g3_nid) : '', g3_address, g3_rel,
                        guaranteeNotes: document.getElementById('sale-guarantee-notes').value.trim()
                    };
                }

                // Prepare the invoice, stock transition, receipts and schedule in memory,
                // then commit all affected SQLite stores atomically as one user operation.
                const unit = allUnits.find(u => Number(u.id) === Number(this.selectedUnitId));
                if (!unit) throw new Error('تعذر العثور على الوحدة المختارة قبل حفظ الفاتورة.');
                const unitToSave = this.unitMode !== 'direct'
                    ? { ...unit, status: 'مباع', soldPrice: salePrice, soldDate: dateStr }
                    : unit;
                if (this.unitMode !== 'direct') stageInvoiceRecord('units', unitToSave, 'put');
                if (!cust) cust = allCustomers.find(c => Number(c.id) === Number(finalCustomerId));
                const prod = allProducts.find(p => Number(p.id) === Number(this.selectedProductId));
                const amountReceived = type === 'cash' ? salePrice : Number(invoiceObj.downpayment || 0);
                const txCategory = type === 'cash' ? 'مبيعات كاش' : 'مقدم قسط';
                const safeSalePrice = window.BakryInstallmentEngine.toMinor(salePrice);
                const safeReceived = window.BakryInstallmentEngine.toMinor(amountReceived);
                if (!Number.isFinite(salePrice) || salePrice <= 0 || !Number.isSafeInteger(safeSalePrice) || safeReceived < 0) {
                    throw new Error('بيانات سعر البيع أو المقدم غير صالحة؛ لم يتم تسجيل أي حركة مالية.');
                }
                if (type === 'cash' && safeReceived !== safeSalePrice) {
                    throw new Error('إيصال البيع النقدي يجب أن يساوي قيمة الفاتورة بالكامل؛ أوقفنا التسجيل قبل اعتماد أي حركة.');
                }
                if (type === 'installment') {
                    if (amountReceived < 0 || amountReceived > salePrice + 0.009) throw new Error('المقدم يجب أن يكون بين صفر وقيمة الفاتورة.');
                    const scheduleTotal = window.BakryInstallmentEngine.toMinor((invoiceObj.installmentSchedule || []).reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
                    const plannedBalance = window.BakryInstallmentEngine.toMinor(Number(invoiceObj.remainingAmount) || 0);
                    if (scheduleTotal !== plannedBalance) throw new Error('مجموع جدول الأقساط لا يطابق رصيد العقد المحسوب؛ راجع الجدول قبل الحفظ.');
                }
                const txCustName = cust ? cust.name : 'المشتري';
                const txDesc = `فاتورة بيع ${type === 'cash' ? 'كاش' : 'قسط'} رقم (${invoiceObj.invoiceNo}) للعميل (${txCustName}) - فرع (${branch}) - شاسيه: ${unit.chassis}`;
                const nowTime = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0') + ' ' + String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');

                stageInvoiceRecord('sales', invoiceObj);
                if (amountReceived > 0) {
                    const txObj = {
                        code: await reserveInvoiceTxCode(), date: nowTime, type: 'قبض', category: txCategory,
                        amount: amountReceived, description: txDesc, refId: saleId,
                        saleId: Number(saleId), customerId: Number(finalCustomerId),
                        sourceKind: 'sale-initial-payment', sourceId: String(saleId),
                        user: currentRole === 'admin' ? 'Admin' : 'موظف مبيعات',
                        paymentMethod: document.getElementById('sale-payment-method').value || 'نقدي'
                    };
                    stageInvoiceRecord('transactions', txObj);
                }

                if (type === 'installment') {
                    const installmentRows = (invoiceObj.installmentSchedule || []).map(item => ({
                        saleId, customerId: finalCustomerId,
                        installmentNumber: Number(item.installmentNumber),
                        amount: window.BakryInstallmentEngine.roundMoney(item.amount),
                        dueDate: item.dueDate, status: 'pending', paidAmount: 0, paidDate: null, notes: ''
                    }));
                    installmentRows.forEach(row => stageInvoiceRecord('installments', row));
                }

                await MotoDB.commitBusinessBundle(pendingInvoiceWrites, {
                    details: `تسجيل فاتورة البيع ${invoiceObj.invoiceNo} وربط العميل والمخزون والخزينة والأقساط داخل معاملة SQLite واحدة.`
                });
                invoiceBundleCommitted = true;
                App.showDesktopToast?.('تم تسجيل فاتورة بيع', `${invoiceObj.invoiceNo} — ${salePrice.toLocaleString('ar-EG')} ج.م`, { kind: 'success', category: 'sales' });
                if (this.unitMode !== 'direct') Object.assign(unit, unitToSave);

                // Activity and backup follow the committed invoice. A slow backup must
                // not keep the cashier waiting or make a saved invoice appear to fail.
                for (const activity of pendingInvoiceActivities) {
                    try { App.logActivity(activity[0], activity[1]); } catch (activityError) { console.warn('تعذر تسجيل نشاط إضافي بعد حفظ الفاتورة:', activityError); }
                }
                try { App.logActivity("تسجيل فاتورة بيع", `بيع دراجة بخارية (${prod ? prod.brand : ''}) شاسيه (${unit.chassis}) للعميل (${txCustName}) بمبلغ (${salePrice.toLocaleString('ar-EG')} ج.م)`); }
                catch (activityError) { console.warn('تعذر تسجيل نشاط الفاتورة بعد حفظها:', activityError); }
                Promise.resolve().then(() => App.saveAutoBackup()).catch(backupError => {
                    console.warn('الفاتورة محفوظة بنجاح، لكن النسخ الاحتياطي التلقائي لم يكتمل:', backupError);
                    window.App?.showToast?.('تم حفظ الفاتورة؛ تعذر إكمال النسخة الاحتياطية التلقائية.', 'warning');
                });

                // Sale completed successfully - do not rollback committed entities.
                newlyCreatedCustId = newlyCreatedUnitId = newlyCreatedProdId = newlyCreatedSupId = null;

                // Restore button state
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = originalBtnHtml;
                }
                this.isSubmitting = false;

                // Prompt user to print invoice immediately
                if (await BakryDialogs.confirm(`تم تسجيل الفاتورة رقم ${invoiceObj.invoiceNo} بنجاح! هل تريد فتح وطباعة الفاتورة التفصيلية الآن؟`)) {
                    this.switchSubTab('log');
                    this.viewInvoice(saleId);
                } else {
                    this.switchSubTab('log');
                }
                
                // Clear the form fields after successful submission
                this.resetForm();

            } catch (err) {
                // A failed atomic commit persists none of the staged rows. The finally
                // block removes their temporary in-memory mirrors without DB deletes.
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = originalBtnHtml;
                }
                this.isSubmitting = false;
                console.error("Invoice submission error:", err);
                alert("حدث خطأ أثناء حفظ الفاتورة: " + (err && err.message ? err.message : err));
            } finally {
                // Also clean up when validation returns early after staging. Never roll
                // back data after SQLite has committed the invoice bundle successfully.
                if (!invoiceBundleCommitted) {
                    if (newlyCreatedUnitId) { const index = allUnits.findIndex(row => Number(row.id) === Number(newlyCreatedUnitId)); if (index !== -1) allUnits.splice(index, 1); }
                    if (newlyCreatedProdId) { const index = allProducts.findIndex(row => Number(row.id) === Number(newlyCreatedProdId)); if (index !== -1) allProducts.splice(index, 1); }
                    if (newlyCreatedSupId) { const index = allSuppliers.findIndex(row => Number(row.id) === Number(newlyCreatedSupId)); if (index !== -1) allSuppliers.splice(index, 1); }
                    if (newlyCreatedCustId) { const index = allCustomers.findIndex(row => Number(row.id) === Number(newlyCreatedCustId)); if (index !== -1) allCustomers.splice(index, 1); }
                }
            }
        },

        // Sales Log Table Search
        prevSalesLogPage: function(){if(this.salesLogPage>1){this.salesLogPage--;this.renderSalesLogPage();}},
        nextSalesLogPage: function(){if(this.salesLogPage<Math.ceil(this._salesLogRows.length/this.salesLogPageSize)){this.salesLogPage++;this.renderSalesLogPage();}},
        renderSalesLogPage: function(){
            const tableBody=document.getElementById('sales-log-table-body');if(!tableBody)return;const maps=this._salesLogMaps||{};const total=this._salesLogRows.length,pages=Math.max(1,Math.ceil(total/this.salesLogPageSize));this.salesLogPage=Math.min(Math.max(1,this.salesLogPage),pages);const start=(this.salesLogPage-1)*this.salesLogPageSize,items=this._salesLogRows.slice(start,start+this.salesLogPageSize);tableBody.replaceChildren();if(!items.length)tableBody.innerHTML='<tr><td colspan="9" class="text-center text-muted">لا توجد فواتير مطابقة.</td></tr>';items.forEach(s=>{const cust=maps.customers.get(Number(s.customerId)),unit=maps.units.get(Number(s.unitId)),prod=unit?maps.products.get(Number(unit.productId)):null;const tr=document.createElement('tr');tr.innerHTML=`<td><strong>${s.invoiceNo||''}</strong></td><td>${window.BakryDateFields?.formatDate(s.saleDate)||s.saleDate||''}</td><td>${cust?.name||'عميل غير مسجل'}</td><td><span class="text-xs">${s.branch||'-'}</span></td><td>${prod?.brand||'-'}</td><td><span class="text-xs text-cyan font-bold">${unit?.chassis||'-'}</span></td><td><span class="badge-status ${s.type==='cash'?'cyan':'success'}">${s.type==='cash'?'كاش نقدي':'تقسيط قسط'}</span></td><td class="font-bold text-orange">${Number(s.salePrice||0).toLocaleString('ar-EG')} ج.م</td><td class="actions-col"><div class="action-buttons"><button class="btn btn-secondary btn-icon-only btn-edit-row allow-acc-edit" onclick="App.Sales.openEditSaleModal(${s.id})" title="تعديل الفاتورة" data-permission="edit"><i class="fa-solid fa-edit text-orange"></i></button><button class="btn btn-secondary btn-icon-only" onclick="App.Sales.viewMiniInvoice(${s.id})" title="طباعة الفاتورة المصغرة"><i class="fa-solid fa-receipt text-cyan"></i></button><button class="btn btn-secondary btn-icon-only" onclick="App.Sales.viewInvoice(${s.id})" title="عرض الفاتورة التفصيلية والطباعة"><i class="fa-solid fa-file-invoice text-orange"></i></button><button class="btn btn-danger btn-icon-only btn-delete-row allow-acc-delete" onclick="App.Sales.deleteInvoice(${s.id})" title="مرتجع الفاتورة وإلغاء العقد" data-permission="write"><i class="fa-solid fa-rotate-left"></i></button><button class="btn btn-danger btn-icon-only allow-acc-delete" onclick="App.Sales.cancelInvoiceCompletely(${s.id})" title="إلغاء شامل للفاتورة وجميع حركاتها" data-permission="admin"><i class="fa-solid fa-file-circle-xmark"></i></button></div></td>`;tableBody.appendChild(tr);});const info=document.getElementById('sales-log-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} فاتورة — صفحة ${this.salesLogPage} من ${pages}`:'عرض 0 من 0 فاتورة';const p=document.getElementById('sales-log-prev'),n=document.getElementById('sales-log-next');if(p)p.disabled=this.salesLogPage===1;if(n)n.disabled=this.salesLogPage===pages;App.applyPermissions();
        },
        searchSalesLog: async function() {
            const term = document.getElementById('sales-log-search-term').value.trim().toLowerCase();
            const filterBranch = document.getElementById('sales-log-filter-branch').value;
            const tableBody = document.getElementById('sales-log-table-body');

            // Sort the full invoice history only when its SQLite store revision changes.
            // Search/branch changes reuse this sorted snapshot instead of sorting every time.
            const salesRevision = App.PageData?.version?.('sales') ?? -1;
            if (!this._salesLogSortedCache || this._salesLogSortedCache.revision !== salesRevision) {
                const sales = await (App.PageData?.get('sales') || MotoDB.getAll('sales'));
                this._salesLogSortedCache = {
                    revision: salesRevision,
                    rows: [...sales].sort((a, b) => Number(b.id) - Number(a.id))
                };
            }
            const customersById = new Map(allCustomers.map(customer => [Number(customer.id), customer]));
            const unitsById = new Map(allUnits.map(unit => [Number(unit.id), unit]));
            const productsById = new Map(allProducts.map(product => [Number(product.id), product]));
            let filtered = this._salesLogSortedCache.rows;

            if (filterBranch !== 'all') filtered = filtered.filter(s => s.branch === filterBranch);
            if (term) {
                filtered = filtered.filter(s => {
                    const cust = customersById.get(Number(s.customerId));
                    const custName = cust ? String(cust.name || '').toLowerCase() : '';
                    const unit = unitsById.get(Number(s.unitId));
                    const chassis = unit ? String(unit.chassis || '').toLowerCase() : '';
                    const motor = unit ? String(unit.motor || '').toLowerCase() : '';
                    const invoiceNo = String(s.invoiceNo || '').toLowerCase();
                    const branchName = String(s.branch || '').toLowerCase();
                    return invoiceNo.includes(term) || custName.includes(term) || branchName.includes(term) || chassis.includes(term) || motor.includes(term);
                });
            }

            if (tableBody) tableBody.replaceChildren();
            this._salesLogRows = filtered;
            this._salesLogMaps = { customers: customersById, units: unitsById, products: productsById };
            this.salesLogPage = 1;
            this.renderSalesLogPage();
        },

        reverseDownpaymentVoucher: async function(transactionId, adminPassword) {
            if (currentRole !== 'admin' && currentRole !== 'accounting') {
                await BakryDialogs.alert('غير مسموح بعكس سند المقدم.');
                return false;
            }
            if (!App.Auth?.checkPasswordMatch?.('admin', adminPassword)) {
                await BakryDialogs.alert('كلمة مرور المدير غير صحيحة. لم يتم تغيير أي بيانات.');
                return false;
            }
            const previewTx = await MotoDB.getById('transactions', transactionId);
            if (!previewTx || String(previewTx.category || '') !== 'مقدم قسط' ||
                String(previewTx.type || previewTx.transactionType || '') !== 'قبض') {
                await BakryDialogs.alert('هذا المسار مخصص لإيصال قبض مقدم قسط واحد.');
                return false;
            }
            const previewSaleId = Number(previewTx.saleId || previewTx.refId);
            if (!Number.isSafeInteger(previewSaleId) || previewSaleId <= 0 ||
                (previewTx.refId != null && Number(previewTx.refId) !== previewSaleId)) {
                await BakryDialogs.alert('إيصال المقدم لا يحمل رابط عقد مباشرًا وصحيحًا؛ راجعه يدويًا.');
                return false;
            }
            const previewSale = await MotoDB.getById('sales', previewSaleId);
            if (!previewSale || String(previewSale.type || '') !== 'installment') {
                await BakryDialogs.alert('إيصال المقدم غير مرتبط بعقد تقسيط قائم؛ لم يتم تغيير أي بيانات.');
                return false;
            }
            if (!await BakryDialogs.confirm(
                `عكس إيصال مقدم قسط واحد: ${previewTx.code || previewTx.id}\nالفاتورة: ${previewSale.invoiceNo || previewSale.id}\nالقيمة: ${Number(previewTx.amount || 0).toLocaleString('ar-EG')} ج.م\nسيُخفض المقدم المسجل ويُعاد توزيع المتبقي على الأقساط غير المحصلة فقط. يشترط عدم وجود أقساط محصلة، وتطابق جميع إيصالات المقدم مع المقدم المسجل. سيظل الإيصال الأصلي محفوظًا ويُسجل صرف عكسي للخزنة.\nهل تريد المتابعة؟`
            )) return false;

            let committed = false;
            let result = null;
            try {
                await MotoDB._withUserMutationLock(async () => {
                    MotoDB._assertUserWriteAllowed();
                    const tx = await MotoDB.getById('transactions', transactionId);
                    if (!tx || String(tx.category || '') !== 'مقدم قسط' ||
                        String(tx.type || tx.transactionType || '') !== 'قبض' ||
                        Number(tx.saleId || tx.refId) !== previewSaleId ||
                        (tx.saleId != null && Number(tx.saleId) !== previewSaleId) ||
                        (tx.refId != null && Number(tx.refId) !== previewSaleId) ||
                        Number(tx._cloudRevision || 0) !== Number(previewTx._cloudRevision || 0) ||
                        Math.round(Number(tx.amount || 0) * 100) !== Math.round(Number(previewTx.amount || 0) * 100) ||
                        (tx.reversedAt || tx.reversedByTransactionId)) {
                        throw new Error('إيصال المقدم تغير أو سبق عكسه؛ أعد فحص الفاتورة.');
                    }
                    const sale = await MotoDB.getById('sales', previewSaleId);
                    if (!sale || String(sale.type || '') !== 'installment') throw new Error('عقد التقسيط لم يعد متاحًا.');
                    if (Number(sale._cloudRevision || 0) !== Number(previewSale._cloudRevision || 0)) {
                        throw new Error('تغير عقد التقسيط بعد عرض تأكيد العملية؛ أعد فتح الفاتورة قبل العكس.');
                    }
                    const [transactions, allInstallments] = await Promise.all([
                        MotoDB.getAll('transactions'),
                        MotoDB.getAll('installments')
                    ]);
                    const reversalIds = new Set(transactions
                        .filter(row => Number(row.reversalOfTransactionId) > 0)
                        .map(row => Number(row.reversalOfTransactionId)));
                    const linkedDepositRows = transactions.filter(row =>
                        String(row.category || '') === 'مقدم قسط' &&
                        (Number(row.saleId) === previewSaleId || Number(row.refId) === previewSaleId)
                    );
                    if (linkedDepositRows.some(row =>
                        (row.saleId != null && Number(row.saleId) !== previewSaleId) ||
                        (row.refId != null && Number(row.refId) !== previewSaleId)
                    )) {
                        throw new Error('توجد حركة مقدم بمراجع متعارضة مع رقم العقد؛ لم نغيّر أي بيانات.');
                    }
                    const unsupportedDepositMovements = linkedDepositRows.filter(row => {
                        const type = String(row.type || row.transactionType || '');
                        const isRecordedReversal = type === 'صرف' &&
                            (String(row.sourceKind || row.source_kind || '') === 'sale-initial-payment-reversal' ||
                             Number(row.reversalOfTransactionId) > 0);
                        return !['قبض','صرف'].includes(type) || (type === 'صرف' && !isRecordedReversal);
                    });
                    if (unsupportedDepositMovements.length) {
                        throw new Error('توجد حركة مقدم غير مفهومة أو غير موثقة كعكس سابق؛ يلزم فحص يدوي قبل المتابعة.');
                    }
                    // Count only live cash receipts. Reversal vouchers remain in
                    // the audit trail but must not be subtracted from the active
                    // deposit total a second time on a later receipt reversal.
                    const linkedDeposits = linkedDepositRows.filter(row =>
                        String(row.type || row.transactionType || '') === 'قبض' &&
                        !row.reversedAt && !row.reversedByTransactionId &&
                        !reversalIds.has(Number(row.id))
                    );
                    const engine = window.BakryInstallmentEngine;
                    const toCents = value => {
                        const number = Number(value);
                        if (!Number.isFinite(number) || number < 0) throw new Error('توجد قيمة مالية سالبة أو غير صالحة.');
                        return engine.toMinor(number);
                    };
                    const oldDownpaymentCents = toCents(sale.downpayment || 0);
                    const recordedDepositCents = linkedDeposits.reduce((sum, row) =>
                        sum + toCents(row.amount || 0), 0);
                    if (recordedDepositCents !== oldDownpaymentCents) {
                        throw new Error('إجمالي إيصالات المقدم النشطة لا يطابق المقدم المسجل في الفاتورة؛ يلزم فحص يدوي قبل العكس.');
                    }
                    if (!linkedDeposits.some(row => Number(row.id) === Number(tx.id))) {
                        throw new Error('الإيصال المحدد ليس ضمن إيصالات المقدم النشطة لهذا العقد.');
                    }
                    const selectedCents = toCents(tx.amount);
                    if (selectedCents <= 0 || selectedCents > oldDownpaymentCents) {
                        throw new Error('قيمة إيصال المقدم المحدد غير صالحة للعكس.');
                    }
                    const installmentRows = allInstallments
                        .filter(row => Number(row.saleId) === previewSaleId)
                        .sort((a,b) => Number(a.installmentNumber) - Number(b.installmentNumber));
                    if (!installmentRows.length) throw new Error('لا يوجد جدول أقساط مرتبط بالعقد؛ أوقفنا العكس.');
                    if (installmentRows.some(row =>
                        toCents(row.paidAmount || 0) > 0 ||
                        !['pending','unpaid','overdue'].includes(String(row.status || '').toLowerCase())
                    )) {
                        throw new Error('تم تحصيل قسط واحد أو أكثر؛ لا يمكن تغيير المقدم تلقائيًا بعد بدء التحصيل. راجع العقد يدويًا.');
                    }
                    const salePriceCents = toCents(sale.salePrice);
                    if (oldDownpaymentCents > salePriceCents) throw new Error('المقدم المسجل أكبر من قيمة الفاتورة.');
                    const oldDebtCents = salePriceCents - oldDownpaymentCents;
                    const scheduleCents = installmentRows.map(row => toCents(row.amount));
                    const oldScheduleTotal = scheduleCents.reduce((sum,value) => sum + value, 0);
                    if (oldScheduleTotal !== oldDebtCents || toCents(sale.remainingAmount || 0) !== oldDebtCents) {
                        throw new Error('إجمالي جدول الأقساط أو المتبقي لا يطابق قيمة العقد بعد المقدم؛ لم يتم تعديل أي رصيد.');
                    }
                    const newDownpaymentCents = oldDownpaymentCents - selectedCents;
                    const newDebtCents = salePriceCents - newDownpaymentCents;
                    if (oldScheduleTotal <= 0 || newDebtCents <= 0) {
                        throw new Error('لا يمكن إعادة توزيع قيمة العقد على جدول الأقساط الحالي.');
                    }

                    const savedSchedule = Array.isArray(sale.installmentSchedule) ? sale.installmentSchedule : [];
                    const scheduleItems = installmentRows.map((row,index) => {
                        const saved = savedSchedule.find(item =>
                            Number(item.installmentNumber) === Number(row.installmentNumber)
                        ) || {};
                        return {
                            installmentNumber: Number(row.installmentNumber),
                            amount: engine.fromMinor(scheduleCents[index]),
                            dueDate: String(row.dueDate || saved.dueDate || ''),
                            locked: saved.locked === true || row.locked === true
                        };
                    });
                    if (typeof engine.redistributeKeepingLocked !== 'function') {
                        throw new Error('محرك الحفاظ على الأقساط المثبتة غير متاح؛ أوقفنا عكس المقدم لحماية التوزيع اليدوي.');
                    }
                    const firstDate = String(
                        sale.firstInstallmentDate ||
                        scheduleItems[0]?.dueDate ||
                        new Date().toISOString().slice(0,10)
                    );
                    const distribution = engine.redistributeKeepingLocked(
                        engine.fromMinor(newDebtCents), scheduleItems, firstDate
                    );
                    if (!Array.isArray(distribution?.schedule) ||
                        distribution.schedule.length !== installmentRows.length ||
                        distribution.schedule.reduce((sum,item) => sum + toCents(item.amount), 0) !== newDebtCents) {
                        throw new Error('توزيع الأقساط الناتج لا يطابق إجمالي المديونية الجديدة؛ لم يتم اعتماد أي تغيير.');
                    }
                    const updatedInstallments = installmentRows.map((row,index) => ({
                        ...row,
                        amount: engine.fromMinor(toCents(distribution.schedule[index].amount)),
                        dueDate: String(distribution.schedule[index].dueDate || row.dueDate || ''),
                        paidAmount: 0,
                        paidDate: null
                    }));
                    const updatedSale = {
                        ...sale,
                        downpayment: engine.fromMinor(newDownpaymentCents),
                        remainingAmount: engine.fromMinor(newDebtCents),
                        monthlyPayment: updatedInstallments[0].amount,
                        lastInstallment: updatedInstallments[updatedInstallments.length - 1].amount,
                        installmentSchedule: updatedInstallments.map(row => {
                            const previous = savedSchedule.find(item =>
                                Number(item.installmentNumber) === Number(row.installmentNumber)
                            ) || {};
                            return {
                                ...previous,
                                installmentNumber: Number(row.installmentNumber),
                                amount: Number(row.amount),
                                dueDate: String(row.dueDate || previous.dueDate || '')
                            };
                        })
                    };
                    const reversalId = Number(MotoDB.makeCloudLocalId());
                    const now = new Date().toISOString();
                    const updatedOriginal = {
                        ...tx,
                        reversedAt: now,
                        reversedByTransactionId: reversalId,
                        reversalReason: 'عكس إيصال مقدم قسط منفرد بكلمة مرور المدير',
                        reversedByRole: currentRole || 'admin'
                    };
                    const reversal = {
                        id: reversalId,
                        code: await MotoDB.generateNextTxCode(),
                        date: now,
                        type: 'صرف',
                        category: 'مقدم قسط',
                        amount: engine.fromMinor(selectedCents),
                        description: `عكس إيصال المقدم ${tx.code || tx.id} — فاتورة (${sale.invoiceNo || sale.id})`,
                        refId: previewSaleId,
                        saleId: previewSaleId,
                        customerId: Number(sale.customerId),
                        reversalOfTransactionId: Number(tx.id),
                        sourceKind: 'sale-initial-payment-reversal',
                        sourceId: String(tx.id),
                        user: currentRole || 'admin',
                        paymentMethod: tx.paymentMethod || 'نقدي',
                        _cloudUuid: MotoDB.makeRecordUuid(),
                        _cloudRevision: 0
                    };
                    const backup = await App.TreasuryReconciliation?._createVerifiedCleanupBackup?.();
                    if (!backup?.sqlite_snapshot?.saved) {
                        throw new Error('لم يتم إنشاء نسخة SQLite احتياطية موثقة؛ لم نعكس الإيصال.');
                    }
                    const additionalUpdates = [
                        { store: 'transactions', row: updatedOriginal, expectedCloudRevision: Number(tx._cloudRevision || 0) },
                        ...updatedInstallments.map(row => ({
                            store: 'installments', row,
                            expectedCloudRevision: Number(installmentRows.find(item => Number(item.id) === Number(row.id))?._cloudRevision || 0)
                        }))
                    ];
                    await MotoDB._applyInstallmentScheduleChangeUnlocked({
                        sale: updatedSale,
                        expectedSaleRevision: Number(sale._cloudRevision || 0),
                        expectedInstallmentRows: installmentRows,
                        deleteInstallments: [],
                        installments: [],
                        additionalUpdates,
                        additionalTransactions: [{ store: 'transactions', row: reversal }],
                        auditDetails: `عكس إيصال المقدم ${tx.code || tx.id} للفاتورة ${sale.invoiceNo || sale.id}: تقليل المقدم وإعادة توزيع المتبقي على ${updatedInstallments.length} قسط غير محصل، مع الاحتفاظ بالإيصال الأصلي وربط سند صرف عكسي.`
                    });
                    result = { sale: updatedSale, reversal, original: updatedOriginal };
                    committed = true;
                });
            } catch (error) {
                await BakryDialogs.alert(committed
                    ? 'تم عكس إيصال المقدم، لكن حدث خطأ بعد الحفظ: ' + (error?.message || error)
                    : 'تعذر عكس إيصال المقدم: ' + (error?.message || error) + '\\nلم يتم اعتماد أي تغيير مالي.');
                return committed;
            }
            if (!committed || !result) return false;
            try { App.logActivity('عكس إيصال مقدم قسط', `تم عكس ${result.original.code || result.original.id} وتحديث المقدم وجدول الأقساط ذريًا.`); }
            catch (error) { console.warn('تعذر تسجيل ملخص عكس المقدم بعد الحفظ:', error); }
            try { await App.saveAutoBackup(); }
            catch (error) { console.warn('تم عكس المقدم، لكن تعذر تحديث النسخة الاحتياطية اللاحقة:', error); }
            App.invalidateDataSnapshot?.('sales');
            App.invalidateDataSnapshot?.('installments');
            App.invalidateDataSnapshot?.('transactions');
            try {
                await App.Accounting?.updateSafeMetrics?.();
                await App.Accounting?.renderTransactions?.(true);
            } catch (error) { console.warn('تم عكس المقدم، لكن تعذر تحديث عرض الخزنة فورًا:', error); }
            await BakryDialogs.alert('تم عكس إيصال المقدم المحدد وتحديث المقدم والأقساط غير المحصلة. تم الاحتفاظ بالسند الأصلي.');
            return true;
        },

        cancelInvoiceCompletely: async function(saleId) {
            if (currentRole !== 'admin') { alert('الإلغاء الشامل للفواتير متاح لمدير النظام (Admin) فقط.'); return; }
            const normalizedSaleId=Number(saleId);
            if(!Number.isSafeInteger(normalizedSaleId)||normalizedSaleId<=0){alert('معرّف الفاتورة غير صالح.');return;}
            try {
                const sale=await MotoDB.getById('sales',normalizedSaleId);
                if(!sale){alert('الفاتورة غير موجودة أو سبق إلغاؤها.');return;}
                const [sales,installments,transactions,notes,saleGuarantors,traffic,cases,customers,unit]=await Promise.all([
                    MotoDB.getAll('sales'),MotoDB.getAll('installments'),MotoDB.getAll('transactions'),MotoDB.getAll('collection_notes'),
                    MotoDB.getAll('sale_guarantors'),MotoDB.getAll('traffic'),MotoDB.getAll('cases_records'),MotoDB.getAll('customers'),
                    sale.unitId?MotoDB.getById('units',sale.unitId):Promise.resolve(null)
                ]);
                const duplicateNo=sales.filter(row=>String(row.invoiceNo||'').trim().toUpperCase()===String(sale.invoiceNo||'').trim().toUpperCase());
                if(duplicateNo.length!==1||Number(duplicateNo[0].id)!==normalizedSaleId) throw new Error('رقم الفاتورة غير فريد؛ أوقفنا الإلغاء الشامل لحماية الحركات المالية.');
                const saleInsts=installments.filter(row=>Number(row.saleId)===normalizedSaleId);
                const installmentIds=new Set(saleInsts.map(row=>Number(row.id)));
                const saleNotes=notes.filter(row=>Number(row.saleId)===normalizedSaleId||installmentIds.has(Number(row.installmentId)));
                const saleGuarantorRows=saleGuarantors.filter(row=>Number(row.saleId)===normalizedSaleId);
                const linkedTraffic=traffic.filter(row=>Number(row.saleId)===normalizedSaleId);
                const linkedCases=cases.filter(row=>String(row.partyType||'')==='guarantor'&&Number(row.linkedSaleId)===normalizedSaleId);
                if(sale.unitId&&!unit) throw new Error('الدراجة المرتبطة بالفاتورة غير موجودة؛ لم ننفذ الإلغاء لحماية المخزون.');
                if(unit&&sales.some(row=>Number(row.id)!==normalizedSaleId&&Number(row.unitId)===Number(unit.id))) throw new Error('الدراجة مرتبطة بفاتورة أخرى؛ أوقفنا الإلغاء.');
                const directTransactions=transactions.filter(tx=>{
                    const directSale=Number(tx.saleId)===normalizedSaleId||(['مبيعات كاش','مقدم قسط','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل'].includes(String(tx.category||''))&&Number(tx.refId)===normalizedSaleId);
                    const directInstallment=installmentIds.has(Number(tx.installmentId))||(['قسط شهري','عكس تحصيل قسط'].includes(String(tx.category||''))&&installmentIds.has(Number(tx.refId)));
                    return directSale||directInstallment;
                });
                const legacyResolution=window.BakryTreasuryReconciliationEngine?.resolveLegacyInvoiceTransactions({sale,sales,installments,transactions,customers})||{transactions:[],ambiguous:[{reason:'محرك التحقق من الحركات التاريخية غير متاح.'}],customerName:''};
                if(legacyResolution.ambiguous.length) throw new Error(`توجد ${legacyResolution.ambiguous.length} حركة تاريخية غير محسومة. راجع تسوية الخزينة أولًا؛ لم يتم تغيير أي بيانات.`);
                const legacyTransactions=legacyResolution.transactions.filter(tx=>!directTransactions.some(existing=>Number(existing.id)===Number(tx.id)));
                const allTransactions=[...directTransactions,...legacyTransactions];
                const receipts=new Set(['مبيعات كاش','مقدم قسط','قسط شهري']);
                const reversals=new Set(['عكس تحصيل قسط','عكس مقدم بيع','رد مقدم بيع','مرتجع تحصيل','استرداد عميل','مرتجع فاتورة']);
                let receiptTotal=0,reversalTotal=0;
                for(const tx of allTransactions){
                    const category=String(tx.category||''),type=String(tx.type||tx.transactionType||''),amount=Number(tx.amount);
                    if(!Number.isFinite(amount)||amount<0) throw new Error(`مبلغ الحركة ${tx.code||tx.id} غير صالح؛ أوقفنا الإلغاء.`);
                    if(receipts.has(category)){if(type!=='قبض')throw new Error(`نوع حركة ${tx.code||tx.id} غير متوافق؛ أوقفنا الإلغاء.`);receiptTotal+=amount;}
                    else if(reversals.has(category)){if(type!=='صرف')throw new Error(`نوع حركة ${tx.code||tx.id} غير متوافق؛ أوقفنا الإلغاء.`);reversalTotal+=amount;}
                    else throw new Error(`الحركة ${tx.code||tx.id} غير مصنفة ماليًا؛ لن نحذفها بالتخمين.`);
                }
                const paidInstallments=saleInsts.filter(row=>String(row.status||'').toLowerCase()==='paid'||Number(row.paidAmount||0)>0).length;
                const customer=customers.find(row=>Number(row.id)===Number(sale.customerId));
                const unitText=unit?`\nالدراجة: ${unit.chassis||unit.chassisNumber||'—'} — الموتور: ${unit.motor||unit.motorNumber||'—'}`:'\nلا توجد قطعة مخزون مرتبطة بالفاتورة.';
                const preview=[
                    `إلغاء شامل نهائي للفاتورة ${sale.invoiceNo||normalizedSaleId}`,
                    `العميل: ${customer?.name||'غير محدد'} — ${sale.type==='installment'?'تقسيط':'كاش'}`,
                    `إجمالي المقبوضات المسجلة: ${receiptTotal.toLocaleString('ar-EG')} ج.م`,
                    `إجمالي عكوسات/ردود سابقة: ${reversalTotal.toLocaleString('ar-EG')} ج.م`,
                    `حركات الخزينة التي ستحذف بالكامل: ${allTransactions.length}`,
                    `الأقساط التي ستحذف: ${saleInsts.length} (منها ${paidInstallments} مسدد/مسدد جزئيًا)`,
                    `ملاحظات التحصيل ووعود السداد التي ستحذف: ${saleNotes.length}`,
                    `روابط الضامنين الخاصة بالفاتورة: ${saleGuarantorRows.length}`,
                    `سجلات القضايا/المرور التي سيُفك ارتباطها مع الاحتفاظ ببياناتها: ${linkedCases.length+linkedTraffic.length}`,
                    unitText,
                    '',
                    'سيتم حذف كل حركة خزينة مرتبطة بهذه الفاتورة بما فيها المقدم والتحصيلات وعكوساتها، وليس تسجيل سند رد جديد. لن يبقى للفواتير القديمة أثر مالي نشط في الخزينة.',
                    'ستعود الدراجة إلى المخزون. ستبقى بيانات العميل والضامنين والدراجة والشاسيه والموتور محفوظة. وسيُحفظ سجل تدقيق داخلي كامل للعملية فقط.',
                    'رقم الفاتورة الملغاة سيظل محجوزًا ولن يُعاد استخدامه.',
                    '',
                    'لا يمكن التراجع عن الإلغاء من هذه الشاشة. هل تريد المتابعة؟'
                ].join('\n');
                const password=await BakryDialogs.password('للإلغاء الشامل: أدخل كلمة مرور مدير النظام.');
                if(password===null)return;
                if(password!==PWD_CONFIG.admin){alert('كلمة مرور Admin غير صحيحة. لم يتم تغيير أي بيانات.');return;}
                if(!await BakryDialogs.confirm(preview))return;
                const cancelledAt=new Date().toISOString();
                const cancelToken=`FC-${normalizedSaleId}-${MotoDB.makeRecordUuid()}`;
                const unitForCancel=unit?{...unit,status:'متاح',soldPrice:null,soldDate:null,saleId:null,soldSaleId:null,soldInvoiceNo:null}:null;
                const result=await MotoDB.cancelSaleInvoiceCompletely({sale,installments:saleInsts,transactions:directTransactions,legacyTransactions,collectionNotes:saleNotes,saleGuarantors:saleGuarantorRows,linkedCases,linkedTraffic,unit:unitForCancel,cancelToken,cancelledAt});
                if(unitForCancel){const cached=allUnits.find(row=>Number(row.id)===Number(unitForCancel.id));if(cached)Object.assign(cached,unitForCancel);}
                App.logActivity('إلغاء شامل للفاتورة',`تم إلغاء ${sale.invoiceNo} بالكامل وحذف ${result.deletedTransactions} حركة خزينة و${result.deletedInstallments} قسط و${result.deletedCollectionNotes} ملاحظة/وعد سداد. حُفظت بيانات العميل والضامنين والدراجة في سجل التدقيق.`);
                // User-managed backups: no forced full backup during invoice cancellation.
                await App.Accounting?.updateSafeMetrics?.();
                alert(`تم الإلغاء الشامل بنجاح.\n\nحركات الخزينة المحذوفة: ${result.deletedTransactions}\nالأقساط المحذوفة: ${result.deletedInstallments}\nملاحظات ووعود السداد المحذوفة: ${result.deletedCollectionNotes}\nالدراجة: ${result.restoredUnitId?'أعيدت للمخزون ومتاحة':'لا توجد قطعة مرتبطة'}\nرقم الفاتورة ${sale.invoiceNo} محجوز ولن يُعاد استخدامه.\nتم حفظ سجل التدقيق والاحتفاظ بملف العميل والضامنين.`);
                if(document.getElementById('sales-page')?.classList.contains('active')) await this.searchSalesLog();
            } catch(error) {
                alert('فشل الإلغاء الشامل: '+(error?.message||error)+'\nلم يتم اعتماد حذف أو تعديل جزئي؛ قاعدة البيانات بقيت على حالتها السابقة.');
            }
        },

        deleteInvoice: async function(saleId, options = {}) {
            const treasuryPasswordVerified = options.fromTreasuryReview === true &&
                options.adminPassword !== undefined && options.adminPassword !== null &&
                Boolean(App.Auth?.checkPasswordMatch?.('admin', String(options.adminPassword)));
            if (currentRole !== 'admin' && !treasuryPasswordVerified) {
                alert('مرتجع الفواتير وإلغاء العقود متاحان للمدير أو للمحاسب بعد التحقق من كلمة مرور المدير.');
                return;
            }
            let normalizedSaleId = Number(saleId);
            if (!Number.isSafeInteger(normalizedSaleId) || normalizedSaleId <= 0) {
                alert('معرّف الفاتورة غير صالح؛ لم يتم تغيير أي بيانات.');
                return;
            }
            try {
                let sale = await MotoDB.getById('sales', normalizedSaleId);
                if (!sale) { alert('الفاتورة غير موجودة أو سبق إلغاؤها.'); return; }
                const customerId = Number(sale.customerId);
                const customerInvoices = (await MotoDB.getAll('sales'))
                    .filter(row => Number(row.customerId) === customerId)
                    .sort((a,b) => Number(b.id) - Number(a.id));
                if (customerInvoices.length > 1 && options.fromTreasuryReview !== true) {
                    const choices = customerInvoices.map(row => ({
                        value: Number(row.id),
                        label: `${row.invoiceNo || ('فاتورة #' + row.id)} — ${row.type === 'installment' ? 'تقسيط' : 'كاش'} — ${row.saleDate || 'بدون تاريخ'}${Number(row.id) === normalizedSaleId ? ' (المحددة حاليًا)' : ''}`
                    }));
                    const chosen = await BakryDialogs.select(
                        `العميل لديه ${customerInvoices.length} فواتير. اختر الفاتورة المطلوب عمل مرتجع لها؛ لن تتأثر أي فاتورة أخرى.`,
                        choices,
                        normalizedSaleId
                    );
                    if (chosen === null) return;
                    normalizedSaleId = Number(chosen);
                    if (!Number.isSafeInteger(normalizedSaleId) || !customerInvoices.some(row => Number(row.id) === normalizedSaleId)) {
                        throw new Error('اختيار الفاتورة غير صالح؛ لم يتم تغيير أي بيانات.');
                    }
                    sale = await MotoDB.getById('sales', normalizedSaleId);
                    if (!sale || Number(sale.customerId) !== customerId) throw new Error('تعذر التحقق من الفاتورة المختارة لهذا العميل.');
                }

                const [allInstallments, allTransactions, allCollectionNotes, allSaleGuarantors, allTraffic, allCases, allCustomers, unit, allSales] = await Promise.all([
                    MotoDB.getAll('installments'), MotoDB.getAll('transactions'), MotoDB.getAll('collection_notes'),
                    MotoDB.getAll('sale_guarantors'), MotoDB.getAll('traffic'), MotoDB.getAll('cases_records'),
                    MotoDB.getAll('customers'), sale.unitId ? MotoDB.getById('units', sale.unitId) : Promise.resolve(null),
                    MotoDB.getAll('sales')
                ]);
                const saleInsts = allInstallments.filter(item => Number(item.saleId) === normalizedSaleId);
                const saleInstIds = new Set(saleInsts.map(item => Number(item.id)));
                const saleNotes = allCollectionNotes.filter(note => Number(note.saleId) === normalizedSaleId || saleInstIds.has(Number(note.installmentId)));
                const saleGuarantors = allSaleGuarantors.filter(row => Number(row.saleId) === normalizedSaleId);
                const linkedTraffic = allTraffic.filter(row => Number(row.saleId) === normalizedSaleId);
                const linkedCases = allCases.filter(row => String(row.partyType || '') === 'guarantor' && Number(row.linkedSaleId) === normalizedSaleId);

                if (sale.unitId && !unit) throw new Error('الدراجة المرتبطة بالفاتورة غير موجودة في المخزون؛ لن نلغي الفاتورة حتى لا نفقد ربط الشاسيه والموتور.');
                if (unit && allSales.some(row => Number(row.id) !== normalizedSaleId && Number(row.unitId) === Number(unit.id))) {
                    throw new Error('الدراجة مرتبطة بفاتورة بيع أخرى؛ أوقفنا المرتجع لحماية المخزون.');
                }

                const saleTransactions = allTransactions.filter(tx => {
                    const directSale = Number(tx.saleId) === normalizedSaleId ||
                        (['مبيعات كاش', 'مقدم قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(String(tx.category || '')) && Number(tx.refId) === normalizedSaleId);
                    const directInstallment = saleInstIds.has(Number(tx.installmentId)) ||
                        (['قسط شهري', 'عكس تحصيل قسط'].includes(String(tx.category || '')) && saleInstIds.has(Number(tx.refId)));
                    return directSale || directInstallment;
                });

                // Re-resolve every legacy movement for all invoice entry points, not only
                // the treasury review page. Ambiguous rows must stop the operation.
                const legacyResolution = window.BakryTreasuryReconciliationEngine?.resolveLegacyInvoiceTransactions({
                    sale,
                    sales: allSales,
                    installments: allInstallments,
                    transactions: allTransactions,
                    customers: allCustomers
                }) || { transactions: [], ambiguous: [{ reason: 'محرك التحقق من الحركات التاريخية غير متاح.' }], customerName: '' };
                if (legacyResolution.ambiguous.length) {
                    throw new Error(`تعذر تنفيذ المرتجع بأمان بسبب ${legacyResolution.ambiguous.length} حركة تاريخية غير محسومة. راجع تعارضات الهوية أولًا؛ لم يتم تغيير أي بيانات.\n${legacyResolution.ambiguous.slice(0, 3).map(item => item.reason).join('\n')}`);
                }
                const legacyTransactions = legacyResolution.transactions.filter(tx => !saleTransactions.some(existing => Number(existing.id) === Number(tx.id)));
                const allSaleTransactions = [...saleTransactions, ...legacyTransactions];
                const requiredTransactionId = Number(options.requiredTransactionId || 0);
                if (requiredTransactionId > 0) {
                    const selectedVoucher = allSaleTransactions.find(row => Number(row.id) === requiredTransactionId);
                    if (!selectedVoucher ||
                        String(selectedVoucher.category || '') !== 'مبيعات كاش' ||
                        String(selectedVoucher.type || selectedVoucher.transactionType || '') !== 'قبض' ||
                        (selectedVoucher.saleId != null && Number(selectedVoucher.saleId) !== normalizedSaleId) ||
                        (selectedVoucher.refId != null && Number(selectedVoucher.refId) !== normalizedSaleId) ||
                        (selectedVoucher.invoiceNo && String(selectedVoucher.invoiceNo).trim().toUpperCase() !== String(sale.invoiceNo || '').trim().toUpperCase()) ||
                        String(sale.type || '') !== 'cash') {
                        throw new Error('إيصال المبيعات النقدية المحدد لا يطابق فاتورة كاش واحدة مؤكدة؛ لم يتم اعتماد المرتجع.');
                    }
                }

                const receiptCategories = new Set(['مبيعات كاش', 'مقدم قسط', 'قسط شهري']);
                const reversalCategories = new Set(['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل', 'مرتجع فاتورة']);
                let netCollectedCents = 0;
                for (const tx of allSaleTransactions) {
                    const category = String(tx.category || '');
                    const type = String(tx.type || tx.transactionType || '');
                    const amount = Number(tx.amount);
                    if (!Number.isFinite(amount) || amount < 0) throw new Error(`المبلغ في الحركة ${tx.code || tx.id} غير صالح؛ لم يتم اعتماد المرتجع.`);
                    const cents = Math.round(amount * 100);
                    if (receiptCategories.has(category)) {
                        if (type !== 'قبض') throw new Error(`نوع حركة التحصيل ${tx.code || tx.id} غير متوافق مع تصنيفها؛ أوقفنا المرتجع للمراجعة.`);
                        netCollectedCents += cents;
                    } else if (reversalCategories.has(category)) {
                        if (type !== 'صرف') throw new Error(`نوع حركة العكس ${tx.code || tx.id} غير متوافق مع تصنيفها؛ أوقفنا المرتجع للمراجعة.`);
                        netCollectedCents -= cents;
                    } else {
                        throw new Error(`توجد حركة مرتبطة بالفاتورة غير مصنفة ماليًا (${tx.code || tx.id})؛ لن نحسبها بالتخمين.`);
                    }
                }
                if (netCollectedCents < 0) throw new Error('إجمالي عكوسات الفاتورة أكبر من المقبوضات؛ يلزم فحص يدوي قبل المرتجع.');
                const refundAmount = netCollectedCents / 100;
                const returnedAt = new Date().toISOString();
                const returnToken = `IR-${normalizedSaleId}-${MotoDB.makeRecordUuid()}`;
                let refundTransaction = null;
                if (refundAmount > 0) {
                    const now = new Date();
                    const dateStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
                    const customer = allCustomers.find(row => Number(row.id) === customerId);
                    refundTransaction = {
                        id: MotoDB.makeCloudLocalId(),
                        _cloudUuid: MotoDB.makeRecordUuid(),
                        _cloudRevision: 0,
                        code: await MotoDB.generateNextTxCode(),
                        date: dateStr,
                        type: 'صرف',
                        category: 'مرتجع فاتورة',
                        amount: refundAmount,
                        description: `مرتجع الفاتورة (${sale.invoiceNo}) للعميل (${customer?.name || 'غير محدد'}) — رد صافي المقبوضات الفعلية للعقد`,
                        user: 'Admin',
                        paymentMethod: 'نقدي',
                        customerId,
                        invoiceNo: sale.invoiceNo,
                        returnSaleId: normalizedSaleId,
                        returnToken,
                        sourceKind: 'invoice_return',
                        sourceId: returnToken
                    };
                }

                const contractValue = Number(sale.salePrice) || 0;
                const scheduledOutstanding = saleInsts.reduce((sum, row) => sum + Math.max(0, (Number(row.amount) || 0) - (Number(row.paidAmount) || 0)), 0);
                // Imported installment invoices can be missing their schedule rows. In that
                // case show the remaining contract value after verified net receipts, rather
                // than incorrectly telling the operator that the cancelled debt is zero.
                const unpaidBalance = saleInsts.length ? scheduledOutstanding : (sale.type === 'installment' ? Math.max(0, contractValue - refundAmount) : Math.max(0, Number(sale.remainingAmount) || 0));
                const downpaymentReceiptCents = allSaleTransactions.reduce((sum, tx) => {
                    const category = String(tx.category || '');
                    const type = String(tx.type || tx.transactionType || '');
                    if (category === 'مقدم قسط' && type === 'قبض') return sum + Math.round((Number(tx.amount) || 0) * 100);
                    if (['عكس مقدم بيع', 'رد مقدم بيع'].includes(category) && type === 'صرف') return sum - Math.round((Number(tx.amount) || 0) * 100);
                    return sum;
                }, 0);
                const downpaymentMismatch = sale.type === 'installment' && Math.abs(downpaymentReceiptCents - Math.round((Number(sale.downpayment) || 0) * 100)) > 0;
                const scheduleWarning = sale.type === 'installment' && !saleInsts.length
                    ? '\nتنبيه: جدول الأقساط غير موجود في قاعدة البيانات؛ سيتم إلغاء رصيد العقد اعتمادًا على سعر الفاتورة وصافي المقبوضات المثبتة فقط، دون إنشاء أقساط بديلة.'
                    : '';
                const downpaymentWarning = downpaymentMismatch
                    ? `\nتنبيه مراجعة: المقدم المسجل بالفاتورة ${Number(sale.downpayment || 0).toLocaleString('ar-EG')} ج.م، بينما صافي سند المقدم ${((downpaymentReceiptCents / 100)).toLocaleString('ar-EG')} ج.م؛ سيتم رد المقبوض الفعلي المثبت بالخزينة.`
                    : '';
                const unitLabel = unit ? `\nالدراجة: ${unit.chassis || unit.chassisNumber || 'بدون شاسيه ظاهر'} — الموتور: ${unit.motor || unit.motorNumber || 'بدون موتور ظاهر'}` : '\nلا توجد قطعة مخزون مرتبطة بهذه الفاتورة.';
                const preview = [
                    `مرتجع الفاتورة وإلغاء العقد: ${sale.invoiceNo || normalizedSaleId}`,
                    `قيمة العقد المسجلة: ${contractValue.toLocaleString('ar-EG')} ج.م`,
                    `صافي المقبوضات الفعلية بعد خصم العكوسات السابقة: ${refundAmount.toLocaleString('ar-EG')} ج.م`,
                    `الرصيد/الأقساط غير المحصلة التي سيتم إلغاؤها: ${unpaidBalance.toLocaleString('ar-EG')} ج.م`,
                    `حركات الخزينة التاريخية التي ستبقى محفوظة: ${allSaleTransactions.length}`,
                    `عدد الأقساط التي ستُلغى: ${saleInsts.length}`,
                    `ملاحظات التحصيل التي ستُحفظ في سجل التدقيق: ${saleNotes.length}`,
                    unitLabel,
                    scheduleWarning,
                    downpaymentWarning,
                    '',
                    'سيُسجل سند صرف واحد باسم «مرتجع فاتورة» بصافي المبلغ الذي دخل الخزينة فعليًا فقط. لن نخصم الأقساط غير المحصلة، ولن نحذف قيود القبض القديمة؛ ستظل محفوظة كسجل تاريخي مع فصلها عن العقد الملغى.',
                    'ستعود الدراجة إلى المخزون بحالة «متاح» مع الاحتفاظ بالشاسيه والموتور وبيانات الشراء. وسيظل ملف العميل والضامنين محفوظًا لإصدار فاتورة جديدة.',
                    '',
                    'هل تريد اعتماد المرتجع وإلغاء الفاتورة بالكامل؟'
                ].join('\n');
                const localPassword = options.fromTreasuryReview === true &&
                    options.adminPassword !== undefined && options.adminPassword !== null
                    ? String(options.adminPassword)
                    : await BakryDialogs.password('اعتماد مرتجع الفاتورة وإلغاء العقد: أدخل كلمة مرور مدير النظام.');
                if (localPassword === null) return;
                const passwordValid = typeof App.Auth?.checkPasswordMatch === 'function'
                    ? Boolean(App.Auth.checkPasswordMatch('admin', localPassword))
                    : localPassword === PWD_CONFIG.admin;
                if (!passwordValid) { alert('كلمة مرور Admin غير صحيحة. لم يتم تغيير أي بيانات.'); return; }
                if (!await BakryDialogs.confirm(preview)) return;

                const unitForReturn = unit ? {
                    ...unit,
                    status: 'متاح',
                    soldPrice: null,
                    soldDate: null,
                    saleId: null,
                    soldSaleId: null,
                    soldInvoiceNo: null
                } : null;
                const returnResult = await MotoDB.returnSaleInvoice({
                    sale,
                    installments: saleInsts,
                    transactions: saleTransactions,
                    legacyTransactions,
                    collectionNotes: saleNotes,
                    saleGuarantors,
                    linkedCases,
                    linkedTraffic,
                    unit: unitForReturn,
                    refundTransaction,
                    refundAmount,
                    returnToken,
                    returnedAt
                });

                if (unitForReturn) {
                    const cachedUnit = allUnits.find(item => Number(item.id) === Number(unitForReturn.id));
                    if (cachedUnit) Object.assign(cachedUnit, unitForReturn);
                }
                App.logActivity(
                    'مرتجع فاتورة وإلغاء عقد',
                    `تم إلغاء الفاتورة (${sale.invoiceNo})، وتسجيل مرتجع خزينة بقيمة ${refundAmount.toLocaleString('ar-EG')} ج.م، وإعادة الدراجة ${unitForReturn?.chassis || unitForReturn?.chassisNumber || ''} إلى المخزون. تم الاحتفاظ بحركات القبض التاريخية وملفات العميل والضامنين.`
                );
                // User-managed backups: no forced full backup during invoice cancellation.
                await App.Accounting?.updateSafeMetrics?.();
                alert(
                    `تم مرتجع الفاتورة وإلغاء العقد بنجاح.\n\n` +
                    `المبلغ المرتجع للخزينة: ${refundAmount.toLocaleString('ar-EG')} ج.م\n` +
                    `حركات الخزينة الأصلية المحفوظة: ${returnResult.preservedTransactions}\n` +
                    `الأقساط الملغاة: ${returnResult.deletedInstallments}\n` +
                    `الدراجة: ${returnResult.restoredUnitId ? 'عادت للمخزون وأصبحت متاحة' : 'لا توجد قطعة مرتبطة'}\n` +
                    'تم الاحتفاظ بملفات العميل والضامنين وسجل التدقيق.'
                );
                // Keep the operator on the page where the return was initiated.
                // Refresh the sales log only when the sales page is already active.
                if (options.fromTreasuryReview !== true && document.getElementById('sales-page')?.classList.contains('active')) {
                    await this.searchSalesLog();
                }
            } catch (err) {
                alert('فشل مرتجع الفاتورة: ' + (err?.message || err) + '\nلم يتم اعتماد حذف أو تعديل جزئي؛ قاعدة البيانات بقيت على حالتها السابقة.');
            }
        },

        // Detailed Printable Invoice View
        viewInvoice: async function(saleId) {
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;

            const cust = allCustomers.find(c => c.id === sale.customerId);
            const unit = allUnits.find(u => u.id === sale.unitId);
            const prod = unit ? allProducts.find(p => p.id === unit.productId) : null;
            const invoiceBranchName = await (window.BakryBranchIdentity?.resolveName(sale.branchUuid, sale.invoiceBranch, sale.branch)
                || Promise.resolve(sale.invoiceBranch || sale.branch || 'الفرع الرئيسي'));
            const saleInsts = (await MotoDB.getAllByIndex('installments', 'bySaleId', Number(saleId))).sort((a,b) => a.installmentNumber - b.installmentNumber);

            const custPhone = cust ? (App.Security.decrypt(cust.phone) || cust.phone || '-') : '-';
            const custNid = cust ? (App.Security.decrypt(cust.nid) || cust.nid || '-') : '-';
            const guarantorDetails = [1, 2, 3].map(number => ({
                number,
                name: sale[`g${number}_name`] || '',
                phone: sale[`g${number}_phone`] ? (App.Security.decrypt(sale[`g${number}_phone`]) || sale[`g${number}_phone`]) : '-',
                nid: sale[`g${number}_nid`] ? (App.Security.decrypt(sale[`g${number}_nid`]) || sale[`g${number}_nid`]) : '-',
                rel: sale[`g${number}_rel`] || 'غير متوفر',
                address: sale[`g${number}_address`] || '-'
            })).filter(item => item.name || item.phone !== '-' || item.nid !== '-' || item.address !== '-');
            let guarantorBlockHtml = '';
            if (sale.type === 'installment') {
                const cards = guarantorDetails.length ? guarantorDetails.map(item => `
                    <div class="bakry-invoice-guarantor-card" style="background:#f8fafc;padding:8px 10px;border-radius:6px;border:1px solid #cbd5e1;">
                        <strong style="color:#2563eb;font-size:12px;display:block;margin-bottom:4px;">الضامن ${['الأول','الثاني','الثالث'][item.number - 1]}</strong>
                        <p style="margin:2px 0;">الاسم: <strong>${item.name || '-'}</strong></p>
                        <p style="margin:2px 0;">الموبايل: <strong>${item.phone}</strong> | البطاقة: <strong style="font-family:monospace;">${item.nid}</strong></p>
                        <p style="margin:2px 0;">الصلة: <strong>${item.rel}</strong></p>
                        <p style="margin:2px 0;">السكن: <strong>${item.address}</strong></p>
                    </div>`).join('') : '<p style="margin:0;text-align:center;color:#64748b;">لم يتم تسجيل ضامنين لهذه الفاتورة.</p>';
                guarantorBlockHtml = `
                    <div class="bakry-invoice-section-heading" style="background:#e2e8f0;color:#0f172a;font-weight:800;text-align:center;padding:5px;border-radius:4px;font-size:12px;margin-bottom:8px;">
                        ${guarantorDetails.length ? 'بيانات الضامنين الاختيارية' : 'لا يوجد ضامن مسجل'}
                    </div>
                    <div style="display:grid;grid-template-columns:repeat(${Math.max(1, Math.min(3, guarantorDetails.length))},1fr);gap:10px;margin-bottom:8px;font-size:11px;">
                        ${cards}
                    </div>
                    <div class="bakry-invoice-terms-box" style="font-size:11px;background:#f8fafc;padding:6px 10px;border-radius:6px;border:1px solid #cbd5e1;margin-bottom:8px;">
                        <strong>شروط وبنود الضمان القانونية:</strong> ${sale.guaranteeNotes || 'لا توجد ملاحظات ضمان مسجلة.'}
                    </div>`;
            }

            let printStyle = document.getElementById('receipt-page-style');
            if (!printStyle) {
                printStyle = document.createElement('style');
                printStyle.id = 'receipt-page-style';
                document.head.appendChild(printStyle);
            }
            printStyle.innerHTML = '@media print { @page { size: A4 portrait; margin: 5mm 8mm 5mm 8mm; } }';

            const printBody = document.getElementById('receipt-print-body');
            printBody.innerHTML = `
                <div class="receipt-wrapper bakry-detailed-invoice-preview" style="background: #ffffff; color: #0f172a; padding: 24px 28px; border-radius: 8px; box-sizing: border-box; font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; font-size: 12px; line-height: 1.4;">
                    <!-- Header -->
                    <div class="receipt-header" style="text-align: center; margin-bottom: 12px;">
                        <div style="display:inline-block; padding:3px 18px 8px; margin:0 auto 8px; border-bottom:3px double #b88726; color:#17365d; font-size:27px; font-weight:900; letter-spacing:.2px;">${BRANDING.name || 'معرض جديد'}</div>
                        <p style="margin: 0 0 2px 0; font-size: 11.5px; color: #475569;">فرع البيع: <strong>${invoiceBranchName}</strong></p>
                        <p style="margin: 0 0 8px 0; font-size: 11.5px; color: #475569;">هاتف المعرض: <strong>${BRANDING.phone || '-'}</strong> ${BRANDING.address ? `| <strong>${BRANDING.address}</strong>` : ''}</p>
                        <div style="border-top: 1.5px dashed #cbd5e1; margin: 8px 0 10px 0;"></div>
                        <h3 style="margin: 0; font-weight: 800; font-size: 17px; color: #0f172a;">فاتورة بيع تفصيلية رقم (${sale.invoiceNo})</h3>
                    </div>

                    <!-- Customer & Invoice Details Box -->
                    <div class="bakry-invoice-info-box" style="border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; padding: 10px 16px; margin-bottom: 12px;">
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px 20px; font-size: 12px;">
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">تاريخ الفاتورة:</span> <strong style="color: #0f172a;">${window.BakryDateFields?.formatDate(sale.saleDate) || sale.saleDate}</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">الفرع المصدر:</span> <strong style="color: #0f172a;">${invoiceBranchName || '-'}</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">اسم المشتري:</span> <strong style="color: #0f172a;">${cust ? cust.name : 'عميل غير مسجل'}</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">طريقة السداد:</span> <strong style="color: #0f172a;">${sale.type === 'cash' ? 'نقدي (كاش)' : 'بيع بالتقسيط والضمان'}</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">هاتف العميل:</span> <strong style="color: #0f172a;">${custPhone}</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">بطاقة الرقم القومي:</span> <strong style="font-family: monospace; color: #0f172a;">${custNid}</strong></div>
                            ${cust && cust.address ? `
                            <div style="display: flex; gap: 6px; align-items: baseline; grid-column: span 2;"><span style="color: #64748b; white-space: nowrap;">محل الإقامة:</span> <strong style="color: #0f172a;">${cust.address}</strong></div>
                            ` : ''}
                        </div>
                    </div>

                    <!-- Motorcycle Details Table -->
                    <div class="bakry-invoice-section-heading" style="background: #e2e8f0; color: #0f172a; font-weight: 800; text-align: center; padding: 5px; border-radius: 4px; font-size: 12px; margin-bottom: 6px;">
                        الدراجة المباعة وتفاصيل المركبة
                    </div>
                    <table class="bakry-invoice-vehicle-table" style="width: 100%; border-collapse: collapse; text-align: center; font-size: 11px; margin-bottom: 12px; border: 1px solid #cbd5e1;">
                        <thead>
                            <tr style="background: #f1f5f9; border-bottom: 1.5px solid #cbd5e1; color: #334155; font-weight: bold;">
                                <th style="padding: 6px 4px; border: 1px solid #cbd5e1;">نوع وماركة الدراجة</th>
                                <th style="padding: 6px 4px; border: 1px solid #cbd5e1;">سنة الصنع</th>
                                <th style="padding: 6px 4px; border: 1px solid #cbd5e1;">السعة</th>
                                <th style="padding: 6px 4px; border: 1px solid #cbd5e1;">رقم الشاسيه (Chassis)</th>
                                <th style="padding: 6px 4px; border: 1px solid #cbd5e1;">رقم الموتور (Engine)</th>
                                <th style="padding: 6px 4px; border: 1px solid #cbd5e1;">اللون الفعلي</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td style="padding: 8px 4px; font-weight: bold; border: 1px solid #cbd5e1;">${prod ? prod.brand : 'موتوسيكل'}</td>
                                <td style="padding: 8px 4px; border: 1px solid #cbd5e1;">${prod ? prod.year : '-'}</td>
                                <td style="padding: 8px 4px; border: 1px solid #cbd5e1;">${prod ? prod.cc : '-'}</td>
                                <td style="padding: 8px 4px; font-family: monospace; font-weight: bold; color: #1e40af; border: 1px solid #cbd5e1;">${unit ? unit.chassis : '-'}</td>
                                <td style="padding: 8px 4px; font-family: monospace; border: 1px solid #cbd5e1;">${unit ? unit.motor : '-'}</td>
                                <td style="padding: 8px 4px; border: 1px solid #cbd5e1;">${unit ? unit.color : '-'}</td>
                            </tr>
                        </tbody>
                    </table>

                    <!-- Financial Summary Matrix -->
                    <div class="bakry-invoice-financial-box" style="border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; padding: 10px 16px; margin-bottom: 12px;">
                        ${sale.type === 'installment' ? `
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px 20px; font-size: 12px;">
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">سعر البيع الإجمالي:</span> <strong style="color: #0f172a;">${sale.salePrice.toLocaleString('ar-EG')} ج.م</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">قيمة القسط الشهري:</span> <strong style="color: #2563eb; font-size: 13.5px;">${sale.monthlyPayment.toLocaleString('ar-EG')} ج.م</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">المقدم المسدد:</span> <strong style="color: #0f172a;">${sale.downpayment.toLocaleString('ar-EG')} ج.م</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">عدد الأقساط المستحقة:</span> <strong style="color: #0f172a;">${sale.months} أقساط</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">تاريخ أول قسط:</span> <strong style="color: #0f172a;">${saleInsts[0] ? (window.BakryDateFields?.formatDate(saleInsts[0].dueDate) || saleInsts[0].dueDate) : '-'}</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">تاريخ آخر قسط:</span> <strong style="color: #0f172a;">${saleInsts[saleInsts.length - 1] ? (window.BakryDateFields?.formatDate(saleInsts[saleInsts.length - 1].dueDate) || saleInsts[saleInsts.length - 1].dueDate) : '-'}</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline; grid-column: span 2; border-top: 1.5px solid #cbd5e1; padding-top: 6px; margin-top: 2px;">
                                <span style="font-weight: 800; font-size: 13px; color: #0f172a; white-space: nowrap;">المتبقي الكلي بالأقساط:</span>
                                <strong style="font-size: 14.5px; font-weight: 800; color: #0f172a;">${sale.remainingAmount.toLocaleString('ar-EG')} ج.م</strong>
                            </div>
                        </div>
                        ` : `
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px 20px; font-size: 12px;">
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">سعر البيع الإجمالي:</span> <strong style="color: #0f172a;">${sale.salePrice.toLocaleString('ar-EG')} ج.م</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">حالة السداد:</span> <strong style="color: #16a34a;">مسدد بالكامل نقداً (كاش)</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline; grid-column: span 2; border-top: 1.5px solid #cbd5e1; padding-top: 6px; margin-top: 2px;">
                                <span style="font-weight: 800; font-size: 13px; color: #0f172a; white-space: nowrap;">إجمالي المبلغ المدفوع:</span>
                                <strong style="font-size: 14.5px; font-weight: 800; color: #16a34a;">${sale.salePrice.toLocaleString('ar-EG')} ج.م</strong>
                            </div>
                        </div>
                        `}
                    </div>

                    <!-- Guarantors Block -->
                    ${guarantorBlockHtml}

                    <!-- Legal Terms & Clauses -->
                    <div class="bakry-invoice-legal-block" style="font-size: 10.5px; text-align: justify; margin: 10px 0 8px 0; line-height: 1.5; border-top: 1.5px dashed #cbd5e1; padding-top: 8px; color: #1e293b;">
                        ${sale.type === 'installment' ? `
                        <div style="text-align: center; font-weight: bold; margin-bottom: 2px; color: #0f172a;">أولاً:</div>
                        <div style="text-align: center; margin-bottom: 6px;">يلتزم المشتري بدفع الأقساط في مواعيدها، وفي حالة التأخير أو عدم السداد في مواعيد استحقاق الأقساط يلتزم كلا من الضامن الأول والثاني بالدفع بدل المشتري، وفي حالة الامتناع عن السداد سيتم اتخاذ الإجراءات القانونية اللازمة ضماناً لحق البائع.</div>
                        <div style="text-align: center; font-weight: bold; margin-bottom: 2px; color: #0f172a;">ثانياً:<br>إقرار بالاستلام:</div>
                        <div style="text-align: center;">يقر المشتري بأنه استلم المنتج موضوع هذه الفاتورة استلاماً فعلياً كاملاً، وأنه قام بفحصه ومعاينته بنفسه وتأكد من سلامته وصلاحيته وخلوه من أي عيوب ظاهرة أو نقص في مكوناته وقت الاستلام.</div>
                        ` : `
                        <div style="text-align: center; font-weight: bold; margin-bottom: 2px; color: #0f172a;">إقرار بالاستلام والمعاينة:</div>
                        <div style="text-align: center;">يقر المشتري بأنه استلم المنتج موضوع هذه الفاتورة استلاماً فعلياً كاملاً، وأنه قام بفحصه ومعاينته بنفسه وتأكد من سلامته وصلاحيته وخلوه من أي عيوب ظاهرة أو نقص في مكوناته وقت الاستلام، وسدد كامل القيمة نقداً.</div>
                        `}
                    </div>

                    <!-- Signatures -->
                    <div class="bakry-invoice-signatures-block" style="margin-top: 12px; display: flex; justify-content: space-around; text-align: center; font-size: 11.5px; border-top: 1px solid #cbd5e1; padding-top: 8px;">
                        <div style="width: 28%;">
                            <span style="font-weight: bold; color: #0f172a;">العميل المشتري</span>
                            <div style="border-top: 1.5px solid #64748b; margin-top: 16px; padding-top: 3px; color: #475569; font-size: 10.5px;">توقيع المشتري</div>
                        </div>
                        ${sale.type === 'installment' ? `
                        <div style="width: 28%;">
                            <span style="font-weight: bold; color: #0f172a;">الضامن الأول</span>
                            <div style="border-top: 1.5px solid #64748b; margin-top: 16px; padding-top: 3px; color: #475569; font-size: 10.5px;">توقيع الضامن الأول</div>
                        </div>
                        <div style="width: 28%;">
                            <span style="font-weight: bold; color: #0f172a;">الضامن الثاني</span>
                            <div style="border-top: 1.5px solid #64748b; margin-top: 16px; padding-top: 3px; color: #475569; font-size: 10.5px;">توقيع الضامن الثاني</div>
                        </div>
                        ` : `
                        <div style="width: 28%;">
                            <span style="font-weight: bold; color: #0f172a;">إدارة المعرض / الحسابات</span>
                            <div style="border-top: 1.5px solid #64748b; margin-top: 16px; padding-top: 3px; color: #475569; font-size: 10.5px;">التوقيع والختم</div>
                        </div>
                        `}
                    </div>

                    <!-- Footer Note -->
                    <div class="bakry-invoice-footer" style="text-align: center; margin-top: 12px; font-size: 9.5px; color: #94a3b8; border-top: 1px dashed #cbd5e1; padding-top: 5px; font-family: 'Cairo', sans-serif;">
                        برمجة وتطوير: Hossam Hamaki | ${window.BakryAppRelease?.version || 'V9.4.18'}
                    </div>
                </div>
            `;

            document.getElementById('receipt-modal-title-lbl').textContent = `عرض وطباعة فاتورة المبيعات التفصيلية (${sale.invoiceNo})`;
            const receiptModal = document.getElementById('receipt-print-modal');
            receiptModal.classList.remove('purchase-print-active');
            receiptModal.classList.add('hf16-invoice-layout-active');
            receiptModal.classList.remove('hidden');
        },

        // Mini invoice print view
        viewMiniInvoice: async function(saleId) {
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;

            const cust = allCustomers.find(c => c.id === sale.customerId);
            const unit = allUnits.find(u => u.id === sale.unitId);
            const prod = unit ? allProducts.find(p => p.id === unit.productId) : null;
            const invoiceBranchName = await (window.BakryBranchIdentity?.resolveName(sale.branchUuid, sale.invoiceBranch, sale.branch)
                || Promise.resolve(sale.invoiceBranch || sale.branch || 'الفرع الرئيسي'));

            let printStyle = document.getElementById('receipt-page-style');
            if (!printStyle) {
                printStyle = document.createElement('style');
                printStyle.id = 'receipt-page-style';
                document.head.appendChild(printStyle);
            }
            printStyle.innerHTML = '@media print { @page { size: A4 portrait; margin: 5mm 8mm 5mm 8mm; } }';

            const printBody = document.getElementById('receipt-print-body');
            
            printBody.innerHTML = `
                <div class="receipt-wrapper" style="max-width: 500px; margin: 0 auto; padding: 20px; font-size: 13px;">
                    <div class="receipt-header" style="text-align: center; border-bottom: 2px dashed #ccc; padding-bottom: 10px; margin-bottom: 15px;">
                        <div style="display:inline-block; padding:2px 14px 6px; border-bottom:3px double #b88726; color:#17365d; font-size:23px; font-weight:900;">${BRANDING.name || 'معرض جديد'}</div>
                        <p style="font-size: 11px; margin: 2px 0;">فرع: ${invoiceBranchName || 'الفرع الرئيسي'} | هاتف: ${BRANDING.phone || '-'}</p>
                        <h3 style="font-size: 15px; font-weight: 800; color: #111; margin-top: 10px;">فاتورة بيع مصغرة رقم (${sale.invoiceNo})</h3>
                    </div>

                    <div style="background: #f9fafb; padding: 10px; border-radius: 6px; border: 1px solid #e5e7eb; margin-bottom: 15px;">
                        <h4 style="margin: 0 0 5px 0; color: var(--primary); font-size: 12px;">بيانات العميل المشتري:</h4>
                        <div>الاسم: <strong>${cust ? cust.name : 'غير مسجل'}</strong></div>
                        <div>الهاتف: <strong>${cust ? cust.phone : '-'}</strong></div>
                    </div>

                    <div style="background: #f9fafb; padding: 10px; border-radius: 6px; border: 1px solid #e5e7eb; margin-bottom: 15px;">
                        <h4 style="margin: 0 0 5px 0; color: var(--primary); font-size: 12px;">تفاصيل المركبة المباعة:</h4>
                        <div>الماركة/النوع: <strong>${prod ? prod.brand : 'موتوسيكل'} (${prod ? prod.year : '-'})</strong></div>
                        <div>السعة: <strong>${prod ? prod.cc : '-'} CC</strong></div>
                        <div>الشاسيه: <strong style="font-family: monospace; color: #0088cc;">${unit ? unit.chassis : '-'}</strong></div>
                        <div>الموتور: <strong style="font-family: monospace;">${unit ? unit.motor : '-'}</strong></div>
                        <div>اللون: <strong>${unit ? unit.color : '-'}</strong></div>
                    </div>

                    <div style="background: #f9fafb; padding: 10px; border-radius: 6px; border: 1px solid #e5e7eb; margin-bottom: 15px;">
                        <h4 style="margin: 0 0 5px 0; color: var(--primary); font-size: 12px;">تفاصيل السداد والحساب:</h4>
                        <table style="width: 100%; font-size: 12px; line-height: 1.8;">
                            <tr>
                                <td>سعر البيع بالفاتورة:</td>
                                <td style="text-align: left;"><strong>${sale.salePrice.toLocaleString('ar-EG')} ج.م</strong></td>
                            </tr>
                            ${sale.type === 'installment' ? `
                            <tr>
                                <td>المقدم المسدد:</td>
                                <td style="text-align: left;"><strong>${sale.downpayment.toLocaleString('ar-EG')} ج.م</strong></td>
                            </tr>
                            <tr>
                                <td>المتبقي بالأقساط:</td>
                                <td style="text-align: left;"><strong>${sale.remainingAmount.toLocaleString('ar-EG')} ج.م</strong></td>
                            </tr>
                            <tr>
                                <td>قيمة القسط الشهري:</td>
                                <td style="text-align: left; color: var(--primary);"><strong>${sale.monthlyPayment.toLocaleString('ar-EG')} ج.م</strong></td>
                            </tr>
                            <tr>
                                <td>عدد الأقساط الكلية:</td>
                                <td style="text-align: left;"><strong>${sale.months} أقساط</strong></td>
                            </tr>
                            ` : `
                            <tr>
                                <td>طريقة السداد:</td>
                                <td style="text-align: left;"><strong>نقدي كاش (مدفوع بالكامل)</strong></td>
                            </tr>
                            `}
                        </table>
                    </div>

                    <div class="receipt-signatures" style="margin-top: 30px; display: flex; justify-content: space-between; border-top: 1px solid #e5e7eb; padding-top: 15px;">
                        <div class="signature-box" style="width: 30%;">
                            <span>توقيع المشتري</span>
                            <div class="signature-line" style="margin-top: 25px;">إقرار بالاستلام والالتزام</div>
                        </div>
                        ${sale.type === 'installment' ? `
                        <div class="signature-box" style="width: 30%;">
                            <span>الضامن الأول</span>
                            <div class="signature-line" style="margin-top: 25px;">توقيع الضامن الأول</div>
                        </div>
                        <div class="signature-box" style="width: 30%;">
                            <span>الضامن الثاني</span>
                            <div class="signature-line" style="margin-top: 25px;">توقيع الضامن الثاني</div>
                        </div>
                        ` : `
                        <div class="signature-box" style="width: 30%;">
                            <span>مسؤول المعرض</span>
                            <div class="signature-line" style="margin-top: 25px;">المبيعات والحسابات</div>
                        </div>
                        `}
                    </div>
                    <div style="text-align: center; margin-top: 25px; font-size: 10px; color: #9ca3af; border-top: 1px dashed #e5e7eb; padding-top: 8px; font-family: 'Cairo', sans-serif;">
                        برمجة وتطوير: Hossam Hamaki | ${window.BakryAppRelease?.version || 'V9.4.18'}
                    </div>
                </div>
            `;

            document.getElementById('receipt-modal-title-lbl').textContent = `عرض وطباعة فاتورة المبيعات المصغرة (${sale.invoiceNo})`;
            const receiptModal = document.getElementById('receipt-print-modal');
            receiptModal.classList.remove('purchase-print-active');
            receiptModal.classList.add('hf16-invoice-layout-active');
            receiptModal.classList.remove('hidden');
        },

        // Edit sales invoice modal (Admin only)
        openEditSaleModal: async function(saleId) {
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;

            document.getElementById('edit-sale-id').value = sale.id;
            document.getElementById('edit-sale-invoice-no').value = sale.invoiceNo;
            document.getElementById('edit-sale-date').value = sale.saleDate;
            document.getElementById('edit-sale-price').value = sale.salePrice;
            document.getElementById('edit-sale-type-lbl').value = sale.type === 'cash' ? 'نقدي (كاش)' : 'تقسيط (أقساط)';
            const branchLbl = document.getElementById('edit-sale-branch-lbl');
            if (branchLbl) branchLbl.value = sale.branch || '-';
            const invoiceBranchSelect = document.getElementById('edit-sale-invoice-branch');
            if (invoiceBranchSelect) {
                const invoiceBranch = String(sale.invoiceBranch || sale.branch || '').trim();
                const options = [...new Set([...(Array.isArray(BRANCHES) ? BRANCHES : []), invoiceBranch].filter(Boolean))];
                invoiceBranchSelect.innerHTML = '<option value="">استخدم فرع البيع الأصلي</option>' + options.map(name => `<option value="${String(name).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}" ${name === invoiceBranch ? 'selected' : ''}>${String(name).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</option>`).join('');
                invoiceBranchSelect.value = invoiceBranch;
            }
            document.getElementById('edit-sale-general-notes').value = sale.notes || '';

            const customerSelect = document.getElementById('edit-sale-customer-select');
            if (customerSelect) {
                customerSelect.innerHTML = (allCustomers || []).map(customer => `<option value="${Number(customer.id)}">${String(customer.name || 'عميل بلا اسم').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</option>`).join('');
                customerSelect.value = String(sale.customerId);
            }

            // Populate Products dropdown
            const currentUnit = allUnits.find(u => u.id === sale.unitId);
            const currentProductId = currentUnit ? currentUnit.productId : (allProducts.length > 0 ? allProducts[0].id : null);

            const prodSelect = document.getElementById('edit-sale-product-select');
            if (prodSelect) {
                prodSelect.innerHTML = '<option value="">-- اختر موديل المنتج / الدراجة --</option>';
                allProducts.forEach(p => {
                    prodSelect.innerHTML += `<option value="${p.id}" ${p.id === currentProductId ? 'selected' : ''}>${p.brand} (${p.year}) - ${p.cc}</option>`;
                });
            }

            this.populateEditSaleUnits(currentProductId, sale.unitId, sale.branch);
            const supplierSelect = document.getElementById('edit-sale-unit-supplier');
            if (supplierSelect) {
                const currentProduct = allProducts.find(item => Number(item.id) === Number(currentUnit?.productId));
                const unitSupplierId = currentUnit?.supplierId || currentProduct?.supplierId || '';
                supplierSelect.innerHTML = '<option value="">بدون مورد محدد</option>' + (allSuppliers || []).map(supplier => `<option value="${Number(supplier.id)}">${String(supplier.name || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</option>`).join('');
                supplierSelect.value = unitSupplierId ? String(unitSupplierId) : '';
            }
            const editPaymentMethod = document.getElementById('edit-sale-payment-method');
            if (editPaymentMethod) {
                const receiptCategory = sale.type === 'cash' ? 'مبيعات كاش' : 'مقدم قسط';
                const transactionRows = App.PageData?.get ? await App.PageData.get('transactions') : await MotoDB.getAll('transactions');
                const receipt = transactionRows.find(tx => tx.category === receiptCategory && Number(tx.refId) === Number(sale.id));
                editPaymentMethod.value = receipt?.paymentMethod === 'بنك' ? 'بنك' : 'نقدي';
                editPaymentMethod.disabled = !receipt;
                editPaymentMethod.title = receipt ? '' : 'لا توجد حركة تحصيل أصلية مرتبطة يمكن تحديث وسيلة سدادها.';
            }

            const installmentFields = document.getElementById('edit-sale-installment-fields');
            if (sale.type === 'installment') {
                installmentFields.style.display = 'grid';
                document.getElementById('edit-sale-downpayment').value = sale.downpayment;
                document.getElementById('edit-sale-months').value = sale.months;
                document.getElementById('edit-sale-monthly').value = sale.monthlyPayment;
                document.getElementById('edit-sale-guarantee-notes').value = sale.guaranteeNotes || '';

                document.getElementById('edit-sale-g1-name').value = sale.g1_name || '';
                document.getElementById('edit-sale-g1-phone').value = App.Security.decrypt(sale.g1_phone) || '';
                document.getElementById('edit-sale-g1-nid').value = App.Security.decrypt(sale.g1_nid) || '';
                document.getElementById('edit-sale-g1-rel').value = sale.g1_rel || '';
                document.getElementById('edit-sale-g1-address').value = sale.g1_address || '';

                const decG1Nid = App.Security.decrypt(sale.g1_nid) || sale.g1_nid || '';
                const decG2Nid = App.Security.decrypt(sale.g2_nid) || sale.g2_nid || '';
                const decG3Nid = App.Security.decrypt(sale.g3_nid) || sale.g3_nid || '';
                const hasValue = value => Boolean(String(value || '').trim() && String(value).trim() !== '-');
                const hasG1 = [sale.g1_name, App.Security.decrypt(sale.g1_phone), decG1Nid, sale.g1_address, sale.g1_rel].some(hasValue);
                const hasG2 = [sale.g2_name, App.Security.decrypt(sale.g2_phone), decG2Nid, sale.g2_address, sale.g2_rel].some(hasValue);
                const hasG3 = [sale.g3_name, App.Security.decrypt(sale.g3_phone), decG3Nid, sale.g3_address, sale.g3_rel].some(hasValue);
                document.getElementById('edit-sale-g2-name').value = sale.g2_name || '';
                document.getElementById('edit-sale-g2-phone').value = App.Security.decrypt(sale.g2_phone) || '';
                document.getElementById('edit-sale-g2-nid').value = decG2Nid === '-' ? '' : decG2Nid;
                document.getElementById('edit-sale-g2-rel').value = sale.g2_rel || '';
                document.getElementById('edit-sale-g2-address').value = sale.g2_address || '';
                document.getElementById('edit-sale-g3-name').value = sale.g3_name || '';
                document.getElementById('edit-sale-g3-phone').value = App.Security.decrypt(sale.g3_phone) || '';
                document.getElementById('edit-sale-g3-nid').value = decG3Nid === '-' ? '' : decG3Nid;
                document.getElementById('edit-sale-g3-rel').value = sale.g3_rel || '';
                document.getElementById('edit-sale-g3-address').value = sale.g3_address || '';

                const count = hasG3 ? 3 : hasG2 ? 2 : hasG1 ? 1 : 0;
                const countRadio = document.getElementById(`edit-guar-count-${count}`);
                if (countRadio) countRadio.checked = true;
                this.toggleEditGuarantorsCount(count);
                for (let number = 1; number <= count; number++) this.onEditGuarNidInput(number);

                // Get first installment date from sale or installments
                let firstInstDate = sale.firstInstallmentDate;
                if (!firstInstDate) {
                    const saleInsts = await MotoDB.getAllByIndex('installments', 'bySaleId', Number(sale.id));
                    if (saleInsts.length > 0) {
                        saleInsts.sort((a, b) => a.installmentNumber - b.installmentNumber);
                        firstInstDate = saleInsts[0].dueDate;
                    } else {
                        // Fallback to 1 month after sale date
                        const sDate = new Date(sale.saleDate);
                        const fallbackDate = new Date(sDate.getFullYear(), sDate.getMonth() + 1, sDate.getDate());
                        const yyyy = fallbackDate.getFullYear();
                        const mm = String(fallbackDate.getMonth() + 1).padStart(2, '0');
                        const dd = String(fallbackDate.getDate()).padStart(2, '0');
                        firstInstDate = `${yyyy}-${mm}-${dd}`;
                    }
                }
                document.getElementById('edit-sale-first-inst-date').value = firstInstDate;

                this.onEditSalePriceChange();
            } else {
                installmentFields.style.display = 'none';
            }

            document.getElementById('edit-sale-modal').classList.remove('hidden');
        },

        populateEditSaleUnits: function(productId, currentSaleUnitId, saleBranch) {
            const unitSelect = document.getElementById('edit-sale-unit-select');
            if (!unitSelect) return;

            unitSelect.innerHTML = '<option value="">-- اختر رقم الشاسيه والموتور المتاحين --</option>';

            if (!productId) {
                this.onEditSaleUnitChange(null);
                return;
            }

            const pId = Number(productId);
            const matchingUnits = allUnits.filter(u => {
                if (u.productId !== pId) return false;
                if (currentSaleUnitId && u.id === currentSaleUnitId) return true;
                const branchMatch = !saleBranch || u.branch === saleBranch;
                return u.status === 'متاح' && branchMatch;
            });

            if (matchingUnits.length === 0) {
                unitSelect.innerHTML = '<option value="">⚠️ لا توجد شاسيهات متاحة لهذا الموديل بالفرع!</option>';
                this.onEditSaleUnitChange(null);
                return;
            }

            let hasSelected = false;
            matchingUnits.forEach(u => {
                const isCurrent = currentSaleUnitId && u.id === currentSaleUnitId;
                const isSelected = isCurrent || (!currentSaleUnitId && !hasSelected);
                if (isSelected) hasSelected = true;
                const tag = isCurrent ? ' (الحالي للفاتورة)' : ' (متاح)';
                unitSelect.innerHTML += `<option value="${u.id}" ${isSelected ? 'selected' : ''}>شاسيه: ${u.chassis} | موتور: ${u.motor || '-'} | لون: ${u.color || '-'}${tag}</option>`;
            });

            const activeUnitId = unitSelect.value ? Number(unitSelect.value) : null;
            this.onEditSaleUnitChange(activeUnitId);
        },

        onEditSaleProductChange: async function(prodId) {
            const saleId = Number(document.getElementById('edit-sale-id').value);
            let currentUnitId = null;
            let branch = '';
            
            const sale = await MotoDB.getById('sales', saleId);
            if (sale) {
                branch = sale.branch;
                const curUnit = allUnits.find(u => u.id === sale.unitId);
                if (curUnit && curUnit.productId === Number(prodId)) {
                    currentUnitId = curUnit.id;
                }
            } else {
                const branchLbl = document.getElementById('edit-sale-branch-lbl');
                if (branchLbl) branch = branchLbl.value;
            }

            this.populateEditSaleUnits(prodId, currentUnitId, branch);
        },

        onEditSaleUnitChange: function(unitId) {
            const detailsDiv = document.getElementById('edit-sale-unit-details');
            if (!detailsDiv) return;

            if (!unitId) {
                detailsDiv.innerHTML = '<span class="text-muted" style="font-size: 11px;">لم يتم تحديد شاسيه بعد.</span>';
                return;
            }

            const uId = Number(unitId);
            const unit = allUnits.find(u => u.id === uId);
            if (!unit) {
                detailsDiv.innerHTML = '<span class="text-muted" style="font-size: 11px;">بيانات القطعة غير متوفرة.</span>';
                return;
            }

            const chassisInput = document.getElementById('edit-sale-chassis');
            const motorInput = document.getElementById('edit-sale-motor');
            if (chassisInput) chassisInput.value = unit.chassis || '';
            if (motorInput) motorInput.value = unit.motor || '';
            const colorInput = document.getElementById('edit-sale-color');
            if (colorInput) colorInput.value = unit.color || '';
            const supplierSelect = document.getElementById('edit-sale-unit-supplier');
            if (supplierSelect) {
                const productForSupplier = allProducts.find(item => Number(item.id) === Number(unit.productId));
                supplierSelect.value = String(unit.supplierId || productForSupplier?.supplierId || '');
            }

            const prod = allProducts.find(p => p.id === unit.productId);
            const prodName = prod ? `${prod.brand} (${prod.year}) - ${prod.cc} CC` : '-';

            detailsDiv.innerHTML = `
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px;">
                    <div><span class="text-muted">الموديل:</span> <strong>${prodName}</strong></div>
                    <div><span class="text-muted">الشاسيه:</span> <strong class="text-cyan">${unit.chassis}</strong></div>
                    <div><span class="text-muted">الموتور:</span> <strong>${unit.motor || '-'}</strong></div>
                    <div><span class="text-muted">اللون:</span> <strong>${unit.color || '-'}</strong></div>
                    <div><span class="text-muted">الفرع:</span> <strong>${unit.branch || '-'}</strong></div>
                    <div><span class="text-muted">الحالة:</span> <span class="badge-status ${unit.status === 'متاح' ? 'success' : 'warning'}">${unit.status}</span></div>
                </div>
            `;
        },

        _editSalePaidCents: function(inst) {
            const engine = window.BakryInstallmentEngine;
            const amount = engine.toMinor(inst?.amount || 0);
            const status = String(inst?.status || inst?.paymentStatus || '').toLowerCase();
            if (['paid','partial'].includes(status) && (inst?.paidAmount === null || inst?.paidAmount === undefined)) return status === 'paid' ? amount : 1;
            if (inst?.paidDate && !Number(inst?.paidAmount)) return 1;
            return Math.max(0, Math.min(amount, engine.toMinor(inst?.paidAmount || 0)));
        },

        onEditSalePriceChange: function() {
            const price = Number(document.getElementById('edit-sale-price').value) || 0;
            const downpayment = Number(document.getElementById('edit-sale-downpayment').value) || 0;
            const remaining = price - downpayment;
            document.getElementById('edit-sale-remaining-lbl').textContent = remaining.toLocaleString('ar-EG') + " ج.م";
        },

        saveEditSale: async function(e) {
            e.preventDefault();
            // Stage 5C is a historical read-only legacy-data audit, not a prerequisite
            // for normal invoice edits on the active MotoDB business-data path.
            // Keep the invoice preflight checks and the atomic MotoDB commit below.
            const saleId = Number(document.getElementById('edit-sale-id').value);
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;
            const originalSaleDownpayment = Number(sale.downpayment) || 0;

            const saleDate = document.getElementById('edit-sale-date').value;
            const salePrice = Number(document.getElementById('edit-sale-price').value) || 0;
            const notes = document.getElementById('edit-sale-general-notes').value.trim();
            const newUnitId = Number(document.getElementById('edit-sale-unit-select').value);
            const newChassis = (document.getElementById('edit-sale-chassis')?.value || '').trim();
            const newMotor = (document.getElementById('edit-sale-motor')?.value || '').trim();
            const newColor = (document.getElementById('edit-sale-color')?.value || '').trim();
            let preflightInstallments = [];
            let preflightTransactions = [];
            let preflightSchedulePlan = null;
            let scheduleDeleteRows = [];
            let scheduleCreateRows = [];
            let rescheduleApproved = true;

            if (!newUnitId) {
                alert("خطأ: يرجى اختيار منتج وشاسيه متاح وصالح للفاتورة.");
                return;
            }

            if (salePrice <= 0) {
                alert("سعر البيع يجب أن يكون أكبر من الصفر.");
                return;
            }
            if (!newChassis || !newMotor) {
                alert("يرجى إدخال رقم الشاسيه ورقم الموتور قبل حفظ تعديل الفاتورة.");
                return;
            }
            const duplicateSerialUnits = allUnits.filter(u => Number(u.id) !== newUnitId && (
                ((u.chassis || '').trim().toLowerCase() && (u.chassis || '').trim().toLowerCase() === newChassis.toLowerCase()) ||
                ((u.motor || '').trim().toLowerCase() && (u.motor || '').trim().toLowerCase() === newMotor.toLowerCase())
            ));
            if (duplicateSerialUnits.length && !await BakryDialogs.confirm(`تنبيه: رقم الشاسيه أو الموتور موجود في ${duplicateSerialUnits.length} وحدة أخرى. سيتم الاحتفاظ بهوية هذه الوحدة مستقلة وعدم دمج أي فاتورة. هل تؤكد أن هذا التكرار مقصود؟`)) return;
            const targetUnitPreflight = await MotoDB.getById('units', newUnitId);
            if (!targetUnitPreflight) {
                alert("القطعة المختارة غير موجودة بالمخزون. أعد اختيارها.");
                return;
            }

            // Validate installment fields and any destructive reschedule choice
            // before touching the invoice or either inventory unit.
            if (sale.type === 'installment') {
                const preDownpayment = Number(document.getElementById('edit-sale-downpayment').value) || 0;
                if (preDownpayment < 0 || preDownpayment > salePrice) { alert('المقدم يجب ألا يكون سالبًا أو أكبر من سعر البيع.'); return; }
                const preMonths = Number(document.getElementById('edit-sale-months').value) || 12;
                const preMonthly = Number(document.getElementById('edit-sale-monthly').value) || 0;
                const preFirstDate = document.getElementById('edit-sale-first-inst-date').value;
                if (!preFirstDate) { alert("خطأ: تاريخ أول قسط مطلوب لعقود التقسيط."); return; }
                const editNids = new Set();
                for (let number = 1; number <= this.editGuarantorsCount; number++) {
                    const nid = (document.getElementById(`edit-sale-g${number}-nid`)?.value || '').trim();
                    if (nid && !/^\d{14}$/.test(nid)) {
                        alert(`الرقم القومي للضامن ${number} يجب أن يكون 14 رقماً، أو اتركه فارغاً.`);
                        return;
                    }
                    if (nid && editNids.has(nid)) {
                        alert('لا يمكن تكرار الرقم القومي بين الضامنين.');
                        return;
                    }
                    if (nid) editNids.add(nid);
                }
                if (preMonths > 120) { alert("خطأ: مدة التقسيط كبيرة جداً (أكثر من 10 سنوات / 120 شهراً). يرجى زيادة قيمة القسط الشهري."); return; }
                if (preMonths <= 0) { alert("خطأ: مدة التقسيط يجب أن تكون شهراً واحداً على الأقل."); return; }
                preflightInstallments = await MotoDB.getAllByIndex('installments', 'bySaleId', Number(saleId));
                preflightTransactions = await MotoDB.getAll('transactions');
                const installmentTransactions = preflightTransactions.filter(tx => tx.category === 'قسط شهري');
                const activePreflightTransactions = installmentTransactions.filter(tx => !tx.reversedAt && !tx.reversedByTransactionId);
                const engine = window.BakryInstallmentEngine;
                const receiptIds = new Set(installmentTransactions.flatMap(tx => [Number(tx.refId) || 0, Number(tx.installmentId || tx.installment_id) || 0]).filter(id => id > 0));
                const scheduleWillChange = sale.months !== preMonths || sale.monthlyPayment !== preMonthly || sale.downpayment !== preDownpayment || sale.salePrice !== salePrice || sale.firstInstallmentDate !== preFirstDate || preflightInstallments.length === 0;
                const lockedRows = preflightInstallments.filter(inst => ['paid','partial'].includes(String(inst.status || inst.paymentStatus || '').toLowerCase()) || Boolean(inst.paidDate) || this._editSalePaidCents(inst) > 0 || receiptIds.has(Number(inst.id)) || installmentTransactions.some(tx => (Number(tx.saleId) === Number(saleId) && Number(tx.installmentNumber) === Number(inst.installmentNumber)) || (tx.description?.includes(`(${inst.installmentNumber})`) && tx.description?.includes(`(${sale.invoiceNo || ''})`))));
                for (const inst of lockedRows) {
                    const receiptCents=activePreflightTransactions.filter(tx=>Number(tx.refId)===Number(inst.id) || Number(tx.installmentId || tx.installment_id)===Number(inst.id) || (Number(tx.saleId)===Number(saleId) && Number(tx.installmentNumber)===Number(inst.installmentNumber)) || (!Number(tx.refId) && tx.description?.includes(`(${inst.installmentNumber})`) && tx.description?.includes(`(${sale.invoiceNo || ''})`))).reduce((sum,tx)=>sum+engine.toMinor(tx.amount||0),0);
                    const recordedPaid=this._editSalePaidCents(inst);
                    if (receiptCents>0 && receiptCents!==recordedPaid) {
                        alert(`لا يمكن إعادة جدولة هذا العقد الآن: إيصالات القسط رقم ${inst.installmentNumber} لا تطابق المبلغ المسجل داخل القسط. شغّل تقرير تدقيق الأقساط أولًا؛ لم نحذف أو نعدل أي إيصال.`);
                        return;
                    }
                }
                const lockedFaceCents = lockedRows.reduce((sum,inst)=>sum+engine.toMinor(inst.amount||0),0);
                const newContractDebtCents = engine.toMinor(Math.max(0,salePrice-preDownpayment));
                if (lockedFaceCents > newContractDebtCents) {
                    alert(`لا يمكن تخفيض مديونية العقد إلى أقل من قيمة الأقساط التي لها تحصيلات تاريخية محفوظة (${engine.fromMinor(lockedFaceCents).toLocaleString('ar-EG')} ج.م). لم يتم تعديل أي بيانات.`);
                    return;
                }
                const pendingCents = newContractDebtCents - lockedFaceCents;
                let pendingSchedule = [];
                if (pendingCents > 0) {
                    const maxLockedNumber = lockedRows.reduce((max,inst)=>Math.max(max,Number(inst.installmentNumber)||0),0);
                    if (lockedRows.length && preMonths <= maxLockedNumber) {
                        alert(`عدد الشهور المطلوب (${preMonths}) لا يمكن أن يقل عن رقم آخر قسط محفوظ (${maxLockedNumber})؛ عدّل المدة بحيث تستوعب الأقساط ذات التاريخ المحاسبي، أو راجع التحصيلات أولًا.`);
                        return;
                    }
                    const pendingCount = Math.max(1, preMonths - maxLockedNumber);
                    const startDate = lockedRows.length ? engine.addMonths(preFirstDate, maxLockedNumber) : preFirstDate;
                    pendingSchedule = engine.byMonths(engine.fromMinor(pendingCents), pendingCount, startDate).schedule;
                }
                preflightSchedulePlan = { scheduleWillChange, lockedRows, pendingSchedule, newContractDebtCents };
                if (scheduleWillChange && lockedRows.length) {
                    rescheduleApproved = await BakryDialogs.confirm("تنبيه محاسبي: توجد أقساط مسددة أو مسددة جزئيًا. سنحتفظ بها وبكل إيصالات الخزينة كما هي، وسنعيد إنشاء الأقساط غير المحصلة فقط. لن نحذف أي تحصيل تاريخي. هل تريد المتابعة؟");
                    if (!rescheduleApproved) return;
                }
            }

            // Disable submit button during save
            const btn = document.querySelector('#edit-sale-form button[type="submit"]');
            let originalBtnHtml = "";
            if (btn) {
                originalBtnHtml = btn.innerHTML;
                btn.disabled = true;
                btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري الحفظ...';
            }

            try {
                const unitToEdit = await MotoDB.getById('units', newUnitId);
                if (!unitToEdit) throw new Error('القطعة المختارة غير موجودة بالمخزون.');
                const stagedUnitUpdates = [];
                const supplierValue = document.getElementById('edit-sale-unit-supplier')?.value || '';
                const selectedSupplierId = supplierValue ? Number(supplierValue) : null;
                if (selectedSupplierId && !(await MotoDB.getById('suppliers', selectedSupplierId))) throw new Error('المورد المحدد لم يعد موجودًا؛ أعد فتح الفاتورة.');
                // Keep the unit identity independent, even when its chassis/motor text matches another unit.
                sale.unitCreatedFromSale = unitToEdit.createdFromSale === true;
                // Keep canonical SQLite keys and every supported legacy alias synchronized.
                // SQLite rejects conflicting alias values, so write the same normalized value
                // into all supported names in this one unit update.
                unitToEdit.chassisKey = newChassis;
                unitToEdit.chassis = newChassis;
                unitToEdit.chassisNo = newChassis;
                unitToEdit.chassis_key = newChassis;
                unitToEdit.motorKey = newMotor;
                unitToEdit.motor = newMotor;
                unitToEdit.engineNo = newMotor;
                unitToEdit.motor_key = newMotor;
                unitToEdit.color = newColor;
                unitToEdit.supplierId = selectedSupplierId;
                if (duplicateSerialUnits.length) unitToEdit.legacySerialCollision = true;
                stagedUnitUpdates.push({ store: 'units', row: unitToEdit, expectedCloudRevision: Number(unitToEdit._cloudRevision || 0) });
                const cachedEditedUnit = allUnits.find(u => Number(u.id) === newUnitId);

                sale.saleDate = saleDate;
                sale.notes = notes;
                // Invoice branch is a printable label only; preserve the stock/sale origin branch.
                const invoiceBranchSelect = document.getElementById('edit-sale-invoice-branch');
                const selectedInvoiceBranch = String(invoiceBranchSelect?.value || '').trim();
                sale.invoiceBranch = selectedInvoiceBranch || sale.branch || '';

                const oldSalePrice = sale.salePrice;
                sale.salePrice = salePrice;

                // Handle unit / product changes
                const oldUnitId = sale.unitId;
                const isUnitChanged = oldUnitId !== newUnitId;

                if (isUnitChanged) {
                    // 1. Release old unit back to inventory
                    if (oldUnitId) {
                        const oldUnit = await MotoDB.getById('units', oldUnitId);
                        if (oldUnit) {
                            oldUnit.status = 'متاح';
                            oldUnit.soldPrice = null;
                            oldUnit.soldDate = null;
                            stagedUnitUpdates.push({ store: 'units', row: oldUnit, expectedCloudRevision: Number(oldUnit._cloudRevision || 0) });
                        }
                    }
                    // 2. Mark new unit as sold
                    const newUnit = { ...unitToEdit, status: 'مباع', soldPrice: salePrice, soldDate: saleDate };
                    const stagedIndex = stagedUnitUpdates.findIndex(item => Number(item.row.id) === Number(newUnit.id));
                    if (stagedIndex >= 0) stagedUnitUpdates[stagedIndex] = { store: 'units', row: newUnit, expectedCloudRevision: Number(newUnit._cloudRevision || 0) };
                    else stagedUnitUpdates.push({ store: 'units', row: newUnit, expectedCloudRevision: Number(newUnit._cloudRevision || 0) });
                    sale.unitId = newUnitId;

                    const newProduct = newUnit ? allProducts.find(p => p.id === newUnit.productId) : null;
                    if (newProduct) {
                        sale.originalPrice = newProduct.price;
                    }
                } else {
                    // Update current unit's soldPrice and soldDate
                    const currentUnit = { ...unitToEdit, soldPrice: salePrice, soldDate: saleDate };
                    const stagedIndex = stagedUnitUpdates.findIndex(item => Number(item.row.id) === Number(currentUnit.id));
                    if (stagedIndex >= 0) stagedUnitUpdates[stagedIndex] = { store: 'units', row: currentUnit, expectedCloudRevision: Number(currentUnit._cloudRevision || 0) };
                    else stagedUnitUpdates.push({ store: 'units', row: currentUnit, expectedCloudRevision: Number(currentUnit._cloudRevision || 0) });
                }

                let recreateSchedule = false;
                let firstInstDateVal = '';
                let existingInsts = [];

                if (sale.type === 'installment') {
                    const downpayment = Number(document.getElementById('edit-sale-downpayment').value) || 0;
                    const months = Number(document.getElementById('edit-sale-months').value) || 12;
                    const monthlyPayment = Number(document.getElementById('edit-sale-monthly').value) || 0;
                    const guaranteeNotes = document.getElementById('edit-sale-guarantee-notes').value.trim();
                    firstInstDateVal = document.getElementById('edit-sale-first-inst-date').value;

                    const editGuarantors = {};
                    const editNids = new Set();
                    for (let number = 1; number <= 3; number++) {
                        const active = number <= this.editGuarantorsCount;
                        const read = field => active ? (document.getElementById(`edit-sale-g${number}-${field}`)?.value || '').trim() : '';
                        const values = {
                            name: read('name'), phone: read('phone'), nid: read('nid'),
                            address: read('address'), rel: read('rel')
                        };
                        if (values.nid && !/^\d{14}$/.test(values.nid)) {
                            alert(`الرقم القومي للضامن ${number} يجب أن يكون 14 رقماً، أو اتركه فارغاً.`);
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            return;
                        }
                        if (values.nid && editNids.has(values.nid)) {
                            alert('لا يمكن تكرار الرقم القومي بين الضامنين.');
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            return;
                        }
                        if (values.nid) editNids.add(values.nid);
                        editGuarantors[number] = values;
                    }

                    if (months > 120) {
                        alert("خطأ: مدة التقسيط كبيرة جداً (أكثر من 10 سنوات / 120 شهراً). يرجى زيادة قيمة القسط الشهري.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        return;
                    }
                    if (months <= 0) {
                        alert("خطأ: مدة التقسيط يجب أن تكون شهراً واحداً على الأقل.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        return;
                    }

                    const remainingAmount = window.BakryInstallmentEngine.roundMoney(salePrice - downpayment);
                    existingInsts = preflightInstallments;
                    recreateSchedule = Boolean(preflightSchedulePlan?.scheduleWillChange);
                    sale.downpayment = downpayment;
                    if (recreateSchedule) {
                        const lockedRows = preflightSchedulePlan?.lockedRows || [];
                        const pendingSchedule = preflightSchedulePlan?.pendingSchedule || [];
                        const completeSchedule = [
                            ...lockedRows.map(row => ({ installmentNumber:Number(row.installmentNumber), amount:Number(row.amount), dueDate:String(row.dueDate) })),
                            ...pendingSchedule.map((row,index) => ({ installmentNumber:(lockedRows.reduce((max,item)=>Math.max(max,Number(item.installmentNumber)||0),0)+index+1), amount:Number(row.amount), dueDate:row.dueDate }))
                        ].sort((a,b)=>a.installmentNumber-b.installmentNumber);
                        const lockedIds = new Set(lockedRows.map(inst => Number(inst.id)));
                        scheduleDeleteRows = existingInsts.filter(inst => !lockedIds.has(Number(inst.id)));
                        const maxLockedNumber = lockedRows.reduce((max,inst)=>Math.max(max,Number(inst.installmentNumber)||0),0);
                        scheduleCreateRows = pendingSchedule.map((item,index)=>({
                            saleId:Number(saleId), customerId:sale.customerId,
                            installmentNumber:maxLockedNumber+index+1,
                            amount:window.BakryInstallmentEngine.roundMoney(item.amount),
                            dueDate:item.dueDate,status:'pending',paidAmount:0,paidDate:null,notes:''
                        }));
                        const projectedRows = [
                            ...lockedRows,
                            ...pendingSchedule.map((row,index)=>({ id:-(index+1), saleId, installmentNumber:row.installmentNumber || (index+1), amount:row.amount, dueDate:row.dueDate, status:'pending', paidAmount:0 }))
                        ];
                        const totalMonths = completeSchedule.length;
                        const firstPending = pendingSchedule[0];
                        const lastScheduleItem = completeSchedule[completeSchedule.length-1];
                        sale.months = totalMonths || months;
                        sale.monthlyPayment = firstPending ? Number(firstPending.amount) : (completeSchedule[0]?.amount || monthlyPayment);
                        sale.remainingAmount = window.BakryInstallmentEngine.fromMinor(window.BakryInstallmentEngine.outstanding(projectedRows));
                        sale.lastInstallment = lastScheduleItem?.amount || 0;
                        sale.installmentScheduleType = 'normal';
                        sale.installmentSchedule = completeSchedule;
                    }
                    sale.guaranteeNotes = guaranteeNotes;
                    sale.firstInstallmentDate = firstInstDateVal;

                    for (let number = 1; number <= 3; number++) {
                        const values = editGuarantors[number] || { name:'', phone:'', nid:'', rel:'', address:'' };
                        sale[`g${number}_name`] = values.name;
                        sale[`g${number}_phone`] = values.phone ? App.Security.encrypt(values.phone) : '';
                        sale[`g${number}_nid`] = values.nid ? App.Security.encrypt(values.nid) : '';
                        sale[`g${number}_rel`] = values.rel;
                        sale[`g${number}_address`] = values.address;
                    }
                }

                const customerSelectValue = document.getElementById('edit-sale-customer-select')?.value || String(sale.customerId || '');
                const selectedCustomerId = Number(customerSelectValue);
                const selectedCustomer = await MotoDB.getById('customers', selectedCustomerId);
                if (!selectedCustomer) throw new Error('العميل المحدد غير موجود؛ أعد فتح الفاتورة.');
                const priorCustomerId = Number(sale.customerId);
                sale.customerId = selectedCustomerId;
                // New schedule rows are prepared before the customer selector is resolved.
                // Bind them now so no new installment is left under the previous customer.
                for (const installment of scheduleCreateRows) installment.customerId = selectedCustomerId;
                const linkedUpdates = [...stagedUnitUpdates];
                const allNotes = await MotoDB.getAll('collection_notes');
                for (const note of allNotes.filter(item => Number(item.saleId) === saleId && Number(item.customerId || priorCustomerId) !== selectedCustomerId)) {
                    linkedUpdates.push({ store: 'collection_notes', row: { ...note, customerId: selectedCustomerId }, expectedCloudRevision: Number(note._cloudRevision || 0) });
                }
                if (selectedCustomerId !== priorCustomerId) {
                    const rowsToRelink = recreateSchedule ? (preflightSchedulePlan?.lockedRows || []) : preflightInstallments;
                    for (const installment of rowsToRelink) {
                        if (Number(installment.customerId) !== selectedCustomerId) linkedUpdates.push({ store: 'installments', row: { ...installment, customerId: selectedCustomerId }, expectedCloudRevision: Number(installment._cloudRevision || 0) });
                    }
                }
                const txs = await MotoDB.getAll('transactions');
                const saleUnitForDesc = stagedUnitUpdates.find(item => Number(item.row.id) === Number(sale.unitId))?.row || await MotoDB.getById('units', sale.unitId);
                const unitProduct = saleUnitForDesc ? await MotoDB.getById('products', saleUnitForDesc.productId) : null;
                const supplierForDesc = saleUnitForDesc?.supplierId ? await MotoDB.getById('suppliers', saleUnitForDesc.supplierId) : null;
                const priorUnitForDesc = allUnits.find(item => Number(item.id) === Number(sale.unitId));
                const priorProductForDesc = priorUnitForDesc ? await MotoDB.getById('products', priorUnitForDesc.productId) : null;
                const paymentMethod = document.getElementById('edit-sale-payment-method')?.value || 'نقدي';
                const additionalTransactions = [];
                if (sale.type === 'installment' && window.BakryInstallmentEngine.toMinor(originalSaleDownpayment) !== window.BakryInstallmentEngine.toMinor(sale.downpayment || 0)) {
                    const engine = window.BakryInstallmentEngine;
                    // Reconcile the entered downpayment against posted treasury receipts before changing it.
                const linkedDeposits = txs.filter(tx => {
                        if (tx.category !== 'مقدم قسط' || tx.reversedAt || tx.reversedByTransactionId) return false;
                        const direct = Number(tx.refId) === saleId || Number(tx.saleId) === saleId;
                        const legacy = sale.invoiceNo && String(tx.description || '').includes(`(${sale.invoiceNo})`);
                        return direct || legacy;
                    });
                    const recordedDepositCents = linkedDeposits.reduce((sum, tx) => sum + (tx.type === 'صرف' ? -engine.toMinor(tx.amount || 0) : tx.type === 'قبض' ? engine.toMinor(tx.amount || 0) : 0), 0);
                    const originalDepositCents = engine.toMinor(originalSaleDownpayment);
                    if (recordedDepositCents !== originalDepositCents) {
                        throw new Error('تعذر تعديل المقدم بأمان: إجمالي إيصالات المقدم الفعلية لا يطابق المقدم المسجل في الفاتورة. راجع حركة الخزينة أولًا؛ لم يتم تعديل أي بيانات.');
                    }
                    const deltaCents = engine.toMinor(sale.downpayment || 0) - originalDepositCents;
                    if (deltaCents !== 0) {
                        const txCode = await MotoDB.generateNextTxCode();
                        const now = new Date();
                        const txDate = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
                        const adjustmentAmount = engine.fromMinor(Math.abs(deltaCents));
                        const adjustmentType = deltaCents > 0 ? 'قبض' : 'صرف';
                        const adjustmentAction = deltaCents > 0 ? 'تحصيل فرق المقدم' : 'رد فرق المقدم';
                        additionalTransactions.push({
                            store: 'transactions',
                            row: {
                                code: txCode, date: txDate, type: adjustmentType, category: 'مقدم قسط',
                                amount: adjustmentAmount,
                                description: `${adjustmentAction} لعقد الفاتورة (${sale.invoiceNo}) للعميل (${selectedCustomer.name || ''}) بسبب تعديل بيانات العقد.`,
                                refId: saleId, saleId, customerId: selectedCustomerId,
                                paymentMethod, user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات'
                            }
                        });
                    }
                }
                for (const tx of txs) {
                    // Never rewrite posted installment receipts or their historic customer descriptions.
                    // The difference in downpayment, when any, is a separate treasury entry in the same transaction.
                    if (sale.type === 'cash' && Number(tx.refId) === saleId && tx.category === 'مبيعات كاش') {
                        const description = `فاتورة بيع كاش رقم (${sale.invoiceNo}) للعميل (${selectedCustomer.name || ''}) - فرع (${sale.branch}) - شاسيه: ${saleUnitForDesc?.chassis || ''}`;
                        linkedUpdates.push({ store: 'transactions', row: { ...tx, amount: salePrice, date: `${saleDate} ${(String(tx.date || '').split(' ')[1] || '12:00')}`, description, paymentMethod }, expectedCloudRevision: Number(tx._cloudRevision || 0) });
                    }
                    if (tx.category === 'شراء بضاعة' && Number(tx.refId) === Number(sale.unitId)) {
                        let description = String(tx.description || '');
                        const originalUnit = allUnits.find(item => Number(item.id) === Number(sale.unitId));
                        if (originalUnit) {
                            if (originalUnit.chassis) description = description.split(String(originalUnit.chassis)).join(String(saleUnitForDesc?.chassis || ''));
                            if (originalUnit.motor) description = description.split(String(originalUnit.motor)).join(String(saleUnitForDesc?.motor || ''));
                        }
                        if (priorProductForDesc?.brand && unitProduct?.brand) description = description.split(String(priorProductForDesc.brand)).join(String(unitProduct.brand));
                        description = description.replace(/\s*من المورد \([^)]*\)/, '');
                        if (supplierForDesc?.name) description += ` من المورد (${supplierForDesc.name})`;
                        linkedUpdates.push({ store: 'transactions', row: { ...tx, description }, expectedCloudRevision: Number(tx._cloudRevision || 0) });
                    }
                }
                // De-duplicate linked updates by store/id, keeping the last fully composed row.
                const linkedMap = new Map();
                for (const item of linkedUpdates) linkedMap.set(`${item.store}:${Number(item.row.id)}`, item);
                const atomicExtras = [...linkedMap.values()];
                const changedFields = [
                    `تاريخ البيع: ${saleDate}`, `قيمة الفاتورة: ${salePrice.toLocaleString('ar-EG')} ج.م`,
                    `العميل: ${selectedCustomer.name}`, `الشاسيه: ${saleUnitForDesc?.chassis || ''}`,
                    `الموتور: ${saleUnitForDesc?.motor || ''}`, `المورد: ${supplierForDesc?.name || 'بدون مورد'}`,
                    `طريقة السداد: ${paymentMethod}`
                ];
                const adjustmentSummary = additionalTransactions.length ? `\n\nتسوية الخزينة التي ستُسجل مع التعديل: ${additionalTransactions.map(item => `${item.row.type} ${Number(item.row.amount).toLocaleString('ar-EG')} ج.م — ${item.row.description}`).join('\n')}\nلن يتم تعديل إيصالات المقدم القديمة.` : '';
                const previewMessage = `معاينة التعديل قبل الحفظ\nفاتورة رقم ${sale.invoiceNo}\n${changedFields.join('\n')}${adjustmentSummary}\n\nسيتم حفظ التغييرات في عملية SQLite محمية وذرية، مع إعادة بناء ${scheduleDeleteRows.length} قسط غير محصل فقط. تم الاحتفاظ بالأقساط المحصلة جزئيًا/كليًا وإيصالاتها كما هي. هل تعتمد التعديل؟`;
                if (!await BakryDialogs.confirm(previewMessage)) {
                    if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                    return;
                }
                if (recreateSchedule) {
                    await MotoDB.applyInstallmentScheduleChange({
                        sale, expectedSaleRevision: Number(sale._cloudRevision || 0),
                        expectedInstallmentRows: preflightInstallments,
                        deleteInstallments: scheduleDeleteRows, installments: scheduleCreateRows,
                        additionalUpdates: atomicExtras,
                        additionalTransactions,
                        auditDetails: `تعديل الفاتورة ${sale.invoiceNo} · تحديث العميل والوحدة والمورد وطريقة السداد والقيود المرتبطة في معاملة ذرية واحدة.`
                    });
                } else {
                    await MotoDB.applyDataConsistencyBatch({
                        updates: [{ store: 'sales', row: sale, expectedCloudRevision: Number(sale._cloudRevision || 0) }, ...atomicExtras],
                        action: 'تعديل فاتورة مترابط',
                        details: `تعديل الفاتورة ${sale.invoiceNo} · تحديث العميل والوحدة والمورد وطريقة السداد والقيود المرتبطة في معاملة ذرية واحدة.`
                    });
                }
                if (cachedEditedUnit) { const latestUnit = await MotoDB.getById('units', newUnitId); if (latestUnit) Object.assign(cachedEditedUnit, latestUnit); }
                if (newUnitId !== Number(sale.unitId)) { /* retained for clarity: unit relation is now saved atomically */ }

                App.logActivity("تعديل فاتورة", `تعديل بيانات الفاتورة رقم (${sale.invoiceNo}) بقيمة (${salePrice.toLocaleString('ar-EG')} ج.م)`);
                await App.saveAutoBackup();

                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = originalBtnHtml;
                }

                alert("تم تحديث وحفظ بيانات الفاتورة بنجاح!");
                document.getElementById('edit-sale-modal').classList.add('hidden');
                App.switchTab('sales');
                this.switchSubTab('log');
            } catch (err) {
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = originalBtnHtml;
                }
                alert("فشل التعديل: " + err);
            }
        }
    };

/* HF59 — direct chassis/motor lookup and responsive invoice modals. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const normalize = value => String(value ?? '').toLocaleLowerCase('ar').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[\s\-_/]+/g,'');
  const dateLabel = value => { if(!value)return 'غير مسجل';const match=String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);return match?match[3]+'/'+match[2]+'/'+match[1]:String(value); };
  let lookupSelectedUnitId=null,purchaseLookupPromise=null,lookupInventoryPromise=null,lookupUnitsCache=null,lookupProductsCache=null,lookupSuppliersCache=null;
  const units=()=>{const rows=typeof allUnits!=='undefined'&&Array.isArray(allUnits)?allUnits:(Array.isArray(window.allUnits)?window.allUnits:[]);return rows.length?rows:(lookupUnitsCache||[]);};
  const products=()=>{const rows=typeof allProducts!=='undefined'&&Array.isArray(allProducts)?allProducts:(Array.isArray(window.allProducts)?window.allProducts:[]);return rows.length?rows:(lookupProductsCache||[]);};
  const suppliers=()=>{const rows=typeof allSuppliers!=='undefined'&&Array.isArray(allSuppliers)?allSuppliers:(Array.isArray(window.allSuppliers)?window.allSuppliers:[]);return rows.length?rows:(lookupSuppliersCache||[]);};
  async function ensureLookupInventory(){if(units().length&&products().length)return;if(!lookupInventoryPromise){const load=async store=>{let rows=App.PageData?.get?await App.PageData.get(store):[];if(!Array.isArray(rows)||!rows.length)rows=await MotoDB.getAll(store);return rows;};lookupInventoryPromise=Promise.all([load('units'),load('products'),load('suppliers')]).then(([u,p,s])=>{lookupUnitsCache=u;lookupProductsCache=p;lookupSuppliersCache=s;return true;}).catch(error=>{lookupInventoryPromise=null;throw error;});}return lookupInventoryPromise;}
  const getUnit=id=>units().find(row=>Number(row.id)===Number(id));
  const getProduct=unit=>products().find(row=>Number(row.id)===Number(unit?.productId));
  async function purchaseIndex(){if(!purchaseLookupPromise)purchaseLookupPromise=Promise.all([MotoDB.getAll('purchase_items'),MotoDB.getAll('purchases')]).then(([items,purchases])=>({items,purchases})).catch(error=>{purchaseLookupPromise=null;throw error;});return purchaseLookupPromise;}
  async function renderVehicleDetails(unit){
    const host=document.getElementById('sale-unit-lookup-details');if(!host||!unit)return;
    await ensureLookupInventory();
    const product=getProduct(unit);let purchase=null;
    try{const index=await purchaseIndex();const item=index.items.find(row=>Number(row.unitId)===Number(unit.id));purchase=item?index.purchases.find(row=>Number(row.id)===Number(item.purchaseId)):null;}catch(error){console.warn('تعذر قراءة تاريخ توريد المركبة:',error);}
    const supplierId=Number(unit.supplierId||purchase?.supplierId||product?.supplierId||0),supplier=suppliers().find(row=>Number(row.id)===supplierId);
    const model=[product?.brand||product?.name,product?.model,product?.year].filter(Boolean).join(' — ')||'غير محدد';
    const type=product?.type||product?.category||unit.type||unit.category||'غير محدد';
    const availability=String(unit.status||'').trim()==='متاح'?'متاحة':'غير متاحة';
    const fields=[['المورد',supplier?.name||purchase?.supplierName||'غير مسجل'],['رقم الشاسيه',unit.chassis||unit.chassisNumber||unit.chassisNo||'—'],['رقم الموتور',unit.motor||unit.motorNumber||unit.engineNo||'—'],['النوع',type],['الموديل',model],['الفرع',unit.branch||unit.branchName||'—'],['اللون',unit.color||'—'],['تاريخ التوريد',dateLabel(purchase?.purchaseDate||purchase?.date||unit.receivedDate||unit.createdAt)],['الحالة',availability]];
    host.innerHTML='<div class="sale-unit-lookup-details-grid">'+fields.map(([label,value])=>'<div class="sale-unit-lookup-detail"><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>').join('')+'</div>';
  }
  function showLookupResults(query){
    const host=document.getElementById('sale-unit-lookup-results');if(!host)return;const term=normalize(query);if(term.length<2){host.innerHTML='';return;}
    const matches=units().filter(unit=>normalize(unit.chassis||unit.chassisNumber||unit.chassisNo).includes(term)||normalize(unit.motor||unit.motorNumber||unit.engineNo).includes(term)).sort((a,b)=>(a.status==='متاح'?0:1)-(b.status==='متاح'?0:1)).slice(0,20);
    if(!matches.length){host.innerHTML='<div class="sale-unit-lookup-empty">لا توجد مركبات مطابقة لرقم الشاسيه أو الموتور.</div>';return;}
    host.innerHTML=matches.map(unit=>{const product=getProduct(unit),available=String(unit.status||'').trim()==='متاح';const label=[product?.brand||product?.name||'مركبة',unit.chassis||unit.chassisNumber||'بدون شاسيه',unit.motor||unit.motorNumber||'بدون موتور',unit.branch||''].filter(Boolean).join(' · ');return '<button type="button" class="sale-unit-lookup-result '+(available?'is-available':'is-unavailable')+'" data-unit-id="'+Number(unit.id)+'"><span>'+esc(label)+'</span><strong>'+(available?'متاحة':'غير متاحة')+'</strong></button>';}).join('');
    host.querySelectorAll('[data-unit-id]').forEach(button=>button.addEventListener('click',()=>selectLookupUnit(Number(button.dataset.unitId))));
  }
  function ensureOption(select,value,label){if(!select||value===undefined||value===null||value==='')return;if(!Array.from(select.options).some(option=>String(option.value)===String(value))){const option=document.createElement('option');option.value=String(value);option.textContent=String(label||value);select.appendChild(option);}}
  async function selectLookupUnit(unitId){
    await ensureLookupInventory();
    const unit=getUnit(unitId);if(!unit)return;
    if(String(unit.status||'').trim()!=='متاح'){lookupSelectedUnitId=null;await renderVehicleDetails(unit);return;}
    lookupSelectedUnitId=Number(unit.id);
    const product=getProduct(unit),branchSelect=document.getElementById('sale-branch-select'),productSelect=document.getElementById('sale-product-select'),unitSelect=document.getElementById('sale-unit-select');
    const branchIdentifier=unit.branchUuid||unit.branchId||unit.branch_id||unit.branch||unit.branchName;
    let branchName='';
    try {
      branchName=await (window.BakryBranchIdentity?.resolveName(branchIdentifier,unit.branchName,unit.branch,unit.branchLabel)||Promise.resolve(''));
    } catch (_) {}
    const isBranchIdentifier=value=>/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(value||'').trim())||/^\d+$/.test(String(value||'').trim());
    if(!branchName||isBranchIdentifier(branchName)){
      const known=[unit.branchName,unit.branch,unit.branchLabel].map(value=>String(value||'').trim()).find(value=>
        value&&!isBranchIdentifier(value)&&(
          (typeof BRANCHES==='undefined'||!Array.isArray(BRANCHES)||BRANCHES.includes(value))||
          Array.from(branchSelect?.options||[]).some(option=>String(option.value)===value)
        ));
      branchName=known||'';
    }
    if(branchSelect&&branchName){ensureOption(branchSelect,branchName,branchName);branchSelect.value=branchName;}
    const productLabel=[product?.brand||product?.name||'الموديل',product?.year,product?.cc].filter(Boolean).join(' — ');ensureOption(productSelect,unit.productId,productLabel);if(productSelect)productSelect.value=String(unit.productId);
    if(typeof App.Sales?.onProductChange==='function')await App.Sales.onProductChange(String(unit.productId));
    ensureOption(unitSelect,unit.id,[unit.chassis||unit.chassisNumber||'بدون شاسيه',unit.motor||unit.motorNumber||'بدون موتور'].join(' — '));if(unitSelect)unitSelect.value=String(unit.id);
    if(typeof App.Sales?.onUnitChange==='function')await App.Sales.onUnitChange(String(unit.id));
    await renderVehicleDetails(unit);
    const results=document.getElementById('sale-unit-lookup-results');if(results)results.innerHTML='';
    const input=document.getElementById('sale-unit-lookup-search');if(input)input.value=unit.chassis||unit.chassisNumber||unit.motor||unit.motorNumber||'';
  }
  function clearVehicleLookup(){
    const wasLookupSelected=lookupSelectedUnitId!==null;lookupSelectedUnitId=null;
    const input=document.getElementById('sale-unit-lookup-search'),results=document.getElementById('sale-unit-lookup-results'),details=document.getElementById('sale-unit-lookup-details');
    if(input)input.value='';if(results)results.innerHTML='';if(details)details.innerHTML='';
    if(wasLookupSelected){const unitSelect=document.getElementById('sale-unit-select'),productSelect=document.getElementById('sale-product-select');if(unitSelect)unitSelect.value='';if(productSelect){productSelect.value='';if(typeof App.Sales?.onProductChange==='function')App.Sales.onProductChange('');}if(typeof App.Sales?.onUnitChange==='function')App.Sales.onUnitChange('');}
  }
  function initVehicleLookup(){
    const container=document.getElementById('sale-unit-select-container');if(!container||container.dataset.hf59LookupReady==='1')return;container.dataset.hf59LookupReady='1';
    let wrapper=document.getElementById('sale-unit-lookup');
    if(!wrapper){wrapper=document.createElement('section');wrapper.className='sale-unit-lookup';wrapper.id='sale-unit-lookup';wrapper.innerHTML='<label for="sale-unit-lookup-search">بحث مباشر برقم الشاسيه أو رقم الموتور</label><input id="sale-unit-lookup-search" type="search" autocomplete="off" placeholder="اكتب رقم الشاسيه أو الموتور للبحث في المخزون…"><div id="sale-unit-lookup-results" class="sale-unit-lookup-results" role="listbox"></div><div id="sale-unit-lookup-details" class="sale-unit-lookup-details" aria-live="polite"></div>';const row=container.querySelector('.search-selection-row');container.insertBefore(wrapper,row||container.firstChild);}
    wrapper.querySelector('#sale-unit-lookup-search')?.addEventListener('input',event=>{const value=event.target.value;void ensureLookupInventory().then(()=>showLookupResults(value)).catch(error=>{const results=document.getElementById('sale-unit-lookup-results');if(results)results.innerHTML='<div class="sale-unit-lookup-empty">تعذر تحميل بيانات المخزون للبحث.</div>';console.warn(error);});});
    const page=document.getElementById('sales-page');if(page&&window.MutationObserver)new MutationObserver(()=>{if(!page.classList.contains('active'))clearVehicleLookup();}).observe(page,{attributes:true,attributeFilter:['class']});
  }
  const originalUnitChange=App.Sales?.onUnitChange;
  if(typeof originalUnitChange==='function')App.Sales.onUnitChange=function(unitId){const result=originalUnitChange.call(this,unitId),unit=getUnit(unitId);if(unit)void renderVehicleDetails(unit);else{const host=document.getElementById('sale-unit-lookup-details');if(host)host.innerHTML='';}return result;};
  function addModalLoader(modalId,message){
    const modal=document.getElementById(modalId);if(!modal)return null;const target=modal.querySelector('.modal-body')||modal.querySelector('.modal-content')||modal;
    const priorPosition=target.style.position;target.style.position='relative';const overlay=document.createElement('div');overlay.className='bakry-modal-loading-overlay';overlay.innerHTML='<span class="bakry-modal-loading-spinner" aria-hidden="true"></span><strong>'+esc(message)+'</strong>';target.appendChild(overlay);modal.classList.remove('hidden');modal.setAttribute('aria-busy','true');return {modal,overlay,target,priorPosition};
  }
  const modalSequences=new Map();
  function wrapModalMethod(method,modalId,message){const original=App.Sales?.[method];if(typeof original!=='function')return;App.Sales[method]=async function(...args){const sequence=(modalSequences.get(modalId)||0)+1;modalSequences.set(modalId,sequence);const loading=addModalLoader(modalId,message);let closedByUser=false;const onModalClick=()=>{if(loading?.modal.classList.contains('hidden'))closedByUser=true;};loading?.modal.addEventListener('click',onModalClick);try{const result=await original.apply(this,args);if(closedByUser&&modalSequences.get(modalId)===sequence)loading?.modal.classList.add('hidden');return result;}finally{loading?.modal.removeEventListener('click',onModalClick);if(loading){loading.overlay.remove();loading.modal.removeAttribute('aria-busy');loading.target.style.position=loading.priorPosition;}}};}
  wrapModalMethod('openEditSaleModal','edit-sale-modal','جارٍ تحميل بيانات الفاتورة…');
  wrapModalMethod('viewInvoice','receipt-print-modal','جارٍ تجهيز الفاتورة التفصيلية…');
  App.Sales.clearVehicleLookup=clearVehicleLookup;
  window.addEventListener('bakry:sqlite-change',event=>{const stores=event?.detail?.stores||[];if(stores.some(name=>['units','products','suppliers','purchases','purchase_items'].includes(String(name)))){lookupInventoryPromise=null;purchaseLookupPromise=null;lookupUnitsCache=lookupProductsCache=lookupSuppliersCache=null;}});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initVehicleLookup,{once:true});else initVehicleLookup();
})();
