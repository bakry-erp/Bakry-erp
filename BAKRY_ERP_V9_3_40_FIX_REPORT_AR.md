# Bakry ERP V9.3.40 — تشخيص مرحلة فشل تسجيل الدخول السحابي

## أساس العمل
تم استخدام `Bakry_ERP_V9_3_39_Complete_Project.zip` كما هو مرفوع في المحادثة، دون استبداله بملفات من نسخة أقدم. التحديث الحالي تشخيصي محدود؛ لا يتضمن ترحيل قاعدة بيانات أو تعديل بيانات Neon أو R2 أو نشرًا على Cloudflare/GitHub.

## ما تم تنفيذه
- إضافة وحدة مستقلة `independent-api-repository/auth-diagnostics.js` لتصفية بيانات تشخيص فشل تسجيل الدخول.
- عند فشل مسار `/api/auth/tenant-login`، يرفق API مرحلة الفشل من قائمة محددة مسبقًا، مثل `ensure_auth_schema` أو `lookup_tenant_user` أو `register_device` أو `create_refresh_session`.
- إرفاق SQLSTATE/رمز خطأ تقني آمن فقط عندما يطابق نمطًا محدودًا؛ لا يُعاد نص الخطأ الخام أو SQL أو بيانات الاتصال.
- تضمين حقلي `failure_stage` و`diagnostic_code` في استجابة الخطأ فقط لمسار تسجيل دخول المنشأة، مع إبقاء `error` و`request_id` الحاليين.
- تمرير المرحلتين إلى تقرير التشخيص الذي ينزله المستخدم من شاشة الدخول على الهاتف.
- ترقية نسخة تقرير التشخيص وإبطال كاش ملفات تسجيل الدخول ذات الصلة.

## لماذا هذا التحديث؟
كان السيرفر يسجل مرحلة فشل الدخول داخليًا، لكن استجابة HTTP 500 التي تصل للمتصفح كانت تحتوي على `internal_error` ورقم التتبع فقط. لذلك لا يظهر في ملف التشخيص الذي يستطيع المستخدم تنزيله من الهاتف هل توقف الدخول أثناء تهيئة المخطط أم البحث عن المستخدم أم إنشاء الجهاز/الجلسة. هذا التحديث يجعل هذه المعلومة المحدودة متاحة في تقرير المستخدم، دون الحاجة إلى فتح لوحة Cloudflare.

## حدود المرحلة
هذا التحديث لا يدّعي إصلاح سبب HTTP 500؛ بل يجعل المرحلة والرمز الفني ظاهرين في التقرير التالي لتحديد الإصلاح الوظيفي بدقة. لم يتم تعديل `ensureTenantAuthSchema()` أو أي DDL، ولم يتم لمس الجلسات أو الأجهزة أو الاشتراكات أو سجلات المزامنة.

## الملفات المستبدلة

**ملفات التشغيل:**
- `independent-api-repository/server.js`
- `independent-api-repository/package.json`
- `js/login-diagnostics.js`
- `js/modules/auth-login-controller.js`
- `index.html`
- `sw.js`

**ملفات الاختبارات التي تم تحديث تأكيداتها لتتوافق مع التشخيص الجديد وإصدار الكاش/API:**
- `independent-api-repository/tests/bakry-v936-regression.test.js`
- `independent-api-repository/tests/cloud-login-stability.test.js`
- `independent-api-repository/tests/cloud-restore-regression.test.js`
- `independent-api-repository/tests/initial-tenant-provisioning.test.js`
- `independent-api-repository/tests/login-ui-regression.test.js`
- `independent-api-repository/tests/owner-login-release.test.js`
- `independent-api-repository/tests/platform-isolation-v939.test.js`
- `independent-api-repository/tests/subscription-api-contract.test.js`
- `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js`
- `independent-api-repository/tests/v9319-background-sync-trial-finance.test.js`
- `independent-api-repository/tests/v9322-tenant-provisioning-reset.test.js`
- `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js`
- `independent-api-repository/tests/v9325-primary-cloudonly-device-model.test.js`
- `independent-api-repository/tests/v9327-outbox-ownership.test.js`
- `independent-api-repository/tests/v9330-shared-session-idle.test.js`
- `independent-api-repository/tests/v9332-secondary-realtime-conflict-isolation.test.js`
- `independent-api-repository/tests/v9333_import_batch_and_deadline.test.js`
- `independent-api-repository/tests/v9334-cloud-backup-dirty-refresh.test.js`
- `independent-api-repository/tests/v9335-cloud-connection-regression.test.js`
- `independent-api-repository/tests/v9338-cloud-login-branding-hardening.test.js`

## الملفات الجديدة
- `independent-api-repository/auth-diagnostics.js`
- `independent-api-repository/tests/v9340-tenant-login-diagnostic-stage.test.js`
- `BAKRY_ERP_V9_3_40_NEXT_PHASE_HANDOFF_AR.md`
- `BAKRY_ERP_V9_3_40_FIX_REPORT_AR.md`
- `BAKRY_ERP_V9_3_40_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_40_FILE_CHANGE_MANIFEST.json`

## الملفات المحذوفة
لا يوجد.

## نتائج الاختبارات
- اجتاز 283 اختبارًا من اختبارات Node المستقلة في المشروع (لم تُشغّل مجموعة اختبار Hyperdrive integration لأنها تحتاج إلى حزمة `express` غير المثبتة في بيئة التنفيذ).
- اجتازت فحوص `node --check` لملفات JavaScript التي تغيرت.
- لم يتم اختبار Worker الحي أو Neon أو تنفيذ نشر.

## Commit
`Trace Cloud Login Failure Stage`

## الخطوة التالية
بعد نشر هذه النسخة يدويًا بموافقة صاحب المشروع وإعادة محاولة الدخول مرة واحدة، يُنزّل المستخدم تقرير تشخيص الدخول من نفس شاشة الخطأ ويرسله. نستخدم `failure_stage` و`diagnostic_code` لتحديد هل الإصلاح التالي يجب أن يكون في تهيئة مخطط المصادقة أو اتصال Hyperdrive أو تسجيل الجهاز أو إنشاء جلسة Refresh. لا يحتاج المستخدم إلى فتح Cloudflare.
