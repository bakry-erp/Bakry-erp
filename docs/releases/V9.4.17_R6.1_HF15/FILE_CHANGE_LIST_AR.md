# قائمة تغييرات HF15 — مقارنة مباشرة مع HF14

## الملفات المستبدلة / المعدلة (14 ملفًا)

1. `index.html` — إزالة علامة `#` من عنوان عمود فاتورة المرور، وترقية مراجع التخزين المؤقت الحالية إلى HF15، وربط ملف إصلاحات HF15 بعد تنسيقات HF14.
2. `js/modules/hf9-features.js` — إضافة عناصر عنوان صريحة متساوية البنية فوق حقول العميل والعقد والمبلغ المتعهد به.
3. `js/modules/hf9-followup-ux.js` — استخدام نفس فئة عنوان الحقل عند إنشاء تسمية اختيار العميل الديناميكية، مع الحفاظ على البحث والاختيار وربط العقود.
4. `js/core/app-release.js` — رفع رقم الإصلاح الداخلي إلى HF15 وإضافة ملاحظات الإصلاح الثلاثة، مع إبقاء `V9.4.17 R6.1`.
5. `release.json` — تحديث رقم HF، واسم Cache، ونسخة مجموعة الموارد، وملاحظات الإصدار، وإضافة مورد CSS الجديد وتحديث بصمات الموارد.
6. `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` — إضافة سجل HF15 بعد HF14 دون تغيير السجلات التاريخية السابقة.
7. `frontend_bundle.zip` — إعادة البناء ليحتوي على index وCSS وrelease.json المحدثة.
8. `independent-api-repository/tests/v9417-r61-hf14-five-ui-fixes.test.js` — تحديث توقعات هوية الإصدار الحالي إلى HF15 مع إبقاء اختبارات وظائف HF14.
9. `independent-api-repository/tests/v9417-r61-hf13-three-fixes.test.js` — تحديث توقعات المراجع وهوية الإصدار التراكمية إلى HF15.
10. `independent-api-repository/tests/v9417-r61-hf12-stabilization-speed.test.js` — تحديث توقعات هوية الإصدار التراكمية إلى HF15.
11. `independent-api-repository/tests/v9417-r61-hf4-scanner-release-ui.test.js` — تحديث توقع رقم الإصلاح الحالي وعدد ملاحظات الإصدار.
12. `independent-api-repository/tests/v9417-r61-hf6-cumulative-invoice-footer.test.js` — تحديث توقعات الإصدار الحالي إلى HF15.
13. `independent-api-repository/tests/v9417-r61-hf9-feature-pages.test.js` — تحديث توقع رقم الإصلاح الحالي إلى HF15.
14. `independent-api-repository/tests/v9417-r61-hotfix-four-updates.test.js` — تحديث توقعات الإصدار الحالي إلى HF15.

## الملفات الجديدة (7 ملفات)

1. `css/hf15-ui-corrections.css` — إصلاحات CSS محدودة لعرض أرقام المرور ومحاذاة نموذج وعود السداد.
2. `independent-api-repository/tests/v9417-r61-hf15-three-corrections.test.js` — أربعة اختبارات رجعية للإصلاحات الثلاثة وهوية الإصدار.
3. `docs/releases/V9.4.17_R6.1_HF15/IMPLEMENTATION_REPORT_AR.md` — تقرير التنفيذ.
4. `docs/releases/V9.4.17_R6.1_HF15/TEST_RESULTS_AR.md` — نتائج الاختبارات وحدود التحقق.
5. `docs/releases/V9.4.17_R6.1_HF15/FILE_CHANGE_LIST_AR.md` — هذه القائمة.
6. `docs/releases/V9.4.17_R6.1_HF15/FILE_CHANGE_MANIFEST.json` — سجل آلي للمسارات والبصمات.
7. `docs/releases/V9.4.17_R6.1_HF15/COMMIT_MESSAGE.txt` — رسالة Commit.

## الملفات المحذوفة

لا يوجد. عدد الملفات المحذوفة = 0.

## الإجمالي

- معدلة: 14
- جديدة: 7
- محذوفة: 0
