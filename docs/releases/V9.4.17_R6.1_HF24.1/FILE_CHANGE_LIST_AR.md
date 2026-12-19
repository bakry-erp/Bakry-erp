# قائمة الملفات — HF24.1 corrective patch

## ملفات مستبدلة/معدلة

- `desktop/backend/native_sqlite.py` — إضافة مسار التنظيف المالي المعتمد لمحرك Windows، مع إعادة التحقق داخل المعاملة وسجل before-image.
- `desktop/tests/test_native_sqlite.py` — إضافة اختبارات Native لتنظيف مجموعات الصور، ومقدم البيع، وفروق الأقساط، والتراجع عند اختلاف لقطة المراجعة.
- `frontend_bundle.zip` — إعادة بناء الحزمة المحلية بعد تحديث ملفات الواجهة ومحرك SQLite.
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js` — تحديث اختبار هوية مورد البيانات وإصدار Hotfix الداخلي.
- `independent-api-repository/tests/sqlite-storage-engine.test.js` — إضافة اختبارات ذرية لحالات الحركات اليتيمة والمقدم والقسط والعكوسات.
- `independent-api-repository/tests/v9417-r61-hf19-treasury-reconciliation.test.js` — تحديث توقعات مورد Worker ومحرك SQLite والإصدار الداخلي.
- `independent-api-repository/tests/v9417-r61-hf20-finance-cleanup.test.js` — تحديث توقعات الإصدار/الموارد بعد التصحيح.
- `independent-api-repository/tests/v9417-r61-hf24-treasury-cleanup.test.js` — اختبارات مسار التنظيف المحمي ومنع CRUD delete المباشر.
- `index.html` — تحديث روابط تحميل موارد الإصلاح إلى HF25 الداخلي.
- `js/core/app-release.js` — إضافة ملاحظات HF24.1 ورفع `hotfixRevision` إلى 25 مع الإبقاء على V9.4.17 R6.1.
- `js/data/moto-db-records.js` — إرسال صافي المراجعة ولقطة القسط إلى مسار SQLite المعتمد بدل حذف السندات عبر CRUD.
- `js/data/sqlite-db.dedicated-worker.js` — تحديث رابط استيراد محرك SQLite إلى HF25.
- `js/data/sqlite-runtime-bridge.js` — تحديث رابط Dedicated Worker إلى HF25 لمنع استخدام Worker قديم.
- `js/data/sqlite-storage-engine.js` — إضافة تحقق مالي مستقل داخل معاملة SQLite قبل الحذف المعتمد.
- `release.json` — رفع hotfixRevision إلى 25، وتغيير cacheName/resourceSetVersion وتحديث روابط الموارد وبصمات SHA-256 مع الحفاظ على 343 موردًا.
- `tools/build_frontend_bundle.py` — التحقق من وجود الـ financial cascade وروابط تحميل Worker/SQLite الجديدة داخل الحزمة.

## ملفات جديدة

- `docs/releases/V9.4.17_R6.1_HF24.1/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.17_R6.1_HF24.1/FILE_CHANGE_LIST_AR.md`
- `docs/releases/V9.4.17_R6.1_HF24.1/FILE_CHANGE_MANIFEST_AR.json`
- `docs/releases/V9.4.17_R6.1_HF24.1/TEST_RESULTS_AR.txt`
- `docs/releases/V9.4.17_R6.1_HF24.1/COMMIT_MESSAGE.txt`

## ملفات محذوفة

- لا يوجد.

## ملفات/أنظمة لم تتغير

- مخطط SQLite وملفات الـ migration، رقم المخطط بقي 8.
- إعدادات PyInstaller ونظام بناء EXE ومتطلبات Windows.
- قاعدة بيانات SQLite المرفوعة وملفات JSON الأصلية؛ تم الاختبار على نسخ مستنسخة.
