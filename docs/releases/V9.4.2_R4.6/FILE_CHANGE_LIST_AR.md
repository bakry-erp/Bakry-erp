# قائمة تغييرات الملفات — V9.4.2 R4.6

الأساس: Bakry ERP V9.4.1 R4.5.

الإجمالي: **27 ملفًا مستبدلًا، 11 ملفًا جديدًا، 5 ملفات محذوفة/معاد تسميتها**. إجمالي المسارات البرمجية المتأثرة: 43 (ولا يشمل ملف البيان نفسه لتجنب الإشارة الدائرية إلى بصمته).

## الملفات المستبدلة (27)

- `index.html` — توحيد الإصدار ومراجع الكاش وإضافة زر إعادة محاولة بدء SQLite.
- `sw.js` — مساحة كاش جديدة V9.4.2 وإصدار البيان الاحتياطي.
- `manifest.webmanifest` — تحديث مراجع موارد PWA.
- `release.json` — الإصدار المركزي R4.6 وملخص الإصلاحات.
- `css/release-updater.css` — توحيد مرجع إصدار الكاش.
- `js/backup-import-compat.js` — تحديث مراجع الإصدار النشط.
- `js/excel-export-worker.js` — تحديث مراجع الإصدار النشط.
- `js/backup/local-backup-engine.js` — تحديث مراجع عامل تجزئة النسخ الاحتياطية.
- `js/modules/sales.js` — إصدار مركزي موحد في تذييل الفاتورة `V9.4.2`.
- `js/modules/settings.js` — توضيح مرحلة فشل المسح ورسالة الخطأ، مع إبقاء إنشاء نسختي SQLite وJSON قبل الحذف.
- `js/modules/local-license.js` — تحديث مراجع الإصدار النشط دون تغيير مخزن الترخيص.
- `js/core/app-startup.js` — إزالة مهلة الصفحة 18 ثانية وإضافة إعادة محاولة تهيئة SQLite.
- `js/core/app-release.js` — الإصدار المركزي `V9.4.2 R4.6`.
- `js/platform/release-updater.js` — تحديث مرجع الإصدار النشط.
- `js/platform/service-worker-registration.js` — تحديث هوية إعادة التحميل بعد تبديل Service Worker.
- `js/platform/pwa-install.js` — تحديث مراجع الإصدار النشط.
- `js/platform/local-runtime-policy.js` — تحديث مراجع الإصدار النشط.
- `js/data/sqlite-extension-registration.js` — تحديث هوية واجهة تسجيل إضافات SQLite.
- `js/data/sqlite-license-repository.js` — تحديث مراجع الإصدار النشط دون تغيير قاعدة الترخيص.
- `js/data/sqlite-domain-schema-catalog.js` — تحديث مراجع الإصدار النشط.
- `js/data/sqlite-repository-runtime.js` — تحديث مراجع الإصدار النشط.
- `js/data/sqlite-page-data-router.js` — تحديث هوية موجّه بيانات الصفحات.
- `js/data/sqlite-db.dedicated-worker.js` — تحديث هوية Worker والكاش وإبقاء قاعدة الترخيص مستقلة.
- `js/data/sqlite-storage-engine.js` — ترتيب حذف الجداول حسب علاقات المفاتيح الأجنبية من التابع إلى الأصل داخل معاملة ذرية.
- `js/data/sqlite-page-repository-bindings.js` — تحديث مراجع الإصدار النشط.
- `js/data/sqlite-runtime-bridge.js` — تحديث هوية Bridge إلى Worker Build الجديد.
- `js/data/moto-db-storage-adapter.js` — تحديث مراجع الإصدار النشط.

## الملفات الجديدة (11)

- `independent-api-repository/tests/sqlite-r46-safe-clear-startup.test.js` — أربع اختبارات جديدة للمسح الآمن وحماية الاشتراك وإعادة المحاولة.
- `independent-api-repository/tests/sqlite-r46-auth-update.test.js` — اختبارات الإصدار وتحديثه اليدوي.
- `independent-api-repository/tests/sqlite-r46-production.test.js` — اختبارات الإنتاج والكاش وعقود SQLite.
- `independent-api-repository/tests/sqlite-r46-six-fixes.test.js` — اختبارات الإصدار والعمليات العلائقية.
- `independent-api-repository/tests/sqlite-r46-tab-audit-backup.test.js` — اختبارات التبويبات والتدقيق والنسخ الاحتياطي.
- `independent-api-repository/tests/sqlite-worker-lifecycle-r46.test.js` — اختبارات دورة حياة Worker والكاش.
- `docs/releases/V9.4.2_R4.6/COMMIT_MESSAGE.txt` — رسالة Commit المعتمدة.
- `docs/releases/V9.4.2_R4.6/IMPLEMENTATION_REPORT_AR.md` — تقرير الإصلاحات والتنفيذ وحدود الاختبار.
- `docs/releases/V9.4.2_R4.6/FILE_CHANGE_LIST_AR.md` — هذه القائمة.
- `docs/releases/V9.4.2_R4.6/ROADMAP_UPDATE_AR.md` — خارطة المراحل المتبقية.
- `docs/releases/V9.4.2_R4.6/TEST_RESULTS.txt` — نتائج الاختبارات.

## الملفات المحذوفة / التي أعيدت تسميتها (5)

هذه ملفات اختبارات R4.5 التي نُقلت إلى أسماء R4.6 بعد تحديث توقعات الإصدار، وليست ملفات تشغيل أو بيانات:

- `independent-api-repository/tests/sqlite-r45-auth-update.test.js`
- `independent-api-repository/tests/sqlite-r45-production.test.js`
- `independent-api-repository/tests/sqlite-r45-six-fixes.test.js`
- `independent-api-repository/tests/sqlite-r45-tab-audit-backup.test.js`
- `independent-api-repository/tests/sqlite-worker-lifecycle-r45.test.js`

## لا توجد تغييرات على بيانات التشغيل

لا توجد قواعد بيانات أو نسخ احتياطية أو سجلات عملاء أو مبيعات أو أقساط ضمن الملفات المحذوفة. قاعدة الأعمال ومخططها وقاعدة الترخيص مستقلة ولم تتغير.
