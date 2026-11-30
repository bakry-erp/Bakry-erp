# تقرير إصدار Bakry ERP V9.3.15 — فصل الوحدات والمصادقة

التاريخ: 30 نوفمبر 2026

## الهدف

تقسيم منطق التطبيق والتخزين ولوحة المالك إلى ملفات مستقلة مرتبطة بنقاط تحميل واضحة، ومنع الخلط بين حساب مالك النظام وحساب مدير المنشأة، مع إخفاء عنوان API من شاشات الدخول. لم يتغير منطق الحسابات التجارية أو مخطط Neon في هذا الإصدار.

## ما تم تنفيذه

### هيكل الوحدات
- `js/app.js` أصبح 144 بايت، ويحتفظ بمساحة `App` المشتركة فقط.
- `js/db.js` أصبح facade توافق بحجم 1,277 بايت، ويوصل وحدات `js/data/` مع الحفاظ على الاسم التاريخي `MotoDB`.
- منطق التطبيق موزع تحت `js/core/`، والتخزين المحلي تحت `js/data/`، وواجهة الاستخدام تحت `js/ui/`، ووظائف لوحة المالك تحت `js/owner/`.
- التنسيقات التي كانت داخل كتلة style في `index.html` نُقلت إلى `css/index-layout-extracted.css`.
- `index.html` لا يحتوي كتل script مضمّنة أو كتلة CSS داخلية. لكنه ما زال يحتفظ بـ237 معالج HTML قديمًا مثل `onclick` و`onchange` لتفادي كسر التوافق؛ نقلها إلى event listeners سيكون مرحلة منفصلة باختبارات لكل وظيفة.
- كل ملفات JavaScript/CSS الجديدة مرتبطة في صفحة HTML المناسبة ومسبقة التخزين داخل `sw.js`.

### فصل هويتي الدخول
1. **مالك النظام / صفحة الاشتراكات `owner.html`:** اسم المستخدم معروض كنص ثابت `admin` وليس حقلًا يمكن للمتصفح ملؤه باسم منشأة. كلمة المرور وحدها تدخل من المستخدم وتتحقق عبر `POST /api/owner/login` بمقارنة الخادم مع `ADMIN_USERNAME` و`ADMIN_PASSWORD`. رمز الجلسة في `sessionStorage.bakry_owner_token`.
2. **مدير المنشأة / برنامج المعرض `index.html`:** يدخل بكود المنشأة واسم المستخدم وكلمة المرور الخاصة بالمنشأة عبر `/api/auth/tenant-login`. رمز الجلسة في `sessionStorage.bakry_tenant_token`. حساب `admin` هنا مستقل عن `admin` الخاص بمالك النظام، رغم تشابه الاسم.
3. رابط Worker مخفي من واجهتي الدخول، ويُحدد داخليًا عبر `js/core/api-config.js`. مفاتيح إعداد المالك والمنشأة منفصلة.
4. أسماء الحقول والنماذج مختلفة، وحقول المنشأة تبدأ read-only ثم تُفتح عند التركيز لتقليل خلط password managers. هذا تخفيف للمشكلة وليس ضمانًا ضد كل مدير كلمات مرور خارجي.

## نقطة مهمة تخص بيانات Neon

هذا الإصدار لا ينشئ حسابًا حيًا ولا ينقل كلمة مرور أو hash من Render. مسار تهيئة أول منشأة الموجود من الإصدار السابق ينشئ `tenant` ومديرًا واشتراكًا جديدًا بكلمة مرور يختارها المالك داخل لوحة HTTPS. يمكن للمالك اختيار نفس كلمة مرور المعرض القديمة إذا كان يعرفها، لكن لم يتم نسخ hash تلقائيًا من Render. بعد إنشاء الهوية فقط يمكن تشغيل مستورد JSON. لا يوجد أي تغيير مباشر على Neon في هذا الإصدار.

## حالة النشر

- لم يتم رفع commits من خلال هذه الحزمة إلى GitHub.
- لم يتم نشر Cloudflare Worker. كود Backend داخل المشروع يعلن `api_version: 9.3.15`، لكن آخر فحص حي سابق قبل هذا الإصدار كان يعرض `9.3.11`؛ سيظل النشر بحاجة إلى رفع مجلد `independent-api-repository/` إلى مستودع API ونشر Worker، ثم التحقق من `/api/health` قبل رفع الواجهة.
- لم يتم رفع GitHub Pages، أو إنشاء منشأة، أو استيراد بيانات، أو تغيير Render.

## الاختبارات

راجع `BAKRY_ERP_V9_3_15_TEST_RESULTS.txt` لنتائج الاختبارات الفعلية.

## مقارنة الملفات

المقارنة تمت بين ZIP الأساسي V9.3.14 (`Bakry_ERP_V9_3_14_Neon_Cloudflare_Full_Project` المستخرج محليًا) ومجلد V9.3.15 الحالي، باستخدام SHA-256 لكل ملف ومسار نسبي. التقرير يشمل القوائم الكاملة للملفات المستبدلة والجديدة والمحذوفة وغير المتغيرة أدناه.

### الملفات المستبدلة

- `README_GITHUB_AR.md` — تحديث تعليمات الإصدار وإضافة فصل الحسابين وخريطة الوحدات.
- `css/owner.css` — تنسيق هوية مالك النظام الثابتة ومنع الملء التلقائي الخاطئ.
- `database/neon/LEGACY_JSON_IMPORT_PLAN_AR.md` — تحديث سياق المستورد إلى إصدار API الحالي.
- `independent-api-repository/CLOUDFLARE_DEPLOYMENT_AR.md` — تحديث تعليمات نشر Backend ورقم الإصدار.
- `independent-api-repository/README.md` — تحديث وثائق Backend وتوضيح حدود الإصدار الحالي.
- `independent-api-repository/README_AR.md` — توضيح أن تهيئة أول منشأة سابقة، وشرح فصل المصادقة.
- `independent-api-repository/package.json` — إضافة اختبارات فصل حساب المالك عن حساب المنشأة إلى الاختبار القياسي.
- `independent-api-repository/server.js` — توحيد رقم API المعلن إلى 9.3.15.
- `independent-api-repository/tests/auth-bootstrap.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/bakry-v936-regression.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/cloud-login-stability.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/cloud-restore-regression.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/cloud-sync.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/initial-tenant-provisioning.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/local-db-init.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/login-ui-regression.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/modular-architecture.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/owner-login-release.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/platform-isolation-v939.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `independent-api-repository/tests/subscription-api-contract.test.js` — تعديل موثق في محتوى الملف؛ راجع الفرق في Git/ZIP.
- `index.html` — إزالة كتلة CSS/JS الداخلية وربط وحدات core/data/ui والمصادقة المعزولة وإخفاء رابط API.
- `js/app.js` — تحويله إلى namespace/compatibility entry point خفيف.
- `js/cloud-sync.js` — استخدام إعداد API الداخلي المشترك مع بقاء جلسة المنشأة مستقلة.
- `js/db.js` — تحويله إلى facade خفيف يجمع وحدات تخزين منفصلة.
- `js/modules/MODULES_AR.md` — توثيق الهيكل المعياري والفصل بين هويتي المالك والمنشأة.
- `js/modules/auth-login-controller.js` — تحديث دخول المنشأة ورسائل الاتصال/كلمة المرور لتستخدم Cloudflare دون عنوان ظاهر.
- `js/modules/auth.js` — إزالة اعتماد واجهة الدخول على حقل عنوان API.
- `js/modules/settings.js` — تحديث رسالة التشخيص لتطابق إصدار Backend الجديد.
- `js/owner.js` — تحويله إلى نقطة تشغيل صغيرة للوحة المالك.
- `owner.html` — إخفاء API، عرض admin كنص ثابت، وفصل حقول دخول المالك عن الملء التلقائي.
- `sw.js` — تحديث Cache وإضافة وحدات core/data/owner الجديدة وملفات الواجهة المنفصلة.

### الملفات الجديدة

- `BAKRY_ERP_V9_3_15_FILE_CHANGE_MANIFEST.json` — ملف جديد ضمن فصل المسؤوليات أو دعم الاختبارات والتوثيق.
- `BAKRY_ERP_V9_3_15_MODULAR_AUTH_SEPARATION_REPORT_AR.md` — ملف جديد ضمن فصل المسؤوليات أو دعم الاختبارات والتوثيق.
- `BAKRY_ERP_V9_3_15_TEST_RESULTS.txt` — ملف جديد ضمن فصل المسؤوليات أو دعم الاختبارات والتوثيق.
- `css/index-layout-extracted.css` — نقل التنسيقات التي كانت داخل index.html إلى ملف CSS خارجي مستقل.
- `independent-api-repository/tests/owner-tenant-auth-separation.test.js` — اختبارات تؤكد أن مصادقة المالك لا تختلط بمصادقة المنشأة.
- `js/core/api-config.js` — مصدر داخلي موحد لعنوان Worker مع مفتاح تخزين منفصل للمالك والمنشأة.
- `js/core/app-activity.js` — سجل النشاط.
- `js/core/app-data.js` — تحميل وإدارة بيانات التطبيق.
- `js/core/app-navigation.js` — التنقل بين صفحات التطبيق.
- `js/core/app-notifications.js` — الإشعارات.
- `js/core/app-permissions.js` — الصلاحيات.
- `js/core/app-search.js` — البحث العام.
- `js/core/app-startup.js` — تنسيق بدء التشغيل واستعادة الجلسة.
- `js/core/app-state.js` — الحالة العامة والإعدادات المشتركة.
- `js/core/app-ui.js` — عمليات واجهة التطبيق.
- `js/data/moto-db-backups.js` — وظائف النسخ الاحتياطي المحلي.
- `js/data/moto-db-core.js` — فتح IndexedDB وتهيئة المخطط وإدارة دورة الحياة.
- `js/data/moto-db-ready.js` — التحقق من تسجيل كل وحدات MotoDB.
- `js/data/moto-db-records.js` — عمليات CRUD والسجلات المحلية.
- `js/data/moto-db-sync.js` — بيانات المزامنة المحلية وطابور العمليات.
- `js/owner/api-client.js` — عميل API داخلي مخصص للمالك فقط.
- `js/owner/auth-controller.js` — مصادقة مالك النظام باستخدام ADMIN_USERNAME/ADMIN_PASSWORD وجلسة مستقلة.
- `js/owner/bootstrap.js` — تجميع وترتيب بدء لوحة المالك.
- `js/owner/shared.js` — الحالة المشتركة ومساعدات DOM للوحة المالك.
- `js/owner/subscriptions-controller.js` — إدارة الأكواد والمنشآت والاشتراكات.
- `js/owner/tenant-provisioning-controller.js` — تهيئة أول منشأة ومدير واشتراك عبر الواجهة المحمية.
- `js/platform/apply-initial-route.js` — تطبيق المسار الأول بعد تجهيز DOM.
- `js/platform/auth-state-bootstrap.js` — قراءة حالة الجلسة قبل أول رسم للواجهة.
- `js/platform/credential-isolation.js` — تقليل اختلاط الملء التلقائي بين حقول دخول المنشأة والتفعيل.
- `js/platform/error-capture.js` — التقاط أخطاء JavaScript مبكرًا.
- `js/platform/global-error-handler.js` — معالج الأخطاء العام المستخرج من كتلة التطبيق.
- `js/platform/initial-route-bootstrap.js` — تجهيز المسار قبل تحميل واجهة التطبيق.
- `js/platform/service-worker-registration.js` — تسجيل Service Worker بصورة منفصلة.
- `js/ui/brand-and-interactions.js` — سلوك العلامة التجارية والتفاعلات العامة.
- `js/ui/context-menu.js` — إدارة قائمة السياق.
- `js/ui/date-fields.js` — منطق حقول التاريخ.
- `js/ui/dialogs.js` — حوارات التنبيه والتأكيد المخصصة.

### الملفات المحذوفة

- لا توجد ملفات محذوفة.


### الملفات غير المتغيرة (نفس SHA-256)

- `BAKRY_ERP_ROOT_CAUSE_AND_CLOUD_SYNC_REPORT_AR.md`
- `BAKRY_ERP_V4_LOCAL_CLOUD_FIX_REPORT_AR.md`
- `BAKRY_ERP_V5_LOGIN_FIX_AND_NATIVE_STORAGE_REQUIREMENTS_AR.md`
- `BAKRY_ERP_V6_LOGIN_STABILITY_REPORT_AR.md`
- `BAKRY_ERP_V7_AUTH_MULTI_SESSION_REPORT_AR.md`
- `BAKRY_ERP_V8_UI_SURFACE_ISOLATION_REPORT_AR.md`
- `BAKRY_ERP_V9_1_OWNER_LOGIN_DIAGNOSTICS_AR.md`
- `BAKRY_ERP_V9_2_1_OWNER_LOGIN_HOTFIX_REPORT_AR.md`
- `BAKRY_ERP_V9_2_2_API_URL_JOIN_FIX_REPORT_AR.md`
- `BAKRY_ERP_V9_2_CORS_LOGIN_FIX_AR.md`
- `BAKRY_ERP_V9_3_0_STORAGE_BACKUP_TENANT_IDENTITY_REPORT_AR.md`
- `BAKRY_ERP_V9_3_10_CLOUDFLARE_RUNTIME_BINDING_FIX_AR.md`
- `BAKRY_ERP_V9_3_10_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_11_CLOUDFLARE_NEON_PREP_REPORT_AR.md`
- `BAKRY_ERP_V9_3_11_CLOUDFLARE_NODE_REQUEST_BRIDGE_FIX_AR.md`
- `BAKRY_ERP_V9_3_11_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_12_CLOUDFLARE_PRIMARY_API_REPORT_AR.md`
- `BAKRY_ERP_V9_3_13_LOGIN_UI_CLOUDFLARE_FIX_REPORT_AR.md`
- `BAKRY_ERP_V9_3_13_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_14_NEON_INITIAL_TENANT_PROVISIONING_REPORT_AR.md`
- `BAKRY_ERP_V9_3_14_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_1_CLOUD_LOGIN_STABILITY_REPORT_AR.md`
- `BAKRY_ERP_V9_3_2_CROSS_BROWSER_LOGIN_STABILITY_REPORT_AR.md`
- `BAKRY_ERP_V9_3_3_CLOUD_LOGIN_AND_R2_ISOLATION_REPORT_AR.md`
- `BAKRY_ERP_V9_3_3_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_4_LOGIN_CLEAN_UI_PWA_MOBILE_REPORT_AR.md`
- `BAKRY_ERP_V9_3_4_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_5_LEGACY_JSON_IMPORT_REPORT_AR.md`
- `BAKRY_ERP_V9_3_5_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_6_RELEASE_REPORT_AR.md`
- `BAKRY_ERP_V9_3_6_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_7_RELEASE_REPORT_AR.md`
- `BAKRY_ERP_V9_3_7_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_8_RELEASE_REPORT_AR.md`
- `BAKRY_ERP_V9_3_8_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_9_CLOUDFLARE_BUILD_FIX_AR.md`
- `BAKRY_ERP_V9_3_9_CLOUDFLARE_GLOBAL_SCOPE_FIX_AR.md`
- `BAKRY_ERP_V9_3_9_CLOUDFLARE_GLOBAL_SCOPE_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_3_9_CLOUDFLARE_HYPERDRIVE_CONTEXT_FIX_AR.md`
- `BAKRY_ERP_V9_3_9_CLOUDFLARE_PREP_REPORT_AR.md`
- `BAKRY_ERP_V9_3_9_HYPERDRIVE_ID_INTEGRATION_AR.md`
- `BAKRY_ERP_V9_3_9_RELEASE_REPORT_AR.md`
- `BAKRY_ERP_V9_3_9_TEST_RESULTS.txt`
- `BAKRY_ERP_V9_OWNER_LOGIN_PWA_MOBILE_REPORT_AR.md`
- `BAKRY_LOGIC_STABILITY_FIX_REPORT_AR.md`
- `BAKRY_NEW_ISSUES_FIX_REPORT_AR.md`
- `BAKRY_STAGE3_REPORT_AR.md`
- `BAKRY_STAGE4_IMPORT_FIX_REPORT_AR.md`
- `CLOUDFLARE_GITHUB_IMPORT_AR.md`
- `NEON_CLOUDFLARE_CUTOVER_PROGRESS_AR.md`
- `README_APPLY_CLOUDFLARE_PATCH_AR.md`
- `css/all.min.css`
- `css/all.min.css.css`
- `css/bakry-brand.css`
- `css/bakry-light-cards.css`
- `css/bakry-live-search.css`
- `css/bakry-mobile-polish.css`
- `css/bakry-requested-fixes.css`
- `css/bakry-responsive.css`
- `css/bakry-search-refinements.css`
- `css/bakry-stability.css`
- `css/bakry-v3-refinements.css`
- `css/cairo.css`
- `css/cairo.css.css`
- `css/fonts/cairo_1.woff2`
- `css/fonts/cairo_2.woff2`
- `css/fonts/cairo_3.woff2`
- `css/fonts/cairo_4.woff2`
- `css/fonts/fa-regular-400.woff2`
- `css/fonts/fa-solid-900.woff2`
- `css/mobile.css`
- `css/pwa-mobile.css`
- `css/style.css`
- `css/style.cssv=3.2.0.css`
- `database/neon/001_schema_preparation.sql`
- `database/neon/README.md`
- `fonts/cairo_1.woff2`
- `fonts/cairo_2.woff2`
- `fonts/cairo_3.woff2`
- `fonts/cairo_4.woff2`
- `fonts/fa-regular-400.woff2`
- `fonts/fa-solid-900.woff2`
- `icons/apple-touch-icon.png`
- `icons/bakry-motorcycles-logo-source.png`
- `icons/favicon-32.png`
- `icons/favicon-48.png`
- `icons/icon-192.png`
- `icons/icon-512-maskable.png`
- `icons/icon-512.png`
- `icons/icon.svg`
- `independent-api-repository/.env.example`
- `independent-api-repository/auth-token.js`
- `independent-api-repository/cloudflare-worker.js`
- `independent-api-repository/cors-origin.js`
- `independent-api-repository/domain.js`
- `independent-api-repository/schema.sql`
- `independent-api-repository/schema_subscription_v1.sql`
- `independent-api-repository/scripts/neon-json-import.mjs`
- `independent-api-repository/storage-services.js`
- `independent-api-repository/tests/auth-token.test.js`
- `independent-api-repository/tests/backup-import-compat.test.js`
- `independent-api-repository/tests/cloudflare-worker-config.test.js`
- `independent-api-repository/tests/cors-origin.test.js`
- `independent-api-repository/tests/domain.test.js`
- `independent-api-repository/tests/neon-json-import.test.js`
- `independent-api-repository/tests/storage-services.test.js`
- `independent-api-repository/tests/ui-preferences.test.js`
- `independent-api-repository/wrangler.jsonc`
- `js/backup-import-compat.js`
- `js/excel-export-worker.js`
- `js/excel-import-worker.js`
- `js/live-search.js`
- `js/login-diagnostics.js`
- `js/modules/accounting.js`
- `js/modules/audit.js`
- `js/modules/calculator.js`
- `js/modules/customers.js`
- `js/modules/dashboard.js`
- `js/modules/defaults.js`
- `js/modules/duplicate-checker.js`
- `js/modules/guarantors.js`
- `js/modules/installments.js`
- `js/modules/products.js`
- `js/modules/reports.js`
- `js/modules/sales.js`
- `js/modules/security.js`
- `js/modules/suppliers.js`
- `js/modules/traffic.js`
- `js/platform/PLATFORM_GUIDE_AR.md`
- `js/platform/browser-engine.js`
- `js/platform/platform-manager.js`
- `js/platform/pwa-engine.js`
- `js/platform/responsive-engine.js`
- `js/ui-preferences.js`
- `js/xlsx.full.min.js`
- `manifest.webmanifest`
- `webfonts/fa-regular-400.woff2`
- `webfonts/fa-solid-900.woff2`

## Commit المقترح

`Modularize auth and core services`


## الملخص العددي النهائي بعد إضافة التقرير

| التصنيف | العدد |
|---|---:|
| ملفات ZIP الأساسي | 169 |
| الملفات المستبدلة | 31 |
| الملفات الجديدة | 37 |
| الملفات المحذوفة | 0 |
| الملفات غير المتغيرة | 138 |
| إجمالي ملفات V9.3.15 | 206 |


المانيفست الآلي `BAKRY_ERP_V9_3_15_FILE_CHANGE_MANIFEST.json` يعرض المقارنة النهائية بعد إدراج ملفات التقرير والنتائج نفسها. أعداد المانيفست النهائية: 31 مستبدل، 37 جديد، 0 محذوف، 138 غير متغير، من إجمالي 206 ملفًا.
