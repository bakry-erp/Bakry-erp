# قائمة تغييرات الملفات — Bakry ERP V9.4.3 R4.7

- أساس المقارنة: `Bakry_ERP_V9_4_2_R4_6_Full_Project.zip` (V9.4.2 R4.6).
- الإصدار الجديد: `V9.4.3 R4.7`.
- هذه القائمة تقارن ملفات المشروع كاملةً، ولا تعدّ الملفات المؤقتة أو مخرجات الاختبار خارج مجلد المشروع.

## الملخص

| النوع | العدد |
|---|---:|
| ملفات مستبدلة/معدلة | 30 |
| ملفات جديدة | 10 |
| ملفات محذوفة | 5 |
| إجمالي المسارات المتأثرة | 45 |

## الملفات المستبدلة / المعدلة (30)

- `database/sqlite/README_AR.md`
- `database/sqlite/schema-migrations.json`
- `docs/development/SQLITE_ADDON_PAGE_CONTRACT_AR.md`
- `index.html`
- `js/backup-import-compat.js`
- `js/backup/local-backup-coordinator.js`
- `js/backup/local-backup-engine.js`
- `js/backup/sqlite-backup-engine.js`
- `js/core/app-release.js`
- `js/core/app-startup.js`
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

- `database/sqlite/schema-v6.sql`
- `docs/releases/V9.4.3_R4.7/COMMIT_MESSAGE.txt`
- `docs/releases/V9.4.3_R4.7/FILE_CHANGE_LIST_AR.md`
- `docs/releases/V9.4.3_R4.7/FILE_CHANGE_MANIFEST.json`
- `docs/releases/V9.4.3_R4.7/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.3_R4.7/ROADMAP_UPDATE_AR.md`
- `docs/releases/V9.4.3_R4.7/TEST_RESULTS.txt`
- `independent-api-repository/tests/sqlite-r47-lossless-json-import.test.js`
- `js/data/sqlite-json-merge-import.js`
- `js/platform/release-check.worker.js`

## الملفات المحذوفة (5)

- `independent-api-repository/tests/sqlite-r46-auth-update.test.js`
- `independent-api-repository/tests/sqlite-r46-production.test.js`
- `independent-api-repository/tests/sqlite-r46-six-fixes.test.js`
- `independent-api-repository/tests/sqlite-r46-tab-audit-backup.test.js`
- `independent-api-repository/tests/sqlite-worker-lifecycle-r46.test.js`

## ملاحظات

- الملفات الخمسة المحذوفة هي اختبارات R4.6 التي كانت تثبت أرقام إصدار/كاش قديمة؛ استُبدلت باختبارات R4.7. بقي اختبار مسح البيانات `sqlite-r46-safe-clear-startup.test.js` لأنه ما زال اختبار رجوع صالحًا.
- لم تُحذف قاعدة بيانات أعمال أو بيانات عملاء أو مبيعات أو أقساط أو اشتراكات أو ملفات نسخ احتياطي.
- تم تحديث الإصدار المركزي، رقم الفاتورة، Worker، Protocol، Service Worker cache، SQLite runtime cache، مراجع HTML/CSS/JS وبيان موارد التحديث.
- `FILE_CHANGE_MANIFEST.json` يسرد بصمات كل الملفات المتغيرة والجديدة والمحذوفة؛ يستثني بصمة نفسه فقط لتجنب مرجع ذاتي دائري.

## رسالة Commit

```text
feat: lossless JSON + offline-first updates
```
