/* First-tenant provisioning UI. It runs only inside the authenticated owner console. */
(() => {
  'use strict';
  const owner = window.BakryOwner;
  function renderStatus(status) {
    owner.state.initialTenantStatus = status || null;
    const panel = owner.$('initial-tenant-panel');
    if (!panel) return;
    const counts = status?.counts || {};
    const hasTenants = Number(counts.tenants || 0) > 0;
    const available = Boolean(status?.can_create_initial_tenant) && !hasTenants;
    panel.classList.toggle('hidden', !available);
    const notice = owner.$('initial-tenant-notice');
    if (notice) {
      // A populated Neon database is the normal state after provisioning, not a dashboard error.
      const text = hasTenants ? '' : available ? '' : status?.reason === 'database_already_initialized'
        ? 'توجد سجلات قديمة غير مرتبطة بمنشأة أو أن قاعدة Neon لم تُجهز لأول مرة. لم نحذف أي بيانات؛ راجع السجلات قبل التهيئة.'
        : 'تعذر فحص جاهزية التهيئة. تأكد من نشر إصدار Backend المتوافق ثم حدّث البيانات.';
      notice.textContent = text;
      notice.className = 'message' + (text ? ' error' : '');
      notice.classList.toggle('hidden', !text);
    }
    const statusEl = owner.$('initial-tenant-status');
    if (statusEl) statusEl.textContent = available
      ? 'تم التحقق: قاعدة Neon فارغة وجاهزة لإنشاء أول منشأة.'
      : 'تهيئة أول منشأة متاحة فقط عندما تكون قاعدة Neon خالية من المنشآت والسجلات غير المنسوبة.';
    const resultPanel = owner.$('initial-tenant-result-panel');
    if (resultPanel) resultPanel.classList.add('hidden');
    const button = owner.$('initial-tenant-submit');
    if (button) button.disabled = !available;
  }

  async function provision(event) {
    event.preventDefault();
    if (!owner.state.initialTenantStatus?.can_create_initial_tenant) {
      owner.message('global-message', 'تهيئة أول منشأة غير متاحة؛ حدّث الحالة أولًا.');
      return;
    }
    const button = owner.$('initial-tenant-submit');
    if (button) button.disabled = true;
    owner.message('global-message', '');
    const duration = owner.$('initial-tenant-duration').value;
    const userLimitValue = owner.$('initial-user-limit').value;
    const body = {
      displayName: owner.$('initial-tenant-name').value.trim(),
      slug: owner.$('initial-tenant-slug').value.trim().toLowerCase(),
      username: owner.$('initial-admin-username').value.trim(),
      password: owner.$('initial-admin-password').value,
      duration,
      userLimit: userLimitValue === 'unlimited' ? 'unlimited' : Number(userLimitValue),
      confirmInitialProvisioning: owner.$('initial-tenant-confirm').checked
    };
    if (duration.startsWith('month_')) body.monthMode = owner.$('initial-month-mode').value;
    try {
      const result = await window.BakryOwnerApi.request('/api/owner/tenants/initial', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      owner.$('initial-admin-password').value = '';
      owner.$('initial-tenant-confirm').checked = false;
      owner.message('global-message', `تم إنشاء منشأة ${result.tenant.display_name} والمستخدم الإداري ${result.user.username} والاشتراك بنجاح. لم يتم استيراد بيانات JSON بعد.`, 'success');
      await window.BakryOwnerSubscriptions.refresh();
    } catch (error) {
      owner.message('global-message', error.message || 'تعذر إنشاء المنشأة. لم يتم استيراد أي بيانات.');
      if (error.status === 409) await window.BakryOwnerSubscriptions.refresh();
    } finally {
      if (button) button.disabled = !owner.state.initialTenantStatus?.can_create_initial_tenant;
    }
  }

  window.BakryOwnerProvisioning = Object.freeze({ renderStatus, provision });
})();
