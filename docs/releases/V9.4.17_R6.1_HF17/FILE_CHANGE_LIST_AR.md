# قائمة تغييرات الملفات — HF17

المقارنة مع أرشيف HF16 الأصلي المرفق. جميع الأعداد مبنية على مقارنة SHA-256 للأرشيفين.

- الملفات المستبدلة/المعدلة: **15**.
- الملفات الجديدة: **7**.
- الملفات المحذوفة: **0**.

## الملفات المستبدلة أو المعدلة

| # | المسار | سبب التعديل |
|---:|---|---|
| 1 | `index.html` | تدوير مفاتيح الموارد إلى HF17 وربط ملف CSS الجديد بعد HF16. |
| 2 | `release.json` | تحديث رقم الإصلاح الداخلي واسم الكاش ومجموعة الموارد إلى 339 موردًا وتحديث بصمات SHA-256. |
| 3 | `js/core/app-release.js` | تسجيل HF17 وملاحظة إصلاح فاتورة المشتريات مع الحفاظ على الإصدار العام. |
| 4 | `js/modules/hf9-features.js` | تحديد A4 portrait بهوامش 7mm رأسيًا و8mm أفقيًا عند طباعة فاتورة المشتريات فقط. |
| 5 | `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` | إضافة سجل HF17 إلى الفهرس التاريخي التراكمي. |
| 6 | `frontend_bundle.zip` | إعادة بناء حزمة الواجهة لتضمين HTML وJS وCSS وrelease.json المحدثة. |
| 7 | `independent-api-repository/tests/v9417-r61-hotfix-four-updates.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |
| 8 | `independent-api-repository/tests/v9417-r61-hf14-five-ui-fixes.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |
| 9 | `independent-api-repository/tests/v9417-r61-hf12-stabilization-speed.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |
| 10 | `independent-api-repository/tests/v9417-r61-hf16-invoice-layout-print.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |
| 11 | `independent-api-repository/tests/v9417-r61-hf6-cumulative-invoice-footer.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |
| 12 | `independent-api-repository/tests/v9417-r61-hf9-feature-pages.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |
| 13 | `independent-api-repository/tests/v9417-r61-hf15-three-corrections.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |
| 14 | `independent-api-repository/tests/v9417-r61-hf4-scanner-release-ui.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |
| 15 | `independent-api-repository/tests/v9417-r61-hf13-three-fixes.test.js` | تحديث توقعات الاختبارات من HF16 إلى HF17 والتحقق من بقاء رقم الإصدار العام ومخطط SQLite ثابتين. |

## الملفات الجديدة

| # | المسار | الوظيفة |
|---:|---|---|
| 1 | `css/hf17-purchase-invoice-contrast-print.css` | قواعد مستقلة لتوحيد خلفية فاتورة المشتريات وخلايا الجدول وحدوده في المعاينة والطباعة، وتغطية ارتفاع ورقة A4. |
| 2 | `independent-api-repository/tests/v9417-r61-hf17-purchase-print-contrast.test.js` | خمسة اختبارات بنيوية خاصة بـ HF17. |
| 3 | `docs/releases/V9.4.17_R6.1_HF17/IMPLEMENTATION_REPORT_AR.md` | تقرير التنفيذ والقرارات الفنية وحدود الاختبار. |
| 4 | `docs/releases/V9.4.17_R6.1_HF17/TEST_RESULTS_AR.md` | نتائج الاختبارات المركزة والكاملة واختبارات Chromium/PDF. |
| 5 | `docs/releases/V9.4.17_R6.1_HF17/FILE_CHANGE_LIST_AR.md` | هذه القائمة التفصيلية. |
| 6 | `docs/releases/V9.4.17_R6.1_HF17/COMMIT_MESSAGE.txt` | رسالة Commit الخاصة بالتحديث. |
| 7 | `docs/releases/V9.4.17_R6.1_HF17/FILE_CHANGE_MANIFEST.json` | قائمة منظمة بالأحجام وبصمات SHA-256؛ تم استثناء الملف نفسه من بصمته لمنع الإحالة الذاتية. |

## الملفات المحذوفة

لا توجد ملفات محذوفة.

## الملفات المحمية التي لم تتغير

- `js/modules/installments.js` — كود إيصال تحصيل القسط مطابق لنسخة HF16.
- `css/hf16-invoice-layout-print.css` — قواعد إطار الفواتير ومعاينات البيع من HF16 بقيت كما هي.
- جميع ملفات محرك SQLite وSchema Version 8.
- ملفات EXE ومتطلبات Windows 7/10/11.
