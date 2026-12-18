# قائمة الملفات — HF21

مقارنة مباشرة مع ZIP الأساسي HF20، والبيان التفصيلي ببصمات SHA-256 في `FILE_CHANGE_MANIFEST.json`.

## ملفات مستبدلة/معدلة

- `index.html` — تحديث مفاتيح التخزين المؤقت إلى HF21 وربط ملف تنسيق بطاقة الخزينة الجديد.
- `release.json` — الحفاظ على V9.4.17 R6.1 وSQLite schema 8، ورفع hotfixRevision إلى 21، وتحديث مجموعة الموارد والهاشات وملاحظات الإصدار.
- `js/core/app-release.js` — تحديث رقم HF الداخلي وملاحظات الإصدار داخل التطبيق دون تغيير رقم الإصدار الظاهر.
- `js/data/sqlite-db.dedicated-worker.js` — تحديث مفتاح استيراد محرك التخزين إلى HF21.
- `js/data/sqlite-storage-engine.js` — إضافة التحقق الذري لمسار مرتجع الفاتورة الحالية ومسار الفاتورة التاريخية اليتيمة وحساب صافي المبالغ داخل SQLite.
- `js/data/moto-db-records.js` — إضافة API آمن لمرتجع الفاتورة الحالية ولتسوية الفاتورة اليتيمة، وحفظ سجلات التدقيق والتغييرات المحلية/المزامنة.
- `js/modules/sales.js` — تحويل إجراء حذف الفاتورة إلى مرتجع كامل مع معاينة المبلغ الفعلي والتحقق الإداري وإعادة الوحدة للمخزون.
- `js/modules/treasury-reconciliation.js` — ربط مركز المراجعة بمسارات المرتجع، وتوسيع تصنيف الحركات القديمة والتحقق من الحالات اليتيمة.
- `js/modules/accounting.js` — إبقاء مرتجعات الفواتير ضمن عكوسات الخزينة لا المصروفات التشغيلية.
- `tools/build_frontend_bundle.py` — إضافة بوابات تحقق من ملفات HF21 ومسارات المرتجع والتنسيق الجديد.
- `frontend_bundle.zip` — إعادة بناء الحزمة الداخلية من مصادر HF21.
- `independent-api-repository/tests/sqlite-storage-engine.test.js` — اختبارات ذرية لمرتجع الفاتورة الحالية واليتيمة وفشل التحقق.
- `independent-api-repository/tests/v9417-r61-hf20-finance-cleanup.test.js` — تحديث تحقق HF21 للهوية والعمليات وبناء الحزمة.
- `independent-api-repository/tests/v9417-r61-hf19-treasury-reconciliation.test.js` — تحديث اختبارات التكامل لتدفقات المرتجع الجديدة.
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js` — تحديث فحص واجهة الإلغاء ليتأكد من استعمال مرتجع SQLite الذري.
- `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` — إضافة HF21 إلى سجل التحديثات التراكمي.

## ملفات جديدة

- `css/hf21-finance-layout.css` — تنسيق مستقل ومتجاوب لبطاقات الإيرادات والمصروفات والمشتريات وصافي حركة الخزينة.
- `docs/releases/V9.4.17_R6.1_HF21/IMPLEMENTATION_REPORT_AR.md` — تقرير التنفيذ الفني.
- `docs/releases/V9.4.17_R6.1_HF21/TEST_RESULTS_AR.txt` — نتائج الاختبارات والمقارنة مع خط أساس HF20.
- `docs/releases/V9.4.17_R6.1_HF21/FILE_CHANGE_LIST_AR.md` — هذه القائمة.
- `docs/releases/V9.4.17_R6.1_HF21/FILE_CHANGE_MANIFEST.json` — بيان آلي بأسماء الملفات وبصمات SHA-256 قبل/بعد التعديل.

## ملفات محذوفة

لا توجد ملفات محذوفة في HF21.
