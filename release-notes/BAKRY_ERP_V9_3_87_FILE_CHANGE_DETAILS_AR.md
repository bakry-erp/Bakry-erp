# تفاصيل تغييرات الملفات — Bakry ERP V9.3.87

المقارنة تمت مباشرة بين ZIP الأصلي V9.3.86 ومجلد التسليم النهائي، وليس اعتماداً على أسماء ملفات أو تقارير سابقة.

- ملفات موجودة أُعدلت: **51**
- ملفات تطبيق/اختبار جديدة: **5**
- ملفات محذوفة: **0**
- ملفات توثيق وتسليم جديدة: **6**

## الملفات المعدلة

| الملف | سبب التعديل |
|---|---|
| `database/sqlite/schema-migrations.json` | تسجيل ترحيل SQLite v4 وبصمة SHA-256 الخاصة به كأحدث مخطط. |
| `independent-api-repository/tests/login-ui-regression.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-clean-engine-foundation.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-page-integration-b4.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-repository-core.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-runtime-bridge.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-stage-b5-core-tests.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-stage-b52-stability-tests.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-stage3d-diagnostics.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-stage3f-cross-device-runtime.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-stage3g-desktop-3i.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-stage3g-multitab-local.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-stage4-migration-planner.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-stage5b-worker-version-handshake.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/sqlite-typed-repository.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9326-tenant-defaults-isolation.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9327-outbox-ownership.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9333_import_batch_and_deadline.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9335-cloud-connection-regression.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9340-tenant-login-diagnostic-stage.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9351-database-export-repair.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9372-release-centralization-and-stage5c-progress.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9373-auth-restore-fail-open.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `independent-api-repository/tests/v9374-release-root-dom-regression.test.js` | تحديث توقعات الاختبارات الآلية لتطابق رقم الإصدار المركزي V9.3.87، ومخطط SQLite v4، وأعداد وحدات/صفحات/مخازن التسجيل والـ Cache؛ لا يغير تشغيل التطبيق أو البيانات. |
| `index.html` | تعديل أزرار الدخول وفصل تفعيل الترخيص المحلي عن إنشاء المنشأة السحابي، وإضافة شاشة التفعيل وحوار تغيير كلمة المرور وبطاقة إدارة محلية/شريط القراءة فقط وتحديث مراجع الأصول. |
| `js/core/app-permissions.js` | إعادة تطبيق قيود الترخيص المحلية بعد تحديث صلاحيات الدور حتى لا تعيد الواجهة إظهار أدوات الكتابة. |
| `js/core/app-release.js` | رفع مصدر الإصدار المركزي إلى V9.3.87 وتوحيد العلامة التي تعرض الإصدار. |
| `js/data/moto-db-records.js` | إضافة حاجز مركزي لعمليات MotoDB الكتابية وعمليات المسح الحساسة عند غياب ترخيص محلي صالح؛ مع عدم تفعيل SQLite كمزود تشغيل. |
| `js/data/sqlite-browser-vfs-adapter.js` | تحديث إصدار المكوّن/هوية التشخيص إلى V9.3.87 لعدم خلط ملفات Worker وBridge وRuntime والكاش بين الإصدارات. |
| `js/data/sqlite-business-module-catalog.js` | تسجيل موديول local-licenses مع writesEnabled=false حتى يظل مخططياً فقط. |
| `js/data/sqlite-db.dedicated-worker.js` | تحديث Build Version للعامل المخصص ليتطابق مع إصدار الواجهة والـ Bridge. |
| `js/data/sqlite-domain-schema-catalog.js` | إضافة مخزن local_licenses إلى سجل مخطط المجال. |
| `js/data/sqlite-page-data-router.js` | تحديث إصدار المكوّن/هوية التشخيص إلى V9.3.87 لعدم خلط ملفات Worker وBridge وRuntime والكاش بين الإصدارات. |
| `js/data/sqlite-page-integration-diagnostics.js` | تحديث إصدار المكوّن/هوية التشخيص إلى V9.3.87 لعدم خلط ملفات Worker وBridge وRuntime والكاش بين الإصدارات. |
| `js/data/sqlite-page-repository-bindings.js` | ربط بطاقة إدارة الاشتراك في Settings وشاشة التفعيل المحلية بموديول local-licenses عبر Page Bindings. |
| `js/data/sqlite-repository-contracts.js` | إعلان local_licenses ضمن مخازن Repository المسموح بها. |
| `js/data/sqlite-repository-runtime.js` | تحديث إصدار المكوّن/هوية التشخيص إلى V9.3.87 لعدم خلط ملفات Worker وBridge وRuntime والكاش بين الإصدارات. |
| `js/data/sqlite-runtime-bridge.js` | تحديث هوية إصدار Bridge إلى 9.3.87 لتوافق handshake مع Worker. |
| `js/data/sqlite-stage-b5-core-tests.js` | تحديث إصدار المكوّن/هوية التشخيص إلى V9.3.87 لعدم خلط ملفات Worker وBridge وRuntime والكاش بين الإصدارات. |
| `js/data/sqlite-stage-b52-stability-probe.js` | تحديث إصدار المكوّن/هوية التشخيص إلى V9.3.87 لعدم خلط ملفات Worker وBridge وRuntime والكاش بين الإصدارات. |
| `js/data/sqlite-stage-b52-stability-tests.js` | تحديث إصدار المكوّن/هوية التشخيص إلى V9.3.87 لعدم خلط ملفات Worker وBridge وRuntime والكاش بين الإصدارات. |
| `js/data/sqlite-storage-engine.js` | تحديث إصدار المكوّن/هوية التشخيص إلى V9.3.87 لعدم خلط ملفات Worker وBridge وRuntime والكاش بين الإصدارات. |
| `js/modules/auth-login-controller.js` | التحقق من حالة الترخيص قبل إتمام الدخول المحلي وتحديث واجهة الترخيص بعد الدخول؛ دون تعديل بروتوكول الدخول السحابي. |
| `js/modules/auth.js` | اعتماد كلمة المرور الافتراضية 123456 للدخول المحلي عند غياب ترخيص صالح، وإعادة التحقق من الترخيص عند بدء التشغيل وتبديل وضع الدخول؛ مع إبقاء تحقق الوضع السحابي على PWD_CONFIG. |
| `js/modules/settings.js` | منع عمليات تعديل الإعدادات ومسح البيانات وتغيير كلمات المرور في الوضع المحلي دون ترخيص صالح، وإتاحة إدارة الترخيص داخل صفحة الإعدادات الحالية. |
| `owner.html` | تحديث مراجع ملف الإصدار العام فقط؛ لم يتم تغيير تدفق لوحة المالك أو الاشتراكات السحابية. |
| `sqlite-test.html` | تحديث مرجع إصدار/كاش صفحة التشخيص لتطابق الإصدار الحالي. |
| `sw.js` | تحديث اسم Cache وإضافة ملفات الترخيص وCSS ومخطط SQLite v4 وتحديث نسخ الأصول المعدلة في قائمة CORE. |

## الملفات الجديدة الخاصة بالتطبيق والاختبارات

| الملف | الغرض |
|---|---|
| `css/local-licensing.css` | تنسيق شاشة التفعيل المحلية وحوار كلمة المرور وشريط القراءة فقط وبطاقة إدارة الترخيص. |
| `database/sqlite/schema-v4.sql` | ترحيل SQLite إضافي لإنشاء local_licenses وتسجيل المخزن/الموديول/الحقول وسياسة منع الحذف؛ الكتابة التشغيلية مغلقة. |
| `independent-api-repository/tests/local-license-v9387.test.js` | اختبارات مخطط v4 وتسجيل Page Bindings وسلامة مفتاح P-256 وأداة إصدار التراخيص وتوافق الإصدار والكاش. |
| `js/modules/local-license.js` | وحدة الترخيص المحلي: التحقق من التوقيع والتثبيت والانتهاء والساعة، التفعيل، وضع القراءة فقط، تغيير كلمة المرور الذاتية، وعرض حالة الإدارة. |
| `tools/issue-local-license.mjs` | أداة Node.js محلية لإصدار كود موقّع ومدته دائمة/سنوية/نصف سنوية/ربع سنوية/مخصصة؛ تتطلب المفتاح الخاص خارج المشروع. |

## ملفات التوثيق المضافة داخل الحزمة

- `release-notes/V9.3.87/README_APPLY_V9_3_87_AR.md`
- `release-notes/V9.3.87/BAKRY_ERP_V9_3_87_TEST_RESULTS.txt`
- `release-notes/V9.3.87/BAKRY_ERP_V9_3_87_PHASE_CONTINUATION_AND_ROADMAP_AR.md`
- `release-notes/V9.3.87/COMMIT_V9_3_87.txt`
- `release-notes/V9.3.87/BAKRY_ERP_V9_3_87_FILE_CHANGE_DETAILS_AR.md`
- `release-notes/V9.3.87/BAKRY_ERP_V9_3_87_FILE_CHANGE_MANIFEST.json`

## الملفات المحذوفة

لا يوجد. **0 ملف محذوف**.

## حدود التغيير

- لا تغيير في قواعد بيانات IndexedDB القديمة أو حذفها أو نقل بيانات منها.
- MotoDB باقٍ مزود التشغيل الحالي.
- SQLite v4 مسجلة Schema/Repository/Page Binding فقط؛ `writesEnabled=false` ولم تُفتح الكتابة التشغيلية.
- لا تعديل في منطق الاشتراك السحابي أو تدفق إنشاء المنشأة السحابي؛ تم تحديث مراجع الإصدار العامة والكاش فقط عند الحاجة.
- لم يتم تنفيذ Git Commit أو Push.
