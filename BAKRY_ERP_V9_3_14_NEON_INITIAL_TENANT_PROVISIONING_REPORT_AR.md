# تقرير Bakry ERP V9.3.14 — تهيئة أول منشأة على Neon وإصلاح مسار الدخول

## سبب التحديث

أظهر تقرير تشخيص تسجيل الدخول أن Cloudflare Worker يصل إلى Neon، لكن طلب تسجيل دخول المنشأة يرجع `401 invalid_credentials`، كما كان إصدار API يعلن `9.3.11` رغم أن الواجهة وصلت إلى `9.3.13`.

مراجعة الكود أكدت أن استيراد JSON لا ينشئ المنشأة أو المستخدم أو الاشتراك؛ بل يشترط وجود منشأة نشطة، ومدير نشط، واشتراك نشط قبل الاستيراد. وملف JSON المحلي لا يحتوي كلمة مرور حساب `admin` ولا تجزئة كلمة مروره؛ لذلك لا يمكن استعادة كلمة المرور القديمة آليًا من ذلك الملف.

## ما تم تنفيذه

1. إضافة مسار مالك محمي `GET /api/owner/initial-tenant-status` لفحص أن Neon خالية من المنشآت وسجلات الأعمال وعمليات المزامنة.
2. إضافة مسار مالك محمي `POST /api/owner/tenants/initial` لإنشاء أول منشأة ومستخدم `admin` واشتراك نشط داخل معاملة PostgreSQL واحدة.
3. حماية الإنشاء بقفل advisory لمنع طلبين متزامنين، ورفض العملية إذا وُجدت أي منشأة أو أي سجل في `app_records` أو `sync_operations`.
4. التحقق من الاسم والكود واسم المستخدم وكلمة المرور (10 أحرف على الأقل) والمدة وحد المستخدمين والتأكيد الصريح.
5. تخزين كلمة المرور باستخدام نفس خوارزمية `scrypt` التي يتحقق منها مسار تسجيل دخول المنشأة. لا تُعاد كلمة المرور أو تجزئتها في استجابة API ولا تُكتب في سجل التدقيق.
6. مسح عداد محاولات الدخول المؤقت بعد نجاح تهيئة المنشأة حتى لا يستمر حظر `429` القديم بعد إنشاء الحساب.
7. إضافة بطاقة في `owner.html` تظهر فقط عندما تكون Neon فارغة. القيم الأولية المعبأة: `معرض البكري`، `bakry-123`، `admin`، اشتراك مدى الحياة، وحد 5 مستخدمين. يمكن مراجعة المدة وحد المستخدمين قبل التأكيد.
8. عرض UUID المنشأة بعد الإنشاء وفي قائمة المنشآت، لأنه مطلوب لربط ملف JSON بالمنشأة عند الاستيراد.
9. إخفاء رابط API الداخلي أيضًا من نافذة تفعيل الاشتراك/إنشاء المنشأة في الواجهة، مع إبقاء القيمة داخل حقل مخفي لاستخدام JavaScript.
10. إزالة رسائل التشخيص القديمة التي كانت توجه المستخدم إلى سجلات Render أو إعداد CORS عليه؛ أصبحت تشير إلى Cloudflare Worker. يظل Render خيار رجوع يدوي فقط، ولا يوجد تحويل كتابة تلقائي إليه.
11. توحيد رقم API المعلن في `/api/health` و`/api/health` عند عدم الاتصال و`/api/auth/owner-login-status` إلى `9.3.14` باستخدام ثابت واحد `API_VERSION`.
12. تحديث Service Worker إلى cache `bakry-erp-local-v42` لمنع تحميل ملفات لوحة المالك القديمة.

## حدود الأمان والبيانات

- هذه العملية تهيئ هوية المنشأة الجديدة في Neon؛ لا تنقل كلمة المرور القديمة من Render ولا تستخرجها من ملف JSON.
- يدخل المالك كلمة مرور المدير مباشرة داخل نموذج HTTPS في المتصفح. يمكن استخدام كلمة المرور القديمة إذا كان يعرفها وكانت بطول 10 أحرف أو أكثر؛ وإلا يختار كلمة مرور جديدة ويستخدمها عند تسجيل الدخول.
- تسجيل دخول مالك النظام منفصل تمامًا: يستمر باستخدام `ADMIN_USERNAME` و`ADMIN_PASSWORD` الموجودين كـSecrets في Cloudflare.
- لا يستورد هذا التحديث بيانات JSON تلقائيًا ولا ينفذ SQL على Neon ولا يغيّر Render.
- إذا لم تكن Neon فارغة عند لحظة التنفيذ، يرفض المسار إنشاء منشأة جديدة بدلًا من ربط سجلات موجودة بكيان خاطئ.

## الملفات المستبدلة (23)

1. `README_GITHUB_AR.md` — تحديث تعليمات الواجهة لتطابق Cloudflare كـAPI أساسي.
2. `css/owner.css` — تنسيق بطاقة تهيئة المنشأة وUUID للكمبيوتر والموبايل.
3. `database/neon/LEGACY_JSON_IMPORT_PLAN_AR.md` — تحديث مرجع إصدار Backend إلى V9.3.14.
4. `independent-api-repository/CLOUDFLARE_DEPLOYMENT_AR.md` — توضيح بقاء عنوان Worker الحالي، وتسلسل تهيئة المنشأة ثم الاستيراد.
5. `independent-api-repository/README.md` — توحيد إرشادات النشر والـAPI الحالي.
6. `independent-api-repository/README_AR.md` — توثيق مسارات التهيئة الأولى والاستيراد الآمن.
7. `independent-api-repository/package.json` — إدراج اختبار تهيئة المنشأة ضمن `npm test`.
8. `independent-api-repository/server.js` — إنشاء المسارين المحميين وتوحيد API version إلى 9.3.14.
9. `independent-api-repository/tests/bakry-v936-regression.test.js` — تحديث رقم Service Worker cache.
10. `independent-api-repository/tests/cloud-login-stability.test.js` — تحديث رقم Service Worker cache.
11. `independent-api-repository/tests/cloud-restore-regression.test.js` — تحديث التحقق من ثابت API version ورقم cache.
12. `independent-api-repository/tests/cloud-sync.test.js` — تحديث بيانات إصدار API التجريبية.
13. `independent-api-repository/tests/login-ui-regression.test.js` — اختبار إخفاء رابط API في تسجيل الدخول والتفعيل، ورسائل Cloudflare.
14. `independent-api-repository/tests/modular-architecture.test.js` — تحديث رقم Service Worker cache.
15. `independent-api-repository/tests/owner-login-release.test.js` — تحديث إصدار API ولوحة المالك ورقم cache.
16. `independent-api-repository/tests/platform-isolation-v939.test.js` — تحديث رقم Service Worker cache.
17. `independent-api-repository/tests/subscription-api-contract.test.js` — التحقق من مساري تهيئة أول منشأة وإصدار API المركزي.
18. `index.html` — إخفاء رابط API من نافذة تفعيل الاشتراك/إنشاء المنشأة وتصحيح مراجع الاستخدام التشغيلي القديمة.
19. `js/cloud-sync.js` — توجيه تشخيص أخطاء API/CORS إلى Cloudflare بدل Render.
20. `js/modules/settings.js` — تحديث تشخيص خطأ المسار إلى Backend V9.3.14 وCloudflare.
21. `js/owner.js` — ربط بطاقة التهيئة الآمنة، عرض UUID، وتحديث رسائل التشخيص.
22. `owner.html` — إضافة نموذج تهيئة أول منشأة مع كلمة مرور إدخالها خاص، وUUID للنسخة الاحتياطية.
23. `sw.js` — رفع cache إلى V42 وتحديث مراجع `owner.html` وCSS وJS.

## الملفات الجديدة (3)

1. `independent-api-repository/tests/initial-tenant-provisioning.test.js` — اختبارات عقدية لحدود الحماية، رفض قاعدة البيانات غير الفارغة، هاش كلمة المرور، وربط الواجهة.
2. `BAKRY_ERP_V9_3_14_NEON_INITIAL_TENANT_PROVISIONING_REPORT_AR.md` — هذا التقرير.
3. `BAKRY_ERP_V9_3_14_TEST_RESULTS.txt` — نتائج الاختبارات والمعاينة.

## الملفات المحذوفة

لا توجد ملفات محذوفة.

## الملفات التي لم تتغير

143 ملفًا بنفس بصمة SHA-256 بين النسخة الأساسية V9.3.13 والنسخة الناتجة.

## الخطوات التشغيلية بعد الرفع

1. حدّث مستودع `bakry-erp/Bakry-ERP-API` أولًا بمحتويات مجلد `independent-api-repository/`؛ هذا قد يطلق Deploy تلقائيًا على Worker المرتبط بفرع `main`.
2. تحقق من أن `/api/health` يعرض `api_version: 9.3.14` و`database: connected`.
3. ارفع محتويات جذر المشروع إلى مستودع `bakry-erp/Bakry-erp` وانتظر نشر GitHub Pages.
4. افتح `owner.html` وسجّل الدخول ببيانات مالك النظام الموجودة في Cloudflare. ستظهر بطاقة تهيئة أول منشأة إذا كانت Neon ما زالت فارغة.
5. راجع القيم والمدة وحد المستخدمين، وأدخل كلمة مرور المدير داخل الصفحة فقط، ثم أكد الإنشاء واحفظ UUID.
6. شغّل Preview لمستورد JSON ثم راجع العدد والتحذيرات. لا تنفذ Apply حتى نتأكد من UUID ونتيجة Preview.

## Commit المقترح

`Provision first Neon tenant safely`

## حدود التحقق

الاختبارات المحلية وفحص صياغة JavaScript نجحت. لم يتم نشر المستودعات من هذه البيئة، ولم يتم استدعاء API الجديد على Neon الحقيقي، ولم يتم إنشاء المستخدم أو استيراد بيانات JSON؛ هذه الخطوات تتطلب رفع Backend أولًا ثم استخدام لوحة المالك على Worker.
