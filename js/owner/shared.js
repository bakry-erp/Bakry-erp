/* Shared state and small DOM helpers for the owner-only subscription console. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = { apiBase: '', token: '', tenants: [], codes: [], initialTenantStatus: null };
  const DURATION_LABELS = Object.freeze({ month_1:'شهر', month_2:'شهران', month_4:'4 أشهر', year_1:'سنة', lifetime:'مدى الحياة', trial_2days:'تجريبي — يومان' });
  const STATUS_LABELS = Object.freeze({ active:'نشط', suspended:'موقوف', expired:'منتهي', renewed:'مُجدد', unused:'غير مستخدم', activated:'تم التفعيل', cancelled:'ملغي', no_subscription:'بدون اشتراك', not_started:'لم يبدأ بعد' });
  const message = (target, text, kind='error') => {
    const el = $(target);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'message ' + (text ? kind : '');
  };
  const setAuthenticated = yes => {
    $('login-panel')?.classList.toggle('hidden', yes);
    $('dashboard-panel')?.classList.toggle('hidden', !yes);
    $('logout-btn')?.classList.toggle('hidden', !yes);
  };
  const formatDate = value => value ? new Date(value).toLocaleDateString('ar-EG', { year:'numeric', month:'short', day:'numeric' }) : 'بدون تاريخ انتهاء';
  const td = text => { const cell = document.createElement('td'); cell.textContent = String(text ?? ''); return cell; };
  const pill = status => {
    const el = document.createElement('span');
    el.className = 'pill ' + (status || '');
    el.textContent = STATUS_LABELS[status] || status || 'غير معروف';
    return el;
  };
  const button = (label, klass, handler) => {
    const el = document.createElement('button');
    el.type = 'button'; el.className = `btn ${klass}`; el.textContent = label;
    el.addEventListener('click', handler);
    return el;
  };
  window.BakryOwner = { $, state, DURATION_LABELS, STATUS_LABELS, message, setAuthenticated, formatDate, td, pill, button };
})();
