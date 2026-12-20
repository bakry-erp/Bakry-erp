/* Bakry ERP modular application component. */
Object.assign(App, {
showNotifications: async function() {
        const snapshot = await MotoDB.getSnapshot(['installments', 'customers']);
        const installments = snapshot.installments;
        const customersById = new Map(snapshot.customers.map(c => [Number(c.id), c]));
        const today = new Date();
        const todayStr = getLocalDateISO(today);
        const in7Days = new Date();
        in7Days.setDate(today.getDate() + 7);
        const in7DaysStr = getLocalDateISO(in7Days);

        const overdues = installments.filter(i => i.status === 'overdue' || (i.status === 'pending' && i.dueDate < todayStr));
        const dueSoon = installments.filter(i => i.status === 'pending' && i.dueDate >= todayStr && i.dueDate <= in7DaysStr);

        overdues.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '') || (a.installmentNumber || 0) - (b.installmentNumber || 0));
        dueSoon.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '') || (a.installmentNumber || 0) - (b.installmentNumber || 0));

        let overduesHtml = '';
        if (overdues.length === 0) {
            overduesHtml = '<p class="text-emerald font-bold mb-4"><i class="fa-solid fa-circle-check"></i> لا يوجد عملاء متأخرين عن السداد حالياً.</p>';
        } else {
            overduesHtml = `
                <table class="data-table small-table red-borders mb-4" style="font-size:12px;">
                    <thead>
                        <tr>
                            <th>العميل</th>
                            <th>الموبايل</th>
                            <th>القسط</th>
                            <th>المبلغ</th>
                            <th>تاريخ الاستحقاق</th>
                        </tr>
                    </thead>
                    <tbody>
            `;
            for (let inst of overdues) {
                const cust = customersById.get(Number(inst.customerId));
                const custName = cust ? cust.name : 'عميل مجهول';
                const custPhone = cust ? App.Security.decrypt(cust.phone) : '-';
                overduesHtml += `
                    <tr>
                        <td><strong>${custName}</strong></td>
                        <td class="font-bold text-cyan">${custPhone}</td>
                        <td>قسط ${inst.installmentNumber}</td>
                        <td class="text-crimson font-bold">${inst.amount.toLocaleString('ar-EG')} ج.م</td>
                        <td><span class="badge-status danger">${window.BakryDateFields?.formatDate(inst.dueDate) || inst.dueDate}</span></td>
                    </tr>
                `;
            }
            overduesHtml += '</tbody></table>';
        }

        let dueSoonHtml = '';
        if (dueSoon.length === 0) {
            dueSoonHtml = '<p class="text-muted text-xs mb-4">لا يوجد أقساط تستحق اليوم أو خلال الـ 7 أيام القادمة.</p>';
        } else {
            dueSoonHtml = `
                <table class="data-table small-table mb-4" style="font-size:12px;">
                    <thead>
                        <tr>
                            <th>العميل</th>
                            <th>الموبايل</th>
                            <th>القسط</th>
                            <th>المبلغ</th>
                            <th>تاريخ الاستحقاق</th>
                        </tr>
                    </thead>
                    <tbody>
            `;
            for (let inst of dueSoon) {
                const cust = customersById.get(Number(inst.customerId));
                const custName = cust ? cust.name : 'عميل مجهول';
                const custPhone = cust ? App.Security.decrypt(cust.phone) : '-';
                dueSoonHtml += `
                    <tr>
                        <td><strong>${custName}</strong></td>
                        <td class="font-bold text-cyan">${custPhone}</td>
                        <td>قسط ${inst.installmentNumber}</td>
                        <td class="text-orange font-bold">${inst.amount.toLocaleString('ar-EG')} ج.م</td>
                        <td><span class="badge-status warning">${window.BakryDateFields?.formatDate(inst.dueDate) || inst.dueDate}</span></td>
                    </tr>
                `;
            }
            dueSoonHtml += '</tbody></table>';
        }

        const html = `
            <div class="details-summary-header">
                <h2>🔔 تنبيهات ومتابعة الأقساط العاجلة والمستحقة</h2>
                <p class="text-muted text-xs">قائمة بمتابعة العملاء المتأخرين والأقساط التي تقترب من موعد السداد.</p>
            </div>
            
            <div class="details-section-title"><i class="fa-solid fa-triangle-exclamation text-crimson"></i> 1. أقساط متأخرة ومستحقة الدفع (تحصيل فوري)</div>
            ${overduesHtml}

            <div class="details-section-title"><i class="fa-solid fa-bell text-cyan"></i> 2. أقساط تستحق اليوم وقريباً (خلال 7 أيام)</div>
            ${dueSoonHtml}
        `;

        App.openDetailsViewer("تنبيهات ومتابعة تحصيل الأقساط", html);
    },

showOverdueInstallmentsTab: function() {
        this.switchTab('installments');
        this.Installments.switchSubTab('overdues');
    }
});
