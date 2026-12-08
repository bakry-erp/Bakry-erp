# قائمة تغييرات الملفات — Bakry ERP V9.4.1 R4.5

الأساس: الملف المرفق V9.4.0 R4.4، وقد تمت مقارنة ملفات التشغيل الأساسية مع GitHub `main` قبل التعديل.

## الملفات المستبدلة (27)

- `css/release-updater.css`
- `database/sqlite/README_AR.md`
- `independent-api-repository/tests/backup-import-compat.test.js`
- `index.html`
- `js/backup-import-compat.js`
- `js/backup/local-backup-engine.js`
- `js/core/app-release.js`
- `js/data/moto-db-storage-adapter.js`
- `js/data/sqlite-db.dedicated-worker.js`
- `js/data/sqlite-domain-schema-catalog.js`
- `js/data/sqlite-extension-registration.js`
- `js/data/sqlite-license-repository.js`
- `js/data/sqlite-page-data-router.js`
- `js/data/sqlite-page-repository-bindings.js`
- `js/data/sqlite-repository-runtime.js`
- `js/data/sqlite-runtime-bridge.js`
- `js/excel-export-worker.js`
- `js/modules/local-license.js`
- `js/modules/sales.js`
- `js/modules/settings.js`
- `js/platform/local-runtime-policy.js`
- `js/platform/pwa-install.js`
- `js/platform/release-updater.js`
- `js/platform/service-worker-registration.js`
- `manifest.webmanifest`
- `release.json`
- `sw.js`

## الملفات الجديدة (12)

- `docs/development/SQLITE_ADDON_PAGE_CONTRACT_AR.md`
- `independent-api-repository/tests/sqlite-r45-auth-update.test.js`
- `independent-api-repository/tests/sqlite-r45-production.test.js`
- `independent-api-repository/tests/sqlite-r45-six-fixes.test.js`
- `independent-api-repository/tests/sqlite-r45-tab-audit-backup.test.js`
- `independent-api-repository/tests/sqlite-worker-lifecycle-r45.test.js`
- `docs/releases/V9.4.1_R4.5/COMMIT_MESSAGE.txt`
- `docs/releases/V9.4.1_R4.5/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.1_R4.5/ROADMAP_UPDATE_AR.md`
- `docs/releases/V9.4.1_R4.5/FILE_CHANGE_LIST_AR.md`
- `docs/releases/V9.4.1_R4.5/FILE_CHANGE_MANIFEST.json`
- `docs/releases/V9.4.1_R4.5/TEST_RESULTS.txt`

## الملفات المحذوفة/المستبدلة بأسماء اختبارات R4.5 (5)

- `independent-api-repository/tests/sqlite-r44-auth-update.test.js`
- `independent-api-repository/tests/sqlite-r44-production.test.js`
- `independent-api-repository/tests/sqlite-r44-six-fixes.test.js`
- `independent-api-repository/tests/sqlite-r44-tab-audit-backup.test.js`
- `independent-api-repository/tests/sqlite-worker-lifecycle-r44.test.js`

## الإجمالي

- مستبدلة: 27 ملفًا.
- جديدة: 12 ملفًا.
- محذوفة: 5 ملفات (أسماء اختبارات R4.4 القديمة التي حلت محلها اختبارات R4.5).
- إجمالي المسارات المتأثرة: 44.
- قاعدة الأعمال SQLite ومخططها لم يتغيرا في R4.5. لم يتم تضمين ملف JSON الاحتياطي الحقيقي داخل حزمة التسليم.
