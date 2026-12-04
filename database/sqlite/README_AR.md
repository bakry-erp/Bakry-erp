# تأسيس SQLite لمعرض البكري — V9.3.52

## حالة هذا المجلد
هذه مرحلة تأسيس ومطابقة للمخطط وليست تحويلًا حيًا لمحرك التخزين. يظل V9.3.51 وما بعده في هذه المرحلة يستخدم MotoDB/IndexedDB كما كان؛ لا تتم الكتابة إلى SQLite بعد، ولا يتم حذف IndexedDB أو إعادة تسميته.

## قرار التخزين حسب المنصة
- المتصفحات وPWA: SQLite WASM داخل Dedicated/Shared Worker مع OPFS. يجب أن يمر كل الوصول عبر نقطة اتصال واحدة أو آلية أقفال مثبتة باختبارات فعلية؛ لا تفتح مثيلات متنافسة لملف OPFS نفسه.
- تعدد التبويبات وPWA/المتصفح: المرشح الأول SharedWorker كمضيف وحيد لمحرك SQLite إذا دعمه المتصفح. البديل المرشح `opfs-wl` مع Web Locks و`Atomics.waitAsync`؛ وإلا يُمنع فتح نسخة كتابة متزامنة ثانية بدل المخاطرة بالملف. VFS `opfs-sahpool` سريع ولا يحتاج COOP/COEP لكنه لا يسمح باتصالات متزامنة مستقلة دون تنسيق صريح. VFS `opfs` العادي يدعم تعدد الاتصالات لكنه يتطلب COOP/COEP وSharedArrayBuffer، وهو قرار نشر يجب اختباره على GitHub Pages والبنية الحالية.
- Android: نفس أصل PWA ومساحة التخزين الخاصة بالموقع، مع اختبار منفصل على Chrome Android وتثبيت PWA، وعدم افتراض مشاركة قاعدة البيانات بين سياقين قبل اختبار واقعي.
- EXE مستقبلًا: يُضاف موصل Native إلى نفس عقد MotoDB المنطقي، ويستخدم ملف SQLite محليًا. لا يمكن لصفحة ويب الوصول مباشرة إلى ملف EXE المحلي؛ يلزم Native bridge/local service لاحقًا.
- لا توجد حاجة إلى الإنترنت لتشغيل SQLite محليًا بعد أن تكون ملفات WASM وJS ضمن حزمة التطبيق/Service Worker cache.

## مخطط المصدر المؤكد من V9.3.51
قاعدة البيانات الحالية `bakry_erp_local`، إصدار IndexedDB رقم 8. يوجد 16 مخزنًا تشغيليًا. كل مخزن تشغيلي مفتاحه `id` مع autoIncrement، حتى وإن كان البرنامج يخصص معظم المعرفات بنفسه. مخازن النظام:
- `cloud_meta`: المفتاح `key`.
- `cloud_outbox`: المفتاح `operation_uuid`.
- `backup_snapshots`: المفتاح `id` وautoIncrement.
- `file_handles`: المفتاح `key`.

الفهارس المعرفة حاليًا فقط:
- `installments.bySaleId` على `saleId`.
- `installments.byStatus` على `status`.
- `collection_notes.bySaleId` على `saleId`.

راجع `store-map-v1.json` و`schema-v1.sql`.

## نقاط حاسمة قبل تحويل MotoDB
1. `js/cloud-sync.js` يعتمد على `MotoDB.db.transaction()` مباشرة في قفل المزامنة وبعض تحديثات metadata. لا يكفي تحويل CRUD فقط.
2. عامل Excel `js/excel-export-worker.js` يفتح IndexedDB بنفسه، ويجب نقله لاحقًا إلى واجهة تصدير عامة تقرأ من المحرك النشط.
3. `settings.js` يحذف قاعدة قديمة اسمها `MotoMaxDB` بعد مسح البيانات. يجب إبقاء هذا المسار القديم منفصلًا وعدم الخلط بينه وبين قاعدة SQLite الحالية.
4. `file_handles` يحتوي على FileSystemDirectoryHandle لا يمكن حفظه كـ JSON عادي. يظل كائن إذن المجلد في IndexedDB sidecar إلى أن يُختبر بديل خاص بكل منصة؛ أما `local-pref:*` فمحتوى نصي ويمكن نقله إلى جدول التفضيلات.
5. `cloud_meta` يحتوي على قيم جلسة/رموز مثل `cloud_refresh_token` و`cloud_shared_session_v1`. لا تُنقل هذه القيم إلى ملف SQLite غير مشفر قبل تصميم مخزن أسرار مناسب.
6. عمليات الجداول المتعددة الحالية تشمل addBatch، تحديث جدول الأقساط، دفعة تحصيل الأقساط، تطبيق دفعات المزامنة، مسح مساحة المنشأة، وعمليات الاستيراد. يجب أن تبقى كل واحدة منها transaction ذرية في المحرك الجديد.
7. لا يتم JSON.stringify عشوائيًا لكائنات IndexedDB قبل فحصها؛ أنواع structured-clone الخاصة مثل Date وBlob وArrayBuffer وFile وundefined تحتاج ترميزًا قابلًا للرجوع أو يجب أن توقف النقل بوضوح.

## النسخ الاحتياطي
يوجد نظام فعلي في النسخة الحالية وليس مطلوبًا استبداله بلا داعٍ:
- `local-backup-engine.js` يبني snapshot لجميع الـ16 مخزنًا التشغيليًا مع طابور cloud outbox، ويحسب SHA-256 وأعداد السجلات.
- يتحقق من النسخة الجديدة قبل pruning النسخة السابقة.
- `local-backup-coordinator.js` يؤخر النسخة التلقائية لتقليل التكرار ويشترط مساحة محلية مستقلة عن partition السحابي.
- توجد كتابة خارجية إلى مجلد يختاره المستخدم، مع قراءة الملف بعد الكتابة ومقارنة المحتوى قبل إزالة النسخ الأقدم.
- توجد كتابة خاصة بـOPFS عند دعمها.

في SQLite سيُبنى backup export من SQLite Online Backup API أو آلية SQLite مدعومة من WASM runtime، مع integrity_check وSHA-256 وعدد صفوف لكل جدول، ونسخة مرشحة جديدة قبل استبدال النسخة السابقة. لا يُنسخ ملف قاعدة WAL نشط يدويًا ولا يُعتبر WAL نفسه backup. النسخ على القرص نفسه لا تحمي من تلف القرص.

## مراحل الانتقال
1. V9.3.52: حصر المخطط، تأسيس SQL، probe غير متلف لإمكانات المتصفح، وتثبيت قرارات التوافق.
2. المرحلة التالية: إضافة إصدار SQLite WASM ثابت محليًا إلى المشروع، واختبار Worker/OPFS على متصفحات سطح المكتب وAndroid وPWA، مع عدم تفعيل live writes.
3. إنشاء موصل MotoDB موحد وطبقة worker، وإزالة اعتماد الكود على IDBTransaction المباشر مع الحفاظ على عقود الدوال.
4. إنشاء أداة نقل قابلة للاستئناف لكل partition: snapshot → ترميز → import داخل transaction → counts/checksum/relations/totals → read-back.
5. تشغيل shadow verification ثم cutover عبر feature flag لكل جهاز/قاعدة. إبقاء IndexedDB للرجوع وعدم حذفها إلا بعد اختبارات الاستعادة والقبول.
6. بعد ثبات web/PWA، يوضع عقد Native adapter للـEXE دون إدخال EXE الآن.

## مرجع توافق SQLite الرسمي
يعتمد تقييم الويب على دليل SQLite WASM الرسمي: `https://sqlite.org/wasm/doc/trunk/persistence.md`. يشير الدليل إلى أن OPFS لا يعمل إلا من Worker، وأن `opfs-wl` يعتمد على `Atomics.waitAsync`، وأن `opfs-sahpool` يحتاج تنسيقًا صريحًا عند تعدد السياقات. الإصدار المرشح للـWASM runtime هو SQLite 3.54.1 (حزمة `sqlite-wasm-3540100.zip` الرسمية)، ولا تُضمّن الحزمة أو تفعّل قبل اختبارها داخل المشروع.

## سياسة الأمان
- لا ترحيل تلقائي عند فتح البرنامج.
- لا حذف أو تغيير اسم أي قاعدة IndexedDB.
- لا تحويل ملفات بيانات/حسابات بين tenant partitions.
- لا كتابة متزامنة من أكثر من محرك على نفس ملف SQLite.
- في حال غياب OPFS أو فشل اختبار worker، يستمر المحرك القديم ولا يتم منع تشغيل البرنامج.
