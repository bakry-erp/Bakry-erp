/* Bakry ERP V9.4.21 R6.5 HF65 — Calculator business module. Load after js/app.js. */
App.Calculator = {
        openModal: function(initialCash, initialDown, initialMonths, initialRate) {
            const brandName = (typeof BRANDING !== 'undefined' && BRANDING.name) ? BRANDING.name : 'معرض جديد';
            const brandTitleEl = document.getElementById('calc-modal-brand-title');
            const brandNoteEl = document.getElementById('calc-footer-brand-note');
            if (brandTitleEl) brandTitleEl.textContent = `حاسبة تقسيط ${brandName}`;
            if (brandNoteEl) brandNoteEl.textContent = `${brandName} — حاسبة التقسيط`;

            if (initialCash !== undefined && initialCash !== null && initialCash !== '') {
                const cEl = document.getElementById('calc-cash');
                if (cEl) cEl.value = initialCash;
            }
            if (initialDown !== undefined && initialDown !== null && initialDown !== '') {
                const dEl = document.getElementById('calc-down');
                if (dEl) dEl.value = initialDown;
            }
            if (initialMonths !== undefined && initialMonths !== null && initialMonths !== '') {
                const mEl = document.getElementById('calc-months');
                if (mEl) mEl.value = initialMonths;
            }
            if (initialRate !== undefined && initialRate !== null && initialRate !== '') {
                const rEl = document.getElementById('calc-rate');
                if (rEl) rEl.value = initialRate;
            }

            this.calc();
            const modal = document.getElementById('installment-calculator-modal');
            if (modal) modal.classList.remove('hidden');
        },

        closeModal: function() {
            const modal = document.getElementById('installment-calculator-modal');
            if (modal) modal.classList.add('hidden');
        },

        money: function(n) {
            return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n) + ' جنيه';
        },

        calc: function() {
            const cashInput = document.getElementById('calc-cash');
            const downInput = document.getElementById('calc-down');
            const rateInput = document.getElementById('calc-rate');
            const monthsInput = document.getElementById('calc-months');

            if (!cashInput || !downInput || !rateInput || !monthsInput) return null;

            let cash = Math.max(0, +cashInput.value || 0);
            let down = Math.max(0, +downInput.value || 0);
            let rate = Math.max(0, +rateInput.value || 0);
            let months = Math.max(1, Math.floor(+monthsInput.value || 1));

            down = Math.min(down, cash);
            let remaining = cash - down;
            let increase = remaining * rate / 100;
            let total = remaining + increase;
            let grandTotal = down + total;
            let monthly = total / months;

            const remEl = document.getElementById('calc-remaining');
            const incEl = document.getElementById('calc-increase');
            const totEl = document.getElementById('calc-total');
            const grandTotEl = document.getElementById('calc-grand-total');
            const mOutEl = document.getElementById('calc-monthsOut');
            const monEl = document.getElementById('calc-monthly');

            if (remEl) remEl.textContent = this.money(remaining);
            if (incEl) incEl.textContent = this.money(increase);
            if (totEl) totEl.textContent = this.money(total);
            if (grandTotEl) grandTotEl.textContent = this.money(grandTotal);
            if (mOutEl) mOutEl.textContent = months + ' شهر';
            if (monEl) monEl.textContent = this.money(monthly) + ' / شهر';

            return { cash, down, rate, months, remaining, increase, total, grandTotal, monthly };
        },

        clearAll: function() {
            ['calc-cash', 'calc-down', 'calc-rate', 'calc-months'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            this.calc();
        },

        copyResult: function() {
            const res = this.calc();
            const brandName = (typeof BRANDING !== 'undefined' && BRANDING.name) ? BRANDING.name : 'معرض جديد';
            const cash = document.getElementById('calc-cash') ? (document.getElementById('calc-cash').value || 0) : 0;
            const down = document.getElementById('calc-down') ? (document.getElementById('calc-down').value || 0) : 0;
            const rate = document.getElementById('calc-rate') ? (document.getElementById('calc-rate').value || 0) : 0;
            const rem = document.getElementById('calc-remaining') ? document.getElementById('calc-remaining').textContent : '';
            const inc = document.getElementById('calc-increase') ? document.getElementById('calc-increase').textContent : '';
            const tot = document.getElementById('calc-total') ? document.getElementById('calc-total').textContent : '';
            const grandTot = document.getElementById('calc-grand-total') ? document.getElementById('calc-grand-total').textContent : '';
            const mon = document.getElementById('calc-monthly') ? document.getElementById('calc-monthly').textContent : '';
            const monthsOut = document.getElementById('calc-monthsOut') ? document.getElementById('calc-monthsOut').textContent : '';

            const t = `حاسبة تقسيط ${brandName}\n` +
                      `─────────────────────\n` +
                      `السعر الكاش: ${cash} جنيه\n` +
                      `المقدم: ${down} جنيه\n` +
                      `نسبة التقسيط: ${rate}%\n` +
                      `المتبقي بعد المقدم: ${rem}\n` +
                      `قيمة الزيادة: ${inc}\n` +
                      `إجمالي المبلغ المقسط: ${tot}\n` +
                      `إجمالي السعر بالتقسيط (شامل المقدم): ${grandTot}\n` +
                      `عدد الأقساط: ${monthsOut}\n` +
                      `القسط الشهري: ${mon}\n` +
                      `─────────────────────\n` +
                      `المقدم أولًا — ثم تُحسب النسبة على المتبقي`;

            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(t).then(() => {
                    alert('تم نسخ تفاصيل حساب القسط بنجاح! 📋');
                }).catch(() => {
                    prompt('انسخ نتيجة الحساب:', t);
                });
            } else {
                prompt('انسخ نتيجة الحساب:', t);
            }
        },

        
        pageCalc: function() {
            const brandName = (typeof BRANDING !== 'undefined' && BRANDING.name) ? BRANDING.name : 'معرض جديد';
            const h1El = document.getElementById('calc-page-brand-header');
            const tEl = document.getElementById('calc-page-title');
            const noteEl = document.getElementById('page-calc-footer-note');
            if (h1El) h1El.innerHTML = `<i class="fa-solid fa-calculator text-orange" style="margin-left: 8px;"></i> حاسبة تقسيط ${brandName}`;
            if (tEl) tEl.textContent = `حاسبة تقسيط ${brandName}`;
            if (noteEl) noteEl.textContent = `${brandName} — حاسبة التقسيط`;

            const cashInput = document.getElementById('page-calc-cash');
            const downInput = document.getElementById('page-calc-down');
            const rateInput = document.getElementById('page-calc-rate');
            const monthsInput = document.getElementById('page-calc-months');

            if (!cashInput || !downInput || !rateInput || !monthsInput) return null;

            let cash = Math.max(0, +cashInput.value || 0);
            let down = Math.max(0, +downInput.value || 0);
            let rate = Math.max(0, +rateInput.value || 0);
            let months = Math.max(1, Math.floor(+monthsInput.value || 1));

            down = Math.min(down, cash);
            let remaining = cash - down;
            let increase = remaining * rate / 100;
            let total = remaining + increase;
            let grandTotal = down + total;
            let monthly = total / months;

            const remEl = document.getElementById('page-calc-remaining');
            const incEl = document.getElementById('page-calc-increase');
            const totEl = document.getElementById('page-calc-total');
            const grandTotEl = document.getElementById('page-calc-grand-total');
            const mOutEl = document.getElementById('page-calc-monthsOut');
            const monEl = document.getElementById('page-calc-monthly');

            if (remEl) remEl.textContent = this.money(remaining);
            if (incEl) incEl.textContent = this.money(increase);
            if (totEl) totEl.textContent = this.money(total);
            if (grandTotEl) grandTotEl.textContent = this.money(grandTotal);
            if (mOutEl) mOutEl.textContent = months + ' شهر';
            if (monEl) monEl.textContent = this.money(monthly) + ' / شهر';

            return { cash, down, rate, months, remaining, increase, total, grandTotal, monthly };
        },

        pageClearAll: function() {
            ['page-calc-cash', 'page-calc-down', 'page-calc-rate', 'page-calc-months'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            this.pageCalc();
        },

        pageCopyResult: function() {
            const res = this.pageCalc();
            const brandName = (typeof BRANDING !== 'undefined' && BRANDING.name) ? BRANDING.name : 'معرض جديد';
            const cash = document.getElementById('page-calc-cash') ? (document.getElementById('page-calc-cash').value || 0) : 0;
            const down = document.getElementById('page-calc-down') ? (document.getElementById('page-calc-down').value || 0) : 0;
            const rate = document.getElementById('page-calc-rate') ? (document.getElementById('page-calc-rate').value || 0) : 0;
            const rem = document.getElementById('page-calc-remaining') ? document.getElementById('page-calc-remaining').textContent : '';
            const inc = document.getElementById('page-calc-increase') ? document.getElementById('page-calc-increase').textContent : '';
            const tot = document.getElementById('page-calc-total') ? document.getElementById('page-calc-total').textContent : '';
            const grandTot = document.getElementById('page-calc-grand-total') ? document.getElementById('page-calc-grand-total').textContent : '';
            const mon = document.getElementById('page-calc-monthly') ? document.getElementById('page-calc-monthly').textContent : '';
            const monthsOut = document.getElementById('page-calc-monthsOut') ? document.getElementById('page-calc-monthsOut').textContent : '';

            const t = `حاسبة تقسيط ${brandName}\n` +
                      `─────────────────────\n` +
                      `السعر الكاش: ${cash} جنيه\n` +
                      `المقدم: ${down} جنيه\n` +
                      `نسبة التقسيط: ${rate}%\n` +
                      `المتبقي بعد المقدم: ${rem}\n` +
                      `قيمة الزيادة: ${inc}\n` +
                      `إجمالي المبلغ المقسط: ${tot}\n` +
                      `إجمالي السعر بالتقسيط (شامل المقدم): ${grandTot}\n` +
                      `عدد الأقساط: ${monthsOut}\n` +
                      `القسط الشهري: ${mon}\n` +
                      `─────────────────────\n` +
                      `المقدم أولًا — ثم تُحسب النسبة على المتبقي`;

            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(t).then(() => {
                    alert('تم نسخ تفاصيل حساب القسط بنجاح! 📋');
                }).catch(() => {
                    prompt('انسخ نتيجة الحساب:', t);
                });
            } else {
                prompt('انسخ نتيجة الحساب:', t);
            }
        },

        pageApplyToSale: function() {
            const res = this.pageCalc();
            if (!res) return;

            App.switchTab('sales');
            if (App.Sales && typeof App.Sales.switchSubTab === 'function') {
                App.Sales.switchSubTab('checkout');
            }

            if (App.Sales && typeof App.Sales.toggleSaleType === 'function') {
                App.Sales.toggleSaleType('installment');
            }
            document.querySelectorAll('input[name="sale_type"]').forEach(r => {
                if (r.value === 'installment') r.checked = true;
            });
            document.querySelectorAll('#sales-checkout-subpage .radio-pill-btn').forEach(btn => {
                btn.classList.remove('active');
                if (btn.innerHTML.includes('installment')) btn.classList.add('active');
            });

            const salePriceInput = document.getElementById('sale-price-input');
            const saleDownInput = document.getElementById('sale-downpayment');
            const saleRateInput = document.getElementById('sale-rate-input');
            const saleMonthsInput = document.getElementById('sale-months');

            if (salePriceInput) salePriceInput.value = res.cash;
            if (saleDownInput) saleDownInput.value = res.down;
            if (saleRateInput) saleRateInput.value = res.rate;
            if (saleMonthsInput) saleMonthsInput.value = res.months;

            if (App.Sales && typeof App.Sales.calculateInstallments === 'function') {
                App.Sales.calculateInstallments();
            }

            alert('تم تطبيق بيانات التقسيط في شاشة البيع بنجاح! 🛒');
        },

        applyToSale: function() {
            const res = this.calc();
            if (!res) return;

            // Switch to Sales page & checkout tab
            App.switchTab('sales');
            if (App.Sales && typeof App.Sales.switchSubTab === 'function') {
                App.Sales.switchSubTab('checkout');
            }

            // Select installment radio
            if (App.Sales && typeof App.Sales.toggleSaleType === 'function') {
                App.Sales.toggleSaleType('installment');
            }
            document.querySelectorAll('input[name="sale_type"]').forEach(r => {
                if (r.value === 'installment') r.checked = true;
            });
            document.querySelectorAll('#sales-checkout-subpage .radio-pill-btn').forEach(btn => {
                btn.classList.remove('active');
                if (btn.innerHTML.includes('installment')) btn.classList.add('active');
            });

            // Set inputs in Sales Checkout
            const salePriceInput = document.getElementById('sale-price-input');
            const saleDownInput = document.getElementById('sale-downpayment');
            const saleRateInput = document.getElementById('sale-rate-input');
            const saleMonthsInput = document.getElementById('sale-months');

            if (salePriceInput) salePriceInput.value = res.cash;
            if (saleDownInput) saleDownInput.value = res.down;
            if (saleRateInput) saleRateInput.value = res.rate;
            if (saleMonthsInput) saleMonthsInput.value = res.months;

            // Trigger sales recalculation
            if (App.Sales && typeof App.Sales.calculateInstallments === 'function') {
                App.Sales.calculateInstallments();
            }

            this.closeModal();
            alert('تم تطبيق بيانات التقسيط في شاشة البيع بنجاح! 🛒');
        }
    };
