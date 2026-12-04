# تقرير Bakry ERP V9.3.59 — Stage 3F
## Dedicated Worker OPFS Runtime

**تاريخ البناء:** 4 ديسمبر 2026  
**الإصدار الأساس:** V9.3.58  
**الهدف:** إصلاح سبب فشل OPFS الذي أظهره تقرير هاتف V9.3.58.

## 1. التشخيص الفني

في V9.3.58 كان `sqlite-db.shared-worker.js` ينفذ `installOpfsSAHPoolVfs()` مباشرة. لكن واجهة `FileSystemFileHandle.createSyncAccessHandle()` التي يحتاجها OPFS SAH-pool متاحة داخل Dedicated Workers فقط. لذلك ظهر الخطأ `Missing required OPFS APIs` رغم أن صفحة الهاتف استطاعت رؤية واجهة OPFS العامة من خلال `navigator.storage.getDirectory()`.

المصدر المرجعي: توثيق MDN يحدد صراحةً أن `createSyncAccessHandle()` يعمل داخل Dedicated Workers فقط. وتوثيق SQLite يشرح أن SAH-pool يجب تهيئته داخل Worker وأن `OpfsSAHPoolDb` هو واجهة فتح قواعد VFS.

## 2. التعديل المنفذ

- نقل تنفيذ SQLite Runtime وتهيئة OPFS SAH-pool من SharedWorker إلى وحدة جديدة `sqlite-db.dedicated-worker.js`.
- تحويل SharedWorker إلى منسق فقط يستقبل الرسائل ويرسلها إلى Dedicated Worker واحد، ثم يعيد النتائج للصفحة الصحيحة.
- إضافة التحقق المبكر من `DedicatedWorkerGlobalScope` و`FileSystemFileHandle.prototype.createSyncAccessHandle` قبل تنزيل/تهيئة محرك SQLite.
- تحديث المصافحة إلى Protocol 2 وتطابق Worker/Coordinator/Bridge على V9.3.59.
- تسجيل نوع العامل وتوفر `createSyncAccessHandle` في التقرير.
- تخصيص قاعدة اختبار جديدة باسم `bakry_erp_stage3f_dedicated_worker_probe.sqlite` حتى لا نعيد استخدام ملف اختبار المرحلة السابقة.
- توسيع Allow-list لأسماء قواعد الاختبار من `stage3c` إلى `stage3c` و`stage3f` فقط.
- تحديث Service Worker Cache إلى V84 وإضافة Dedicated Worker إلى أصول التخزين المحلي.

## 3. حدود التعديل والحماية

- IndexedDB ما زالت قاعدة تشغيل التطبيق الفعلية، وإصدارها 8.
- `liveWritesEnabled` تبقى `false`.
- لا يتم فتح قاعدة العملاء أو المبيعات الحقيقية.
- لا توجد عملية Migration أو Shadow Write.
- لا حذف لأي ملفات مشروع أو قواعد أو نسخ احتياطية.
- لم يحدث أي تعديل على Neon أو Cloudflare أو المصادقة أو الاشتراكات.

## 4. نتائج الاختبارات الآلية

تم تنفيذ `npm test` من مجلد `independent-api-repository`:

| المؤشر | النتيجة |
|---|---:|
| إجمالي الاختبارات | 405 |
| ناجح | 403 |
| فاشل | 0 |
| متجاوز | 2 |

الاختباران المتجاوزان هما اختبارا HTTP يحتاجان اعتماديات الخادم غير المثبتة في بيئة البناء. كما نجحت فحوصات صياغة ملفات JavaScript المعدلة باستخدام Node.js.

## 5. ما لم يتم اختباره بعد

لم يتم إثبات OPFS فعليًا على هاتف المستخدم أو Chrome Android/PWA بعد بناء هذا الإصدار. كما لا توجد نتيجة نهائية بعد لكتابة وقراءة OPFS أو إعادة التحميل أو Rollback على جهاز المستخدم. الاختبارات الآلية الحالية هي فحوصات بنية وتكامل مصدرية وليست اختبار متصفح ميداني.

## 6. بوابة القبول

يُقبل Stage 3F فقط بعد نشر الإصدار وتشغيل صفحة الاختبار على الهاتف وإرسال تقرير مكتمل يثبت نجاح OPFS SAH-pool والكتابة/القراءة وIntegrity Check وRollback واستمرار البيانات بعد إعادة التحميل. وحتى ذلك الحين تظل المرحلة الرابعة محجوبة.
