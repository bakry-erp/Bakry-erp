# تقرير إصلاح Bakry ERP V9.3.38 — تثبيت الهوية والسحابة

## نقطة الأساس
بدأ العمل من الملف الكامل الذي رفعه المستخدم:
`Bakry_ERP_V9_3_37_Cloud_Sync_Root_Cause_Fix-1.zip`

لم نستخدم مستودع Cloudflare المنفصل وحده كنقطة أساس؛ تم فحص المشروع الكامل بما فيه الواجهة وملفات IndexedDB وملفات الاستيراد ومستودع الـ API المستقل.

## المشاكل التي عالجتها هذه الدفعة

### 1) فشل تسجيل الدخول السحابي وظهور HTTP 500
- جُمعت تهيئة جداول `tenant_data_state` و`tenant_refresh_sessions` و`tenant_devices` في مسار ترحيل إضافي واحد.
- أصبح تنفيذ التهيئة محميًا بقفل PostgreSQL advisory lock داخل معاملة، حتى لا تتسابق طلبات تسجيل الدخول وفحص الصحة القادمة من Cloudflare Worker isolates مختلفة على إنشاء الجداول والفهارس في الوقت نفسه.
- قبل إنشاء فهرس الجهاز الأساسي الفريد، تتم معالجة سجلات الأجهزة القديمة التي قد تحتوي أكثر من جهاز Primary غير ملغى للمنشأة؛ يتم الاحتفاظ بالجهاز الأحدث نشاطًا وتحويل البقية إلى `cloud_only`، دون حذف سجلات الأجهزة.
- لم تتغير صيغة كلمة المرور أو التحقق منها أو JWT أو Refresh Token أو سياسة تعدد الجلسات أو عناوين تسجيل الدخول.

### 2) تحوّل اسم المعرض إلى «معرض جديد» بعد مسح بيانات المتصفح
- عند وجود سجل إعدادات معرض قديم باسم عام/فارغ مثل «معرض جديد»، يصلح الخادم الاسم إلى الاسم الرسمي للمنشأة المخزن في جدول `tenants`.
- الإصلاح لا يستبدل اسم معرض حقيقي اختاره المستخدم؛ التعديل محصور في القيم العامة/الفارغة فقط.
- تتم الزيادة في `revision` وتحديث `updated_at` حتى ينتقل الإصلاح عبر المزامنة بصورة صحيحة.

### 3) أخطاء إدارة الاشتراكات
- أضيف تسجيل تشخيصي آمن لقوائم المنشآت وأكواد التفعيل، مع رقم الطلب ورمز خطأ قاعدة البيانات إن وُجد، دون تسجيل بيانات الدخول أو محتوى كلمات المرور.
- لم يتم تغيير قواعد الاشتراكات أو إنشاء المنشآت أو تمديدها أو حذفها.
- يجب تأكيد نجاح صفحة الاشتراكات على بيئة الإنتاج بعد نشر الـ API؛ لا يمكن اعتبار ذلك اختبارًا حيًا قبل اتصالنا بقاعدة Neon الفعلية.

### 4) تعثر مسح بيانات المنشأة
- أضيف تحديد مرحلة الفشل في مسار مسح بيانات المنشأة: التحقق، تهيئة المخطط، القفل، رفع جيل البيانات، الحذف، تحديث النسخة الاحتياطية، سجل التدقيق، ثم COMMIT.
- فشل `ROLLBACK` لن يحجب الخطأ الأصلي بعد الآن.
- لم تتغير حدود الحذف: بيانات المنشأة فقط، مع الإبقاء على حسابات الدخول والاشتراك والفروع والإعدادات وسجلات التدقيق وفق عقد المسار الحالي.

### 5) تشخيص الاتصال
- أضيفت مراحل آمنة لتشخيص تسجيل الدخول، مع SQLSTATE عند توفره، دون تسجيل أي كلمة مرور أو Token.
- أضيفت إشارات تشخيصية لقائمة الاشتراكات ومسح البيانات لربط الخطأ برقم الطلب.
- بقيت استجابة CORS في Worker على سياسة المصدر المسموح الحالية؛ لم يتم توسيعها إلى جميع المواقع.

## حماية تسجيل الدخول والاستيراد
- لم تُعدّل ملفات تنفيذ تسجيل الدخول في الواجهة.
- لم تُعدّل طريقة استيراد JSON أو توافق الملفات القديمة أو عمال Excel.
- لم تُعدّل ملفات IndexedDB أو طابور المزامنة.
- تمت مقارنة SHA-256 للملفات التالية مع الملف الأصلي، وكلها متطابقة:
  - `js/modules/auth.js`
  - `js/modules/auth-login-controller.js`
  - `js/backup-import-compat.js`
  - `js/modules/settings.js`
  - `js/data/moto-db-records.js`
  - `js/data/moto-db-sync.js`
  - `js/excel-import-worker.js`

## الملفات المستبدلة

### ملفات التطبيق
- `index.html` — تحديث مرجع ملف المزامنة لإبطال كاش الإصدار السابق.
- `sw.js` — تحديث مرجع ملف المزامنة داخل قائمة الملفات المخزنة مؤقتًا.

### ملفات API
- `independent-api-repository/server.js`
- `independent-api-repository/package.json`

### اختبارات تم تحديث توقعات الإصدار فيها
- `independent-api-repository/tests/v9327-outbox-ownership.test.js`
- `independent-api-repository/tests/initial-tenant-provisioning.test.js`
- `independent-api-repository/tests/v9325-primary-cloudonly-device-model.test.js`
- `independent-api-repository/tests/v9334-cloud-backup-dirty-refresh.test.js`
- `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js`
- `independent-api-repository/tests/v9335-cloud-connection-regression.test.js`
- `independent-api-repository/tests/v9330-shared-session-idle.test.js`
- `independent-api-repository/tests/cloud-login-stability.test.js`
- `independent-api-repository/tests/v9319-background-sync-trial-finance.test.js`
- `independent-api-repository/tests/subscription-api-contract.test.js`
- `independent-api-repository/tests/v9332-secondary-realtime-conflict-isolation.test.js`
- `independent-api-repository/tests/v9337-sync-root-cause-fix.test.js`
- `independent-api-repository/tests/bakry-v936-regression.test.js`
- `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js`

## الملفات الجديدة
- `independent-api-repository/tests/v9338-cloud-login-branding-hardening.test.js`
- `release-notes/BAKRY_ERP_V9_3_38_FIX_REPORT_AR.md`
- `release-notes/BAKRY_ERP_V9_3_38_NEXT_PHASE_HANDOFF_AR.md`
- `release-notes/BAKRY_ERP_V9_3_38_TEST_RESULTS.txt`
- `release-notes/BAKRY_ERP_V9_3_38_FILE_CHANGE_MANIFEST.json`
- `release-notes/COMMIT_V9_3_38.txt`
- `README_APPLY_V9_3_38_AR.md`

## الملفات المحذوفة
لا توجد ملفات محذوفة.

## نتائج الاختبارات المحلية
- `node --check server.js`: PASS.
- `node --test tests/*.test.js`: 280 ناجحًا، 0 فشل.
- تحليل `package.json`: PASS.
- فحص ثبات ملفات تسجيل الدخول والاستيراد وIndexedDB المحددة أعلاه بمقارنة SHA-256: PASS.
- لم يتم تعديل إعدادات `wrangler.jsonc` أو أسرار Cloudflare أو ربط Hyperdrive/R2.

## حدود التحقق — مهم
لم يتم الاتصال بقاعدة Neon الإنتاجية، ولم يتم نشر Worker، ولم يتم اختبار تسجيل الدخول الحقيقي أو صفحة الاشتراكات على الإنتاج. لذلك لا أصف الإصلاح بأنه مضمون حيًا قبل تنفيذ خطوات النشر والتحقق أدناه.

## ترتيب النشر الآمن
1. احتفظ بنسخة احتياطية خارجية من قاعدة Neon ونسخة JSON من بيانات المنشأة قبل النشر.
2. انشر مجلد `independent-api-repository` إلى Cloudflare Worker أولًا، باستخدام إعدادات الإنتاج الحالية نفسها. لا تغيّر قيم الأسرار ولا Hyperdrive ولا R2.
3. افحص `/api/health` و`/api/health/runtime-config`. المطلوب: `api_version: 9.3.38`، و`database: connected`، و`subscriptions_schema_ready: true`، و`device_registry_ready: true`.
4. إذا ظهر `subscriptions_schema_ready: false` أو `subscriptions_schema_missing`، لا تنفذ مسح بيانات ولا تكرر تسجيل الدخول؛ أرسل نتيجة الصحة لمراجعة مخطط Neon قبل أي SQL.
5. بعد نجاح فحص الـ API، انشر ملفات التطبيق الكاملة إلى GitHub Pages.
6. اختبر بالترتيب: دخول المالك، فتح إدارة الاشتراكات وتحديثها، دخول منشأة سحابي، إعادة تحميل الصفحة والتحقق من اسم المعرض، ثم المزامنة.
7. اختبر مسح البيانات فقط بعد وجود نسخة احتياطية حديثة والتحقق من المنشأة المستهدفة. لا تختبره على بيانات فعلية مهمة.
8. اختبر استيراد JSON على نسخة اختبارية/نسخة بيانات منفصلة أولًا، ولا تستخدم ملفك الأصلي الوحيد في اختبار أولي.

## Commit
`fix: harden tenant auth and branding`
