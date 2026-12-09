# قائمة الملفات — V9.4.6 R5.0

تمت مقارنة ملفات المشروع الجديد مباشرةً بملفات خط الأساس V9.4.5 R4.9، وليس الاعتماد على قائمة يدوية فقط.

- ملفات موجودة تم تعديلها: **39**.
- ملفات جديدة: **7**.
- ملفات محذوفة: **0**.

## 1. الجلسات والمصادقة وبدء التشغيل (6 ملفات معدّلة)

| الملف | سبب التعديل |
|---|---|
| `js/platform/local-session-coordinator.js` | جلسة محلية مشتركة، آخر نشاط، مهلة 60 دقيقة، مزامنة الخروج والدور |
| `js/platform/auth-state-bootstrap.js` | استعادة الجلسة من سجل مشترك ومنع شاشة دخول مبكرة أثناء تهيئة SQLite |
| `js/modules/auth.js` | جعل الجلسة المشتركة مصدر الحقيقة في الوضع المحلي |
| `js/modules/auth-login-controller.js` | بدء المهلة بعد نجاح تسجيل الدخول فقط والتحقق من حفظ الجلسة |
| `js/core/app-startup.js` | إعادة محاولة واحدة لأخطاء انتقال SQLite العابرة ورسائل أوضح |
| `js/modules/local-license.js` | تقليل إعادة التحقق المتكرر عند العودة السريعة إلى التبويب دون تغيير بيانات الترخيص |

## 2. SQLite والتخزين والاستيراد والنسخ الاحتياطي (14 ملفًا معدّلًا)

| الملف | سبب التعديل |
|---|---|
| `js/data/moto-db-core.js` | فحص بدء سريع بدل integrity check الكامل عند كل فتح |
| `js/data/moto-db-storage-adapter.js` | توحيد مرجع الإصدار/الأصل |
| `js/data/sqlite-db.dedicated-worker.js` | إضافة `database-startup-check` بـ `quick_check(1)` وتحديث هوية العامل والبروتوكول والكاش |
| `js/data/sqlite-runtime-bridge.js` | تحديث هوية العامل والبروتوكول وزيادة نافذة اكتشاف المالك |
| `js/data/sqlite-domain-schema-catalog.js` | تحديث مرجع إصدار المورد |
| `js/data/sqlite-extension-registration.js` | تحديث مرجع إصدار المورد |
| `js/data/sqlite-json-merge-import.js` | تحديث مرجع إصدار المورد |
| `js/data/sqlite-license-repository.js` | تحديث مرجع إصدار المورد دون دمج مخزن الترخيص في قاعدة الأعمال |
| `js/data/sqlite-page-data-router.js` | تحديث مرجع إصدار المورد |
| `js/data/sqlite-page-repository-bindings.js` | تحديث مرجع إصدار المورد |
| `js/data/sqlite-repository-runtime.js` | تحديث مرجع إصدار المورد |
| `js/backup-import-compat.js` | تحديث مرجع إصدار المورد |
| `js/backup/local-backup-engine.js` | تحديث مرجع إصدار المورد |
| `js/excel-export-worker.js` | تحديث مرجع إصدار المورد |

## 3. الإصدار والتحديث اليدوي والواجهة (11 ملفًا معدّلًا)

| الملف | سبب التعديل |
|---|---|
| `js/core/app-release.js` | توحيد قيمة الإصدار المركزي |
| `js/platform/release-updater.js` | إزالة فحص الإصدار في الخلفية والإبقاء على الفحص اليدوي فقط |
| `js/platform/local-runtime-policy.js` | تحديث مرجع الإصدار/الكاش |
| `js/platform/pwa-install.js` | تحديث مرجع الإصدار/الكاش |
| `js/platform/service-worker-registration.js` | تحديث المرجع دون تغيير `sw.js` |
| `index.html` | تحديث إصدار التطبيق ومراجع الأصول |
| `manifest.webmanifest` | تحديث مراجع موارد PWA |
| `release.json` | توحيد V9.4.6 R5.0 وWorker وProtocol والكاش والسياسة وبصمات الموارد |
| `css/release-updater.css` | تحديث تنسيق واجهة التحديث اليدوي |
| `js/modules/sales.js` | تحديث إصدار الفاتورة إلى V9.4.6 |
| `js/modules/settings.js` | تحديث مرجع المورد/الإصدار |

## 4. الاختبارات المعدّلة (8 ملفات)

1. `independent-api-repository/tests/auth-reload-and-new-tab-legacy-behavior.test.js`
2. `independent-api-repository/tests/release-manifest-r48-regression.test.js`
3. `independent-api-repository/tests/sqlite-r48-lossless-json-import-and-release.test.js`
4. `independent-api-repository/tests/v9342-login-isolation.test.js`
5. `independent-api-repository/tests/v9344-ui-features.test.js`
6. `independent-api-repository/tests/v9345-local-audit-storage.test.js`
7. `independent-api-repository/tests/v9346-local-fixes.test.js`
8. `independent-api-repository/tests/v9373-auth-restore-fail-open.test.js`

تم تحديث توقعات الجلسة الجديدة، مهلة الاستعادة، بدء الجلسة، الإصدار والكاش، وسياسة التحديث اليدوي.

## 5. الملفات الجديدة (7)

1. `independent-api-repository/tests/v946-local-session-multitab.test.js` — أربعة اختبارات لجلسة التبويبات، 60 دقيقة، النشاط، تسجيل الخروج، الفحص السريع/الكامل وسياسة التحديث.
2. `docs/releases/V9.4.6_R5.0/IMPLEMENTATION_REPORT_AR.md` — تقرير التنفيذ والتشخيص والحماية والقيود.
3. `docs/releases/V9.4.6_R5.0/FILE_CHANGE_LIST_AR.md` — هذه القائمة.
4. `docs/releases/V9.4.6_R5.0/ROADMAP_UPDATE_AR.md` — المراحل المتبقية ومعايير الإغلاق.
5. `docs/releases/V9.4.6_R5.0/TEST_RESULTS_AR.md` — نتائج التحقق.
6. `README_APPLY_V9_4_6_R5_0_AR.md` — تعليمات تطبيق الإصدار.
7. `COMMIT_V9_4_6_R5_0.txt` — رسالة Commit المقترحة.

## 6. الملفات المحذوفة

**لا يوجد — صفر ملفات محذوفة.**

## 7. ملفات محمية لم يتم تغييرها

- `sw.js`: تُرك مستقرًا لتوافق Service Worker السابق؛ لا يوجد إجبار تحديث عند Reload.
- مخطط وترحيلات قاعدة بيانات التشغيل: بقي Schema v7 دون تعديل.
- ملفات قاعدة الترخيص وبيانات SQLite الفعلية: لم يتم مسحها أو استبدالها أثناء تجهيز الإصدار.
