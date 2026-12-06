# تقرير بناء الإصدار Bakry ERP V9.3.88

**حالة البناء:** Build Candidate 1 — جاهز للفحص الميداني، وليس اعتماداً نهائياً بعد.  
**النسخة الأساسية:** Bakry ERP V9.3.87.  
**المحرك التشغيلي:** MotoDB / IndexedDB.  
**SQLite Live Writes:** مغلقة كما كانت.  
**النطاق:** لا تغيير في تشغيل الخدمات السحابية ولا مزامنة؛ لا Neon ولا Cloudflare في هذا البناء.

## 1. ما تم تنفيذه في هذا البناء

### أ. واجهة إدارة الاشتراكات `owner.html` كتطبيق PWA
- إضافة Manifest مستقل باسم Bakry License Manager، بمعرّف وبدء تشغيل خاصين بصفحة `owner.html`.
- تجهيز أيقونات 192 و512 وMaskable وApple Touch Icon.
- إضافة زر تثبيت داخل الصفحة.
- دعم حدث التثبيت في Chrome/Edge على Android وWindows، مع شاشة إرشاد يدوية لـ iPhone/Safari عند استخدام «مشاركة ← إضافة إلى الشاشة الرئيسية».
- إضافة بيانات Apple Web App وتهيئة Service Worker الموجود دون إنشاء Service Worker متعارض.
- إضافة fallback لكاش `owner.html` عند انقطاع الاتصال بعد زيارة الصفحة وتخزينها.
- ضبط الواجهة الجديدة على الشاشات الصغيرة.

**حدود الوظيفة في هذه النسخة:** `owner.html` الحالية لا تزال لوحة الإدارة السحابية الموجودة بالمشروع. أُضيف توضيح صريح بأن تراخيص المحلي منفصلة عنها. لم تتم إضافة شاشة إدارة محلية جديدة أو نقل المفتاح الخاص إلى المتصفح. عمليات إدارة الاشتراكات داخل اللوحة تتطلب اتصالاً بخدمة الإدارة الحالية؛ تثبيت الصفحة لا يجعل عمليات الخادم تعمل دون إنترنت.

### ب. إصلاح تصدير JSON
- معالجة سبب `ReferenceError: driver is not defined` في Worker التصدير.
- فحص الجداول المطلوبة مباشرة من `db.objectStoreNames` بعد فتح IndexedDB، بدلاً من استعمال `driver` قبل إنشائه.
- يظل إنشاء الـ driver بعد نجاح فتح قاعدة البيانات.
- عند نقص جدول مطلوب، يغلق Worker مقبض قاعدة البيانات ويرفض إنشاء ملف غير مكتمل.

### ج. تقوية استيراد JSON المحلي
- إضافة وحدة مستقلة `backup-import-coordinator.js`.
- عندما لا تكون جلسة CloudSync نشطة، يستخدم الاستيراد قفل كتابة محلياً حصرياً يطابق قفل تعديلات MotoDB بين التبويبات.
- مهلة انتظار القفل 5 دقائق، مع إيقاف العملية قبل بدء الكتابة عند تعذر الحصول على القفل.
- في المتصفحات التي لا تدعم Web Locks، يستخدم مسار IndexedDB lease الموجود للتنسيق المحلي؛ لا يبدأ هذا المسار أي اتصال سحابي.
- إضافة تدقيق للأعداد لكل مخزن: العدد قبل الاستيراد + السجلات التي أضيفت = العدد الفعلي بعده.
- الاستيراد يظل دمجاً غير هدّام: لا يمسح السجلات الحالية ولا يستبدل قاعدة التشغيل كاملة.

**حد معروف يجب إغلاقه قبل الاعتماد النهائي:** هذه النسخة لم تحول عملية دمج JSON إلى معاملة ذرية واحدة تشمل كل الجداول. إذا فشل Batch متأخر فقد تكون بعض السجلات الجديدة من الملف قد أضيفت قبل ظهور الخطأ، مع بقاء السجلات القديمة دون حذف. يلزم استكمال سجل تراجع (rollback journal) واختباره في مرحلة استعادة مستقلة قبل اعتبار الاستعادة ذرية بالكامل.

### د. حفظ الموردين والضامنين
- فصل نتيجة الحفظ الأساسية عن النسخ الاحتياطي التلقائي اللاحق؛ فشل النسخ الاحتياطي بعد نجاح الكتابة لا يعرض للمستخدم رسالة مضللة تفيد بأن الحفظ نفسه فشل.
- تحديث رسالة الضامن لتوضح سبب فشل الحفظ الفعلي.
- مسار تعديل الموردين لا يتوقف بعد الآن لمجرد غياب تقرير Stage 5C، لأن Stage 5C تدقيق SQLite للقراءة فقط وليس شرطاً لكتابة البيانات التشغيلية عبر MotoDB.
- قبل حفظ بيانات الموردين، يتحقق المسار من أن محرك التشغيل النشط هو IndexedDB؛ يرفض التعديل إذا ظهر محرك آخر، ولا يكتب إلى SQLite.
- لم يتم تغيير محرك MotoDB ولا فتح SQLite Live Writes.

### هـ. هوية الإصدار والكاش
- تحديث رقم الإصدار المركزي إلى `V9.3.88`.
- توحيد هوية نسخة SQLite Bridge وDedicated Worker وفحوصات B5 مع الإصدار الجديد، دون تغيير وضع الكتابة.
- تحديث مراجع الصفحات والوحدات التي تغيرت.
- إنشاء كاش جديد `bakry-erp-local-v9388` وتحديث قائمة ملفات Service Worker.
- إضافة ملفات واجهة الإدارة وأيقوناتها ووحدة القفل الجديدة إلى Precache.

## 2. الفصل المحلي والسحابي

- واجهة `owner.html` موضحة الآن باعتبارها لوحة الاشتراكات السحابية الحالية فقط.
- نظام التراخيص المحلي داخل Bakry ERP يظل مستقلاً، وملف أداة إصدار التراخيص الحالي لم يتم تغييره.
- لا يوجد دمج تلقائي لسجلات المحلي مع السحابي، ولا إرسال لبيانات الترخيص المحلي من هذه الصفحة.
- **المتبقي:** إنشاء واجهة إدارية فعلية ذات مسارين منفصلين (محلي/سحابي) داخل `owner.html`، مع سجل مستقل دائم لكل مسار وتصدير Excel وإصدار محلي آمن. هذا لم يكتمل في Build 1؛ لا يجوز تضمين المفتاح الخاص داخل ملفات المتصفح أو العملاء.

## 3. الاختبارات المنفذة

تم تشغيل مجموعة الاختبارات الكاملة داخل `independent-api-repository`:

- إجمالي الاختبارات: **550**.
- ناجح: **548**.
- فاشل: **0**.
- متخطى: **2**.

وشملت اختبارات الانحدار الجديدة/المحدثة:
- تحقق Manifest وأيقونات PWA وصفحة `owner.html`.
- سلوك `openDatabase` في Worker واختبار رفض قاعدة ينقصها جدول.
- مسار القفل المحلي لاستيراد JSON وتدقيق الأعداد.
- فصل Stage 5C عن كتابة الموردين عبر MotoDB.
- رسائل حفظ الموردين والضامنين بعد نجاح الكتابة.
- تزامن رقم الإصدار المركزي وBridge وWorker والكاش.

كما تم فحص صياغة ملفات JavaScript المتغيرة، والتحقق من وجود كل الملفات الموجودة في Precache (160 مرجعاً) وعدم وجود مرجع مفقود.

**ما لم يتم اختباره ميدانياً:** التثبيت الفعلي على Android وiPhone وWindows، الدخول الفعلي إلى `owner.html` من النشر، وتصدير/استيراد قاعدة معرض حقيقية، وإضافة/تعديل مورد وضامن من واجهة المستخدم. الاختبارات الآلية لا تُعد بديلاً عن هذه الاختبارات.

## 4. الملفات المستبدلة

- `css/owner.css`
- `independent-api-repository/tests/local-license-v9387.test.js`
- `independent-api-repository/tests/login-ui-regression.test.js`
- `independent-api-repository/tests/sqlite-clean-engine-foundation.test.js`
- `independent-api-repository/tests/sqlite-page-integration-b4.test.js`
- `independent-api-repository/tests/sqlite-repository-core.test.js`
- `independent-api-repository/tests/sqlite-runtime-bridge.test.js`
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js`
- `independent-api-repository/tests/sqlite-stage-b5-core-tests.test.js`
- `independent-api-repository/tests/sqlite-stage-b52-stability-tests.test.js`
- `independent-api-repository/tests/sqlite-stage3d-diagnostics.test.js`
- `independent-api-repository/tests/sqlite-stage3f-cross-device-runtime.test.js`
- `independent-api-repository/tests/sqlite-stage3g-desktop-3i.test.js`
- `independent-api-repository/tests/sqlite-stage3g-multitab-local.test.js`
- `independent-api-repository/tests/sqlite-stage4-migration-planner.test.js`
- `independent-api-repository/tests/sqlite-stage5b-worker-version-handshake.test.js`
- `independent-api-repository/tests/sqlite-stage5c-global-data-consistency.test.js`
- `independent-api-repository/tests/sqlite-typed-repository.test.js`
- `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js`
- `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js`
- `independent-api-repository/tests/v9326-tenant-defaults-isolation.test.js`
- `independent-api-repository/tests/v9327-outbox-ownership.test.js`
- `independent-api-repository/tests/v9333_import_batch_and_deadline.test.js`
- `independent-api-repository/tests/v9335-cloud-connection-regression.test.js`
- `independent-api-repository/tests/v9340-tenant-login-diagnostic-stage.test.js`
- `independent-api-repository/tests/v9351-database-export-repair.test.js`
- `independent-api-repository/tests/v9372-release-centralization-and-stage5c-progress.test.js`
- `independent-api-repository/tests/v9373-auth-restore-fail-open.test.js`
- `independent-api-repository/tests/v9374-release-root-dom-regression.test.js`
- `index.html`
- `js/core/app-release.js`
- `js/data/global-data-consistency.js`
- `js/data/sqlite-browser-vfs-adapter.js`
- `js/data/sqlite-business-module-catalog.js`
- `js/data/sqlite-db.dedicated-worker.js`
- `js/data/sqlite-domain-schema-catalog.js`
- `js/data/sqlite-page-data-router.js`
- `js/data/sqlite-page-integration-diagnostics.js`
- `js/data/sqlite-page-repository-bindings.js`
- `js/data/sqlite-repository-contracts.js`
- `js/data/sqlite-repository-runtime.js`
- `js/data/sqlite-runtime-bridge.js`
- `js/data/sqlite-stage-b5-core-tests.js`
- `js/data/sqlite-stage-b52-stability-probe.js`
- `js/data/sqlite-stage-b52-stability-tests.js`
- `js/data/sqlite-storage-engine.js`
- `js/excel-export-worker.js`
- `js/modules/guarantors.js`
- `js/modules/settings.js`
- `js/modules/suppliers.js`
- `owner.html`
- `sqlite-test.html`
- `sw.js`

## 5. الملفات الجديدة

- `icons/owner-apple-touch-icon.png`
- `icons/owner-icon-192.png`
- `icons/owner-icon-512-maskable.png`
- `icons/owner-icon-512.png`
- `independent-api-repository/tests/v9388-release-pwa-backup-fixes.test.js`
- `js/backup/backup-import-coordinator.js`
- `js/owner/pwa-install.js`
- `owner.manifest.webmanifest`
- `RELEASE_REPORT_V9.3.88_AR.md` (هذا التقرير)

## 6. الملفات المحذوفة

- لا يوجد.

## 7. مراحل المشروع المتبقية حتى الإنهاء

| المرحلة | الحالة الحالية | المطلوب قبل الإغلاق |
|---|---|---|
| B1–B3 | مكتملة وفق التقارير السابقة | لا تغيير؛ الحفاظ على الاختبارات الحالية |
| B4 | اجتازت الفحص البنيوي سابقاً | إعادة تشغيل فحص قبول على Build 1 عند الفحص الميداني |
| B5.1 | اجتازت Probe معزولة سابقاً | إعادة فحص هوية Worker/Bridge بعد تحديث الإصدار |
| B5.2 | اجتازت 18/18 ميدانياً على V9.3.86 سابقاً | إعادة اختبار ميداني على V9.3.88؛ Live Writes تظل مغلقة |
| B5.3 / تدقيق الاتساق | غير مغلق | استكمال تقرير القراءة فقط وإعادة التحقق من مصادر البيانات |
| C1 — الاشتراكات | جزئية | واجهة Local/Cloud منفصلة فعلياً، سجلان مستقلان، Excel، منع التكرار، اختبار توقيع وقبول الكود. تبقى أداة الإصدار الحالية دون تعديل حتى قرار مستقل |
| C2 — Offline / Session | مفتوحة للاعتماد | اختبار Reload والتبويب الجديد وفق مرجع V9.3.67 مع الحفاظ على إصلاحات V9.3.76، وفحص فتح البرنامج دون إنترنت وثبات Mobile UI |
| D — التحديث الآمن | لم تغلق | التحقق من الحزمة والتوقيع والإصدار والملفات، التثبيت المرحلي والرجوع التلقائي عند الفشل |
| E — Backup / Restore | جزئية | استكمال rollback journal، اختبار القفل والمهلة والعمليات الطويلة، شريط التقدم، مطابقة كل الجداول قبل/بعد الاستعادة |
| F — البيانات القديمة | لم تبدأ كمرحلة قبول | قياس ملفات JSON الفعلية؛ مطابقة الأعداد والإجماليات والعلاقات، وفحص سيناريوهات الشاسيه/الموتور/العميل والمبيعات المتكررة |
| G — الاختبارات النهائية | لم تعتمد ميدانياً | تسجيل نتائج Android/iPhone/Windows، حسابات المستخدمين والصلاحيات، كل العمليات الأساسية والتراجع بعد الفشل |
| H — Windows EXE | مؤجلة | تجهيز EXE/Installer بعد إغلاق المراحل السابقة، مع اختبار نسخ المتصفح وWindows 7/10/11 |

### متطلبات وظيفية لا تزال ضمن قائمة العمل
- إدارة الفروع: إضافة/تعديل/حذف وفرع افتراضي يحدده المستخدم.
- تعدد المستخدمين والجلسات دون فرض جلسة واحدة.
- الأقساط المرنة مع حفظ التعديلات اليدوية وتصحيح حساب المتبقي بعد التحصيل.
- توحيد التاريخ إلى DD/MM/YYYY والإدخال التلقائي للفواصل.
- تحسين أداء صفحة الأقساط والتحصيل والمبيعات والتقارير والتحديث الفوري دون Reload كامل.
- تغيير اسم المعرض في جميع المواضع، واستبدال صورة المعرض في الفاتورة باسمه النصي.
- النسخ الاحتياطي مع Progress واضح وخيار حذف بيانات مضبوط وآمن.

## 8. ضوابط مستمرة

- MotoDB يظل محرك التشغيل الفعلي.
- SQLite Live Writes تظل مغلقة.
- لا ترحيل تلقائي من IndexedDB إلى SQLite.
- لا حذف أو مساس ببيانات IndexedDB القديمة أو Storage الحالية.
- لا Neon أو Cloudflare R2 أو مزامنة سحابية في هذه المرحلة.
- أي صفحة تشغيلية جديدة داخل Bakry ERP يجب تسجيلها في Module Registry وربطها عبر Page Bindings بعقد Repository واضح، دون تعديل الأنظمة القديمة إلا لعلاقة وظيفية حقيقية.
- `owner.html` تطبيق إدارة مستقل عن صفحات تشغيل ERP، ولذلك لا يتصل مباشرة بقاعدة MotoDB أو SQLite التشغيلية.
- لا Commit أو Push إلى GitHub في هذا التسليم.

## 9. رسالة Commit المقترحة

`V9.3.88: owner PWA and data fixes`

(مقترح فقط؛ لم يتم تنفيذ Commit أو Push.)
