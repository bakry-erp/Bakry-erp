/* Bakry ERP V9.3.8 — Sales business module. Load after js/app.js. */
App.Sales = {
        activeSubTab: 'checkout',
        customerMode: 'search',
        unitMode: 'select',
        selectedCustomerId: null,
        selectedProductId: null,
        selectedUnitId: null,
        isSubmitting: false,
        guarantorsCount: 2,
        editGuarantorsCount: 2,
        customInstallmentSchedule: [],
        _customScheduleOriginal: [],
        _customScheduleMonths: 0,

        setGuarantorsCount: function(count) {
            this.guarantorsCount = Number(count) || 1;
            const btn1 = document.getElementById('btn-guar-count-1');
            const btn2 = document.getElementById('btn-guar-count-2');
            const g2Box = document.getElementById('g2-box');
            const g1Title = document.getElementById('g1-box-title');
            const secTitle = document.getElementById('guarantors-section-title');

            if (this.guarantorsCount === 1) {
                if (btn1) btn1.classList.add('active');
                if (btn2) btn2.classList.remove('active');
                if (g2Box) g2Box.classList.add('hidden');
                if (g1Title) g1Title.textContent = 'بيانات الضامن (الكفيل الوحيد)';
                if (secTitle) secTitle.innerHTML = '<i class="fa-solid fa-people-arrows header-icon"></i> 3. بيانات الضامن (إجباري للتقسيط - ضامن واحد)';
                
                ['g2-name', 'g2-phone', 'g2-nid', 'g2-rel', 'g2-address'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.value = '';
                });
                const g2Alert = document.getElementById('g2-nid-alert');
                if (g2Alert) { g2Alert.innerHTML = ''; g2Alert.classList.add('hidden'); }
            } else {
                if (btn1) btn1.classList.remove('active');
                if (btn2) btn2.classList.add('active');
                if (g2Box) g2Box.classList.remove('hidden');
                if (g1Title) g1Title.textContent = 'الضامن الأول';
                if (secTitle) secTitle.innerHTML = '<i class="fa-solid fa-people-arrows header-icon"></i> 3. بيانات الضامنين (إجباري للتقسيط - اثنان ضامن)';
            }
        },

        toggleEditGuarantorsCount: function(count) {
            this.editGuarantorsCount = Number(count) || 1;
            const g2Box = document.getElementById('edit-sale-g2-box');
            const g1Title = document.getElementById('edit-sale-g1-title');
            if (this.editGuarantorsCount === 1) {
                if (g2Box) g2Box.style.display = 'none';
                if (g1Title) g1Title.textContent = 'بيانات الضامن (الكفيل الوحيد):';
                const g2Alert = document.getElementById('edit-sale-g2-nid-alert');
                if (g2Alert) { g2Alert.innerHTML = ''; g2Alert.classList.add('hidden'); }
            } else {
                if (g2Box) g2Box.style.display = 'block';
                if (g1Title) g1Title.textContent = 'بيانات الضامن الأول (الكفيل):';
            }
        },

        onNewCustNidInput: function() {
            const input = document.getElementById('sale-new-cust-nid');
            if (!input) return;
            App.DuplicateChecker.onNidInput(input, 'sale-new-cust-nid-alert', 'المشتري', (nid) => {
                const g1Nid = (document.getElementById('g1-nid')?.value || '').trim();
                const g2Nid = (document.getElementById('g2-nid')?.value || '').trim();
                if (g1Nid && g1Nid === nid) return 'لا يمكن أن يكون المشتري هو نفس الضامن الأول في نفس العملية!';
                if (this.guarantorsCount === 2 && g2Nid && g2Nid === nid) return 'لا يمكن أن يكون المشتري هو نفس الضامن الثاني في نفس العملية!';
                return null;
            });
        },

        onGuarNidInput: function(guarNum) {
            if (guarNum === 1) {
                const input = document.getElementById('g1-nid');
                if (!input) return;
                App.DuplicateChecker.onNidInput(input, 'g1-nid-alert', 'الضامن الأول', (nid) => {
                    let custNid = '';
                    if (this.customerMode === 'direct') {
                        custNid = (document.getElementById('sale-new-cust-nid')?.value || '').trim();
                    } else if (this.selectedCustomerId) {
                        const cust = allCustomers.find(c => c.id === this.selectedCustomerId);
                        if (cust) custNid = (App.Security.decrypt(cust.nid) || cust.nid || '').trim();
                    }
                    if (custNid && custNid === nid) return 'لا يمكن أن يكون الضامن الأول هو نفس المشتري في الفاتورة!';
                    if (this.guarantorsCount === 2) {
                        const g2Nid = (document.getElementById('g2-nid')?.value || '').trim();
                        if (g2Nid && g2Nid === nid) return 'لا يمكن تكرار نفس الرقم القومي للضامن الأول والضامن الثاني!';
                    }
                    return null;
                });
            } else {
                const input = document.getElementById('g2-nid');
                if (!input) return;
                App.DuplicateChecker.onNidInput(input, 'g2-nid-alert', 'الضامن الثاني', (nid) => {
                    let custNid = '';
                    if (this.customerMode === 'direct') {
                        custNid = (document.getElementById('sale-new-cust-nid')?.value || '').trim();
                    } else if (this.selectedCustomerId) {
                        const cust = allCustomers.find(c => c.id === this.selectedCustomerId);
                        if (cust) custNid = (App.Security.decrypt(cust.nid) || cust.nid || '').trim();
                    }
                    if (custNid && custNid === nid) return 'لا يمكن أن يكون الضامن الثاني هو نفس المشتري في الفاتورة!';
                    const g1Nid = (document.getElementById('g1-nid')?.value || '').trim();
                    if (g1Nid && g1Nid === nid) return 'لا يمكن تكرار نفس الرقم القومي للضامن الأول والضامن الثاني!';
                    return null;
                });
            }
        },

        onEditGuarNidInput: function(guarNum) {
            if (guarNum === 1) {
                const input = document.getElementById('edit-sale-g1-nid');
                if (!input) return;
                App.DuplicateChecker.onNidInput(input, 'edit-sale-g1-nid-alert', 'الضامن الأول', (nid) => {
                    if (this.editGuarantorsCount === 2) {
                        const g2Nid = (document.getElementById('edit-sale-g2-nid')?.value || '').trim();
                        if (g2Nid && g2Nid === nid) return 'لا يمكن تكرار نفس الرقم القومي للضامن الأول والضامن الثاني!';
                    }
                    return null;
                });
            } else {
                const input = document.getElementById('edit-sale-g2-nid');
                if (!input) return;
                App.DuplicateChecker.onNidInput(input, 'edit-sale-g2-nid-alert', 'الضامن الثاني', (nid) => {
                    const g1Nid = (document.getElementById('edit-sale-g1-nid')?.value || '').trim();
                    if (g1Nid && g1Nid === nid) return 'لا يمكن تكرار نفس الرقم القومي للضامن الأول والضامن الثاني!';
                    return null;
                });
            }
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
            // 1. Populate Branches in sale-direct-branch
            const branchSelect = document.getElementById('sale-direct-branch');
            if (branchSelect) {
                const curVal = branchSelect.value;
                branchSelect.innerHTML = '';
                BRANCHES.forEach(b => {
                    branchSelect.innerHTML += `<option value="${b}">${b}</option>`;
                });
                const mainBranch = document.getElementById('sale-branch-select')?.value;
                if (mainBranch && BRANCHES.includes(mainBranch)) {
                    branchSelect.value = mainBranch;
                } else if (curVal && BRANCHES.includes(curVal)) {
                    branchSelect.value = curVal;
                }
            }

            // 2. Populate Models in sale-direct-model-select
            const modelSelect = document.getElementById('sale-direct-model-select');
            if (modelSelect) {
                const curModelVal = modelSelect.value || '__new__';
                modelSelect.innerHTML = '<option value="__new__">➕ كتابة موديل جديد يدوي...</option>';
                allProducts.forEach(p => {
                    modelSelect.innerHTML += `<option value="${p.id}">${p.brand} (${p.year}) - ${p.cc}</option>`;
                });
                if (curModelVal && modelSelect.querySelector(`option[value="${curModelVal}"]`)) {
                    modelSelect.value = curModelVal;
                } else {
                    modelSelect.value = '__new__';
                }
                this.onDirectModelSelectChange();
            }

            // 3. Populate Suppliers in sale-direct-supplier-select
            const supSelect = document.getElementById('sale-direct-supplier-select');
            if (supSelect) {
                const curSupVal = supSelect.value || '__new__';
                supSelect.innerHTML = '<option value="__new__">➕ كتابة مورد جديد يدوي...</option>';
                allSuppliers.forEach(s => {
                    supSelect.innerHTML += `<option value="${s.id}">${s.name} (${s.type || 'مورد'})</option>`;
                });
                if (curSupVal && supSelect.querySelector(`option[value="${curSupVal}"]`)) {
                    supSelect.value = curSupVal;
                } else {
                    supSelect.value = '__new__';
                }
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
            prodSelect.innerHTML = '<option value="">-- اختر موديل الدراجة النارية --</option>';
            allProducts.forEach(p => {
                prodSelect.innerHTML += `<option value="${p.id}">${p.brand} (${p.year}) - ${p.cc}</option>`;
            });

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
            
            // Reset duplicate alert boxes
            ['sale-new-cust-nid-alert', 'g1-nid-alert', 'g2-nid-alert', 'sale-direct-chassis-alert', 'sale-direct-motor-alert'].forEach(id => {
                const el = document.getElementById(id);
                if (el) { el.innerHTML = ''; el.classList.add('hidden'); }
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
            this.setGuarantorsCount(2);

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
                const decPhone = App.Security.decrypt(c.phone) || c.phone || '';
                const decNid = App.Security.decrypt(c.nid) || c.nid || '';
                return c.name.toLowerCase().includes(query.toLowerCase()) ||
                       decPhone.includes(query) ||
                       decNid.includes(query) ||
                       (c.code && c.code.toLowerCase().includes(query.toLowerCase()));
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
                const decPhone = App.Security.decrypt(c.phone) || c.phone || '';
                const decNid = App.Security.decrypt(c.nid) || c.nid || '';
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
            const availUnits = allUnits.filter(u => u.productId === this.selectedProductId && u.status === 'متاح' && u.branch === activeBranch);
            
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
                if (preSalePrice <= 0) { rejectBeforeSave("سعر البيع المسجل للفاتورة غير صحيح."); return; }

                let preBuyerNid = '';
                if (this.customerMode === 'direct') {
                    const n = (document.getElementById('sale-new-cust-name')?.value || '').trim();
                    const p = (document.getElementById('sale-new-cust-phone')?.value || '').trim();
                    preBuyerNid = (document.getElementById('sale-new-cust-nid')?.value || '').trim();
                    const a = (document.getElementById('sale-new-cust-address')?.value || '').trim();
                    if (!n) { rejectBeforeSave('يرجى إدخال اسم العميل الجديد كاملاً.'); return; }
                    if (!p) { rejectBeforeSave('يرجى إدخال رقم هاتف العميل الجديد.'); return; }
                    if (preBuyerNid.length !== 14 || isNaN(preBuyerNid)) { rejectBeforeSave('يرجى إدخال الرقم القومي للعميل صحيحاً ومكوناً من 14 رقماً بالتمام.'); return; }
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
                    if (allUnits.some(u => (u.chassis || '').trim().toLowerCase() === preChassis.toLowerCase())) { rejectBeforeSave(`رقم الشاسيه (${preChassis}) مسجل مسبقاً بالنظام ولا يمكن استخدامه مرة أخرى.`); return; }
                    if (allUnits.some(u => (u.motor || '').trim().toLowerCase() === preMotor.toLowerCase())) { rejectBeforeSave(`رقم الموتور (${preMotor}) مسجل مسبقاً بالنظام ولا يمكن استخدامه مرة أخرى.`); return; }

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
                }

                if (preType === 'installment') {
                    const preMonths = Number(document.getElementById('sale-months')?.value) || 0;
                    const preFirstDate = document.getElementById('sale-first-inst-date')?.value || '';
                    if (preMonths > 120) { rejectBeforeSave('خطأ: مدة التقسيط كبيرة جداً (أكثر من 10 سنوات / 120 شهراً).'); return; }
                    if (preMonths <= 0) { rejectBeforeSave('خطأ: مدة التقسيط يجب أن تكون شهراً واحداً على الأقل.'); return; }
                    if (!preFirstDate) { rejectBeforeSave('خطأ: يرجى تحديد تاريخ أول قسط قبل حفظ الفاتورة.'); return; }

                    const g1 = {
                        name: (document.getElementById('g1-name')?.value || '').trim(),
                        phone: (document.getElementById('g1-phone')?.value || '').trim(),
                        nid: (document.getElementById('g1-nid')?.value || '').trim(),
                        address: (document.getElementById('g1-address')?.value || '').trim()
                    };
                    if (!g1.name || !g1.phone || !g1.nid || !g1.address) { rejectBeforeSave('خطأ: بيانات الضامن الأول إجبارية بالكامل لإتمام البيع بالتقسيط.'); return; }
                    if (g1.nid.length !== 14 || isNaN(g1.nid)) { rejectBeforeSave('خطأ: الرقم القومي للضامن الأول يجب أن يكون 14 رقماً صحيحاً لمنع التكرار.'); return; }
                    if (preBuyerNid && preBuyerNid === g1.nid) { rejectBeforeSave('خطأ: لا يمكن أن يكون المشتري هو نفس الضامن الأول في نفس العملية!'); return; }

                    const preParties = [
                        { role: 'المشتري', nid: preBuyerNid, name: this.customerMode === 'direct' ? (document.getElementById('sale-new-cust-name')?.value || 'المشتري') : (allCustomers.find(c => Number(c.id) === Number(this.selectedCustomerId))?.name || 'المشتري') },
                        { role: 'الضامن الأول', nid: g1.nid, name: g1.name }
                    ];
                    if (this.guarantorsCount === 2) {
                        const g2 = {
                            name: (document.getElementById('g2-name')?.value || '').trim(),
                            phone: (document.getElementById('g2-phone')?.value || '').trim(),
                            nid: (document.getElementById('g2-nid')?.value || '').trim(),
                            address: (document.getElementById('g2-address')?.value || '').trim()
                        };
                        if (!g2.name || !g2.phone || !g2.nid || !g2.address) { rejectBeforeSave('خطأ: بيانات الضامن الثاني إجبارية بالكامل عند اختيار (2 ضامن).'); return; }
                        if (g2.nid.length !== 14 || isNaN(g2.nid)) { rejectBeforeSave('خطأ: الرقم القومي للضامن الثاني يجب أن يكون 14 رقماً صحيحاً لمنع التكرار.'); return; }
                        if (preBuyerNid && preBuyerNid === g2.nid) { rejectBeforeSave('خطأ: لا يمكن أن يكون المشتري هو نفس الضامن الثاني في نفس العملية!'); return; }
                        if (g1.nid === g2.nid) { rejectBeforeSave('خطأ: لا يمكن تكرار نفس الرقم القومي للضامن الأول والضامن الثاني!'); return; }
                        preParties.push({ role: 'الضامن الثاني', nid: g2.nid, name: g2.name });
                    }

                    const preDebtWarnings = [];
                    for (const party of preParties) {
                        if (party.nid && party.nid.length === 14) {
                            const report = await App.DuplicateChecker.checkNid(party.nid);
                            if (report && report.hasActiveDebts) {
                                const totalDebt = report.activeRecords.reduce((sum, r) => sum + r.unpaidAmount, 0);
                                preDebtWarnings.push(`• ${party.role} (${party.name}): لديه (${report.activeCount}) عملية سارية/فعالة متبقي عليها (${totalDebt.toLocaleString('ar-EG')} ج.م)`);
                            }
                        }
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
                let newlyCreatedCustId = null;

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
                    if (!custNid || custNid.length !== 14 || isNaN(custNid)) {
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
                        const newCustId = await MotoDB.add('customers', newCustomerObj);
                        newlyCreatedCustId = newCustId;
                        allCustomers.push({
                            ...newCustomerObj,
                            id: newCustId,
                            phone: custPhone,
                            nid: custNid
                        });
                        App.logActivity("إضافة عميل", `إضافة عميل جديد تلقائياً أثناء البيع: ${custName} (كود: ${newCode})`);
                        finalCustomerId = newCustId;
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

                let newlyCreatedUnitId = null;
                let newlyCreatedProdId = null;
                let newlyCreatedSupId = null;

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

                    if (!chassis) {
                        alert("يرجى إدخال رقم الشاسيه للمكنة.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    if (!motor) {
                        alert("يرجى إدخال رقم الماتور / المحرك للمكنة.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    // Check duplicate chassis
                    const dupChassis = allUnits.find(u => u.chassis && u.chassis.toLowerCase() === chassis.toLowerCase());
                    if (dupChassis) {
                        alert(`خطأ: رقم الشاسيه (${chassis}) مسجل مسبقاً بالنظام وحالته (${dupChassis.status})! لا يمكن إتمام البيع بشاسيه مكرر.`);
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    // Check duplicate motor
                    const dupMotor = allUnits.find(u => u.motor && u.motor.toLowerCase() === motor.toLowerCase());
                    if (dupMotor) {
                        alert(`خطأ: رقم الماتور (${motor}) مسجل مسبقاً بالنظام! لا يمكن إتمام البيع بماتور مكرر.`);
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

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
                            finalSupplierId = await MotoDB.add('suppliers', newSupObj);
                            newlyCreatedSupId = finalSupplierId;
                            allSuppliers.push({ ...newSupObj, id: finalSupplierId });
                            App.logActivity("إضافة مورد", `إضافة مورد جديد تلقائياً أثناء البيع: ${supplierName} (${newSupCode})`);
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
                            finalProductId = await MotoDB.add('products', newProdObj);
                            newlyCreatedProdId = finalProductId;
                            allProducts.push({ ...newProdObj, id: finalProductId });
                            originalPrice = salePrice;
                            App.logActivity("إضافة موديل", `إضافة موديل جديد تلقائياً أثناء البيع: ${modelName} (${newProdCode})`);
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
                    const newUnitId = await MotoDB.add('units', newUnitObj);
                    newlyCreatedUnitId = newUnitId;
                    allUnits.push({ ...newUnitObj, id: newUnitId });
                    App.logActivity("إضافة مكنة", `تسجيل مكنة جديدة برقم شاسيه (${chassis}) وماتور (${motor}) للموديل (${modelName}) أثناء البيع`);

                    if (cost > 0) {
                        const txCode = await MotoDB.generateNextTxCode();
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
                        await MotoDB.add('transactions', txObj);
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

                let invoiceObj = {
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

                    // Guarantor 1 validation
                    const g1_name = document.getElementById('g1-name').value.trim();
                    const g1_phone = document.getElementById('g1-phone').value.trim();
                    const g1_nid = document.getElementById('g1-nid').value.trim();
                    const g1_address = document.getElementById('g1-address').value.trim();
                    const g1_rel = document.getElementById('g1-rel').value.trim();
                    
                    if (!g1_name || !g1_phone || !g1_nid || !g1_address) {
                        alert("خطأ: بيانات الضامن الأول إجبارية بالكامل لإتمام البيع بالتقسيط.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    if (g1_nid.length !== 14 || isNaN(g1_nid)) {
                        alert("خطأ: الرقم القومي للضامن الأول يجب أن يكون 14 رقماً صحيحاً لمنع التكرار.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    if (buyerNid && buyerNid === g1_nid) {
                        alert("خطأ: لا يمكن أن يكون المشتري هو نفس الضامن الأول في نفس العملية!");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        this.isSubmitting = false;
                        return;
                    }

                    let g2_name = '';
                    let g2_phone = '';
                    let g2_nid = '';
                    let g2_address = '';
                    let g2_rel = '';

                    if (this.guarantorsCount === 2) {
                        g2_name = document.getElementById('g2-name').value.trim();
                        g2_phone = document.getElementById('g2-phone').value.trim();
                        g2_nid = document.getElementById('g2-nid').value.trim();
                        g2_address = document.getElementById('g2-address').value.trim();
                        g2_rel = document.getElementById('g2-rel').value.trim();

                        if (!g2_name || !g2_phone || !g2_nid || !g2_address) {
                            alert("خطأ: بيانات الضامن الثاني إجبارية بالكامل عند اختيار (2 ضامن).");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            this.isSubmitting = false;
                            return;
                        }

                        if (g2_nid.length !== 14 || isNaN(g2_nid)) {
                            alert("خطأ: الرقم القومي للضامن الثاني يجب أن يكون 14 رقماً صحيحاً لمنع التكرار.");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            this.isSubmitting = false;
                            return;
                        }

                        if (buyerNid && buyerNid === g2_nid) {
                            alert("خطأ: لا يمكن أن يكون المشتري هو نفس الضامن الثاني في نفس العملية!");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            this.isSubmitting = false;
                            return;
                        }

                        if (g1_nid === g2_nid) {
                            alert("خطأ: لا يمكن تكرار نفس الرقم القومي للضامن الأول والضامن الثاني!");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            this.isSubmitting = false;
                            return;
                        }
                    }

                    // Duplicate debt verification check before saving
                    const partiesToCheck = [
                        { role: 'المشتري', nid: buyerNid, name: cust ? cust.name : 'المشتري' },
                        { role: 'الضامن الأول', nid: g1_nid, name: g1_name }
                    ];
                    if (this.guarantorsCount === 2) {
                        partiesToCheck.push({ role: 'الضامن الثاني', nid: g2_nid, name: g2_name });
                    }

                    let debtWarnings = [];
                    for (const party of partiesToCheck) {
                        if (party.nid && party.nid.length === 14) {
                            const report = await App.DuplicateChecker.checkNid(party.nid);
                            if (report && report.hasActiveDebts) {
                                const totalDebt = report.activeRecords.reduce((sum, r) => sum + r.unpaidAmount, 0);
                                debtWarnings.push(`• ${party.role} (${party.name}): لديه (${report.activeCount}) عملية سارية/فعالة متبقي عليها (${totalDebt.toLocaleString('ar-EG')} ج.م)`);
                            }
                        }
                    }

                    if (debtWarnings.length > 0 && !debtWarningsAlreadyConfirmed) {
                        const confirmMsg = `⚠️ تنبيه سجل المعاملات السابقة:\nتم العثور على مديونيات/عمليات سارية فعالة للأطراف التالية:\n\n${debtWarnings.join('\n')}\n\nهل ترغب في الاستمرار وتأكيد حفظ الفاتورة بالرغم من وجود عمليات فعالة سابقة؟`;
                        if (!await BakryDialogs.confirm(confirmMsg)) {
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            this.isSubmitting = false;
                            return;
                        }
                    }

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
                        g1_name, g1_phone: App.Security.encrypt(g1_phone), g1_nid: App.Security.encrypt(g1_nid), g1_address, g1_rel,
                        g2_name, g2_phone: App.Security.encrypt(g2_phone), g2_nid: App.Security.encrypt(g2_nid), g2_address, g2_rel,
                        guaranteeNotes: document.getElementById('sale-guarantee-notes').value.trim()
                    };
                }

                // 1. Record Invoice
                const saleId = await MotoDB.add('sales', invoiceObj);

                // 2. Mark Unit as Sold (for existing stock unit; direct unit is already created with 'مباع')
                const unit = allUnits.find(u => u.id === this.selectedUnitId);
                if (this.unitMode !== 'direct') {
                    if (unit) {
                        unit.status = 'مباع';
                        unit.soldPrice = salePrice;
                        unit.soldDate = dateStr;
                        await MotoDB.update('units', unit);
                    }
                }

                // 3. record Safe box income
                if (!cust) cust = allCustomers.find(c => c.id === finalCustomerId);
                const prod = allProducts.find(p => p.id === this.selectedProductId);
                
                const amountReceived = type === 'cash' ? salePrice : invoiceObj.downpayment;
                const txCategory = type === 'cash' ? 'مبيعات كاش' : 'مقدم قسط';
                const txCustName = cust ? cust.name : 'المشتري';
                const txDesc = `فاتورة بيع ${type === 'cash' ? 'كاش' : 'قسط'} رقم (${invoiceObj.invoiceNo}) للعميل (${txCustName}) - فرع (${branch}) - شاسيه: ${unit.chassis}`;
                
                const txCode = await MotoDB.generateNextTxCode();
                const nowTime = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0') + ' ' + String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');

                if (amountReceived > 0) {
                    const txObj = {
                        code: txCode,
                        date: nowTime,
                        type: 'قبض',
                        category: txCategory,
                        amount: amountReceived,
                        description: txDesc,
                        refId: saleId,
                        user: currentRole === 'admin' ? 'Admin' : 'موظف مبيعات',
                        paymentMethod: document.getElementById('sale-payment-method').value || 'نقدي'
                    };
                    await MotoDB.add('transactions', txObj);
                }

                // 4. Persist the already validated schedule, preserving exact piastres and dates.
                if (type === 'installment') {
                    const installmentRows = (invoiceObj.installmentSchedule || []).map(item => ({
                        saleId,
                        customerId: finalCustomerId,
                        installmentNumber: Number(item.installmentNumber),
                        amount: window.BakryInstallmentEngine.roundMoney(item.amount),
                        dueDate: item.dueDate,
                        status: 'pending',
                        paidAmount: 0,
                        paidDate: null,
                        notes: ''
                    }));
                    await MotoDB.addBatch('installments', installmentRows);
                }

                // Log Activity & Trigger Auto Backup
                App.logActivity("تسجيل فاتورة بيع", `بيع دراجة بخارية (${prod ? prod.brand : ''}) شاسيه (${unit.chassis}) للعميل (${txCustName}) بمبلغ (${salePrice.toLocaleString('ar-EG')} ج.م)`);
                await App.saveAutoBackup();

                // Sale completed successfully - do not rollback customer
                newlyCreatedCustId = null;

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
                // Rollback newly created entities if invoice failed
                if (newlyCreatedUnitId) {
                    try {
                        await MotoDB.delete('units', newlyCreatedUnitId);
                        const uIdx = allUnits.findIndex(u => u.id === newlyCreatedUnitId);
                        if (uIdx !== -1) allUnits.splice(uIdx, 1);
                    } catch (delU) { console.error("Rollback unit failed:", delU); }
                }
                if (newlyCreatedProdId) {
                    try {
                        await MotoDB.delete('products', newlyCreatedProdId);
                        const pIdx = allProducts.findIndex(p => p.id === newlyCreatedProdId);
                        if (pIdx !== -1) allProducts.splice(pIdx, 1);
                    } catch (delP) { console.error("Rollback prod failed:", delP); }
                }
                if (newlyCreatedSupId) {
                    try {
                        await MotoDB.delete('suppliers', newlyCreatedSupId);
                        const sIdx = allSuppliers.findIndex(s => s.id === newlyCreatedSupId);
                        if (sIdx !== -1) allSuppliers.splice(sIdx, 1);
                    } catch (delS) { console.error("Rollback sup failed:", delS); }
                }
                if (newlyCreatedCustId) {
                    try {
                        await MotoDB.delete('customers', newlyCreatedCustId);
                        const cIdx = allCustomers.findIndex(c => c.id === newlyCreatedCustId);
                        if (cIdx !== -1) allCustomers.splice(cIdx, 1);
                    } catch (delErr) {
                        console.error("Rollback customer failed:", delErr);
                    }
                }

                // Restore button state on error
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = originalBtnHtml;
                }
                this.isSubmitting = false;
                console.error("Invoice submission error:", err);
                alert("حدث خطأ أثناء حفظ الفاتورة: " + (err && err.message ? err.message : err));
            }
        },

        // Sales Log Table Search
        searchSalesLog: async function() {
            const term = document.getElementById('sales-log-search-term').value.trim().toLowerCase();
            const filterBranch = document.getElementById('sales-log-filter-branch').value;
            
            const tableBody = document.getElementById('sales-log-table-body');
            tableBody.innerHTML = '';

            const sales = await MotoDB.getAll('sales');
            const customersById = new Map(allCustomers.map(customer => [Number(customer.id), customer]));
            const unitsById = new Map(allUnits.map(unit => [Number(unit.id), unit]));
            const productsById = new Map(allProducts.map(product => [Number(product.id), product]));
            let filtered = [...sales];

            if (filterBranch !== 'all') {
                filtered = filtered.filter(s => s.branch === filterBranch);
            }

            if (term) {
                filtered = filtered.filter(s => {
                    const cust = customersById.get(Number(s.customerId));
                    const custName = cust ? String(cust.name || '').toLowerCase() : '';
                    const unit = unitsById.get(Number(s.unitId));
                    const chassis = unit ? String(unit.chassis || '').toLowerCase() : '';
                    const invoiceNo = String(s.invoiceNo || '').toLowerCase();
                    const branchName = String(s.branch || '').toLowerCase();
                    return invoiceNo.includes(term) || custName.includes(term) || branchName.includes(term) || chassis.includes(term);
                });
            }

            if (filtered.length === 0) {
                tableBody.innerHTML = `<tr><td colspan="9" class="text-center text-muted">لا يوجد فواتير بيع مسجلة مطابقة للبحث.</td></tr>`;
                return;
            }

            // Sort newest first
            filtered.sort((a, b) => b.id - a.id);

            filtered.forEach(s => {
                const cust = customersById.get(Number(s.customerId));
                const unit = unitsById.get(Number(s.unitId));
                const prod = unit ? productsById.get(Number(unit.productId)) : null;
                
                const custName = cust ? cust.name : 'عميل غير مسجل';
                const prodBrand = prod ? prod.brand : '-';
                const chassisNo = unit ? unit.chassis : '-';
                const tr = document.createElement('tr');
                
                tr.innerHTML = `
                    <td><strong>${s.invoiceNo}</strong></td>
                    <td>${window.BakryDateFields?.formatDate(s.saleDate) || s.saleDate}</td>
                    <td>${custName}</td>
                    <td><span class="text-xs">${s.branch || '-'}</span></td>
                    <td>${prodBrand}</td>
                    <td><span class="text-xs text-cyan font-bold">${chassisNo}</span></td>
                    <td><span class="badge-status ${s.type === 'cash' ? 'cyan' : 'success'}">${s.type === 'cash' ? 'كاش نقدي' : 'تقسيط قسط'}</span></td>
                    <td class="font-bold text-orange">${s.salePrice.toLocaleString('ar-EG')} ج.م</td>
                    <td class="actions-col">
                        <div class="action-buttons">
                            <button class="btn btn-secondary btn-icon-only btn-edit-row allow-acc-edit" onclick="App.Sales.openEditSaleModal(${s.id})" title="تعديل الفاتورة" data-permission="edit">
                                <i class="fa-solid fa-edit text-orange"></i>
                            </button>
                            <button class="btn btn-secondary btn-icon-only" onclick="App.Sales.viewMiniInvoice(${s.id})" title="طباعة الفاتورة المصغرة">
                                <i class="fa-solid fa-receipt text-cyan"></i>
                            </button>
                            <button class="btn btn-secondary btn-icon-only" onclick="App.Sales.viewInvoice(${s.id})" title="عرض الفاتورة التفصيلية والطباعة">
                                <i class="fa-solid fa-file-invoice text-orange"></i>
                            </button>
                            <button class="btn btn-danger btn-icon-only btn-delete-row allow-acc-delete" onclick="App.Sales.deleteInvoice(${s.id})" title="حذف الفاتورة بالكامل" data-permission="write">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </div>
                    </td>
                `;
                tableBody.appendChild(tr);
            });
        },

        deleteInvoice: async function(saleId) {
            if (currentRole !== 'admin' && currentRole !== 'accounting') {
                alert("خطأ: غير مسموح بحذف الفواتير إلا لمدير النظام أو المحاسب فقط.");
                return;
            }

            if (!await BakryDialogs.confirm("هل أنت متأكد من رغبتك في حذف هذه الفاتورة بالكامل؟\nسيؤدي ذلك إلى إعادة الدراجة للمخزن وحذف كافة الأقساط والمعاملات المرتبطة بها.")) {
                return;
            }

            try {
                const sale = await MotoDB.getById('sales', saleId);
                if (!sale) {
                    alert("الفاتورة غير موجودة.");
                    return;
                }

                // 1. Remove a unit that was created only as part of this direct sale.
                // Ordinary pre-existing stock is simply returned to availability.
                let removedSaleUnitId = null;
                if (sale.unitId) {
                    const unit = await MotoDB.getById('units', sale.unitId);
                    if (unit) {
                        if (sale.unitCreatedFromSale === true || unit.createdFromSale === true) {
                            await MotoDB.delete('units', unit.id);
                            removedSaleUnitId = Number(unit.id);
                            allUnits = allUnits.filter(u => Number(u.id) !== Number(unit.id));
                        } else {
                            unit.status = 'متاح';
                            unit.soldPrice = null;
                            unit.soldDate = null;
                            await MotoDB.update('units', unit);
                            const cachedUnit = allUnits.find(u => Number(u.id) === Number(unit.id));
                            if (cachedUnit) Object.assign(cachedUnit, unit);
                        }
                    }
                }

                // 2. Delete associated installments
                const installments = await MotoDB.getAll('installments');
                const saleInsts = installments.filter(i => i.saleId === saleId);
                const saleInstIds = saleInsts.map(i => i.id);
                for (let inst of saleInsts) {
                    await MotoDB.delete('installments', inst.id);
                }

                // 3. Delete associated transactions
                const txs = await MotoDB.getAll('transactions');
                for (let tx of txs) {
                    // Delete invoice transaction (downpayment or cash sale)
                    if ((tx.category === 'مبيعات كاش' || tx.category === 'مقدم قسط') && tx.refId === saleId) {
                        await MotoDB.delete('transactions', tx.id);
                    }
                    // Delete installment transactions
                    if (tx.category === 'قسط شهري' && saleInstIds.includes(tx.refId)) {
                        await MotoDB.delete('transactions', tx.id);
                    }
                    // Remove the acquisition cost linked to a direct-sale-only unit.
                    if (removedSaleUnitId !== null && tx.category === 'شراء بضاعة' && Number(tx.refId) === removedSaleUnitId) {
                        await MotoDB.delete('transactions', tx.id);
                    }
                }

                // 4. Delete the sale itself
                await MotoDB.delete('sales', saleId);

                App.logActivity("حذف فاتورة بيع", `حذف الفاتورة رقم (${sale.invoiceNo}) بالكامل وإلغاء كافة متعلقاتها${removedSaleUnitId !== null ? ' وحذف قطعة البيع المباشر المرتبطة بها' : ' وإرجاع الدراجة للمخزن'}`);
                await App.saveAutoBackup();

                alert(removedSaleUnitId !== null
                    ? "تم حذف الفاتورة وإلغاء متعلقاتها وحذف أرقام الشاسيه والموتور الخاصة بقطعة البيع المباشر."
                    : "تم حذف الفاتورة وإلغاء كافة متعلقاتها بنجاح وإرجاع الدراجة للمخزون.");
                App.switchTab('sales');
            } catch (err) {
                alert("فشل الحذف: " + err);
            }
        },

        // Detailed Printable Invoice View
        viewInvoice: async function(saleId) {
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;

            const cust = allCustomers.find(c => c.id === sale.customerId);
            const unit = allUnits.find(u => u.id === sale.unitId);
            const prod = unit ? allProducts.find(p => p.id === unit.productId) : null;
            const installments = await MotoDB.getAll('installments');
            const saleInsts = installments.filter(i => i.saleId === saleId).sort((a,b) => a.installmentNumber - b.installmentNumber);

            const custPhone = cust ? (App.Security.decrypt(cust.phone) || cust.phone || '-') : '-';
            const custNid = cust ? (App.Security.decrypt(cust.nid) || cust.nid || '-') : '-';
            const g1Phone = sale.g1_phone ? (App.Security.decrypt(sale.g1_phone) || sale.g1_phone) : '-';
            const g1Nid = sale.g1_nid ? (App.Security.decrypt(sale.g1_nid) || sale.g1_nid) : '-';
            const g2Phone = sale.g2_phone ? (App.Security.decrypt(sale.g2_phone) || sale.g2_phone) : '-';
            const g2Nid = sale.g2_nid ? (App.Security.decrypt(sale.g2_nid) || sale.g2_nid) : '-';

            // Guarantor details block
            let guarantorBlockHtml = '';
            if (sale.type === 'installment') {
                const hasG2 = !!(sale.g2_name || (sale.g2_nid && g2Nid !== '-' && g2Nid !== ''));
                guarantorBlockHtml = `
                    <div style="background: #e2e8f0; color: #0f172a; font-weight: 800; text-align: center; padding: 5px; border-radius: 4px; font-size: 12px; margin-bottom: 8px;">
                        ${hasG2 ? 'بيانات الضامنين وكفالة التعاقد' : 'بيانات الضامن وكفالة التعاقد'}
                    </div>
                    <div style="display: grid; grid-template-columns: ${hasG2 ? '1fr 1fr' : '1fr'}; gap: 10px; margin-bottom: 8px; font-size: 11px;">
                        <div style="background: #f8fafc; padding: 8px 10px; border-radius: 6px; border: 1px solid #cbd5e1;">
                            <strong style="color: #2563eb; font-size: 12px; display: block; margin-bottom: 4px;">${hasG2 ? 'الضامن الأول الكفيل' : 'الضامن الكفيل'}</strong>
                            <p style="margin: 2px 0;">الاسم: <strong>${sale.g1_name || '-'}</strong></p>
                            <p style="margin: 2px 0;">الموبايل: <strong>${g1Phone}</strong> | البطاقة: <strong style="font-family: monospace;">${g1Nid}</strong></p>
                            <p style="margin: 2px 0;">الصلة: <strong>${sale.g1_rel || 'غير متوفر'}</strong></p>
                            <p style="margin: 2px 0;">السكن: <strong>${sale.g1_address || '-'}</strong></p>
                        </div>
                        ${hasG2 ? `
                        <div style="background: #f8fafc; padding: 8px 10px; border-radius: 6px; border: 1px solid #cbd5e1;">
                            <strong style="color: #2563eb; font-size: 12px; display: block; margin-bottom: 4px;">الضامن الثاني الكفيل</strong>
                            <p style="margin: 2px 0;">الاسم: <strong>${sale.g2_name || '-'}</strong></p>
                            <p style="margin: 2px 0;">الموبايل: <strong>${g2Phone}</strong> | البطاقة: <strong style="font-family: monospace;">${g2Nid}</strong></p>
                            <p style="margin: 2px 0;">الصلة: <strong>${sale.g2_rel || 'غير متوفر'}</strong></p>
                            <p style="margin: 2px 0;">السكن: <strong>${sale.g2_address || '-'}</strong></p>
                        </div>
                        ` : ''}
                    </div>
                    <div style="font-size: 11px; background: #f8fafc; padding: 6px 10px; border-radius: 6px; border: 1px solid #cbd5e1; margin-bottom: 8px;">
                        <strong>شروط وبنود الضمان القانونية:</strong> ${sale.guaranteeNotes || 'وقع العميل والضامنين وصولات الأمانة لإقرار دفع الأقساط.'}
                    </div>
                `;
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
                <div class="receipt-wrapper" style="background: #ffffff; color: #0f172a; padding: 24px 28px; border-radius: 8px; box-sizing: border-box; font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; font-size: 12px; line-height: 1.4;">
                    <!-- Header -->
                    <div class="receipt-header" style="text-align: center; margin-bottom: 12px;">
                        <div style="display:inline-block; padding:3px 18px 8px; margin:0 auto 8px; border-bottom:3px double #b88726; color:#17365d; font-size:27px; font-weight:900; letter-spacing:.2px;">${BRANDING.name || 'معرض جديد'}</div>
                        <p style="margin: 0 0 2px 0; font-size: 11.5px; color: #475569;">فرع البيع: <strong>${sale.invoiceBranch || sale.branch || 'الفرع الرئيسي'}</strong></p>
                        <p style="margin: 0 0 8px 0; font-size: 11.5px; color: #475569;">هاتف المعرض: <strong>${BRANDING.phone || '-'}</strong> ${BRANDING.address ? `| <strong>${BRANDING.address}</strong>` : ''}</p>
                        <div style="border-top: 1.5px dashed #cbd5e1; margin: 8px 0 10px 0;"></div>
                        <h3 style="margin: 0; font-weight: 800; font-size: 17px; color: #0f172a;">فاتورة بيع تفصيلية رقم (${sale.invoiceNo})</h3>
                    </div>

                    <!-- Customer & Invoice Details Box -->
                    <div style="border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; padding: 10px 16px; margin-bottom: 12px;">
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px 20px; font-size: 12px;">
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">تاريخ الفاتورة:</span> <strong style="color: #0f172a;">${window.BakryDateFields?.formatDate(sale.saleDate) || sale.saleDate}</strong></div>
                            <div style="display: flex; gap: 6px; align-items: baseline;"><span style="color: #64748b; white-space: nowrap;">الفرع المصدر:</span> <strong style="color: #0f172a;">${sale.invoiceBranch || sale.branch || '-'}</strong></div>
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
                    <div style="background: #e2e8f0; color: #0f172a; font-weight: 800; text-align: center; padding: 5px; border-radius: 4px; font-size: 12px; margin-bottom: 6px;">
                        الدراجة المباعة وتفاصيل المركبة
                    </div>
                    <table style="width: 100%; border-collapse: collapse; text-align: center; font-size: 11px; margin-bottom: 12px; border: 1px solid #cbd5e1;">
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
                    <div style="border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; padding: 10px 16px; margin-bottom: 12px;">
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
                    <div style="font-size: 10.5px; text-align: justify; margin: 10px 0 8px 0; line-height: 1.5; border-top: 1.5px dashed #cbd5e1; padding-top: 8px; color: #1e293b;">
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
                    <div style="margin-top: 12px; display: flex; justify-content: space-around; text-align: center; font-size: 11.5px; border-top: 1px solid #cbd5e1; padding-top: 8px;">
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
                    <div style="text-align: center; margin-top: 12px; font-size: 9.5px; color: #94a3b8; border-top: 1px dashed #cbd5e1; padding-top: 5px; font-family: 'Cairo', sans-serif;">
                        برمجة وتطوير: Hossam Hamaki | v3.2.0
                    </div>
                </div>
            `;

            document.getElementById('receipt-modal-title-lbl').textContent = `عرض وطباعة فاتورة المبيعات التفصيلية (${sale.invoiceNo})`;
            document.getElementById('receipt-print-modal').classList.remove('hidden');
        },

        // Mini invoice print view
        viewMiniInvoice: async function(saleId) {
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;

            const cust = allCustomers.find(c => c.id === sale.customerId);
            const unit = allUnits.find(u => u.id === sale.unitId);
            const prod = unit ? allProducts.find(p => p.id === unit.productId) : null;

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
                        <p style="font-size: 11px; margin: 2px 0;">فرع: ${sale.invoiceBranch || sale.branch || 'الرئيسي'} | هاتف: ${BRANDING.phone || '-'}</p>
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
                        برمجة وتطوير: Hossam Hamaki | v3.2.0
                    </div>
                </div>
            `;

            document.getElementById('receipt-modal-title-lbl').textContent = `عرض وطباعة فاتورة المبيعات المصغرة (${sale.invoiceNo})`;
            document.getElementById('receipt-print-modal').classList.remove('hidden');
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

                const decG2Nid = App.Security.decrypt(sale.g2_nid) || sale.g2_nid || '';
                const hasG2 = !!(sale.g2_name || (decG2Nid && decG2Nid !== '-'));

                document.getElementById('edit-sale-g2-name').value = sale.g2_name || '';
                document.getElementById('edit-sale-g2-phone').value = App.Security.decrypt(sale.g2_phone) || '';
                document.getElementById('edit-sale-g2-nid').value = decG2Nid === '-' ? '' : decG2Nid;
                document.getElementById('edit-sale-g2-rel').value = sale.g2_rel || '';
                document.getElementById('edit-sale-g2-address').value = sale.g2_address || '';

                if (hasG2) {
                    const r2 = document.getElementById('edit-guar-count-2');
                    if (r2) r2.checked = true;
                    this.toggleEditGuarantorsCount(2);
                } else {
                    const r1 = document.getElementById('edit-guar-count-1');
                    if (r1) r1.checked = true;
                    this.toggleEditGuarantorsCount(1);
                }

                this.onEditGuarNidInput(1);
                if (hasG2) this.onEditGuarNidInput(2);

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
            if (inst?.status === 'paid' && (inst.paidAmount === null || inst.paidAmount === undefined)) return amount;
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

            const saleId = Number(document.getElementById('edit-sale-id').value);
            const sale = await MotoDB.getById('sales', saleId);
            if (!sale) return;

            const saleDate = document.getElementById('edit-sale-date').value;
            const salePrice = Number(document.getElementById('edit-sale-price').value) || 0;
            const notes = document.getElementById('edit-sale-general-notes').value.trim();
            const newUnitId = Number(document.getElementById('edit-sale-unit-select').value);
            const newChassis = (document.getElementById('edit-sale-chassis')?.value || '').trim();
            const newMotor = (document.getElementById('edit-sale-motor')?.value || '').trim();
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
            const duplicateChassisOnEdit = allUnits.find(u => Number(u.id) !== newUnitId && (u.chassis || '').trim().toLowerCase() === newChassis.toLowerCase());
            if (duplicateChassisOnEdit) {
                alert("رقم الشاسيه الجديد مسجل بالفعل لقطعة أخرى. أدخل رقماً غير مكرر.");
                return;
            }
            const duplicateMotorOnEdit = allUnits.find(u => Number(u.id) !== newUnitId && (u.motor || '').trim().toLowerCase() === newMotor.toLowerCase());
            if (duplicateMotorOnEdit) {
                alert("رقم الموتور الجديد مسجل بالفعل لقطعة أخرى. أدخل رقماً غير مكرر.");
                return;
            }
            const targetUnitPreflight = await MotoDB.getById('units', newUnitId);
            if (!targetUnitPreflight) {
                alert("القطعة المختارة غير موجودة بالمخزون. أعد اختيارها.");
                return;
            }

            // Validate installment fields and any destructive reschedule choice
            // before touching the invoice or either inventory unit.
            if (sale.type === 'installment') {
                const preDownpayment = Number(document.getElementById('edit-sale-downpayment').value) || 0;
                const preMonths = Number(document.getElementById('edit-sale-months').value) || 12;
                const preMonthly = Number(document.getElementById('edit-sale-monthly').value) || 0;
                const preFirstDate = document.getElementById('edit-sale-first-inst-date').value;
                const preG1Name = document.getElementById('edit-sale-g1-name').value.trim();
                const preG1Phone = document.getElementById('edit-sale-g1-phone').value.trim();
                const preG1Nid = document.getElementById('edit-sale-g1-nid').value.trim();
                const preG1Address = document.getElementById('edit-sale-g1-address').value.trim();
                const preG2Name = document.getElementById('edit-sale-g2-name').value.trim();
                const preG2Phone = document.getElementById('edit-sale-g2-phone').value.trim();
                const preG2Nid = document.getElementById('edit-sale-g2-nid').value.trim();
                const preG2Address = document.getElementById('edit-sale-g2-address').value.trim();
                if (!preFirstDate) { alert("خطأ: تاريخ أول قسط مطلوب لعقود التقسيط."); return; }
                if (!preG1Name || !preG1Phone || !preG1Nid || !preG1Address) { alert("خطأ: بيانات الضامن الأول مطلوبة بالكامل لعقود التقسيط."); return; }
                if (preG1Nid.length !== 14 || isNaN(preG1Nid)) { alert("خطأ: الرقم القومي للضامن الأول يجب أن يكون 14 رقماً صحيحاً."); return; }
                if (this.editGuarantorsCount === 2) {
                    if (!preG2Name || !preG2Phone || !preG2Nid || !preG2Address) { alert("خطأ: بيانات الضامن الثاني مطلوبة بالكامل عند اختيار (2 ضامن)."); return; }
                    if (preG2Nid.length !== 14 || isNaN(preG2Nid)) { alert("خطأ: الرقم القومي للضامن الثاني يجب أن يكون 14 رقماً صحيحاً."); return; }
                    if (preG1Nid === preG2Nid) { alert("خطأ: لا يمكن تكرار نفس الرقم القومي للضامن الأول والضامن الثاني!"); return; }
                }
                if (preMonths > 120) { alert("خطأ: مدة التقسيط كبيرة جداً (أكثر من 10 سنوات / 120 شهراً). يرجى زيادة قيمة القسط الشهري."); return; }
                if (preMonths <= 0) { alert("خطأ: مدة التقسيط يجب أن تكون شهراً واحداً على الأقل."); return; }
                preflightInstallments = await MotoDB.getAllByIndex('installments', 'bySaleId', Number(saleId));
                preflightTransactions = (await MotoDB.getAll('transactions')).filter(tx => tx.category === 'قسط شهري');
                const engine = window.BakryInstallmentEngine;
                const receiptIds = new Set(preflightTransactions.filter(tx => Number(tx.refId)>0).map(tx=>Number(tx.refId)));
                const scheduleWillChange = sale.months !== preMonths || sale.monthlyPayment !== preMonthly || sale.downpayment !== preDownpayment || sale.salePrice !== salePrice || sale.firstInstallmentDate !== preFirstDate || preflightInstallments.length === 0;
                const lockedRows = preflightInstallments.filter(inst => this._editSalePaidCents(inst) > 0 || receiptIds.has(Number(inst.id)) || preflightTransactions.some(tx => tx.description?.includes(`(${inst.installmentNumber})`) && tx.description?.includes(`(${sale.invoiceNo || ''})`)));
                for (const inst of lockedRows) {
                    const receiptCents=preflightTransactions.filter(tx=>Number(tx.refId)===Number(inst.id) || (!Number(tx.refId) && tx.description?.includes(`(${inst.installmentNumber})`) && tx.description?.includes(`(${sale.invoiceNo || ''})`))).reduce((sum,tx)=>sum+engine.toMinor(tx.amount||0),0);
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
                    const pendingCount = Math.max(1, preMonths - lockedRows.length);
                    if (lockedRows.length && preMonths <= lockedRows.length) {
                        alert('عدد الشهور المطلوب يجب أن يكون أكبر من عدد الأقساط التي لها تحصيلات محفوظة؛ حتى نحتفظ بالتاريخ المحاسبي وننشئ أقساطًا للمتبقي.');
                        return;
                    }
                    const maxLockedNumber = lockedRows.reduce((max,inst)=>Math.max(max,Number(inst.installmentNumber)||0),0);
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
                // Preserve the correct origin flag so deleting the invoice later
                // never removes an ordinary inventory unit by mistake.
                sale.unitCreatedFromSale = unitToEdit.createdFromSale === true;
                unitToEdit.chassis = newChassis;
                unitToEdit.motor = newMotor;
                await MotoDB.update('units', unitToEdit);
                const cachedEditedUnit = allUnits.find(u => Number(u.id) === newUnitId);
                if (cachedEditedUnit) Object.assign(cachedEditedUnit, unitToEdit);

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
                            await MotoDB.update('units', oldUnit);
                        }
                    }
                    // 2. Mark new unit as sold
                    const newUnit = await MotoDB.getById('units', newUnitId);
                    if (newUnit) {
                        newUnit.status = 'مباع';
                        newUnit.soldPrice = salePrice;
                        newUnit.soldDate = saleDate;
                        await MotoDB.update('units', newUnit);
                    }
                    sale.unitId = newUnitId;

                    const newProduct = newUnit ? allProducts.find(p => p.id === newUnit.productId) : null;
                    if (newProduct) {
                        sale.originalPrice = newProduct.price;
                    }
                } else {
                    // Update current unit's soldPrice and soldDate
                    const currentUnit = await MotoDB.getById('units', sale.unitId);
                    if (currentUnit) {
                        currentUnit.soldPrice = salePrice;
                        currentUnit.soldDate = saleDate;
                        await MotoDB.update('units', currentUnit);
                    }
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

                    const g1_name = document.getElementById('edit-sale-g1-name').value.trim();
                    const g1_phone = document.getElementById('edit-sale-g1-phone').value.trim();
                    const g1_nid = document.getElementById('edit-sale-g1-nid').value.trim();
                    const g1_address = document.getElementById('edit-sale-g1-address').value.trim();
                    const g1_rel = document.getElementById('edit-sale-g1-rel').value.trim();

                    const g2_name = document.getElementById('edit-sale-g2-name').value.trim();
                    const g2_phone = document.getElementById('edit-sale-g2-phone').value.trim();
                    const g2_nid = document.getElementById('edit-sale-g2-nid').value.trim();
                    const g2_address = document.getElementById('edit-sale-g2-address').value.trim();
                    const g2_rel = document.getElementById('edit-sale-g2-rel').value.trim();

                    if (!firstInstDateVal) {
                        alert("خطأ: تاريخ أول قسط مطلوب لعقود التقسيط.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        return;
                    }

                    if (!g1_name || !g1_phone || !g1_nid || !g1_address) {
                        alert("خطأ: بيانات الضامن الأول مطلوبة بالكامل لعقود التقسيط.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        return;
                    }

                    if (g1_nid.length !== 14 || isNaN(g1_nid)) {
                        alert("خطأ: الرقم القومي للضامن الأول يجب أن يكون 14 رقماً صحيحاً.");
                        if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                        return;
                    }

                    if (this.editGuarantorsCount === 2) {
                        if (!g2_name || !g2_phone || !g2_nid || !g2_address) {
                            alert("خطأ: بيانات الضامن الثاني مطلوبة بالكامل عند اختيار (2 ضامن).");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            return;
                        }

                        if (g2_nid.length !== 14 || isNaN(g2_nid)) {
                            alert("خطأ: الرقم القومي للضامن الثاني يجب أن يكون 14 رقماً صحيحاً.");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            return;
                        }

                        if (g1_nid === g2_nid) {
                            alert("خطأ: لا يمكن تكرار نفس الرقم القومي للضامن الأول والضامن الثاني!");
                            if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
                            return;
                        }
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

                    sale.g1_name = g1_name;
                    sale.g1_phone = App.Security.encrypt(g1_phone);
                    sale.g1_nid = App.Security.encrypt(g1_nid);
                    sale.g1_rel = g1_rel;
                    sale.g1_address = g1_address;

                    if (this.editGuarantorsCount === 2) {
                        sale.g2_name = g2_name;
                        sale.g2_phone = App.Security.encrypt(g2_phone);
                        sale.g2_nid = App.Security.encrypt(g2_nid);
                        sale.g2_rel = g2_rel;
                        sale.g2_address = g2_address;
                    } else {
                        sale.g2_name = '';
                        sale.g2_phone = '';
                        sale.g2_nid = '';
                        sale.g2_rel = '';
                        sale.g2_address = '';
                    }
                }

                if (recreateSchedule) {
                    await MotoDB.applyInstallmentScheduleChange({ sale, deleteInstallments: scheduleDeleteRows, installments: scheduleCreateRows });
                } else {
                    await MotoDB.update('sales', sale);
                }

                const txs = await MotoDB.getAll('transactions');
                const targetTx = txs.find(tx => tx.refId === saleId && (tx.category === 'مبيعات كاش' || tx.category === 'مقدم قسط'));
                if (targetTx) {
                    const currentUnit = allUnits.find(u => u.id === sale.unitId);
                    const cust = allCustomers.find(c => c.id === sale.customerId);
                    const chassisStr = currentUnit ? currentUnit.chassis : '';
                    targetTx.amount = sale.type === 'cash' ? salePrice : sale.downpayment;
                    const timePart = targetTx.date.includes(" ") ? targetTx.date.split(" ")[1] : "12:00";
                    targetTx.date = saleDate + " " + timePart;
                    targetTx.description = `فاتورة بيع ${sale.type === 'cash' ? 'كاش' : 'قسط'} رقم (${sale.invoiceNo}) للعميل (${cust ? cust.name : ''}) - فرع (${sale.branch}) - شاسيه: ${chassisStr}`;
                    await MotoDB.update('transactions', targetTx);
                }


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
