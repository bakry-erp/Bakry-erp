# اختبار محرك SQLite التجريبي — V9.3.53

## ما الذي يفعله الإصدار؟

يضيف SharedWorker واحدًا ليكون مالك اتصال SQLite داخل أصل الموقع. يستخدم إصدار SQLite WASM المثبت `3.54.1-build1` وVFS باسم `opfs-sahpool`. لا يبدأ اتصالًا بقاعدة المبيعات ولا يستبدل MotoDB.

## أول تهيئة

يحتاج تنزيل ملفي runtime الرسميين أول مرة إلى اتصال إنترنت. يحفظهما العامل داخل Cache Storage بعد مطابقة الحجم وبصمة Git blob SHA-1 للملفات المثبتة في شجرة إصدار SQLite الرسمية. بعد نجاح التنزيل والتحقق، يمكن إعادة تحميلهما من الذاكرة المحلية دون إنترنت. لا توجد اتصالات تنزيل تلقائية عند فتح الصفحة؛ يبدأ التنزيل فقط عند تشغيل الاختبار صراحةً.

## تشغيل الاختبار من Console

1. افتح Bakry ERP على HTTPS في Chrome أو Opera.
2. افتح Developer Tools ثم Console على الكمبيوتر.
3. نفذ:

```js
await BakrySQLiteBridge.inspect()
await BakrySQLiteBridge.runSmokeTest()
```

4. افحص النتيجة وتأكد من `status: "passed"` و`integrityCheck: "ok"` و`businessDataTouched: false` و`indexedDbChanged: false`.
5. بعد الاختبار يمكنك إغلاق الاتصال:

```js
BakrySQLiteBridge.close()
```

## ملف الاختبار

ينشئ الاختبار قاعدة منفصلة باسم `bakry_erp_runtime_probe.sqlite` داخل OPFS، وينشئ جدول تحقق صغيرًا، ويكتب علامة مؤقتة ثم يقرأها ويتحقق من `PRAGMA integrity_check`. لا يحذف هذه القاعدة تلقائيًا؛ وهي لا تحتوي بيانات العملاء أو المبيعات أو الأقساط.

## حدود هذه المرحلة

- لم يتم تغيير مسار CRUD في MotoDB.
- لم يتم نقل أي سجل من IndexedDB.
- لم يتم فتح قاعدة `bakry_erp_local` أو أي partition سحابي في SQLite.
- لم يتم تنفيذ مزامنة Neon/Cloudflare.
- لا يوجد EXE أو Native Service.
- لا تزال مصفوفة اختبار Android وPWA المثبتة والمتصفحات الفعلية مطلوبة.

## ملاحظة توافق

تم اختيار `opfs-sahpool` لأنه لا يتطلب COOP/COEP، ويتميز بأداء جيد. لكنه لا يسمح بفتح اتصالات مستقلة متزامنة على قاعدة البيانات نفسها. لذلك يضع الإصدار مالكًا واحدًا داخل SharedWorker ويضع طابورًا تسلسليًا للطلبات. إذا كان SharedWorker غير متاح، يجب إيقاف اختبار SQLite والاستمرار بمحرك IndexedDB القديم.
