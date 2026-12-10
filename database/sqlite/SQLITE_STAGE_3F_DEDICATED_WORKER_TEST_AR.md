# اختبار SQLite عبر Dedicated Worker — Stage 3F

## سبب التغيير

تحتاج SQLite WASM مع OPFS SAH-pool إلى `FileSystemSyncAccessHandle`. واجهة `FileSystemFileHandle.createSyncAccessHandle()` متاحة داخل Dedicated Workers فقط، وليست متاحة داخل SharedWorker. لذلك فإن وجود `navigator.storage.getDirectory()` في الصفحة لا يضمن أن VFS يستطيع فتح ملفات OPFS من عامل SharedWorker.

## البنية المعتمدة في هذه المرحلة

`صفحة التشخيص → SharedWorker coordinator → Dedicated Worker واحد → SQLite WASM / OPFS SAH-pool`

يقتصر دور SharedWorker على استقبال الطلبات من صفحات/تبويبات المنشأ نفسه وإعادة توجيهها إلى Dedicated Worker واحد. Dedicated Worker وحده يحمّل SQLite Runtime ويهيئ VFS ويفتح ملفات قاعدة الاختبار. لا نسمح بإنشاء Dedicated Worker مستقل لكل طلب أو تبويب ضمن هذا التصميم.

## الملفات والمسؤوليات

- `js/data/sqlite-db.shared-worker.js`: منسق متعدد العملاء، دون أي استدعاء لـ `installOpfsSAHPoolVfs`.
- `js/data/sqlite-db.dedicated-worker.js`: مالك OPFS، محرك SQLite ورسائل تنفيذ العمليات.
- `js/data/sqlite-runtime-bridge.js`: مصافحة الإصدار والبروتوكول بين الصفحة والمنسق.
- `js/data/sqlite-platform-capabilities.js`: فحص غير متلف لوجود واجهات المتصفح.
- `js/data/sqlite-diagnostics-page.js`: تسلسل الاختبارات وإعداد التقرير.

## اسم قاعدة الاختبار

`bakry_erp_stage3f_dedicated_worker_probe.sqlite`

تم توسيع قائمة أسماء قواعد الاختبار المسموح بها لتشمل بادئتي `stage3c` و`stage3f` فقط. لا يقبل المحرك اسم قاعدة حية للبرنامج.

## معايير النجاح

1. تطابق إصدار المنسق والعامل والجسر `9.3.59` والبروتوكول 2.
2. `workerType === DedicatedWorker`.
3. وجود `FileSystemFileHandle.prototype.createSyncAccessHandle` داخل Dedicated Worker.
4. نجاح تثبيت VFS `opfs-sahpool`.
5. إدخال سجل اصطناعي ثم قراءته ومطابقة قيمة Marker.
6. `PRAGMA integrity_check` يعيد `ok`.
7. نجاح معاملة ذرية وRollback بعد محاولة إدخال مفتاح مكرر.
8. نجاح الاحتفاظ بالسجل بعد إعادة تحميل الصفحة وتشغيل الاختبار مرة ثانية.

كل عمليات الكتابة تخص ملف الاختبار المستقل. يجب أن تبقى `liveWritesEnabled: false` و`businessDataTouched: false`.
