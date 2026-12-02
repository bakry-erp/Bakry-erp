/* Owner API client. Uses a dedicated owner token and ONLY the owner-login route. */
(() => {
  'use strict';
  const owner = window.BakryOwner;
  const API_TIMEOUT_MS = 65000;

  function getBase() {
    const configured = window.BakryApiConfig?.getOwnerApiBase?.();
    if (!configured) throw new Error('تعذر تحميل إعداد الاتصال الداخلي. حدّث الصفحة وحاول مرة أخرى.');
    owner.state.apiBase = window.BakryApiConfig.normalizeBase(configured);
    return owner.state.apiBase;
  }
  function apiUrl(path) {
    const root = getBase().replace(/\/+$/, '') + '/';
    return new URL(String(path || '').replace(/^\/+/, ''), root).toString();
  }
  async function fetchJson(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    try {
      const response = await fetch(apiUrl(path), {
        mode: 'cors', credentials: 'omit', cache: 'no-store', ...options,
        signal: controller.signal
      });
      const raw = await response.text().catch(() => '');
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch (_) { body = { error: 'non_json_response' }; }
      return { response, body };
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('لم يستجب Cloudflare Worker خلال 65 ثانية. تحقق من الاتصال ثم أعد المحاولة.');
      if (error instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(String(error?.message || ''))) {
        throw new Error('تعذر الاتصال بخادم Cloudflare Worker. تحقق من الإنترنت ثم أعد المحاولة.');
      }
      throw error;
    } finally { clearTimeout(timer); }
  }
  async function login(username, password) {
    // This route checks ADMIN_USERNAME / ADMIN_PASSWORD only. It never calls tenant-login.
    return fetchJson('/api/owner/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username, password })
    });
  }
  async function request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (owner.state.token) headers.Authorization = `Bearer ${owner.state.token}`;
    const { response, body } = await fetchJson(path, { ...options, headers });
    if (!response.ok) {
      const errors = {
        owner_unauthorized: 'انتهت جلسة مالك النظام؛ سجّل الدخول مرة أخرى.',
        invalid_credentials: 'اسم المستخدم أو كلمة مرور مالك النظام غير صحيحين.',
        subscription_schema_not_migrated: 'مخطط الاشتراكات لم يُجهز على قاعدة Neon.',
        forbidden: 'هذه الجلسة ليست جلسة مالك النظام.',
        invalid_duration: 'مدة الاشتراك غير صحيحة.',
        month_mode_required: 'اختر طريقة حساب الشهر.',
        user_limit_decision_required: 'حدد عدد المستخدمين أو اختر غير محدود.',
        tenant_not_found: 'المنشأة غير موجودة.',
        tenant_slug_already_exists: 'كود المنشأة مستخدم بالفعل.',
        tenant_name_already_exists: 'اسم المنشأة مستخدم بالفعل. اختر اسمًا مختلفًا أو راجع سجل المنشآت دون حذف بيانات.',
        tenant_delete_code_mismatch: 'كود المنشأة غير مطابق.',
        tenant_delete_admin_mismatch: 'اسم المستخدم لا يطابق مديرًا مسجلًا لهذه المنشأة.',
        tenant_delete_confirmation_required: 'بيانات تأكيد الحذف غير مكتملة.',
        r2_binding_unavailable: 'حاوية R2 غير مربوطة بالخادم؛ لم يتم حذف المنشأة.',
        r2_cleanup_failed: 'فشل حذف نسخ المنشأة من R2؛ تم الاحتفاظ ببيانات Neon.',
        r2_cleanup_too_many_objects: 'عدد النسخ كبير جدًا لتنظيفه في طلب واحد؛ لم يتم حذف بيانات Neon.',
        tenant_delete_neon_commit_failed_after_r2: 'لم يكتمل حذف Neon بعد حذف نسخ R2؛ راجع التقرير قبل إعادة المحاولة.',
        tenant_delete_dependency_conflict: 'توجد علاقة مرتبطة منعت الحذف الكامل؛ تم الاحتفاظ بالمنشأة.',
        r2_cleanup_page_limit: 'تجاوز تنظيف R2 حد الصفحات الآمن؛ لم يتم حذف Neon.',
        r2_cleanup_cursor_invalid: 'تعذر إكمال قراءة R2؛ لم يتم حذف Neon.',
        invalid_tenant_slug: 'كود المنشأة غير صالح.',
        invalid_tenant_name: 'اسم المنشأة غير صالح.',
        subscription_missing: 'لا يوجد اشتراك لهذه المنشأة.',
        invalid_admin_username: 'اسم المستخدم الإداري يجب أن يكون من 3 إلى 64 حرفًا إنجليزيًا أو رقمًا أو . _ -.',
        invalid_admin_password: 'كلمة مرور مدير المنشأة يجب أن تكون من 10 إلى 256 حرفًا.',
        initial_provisioning_confirmation_required: 'أكد مربع الموافقة قبل إنشاء أول منشأة.',
        initial_provisioning_not_available: 'قاعدة Neon لم تعد فارغة؛ أوقفنا الإنشاء حمايةً للبيانات الموجودة.'
      };
      const error = new Error(errors[body.error] || body.error || `فشل الطلب (HTTP ${response.status}).`);
      error.status = response.status;
      error.code = body.error || '';
      throw error;
    }
    return body;
  }
  window.BakryOwnerApi = Object.freeze({ getBase, login, request });
})();
