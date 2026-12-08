# Bakry ERP V9.3.99 R4.3 — قائمة الملفات

خط الأساس: V9.3.98 R4.2 Full Project.

## الملفات المستبدلة (25)

- `index.html` — تحديث رقم الإصدار ومراجع الملفات وإضافة مؤشر حالة حي لسجل العمليات وتقرير حجم SQLite المرئي للمستخدم.
- `manifest.webmanifest` — تحديث مراجع موارد PWA إلى R4.3.
- `sw.js` — رفع مساحة الكاش ومراجع الموارد للإصدار R4.3.
- `database/sqlite/README_AR.md` — توثيق نموذج مالك SQLite المشترك بين التبويبات وحدود المشاركة المحلية/الشبكية.
- `js/platform/service-worker-registration.js` — تحديث هوية التحديث وإعادة تحميل نظيفة لمراجع R4.3.
- `js/platform/local-runtime-policy.js` — تحديث هوية إصدار سياسة التشغيل المحلي.
- `js/core/app-release.js` — تحديث الإصدار المركزي إلى V9.3.99.
- `js/modules/auth.js` — تسجيل الخروج في سجل التدقيق قبل إنهاء الجلسة.
- `js/modules/settings.js` — توحيد توقيت نسختي JSON وSQLite وإظهار تقرير حجم SQLite وصفحات التخزين والمساحة القابلة للاسترداد بعد التحقق.
- `js/modules/audit.js` — تحديث سجل العمليات تلقائيًا من أحداث SQLite مع polling محدود أثناء نشاط الصفحة وعرض حالة الاتصال والترتيب الزمني.
- `js/modules/auth-login-controller.js` — تسجيل نجاح وفشل الدخول بصورة صريحة وانتظار حفظ حدث الدخول.
- `js/modules/sales.js` — تحديث إصدار الفاتورة إلى V9.3.99.
- `js/backup/local-backup-engine.js` — الاحتفاظ ببيان تحقق صغير بدل تضمين جسم JSON كاملًا داخل قاعدة الأعمال، مع إبقاء ملف JSON الكامل كنسخة منفصلة.
- `js/backup/sqlite-backup-engine.js` — تمرير وقت مشترك لتسمية JSON وSQLite وقراءة إحصاءات التخزين بعد التصدير والتحقق.
- `js/data/sqlite-db.dedicated-worker.js` — تحديث البروتوكول إلى 9 وإضافة إحصاءات page_size/page_count/freelist_count وضغط VACUUM مشروط بالصفحات الحرة وفحص integrity قبل التصدير.
- `js/data/sqlite-page-data-router.js` — تحديث هوية الإصدار المعروضة للأنظمة.
- `js/data/moto-db-records.js` — إضافة سجل تدقيق ذري لعمليات CRUD والدفعات والتحصيل، وسجل مستقل لكل قسط في التحصيل الجماعي ضمن نفس معاملة SQLite.
- `js/data/sqlite-runtime-bridge.js` — إتاحة مالك Worker واحد لكل origin مع BroadcastChannel RPC للتبويبات الأخرى، وبث تغييرات SQLite وإعادة انتخاب مالك عند إغلاق التبويب المالك.
- `js/data/sqlite-repository-runtime.js` — تحديث هوية إصدار طبقة Repository.
- `js/data/moto-db-storage-adapter.js` — تحديث عقد موصل MotoDB إلى R4.3 مع إبقاء SQLite-only.
- `js/data/sqlite-extension-registration.js` — تحديث رقم إصدار عقد تسجيل الأنظمة المستقبلية.
- `js/data/moto-db-core.js` — قبول حالة shared-owner للتابع مع بقاء قفل Web Lock لدى مالك واحد فقط.
- `js/data/sqlite-page-repository-bindings.js` — تحديث fallback release في ربط الصفحات.
- `js/data/sqlite-domain-schema-catalog.js` — تحديث هوية الإصدار مع إبقاء المخطط v5 دون ترحيل جديد.
- `js/data/sqlite-license-repository.js` — تحديث توثيق وهوية الإصدار مع الإبقاء على عزل قاعدة الترخيص عن قاعدة الأعمال.

## الملفات الجديدة (10)

- `independent-api-repository/tests/sqlite-worker-lifecycle-r43.test.js` — اختبارات دورة حياة العامل والترخيص وإعادة الاتصال مع الإصدار الجديد.
- `independent-api-repository/tests/sqlite-r43-tab-audit-backup.test.js` — اختبارات تعدد التبويبات والتدقيق الحي والتحصيل الجماعي وإحصاءات النسخ الاحتياطي.
- `independent-api-repository/tests/sqlite-r43-six-fixes.test.js` — توسيع اختبارات القبول السابقة للتأكد من بقاء إصلاحات SQLite السابقة متوافقة مع R4.3.
- `independent-api-repository/tests/sqlite-r43-production.test.js` — اختبارات قبول إنتاجية محدثة لهوية R4.3 ومصادر SQLite والكاش.
- `docs/releases/V9.3.99_R4.3/COMMIT_MESSAGE.txt` — رسالة Commit المقترحة.
- `docs/releases/V9.3.99_R4.3/FILE_CHANGE_LIST_AR.md` — قائمة الملفات المنظمة حسب المجلد.
- `docs/releases/V9.3.99_R4.3/FILE_CHANGE_MANIFEST.json` — هذا البيان التفصيلي لبصمات ومسارات التغييرات.
- `docs/releases/V9.3.99_R4.3/IMPLEMENTATION_REPORT_AR.md` — تقرير التنفيذ وحدود الاعتماد.
- `docs/releases/V9.3.99_R4.3/ROADMAP_UPDATE_AR.md` — تحديث خارطة المراحل المتبقية.
- `docs/releases/V9.3.99_R4.3/TEST_RESULTS.txt` — نتائج الاختبارات الآلية.

## الملفات المحذوفة (3)

- `independent-api-repository/tests/sqlite-worker-lifecycle-r42.test.js` — أُعيدت تسمية اختبارات R4.2 إلى R4.3 بعد ترقية توقعات الإصدار والبروتوكول.
- `independent-api-repository/tests/sqlite-r42-six-fixes.test.js` — أُعيدت تسمية اختبارات R4.2 إلى R4.3 بعد ترقية توقعات الإصدار والبروتوكول.
- `independent-api-repository/tests/sqlite-r42-production.test.js` — أُعيدت تسمية اختبارات R4.2 إلى R4.3 بعد ترقية توقعات الإصدار والبروتوكول.

الإجمالي: 25 مستبدل + 10 جديد + 3 محذوف = 38 مسارًا متأثرًا.
