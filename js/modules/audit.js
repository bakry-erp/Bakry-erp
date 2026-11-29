/* Bakry ERP V9.3.8 — Audit business module. Load after js/app.js. */
App.Audit = {
        currentPage: 1,
        pageSize: 30,
        prevPage: function() {
            if (this.currentPage > 1) {
                this.currentPage--;
                this.render(true);
            }
        },
        nextPage: function() {
            this.currentPage++;
            this.render(true);
        },
        render: async function(keepPage = false) {
            if (!keepPage) this.currentPage = 1;
            
            const logs = await MotoDB.getAll('audit_logs');
            const term = document.getElementById('audit-search-term').value.trim().toLowerCase();
            const filterRole = document.getElementById('audit-filter-role').value;
            
            let filtered = [...logs];
            
            if (filterRole !== 'all') {
                filtered = filtered.filter(l => l.user === filterRole);
            }
            
            if (term) {
                filtered = filtered.filter(l => 
                    l.action.toLowerCase().includes(term) ||
                    l.details.toLowerCase().includes(term) ||
                    l.user.toLowerCase().includes(term)
                );
            }
            
            const sortedLogs = filtered.sort((a,b) => b.id - a.id);
            const tableBody = document.getElementById('audit-logs-table-body');
            tableBody.innerHTML = '';
            
            const totalMatches = sortedLogs.length;
            const totalPages = Math.ceil(totalMatches / this.pageSize) || 1;
            if (this.currentPage > totalPages) this.currentPage = totalPages;
            
            const start = (this.currentPage - 1) * this.pageSize;
            const end = start + this.pageSize;
            const pageItems = sortedLogs.slice(start, end);
            
            if (pageItems.length === 0) {
                tableBody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">لا يوجد سجلات عمليات مطابقة للبحث.</td></tr>`;
                document.getElementById('audit-pagination-info').textContent = 'عرض 0 من 0 حركة';
                document.getElementById('audit-btn-prev').disabled = true;
                document.getElementById('audit-btn-next').disabled = true;
                return;
            }
            
            const roleLabels = {
                admin: 'مدير النظام (Admin)',
                sales: 'موظف مبيعات (Sales)',
                accounting: 'موظف حسابات (Accounting)',
                viewer: 'موظف إداري (Viewer)'
            };
            
            pageItems.forEach((l) => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td><strong>${l.id}</strong></td>
                    <td>${l.timestamp}</td>
                    <td><span class="badge-status ${l.user === 'admin' ? 'orange' : 'success'}">${roleLabels[l.user] || l.user}</span></td>
                    <td><strong>${l.action}</strong></td>
                    <td><span class="text-xs text-secondary">${l.details}</span></td>
                `;
                tableBody.appendChild(tr);
            });
            
            document.getElementById('audit-pagination-info').textContent = `عرض ${start + 1}-${Math.min(end, totalMatches)} من ${totalMatches} حركة`;
            document.getElementById('audit-btn-prev').disabled = (this.currentPage === 1);
            document.getElementById('audit-btn-next').disabled = (this.currentPage === totalPages);
            
            App.applyPermissions();
        },
        clearLogs: async function() {
            const password = prompt("تنبيه: أنت على وشك مسح كامل سجل العمليات نهائياً!\nالرجاء إدخال الرقم السري لمدير النظام لتأكيد المسح:");
            if (password === null) return;
            
            if (password === PWD_CONFIG.admin) {
                if (await BakryDialogs.confirm("هل أنت متأكد تماماً من رغبتك في حذف وحذف كامل السجل الإداري؟ لا يمكن التراجع عن هذه الخطوة.")) {
                    try {
                        const res = await fetch('/api/db/audit_logs', {
                            method: 'DELETE'
                        });
                        if (res.ok) {
                            alert("تم مسح سجل العمليات بالكامل بنجاح.");
                            App.logActivity("مسح سجل العمليات", "تم تفريغ وحذف سجل العمليات بالكامل من قبل المدير.");
                            this.currentPage = 1;
                            this.render();
                        } else {
                            alert("فشل مسح سجل العمليات.");
                        }
                    } catch (e) {
                        alert("حدث خطأ أثناء مسح السجل: " + e);
                    }
                }
            } else {
                alert("الرقم السري للمدير غير صحيح! تم إلغاء مسح السجل.");
            }
        }
    };
