# تقرير Bakry ERP V9.3.12 — اعتماد Cloudflare كـ API أساسي

## نطاق التعديل
تم تعديل نسخة V9.3.11 الكاملة التي رفعها المستخدم، وجعل Cloudflare Worker هو رابط API الافتراضي في تسجيل دخول المنشأة ولوحة المالك وإعدادات الخدمات. تم الحفاظ على Render كعنوان طوارئ يدوي فقط. لا يوجد تحويل تلقائي للكتابة إلى Render حتى لا تنقسم البيانات بين قاعدتين.

- API الأساسي: `https://bakry-erp-api.cinajone222.workers.dev`
- Render الاحتياطي اليدوي: `https://bakry-erp.onrender.com`
- تم نقل الرابط المحفوظ القديم تلقائيًا إلى Worker فقط إذا كان يساوي عنوان Render القديم (مع قبول لاحقة `/api` والشرطات النهائية). أي عنوان مخصص آخر يظل كما هو.
- تم تحديث Service Worker إلى cache v40 لمنع بقاء ملفات الاتصال القديمة.
- لم يتم تغيير SQL أو Neon أو الأسرار أو Bindings أو نشر Worker.

## الملفات المستبدلة (14)
- `independent-api-repository/tests/bakry-v936-regression.test.js`
- `independent-api-repository/tests/cloud-login-stability.test.js`
- `independent-api-repository/tests/cloud-restore-regression.test.js`
- `independent-api-repository/tests/cloud-sync.test.js`
- `independent-api-repository/tests/login-ui-regression.test.js`
- `independent-api-repository/tests/modular-architecture.test.js`
- `independent-api-repository/tests/owner-login-release.test.js`
- `independent-api-repository/tests/platform-isolation-v939.test.js`
- `index.html`
- `js/cloud-sync.js`
- `js/modules/settings.js`
- `js/owner.js`
- `owner.html`
- `sw.js`

## الملفات الجديدة (1)
- `BAKRY_ERP_V9_3_12_CLOUDFLARE_PRIMARY_API_REPORT_AR.md` — تقرير هذا الإصدار.

## الملفات المحذوفة (0)
لا توجد ملفات محذوفة.

## الملفات التي لم تتغير
عددها **149 ملفًا** (مقارنة SHA-256 بين ZIP الأساس والنسخة الناتجة).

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
- `README_GITHUB_AR.md`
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
- `css/owner.css`
- `css/pwa-mobile.css`
- `css/style.css`
- `css/style.cssv=3.2.0.css`
- `database/neon/001_schema_preparation.sql`
- `database/neon/LEGACY_JSON_IMPORT_PLAN_AR.md`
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
- `independent-api-repository/CLOUDFLARE_DEPLOYMENT_AR.md`
- `independent-api-repository/README.md`
- `independent-api-repository/README_AR.md`
- `independent-api-repository/auth-token.js`
- `independent-api-repository/cloudflare-worker.js`
- `independent-api-repository/cors-origin.js`
- `independent-api-repository/domain.js`
- `independent-api-repository/package.json`
- `independent-api-repository/schema.sql`
- `independent-api-repository/schema_subscription_v1.sql`
- `independent-api-repository/scripts/neon-json-import.mjs`
- `independent-api-repository/server.js`
- `independent-api-repository/storage-services.js`
- `independent-api-repository/tests/auth-bootstrap.test.js`
- `independent-api-repository/tests/auth-token.test.js`
- `independent-api-repository/tests/backup-import-compat.test.js`
- `independent-api-repository/tests/cloudflare-worker-config.test.js`
- `independent-api-repository/tests/cors-origin.test.js`
- `independent-api-repository/tests/domain.test.js`
- `independent-api-repository/tests/local-db-init.test.js`
- `independent-api-repository/tests/neon-json-import.test.js`
- `independent-api-repository/tests/storage-services.test.js`
- `independent-api-repository/tests/subscription-api-contract.test.js`
- `independent-api-repository/tests/ui-preferences.test.js`
- `independent-api-repository/wrangler.jsonc`
- `js/app.js`
- `js/backup-import-compat.js`
- `js/db.js`
- `js/excel-export-worker.js`
- `js/excel-import-worker.js`
- `js/live-search.js`
- `js/login-diagnostics.js`
- `js/modules/MODULES_AR.md`
- `js/modules/accounting.js`
- `js/modules/audit.js`
- `js/modules/auth-login-controller.js`
- `js/modules/auth.js`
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

## الاختبارات
- `node --test tests/*.test.js`: **111 ناجحًا، 0 فشل**.
- `node --check` على ملفات JavaScript المعدلة: ناجح.
- فحص بنية ZIP ومحتوياته: ناجح.
- لم يُجرَ اختبار متصفح حي بعد نشر الواجهة، ولم يتم تعديل GitHub Pages أو نشر أي شيء.

## خطوات ما بعد التسليم
ارفع ملفات الواجهة على GitHub Pages من هذه الحزمة، ثم اختبر تسجيل دخول المالك والمنشأة. لا تستورد بيانات JSON قبل نجاح الاختبارين والتأكد من أن الواجهة تتصل بالـ Worker.

## Commit
`Make Cloudflare the primary API`
