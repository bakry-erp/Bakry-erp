# تطبيق Bakry ERP V9.3.59 — المرحلة 3F

## هدف الإصدار

معالجة فشل OPFS الذي ظهر في اختبار الهاتف V9.3.58. كان محرك SQLite يحاول تهيئة OPFS SAH-pool مباشرة داخل SharedWorker، بينما `FileSystemFileHandle.createSyncAccessHandle()` متاح داخل Dedicated Workers فقط. لذلك كانت واجهة OPFS ظاهرة في فحص الصفحة، لكن SQLite لم يستطع العثور على واجهات OPFS المتزامنة المطلوبة من سياق SharedWorker.

## التغيير المعماري

- أصبح `sqlite-db.shared-worker.js` منسقًا فقط، ولا يهيئ OPFS ولا يفتح قاعدة SQLite.
- ينشئ المنسق عاملًا واحدًا من `sqlite-db.dedicated-worker.js` ويحوّل إليه طلبات الصفحات المتصلة.
- أصبح Dedicated Worker هو المالك الوحيد لمحرك SQLite وOPFS SAH-pool في هذا المسار.
- يظل SQLite محصورًا في قاعدة الاختبار `bakry_erp_stage3f_dedicated_worker_probe.sqlite` وقاعدة Smoke منفصلة.
- لا يزال IndexedDB هو محرك تشغيل البرنامج، وإصداره 8، ولم يبدأ أي ترحيل للبيانات.

## طريقة النشر

1. احتفظ بنسخة V9.3.58 كاملة للرجوع.
2. فك ضغط V9.3.59 وارفع **كل محتويات المشروع** إلى جذر مستودع `Bakry-erp` في GitHub، مع استبدال الملفات المطابقة وإضافة الملفات الجديدة، دون حذف أي ملفات أخرى غير موجودة في الحزمة.
3. انتظر اكتمال نشر GitHub Pages.
4. افتح Chrome على الهاتف في الرابط التالي:
   `https://bakry-erp.github.io/Bakry-erp/sqlite-test.html`
5. أعد تحميل الصفحة، ثم اضغط «بدء اختبار SQLite الآن» وانتظر اكتمال جميع البنود قبل نسخ التقرير.
6. يجب أن يظهر Coordinator Build وDedicated Worker Build كلاهما `9.3.59`، وأن تكون قيمة `workerType` هي `DedicatedWorker`.
7. أرسل التقرير الكامل. أعد تحميل الصفحة وشغّل الاختبار مرة ثانية لإثبات استمرار البيانات بعد إعادة التحميل.

## النتائج المطلوب تحققها على الهاتف

- SharedWorker coordinator متاح.
- Dedicated Worker متاح.
- `createSyncAccessHandle` متاح داخل Dedicated Worker.
- تشغيل `opfs-sahpool` بنجاح.
- كتابة وقراءة القيمة التجريبية بنجاح.
- `PRAGMA integrity_check` يعيد `ok`.
- نجاح Rollback.
- نجاح استمرار البيانات بعد إعادة التحميل في التشغيل الثاني.
- `liveWritesEnabled` تظل `false` و`businessDataTouched` تظل `false`.

## الحماية

لا توجد Migration أو Shadow Writes أو أي قراءة/كتابة لقاعدة المعرض الحقيقية في هذا الإصدار. لا يتم حذف IndexedDB أو النسخ الاحتياطية، ولا يوجد تعديل على Neon أو Cloudflare أو الدخول أو الاشتراكات.

## حدود الاختبار

اجتياز اختبارات Node الآلية لا يثبت تشغيل OPFS على هاتف فعلي. لم يتمكن بيئة البناء من إكمال اختبار Chrome Android/PWA حي؛ اختبار الهاتف بعد النشر هو بوابة قبول المرحلة 3F. لا تبدأ المرحلة الرابعة قبل إرسال تقرير ميداني ناجح.
