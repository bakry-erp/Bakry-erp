/* Tenant and subscription management for the system owner. */
(() => {
  'use strict';
  const owner = window.BakryOwner;
  const api = window.BakryOwnerApi;

  function renderTenants(items) {
    owner.state.tenants = items || [];
    owner.$('tenant-count').textContent = String(owner.state.tenants.length);
    const body = owner.$('tenants-body');
    body.replaceChildren();
    const nameKey = value => String(value || '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
    const nameCounts = new Map();
    for (const tenant of owner.state.tenants) nameCounts.set(nameKey(tenant.display_name), (nameCounts.get(nameKey(tenant.display_name)) || 0) + 1);
    if (!owner.state.tenants.length) {
      const row = document.createElement('tr'); const cell = owner.td('لا توجد منشآت حتى الآن.');
      cell.colSpan = 6; cell.className = 'empty'; row.append(cell); body.append(row); return;
    }
    for (const tenant of owner.state.tenants) {
      const row = document.createElement('tr');
      const nameCell = owner.td(tenant.display_name);
      if ((nameCounts.get(nameKey(tenant.display_name)) || 0) > 1) {
        const duplicate = document.createElement('small');
        duplicate.className = 'tenant-status-details';
        duplicate.textContent = 'اسم مكرر في سجلات قديمة؛ احذف المنشآت الزائدة قبل إعادة استخدام الاسم.';
        nameCell.append(duplicate);
      }
      row.append(nameCell);
      const slugCell = owner.td(tenant.slug || '');
      if (tenant.id) {
        const idLine = document.createElement('small');
        idLine.className = 'tenant-id-small'; idLine.textContent = tenant.id;
        idLine.title = 'معرّف المنشأة المطلوب لربط النسخة الاحتياطية';
        slugCell.append(idLine);
      }
      row.append(slugCell);
      const status = owner.td('');
      status.append(owner.pill(tenant.effective_status || tenant.status || 'no_subscription'));
      const stateDetails = document.createElement('small');
      stateDetails.className = 'tenant-status-details';
      const tenantLabel = owner.STATUS_LABELS[tenant.status] || tenant.status || 'غير معروف';
      const subscriptionLabel = owner.STATUS_LABELS[tenant.subscription_status] || tenant.subscription_status || 'بدون اشتراك';
      stateDetails.textContent = `المنشأة: ${tenantLabel} — الاشتراك: ${subscriptionLabel}`;
      status.append(stateDetails);
      row.append(status);
      const subscription = tenant.duration_code
        ? `${owner.DURATION_LABELS[tenant.duration_code] || tenant.duration_code} — ${tenant.ends_at ? owner.formatDate(tenant.ends_at) : 'مدى الحياة'}`
        : 'لا يوجد اشتراك';
      row.append(owner.td(subscription));
      const limit = tenant.user_limit_unlimited ? 'غير محدود' : String(tenant.user_limit ?? '—');
      row.append(owner.td(`${tenant.active_users || 0} / ${limit}`));
      const actions = owner.td(''); actions.className = 'row-actions';
      actions.append(owner.button('تعديل الاسم والكود', 'btn-secondary', () => editTenantIdentity(tenant)));
      actions.append(owner.button('تمديد', 'btn-secondary', () => extendTenant(tenant)));
      actions.append(owner.button('حد المستخدمين', 'btn-secondary', () => changeLimit(tenant)));
      if (tenant.status === 'active') actions.append(owner.button('إيقاف', 'btn-danger', () => suspendTenant(tenant)));
      actions.append(owner.button('حذف نهائي', 'btn-danger', () => deleteTenant(tenant)));
      row.append(actions); body.append(row);
    }
  }

  function renderCodes(items) {
    owner.state.codes = items || [];
    owner.$('code-count').textContent = String(owner.state.codes.length);
    const body = owner.$('codes-body'); body.replaceChildren();
    if (!owner.state.codes.length) {
      const row = document.createElement('tr'); const cell = owner.td('لا توجد أكواد مسجلة.');
      cell.colSpan = 6; cell.className = 'empty'; row.append(cell); body.append(row); return;
    }
    for (const code of owner.state.codes) {
      const row = document.createElement('tr');
      row.append(
        owner.td(`•••• ${code.code_hint || '????'}`),
        owner.td(owner.DURATION_LABELS[code.duration_code] || code.duration_code),
        owner.td(code.user_limit_unlimited ? 'غير محدود' : String(code.user_limit ?? '—'))
      );
      const status = owner.td(''); status.append(owner.pill(code.status));
      row.append(status, owner.td(owner.formatDate(code.created_at)));
      const action = owner.td('');
      if (code.status === 'unused') action.append(owner.button('إلغاء الكود', 'btn-danger', () => cancelCode(code)));
      else action.textContent = '—';
      row.append(action); body.append(row);
    }
  }

  async function refresh() {
    owner.message('global-message', '');
    const refreshButton = owner.$('refresh-btn');
    if (refreshButton) refreshButton.disabled = true;
    try {
      const results = await Promise.allSettled([
        api.request('/api/owner/tenants'),
        api.request('/api/owner/activation-codes')
      ]);
      if (results[0].status === 'rejected') throw results[0].reason;
      if (results[1].status === 'rejected') throw results[1].reason;
      renderTenants(results[0].value.items);
      renderCodes(results[1].value.items);
    } catch (error) {
      owner.message('global-message', error.message);
      if (error.status === 401 || /انتهت|غير صحيحة/.test(error.message)) window.BakryOwnerAuth.logout();
    } finally {
      if (refreshButton) refreshButton.disabled = false;
    }
  }

  function getUserLimit() {
    const mode = owner.$('code-user-limit-mode').value;
    if (mode === 'unlimited') return 'unlimited';
    if (mode === 'custom') {
      const n = Number(owner.$('code-user-limit-custom').value);
      if (!Number.isInteger(n) || n < 1) throw new Error('أدخل حدًا صحيحًا أكبر من صفر.');
      return n;
    }
    return Number(mode);
  }

  async function createCode(event) {
    event.preventDefault();
    const button = document.querySelector('#code-form button[type="submit"]');
    if (button) button.disabled = true;
    owner.message('global-message', ''); owner.$('new-code-card').classList.add('hidden');
    try {
      const duration = owner.$('code-duration').value;
      const body = { duration, userLimit: getUserLimit() };
      if (duration.startsWith('month_')) body.monthMode = owner.$('code-month-mode').value;
      const result = await api.request('/api/owner/activation-codes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      owner.$('new-code-value').textContent = result.code;
      owner.$('new-code-card').classList.remove('hidden');
      owner.message('global-message', 'تم إنشاء كود التفعيل. انسخه الآن؛ لن يظهر كاملًا مرة أخرى.', 'success');
      await refresh();
    } catch (error) { owner.message('global-message', error.message); }
    finally { if (button) button.disabled = false; }
  }

  async function createTenant(event) {
    event.preventDefault();
    const form = owner.$('tenant-form');
    const button = owner.$('tenant-create-submit');
    if (button) button.disabled = true;
    owner.message('global-message', '');
    const duration = owner.$('tenant-duration').value;
    const limitValue = owner.$('tenant-user-limit').value;
    const body = {
      displayName: owner.$('tenant-name').value.trim(),
      slug: owner.$('tenant-slug').value.trim().toLowerCase(),
      username: owner.$('tenant-admin-username').value.trim(),
      password: owner.$('tenant-admin-password').value,
      duration,
      userLimit: limitValue === 'unlimited' ? 'unlimited' : Number(limitValue)
    };
    if (duration.startsWith('month_')) body.monthMode = owner.$('tenant-month-mode').value;
    try {
      const result = await api.request('/api/owner/tenants', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      owner.$('tenant-admin-password').value = '';
      owner.$('tenant-name').value = '';
      owner.$('tenant-slug').value = '';
      const durationLabel = owner.DURATION_LABELS[result.subscription.duration_code] || result.subscription.duration_code;
      const expiry = result.subscription.ends_at ? ` — ينتهي ${owner.formatDate(result.subscription.ends_at)}` : ' — بدون تاريخ انتهاء';
      owner.message('global-message', `تم إنشاء المنشأة «${result.tenant.display_name}» بنجاح، وحساب المدير ${result.user.username}، واشتراك ${durationLabel}${expiry}.`, 'success');
      await refresh();
    } catch (error) {
      const messages = {
        invalid_admin_username: 'اسم مستخدم المدير يجب أن يكون من 3 إلى 64 حرفًا إنجليزيًا أو رقمًا أو . _ -.',
        invalid_admin_password: 'كلمة مرور المدير يجب ألا تقل عن 10 أحرف.',
        tenant_slug_already_exists: 'كود المنشأة مستخدم بالفعل. اختر كودًا آخر.',
        tenant_name_already_exists: 'اسم المنشأة مستخدم بالفعل. اختر اسماً مختلفاً.',
        invalid_duration: 'مدة الاشتراك غير صحيحة.',
        month_mode_required: 'اختر طريقة حساب الشهر.',
        user_limit_decision_required: 'حدد عدد المستخدمين أو اختر غير محدود.'
      };
      owner.message('global-message', messages[error.code] || error.message || 'تعذر إنشاء المنشأة. لم يتم إنشاء حساب جزئي.');
    } finally { if (button) button.disabled = false; }
  }

  async function cancelCode(code) {
    if (!confirm('هل تريد إلغاء كود التفعيل غير المستخدم؟')) return;
    try {
      await api.request(`/api/owner/activation-codes/${encodeURIComponent(code.id)}/cancel`, { method: 'POST' });
      owner.message('global-message', 'تم إلغاء الكود.', 'success'); await refresh();
    } catch (error) { owner.message('global-message', error.message); }
  }

  async function editTenantIdentity(tenant) {
    const displayName = prompt('اكتب اسم المنشأة الظاهر في النظام:', tenant.display_name || '');
    if (displayName === null) return;
    const slug = prompt('اكتب كود منشأة سهلًا (حروف إنجليزية صغيرة وأرقام وشرطة فقط):', tenant.slug || '');
    if (slug === null) return;
    const normalizedSlug = slug.trim().toLowerCase();
    if (displayName.trim().length < 2 || displayName.trim().length > 120) { owner.message('global-message', 'اسم المنشأة يجب أن يكون من حرفين إلى 120 حرفًا.'); return; }
    if (!/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(normalizedSlug)) { owner.message('global-message', 'كود المنشأة يجب أن يبدأ وينتهي بحرف أو رقم، ويتكون من 3 إلى 48 حرفًا أو رقمًا مع شرطات داخلية.'); return; }
    if (!confirm(`تأكيد تعديل بيانات المنشأة؟\nالاسم: ${displayName.trim()}\nالكود الجديد: ${normalizedSlug}\nسيستخدم الكود الجديد عند تسجيل الدخول القادم.`)) return;
    try {
      const result = await api.request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}/identity`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: displayName.trim(), slug: normalizedSlug })
      });
      owner.message('global-message', result.note || 'تم تحديث اسم وكود المنشأة بنجاح.', 'success'); await refresh();
    } catch (error) {
      const errors = { tenant_slug_already_exists: 'هذا الكود مستخدم لمنشأة أخرى. اختر كودًا مختلفًا.', tenant_name_already_exists: 'اسم المنشأة مستخدم بالفعل لمنشأة أخرى. اختر اسمًا مختلفًا أو راجع سجل المنشآت دون حذف بيانات.', invalid_tenant_slug: 'صيغة كود المنشأة غير صحيحة.', invalid_tenant_name: 'اسم المنشأة غير صحيح.' };
      owner.message('global-message', errors[error.code] || error.message);
    }
  }

  async function suspendTenant(tenant) {
    if (!confirm(`سيتم إيقاف دخول منشأة «${tenant.display_name}». هل تتابع؟`)) return;
    try { await api.request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}/suspend`, { method: 'POST' }); owner.message('global-message', 'تم إيقاف المنشأة.', 'success'); await refresh(); }
    catch (error) { owner.message('global-message', error.message); }
  }

  async function deleteTenant(tenant) {
    const first = confirm(`تحذير: حذف نهائي للمنشأة «${tenant.display_name}» (${tenant.slug}).\nسيتم حذف مستخدميها واشتراكاتها وسجلات Neon وجميع نسخ R2 التابعة لمعرّفها. لا يمكن التراجع.\n\nهل تريد المتابعة؟`);
    if (!first) return;
    const code = prompt('للتأكد، أدخل كود المنشأة كما يظهر تمامًا:', tenant.slug);
    if (code === null) return;
    if (code.trim().toLowerCase() !== String(tenant.slug).toLowerCase()) { owner.message('global-message', 'كود المنشأة غير مطابق؛ لم يتم حذف أي شيء.'); return; }
    const adminUsername = prompt('أدخل اسم مستخدم مدير هذه المنشأة للتأكيد:');
    if (adminUsername === null) return;
    if (!adminUsername.trim()) { owner.message('global-message', 'اسم مستخدم المدير مطلوب؛ لم يتم حذف أي شيء.'); return; }
    const finalWord = prompt('هذه العملية نهائية. اكتب DELETE بالإنجليزية لتأكيد الحذف:');
    if (finalWord !== 'DELETE') { owner.message('global-message', 'لم يتم تأكيد الحذف؛ لم يتم تغيير البيانات.'); return; }
    try {
      const result = await api.request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantCode: code.trim(), adminUsername: adminUsername.trim(), confirmation: finalWord })
      });
      await refresh();
      owner.message('global-message', `تم حذف المنشأة نهائيًا. سجلات Neon المحذوفة: ${Object.values(result.neon || {}).reduce((a,b)=>a+Number(b||0),0)}، ونسخ R2 المحذوفة: ${Number(result.r2?.deleted_objects||0)}.`, 'success');
    } catch (error) {
      const messages = {
        tenant_delete_confirmation_required: 'لم تكتمل بيانات تأكيد الحذف.',
        tenant_delete_code_mismatch: 'كود المنشأة غير مطابق.',
        tenant_delete_admin_mismatch: 'اسم المستخدم لا يطابق مديرًا مسجلًا لهذه المنشأة.',
        r2_binding_unavailable: 'لم يتم الحذف: حاوية R2 غير مربوطة بالخادم. اربط BAKRY_BACKUPS ثم أعد المحاولة.',
        r2_cleanup_page_limit: 'قائمة نسخ R2 تجاوزت حد الصفحات الآمن؛ لم تُحذف بيانات Neon.',
        r2_cleanup_cursor_invalid: 'تعذر متابعة قراءة قائمة نسخ R2؛ لم تُحذف بيانات Neon.',
        r2_cleanup_failed: `تعذر إكمال حذف نسخ R2. بيانات المنشأة في Neon ما زالت موجودة. نسخ R2 التي حُذفت قبل الخطأ: ${Number(error.r2_deleted_before_failure||0)}. راجع Worker ثم أعد المحاولة.`,
        r2_cleanup_too_many_objects: 'عدد النسخ السحابية كبير جدًا لإزالته في طلب واحد؛ لم تُحذف بيانات Neon. يلزم تنظيف مرحلي.',
        tenant_delete_neon_commit_failed_after_r2: `تعذر اعتماد حذف Neon بعد حذف نسخ R2. بيانات المنشأة في Neon ما زالت موجودة، لكن نسخ R2 المحذوفة: ${Number(error.r2_deleted_before_failure||0)}. لا تكرر العملية قبل مراجعة التقرير.`,
        tenant_delete_dependency_conflict: `تعذر حذف بعض علاقات Neon؛ المنشأة وبياناتها ما زالت موجودة. عدد نسخ R2 التي حُذفت قبل توقف العملية: ${Number(error.r2_deleted_before_failure||0)}.`
      };
      owner.message('global-message', messages[error.code] || error.message);
    }
  }

  async function changeLimit(tenant) {
    const initial = tenant.user_limit_unlimited ? 'unlimited' : String(tenant.user_limit || 5);
    const input = prompt('أدخل عدد المستخدمين المسموح به، أو اكتب unlimited:', initial);
    if (input === null) return;
    const limit = input.trim() === 'unlimited' ? 'unlimited' : Number(input);
    if (!(limit === 'unlimited' || Number.isInteger(limit) && limit >= 1)) { owner.message('global-message', 'أدخل رقمًا موجبًا صحيحًا أو unlimited.'); return; }
    try {
      await api.request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}/user-limit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userLimit: limit }) });
      owner.message('global-message', 'تم تحديث حد المستخدمين.', 'success'); await refresh();
    } catch (error) { owner.message('global-message', error.message); }
  }

  async function extendTenant(tenant) {
    const duration = prompt('اختر مدة التمديد بكتابة واحدة من: month_1 أو month_2 أو month_4 أو year_1 أو lifetime', 'year_1');
    if (!duration) return;
    if (!Object.prototype.hasOwnProperty.call(owner.DURATION_LABELS, duration)) { owner.message('global-message', 'قيمة مدة غير صحيحة.'); return; }
    const body = { duration };
    if (duration.startsWith('month_')) {
      const mode = prompt('طريقة حساب الشهر: calendar أو 30_days', 'calendar');
      if (!['calendar', '30_days'].includes(mode)) return;
      body.monthMode = mode;
    }
    try {
      await api.request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}/extend`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      owner.message('global-message', 'تم تمديد الاشتراك وإعادة تفعيل المنشأة.', 'success'); await refresh();
    } catch (error) { owner.message('global-message', error.message); }
  }

  function updateCodeForm() {
    const duration = owner.$('code-duration').value;
    owner.$('code-month-mode-wrap').classList.toggle('hidden', !duration.startsWith('month_'));
    const custom = owner.$('code-user-limit-mode').value === 'custom';
    owner.$('code-user-limit-custom-wrap').classList.toggle('hidden', !custom);
  }

  window.BakryOwnerSubscriptions = Object.freeze({ refresh, createCode, createTenant, renderTenants, renderCodes, updateCodeForm });
})();
