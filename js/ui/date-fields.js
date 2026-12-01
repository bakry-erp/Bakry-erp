/* Bakry ERP date controls — D/M/YYYY display with timezone-safe ISO values. */
(function installBakryDateFields() {
  'use strict';
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const DIGITS = '٠١٢٣٤٥٦٧٨٩';
  const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';
  const normalizeDigits = value => String(value ?? '').replace(/[٠-٩۰-۹]/g, ch => {
    const a = DIGITS.indexOf(ch);
    return String(a >= 0 ? a : PERSIAN.indexOf(ch));
  });
  const pad2 = value => String(value).padStart(2, '0');
  const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
  const validParts = (day, month, year) => Number.isInteger(day) && Number.isInteger(month) && Number.isInteger(year) &&
    year >= 1900 && year <= 2200 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
  const isoFromParts = (day, month, year) => `${year}-${pad2(month)}-${pad2(day)}`;

  function parseDate(value) {
    const raw = normalizeDigits(value).trim();
    if (!raw) return '';
    let day, month, year;
    let match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
    if (match) {
      year = Number(match[1]); month = Number(match[2]); day = Number(match[3]);
    } else {
      match = raw.match(/^(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4})$/);
      if (match) {
        day = Number(match[1]); month = Number(match[2]); year = Number(match[3]);
      } else {
        const digits = raw.replace(/\D/g, '');
        const candidates = [];
        if (digits.length === 8) candidates.push([2, 2]);
        if (digits.length === 7) candidates.push([2, 1], [1, 2]);
        if (digits.length === 6) candidates.push([1, 1]);
        for (const [dayLength, monthLength] of candidates) {
          const d = Number(digits.slice(0, dayLength));
          const m = Number(digits.slice(dayLength, dayLength + monthLength));
          const y = Number(digits.slice(dayLength + monthLength));
          if (validParts(d, m, y)) return isoFromParts(d, m, y);
        }
        return '';
      }
    }
    return validParts(day, month, year) ? isoFromParts(day, month, year) : '';
  }

  function formatTyped(rawValue) {
    let raw = normalizeDigits(rawValue).replace(/[.\-]/g, '/').replace(/[^0-9/]/g, '');
    if (!raw) return '';
    if (raw.includes('/')) {
      const pieces = raw.split('/');
      const day = (pieces[0] || '').slice(0, 2);
      let month = (pieces[1] || '').slice(0, 2);
      let year = (pieces[2] || '').replace(/\D/g, '').slice(0, 4);
      const hasFirstSlash = pieces.length > 1;
      const hasSecondSlash = pieces.length > 2;
      if (!hasFirstSlash && day.length === 2) return `${day}/`;
      if (hasFirstSlash && !hasSecondSlash) {
        if (month.length === 1 && Number(month) >= 2 && Number(month) <= 9) return `${day}/${month}/`;
        if (month.length === 2 && Number(month) >= 10 && Number(month) <= 12) return `${day}/${month}/`;
        return `${day}/${month}`;
      }
      return `${day}/${month}/${year}`;
    }

    const digits = raw.replace(/\D/g, '');
    if (digits.length <= 1) return digits;
    if (digits.length === 2) {
      const two = Number(digits);
      return two >= 1 && two <= 31 ? `${digits}/` : `${digits[0]}/${digits[1]}/`;
    }

    // Once all 6–8 digits are present, parse only valid D/M/YYYY splits.
    // Prefer a two-digit day, matching the common 20/2/2026 input sequence.
    if (digits.length >= 6 && digits.length <= 8) {
      const candidates = digits.length === 8 ? [[2, 2]] : digits.length === 7 ? [[2, 1], [1, 2]] : [[1, 1]];
      for (const [dayLength, monthLength] of candidates) {
        const d = Number(digits.slice(0, dayLength));
        const m = Number(digits.slice(dayLength, dayLength + monthLength));
        const y = Number(digits.slice(dayLength + monthLength));
        if (validParts(d, m, y)) return `${d}/${m}/${y}`;
      }
    }

    const dayLength = Number(digits.slice(0, 2)) <= 31 ? 2 : 1;
    const day = digits.slice(0, dayLength);
    const rest = digits.slice(dayLength);
    if (!rest) return `${day}/`;
    const firstMonthDigit = Number(rest[0]);
    if (firstMonthDigit >= 2 && firstMonthDigit <= 9) {
      return `${day}/${rest[0]}/${rest.slice(1, 5)}`;
    }
    if (firstMonthDigit === 1 && rest.length >= 2) {
      const twoDigitMonth = Number(rest.slice(0, 2));
      const expectedTwoDigitMonthLength = dayLength + 2 + 4;
      if (twoDigitMonth >= 10 && twoDigitMonth <= 12 && digits.length >= expectedTwoDigitMonthLength) {
        return `${day}/${rest.slice(0, 2)}/${rest.slice(2, 6)}`;
      }
    }
    return `${day}/1/${rest.slice(1, 5)}`;
  }

  const toDmy = value => {
    const iso = parseDate(value);
    const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${Number(match[3])}/${Number(match[2])}/${match[1]}` : '';
  };
  const formatDate = value => {
    if (value === null || value === undefined || value === '') return '-';
    return toDmy(value) || String(value);
  };

  function install(input) {
    if (!input || input.dataset.bakryDateReady === '1' || input.dataset.bakryDatePicker === '1') return;
    const initial = nativeValue.get.call(input) || '';
    const initialIso = parseDate(initial);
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
    picker.type = 'date'; picker.dataset.bakryDatePicker = '1'; picker.className = 'bakry-date-native-picker';
    picker.tabIndex = -1; picker.setAttribute('aria-hidden', 'true'); picker.lang = 'en-GB'; wrapper.appendChild(picker);
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'bakry-date-picker-button';
    button.setAttribute('aria-label', 'اختيار التاريخ من التقويم'); button.title = 'اختيار التاريخ من التقويم';
    button.innerHTML = '<i class="fa-regular fa-calendar"></i>'; wrapper.appendChild(button);

    let isoValue = initialIso;
    let slashTimer = null;
    let suppressInput = false;
    const setDisplay = value => nativeValue.set.call(input, toDmy(value));
    const setIso = value => {
      isoValue = parseDate(value);
      setDisplay(isoValue);
      picker.value = isoValue;
      input.setCustomValidity(value && !isoValue ? 'التاريخ غير صحيح. استخدم يوم/شهر/سنة.' : '');
    };
    Object.defineProperty(input, 'value', {
      configurable: true, enumerable: false,
      get() { return isoValue; },
      set(value) { setIso(value); }
    });
    setIso(initialIso);

    const scheduleSlash = (display, replacement) => {
      clearTimeout(slashTimer);
      slashTimer = setTimeout(() => {
        if (nativeValue.get.call(input) !== display) return;
        nativeValue.set.call(input, replacement);
      }, 450);
    };

    input.addEventListener('input', () => {
      if (suppressInput) return;
      clearTimeout(slashTimer);
      const before = nativeValue.get.call(input);
      const normalized = formatTyped(before);
      if (normalized !== before) {
        const oldEnd = input.selectionStart === before.length;
        nativeValue.set.call(input, normalized);
        if (oldEnd) { try { input.setSelectionRange(normalized.length, normalized.length); } catch (_) {} }
      }
      let displayed = nativeValue.get.call(input);
      const digitCount = displayed.replace(/\D/g, '').length;
      if (!displayed.includes('/') && digitCount === 1 && /^[1-9]$/.test(displayed)) {
        scheduleSlash(displayed, `${displayed}/`);
      } else if (/^\d{1,2}\/1$/.test(displayed)) {
        scheduleSlash(displayed, `${displayed}/`);
      }
      // When the day is entered as one digit and the month starts immediately,
      // interpret the second digit as the month instead of accepting an invalid 2-digit day.
      displayed = nativeValue.get.call(input);
      isoValue = parseDate(displayed);
      picker.value = isoValue;
      const complete = /\/\d{4}$/.test(displayed);
      input.setCustomValidity(displayed && complete && !isoValue ? 'التاريخ غير صحيح. راجع اليوم والشهر والسنة.' : '');
    });

    input.addEventListener('blur', () => {
      clearTimeout(slashTimer);
      let raw = nativeValue.get.call(input);
      if (/^\d$/.test(raw)) raw = `${raw}/`;
      else if (/^\d{1,2}\/\d$/.test(raw)) raw = `${raw}/`;
      nativeValue.set.call(input, raw);
      isoValue = parseDate(raw);
      picker.value = isoValue;
      input.setCustomValidity(raw && !isoValue ? 'أدخل تاريخًا صحيحًا بالتنسيق يوم/شهر/سنة.' : '');
    });

    button.addEventListener('click', () => {
      picker.value = isoValue || '';
      try { if (typeof picker.showPicker === 'function') picker.showPicker(); else picker.click(); }
      catch (_) { picker.click(); }
    });
    picker.addEventListener('change', () => {
      suppressInput = true; setIso(picker.value || ''); suppressInput = false;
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
      for (const record of records) for (const node of record.addedNodes || []) {
        if (node.nodeType === 1) {
          if (node.matches?.('input[type="date"]:not([data-bakry-date-picker])')) install(node);
          installAll(node);
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  window.BakryDateFields = { installAll, parseDate, toDmy, formatDate, formatTyped, isValid: value => Boolean(parseDate(value)) };
  window.formatBakryDate = formatDate;
})();
