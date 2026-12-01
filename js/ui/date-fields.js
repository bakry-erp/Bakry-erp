/* Unified Bakry ERP date controls: D/M/YYYY display, ISO business value. */
(function installBakryDateFields() {
    'use strict';
    const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
    const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
    const digitMap = value => String(value || '').replace(/[٠-٩۰-۹]/g, ch => {
        const a = arabicDigits.indexOf(ch);
        return String(a >= 0 ? a : persianDigits.indexOf(ch));
    });
    const pad2 = n => String(n).padStart(2, '0');
    const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
    const validParts = (day, month, year) =>
        Number.isInteger(day) && Number.isInteger(month) && Number.isInteger(year) &&
        year >= 1900 && year <= 2200 && month >= 1 && month <= 12 &&
        day >= 1 && day <= daysInMonth(year, month);

    function parseDate(rawValue) {
        const raw = digitMap(rawValue).trim();
        if (!raw) return '';
        let day, month, year;
        const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
        if (iso) {
            year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]);
        } else {
            const dmy = raw.match(/^(\d{1,2})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{4})$/);
            if (dmy) {
                day = Number(dmy[1]); month = Number(dmy[2]); year = Number(dmy[3]);
            } else {
                const digits = raw.replace(/\D/g, '');
                if (digits.length === 8) {
                    day = Number(digits.slice(0, 2)); month = Number(digits.slice(2, 4)); year = Number(digits.slice(4));
                } else if (digits.length === 6) {
                    day = Number(digits.slice(0, 1)); month = Number(digits.slice(1, 2)); year = Number(digits.slice(2));
                } else if (digits.length === 7) {
                    const d2 = Number(digits.slice(0, 2)), m1 = Number(digits.slice(2, 3));
                    const d1 = Number(digits.slice(0, 1)), m2 = Number(digits.slice(1, 3));
                    if (validParts(d2, m1, Number(digits.slice(3)))) {
                        day = d2; month = m1; year = Number(digits.slice(3));
                    } else if (validParts(d1, m2, Number(digits.slice(3)))) {
                        day = d1; month = m2; year = Number(digits.slice(3));
                    } else return '';
                } else return '';
            }
        }
        if (!validParts(day, month, year)) return '';
        return `${year}-${pad2(month)}-${pad2(day)}`;
    }

    const toDmy = value => {
        const iso = parseDate(value);
        const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) return '';
        return `${Number(match[3])}/${Number(match[2])}/${match[1]}`;
    };
    const formatDate = value => {
        if (value === null || value === undefined || value === '') return '-';
        const formatted = toDmy(value);
        return formatted || String(value);
    };

    function install(input) {
        if (!input || input.dataset.bakryDateReady === '1' || input.dataset.bakryDatePicker === '1') return;
        const initialValue = nativeValue.get.call(input) || '';
        const initialIso = parseDate(initialValue);
        input.type = 'text';
        input.classList.add('bakry-date-control');
        input.setAttribute('inputmode', 'numeric');
        input.setAttribute('maxlength', '10');
        input.setAttribute('placeholder', 'يوم/شهر/سنة');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('dir', 'ltr');
        input.setAttribute('lang', 'en-GB');
        input.setAttribute('pattern', '\\d{1,2}/\\d{1,2}/\\d{4}');
        input.dataset.bakryDateReady = '1';

        const wrapper = document.createElement('div');
        wrapper.className = 'bakry-date-field';
        input.parentNode.insertBefore(wrapper, input);
        wrapper.appendChild(input);

        const picker = document.createElement('input');
        picker.type = 'date';
        picker.dataset.bakryDatePicker = '1';
        picker.className = 'bakry-date-native-picker';
        picker.tabIndex = -1;
        picker.setAttribute('aria-hidden', 'true');
        picker.lang = 'en-GB';
        wrapper.appendChild(picker);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'bakry-date-picker-button';
        button.setAttribute('aria-label', 'اختيار التاريخ من التقويم');
        button.title = 'اختيار التاريخ من التقويم';
        button.innerHTML = '<i class="fa-regular fa-calendar"></i>';
        wrapper.appendChild(button);

        let isoValue = initialIso;
        let formatTimer = null;
        let suppressInput = false;
        const setDisplay = value => nativeValue.set.call(input, toDmy(value));
        const setIso = value => {
            isoValue = parseDate(value);
            setDisplay(isoValue);
            picker.value = isoValue;
            input.setCustomValidity(value && !isoValue ? 'التاريخ غير صحيح. استخدم يوم/شهر/سنة.' : '');
        };
        Object.defineProperty(input, 'value', {
            configurable: true,
            enumerable: false,
            get() { return isoValue; },
            set(value) { setIso(value); }
        });
        setIso(initialIso);

        const scheduleSingleDigitSlash = (display, segmentCount) => {
            clearTimeout(formatTimer);
            formatTimer = setTimeout(() => {
                if (nativeValue.get.call(input) !== display) return;
                const parts = display.split('/');
                if (segmentCount === 0 && parts.length === 1 && /^[1-9]$/.test(parts[0])) {
                    nativeValue.set.call(input, `${parts[0]}/`);
                } else if (segmentCount === 1 && parts.length === 2 && /^[1-9]$/.test(parts[1])) {
                    nativeValue.set.call(input, `${parts[0]}/${parts[1]}/`);
                }
            }, 550);
        };

        const normalizeTyped = rawInput => {
            let raw = digitMap(rawInput).replace(/[.-]/g, '/').replace(/[^0-9/]/g, '');
            if (!raw.includes('/')) {
                if (/^\d{8}$/.test(raw)) return `${raw.slice(0,2)}/${raw.slice(2,4)}/${raw.slice(4)}`;
                if (raw.length === 2) {
                    const firstTwo = Number(raw);
                    if (firstTwo >= 1 && firstTwo <= 31) return `${raw}/`;
                    const oneDay = Number(raw[0]), oneMonth = Number(raw[1]);
                    if (oneDay >= 1 && oneDay <= 9 && oneMonth >= 1 && oneMonth <= 9) return `${raw[0]}/${raw[1]}/`;
                }
                if (raw.length === 1) scheduleSingleDigitSlash(raw, 0);
                return raw;
            }
            const parts = raw.split('/');
            if (parts.length > 3) raw = `${parts[0]}/${parts[1]}/${parts.slice(2).join('')}`;
            const p = raw.split('/');
            let dayPart = (p[0] || '').slice(0, 2);
            let monthPart = (p[1] || '').slice(0, 2);
            let yearPart = (p[2] || '').replace(/\D/g, '').slice(0, 4);

            // A one-digit day followed immediately by a month digit (e.g. 5 then 3)
            // is recognized when the two-digit number cannot be a day (53).
            if (p.length === 1 && p[0].length === 2 && Number(p[0]) > 31) {
                return `${p[0][0]}/${p[0][1]}/`;
            }
            // After an auto-added day slash, a month like "2" followed immediately
            // by the first year digit makes "20"; month 20 is invalid, so split it.
            if (p.length === 2 && monthPart.length === 2 && Number(monthPart) > 12 &&
                Number(monthPart[0]) >= 1 && Number(monthPart[0]) <= 9) {
                yearPart = `${monthPart[1]}${yearPart}`.slice(0, 4);
                monthPart = monthPart[0];
            }
            if (p.length === 2 && monthPart.length === 1 && Number(monthPart) >= 2 && Number(monthPart) <= 9) {
                return `${dayPart}/${monthPart}/`;
            }
            if (p.length === 2 && monthPart.length === 1 && monthPart === '1') {
                scheduleSingleDigitSlash(`${dayPart}/1`, 1);
            }
            if (p.length === 1 && dayPart.length === 1 && Number(dayPart) >= 3 && Number(dayPart) <= 9) {
                return `${dayPart}/`;
            }
            if (p.length === 1 && dayPart.length === 1) scheduleSingleDigitSlash(dayPart, 0);
            if (p.length === 2 && monthPart.length === 2 && Number(monthPart) >= 1 && Number(monthPart) <= 12 && !yearPart) {
                return `${dayPart}/${monthPart}/`;
            }
            return `${dayPart}${p.length > 1 ? '/' : ''}${monthPart}${p.length > 2 || yearPart ? '/' : ''}${yearPart}`;
        };

        input.addEventListener('input', () => {
            if (suppressInput) return;
            clearTimeout(formatTimer);
            const before = nativeValue.get.call(input);
            const normalized = normalizeTyped(before);
            if (normalized !== before) {
                const pos = normalized.length;
                nativeValue.set.call(input, normalized);
                try { input.setSelectionRange(pos, pos); } catch (_) {}
            }
            const displayed = nativeValue.get.call(input);
            isoValue = parseDate(displayed);
            picker.value = isoValue;
            const complete = /\/\d{4}$/.test(displayed);
            input.setCustomValidity(displayed && complete && !isoValue ? 'التاريخ غير صحيح. راجع اليوم والشهر والسنة.' : '');
        });

        input.addEventListener('blur', () => {
            clearTimeout(formatTimer);
            const raw = nativeValue.get.call(input);
            if (/^\d$/.test(raw)) nativeValue.set.call(input, `${raw}/`);
            else if (/^\d{1,2}\/\d$/.test(raw)) nativeValue.set.call(input, `${raw}/`);
            const displayed = nativeValue.get.call(input);
            isoValue = parseDate(displayed);
            input.setCustomValidity(displayed && !isoValue ? 'أدخل تاريخًا صحيحًا بالتنسيق يوم/شهر/سنة.' : '');
        });

        button.addEventListener('click', () => {
            picker.value = isoValue || '';
            try {
                if (typeof picker.showPicker === 'function') picker.showPicker();
                else picker.click();
            } catch (_) { picker.click(); }
        });
        picker.addEventListener('change', () => {
            suppressInput = true;
            setIso(picker.value || '');
            suppressInput = false;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    function installAll(scope = document) {
        scope.querySelectorAll?.('input[type="date"]:not([data-bakry-date-picker])').forEach(install);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => installAll(), { once: true });
    else installAll();

    if (typeof MutationObserver === 'function' && document.documentElement) {
        const observer = new MutationObserver(records => {
            for (const record of records) {
                for (const node of record.addedNodes || []) {
                    if (node.nodeType === 1) {
                        if (node.matches?.('input[type="date"]:not([data-bakry-date-picker])')) install(node);
                        installAll(node);
                    }
                }
            }
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    window.BakryDateFields = { installAll, parseDate, toDmy, formatDate, isValid: value => Boolean(parseDate(value)) };
    window.formatBakryDate = formatDate;
})();
