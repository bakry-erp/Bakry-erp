/* Bakry ERP V9.4.21 R6.5 HF65 — Products business module. Load after js/app.js. */
App.Products = {
        activeSubTab: 'models',
        modelsCurrentPage: 1, modelsPageSize: 10,

        render: async function() {
            this.switchSubTab(this.activeSubTab);
        },

        switchSubTab: function(subTabId) {
            this.activeSubTab = subTabId;
            
            document.querySelectorAll('.sub-tab').forEach(btn => {
                btn.classList.remove('active');
                if (btn.getAttribute('data-subtab') === subTabId) btn.classList.add('active');
            });

            document.querySelectorAll('.subtab-content').forEach(div => div.classList.remove('active'));
            document.getElementById(`product-${subTabId}-subpage`).classList.add('active');

            if (subTabId === 'models') {
                this.searchModels();
            } else {
                this.searchUnits();
            }
        },

        prevModelsPage: function(){if(this.modelsCurrentPage>1){this.modelsCurrentPage--;this.renderModelsPage();}},
        nextModelsPage: function(){if(this.modelsCurrentPage<Math.ceil((this._filteredModels||[]).length/this.modelsPageSize)){this.modelsCurrentPage++;this.renderModelsPage();}},
        renderModelsPage: function(){
            const body=document.getElementById('models-table-body');if(!body)return;const rows=this._filteredModels||[];const total=rows.length,pages=Math.max(1,Math.ceil(total/this.modelsPageSize));this.modelsCurrentPage=Math.min(Math.max(1,this.modelsCurrentPage),pages);const start=(this.modelsCurrentPage-1)*this.modelsPageSize,items=rows.slice(start,start+this.modelsPageSize);body.replaceChildren();
            items.forEach(p=>{const sup=allSuppliers.find(x=>Number(x.id)===Number(p.supplierId));const supName=sup?sup.name:'مورد غير معروف';const savedLocalBranch=(window.BakryTenantStorage?.get('motomax_local_branch')||'');const localBranch=BRANCHES.includes(savedLocalBranch)?savedLocalBranch:(BRANCHES[0]||'');const units=allUnits.filter(u=>Number(u.productId)===Number(p.id)&&(!localBranch||u.branch===localBranch));const available=units.filter(u=>u.status==='متاح').length;const tr=document.createElement('tr');tr.innerHTML=`<td><strong>${p.code}</strong></td><td>${p.brand}</td><td>${p.year}</td><td>${p.cc}</td><td class="font-bold text-orange">${Number(p.price||0).toLocaleString('ar-EG')} ج.م</td><td><span class="text-xs text-muted">${supName}</span></td><td><strong>${available} متاح</strong> (من ${units.length})</td><td><span class="badge-status ${available>0?'success':'danger'}">${available>0?'متوفر بالمخزن':'غير متوفر (نافد)'}</span></td><td class="actions-col"><div class="action-buttons"><button class="btn btn-secondary btn-icon-only btn-edit-row" onclick="App.Products.openEditProductModal(${p.id})" title="تعديل الموديل" data-permission="edit"><i class="fa-solid fa-edit text-orange"></i></button><button class="btn btn-secondary btn-icon-only" onclick="App.Products.openModelCard(${p.id})" title="عرض تفاصيل المخزون"><i class="fa-solid fa-eye text-cyan"></i></button><button class="btn btn-danger btn-icon-only btn-delete-row" onclick="App.Products.deleteProduct(${p.id})" title="حذف الموديل" data-permission="write"><i class="fa-solid fa-trash"></i></button></div></td>`;body.appendChild(tr);});
            const info=document.getElementById('models-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} موديل — صفحة ${this.modelsCurrentPage} من ${pages}`:'عرض 0 من 0 موديل';const prev=document.getElementById('models-btn-prev'),next=document.getElementById('models-btn-next');if(prev)prev.disabled=this.modelsCurrentPage===1;if(next)next.disabled=this.modelsCurrentPage===pages;App.applyPermissions();
        },
        searchModels: async function() {
            const term = document.getElementById('prod-search-term').value.trim().toLowerCase();
            const tableBody = document.getElementById('models-table-body');
            tableBody.innerHTML = '';

            let filtered = [...allProducts];
            if (term) {
                const productMotors = new Map();
                for (const unit of (allUnits || [])) {
                    const motor = String(unit.motor || '').toLowerCase();
                    if (!motor) continue;
                    const key = Number(unit.productId);
                    const list = productMotors.get(key) || [];
                    list.push(motor);
                    productMotors.set(key, list);
                }
                filtered = filtered.filter(p =>
                    String(p.code || '').toLowerCase().includes(term) ||
                    String(p.brand || '').toLowerCase().includes(term) ||
                    String(p.cc || '').toLowerCase().includes(term) ||
                    (productMotors.get(Number(p.id)) || []).some(motor => motor.includes(term))
                );
            }

            this._filteredModels = filtered;
            this.modelsCurrentPage = 1;
            this.renderModelsPage();
        },

        openAddProductModal: function() {
            document.getElementById('product-form').reset();
            document.getElementById('prod-id').value = '';
            document.getElementById('product-modal-title').textContent = 'إضافة موديل دراجة نارية جديد للمخزون';
            
            MotoDB.generateNextCode('products', 'P').then(code => {
                document.getElementById('prod-code').value = code;
            });

            const supSelect = document.getElementById('prod-supplier-id');
            supSelect.innerHTML = '<option value="">-- اختر المورد المرتبط --</option>';
            allSuppliers.forEach(s => {
                supSelect.innerHTML += `<option value="${s.id}">${s.name} (${s.type})</option>`;
            });

            document.getElementById('product-modal').classList.remove('hidden');
        },

        openEditProductModal: async function(id) {
            const product = await MotoDB.getById('products', id);
            if (!product) return;
            document.getElementById('product-form').reset();
            document.getElementById('prod-id').value = product.id;
            document.getElementById('prod-code').value = product.code;
            document.getElementById('prod-brand').value = product.brand;
            document.getElementById('prod-type').value = product.type || '';
            document.getElementById('prod-year').value = product.year;
            document.getElementById('prod-cc').value = product.cc;
            document.getElementById('prod-price').value = product.price;

            const supSelect = document.getElementById('prod-supplier-id');
            supSelect.innerHTML = '<option value="">-- اختر المورد المرتبط --</option>';
            allSuppliers.forEach(s => {
                supSelect.innerHTML += `<option value="${s.id}" ${s.id === product.supplierId ? 'selected' : ''}>${s.name} (${s.type})</option>`;
            });

            document.getElementById('product-modal-title').textContent = 'تعديل بيانات موديل منتج';
            document.getElementById('product-modal').classList.remove('hidden');
        },

        closeProductModal: function() {
            document.getElementById('product-modal').classList.add('hidden');
        },

        saveProduct: async function(e) {
            e.preventDefault();
            
            const id = document.getElementById('prod-id').value;
            const code = document.getElementById('prod-code').value;
            const brand = document.getElementById('prod-brand').value.trim();
            const type = document.getElementById('prod-type').value;
            const year = Number(document.getElementById('prod-year').value);
            const cc = document.getElementById('prod-cc').value.trim();
            const price = Number(document.getElementById('prod-price').value);
            const supplierId = Number(document.getElementById('prod-supplier-id').value) || null;
            const notes = document.getElementById('prod-notes').value.trim();

            const prodObj = { code, brand, type, year, cc, price, supplierId, notes };
            if (id) prodObj.id = Number(id);

            try {
                if (id) {
                    if (window.BakryGlobalDataConsistency) { const editResult = await BakryGlobalDataConsistency.saveMaster('products', prodObj); if (editResult?.cancelled) return; }
                    else await MotoDB.update('products', prodObj);
                    App.logActivity("تعديل موديل", `تعديل موديل منتج: ${brand} (كود: ${code})`);
                } else {
                    await MotoDB.add('products', prodObj);
                    App.logActivity("إضافة موديل", `إضافة موديل منتج جديد: ${brand} (كود: ${code})`);
                }
                await App.saveAutoBackup();
                this.closeProductModal();
                App.switchTab('products');
            } catch (err) {
                alert(err);
            }
        },

        deleteProduct: async function(id) {
            if (await BakryDialogs.confirm("هل تريد حذف هذا الموديل نهائياً؟")) {
                try {
                    const units = allUnits.filter(u => u.productId === id);
                    if (units.length > 0) {
                        alert("لا يمكن حذف هذا الموديل لوجود قطع وشاسيهات مسجلة عليه.");
                        return;
                    }
                    const prod = await MotoDB.getById('products', id);
                    const brand = prod ? prod.brand : '';
                    const code = prod ? prod.code : '';
                    await MotoDB.delete('products', id);
                    App.logActivity("حذف موديل", `حذف موديل منتج: ${brand} (كود: ${code})`);
                    await App.saveAutoBackup();
                    App.switchTab('products');
                } catch (err) {
                    alert(err);
                }
            }
        },

        openModelCard: async function(id) {
            const product = await MotoDB.getById('products', id);
            if (!product) return;

            const sup = allSuppliers.find(s => s.id === product.supplierId);
            const supName = sup ? sup.name : 'مورد غير معروف';

            const units = allUnits.filter(u => u.productId === id);
            
            let unitsListHtml = '';
            if (units.length === 0) {
                unitsListHtml = `<p class="text-muted text-xs">لا يوجد قطع عينية مضافة لهذا الموديل بالمخازن حتى الآن.</p>`;
            } else {
                unitsListHtml = `
                    <table class="data-table small-table mt-2">
                        <thead>
                            <tr>
                                <th>رقم الشاسيه</th>
                                <th>رقم المحرك</th>
                                <th>النوع</th>
                                <th>الفرع</th>
                                <th>اللون</th>
                                <th>المورد</th>
                                <th>تكلفة التوريد</th>
                                <th>حالة القطعة</th>
                                <th>إجراءات</th>
                            </tr>
                        </thead>
                        <tbody>
                `;
                units.forEach(u => {
                    const unitSupId = u.supplierId || (product ? product.supplierId : null);
                    const sup = unitSupId ? allSuppliers.find(s => s.id === unitSupId) : null;
                    const supLabel = sup ? sup.name : '-';
                    
                    unitsListHtml += `
                        <tr>
                            <td><strong>${u.chassis}</strong></td>
                            <td>${u.motor}</td>
                            <td>${u.type || product.type || 'غير محدد'}</td>
                            <td><span class="text-xs text-muted">${u.branch || '-'}</span></td>
                            <td>${u.color}</td>
                            <td><span class="text-xs text-muted">${supLabel}</span></td>
                            <td>${u.cost.toLocaleString('ar-EG')} ج.م</td>
                            <td><span class="badge-status ${u.status === 'متاح' ? 'success' : 'danger'}">${u.status}</span></td>
                            <td class="actions-col">
                                <div class="action-buttons">
                                    <button class="btn btn-secondary btn-icon-only btn-edit-row" onclick="App.closeDetailsViewer(); App.Products.openEditUnitModal(${u.id});" title="تعديل بيانات القطعة" style="padding: 2px 4px; font-size: 10px;" data-permission="edit">
                                        <i class="fa-solid fa-edit text-orange"></i>
                                    </button>
                                    <button class="btn btn-danger btn-icon-only btn-delete-row" onclick="App.closeDetailsViewer(); App.Products.deleteUnit(${u.id});" title="حذف القطعة" style="padding: 2px 4px; font-size: 10px;" data-permission="delete">
                                        <i class="fa-solid fa-trash"></i>
                                    </button>
                                </div>
                            </td>
                        </tr>
                    `;
                });
                unitsListHtml += `</tbody></table>`;
            }

            const contentHtml = `
                <div class="details-summary-header" style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                    <div>
                        <h2>كارت المنتج ومخزون الموديل: ${product.brand}</h2>
                        <span class="badge-status success">${product.cc}</span>
                    </div>
                    <button class="btn btn-secondary btn-xs btn-edit-row" onclick="App.closeDetailsViewer(); App.Products.openEditProductModal(${product.id});" style="padding: 6px 12px; font-size: 11px; margin-left: 10px; border-radius: 6px;" data-permission="edit">
                        <i class="fa-solid fa-edit"></i> تعديل بيانات الموديل ككل
                    </button>
                </div>
                <div class="details-info-table">
                    <div class="info-cell"><span>كود الموديل:</span><strong>${product.code}</strong></div>
                    <div class="info-cell"><span>النوع:</span><strong>${product.type || 'غير محدد'}</strong></div>
                    <div class="info-cell"><span>الماركة:</span><strong>${product.brand}</strong></div>
                    <div class="info-cell"><span>سنة الصنع:</span><strong>${product.year}</strong></div>
                    <div class="info-cell"><span>سعة الماتور:</span><strong>${product.cc}</strong></div>
                    <div class="info-cell"><span>السعر الافتراضي للبيع:</span><strong>${product.price.toLocaleString('ar-EG')} ج.م</strong></div>
                    <div class="info-cell"><span>المورد المرتبط:</span><strong>${supName}</strong></div>
                    <div class="info-cell col-span-2"><span>ملاحظات ومواصفات الموديل:</span><strong>${product.notes || 'لا يوجد ملاحظات.'}</strong></div>
                </div>
                
                <div class="details-section-title"><i class="fa-solid fa-barcode"></i> الأرقام الفرعية والقطع العينية الموجودة بالمخزن</div>
                ${unitsListHtml}
            `;

            App.openDetailsViewer("كارت موديل المنتج وتفاصيل المخزون", contentHtml);
        },

        unitsCurrentPage: 1,
        unitsPageSize: 10,
        prevUnitsPage: function() {
            if (this.unitsCurrentPage > 1) {
                this.unitsCurrentPage--;
                this.searchUnits(true);
            }
        },
        nextUnitsPage: function() {
            this.unitsCurrentPage++;
            this.searchUnits(true);
        },

        // Single Units Methods
        searchUnits: async function(keepPage = false) {
            if (!keepPage) this.unitsCurrentPage = 1;
            
            const term = document.getElementById('unit-search-term').value.trim().toLowerCase();
            const filterStatus = document.getElementById('unit-filter-status').value;
            
            const tableBody = document.getElementById('units-table-body');
            tableBody.innerHTML = '';

            let filtered = [...allUnits];

            if (term) {
                filtered = filtered.filter(u => {
                    const prod = allProducts.find(p => p.id === u.productId);
                    const prodBrand = prod ? prod.brand.toLowerCase() : '';
                    return u.chassis.toLowerCase().includes(term) ||
                           u.motor.toLowerCase().includes(term) ||
                           u.color.toLowerCase().includes(term) ||
                           (u.branch && u.branch.toLowerCase().includes(term)) ||
                           prodBrand.includes(term);
                });
            }

            // Calculate stats based on search term
            const matchesSearchTerm = term ? allUnits.filter(u => {
                const prod = allProducts.find(p => p.id === u.productId);
                const prodBrand = prod ? prod.brand.toLowerCase() : '';
                return u.chassis.toLowerCase().includes(term) ||
                       u.motor.toLowerCase().includes(term) ||
                       u.color.toLowerCase().includes(term) ||
                       (u.branch && u.branch.toLowerCase().includes(term)) ||
                       prodBrand.includes(term);
            }) : [...allUnits];

            const totalCount = matchesSearchTerm.length;
            const availableCount = matchesSearchTerm.filter(u => u.status === 'متاح').length;
            const soldCount = matchesSearchTerm.filter(u => u.status === 'مباع').length;
            const statsText = ` | إجمالي القطع: ${totalCount} (المتاحة للبيع: ${availableCount} - المباعة: ${soldCount})`;

            if (filterStatus !== 'all') {
                filtered = filtered.filter(u => u.status === filterStatus);
            }

            const totalMatches = filtered.length;
            const totalPages = Math.ceil(totalMatches / this.unitsPageSize) || 1;
            if (this.unitsCurrentPage > totalPages) this.unitsCurrentPage = totalPages;
            
            const start = (this.unitsCurrentPage - 1) * this.unitsPageSize;
            const end = start + this.unitsPageSize;
            const pageItems = filtered.slice(start, end);

            if (pageItems.length === 0) {
                tableBody.innerHTML = `<tr><td colspan="9" class="text-center text-muted">لا يوجد قطع عينية مطابقة لخيارات التصفية.</td></tr>`;
                document.getElementById('units-pagination-info').textContent = 'عرض 0 من 0 قطعة' + statsText;
                document.getElementById('units-btn-prev').disabled = true;
                document.getElementById('units-btn-next').disabled = true;
                return;
            }

            pageItems.forEach(u => {
                const prod = allProducts.find(p => p.id === u.productId);
                const specLabel = prod ? `${prod.brand} (${prod.year}) - ${prod.cc}` : 'موديل غير معروف';
                const codeLabel = prod ? prod.code : 'P-xxxx';
                const dateLabel = u.soldDate ? u.soldDate : 'غير مباع';
                
                // Get unit supplier
                const unitSupId = u.supplierId || (prod ? prod.supplierId : null);
                const sup = unitSupId ? allSuppliers.find(s => s.id === unitSupId) : null;
                const supLabel = sup ? sup.name : '-';
                
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td><strong>${codeLabel}</strong></td>
                    <td>${specLabel}</td>
                    <td><span class="text-cyan font-bold">${u.chassis}</span></td>
                    <td>${u.motor}</td>
                    <td>${u.color}</td>
                    <td><span class="text-xs">${u.branch || '-'}</span></td>
                    <td><span class="text-xs text-muted">${supLabel}</span></td>
                    <td><span class="badge-status ${u.status === 'متاح' ? 'success' : 'danger'}">${u.status}</span></td>
                    <td class="actions-col" data-permission="write">
                        <div class="action-buttons">
                            <button class="btn btn-secondary btn-icon-only btn-edit-row" onclick="App.Products.openEditUnitModal(${u.id})" title="تعديل بيانات القطعة" data-permission="edit">
                                <i class="fa-solid fa-edit text-orange"></i>
                            </button>
                            <button class="btn btn-secondary btn-icon-only" onclick="App.Products.openTransferUnitModal(${u.id})" title="تحويل فرع القطعة">
                                <i class="fa-solid fa-right-left text-cyan"></i>
                            </button>
                            <button class="btn btn-danger btn-icon-only btn-delete-row" onclick="App.Products.deleteUnit(${u.id})" title="حذف قطعة الشاسيه" data-permission="write">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </div>
                    </td>
                `;
                tableBody.appendChild(tr);
            });

            document.getElementById('units-pagination-info').textContent = `عرض ${start + 1}-${Math.min(end, totalMatches)} من ${totalMatches} قطعة` + statsText;
            document.getElementById('units-btn-prev').disabled = (this.unitsCurrentPage === 1);
            document.getElementById('units-btn-next').disabled = (this.unitsCurrentPage === totalPages);

            App.applyPermissions();
        },

        openAddUnitModal: function() {
            document.getElementById('unit-form').reset();
            
            const prodSelect = document.getElementById('unit-prod-id');
            prodSelect.innerHTML = '<option value="">-- اختر الموديل والنوع المرتبط بالشاسيه --</option>';
            allProducts.forEach(p => {
                prodSelect.innerHTML += `<option value="${p.id}">${p.type ? p.type+' — ' : ''}${p.brand} (${p.year}) - ${p.cc}</option>`;
            });

            // Populate suppliers select dropdown
            const supSelect = document.getElementById('unit-supplier-id');
            if (supSelect) {
                supSelect.innerHTML = '<option value="">-- اختر المورد المرتبط --</option>';
                allSuppliers.forEach(s => {
                    supSelect.innerHTML += `<option value="${s.id}">${s.name} (${s.type})</option>`;
                });
            }

            document.getElementById('unit-modal').classList.remove('hidden');
        },

        onUnitProductChange: function(productId) {
            const product = allProducts.find(row => Number(row.id) === Number(productId));
            const typeSelect = document.getElementById('unit-type');
            if (typeSelect) typeSelect.value = product?.type || '';
        },

        closeUnitModal: function() {
            document.getElementById('unit-modal').classList.add('hidden');
        },

        saveUnit: async function(e) {
            e.preventDefault();

            const id = document.getElementById('unit-id').value;
            const productId = Number(document.getElementById('unit-prod-id').value);
            const branch = document.getElementById('unit-branch').value;
            const chassis = document.getElementById('unit-chassis').value.trim();
            const motor = document.getElementById('unit-motor').value.trim();
            const color = document.getElementById('unit-color').value.trim();
            const cost = Number(document.getElementById('unit-cost').value);
            const supplierSelect = document.getElementById('unit-supplier-id');
            const supplierId = supplierSelect ? (Number(supplierSelect.value) || null) : null;

            const savedLocalBranch = (window.BakryTenantStorage?.get('motomax_local_branch') || null) || '';
            if (savedLocalBranch && !BRANCHES.includes(savedLocalBranch)) window.BakryTenantStorage?.remove('motomax_local_branch');
            const productType = allProducts.find(p => Number(p.id) === productId)?.type || '';
            const type = document.getElementById('unit-type').value || productType;
            const unitObj = {
                productId,
                type,
                branch,
                branchUuid: window.BakryBranchIdentity?.uuidForName(branch) || null,
                chassis,
                motor,
                color,
                cost,
                supplierId,
                status: 'متاح'
            };
            if (id) unitObj.id = Number(id);

            try {
                if (id) {
                    const existingUnit = await MotoDB.getById('units', id);
                    if (existingUnit) {
                        unitObj.status = existingUnit.status;
                        if (existingUnit.status !== 'مباع' && branch !== existingUnit.branch) {
                            unitObj.status = 'متاح';
                        }
                        if (existingUnit.soldPrice) unitObj.soldPrice = existingUnit.soldPrice;
                        if (existingUnit.soldDate) unitObj.soldDate = existingUnit.soldDate;
                    }
                    if (window.BakryGlobalDataConsistency) { const editResult = await BakryGlobalDataConsistency.saveMaster('units', unitObj); if (editResult?.cancelled) return; }
                    else await MotoDB.update('units', unitObj);
                    App.logActivity("تعديل شاسيه", `تعديل بيانات الشاسيه (${chassis}) للموديل (${productId})`);
                } else {
                    const unitId = await MotoDB.add('units', unitObj);
                    
                    const prod = allProducts.find(p => p.id === productId);
                    let supName = '';
                    if (supplierId) {
                        const sup = allSuppliers.find(s => s.id === supplierId);
                        if (sup) supName = sup.name;
                    }
                    const desc = `شراء قطعة دراجة موديل (${prod ? prod.brand : 'موتوسيكل'}) برقم شاسيه: ${chassis}${supName ? ' من المورد (' + supName + ')' : ''} لـ (${branch})`;
                    
                    const txCode = await MotoDB.generateNextTxCode();
                    const now = new Date();
                    const nowStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0') + ' ' + String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
                    
                    const txObj = {
                        code: txCode,
                        date: nowStr,
                        type: 'صرف',
                        category: 'شراء بضاعة',
                        amount: cost,
                        description: desc,
                        refId: unitId,
                        user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات'
                    };
                    await MotoDB.add('transactions', txObj);
                    App.logActivity("إضافة شاسيه", `شراء شاسيه (${chassis}) للموديل (${prod ? prod.brand : 'موتوسيكل'}) لـ (${branch})`);
                }
                await App.saveAutoBackup();

                this.closeUnitModal();
                App.switchTab('products');
                this.switchSubTab('units');
            } catch (err) {
                alert(err);
            }
        },

        deleteUnit: async function(id) {
            if (await BakryDialogs.confirm("هل أنت متأكد من حذف هذه القطعة؟")) {
                const unit = allUnits.find(u => u.id == id);
                if (unit && unit.status === 'مباع') {
                    // Check if there is an actual sale referencing this unit
                    try {
                        const sales = await MotoDB.getAll('sales');
                        const hasSale = sales.some(s => s.unitId == id);
                        if (hasSale) {
                            alert("لا يمكن حذف القطعة لأنها مباعة ومربوطة بفواتير مبيعات سابقة.");
                            return;
                        }
                    } catch (salesErr) {
                        console.error("Error checking sales for unit deletion:", salesErr);
                    }
                }
                try {
                    await MotoDB.delete('units', id);
                    App.logActivity("حذف شاسيه", `حذف الشاسيه (${unit ? unit.chassis : id}) من المخزن`);
                    await App.saveAutoBackup();
                    App.switchTab('products');
                    this.switchSubTab('units');
                } catch (err) {
                    alert(err);
                }
            }
        },

        // OPEN BATCH UNIT INGESTION (Uncapped quantity!)
        openBatchAddModal: function() {
            document.getElementById('batch-unit-form').reset();
            
            const prodSelect = document.getElementById('batch-prod-id');
            prodSelect.innerHTML = '<option value="">-- اختر موديل المنتج المشترك للشحنة --</option>';
            allProducts.forEach(p => {
                prodSelect.innerHTML += `<option value="${p.id}">${p.brand} (${p.year}) - ${p.cc}</option>`;
            });

            // Set default rows
            document.getElementById('batch-count').value = 5;
            this.generateBatchRows();

            document.getElementById('batch-unit-modal').classList.remove('hidden');
        },

        closeBatchAddModal: function() {
            document.getElementById('batch-unit-modal').classList.add('hidden');
        },

        generateBatchRows: function() {
            const count = Number(document.getElementById('batch-count').value) || 1;
            const defaultColor = document.getElementById('batch-default-color').value.trim() || 'أسود مطفي';
            const container = document.getElementById('batch-units-rows-container');
            container.innerHTML = '';

            // Generate N rows dynamically
            for (let i = 1; i <= count; i++) {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td class="text-center font-bold">${i}</td>
                    <td><input type="text" class="batch-row-chassis" required placeholder="رقم الشاسيه ${i}..." style="padding: 6px 12px; font-size:12px;"></td>
                    <td><input type="text" class="batch-row-motor" required placeholder="رقم الماتور ${i}..." style="padding: 6px 12px; font-size:12px;"></td>
                    <td><input type="text" class="batch-row-color" value="${defaultColor}" required placeholder="اللون..." style="padding: 6px 12px; font-size:12px;"></td>
                `;
                container.appendChild(tr);
            }
        },

        saveBatchUnits: async function(e) {
            e.preventDefault();

            const productId = Number(document.getElementById('batch-prod-id').value);
            const productType = allProducts.find(p => Number(p.id) === productId)?.type || '';
            const branch = document.getElementById('batch-branch').value;
            const cost = Number(document.getElementById('batch-cost').value);
            const count = Number(document.getElementById('batch-count').value) || 0;

            if (!productId) {
                alert("يرجى اختيار موديل المنتج المشترك.");
                return;
            }

            const chassisInputs = document.querySelectorAll('.batch-row-chassis');
            const motorInputs = document.querySelectorAll('.batch-row-motor');
            const colorInputs = document.querySelectorAll('.batch-row-color');

            const unitsToAdd = [];
            const localChassisSet = new Set();
            const localMotorSet = new Set();

            // Validate and collect rows
            for (let i = 0; i < count; i++) {
                const chassis = chassisInputs[i].value.trim();
                const motor = motorInputs[i].value.trim();
                const color = colorInputs[i].value.trim();

                if (!chassis || !motor) {
                    alert(`خطأ: يرجى التأكد من ملء حقول الشاسيه والمحرك للسطر رقم ${i+1}.`);
                    return;
                }

                // Check local row duplicate in the form
                if (localChassisSet.has(chassis) || localMotorSet.has(motor)) {
                    alert(`خطأ: هناك تكرار لرقم شاسيه أو موتور في أسطر الجدول المدخلة (السطر رقم ${i+1}). يرجى التحقق.`);
                    return;
                }

                localChassisSet.add(chassis);
                localMotorSet.add(motor);

                unitsToAdd.push({
                    productId,
                    type: productType,
                    branch,
                    branchUuid: window.BakryBranchIdentity?.uuidForName(branch) || null,
                    chassis,
                    motor,
                    color,
                    cost,
                    status: 'متاح'
                });
            }

            try {
                // Add all to DB
                for (let unit of unitsToAdd) {
                    await MotoDB.add('units', unit);
                }

                // record single collective cashbox expenditure
                const prod = allProducts.find(p => p.id === productId);
                const totalCost = cost * count;
                const desc = `شراء شحنة بضائع بالكمية عدد (${count}) دراجة موديل (${prod ? prod.brand : 'موتوسيكل'}) لـ (${branch})`;
                
                const txCode = await MotoDB.generateNextTxCode();
                const now = new Date();
                const nowStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0') + ' ' + String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');

                const txObj = {
                    code: txCode,
                    date: nowStr,
                    type: 'صرف',
                    category: 'شراء بضاعة',
                    amount: totalCost,
                    description: desc,
                    user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات'
                };
                await MotoDB.add('transactions', txObj);

                App.logActivity("إضافة دفعة شاسيهات", `شراء شحنة جماعية بعدد (${count}) قطعة للموديل (${prod ? prod.brand : 'موتوسيكل'}) لـ (${branch})`);
                await App.saveAutoBackup();

                alert(`ممتاز! تم تسجيل وحفظ كامل شحنة البضائع بعدد (${count}) قطعة دفعة واحدة بنجاح وتنزيل تكلفتها الكلية بالخزينة.`);
                this.closeBatchAddModal();
                App.switchTab('products');
                this.switchSubTab('units');

            } catch (err) {
                alert(err);
            }
        },

        // Unified Add Modal methods
        openUnifiedAddModal: function() {
            document.getElementById('unified-inventory-form').reset();
            
            // Populate products
            const prodSelect = document.getElementById('unified-prod-id');
            prodSelect.innerHTML = '<option value="">-- اختر موديل المنتج القائم --</option>';
            allProducts.forEach(p => {
                prodSelect.innerHTML += `<option value="${p.id}">${p.type ? p.type+' — ' : ''}${p.brand} (${p.year}) - ${p.cc}</option>`;
            });

            // Populate branches
            const branchSelect = document.getElementById('unified-branch');
            branchSelect.innerHTML = '';
            BRANCHES.forEach(b => {
                branchSelect.innerHTML += `<option value="${b}">${b}</option>`;
            });

            // Populate suppliers for new model
            const supSelect = document.getElementById('unified-new-supplier-id');
            supSelect.innerHTML = '<option value="">-- اختر المورد المرتبط --</option>';
            allSuppliers.forEach(s => {
                supSelect.innerHTML += `<option value="${s.id}">${s.name} (${s.type})</option>`;
            });

            // Populate suppliers for existing model
            const existingSupSelect = document.getElementById('unified-existing-supplier-id');
            if (existingSupSelect) {
                existingSupSelect.innerHTML = '<option value="">-- اختر المورد المرتبط --</option>';
                allSuppliers.forEach(s => {
                    existingSupSelect.innerHTML += `<option value="${s.id}">${s.name} (${s.type})</option>`;
                });
            }

            // Set defaults
            document.getElementById('unified-model-type').value = 'existing';
            this.onUnifiedModelTypeChange('existing');
            document.getElementById('unified-count').value = 5;
            this.generateUnifiedRows();

            document.getElementById('unified-inventory-modal').classList.remove('hidden');
        },

        closeUnifiedAddModal: function() {
            document.getElementById('unified-inventory-modal').classList.add('hidden');
        },

        onUnifiedModelTypeChange: function(type) {
            const existingGroup = document.getElementById('unified-existing-model-group');
            const newGroup = document.getElementById('unified-new-model-fields');
            
            if (type === 'new') {
                existingGroup.classList.add('hidden');
                newGroup.classList.remove('hidden');
                document.getElementById('unified-prod-id').removeAttribute('required');
                
                document.getElementById('unified-new-brand').setAttribute('required', 'required');
                document.getElementById('unified-new-price').setAttribute('required', 'required');
                document.getElementById('unified-new-supplier-id').setAttribute('required', 'required');
                
                MotoDB.generateNextCode('products', 'P').then(code => {
                    document.getElementById('unified-new-code').value = code;
                });
            } else {
                existingGroup.classList.remove('hidden');
                newGroup.classList.add('hidden');
                document.getElementById('unified-prod-id').setAttribute('required', 'required');
                
                document.getElementById('unified-new-brand').removeAttribute('required');
                document.getElementById('unified-new-price').removeAttribute('required');
                document.getElementById('unified-new-supplier-id').removeAttribute('required');
            }
        },

        onUnifiedExistingProductChange: function(productId) {
            const supplierSelect = document.getElementById('unified-existing-supplier-id');
            if (!supplierSelect) return;
            if (!productId) {
                supplierSelect.value = '';
                return;
            }
            const prod = allProducts.find(p => p.id === Number(productId));
            if (prod && prod.supplierId) {
                supplierSelect.value = prod.supplierId;
            } else {
                supplierSelect.value = '';
            }
        },

        generateUnifiedRows: function() {
            const count = Number(document.getElementById('unified-count').value) || 1;
            const defaultColor = document.getElementById('unified-default-color').value.trim() || 'أسود مطفي';
            const container = document.getElementById('unified-units-rows-container');
            container.innerHTML = '';

            for (let i = 1; i <= count; i++) {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td class="text-center font-bold">${i}</td>
                    <td><input type="text" class="unified-row-chassis" required placeholder="رقم الشاسيه ${i}..." style="padding: 6px 12px; font-size:12px; width: 100%;"></td>
                    <td><input type="text" class="unified-row-motor" required placeholder="رقم الماتور ${i}..." style="padding: 6px 12px; font-size:12px; width: 100%;"></td>
                    <td><input type="text" class="unified-row-color" value="${defaultColor}" required placeholder="اللون..." style="padding: 6px 12px; font-size:12px; width: 100%;"></td>
                `;
                container.appendChild(tr);
            }
        },

        saveUnifiedAdd: async function(e) {
            e.preventDefault();

            const modelType = document.getElementById('unified-model-type').value;
            const count = Number(document.getElementById('unified-count').value) || 0;
            if (App.isDemoMode) {
                if (modelType === 'new' && allProducts.length >= 3) {
                    alert("عذراً، هذه نسخة تجريبية محدودة بـ 3 موديلات منتجات فقط. لتفعيل النسخة الكاملة يرجى التواصل مع Hossam Hamaki.");
                    return;
                }
                if (allUnits.length + count > 3) {
                    alert("عذراً، هذه نسخة تجريبية محدودة بـ 3 قطع دراجات نارية فقط. لتفعيل النسخة الكاملة يرجى التواصل مع Hossam Hamaki.");
                    return;
                }
            }
            const branch = document.getElementById('unified-branch').value;
            const cost = Number(document.getElementById('unified-cost').value);

            let productId = null;
            let supplierId = null;

            if (modelType === 'new') {
                const brand = document.getElementById('unified-new-brand').value.trim();
                const type = document.getElementById('unified-new-type').value;
                const year = Number(document.getElementById('unified-new-year').value);
                const cc = document.getElementById('unified-new-cc').value.trim();
                const price = Number(document.getElementById('unified-new-price').value);
                supplierId = Number(document.getElementById('unified-new-supplier-id').value);
                const notes = document.getElementById('unified-new-notes').value.trim();
                const code = document.getElementById('unified-new-code').value;

                if (!brand || !supplierId) {
                    alert("يرجى تعبئة حقول الموديل الجديد الإلزامية.");
                    return;
                }

                try {
                    const prodObj = { code, brand, type, year, cc, price, supplierId, notes };
                    productId = await MotoDB.add('products', prodObj);
                    App.logActivity("إضافة موديل", `إضافة موديل منتج جديد: ${brand} (كود: ${code})`);
                } catch (err) {
                    alert("خطأ في حفظ الموديل الجديد: " + err);
                    return;
                }
            } else {
                productId = Number(document.getElementById('unified-prod-id').value);
                if (!productId) {
                    alert("يرجى اختيار موديل الدراجة القائم.");
                    return;
                }
                const existingSupSelect = document.getElementById('unified-existing-supplier-id');
                if (existingSupSelect) {
                    supplierId = Number(existingSupSelect.value);
                    if (supplierId) {
                        try {
                            const prod = allProducts.find(p => p.id === productId) || await MotoDB.getById('products', productId);
                            if (prod && prod.supplierId !== supplierId) {
                                prod.supplierId = supplierId;
                                await MotoDB.update('products', prod);
                            }
                        } catch (err) {
                            console.error("Failed to update product supplier:", err);
                        }
                    }
                }
            }

            const chassisInputs = document.querySelectorAll('.unified-row-chassis');
            const motorInputs = document.querySelectorAll('.unified-row-motor');
            const colorInputs = document.querySelectorAll('.unified-row-color');

            const unitsToAdd = [];
            const localChassisSet = new Set();
            const localMotorSet = new Set();

            for (let i = 0; i < count; i++) {
                const chassis = chassisInputs[i].value.trim();
                const motor = motorInputs[i].value.trim();
                const color = colorInputs[i].value.trim();

                if (!chassis || !motor) {
                    alert(`خطأ: يرجى إدخال الشاسيه والمحرك للسطر رقم ${i+1}.`);
                    return;
                }

                if (localChassisSet.has(chassis) || localMotorSet.has(motor)) {
                    alert(`خطأ: رقم الشاسيه أو الموتور مكرر بالجدول (السطر رقم ${i+1}).`);
                    return;
                }

                localChassisSet.add(chassis);
                localMotorSet.add(motor);

                unitsToAdd.push({
                    productId,
                    type: modelType === 'new' ? document.getElementById('unified-new-type').value : (allProducts.find(p => Number(p.id) === Number(productId))?.type || ''),
                    branch,
                    branchUuid: window.BakryBranchIdentity?.uuidForName(branch) || null,
                    chassis,
                    motor,
                    color,
                    cost,
                    supplierId: supplierId || null,
                    status: 'متاح'
                });
            }

            try {
                for (let unit of unitsToAdd) {
                    await MotoDB.add('units', unit);
                }

                const totalCost = cost * count;
                const prod = allProducts.find(p => p.id === productId) || await MotoDB.getById('products', productId);
                
                // Get supplier name if we have supplierId
                let supName = '';
                if (!supplierId && prod && prod.supplierId) {
                    supplierId = prod.supplierId;
                }
                if (supplierId) {
                    const sup = allSuppliers.find(s => s.id === supplierId);
                    if (sup) supName = sup.name;
                }

                const desc = `شراء شحنة مخزون بعدد (${count}) قطعة للموديل (${prod ? prod.brand : 'موتوسيكل'})${supName ? ' من المورد (' + supName + ')' : ''} لـ (${branch})`;
                
                const txCode = await MotoDB.generateNextTxCode();
                const now = new Date();
                const nowStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0') + ' ' + String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');

                const txObj = {
                    code: txCode,
                    date: nowStr,
                    type: 'صرف',
                    category: 'شراء بضاعة',
                    amount: totalCost,
                    description: desc,
                    user: currentRole === 'admin' ? 'Admin' : 'موظف حسابات'
                };
                await MotoDB.add('transactions', txObj);

                App.logActivity("شحن مخزون موحد", `شراء شحنة (${count}) قطع للموديل (${prod ? prod.brand : 'موتوسيكل'})${supName ? ' من المورد (' + supName + ')' : ''} لـ (${branch}) بتكلفة (${totalCost.toLocaleString('ar-EG')} ج.م)`);
                await App.saveAutoBackup();

                alert(`تم تسجيل وحفظ شحنة المخزون بالكامل بعدد (${count}) قطعة بنجاح!`);
                this.closeUnifiedAddModal();
                App.switchTab('products');
                this.switchSubTab('units');
            } catch (err) {
                alert(err);
            }
        },

        // Edit stock physical unit
        openEditUnitModal: async function(id) {
            const unit = await MotoDB.getById('units', id);
            if (!unit) return;

            document.getElementById('unit-form').reset();
            document.getElementById('unit-id').value = unit.id;
            
            const prodSelect = document.getElementById('unit-prod-id');
            prodSelect.innerHTML = '';
            allProducts.forEach(p => {
                prodSelect.innerHTML += `<option value="${p.id}" ${p.id === unit.productId ? 'selected' : ''}>${p.brand} (${p.year}) - ${p.cc}</option>`;
            });

            const branchSelect = document.getElementById('unit-branch');
            branchSelect.innerHTML = '';
            BRANCHES.forEach(b => {
                branchSelect.innerHTML += `<option value="${b}" ${b === unit.branch ? 'selected' : ''}>${b}</option>`;
            });

            // Populate and set suppliers
            const supSelect = document.getElementById('unit-supplier-id');
            if (supSelect) {
                supSelect.innerHTML = '<option value="">-- اختر المورد المرتبط --</option>';
                allSuppliers.forEach(s => {
                    supSelect.innerHTML += `<option value="${s.id}" ${s.id === unit.supplierId ? 'selected' : ''}>${s.name} (${s.type})</option>`;
                });
            }

            document.getElementById('unit-type').value = unit.type || (allProducts.find(p => Number(p.id) === Number(unit.productId))?.type) || '';
            document.getElementById('unit-chassis').value = unit.chassis;
            document.getElementById('unit-motor').value = unit.motor;
            document.getElementById('unit-color').value = unit.color;
            document.getElementById('unit-cost').value = unit.cost;

            document.getElementById('unit-modal-title').textContent = 'تعديل قطعة شاسيه وموتور بالمخزن';
            document.getElementById('unit-modal').classList.remove('hidden');
        },

        // Transfer unit to another branch
        openTransferUnitModal: async function(id) {
            const unit = await MotoDB.getById('units', id);
            if (!unit) return;

            document.getElementById('transfer-unit-id').value = unit.id;
            document.getElementById('transfer-chassis-lbl').textContent = unit.chassis;
            document.getElementById('transfer-current-branch-lbl').textContent = unit.branch || 'الفرع الرئيسي';

            const branchSelect = document.getElementById('transfer-target-branch');
            branchSelect.innerHTML = '';
            BRANCHES.forEach(b => {
                branchSelect.innerHTML += `<option value="${b}" ${b === unit.branch ? 'selected' : ''}>${b}</option>`;
            });

            document.getElementById('transfer-unit-modal').classList.remove('hidden');
        },

        saveTransferUnit: async function(e) {
            e.preventDefault();

            const unitId = Number(document.getElementById('transfer-unit-id').value);
            const targetBranch = document.getElementById('transfer-target-branch').value;

            try {
                const unit = await MotoDB.getById('units', unitId);
                if (!unit) return;

                const oldBranch = unit.branch || 'الفرع الرئيسي';
                unit.branch = targetBranch;
                unit.branchUuid = window.BakryBranchIdentity?.uuidForName(targetBranch) || null;
                if (unit.status !== 'مباع') {
                    unit.status = 'متاح';
                }
                
                await MotoDB.update('units', unit);

                App.logActivity("تحويل مخزون", `تحويل الشاسيه (${unit.chassis}) من فرع (${oldBranch}) إلى فرع (${targetBranch}) وتحديث الحالة إلى (${unit.status})`);
                await App.saveAutoBackup();

                alert(`تم تحويل القطعة بنجاح إلى فرع: ${targetBranch}`);
                document.getElementById('transfer-unit-modal').classList.add('hidden');
                App.switchTab('products');
                this.switchSubTab('units');
            } catch (err) {
                alert("فشل عملية النقل والتحويل: " + err);
            }
        }
    };
