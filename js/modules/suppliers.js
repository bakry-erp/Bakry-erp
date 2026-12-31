/* Bakry ERP V9.4.21 R6.5 HF65 — Suppliers business module. Load after js/app.js. */
App.Suppliers = {
        currentPage: 1, pageSize: 10, _filteredRows: [],
        prevPage: function(){if(this.currentPage>1){this.currentPage--;this.renderPage();}},
        nextPage: function(){if(this.currentPage<Math.ceil(this._filteredRows.length/this.pageSize)){this.currentPage++;this.renderPage();}},
        renderPage: function(){
            const tableBody=document.getElementById('suppliers-table-body'); if(!tableBody)return;
            const total=this._filteredRows.length,pages=Math.max(1,Math.ceil(total/this.pageSize));this.currentPage=Math.min(Math.max(1,this.currentPage),pages);
            const start=(this.currentPage-1)*this.pageSize, items=this._filteredRows.slice(start,start+this.pageSize);tableBody.replaceChildren();
            if(!items.length){tableBody.innerHTML='<tr><td colspan="8" class="text-center text-muted">لا يوجد موردون مطابقون.</td></tr>';}
            items.forEach(s=>{const tr=document.createElement('tr');tr.innerHTML=`<td><strong>${s.code}</strong></td><td>${s.name}</td><td>${s.phone}</td><td>${s.nid}</td><td>${s.address}</td><td><span class="badge-status cyan">${s.type}</span></td><td><span class="badge-status success"><i class="fa-solid fa-check"></i> حساب نشط</span></td><td class="actions-col"><div class="action-buttons"><button class="btn btn-secondary btn-icon-only btn-edit-row" onclick="App.Suppliers.openEditModal(${s.id})" title="تعديل المورد" data-permission="edit"><i class="fa-solid fa-edit text-orange"></i></button><button class="btn btn-secondary btn-icon-only" onclick="App.Suppliers.openCard(${s.id})" title="عرض كارت المورد والمنتجات"><i class="fa-solid fa-address-card text-cyan"></i></button><button class="btn btn-danger btn-icon-only btn-delete-row" onclick="App.Suppliers.delete(${s.id})" title="حذف المورد" data-permission="write"><i class="fa-solid fa-trash"></i></button></div></td>`;tableBody.appendChild(tr);});
            const info=document.getElementById('sup-pagination-info');if(info)info.textContent=total?`عرض ${start+1}-${Math.min(start+items.length,total)} من ${total} مورد — صفحة ${this.currentPage} من ${pages}`:'عرض 0 من 0 مورد';
            const prev=document.getElementById('sup-btn-prev'),next=document.getElementById('sup-btn-next');if(prev)prev.disabled=this.currentPage===1;if(next)next.disabled=this.currentPage===pages;App.applyPermissions();
        },
        render: async function() {
            this.search();
        },

        search: async function() {
            const term = document.getElementById('sup-search-term').value.trim().toLowerCase();
            const filterType = document.getElementById('sup-filter-type').value;

            const tableBody = document.getElementById('suppliers-table-body');
            tableBody.innerHTML = '';

            let filtered = [...allSuppliers];
            const productsById = new Map((allProducts || []).map(product => [Number(product.id), product]));
            const supplierMotors = new Map();
            for (const unit of (allUnits || [])) {
                const product = productsById.get(Number(unit.productId));
                const supplierId = Number(unit.supplierId || product?.supplierId || 0);
                const motor = String(unit.motor || '').toLowerCase();
                if (!supplierId || !motor) continue;
                const list = supplierMotors.get(supplierId) || [];
                list.push(motor);
                supplierMotors.set(supplierId, list);
            }
            if (term) {
                filtered = filtered.filter(s =>
                    String(s.code || '').toLowerCase().includes(term) ||
                    String(s.name || '').toLowerCase().includes(term) ||
                    String(s.phone || '').toLowerCase().includes(term) ||
                    String(s.nid || '').toLowerCase().includes(term) ||
                    (supplierMotors.get(Number(s.id)) || []).some(motor => motor.includes(term))
                );
            }

            if (filterType !== 'all') {
                filtered = filtered.filter(s => s.type === filterType);
            }

            this._filteredRows = filtered;
            this.currentPage = 1;
            this.renderPage();
        },

        openAddModal: async function() {
            document.getElementById('supplier-form').reset();
            document.getElementById('sup-id').value = '';
            document.getElementById('supplier-modal-title').textContent = 'إضافة مورد بضائع جديد';
            
            const nextCode = await MotoDB.generateNextCode('suppliers', 'S');
            document.getElementById('sup-code').value = nextCode;

            document.getElementById('supplier-modal').classList.remove('hidden');
        },

        openEditModal: async function(id) {
            const supplier = await MotoDB.getById('suppliers', id);
            if (!supplier) return;
            document.getElementById('supplier-form').reset();
            document.getElementById('sup-id').value = supplier.id;
            document.getElementById('sup-code').value = supplier.code;
            document.getElementById('sup-name').value = supplier.name;
            document.getElementById('sup-phone').value = supplier.phone;
            document.getElementById('sup-nid').value = supplier.nid;
            document.getElementById('sup-address').value = supplier.address;
            document.getElementById('sup-type').value = supplier.type;
            document.getElementById('sup-notes').value = supplier.notes || '';
            document.getElementById('supplier-modal-title').textContent = 'تعديل بيانات مورد بضائع';
            document.getElementById('supplier-modal').classList.remove('hidden');
        },

        closeModal: function() {
            document.getElementById('supplier-modal').classList.add('hidden');
        },

        save: async function(e) {
            e.preventDefault();
            
            const id = document.getElementById('sup-id').value;
            if (App.isDemoMode && !id) {
                if (allSuppliers.length >= 3) {
                    alert("عذراً، هذه نسخة تجريبية محدودة بـ 3 موردين فقط. لتفعيل النسخة الكاملة يرجى التواصل مع Hossam Hamaki.");
                    return;
                }
            }
            const code = document.getElementById('sup-code').value;
            const name = document.getElementById('sup-name').value.trim();
            const phone = document.getElementById('sup-phone').value.trim();
            const nid = document.getElementById('sup-nid').value.trim();
            const address = document.getElementById('sup-address').value.trim();
            const type = document.getElementById('sup-type').value;
            const notes = document.getElementById('sup-notes').value.trim();

            const supplierObj = { code, name, phone, nid, address, type, notes };
            if (id) supplierObj.id = Number(id);

            try {
                if (id) {
                    if (window.BakryGlobalDataConsistency) { const editResult = await BakryGlobalDataConsistency.saveMaster('suppliers', supplierObj); if (editResult?.cancelled) return; }
                    else await MotoDB.update('suppliers', supplierObj);
                    App.logActivity("تعديل مورد", `تعديل بيانات المورد: ${name} (كود: ${code})`);
                } else {
                    await MotoDB.add('suppliers', supplierObj);
                    App.logActivity("إضافة مورد", `إضافة مورد جديد: ${name} (كود: ${code})`);
                }
                this.closeModal();
                App.switchTab('suppliers');
                try { await App.saveAutoBackup(); }
                catch (backupError) {
                    console.warn('Supplier was saved, but the follow-up local backup failed:', backupError);
                    alert('تم حفظ بيانات المورد بنجاح، لكن تعذر إنشاء النسخة الاحتياطية التلقائية. يمكنك إعادة النسخ الاحتياطي من الإعدادات.');
                }
            } catch (err) {
                alert(err?.message || String(err));
            }
        },

        delete: async function(id) {
            if (await BakryDialogs.confirm("هل تريد حذف هذا المورد نهائياً؟")) {
                try {
                    const products = await MotoDB.getAll('products');
                    const hasProducts = products.some(p => p.supplierId === id);
                    if (hasProducts) {
                        alert("لا يمكن حذف المورد نظراً لارتباط منتجات وموديلات مسجلة به.");
                        return;
                    }
                    const supplier = await MotoDB.getById('suppliers', id);
                    const name = supplier ? supplier.name : '';
                    const code = supplier ? supplier.code : '';
                    await MotoDB.delete('suppliers', id);
                    App.logActivity("حذف مورد", `حذف المورد: ${name} (كود: ${code})`);
                    await App.saveAutoBackup();
                    App.switchTab('suppliers');
                } catch (err) {
                    alert(err);
                }
            }
        },

        openCard: async function(id) {
            const supplier = await MotoDB.getById('suppliers', id);
            if (!supplier) return;

            const products = await MotoDB.getAll('products');
            const supProducts = products.filter(p => p.supplierId === id);

            let productsListHtml = '';
            if (supProducts.length === 0) {
                productsListHtml = `<p class="text-muted text-xs">لا يوجد موديلات منتجات مسجلة لهذا المورد حالياً.</p>`;
            } else {
                productsListHtml = `
                    <table class="data-table small-table mt-2">
                        <thead>
                            <tr>
                                <th>كود الموديل</th>
                                <th>المواصفات والنوع</th>
                                <th>السعر الافتراضي</th>
                                <th>ملاحظات</th>
                            </tr>
                        </thead>
                        <tbody>
                `;
                supProducts.forEach(p => {
                    productsListHtml += `
                        <tr>
                            <td><strong>${p.code}</strong></td>
                            <td>${p.brand} (${p.year}) - ${p.cc}</td>
                            <td>${p.price.toLocaleString('ar-EG')} ج.م</td>
                            <td><span class="text-muted text-xs">${p.notes || '-'}</span></td>
                        </tr>
                    `;
                });
                productsListHtml += `</tbody></table>`;
            }

            const contentHtml = `
                <div class="details-summary-header">
                    <h2>كارت المورد وحالة التوريد: ${supplier.name}</h2>
                    <div style="display:flex; gap:10px; align-items:center;">
                        <button class="btn btn-secondary text-xs btn-edit-row" onclick="App.closeDetailsViewer(); App.Suppliers.openEditModal(${supplier.id});" data-permission="edit" style="padding: 4px 8px; font-size: 11px;">
                            <i class="fa-solid fa-edit text-orange"></i> تعديل المورد
                        </button>
                        <span class="badge-status cyan">${supplier.type}</span>
                    </div>
                </div>
                <div class="details-info-table">
                    <div class="info-cell"><span>كود المورد:</span><strong>${supplier.code}</strong></div>
                    <div class="info-cell"><span>اسم الجهة/المورد:</span><strong>${supplier.name}</strong></div>
                    <div class="info-cell"><span>موبايل التواصل:</span><strong>${supplier.phone}</strong></div>
                    <div class="info-cell"><span>رقم السجل / الهوية:</span><strong>${supplier.nid}</strong></div>
                    <div class="info-cell col-span-2"><span>عنوان المورد بالتفصيل:</span><strong>${supplier.address}</strong></div>
                    <div class="info-cell col-span-2"><span>ملاحظات العقود والتوريدات:</span><strong>${supplier.notes || 'لا يوجد ملاحظات.'}</strong></div>
                </div>
                
                <div class="details-section-title"><i class="fa-solid fa-cubes"></i> قائمة الموديلات والمنتجات المسجلة تبعاً له</div>
                ${productsListHtml}
            `;

            App.openDetailsViewer("كارت بيانات المورد التفصيلي", contentHtml);
        }
    };
