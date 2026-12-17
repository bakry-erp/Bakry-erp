# قائمة تغييرات الملفات — HF16

المقارنة مع حزمة HF15 الأصلية:
- الملفات المعدلة: **16**.
- الملفات الجديدة: **7**.
- الملفات المحذوفة: **0**.

## الملفات المعدلة (16)

| المسار | سبب التعديل |
|---|---|
| `index.html` | ربط ملف CSS الجديد وتحديث مراجع الموارد إلى مفتاح HF16. |
| `release.json` | تحديث رقم الإصلاح الداخلي واسم الذاكرة المؤقتة وقائمة الموارد وملاحظات الإصدار وبصمات الموارد. |
| `js/core/app-release.js` | تسجيل HF16 وملاحظات الإصلاح مع الحفاظ على `V9.4.17 R6.1`. |
| `js/core/app-ui.js` | تنظيف أصناف تخطيط الفاتورة عند إغلاق نافذة العرض حتى لا تنتقل الحالة إلى المستند التالي. |
| `js/modules/sales.js` | تفعيل تخطيط HF16 عند عرض فاتورة البيع التفصيلية والمصغرة. |
| `js/modules/hf9-features.js` | تفعيل تخطيط HF16 لفاتورة المشتريات. |
| `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` | إضافة سجل HF16 إلى فهرس الإصلاحات. |
| `frontend_bundle.zip` | إعادة بناء حزمة الواجهة لتضمين مورد HF16. |
| `independent-api-repository/tests/v9417-r61-hf12-stabilization-speed.test.js` | تحديث توقع رقم الإصلاح الحالي. |
| `independent-api-repository/tests/v9417-r61-hf13-three-fixes.test.js` | تحديث توقعات المورد والإصدار. |
| `independent-api-repository/tests/v9417-r61-hf14-five-ui-fixes.test.js` | تحديث توقعات الإصدار التراكمي. |
| `independent-api-repository/tests/v9417-r61-hf15-three-corrections.test.js` | تحديث مرجع الإصلاح الحالي إلى HF16. |
| `independent-api-repository/tests/v9417-r61-hf4-scanner-release-ui.test.js` | تحديث رقم الإصلاح ومفتاح الذاكرة وعدد الملاحظات المتوقع. |
| `independent-api-repository/tests/v9417-r61-hf6-cumulative-invoice-footer.test.js` | تحديث توقعات الإصدار. |
| `independent-api-repository/tests/v9417-r61-hf9-feature-pages.test.js` | تحديث توقع رقم الإصلاح الحالي. |
| `independent-api-repository/tests/v9417-r61-hotfix-four-updates.test.js` | تحديث توقعات الإصلاح التراكمي. |

## الملفات الجديدة (7)

| المسار | الوظيفة |
|---|---|
| `css/hf16-invoice-layout-print.css` | تخطيط نافذة الفواتير وقواعد طباعة فواتير المبيعات والمشتريات، باستثناء إيصال التحصيل. |
| `independent-api-repository/tests/v9417-r61-hf16-invoice-layout-print.test.js` | ستة اختبارات مخصصة لـ HF16. |
| `docs/releases/V9.4.17_R6.1_HF16/IMPLEMENTATION_REPORT_AR.md` | تقرير التنفيذ. |
| `docs/releases/V9.4.17_R6.1_HF16/TEST_RESULTS_AR.md` | نتائج الاختبارات وحدودها. |
| `docs/releases/V9.4.17_R6.1_HF16/FILE_CHANGE_LIST_AR.md` | هذه القائمة التفصيلية. |
| `docs/releases/V9.4.17_R6.1_HF16/FILE_CHANGE_MANIFEST.json` | سجل حالات الملفات وبصمات SHA-256. |
| `docs/releases/V9.4.17_R6.1_HF16/COMMIT_MESSAGE.txt` | رسالة Commit. |

## الملفات المحذوفة
لا يوجد.

## ملفات لم يتم تعديلها عمدًا
- `js/modules/installments.js` — مطابق لنسخة HF15، لحماية إيصال تحصيل القسط.
- ملفات محرك SQLite ومخطط البيانات.
- ملفات بناء EXE ومتطلبات Windows.
