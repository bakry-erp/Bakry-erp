# قائمة تغييرات الملفات — HF14

المقارنة تمت مباشرة مع حزمة HF13 المرفقة.

## الملفات المعدلة — 15 ملفًا

1. `index.html` — إضافة ملف CSS الخاص بـHF14 وتحديث مراجع cache، وإضافة أصناف تنسيق لبطاقة المخزون وبطاقتي الأرباح والأرصدة.
2. `release.json` — تحديث رقم الإصلاح الداخلي، cache name، تاريخ التجهيز، قائمة الموارد وبصماتها؛ وإزالة سجلات cache URL المكررة المتطابقة التي كانت موجودة في القائمة.
3. `js/core/app-release.js` — تسجيل HF14 وملاحظات التحديث مع إبقاء `V9.4.17 R6.1`.
4. `js/core/app-ui.js` — تنظيف حالة فاتورة المشتريات عند إغلاق نافذة عرض/طباعة الإيصال.
5. `js/modules/hf9-features.js` — تحويل طباعة المشتريات إلى المعاينة المشتركة، وإنشاء قالب شراء مستقل متصل بإعدادات المعرض والفرع، وإعادة ترتيب نموذج وعد السداد.
6. `js/modules/hf9-followup-ux.js` — فصل حقل البحث عن صف اختيار العميل، مع الإبقاء على الاختيار المباشر وربط العقود.
7. `js/modules/traffic.js` — إضافة أصناف مستقلة لعرض أرقام الشاسيه والموتور.
8. `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` — إضافة سجل HF14 إلى الفهرس التاريخي.
9. `frontend_bundle.zip` — إعادة بنائه ليتضمن موارد HF14.
10. `independent-api-repository/tests/v9417-r61-hf12-stabilization-speed.test.js` — تحديث فحص رقم الإصلاح الداخلي إلى HF14.
11. `independent-api-repository/tests/v9417-r61-hf13-three-fixes.test.js` — تحديث مرجع cache الحالي إلى HF14.
12. `independent-api-repository/tests/v9417-r61-hf4-scanner-release-ui.test.js` — تحديث رقم الإصلاح وعدد ملاحظات الإصدار المتوقع.
13. `independent-api-repository/tests/v9417-r61-hf6-cumulative-invoice-footer.test.js` — تحديث توقع رقم الإصلاح الحالي.
14. `independent-api-repository/tests/v9417-r61-hf9-feature-pages.test.js` — تحديث توقع رقم الإصلاح الحالي.
15. `independent-api-repository/tests/v9417-r61-hotfix-four-updates.test.js` — تحديث توقع رقم الإصلاح الحالي.

## الملفات الجديدة — 7 ملفات

1. `css/hf14-ui-polish.css` — ملف مستقل لفاتورة الشراء، تنسيق وعود السداد، وضوح بطاقة المخزون، التقارير الذكية، وأرقام المرور.
2. `independent-api-repository/tests/v9417-r61-hf14-five-ui-fixes.test.js` — أربعة اختبارات مخصصة للتعديلات الخمسة وعقد الإصدار.
3. `docs/releases/V9.4.17_R6.1_HF14/IMPLEMENTATION_REPORT_AR.md` — تقرير التنفيذ.
4. `docs/releases/V9.4.17_R6.1_HF14/TEST_RESULTS_AR.md` — نتائج الاختبارات وحدود التحقق.
5. `docs/releases/V9.4.17_R6.1_HF14/FILE_CHANGE_LIST_AR.md` — قائمة الملفات التفصيلية.
6. `docs/releases/V9.4.17_R6.1_HF14/COMMIT_MESSAGE.txt` — رسالة Commit.
7. `docs/releases/V9.4.17_R6.1_HF14/FILE_CHANGE_MANIFEST.json` — سجل تغييرات آلي بالمسارات والحالة.

## الملفات المحذوفة

لا يوجد — صفر ملفات محذوفة.

## الإجمالي

- معدلة: 15
- جديدة: 7
- محذوفة: 0
