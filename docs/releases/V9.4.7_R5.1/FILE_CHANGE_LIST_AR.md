# قائمة الملفات — Bakry ERP V9.4.7 R5.1

مقارنة مباشرة بين مجلد المشروع الأساسي `Bakry_ERP_V9_4_6_R5_0_Full_Project` وحزمة الإصدار الجديدة.

## 1. الملفات المستبدلة / المعدّلة (34)

### أ. التحديث والكاش وهوية الإصدار (7)

1. `sw.js` — تحديث جسر التوافق، ومطابقة علامة تقرير العامل المنتظر للإصدار V9.4.7، وإرسال سبب الفشل على الرسائل.
2. `js/platform/release-updater.js` — دعم الترقية اليدوية القديمة والجديدة، والانتظار الآمن للعامل المنتظر وتغيير التحكم.
3. `js/platform/service-worker-registration.js` — تحديث مرجع الإصدار والكاش.
4. `js/core/app-release.js` — الإصدار المركزي V9.4.7 R5.1.
5. `release.json` — هوية الإصدار، الفاتورة، الكاش، بروتوكول SQLite، وملاحظات الإصدار وبصمات الموارد.
6. `manifest.webmanifest` — تحديث مراجع أيقونات PWA.
7. `css/release-updater.css` — تحديث مرجع الإصدار في ملف تنسيق نافذة التحديث.

### ب. شاشة الدخول والتشغيل المحلي (5)

8. `index.html` — إزالة أزرار إعادة محاولة قاعدة البيانات والتفعيل السحابي، والإبقاء على تفعيل الاشتراك المحلي.
9. `js/core/app-startup.js` — إزالة معالج الزر فقط مع الاحتفاظ بالاستعادة الآلية المحدودة لمالك SQLite ورسالة التشخيص.
10. `js/platform/local-runtime-policy.js` — تحديث مرجع الإصدار مع استمرار فرض وضع التشغيل المحلي.
11. `js/modules/local-license.js` — تحديث مرجع الإصدار؛ لا تغيير في منطق الترخيص أو تخزينه.
12. `js/platform/local-session-coordinator.js` — تحديث مرجع الإصدار؛ لا تغيير في سياسة الجلسة.

### ج. محرك SQLite والنسخ الاحتياطي والوحدات (16)

13. `js/backup-import-compat.js`
14. `js/backup/local-backup-engine.js`
15. `js/data/moto-db-storage-adapter.js`
16. `js/data/sqlite-db.dedicated-worker.js`
17. `js/data/sqlite-domain-schema-catalog.js`
18. `js/data/sqlite-extension-registration.js`
19. `js/data/sqlite-json-merge-import.js`
20. `js/data/sqlite-license-repository.js`
21. `js/data/sqlite-page-data-router.js`
22. `js/data/sqlite-page-repository-bindings.js`
23. `js/data/sqlite-repository-runtime.js`
24. `js/data/sqlite-runtime-bridge.js`
25. `js/excel-export-worker.js`
26. `js/modules/sales.js` — تحديث الإصدار الاحتياطي المطبوع على الفاتورة.
27. `js/modules/settings.js`
28. `js/platform/pwa-install.js`

تم تحديث مراجع البناء والكاش في هذه الملفات فقط؛ لم يتغير Schema v7 أو SQLite RPC Protocol 13.

### د. الاختبارات المعدّلة (6)

29. `independent-api-repository/tests/auth-reload-and-new-tab-legacy-behavior.test.js`
30. `independent-api-repository/tests/local-license-v9387.test.js` — أصبح يتحقق من بقاء زر التفعيل المحلي وغياب زر السحابي.
31. `independent-api-repository/tests/login-ui-regression.test.js` — أصبح يتحقق من موضع رسالة الخطأ بعد زر التفعيل المحلي.
32. `independent-api-repository/tests/release-manifest-r48-regression.test.js` — تحديث تحقق هوية الإصدار وجسر التوافق.
33. `independent-api-repository/tests/sqlite-r46-safe-clear-startup.test.js` — التحقق من الاستعادة الآلية دون زر يدوي.
34. `independent-api-repository/tests/sqlite-r48-lossless-json-import-and-release.test.js` — تحديث تحقق الإصدار المركزي.

## 2. الملفات الجديدة (8)

1. `independent-api-repository/tests/v947-universal-update-bridge-and-local-login-ui.test.js` — 5 اختبارات جديدة لجسر التحديث، شاشة الدخول، والاستقرار.
2. `docs/releases/V9.4.7_R5.1/IMPLEMENTATION_REPORT_AR.md`
3. `docs/releases/V9.4.7_R5.1/FILE_CHANGE_LIST_AR.md`
4. `docs/releases/V9.4.7_R5.1/ROADMAP_UPDATE_AR.md`
5. `docs/releases/V9.4.7_R5.1/TEST_RESULTS_AR.md`
6. `docs/releases/V9.4.7_R5.1/FILE_CHANGE_MANIFEST.json`
7. `README_APPLY_V9_4_7_R5_1_AR.md`
8. `COMMIT_V9_4_7_R5_1.txt`

## 3. الملفات المحذوفة

**لا توجد ملفات محذوفة (0).** لم يُحذف أي ملف تشغيل أو قاعدة بيانات أو سجل ترخيص.

## 4. الملخص

| التصنيف | العدد |
|---|---:|
| مستبدلة / معدّلة | 34 |
| جديدة | 8 |
| محذوفة | 0 |
| إجمالي المسارات المتأثرة | 42 |
