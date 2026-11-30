/* Date controls use a visible DD/MM/YYYY text field while exposing ISO values
   through .value to the existing business logic and database. */
(function installBakryDateFields() {
    const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
    const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
    const digitMap = value => String(value || '').replace(/[٠-٩۰-۹]/g, ch => {
        const a = arabicDigits.indexOf(ch);
        return String(a >= 0 ? a : persianDigits.indexOf(ch));
    });
    const pad2 = n => String(n).padStart(2, '0');
    const parseDate = rawValue => {
        const raw = digitMap(rawValue).trim();
        if (!raw) return '';
        let day, month, year;
        const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (iso) { year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]); }
        else {
            const dmy = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
            if (dmy) { day = Number(dmy[1]); month = Number(dmy[2]); year = Number(dmy[3]); }
            else {
                const digits = raw.replace(/\D/g, '');
                if (digits.length !== 8) return '';
                day = Number(digits.slice(0, 2)); month = Number(digits.slice(2, 4)); year = Number(digits.slice(4));
            }
        }
        if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return '';
        const check = new Date(year, month - 1, day);
        if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) return '';
        return `${year}-${pad2(month)}-${pad2(day)}`;
    };
    const toDmy = iso => {
        const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
    };

    function install(input) {
        if (!input || input.dataset.bakryDateReady === '1') return;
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
        const setDisplay = value => nativeValue.set.call(input, toDmy(value));
        Object.defineProperty(input, 'value', {
            configurable: true,
            enumerable: false,
            get() { return isoValue; },
            set(value) {
                isoValue = parseDate(value);
                setDisplay(isoValue);
                input.setCustomValidity(value && !isoValue ? 'أدخل التاريخ بالترتيب يوم/شهر/سنة.' : '');
                picker.value = isoValue;
            }
        });
        input.value = initialIso;

        input.addEventListener('input', () => {
            const raw = nativeValue.get.call(input);
            const western = digitMap(raw);
            if (/^\d+$/.test(western) && western.length > 2) {
                const digits = western.slice(0, 8);
                const formatted = digits.length <= 4
                    ? `${digits.slice(0, 2)}/${digits.slice(2)}`
                    : `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
                if (formatted !== raw) nativeValue.set.call(input, formatted);
            } else if (western !== raw) {
                nativeValue.set.call(input, western);
            }
            const displayed = nativeValue.get.call(input);
            isoValue = parseDate(displayed);
            input.setCustomValidity(displayed && !isoValue ? 'أدخل التاريخ بالترتيب يوم/شهر/سنة.' : '');
            picker.value = isoValue;
        });

        button.addEventListener('click', () => {
            picker.value = isoValue || '';
            try {
                if (typeof picker.showPicker === 'function') picker.showPicker();
                else picker.click();
            } catch (error) { picker.click(); }
        });
        picker.addEventListener('change', () => {
            isoValue = picker.value || '';
            setDisplay(isoValue);
            input.setCustomValidity('');
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    function installAll() {
        document.querySelectorAll('input[type="date"]').forEach(install);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installAll, { once: true });
    else installAll();
    window.BakryDateFields = { installAll, parseDate, toDmy };
})();
