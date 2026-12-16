# قائمة تغييرات الملفات — HF12

## ملفات مستبدلة / معدلة

### واجهة وعمليات التشغيل
- `index.html` — تحديث مراجع الأصول إلى HF12.
- `css/hf9-followup-ux.css` — تحسين تمرير نافذة التفاصيل وشكل أدوات الملف الائتماني ووعود السداد.
- `js/core/app-release.js` — رفع رقم الإصلاح الداخلي إلى 12 وإضافة ملخص HF12 مع إبقاء V9.4.17 R6.1.
- `js/data/moto-db-records.js` — إضافة واجهة تجميع الحفظ التجاري الذري مع التدقيق وطابور المزامنة.
- `js/modules/duplicate-checker.js` — لقطة موحدة لفحص الهوية، وفهرسة بيانات العلاقة، وإبطال نتائج الفحص القديمة.
- `js/modules/hf9-features.js` — تسريع الملف الائتماني ونافذة تفاصيل العلاقة، وتحسين فرز/عرض الفروع، وتحديث الفهارس والذاكرة المؤقتة.
- `js/modules/hf9-followup-ux.js` — تحسين البحث واختيار العميل في وعود السداد.
- `js/modules/sales.js` — عزل فحوص كل فاتورة وتجميع عمليات الحفظ في معاملة SQLite واحدة وتأجيل النسخ الاحتياطي غير الضروري لانتظار الكاشير.
- `js/modules/customers.js` — توحيد فحص الرقم القومي عند تعديل العميل.
- `js/modules/guarantors.js` — توحيد فحص الرقم القومي عند تعديل الضامن.
- `release.json` — تحديث رقم الإصلاح الداخلي ومراجع التخزين المؤقت وملاحظات الإصدار وبصمات الموارد.
- `frontend_bundle.zip` — إعادة بناء الحزمة من ملفات الواجهة الحالية.

### اختبارات محدثة لتوافق البنية الجديدة
- `independent-api-repository/tests/v9346-local-fixes.test.js`
- `independent-api-repository/tests/v9417-r61-hf4-scanner-release-ui.test.js`
- `independent-api-repository/tests/v9417-r61-hf6-cumulative-invoice-footer.test.js`
- `independent-api-repository/tests/v9417-r61-hf9-feature-pages.test.js`
- `independent-api-repository/tests/v9417-r61-hotfix-four-updates.test.js`

## ملفات جديدة
- `independent-api-repository/tests/v9417-r61-hf12-stabilization-speed.test.js` — سبعة اختبارات جديدة للتعديلات والتوافق.
- `docs/releases/V9.4.17_R6.1_HF12/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.17_R6.1_HF12/TEST_RESULTS_AR.md`
- `docs/releases/V9.4.17_R6.1_HF12/FILE_CHANGE_LIST_AR.md`
- `docs/releases/V9.4.17_R6.1_HF12/FILE_CHANGE_MANIFEST.json`
- `docs/releases/V9.4.17_R6.1_HF12/COMMIT_MESSAGE.txt`

## ملفات محذوفة
- لا يوجد.
