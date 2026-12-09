# قائمة تغييرات الملفات — V9.4.4 R4.8

الأرقام أدناه مقارنة مباشرة بحزمة V9.4.3 R4.7 المرفقة: 27 ملفًا مستبدلًا، 10 ملفات جديدة، وملف اختبار قديم أزيل وأعيدت تسميته إلى اختبار R4.8. لا توجد ملفات قاعدة بيانات أو بيانات معرض محذوفة.

## الملفات المستبدلة (27)

- `css/release-updater.css`
- `independent-api-repository/tests/v9393-service-worker-registration.test.js`
- `independent-api-repository/tests/v9394-local-only-offline.test.js`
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


## الملفات الجديدة (10)

- `.github/workflows/release-manifest-validation.yml`
- `docs/releases/V9.4.4_R4.8/COMMIT_MESSAGE.txt`
- `docs/releases/V9.4.4_R4.8/FILE_CHANGE_LIST_AR.md`
- `docs/releases/V9.4.4_R4.8/FILE_CHANGE_MANIFEST.json`
- `docs/releases/V9.4.4_R4.8/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.4_R4.8/ROADMAP_UPDATE_AR.md`
- `docs/releases/V9.4.4_R4.8/TEST_RESULTS.txt`
- `independent-api-repository/tests/release-manifest-r48-regression.test.js`
- `independent-api-repository/tests/sqlite-r48-lossless-json-import-and-release.test.js`
- `scripts/release/prepare-release-manifest.mjs`


## الملف المعاد تسميته

- القديم: `independent-api-repository/tests/sqlite-r47-lossless-json-import.test.js`
- الجديد: `independent-api-repository/tests/sqlite-r48-lossless-json-import-and-release.test.js`

## الملفات المحذوفة

لا توجد ملفات تشغيل أو أصول أو بيانات محذوفة. الملف القديم المذكور أعلاه أزيل فقط لأنه أعيدت تسميته إلى اختبار R4.8 مع تحديث تسميات الاختبارات.

## ملاحظات

- ستة إدخالات URL زائدة أزيلت من قائمة الموارد داخل `release.json`؛ لم تُحذف ملفاتها من المشروع.
- لم تتغير قاعدة بيانات الاشتراكات المحلية.
- لم يتغير SQLite Runtime ولا Schema Version ولا Worker Protocol.
- لم يتغير كود API الخلفي؛ المشكلة محصورة في بيان موارد إصدار الواجهة الأمامية وعقد التفعيل.
