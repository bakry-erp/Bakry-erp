# تفاصيل ملفات Bakry ERP V9.3.84

مصدر المقارنة: ملف المشروع الكامل الذي رفعه المستخدم `Bakry_ERP_V9_3_83_B5_1_Database_Name_Fix.zip`. تمت مقارنة محتويات مجلد الإصدار الحالي بالنسخة الأصلية ملفًا بملف.

## الملفات المعدلة (32 ملفًا)

| المسار | سبب التعديل |
|---|---|
| `independent-api-repository/tests/sqlite-clean-engine-foundation.test.js` | تحديث اختبار توافق طبقة VFS الجديدة وضمان أن fallback الأولي يقتصر على Probe المعزولة. |
| `independent-api-repository/tests/sqlite-page-integration-b4.test.js` | تحديث توقعات إصدار ربط الصفحات إلى V9.3.84. |
| `independent-api-repository/tests/sqlite-repository-core.test.js` | تحديث توقعات مراجع Schema وRegistry وRepository والكاش إلى 9.3.84. |
| `independent-api-repository/tests/sqlite-runtime-bridge.test.js` | تحديث توقعات مراجع Bridge وWorker في صفحات HTML والكاش إلى 9.3.84. |
| `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js` | تحديث توقعات الإصدار المركزي إلى V9.3.84. |
| `independent-api-repository/tests/sqlite-stage-b5-core-tests.test.js` | تحديث اختبارات ربط صفحة B5.1 بهوية الإصدار والعامل والكاش إلى V9.3.84. |
| `independent-api-repository/tests/sqlite-stage3d-diagnostics.test.js` | تحديث توقعات مراجع Worker وBridge وصفحة التشخيص إلى 9.3.84. |
| `independent-api-repository/tests/sqlite-stage3f-cross-device-runtime.test.js` | تحديث توقعات الهوية والكاش الخاصة بتشخيص التشغيل عبر الأجهزة إلى V9.3.84. |
| `independent-api-repository/tests/sqlite-stage3g-desktop-3i.test.js` | تحديث توقعات مرجع التشخيص/الكاش إلى V9.3.84. |
| `independent-api-repository/tests/sqlite-stage3g-multitab-local.test.js` | تحديث توقعات مراجع Bridge/Worker والتشخيص متعدد التبويبات إلى 9.3.84. |
| `independent-api-repository/tests/sqlite-stage4-migration-planner.test.js` | تحديث توقعات هوية Worker وBridge إلى 9.3.84. |
| `independent-api-repository/tests/sqlite-stage5b-worker-version-handshake.test.js` | تحديث توقعات هوية العامل ومصافحة الإصدار إلى 9.3.84. |
| `independent-api-repository/tests/sqlite-typed-repository.test.js` | تحديث اختبارات مرجع الإصدار والكاش إلى V9.3.84. |
| `independent-api-repository/tests/v9372-release-centralization-and-stage5c-progress.test.js` | تحديث اختبارات مركزية الإصدار ومراجع الكاش إلى V9.3.84. |
| `independent-api-repository/tests/v9373-auth-restore-fail-open.test.js` | تحديث اختبار ترابط الإصدار المركزي وكاش Service Worker إلى V9.3.84. |
| `independent-api-repository/tests/v9374-release-root-dom-regression.test.js` | تحديث اختبارات هوية الإصدار وDOM إلى V9.3.84. |
| `index.html` | تحديث مراجع Bridge وWorker وModules وملفات SQLite وأرقام cache-busting إلى V9.3.84. |
| `js/core/app-release.js` | رفع رقم الإصدار المركزي الظاهر إلى V9.3.84. |
| `js/data/sqlite-business-module-catalog.js` | تحديث مرجع الإصدار/الكاش لكتالوج وحدات الأعمال. |
| `js/data/sqlite-db.dedicated-worker.js` | استخدام محول VFS التكيفي، وتقييد fallback الأولي بقاعدة B5.1 المعزولة، وإرفاق بيانات المحركات المتاحة وتشخيص OPFS بالتقرير. |
| `js/data/sqlite-domain-schema-catalog.js` | تحديث مرجع الإصدار/الكاش لفهرس مخطط النطاق. |
| `js/data/sqlite-page-data-router.js` | تحديث مرجع الإصدار/الكاش لموجه بيانات الصفحات. |
| `js/data/sqlite-page-integration-diagnostics.js` | تحديث مرجع الإصدار/الكاش للتشخيص دون تغيير نطاق التكامل. |
| `js/data/sqlite-page-repository-bindings.js` | تحديث مرجع الإصدار/الكاش لوحدة ربط الصفحات دون تغيير عقود ربط الصفحات. |
| `js/data/sqlite-repository-contracts.js` | تحديث مرجع الإصدار/الكاش لعقود Repository. |
| `js/data/sqlite-repository-runtime.js` | تحديث مرجع الإصدار/الكاش لمشغل Repository. |
| `js/data/sqlite-runtime-bridge.js` | تحديث هوية Bridge إلى 9.3.84 مع الحفاظ على بروتوكول الاتصال والإغلاق الحالي. |
| `js/data/sqlite-stage-b5-core-tests.js` | تحديث B5.1 لإظهار محرك VFS والمحاولات وبيانات تشخيص OPFS ضمن تقرير JSON. |
| `js/data/sqlite-storage-engine.js` | تحديث مرجع الإصدار في ترويسة المحرك فقط؛ لم يتغير عقد الكتابة التشغيلية. |
| `owner.html` | تحديث مرجع الإصدار المركزي ومراجع الملفات ذات الصلة إلى V9.3.84. |
| `sqlite-test.html` | تحديث مراجع صفحة تشخيص SQLite وتشغيل B5.1 إلى V9.3.84. |
| `sw.js` | تحديث اسم كاش Service Worker وإضافة ملف VFS adapter ومراجع ملفات SQLite الجديدة إلى قائمة CORE. |

## الملفات الجديدة (9 ملفات)

| المسار | سبب الإضافة |
|---|---|
| `Bakry_ERP_V9_3_84_PHASE_CONTINUATION_AND_ROADMAP_AR.md` | تحديث حالة B5.1 وخريطة B5.2 ثم B6–B10 حتى القبول النهائي. |
| `README_APPLY_V9_3_84_AR.md` | تعليمات تطبيق الإصدار وإجراء اختبار الكمبيوتر والهاتف وقراءة حقول تقرير B5.1. |
| `independent-api-repository/tests/sqlite-browser-vfs-adapter.test.js` | سبعة اختبارات لعقد محركات VFS، والـ fallback المحدود، وثبات ملف التعريف، وإغلاق مسار قاعدة SQLite النظيفة أمام التبديل التلقائي. |
| `js/data/sqlite-browser-vfs-adapter.js` | طبقة منفصلة لاكتشاف محركات SQLite OPFS واختيار المتاح، وتثبيت الاختيار على مستوى Origin، ومنع التحول الصامت إلى مخزن مادي مختلف، مع Probe تشخيصي آمن لـ OPFS. |
| `release-notes/BAKRY_ERP_V9_3_84_BROWSER_COMPATIBILITY_B5_1_REPORT_AR.md` | تقرير التنفيذ الفني وحدود الاختبارات وقرارات السلامة. |
| `release-notes/BAKRY_ERP_V9_3_84_FILE_CHANGE_DETAILS_AR.md` | جدول عربي تفصيلي لكل ملف معدل أو جديد أو محذوف. |
| `release-notes/BAKRY_ERP_V9_3_84_FILE_CHANGE_MANIFEST.json` | ملف جديد. |
| `release-notes/BAKRY_ERP_V9_3_84_TEST_RESULTS.txt` | السجل الرقمي لنتائج الاختبارات الآلية وفحوص الصياغة والاختبارات الميدانية غير المنفذة. |
| `release-notes/COMMIT_V9_3_84.txt` | حفظ رسالة Commit المقترحة لهذا الإصدار. |

## الملفات المحذوفة

**لا توجد ملفات محذوفة.** تم الإبقاء على ملف خريطة V9.3.83 كما هو، وإضافة خريطة V9.3.84 مستقلة.

## ملخص المقارنة

- المعدلة: 32 ملفًا.
- الجديدة: 9 ملفات.
- المحذوفة: صفر.
- لا يوجد ترحيل أو نسخ لبيانات IndexedDB.
- لا توجد تغييرات على قاعدة تشغيل المعرض أو MotoDB.
