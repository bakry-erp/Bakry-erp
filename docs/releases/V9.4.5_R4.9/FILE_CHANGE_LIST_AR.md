# قائمة الملفات — V9.4.5 R4.9

المقارنة تمت مع الملف الذي استُلم باسم `Bakry_ERP_V9_4_4_R4_8_Full_Project_FIXED.zip`.

**الحصيلة:** 33 ملفًا مستبدلًا/معدّلًا، و7 ملفات جديدة (ترحيل SQL وستة ملفات توثيق)، ولا توجد ملفات محذوفة.

## الملفات التشغيلية والبيانات

| المسار | نوع التغيير | الغرض |
|---|---|---|
| `js/backup-import-compat.js` | تعديل | تحويل كل مخزن مصدر إلى `sourceEntries`؛ ربط المخازن المعروفة؛ إبقاء المجهولة والمحميّة وغير الكائنية محفوظة بدل حجب الاستيراد. |
| `js/data/sqlite-json-merge-import.js` | تعديل رئيسي | تنفيذ الحفظ الخام لكل سجل؛ الإسقاط التشغيلي المتحقق منه؛ remap للمعرفات؛ معالجة العلاقات؛ الإدخال الدفعي؛ Savepoints للسجلات التي ترفضها قيود SQLite؛ idempotency واستكمال R4.8. |
| `database/sqlite/schema-v7.sql` | جديد | إنشاء `bakry_import_preserved_records` وإضافة عدادات الحفظ إلى سجل الاستيراد. |
| `database/sqlite/schema-migrations.json` | تعديل | تسجيل v7 وبصمته ورفعه إلى آخر مخطط. |
| `database/sqlite/store-map-v1.json` | تعديل | تحديث خريطة المخازن إلى schema v7 وإضافة سجل حفظ المصدر وقواعد حماية الترخيص. |
| `js/db.js` | تعديل | توحيد قائمة `MotoDB.stores` مع مخازن الأعمال الـ19، بما فيها المشتريات وبنودها وضمانات الفواتير. |
| `js/data/sqlite-domain-schema-catalog.js` | تعديل | رفع إصدار الكتالوج وتأكيد تعريف المخازن التشغيلية وعلاقاتها. |
| `js/data/sqlite-page-data-router.js` | تعديل | تحديث إصدار عقد توجيه بيانات الصفحات إلى 9.4.5. |
| `js/data/sqlite-extension-registration.js` | تعديل | تحديث إصدار واجهة التسجيل الإضافي للصفحات المستقبلية. |
| `js/data/moto-db-storage-adapter.js` | تحديث مرجعي | مزامنة رأس الإصدار مع خط الإصدار الجديد. |
| `js/data/sqlite-db.dedicated-worker.js` | تحديث مرجعي/كاش | تحديث بناء العامل وكاش SQLite مع الإبقاء على بروتوكول العامل. |
| `js/data/sqlite-runtime-bridge.js` | تحديث مرجعي | تحديث رقم بناء جسر SQLite إلى r49. |
| `js/data/sqlite-license-repository.js` | تحديث مرجعي | مزامنة ملف مستودع الترخيص مع الإصدار؛ لا يفتح مستورد JSON قاعدة التراخيص. |
| `js/data/sqlite-page-repository-bindings.js` | تحديث مرجعي | مزامنة ملف ربط الصفحات مع إصدار R4.9. |
| `js/data/sqlite-repository-runtime.js` | تحديث مرجعي | مزامنة ملف تشغيل المستودعات مع إصدار R4.9. |

## التكامل والواجهة والنسخ

| المسار | نوع التغيير | الغرض |
|---|---|---|
| `js/modules/settings.js` | تعديل | إزالة الحجب الذي كان يوقف الملف بسبب مخازن غير معروفة/محمية؛ تمرير كل `sourceEntries`؛ فصل العدادات التشغيلية عن الخام؛ تحسين رسائل التقدم؛ حساب البصمة من النص المقروء نفسه. |
| `js/modules/sales.js` | تعديل | الاعتماد على رقم الإصدار المركزي في تذييل الفاتورة بدل ترك رقم ثابت قديم. |
| `js/modules/local-license.js` | تحديث مرجعي | مزامنة رأس الإصدار دون توسيع نطاق استيراد الأعمال إلى قاعدة الترخيص. |
| `js/backup/local-backup-engine.js` | تحديث مرجعي | مزامنة إصدار محرك النسخ المحلي. |
| `js/excel-export-worker.js` | تحديث مرجعي | مزامنة إصدار عامل التصدير. |
| `js/platform/local-runtime-policy.js` | تحديث مرجعي | مزامنة رأس سياسة الوضع المحلي. |
| `js/platform/pwa-install.js` | تحديث مرجعي | مزامنة إصدار تجربة تثبيت PWA. |
| `js/platform/release-updater.js` | تحديث مرجعي | مزامنة إصدار محدث الإصدار مع بقاء سياسة التحديث اليدوي. |
| `js/platform/service-worker-registration.js` | تحديث مرجعي | مزامنة إصدار تسجيل عامل الخدمة دون تغيير ملف `sw.js` نفسه. |
| `css/release-updater.css` | تحديث مرجعي | مزامنة رأس إصدار تنسيق محدث الإصدار. |
| `.github/workflows/release-manifest-validation.yml` | تعديل | تحديث وصف اختبار GitHub Actions إلى R4.9 مع إبقاء مسار التحقق نفسه. |
| `index.html` | تعديل | تحديث meta version وروابط ملفات الواجهة ذات cache-busting الجديد. |
| `manifest.webmanifest` | تعديل | تحديث روابط أيقونات PWA إلى r49. |
| `release.json` | تعديل | اعتماد V9.4.5/R4.9 وschema v7 وإصدار الفاتورة والكاش و317 موردًا موقّعًا. |

## الاختبارات والوثائق

| المسار | نوع التغيير | الغرض |
|---|---|---|
| `independent-api-repository/tests/backup-import-compat.test.js` | تعديل | اختبار المخازن المعروفة والمحمية والمجهولة والسجلات غير الصالحة والبيانات الوصفية. |
| `independent-api-repository/tests/sqlite-r48-lossless-json-import-and-release.test.js` | تعديل | اختبار v7، حفظ كل سجل، العلاقات، التصادمات، استكمال R4.8، قيود SQLite، الاستعادة المنطقية والكاش. |
| `independent-api-repository/tests/release-manifest-r48-regression.test.js` | تعديل | اعتماد هوية R4.9 والتحقق من بيان الموارد وبقاء جسر الترحيل القديم. |
| `database/sqlite/README_AR.md` | تعديل | تحديث شرح المخطط والاستيراد والنسخ والقيود والأداء إلى R4.9. |

## التوثيق المضاف

- `docs/releases/V9.4.5_R4.9/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.5_R4.9/FILE_CHANGE_LIST_AR.md`
- `docs/releases/V9.4.5_R4.9/ROADMAP_UPDATE_AR.md`
- `docs/releases/V9.4.5_R4.9/TEST_RESULTS_AR.md`
- `README_APPLY_V9_4_5_R4_9_AR.md`
- `COMMIT_V9_4_5_R4_9.txt`

## الملفات المحذوفة

لا يوجد. لم يُحذف أي ملف من المشروع.

## ملفات لم يتم تغييرها عمدًا

- `sw.js`: بقي عامل الخدمة الثابت كما هو للحفاظ على جسر التوافق والترحيل للعملاء المثبتين من إصدارات أقدم. التحديثات المرجعية للموارد أُجريت عبر `release.json` وروابط الأصول ونسخة العامل المخصص.
- ملفات قاعدة الترخيص المحلية المستقلة: لم ينفذ المستورد أي تغيير عليها.
- ملفات schema السابقة v1–v6: بقيت كما هي كسجل تاريخي للترحيلات.
