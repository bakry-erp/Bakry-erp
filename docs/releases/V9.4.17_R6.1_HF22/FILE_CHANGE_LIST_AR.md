# قائمة ملفات HF22

مقارنة مباشرة مع مشروع HF21 الأصلي: 15 ملفًا معدلًا، و4 ملفات جديدة تشمل هذا البيان، ولا توجد ملفات محذوفة.

## ملفات معدلة

- `index.html` — تحديث مفاتيح تحميل الموارد إلى HF22، وبالأخص جسر SQLite وملفات مسارات المرتجع.
- `release.json` — رفع `hotfixRevision` إلى 22، وتحديث cache name ومجموعة الموارد والهاشات وملاحظات HF22، مع بقاء الإصدار العام ومخطط SQLite كما هما.
- `js/core/app-release.js` — تحديث المراجعة الداخلية وملاحظة HF22 دون تغيير V9.4.17 R6.1.
- `js/data/sqlite-runtime-bridge.js` — تغيير عنوان Dedicated Worker من مفتاح قديم ثابت إلى HF22.
- `js/data/sqlite-db.dedicated-worker.js` — تحميل محرك SQLite من مفتاح HF22.
- `js/data/sqlite-storage-engine.js` — إصلاح محلل رقم القسط «للقسط»، والسماح بإسناد إيصالات الفاتورة المؤكدة عندما يكون جدول الأقساط مفقودًا.
- `js/modules/treasury-reconciliation.js` — توحيد محلل الواجهة مع محرك SQLite ومعالجة التحصيل الجماعي والفاتورة بلا جدول أقساط.
- `js/modules/sales.js` — عرض الرصيد الملغى الصحيح عند غياب جدول الأقساط، وإظهار تنبيه فرق المقدم قبل اعتماد المرتجع.
- `tools/build_frontend_bundle.py` — إضافة فحوص تمنع تسليم حزمة دون إصلاحات المطابقة ومفاتيح العامل HF22.
- `frontend_bundle.zip` — إعادة بناء الحزمة الداخلية من مصادر HF22.
- `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` — إضافة HF22 إلى سجل التحديثات التراكمي.
- `independent-api-repository/tests/sqlite-storage-engine.test.js` — اختبار مرتجع حقيقي ذري لسيناريو غياب جدول الأقساط، وتثبيت اختبار صياغة التحصيل الجماعي في SQLite.
- `independent-api-repository/tests/v9417-r61-hf19-treasury-reconciliation.test.js` — اختبارات مطابقة «للقسط رقم» والمرتجع عند غياب الأقساط.
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js` — تحديث تحقق هوية الإصدار ومفاتيح الموارد.
- `independent-api-repository/tests/v9417-r61-hf20-finance-cleanup.test.js` — تحديث تحقق هوية HF22 والحزمة.

## ملفات جديدة

- `docs/releases/V9.4.17_R6.1_HF22/IMPLEMENTATION_REPORT_AR.md` — تقرير السبب والتنفيذ.
- `docs/releases/V9.4.17_R6.1_HF22/TEST_RESULTS_AR.txt` — نتائج الاختبارات الفعلية.
- `docs/releases/V9.4.17_R6.1_HF22/FILE_CHANGE_LIST_AR.md` — قائمة الملفات.
- `docs/releases/V9.4.17_R6.1_HF22/FILE_CHANGE_MANIFEST.json` — بصمات الملفات قبل وبعد التعديل.

## ملفات محذوفة

لا توجد ملفات محذوفة.
