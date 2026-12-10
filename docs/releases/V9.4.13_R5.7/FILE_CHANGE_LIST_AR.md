# قائمة الملفات — Bakry ERP V9.4.13 R5.7

## ملخص الأعداد

- **ملفات موجودة تم تعديلها:** 57 ملفًا.
- **ملفات جديدة مضافة:** 4 ملفات توثيق في هذا المجلد.
- **ملفات أصلية محذوفة:** لا يوجد.
- **تغيير مخطط SQLite:** لا يوجد؛ بقي `schemaVersion = 8`.

## الملفات المعدلة (57 ملفًا)

### هوية الإصدار والبناء والواجهة
- `setup/BakryERP.iss`
- `.github/workflows/build-windows7-exe.yml`
- `.github/workflows/build-windows-exe.yml`
- `release.json`
- `index.html`
- `manifest.webmanifest`
- `sw.js`
- `js/core/app-release.js`
- `js/platform/service-worker-registration.js`
- `js/platform/release-updater.js`
- `css/release-updater.css`
- `css/bakry-stability.css`

### جسر Windows والملفات وسجل التدقيق
- `desktop/native_bridge.py`
- `desktop/backend/native_sqlite.py`
- `desktop-tabs.html`
- `js/platform/desktop-native-bridge.js`
- `js/platform/desktop-tabs-shell.js`
- `js/data/sqlite-desktop-runtime-bridge.js`
- `js/modules/audit.js`
- `desktop/tests/test_native_bridge.py`
- `desktop/tests/test_native_sqlite.py`

### النسخ الاحتياطي وحفظ المسار
- `js/backup/backup-directory-manager.js`
- `js/backup/sqlite-backup-engine.js`
- `js/backup/local-backup-coordinator.js`
- `js/backup/local-backup-engine.js`
- `js/modules/settings.js`

### حذف الفاتورة وحماية العلاقات
- `js/data/moto-db-records.js`
- `js/modules/sales.js`

### الأداء والبحث والتقارير والتنقل
- `js/core/app-data.js`
- `js/live-search.js`
- `js/modules/customers.js`
- `js/modules/installments.js`
- `js/modules/reports.js`
- `js/data/sqlite-page-data-router.js`
- `js/data/sqlite-runtime-bridge.js`
- `js/data/sqlite-page-repository-bindings.js`
- `js/data/sqlite-domain-schema-catalog.js`
- `js/data/sqlite-db.dedicated-worker.js`

### توافق محرك SQLite والاستيراد والتشغيل المحلي
- `js/backup-import-compat.js`
- `js/data/sqlite-json-merge-import.js`
- `js/data/sqlite-extension-registration.js`
- `js/data/moto-db-storage-adapter.js`
- `js/data/sqlite-repository-runtime.js`
- `js/data/sqlite-license-repository.js`
- `js/platform/local-runtime-policy.js`
- `js/platform/local-session-coordinator.js`
- `js/platform/pwa-install.js`
- `js/modules/local-license.js`
- `js/excel-export-worker.js`
- `database/sqlite/README_AR.md`

### اختبارات الانحدار
- `independent-api-repository/tests/v947-universal-update-bridge-and-local-login-ui.test.js`
- `independent-api-repository/tests/windows-desktop-native-runtime.test.js`
- `independent-api-repository/tests/sqlite-r48-lossless-json-import-and-release.test.js`
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js`
- `independent-api-repository/tests/release-manifest-r48-regression.test.js`
- `independent-api-repository/tests/v948-cache-recovery-manual-update.test.js`
- `independent-api-repository/tests/desktop-exe-features.test.js`

## الملفات الجديدة

1. `docs/releases/V9.4.13_R5.7/IMPLEMENTATION_REPORT_AR.md` — تفاصيل التنفيذ والنتائج والقيود.
2. `docs/releases/V9.4.13_R5.7/REMAINING_STAGES_AR.md` — المراحل المتبقية والاختبارات الميدانية.
3. `docs/releases/V9.4.13_R5.7/FILE_CHANGE_LIST_AR.md` — هذا الملف.
4. `docs/releases/V9.4.13_R5.7/COMMIT_MESSAGE.txt` — رسالة Commit المقترحة.

## الملفات المحذوفة

لا توجد ملفات أصلية محذوفة من النسخة المرجعية. احتُفظ بملفات الإصدار السابق والتاريخ والوثائق كما هي.
