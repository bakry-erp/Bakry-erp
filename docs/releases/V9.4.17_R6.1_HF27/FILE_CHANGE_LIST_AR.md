# قائمة تغييرات HF27

المقارنة مباشرة مع الأرشيف الأصلي `Bakry_ERP_V9_4_17_R6_1_HF26_LIVE_DASHBOARD_FULL_PROJECT.zip`.

- ملفات معدلة/مستبدلة: **19**.
- ملفات جديدة: **17**.
- ملفات اختبار نُقلت للأرشيف: **2** (محفوظة ولم تُحذف نهائيًا).
- ملفات تشغيل/بيانات محذوفة نهائيًا: **0**.

## الملفات المعدلة (19)

- `css/hf26-live-finance-dashboard.css`
- `desktop/backend/native_sqlite.py`
- `desktop/tests/test_native_sqlite.py`
- `frontend_bundle.zip`
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js`
- `independent-api-repository/tests/v9417-r61-hf19-treasury-reconciliation.test.js`
- `independent-api-repository/tests/v9417-r61-hf20-finance-cleanup.test.js`
- `independent-api-repository/tests/v9417-r61-hf26-live-kpis.test.js`
- `index.html`
- `js/core/app-release.js`
- `js/data/sqlite-db.dedicated-worker.js`
- `js/data/sqlite-runtime-bridge.js`
- `js/modules/accounting.js`
- `js/modules/hf9-features.js`
- `js/modules/installments.js`
- `js/modules/sales.js`
- `js/platform/desktop-notifications.js`
- `release.json`
- `tools/build_frontend_bundle.py`

## الملفات الجديدة (17)

- `assets/notification-sounds/bell.wav`
- `assets/notification-sounds/cash.wav`
- `assets/notification-sounds/gentle.wav`
- `assets/notification-sounds/reminder.wav`
- `assets/notification-sounds/success.wav`
- `assets/notification-sounds/urgent.wav`
- `css/desktop-notification-center.css`
- `docs/releases/V9.4.17_R6.1_HF27/COMMIT_MESSAGE.txt`
- `docs/releases/V9.4.17_R6.1_HF27/FILE_CHANGE_LIST_AR.md`
- `docs/releases/V9.4.17_R6.1_HF27/FILE_CHANGE_MANIFEST_AR.json`
- `docs/releases/V9.4.17_R6.1_HF27/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.17_R6.1_HF27/TEST_RESULTS_AR.txt`
- `independent-api-repository/tests/archive/retired-indexeddb-architecture/README_AR.md`
- `independent-api-repository/tests/archive/retired-indexeddb-architecture/local-db-init.test.js`
- `independent-api-repository/tests/archive/retired-indexeddb-architecture/moto-db-storage-adapter.test.js`
- `independent-api-repository/tests/v9417-r61-hf27-desktop-notification-center.test.js`
- `js/platform/desktop-notification-center.js`

## ملفات الاختبار المنقولة للأرشيف

- `independent-api-repository/tests/local-db-init.test.js` ← `independent-api-repository/tests/archive/retired-indexeddb-architecture/local-db-init.test.js`
- `independent-api-repository/tests/moto-db-storage-adapter.test.js` ← `independent-api-repository/tests/archive/retired-indexeddb-architecture/moto-db-storage-adapter.test.js`

لم تُحذف أي ملفات تشغيل أو قاعدة بيانات. نقل الاختبارين فقط لأنهما يفترضان محرك IndexedDB الذي تم إيقافه صراحةً واعتماد SQLite بدلًا منه.
