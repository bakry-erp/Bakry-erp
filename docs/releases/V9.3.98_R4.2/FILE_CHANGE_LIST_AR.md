# قائمة الملفات المتأثرة — Bakry ERP V9.3.98 R4.2

المقارنة تمت مع: `Bakry_ERP_V9_3_97_R4_1_Full_Project.zip`.

## الملفات المستبدلة (28)

- `database/sqlite/README_AR.md` — تحديث مرجع التشغيل إلى R4.2 ومخطط v5 وشرح حدود OPFS وخزائن القدرات والنسخ الاحتياطي.
- `database/sqlite/schema-migrations.json` — رفع أحدث مخطط إلى v5 وإضافة ترحيل أرشيف الاستعادة الدقيقة مع بصمة SHA-256.
- `independent-api-repository/tests/sqlite-browser-vfs-adapter.test.js` — تحديث اختبارات إعادة المحاولة لنفس VFS وحماية اختيار محرك OPFS المحفوظ من التبديل الصامت.
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js` — مواءمة اختبارات حذف الفاتورة مع سجل التدقيق الذري ومنع أي Outbox سحابي في الوضع المحلي.
- `index.html` — تحديث الإصدار المركزي إلى 9.3.98 ومراجع الأصول والكاش إلى r42.
- `js/backup-import-compat.js` — استبدال منطق التطبيع الذكي بمنظّم فاقد-صفر: لا تعديل سجلات ولا دمج ولا حذف تكرارات، ورفض أي جدول غير معروف يحتوي بيانات.
- `js/core/app-activity.js` — ربط تسجيل الأحداث اليدوي بالتدقيق الآلي ومنع التكرار وإصدار حدث تشخيص عند فشل سجل التدقيق.
- `js/core/app-release.js` — رفع رقم الإصدار المركزي إلى V9.3.98.
- `js/data/moto-db-core.js` — تحديث الحد الأدنى لمخطط قاعدة الأعمال إلى v5 مع الحفاظ على جاهزية SQLite الفعلية.
- `js/data/moto-db-records.js` — إضافة سجل تدقيق ذري لكل CRUD والعمليات المركبة والتحصيل وإعادة الجدولة وحذف الفاتورة.
- `js/data/moto-db-storage-adapter.js` — تحديث عقد موصل MotoDB المحلي بما يطابق SQLite-only وإصدار التشغيل الحالي.
- `js/data/sqlite-browser-vfs-adapter.js` — إعادة محاولة فتح نفس VFS مرة واحدة عند أخطاء OPFS المؤقتة دون إنشاء مخزن آخر أو استخدام ذاكرة مؤقتة.
- `js/data/sqlite-db.dedicated-worker.js` — تحديث Worker إلى r42/protocol 8؛ إضافة إعادة تهيئة OPFS ثالثة آمنة، واستعادة JSON كاملة ذرية مع أرشيف لكل سجل وحفظ المراجع التاريخية الناقصة دون إسقاط.
- `js/data/sqlite-domain-schema-catalog.js` — تحديث سجل المخطط إلى v5 وإبقاء تسجيل الأنظمة والصفحات المستقبلية إضافيًا.
- `js/data/sqlite-extension-registration.js` — توحيد إصدار واجهة تسجيل الميزة المستقبلية مع R4.2.
- `js/data/sqlite-license-repository.js` — مزامنة مراجع إصدار Worker والبروتوكول مع R4.2 دون إغلاق عامل قاعدة الأعمال المشترك.
- `js/data/sqlite-page-data-router.js` — تحديث هوية Router وإصدار مزود بيانات SQLite الوحيد.
- `js/data/sqlite-page-repository-bindings.js` — تحديث هوية Page Bindings مع الحفاظ على الربط الإضافي دون تعديل الأنظمة الأصلية.
- `js/data/sqlite-repository-runtime.js` — تحديث Runtime v5 وكتابة تدقيق في نفس معاملة Repository للصفحات الجديدة.
- `js/data/sqlite-runtime-bridge.js` — تحديث البروتوكول إلى 8 وإضافة محاولتين منضبطتين لإنشاء Worker عند فشل الإقلاع المؤقت.
- `js/data/sqlite-storage-engine.js` — توحيد الحقول البديلة لحالة الأقساط والموردين والمرور، وإتاحة التحقق من العلاقات المرجعية التاريخية فقط إذا كانت محفوظة بأرشيف استعادة دقيق.
- `js/db.js` — تحديث وصف واجهة التوافق لتطابق محرك SQLite الفعلي وعدم الإيحاء بأن IndexedDB مزود أعمال.
- `js/modules/sales.js` — تحديث الإصدار الاحتياطي المطبوع على الفاتورة إلى V9.3.98.
- `js/modules/settings.js` — استبدال استيراد الدمج باستعادة JSON دقيقة ذرية؛ إظهار حالة إذن مجلد النسخ بدقة وعدم طلب إعادة اختياره بعد Reload، والتمييز بين فشل الاستعادة وفشل تحديث الواجهة بعد COMMIT.
- `js/platform/local-runtime-policy.js` — توحيد هوية سياسة Local-only مع إصدار R4.2.
- `js/platform/service-worker-registration.js` — تحديث علامة إعادة التحميل لمرة واحدة حتى لا تختلط ملفات جيلين من الكاش.
- `manifest.webmanifest` — رفع مراجع manifest والأيقونات إلى إصدار r42.
- `sw.js` — إصدار Cache جديد وإضافة schema-v5 وتوحيد مراجع الأصول مع 9.3.98-r42.

## الملفات الجديدة (10)

- `database/sqlite/schema-v5.sql` — جداول تحفظ أرشيف النسخة الأصلية ونسخ JSON لكل سجل مستورد، مرتبطة بمعاملة الاستعادة.
- `docs/releases/V9.3.98_R4.2/COMMIT_MESSAGE.txt` — وثيقة إصدار/اختبار جديدة ضمن R4.2.
- `docs/releases/V9.3.98_R4.2/FILE_CHANGE_LIST_AR.md` — وثيقة إصدار/اختبار جديدة ضمن R4.2.
- `docs/releases/V9.3.98_R4.2/FILE_CHANGE_MANIFEST.json` — وثيقة إصدار/اختبار جديدة ضمن R4.2.
- `docs/releases/V9.3.98_R4.2/IMPLEMENTATION_REPORT_AR.md` — وثيقة إصدار/اختبار جديدة ضمن R4.2.
- `docs/releases/V9.3.98_R4.2/ROADMAP_UPDATE_AR.md` — وثيقة إصدار/اختبار جديدة ضمن R4.2.
- `docs/releases/V9.3.98_R4.2/TEST_RESULTS.txt` — وثيقة إصدار/اختبار جديدة ضمن R4.2.
- `independent-api-repository/tests/sqlite-r42-production.test.js` — اختبارات قبول R4.2 للإصدار ومحرك الأعمال والكاش وحماية التشغيل المحلي.
- `independent-api-repository/tests/sqlite-r42-six-fixes.test.js` — اختبارات مركزة للإصلاحات الست، بما فيها alias الأقساط والاستيراد الدقيق والتدقيق والتوافق المستقبلي.
- `independent-api-repository/tests/sqlite-worker-lifecycle-r42.test.js` — اختبارات دورة حياة Worker والترخيص واستعادة جاهزية MotoDB.

## الملفات المحذوفة (2)

- `independent-api-repository/tests/sqlite-r41-production.test.js` — استبدال اسم ملف الاختبار من r41 إلى r42 فقط؛ لا توجد ملفات تشغيل أو بيانات مستخدم محذوفة.
- `independent-api-repository/tests/sqlite-worker-lifecycle-r41.test.js` — استبدال اسم ملف الاختبار من r41 إلى r42 فقط؛ لا توجد ملفات تشغيل أو بيانات مستخدم محذوفة.

## ملخص التغييرات

| النوع | العدد |
|---|---:|
| مستبدلة | 28 |
| جديدة | 10 |
| محذوفة | 2 |
| إجمالي المسارات المتأثرة | 40 |

## رسالة Commit المقترحة

```text
Repair SQLite runtime and restore flow
```
