# قائمة ملفات HF23

## ملفات مستبدلة/معدلة (6)
1. `desktop/backend/native_sqlite.py` — إضافة تنفيذ المرتجع الذري في محرك SQLite الأصلي وربط التوجيه حسب نوع العملية.
2. `desktop/tests/test_native_sqlite.py` — إضافة اختبار لمسار المرتجع مع فواتير الأقساط التي لا تحتوي على صفوف أقساط.
3. `release.json` — تحديث مراجعة الإصدار الداخلية إلى HF23 وملاحظات الإصدار ومفاتيح الموارد.
4. `js/core/app-release.js` — تحديث رقم المراجعة الداخلية وملاحظات HF23.
5. `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` — إضافة HF23 إلى السجل التراكمي.
6. `frontend_bundle.zip` — إعادة بناء الحزمة بعد تحديث `release.json` و`js/core/app-release.js` حتى تتضمن هوية HF23 وملاحظات الإصدار داخل نسخة الواجهة المجمعة المستخدمة في حزمة سطح المكتب.

## ملفات جديدة (3)
- `docs/releases/V9.4.17_R6.1_HF23/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.17_R6.1_HF23/TEST_RESULTS_AR.txt`
- `docs/releases/V9.4.17_R6.1_HF23/FILE_CHANGE_LIST_AR.md`

## ملفات محذوفة
صفر.

## ملفات لم تتغير
لا تغيير في مخطط SQLite أو ملفات بناء EXE أو متطلبات Windows أو واجهة المبيعات. لم يتغير منطق واجهة المبيعات؛ لكن تم إعادة بناء `frontend_bundle.zip` لمزامنة ملفات الإصدار والبيانات الوصفية المعدلة داخله. إصلاح المرتجع التنفيذي الأساسي موجود في محرك EXE الأصلي.
