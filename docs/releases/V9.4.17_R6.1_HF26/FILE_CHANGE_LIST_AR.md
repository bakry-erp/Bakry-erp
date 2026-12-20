# قائمة ملفات HF26

## ملفات موجودة تم تعديلها

- `index.html` — حذف زر عرض تفاصيل المبلغ، إضافة مؤشر حركة الفروع، إضافة بطاقة العكوسات، وإضافة مراجع CSS/JS الجديدة وتحديث cache-busting.
- `js/modules/accounting.js` — توحيد حساب مؤشرات الخزينة واستخدام كاش بيانات الصفحة وتحديث البطاقات الحية.
- `js/modules/dashboard.js` — حساب الأرقام من نفس لقطة SQLite، إظهار حركة الفروع، وتصحيح احتساب المدفوع الجزئي.
- `js/modules/treasury-reconciliation.js` — فهرسة المطابقات بـ `Map` و`Set` وتقليل البحث الخطي والقراءات المتكررة.
- `js/data/sqlite-runtime-bridge.js` — تحديث مرجع العامل المخصص إلى `hf26`.
- `js/data/sqlite-db.dedicated-worker.js` — تحديث مرجع محرك SQLite الداخلي إلى `hf26`.
- `js/core/app-release.js` — تسجيل ملاحظات HF26 مع بقاء الإصدار الظاهر ثابتًا.
- `release.json` — تحديث رقم Hotfix الداخلي، الكاش، وإضافة ملفات Offline الجديدة مع بصماتها.
- `tools/build_frontend_bundle.py` — تضمين والتحقق من وحدة المؤشرات والأنماط الجديدة مع الحفاظ على حواجز HF24/HF24.1.
- `frontend_bundle.zip` — إعادة بناء الحزمة الداخلية.
- `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` — إضافة HF26 إلى السجل التراكمي.
- `independent-api-repository/tests/v9417-r61-hf19-treasury-reconciliation.test.js` — تحديث اختبارات التوافق مع كاش الصفحة.
- `independent-api-repository/tests/v9417-r61-hf20-finance-cleanup.test.js` — تحديث توقعات مؤشرات الخزينة والعكوسات.
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js` — تحديث توقع هوية أصول HF26 مع الحفاظ على الاختبارات السابقة.

## ملفات جديدة

- `js/modules/live-metrics.js` — وحدة مستقلة لحساب مؤشرات المبيعات والأقساط والخزينة والموردين والعملاء وتحديثها من أحداث SQLite.
- `css/hf26-live-finance-dashboard.css` — تنسيق بطاقات الخزينة والمحاسبة وتخطيطها المتجاوب.
- `independent-api-repository/tests/v9417-r61-hf26-live-kpis.test.js` — اختبارات HF26 الجديدة.
- `docs/releases/V9.4.17_R6.1_HF26/IMPLEMENTATION_REPORT_AR.md` — تقرير التنفيذ.
- `docs/releases/V9.4.17_R6.1_HF26/TEST_RESULTS_AR.txt` — نتائج الاختبارات.
- `docs/releases/V9.4.17_R6.1_HF26/COMMIT_MESSAGE.txt` — رسالة commit.
- `docs/releases/V9.4.17_R6.1_HF26/FILE_CHANGE_LIST_AR.md` — قائمة التغييرات.
- `docs/releases/V9.4.17_R6.1_HF26/FILE_CHANGE_MANIFEST_AR.json` — بيان آلي بالملفات.

## ملفات محذوفة

لا يوجد.
