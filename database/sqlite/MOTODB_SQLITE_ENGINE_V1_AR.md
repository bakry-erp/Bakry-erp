# محرك MotoDB SQLite — الإصدار 1.0.0

## الإصدار
- Bakry ERP: V9.3.56
- مرحلة الخطة: 3C — تنفيذ محرك SQLite وموصل تجريبي
- عقد MotoDB: v2
- SQLite WASM المستهدف: 3.54.1
- مخطط SQLite: `user_version = 1`

## المكونات

- `js/data/sqlite-storage-engine.js`: منطق SQLite المحايد عن المتصفح؛ CRUD، قراءة الفهارس، المعاملات، الدفعات، الأقفال واللقطات.
- `js/data/moto-db-storage-adapter.js`: `SQLiteStorageDriver` الاختياري الذي يطبق عقد MotoDB v2 ويرسل الطلبات إلى الجسر.
- `js/data/sqlite-runtime-bridge.js`: إدارة الاتصال بـ SharedWorker ومعرفات الطلبات والمهل الزمنية.
- `js/data/sqlite-db.shared-worker.js`: مالك واحد لمحرك SQLite وOPFS SAH-pool، مع تسلسل طلبات العامل وتهيئة المخطط.
- `database/sqlite/schema-v1.sql`: مخطط الجداول والفهارس.

## العمليات المدعومة

- `get`, `getAll`, `count`, `getAllByIndex`, `getByIndex`, `countByIndex`.
- `add`, `put`, `delete`, `clear`.
- المعاملات داخل الطلب الواحد، مع `BEGIN IMMEDIATE` للكتابة و`ROLLBACK` عند الخطأ.
- `commitBatch` بما في ذلك تحديث سجلات العمل وطابور Outbox داخل معاملة واحدة.
- تنظيف البيانات التشغيلية وفق قائمة مسموح بها والحفاظ على metadata/outbox المحدد.
- اعتماد دفعات Outbox وتحديث `_cloudRevision` بشرط تطابق UUID.
- acquire/renew/release لأقفال metadata.
- Snapshot لمجموعة مخازن داخل معاملة قراءة.
- `PRAGMA integrity_check` والتحقق من `PRAGMA user_version`.

## قيود الحماية في هذا الإصدار

1. يقبل محرك مرحلة التحقق أسماء قواعد تبدأ بـ `bakry_erp_stage3c_` فقط. لا يستخدم اسم قاعدة البرنامج الحية.
2. لا يتصل SQLite بمحرك MotoDB الفعلي ولا يبدل `IndexedDBStorageDriver`.
3. `file_handles` ينقل فقط قيم `local-pref:*` القابلة للتحويل إلى JSON. كائنات `FileSystemDirectoryHandle` تبقى في IndexedDB.
4. مفاتيح `cloud_meta` التي تحتوي token/secret/password/credential أو `cloud_shared_session_v1` محظورة من SQLite غير المشفرة.
5. ملفات WASM/JS الرسمية تُجلب من وسم إصدار ثابت، ثم يفحص حجمها وبصمة Git blob وتحفظ في Cache Storage. أول تهيئة تحتاج اتصال إنترنت؛ Offline بعد توافر الملفات المخزنة فقط. لا يدّعي هذا الإصدار دعم Offline من أول تثبيت.
6. SharedWorker/OPFS SAH-pool لم يتم اختباره على متصفحات المستخدم الفعلية في بيئة البناء.
7. يتعامل عامل SharedWorker الحالي مع قاعدة تشغيلية تجريبية واحدة في الوقت نفسه لتقليل احتمالات تعارض VFS والملفات.

## واجهة الاستخدام التجريبية

`window.MotoDBStorageAdapter.createSqliteDriver({ databaseName: 'bakry_erp_stage3c_probe.sqlite' })`

ثم `initialize()` لفتح قاعدة الاختبار، و`execute(...)` أو `commitBatch(...)` لتنفيذ العمليات، ثم `integrityCheck()` و`close()`.

لا تستخدم هذه الواجهة لبيانات المعرض الحقيقية في V9.3.56. هذه الواجهة مخصصة لاختبارات المرحلة فقط.

## بوابة قبول المرحلة

تم اختبار منطق SQL/المعاملات تلقائيًا باستخدام SQLite المدمجة مع Node.js، لكن هذا ليس اختبارًا لـ OPFS في المتصفح. لا تعتبر مرحلة 3C مقبولة نهائيًا ولا تبدأ ترحيل بيانات المنشأة قبل:
- فتح قاعدة Stage 3C معزولة داخل متصفح مستهدف فعليًا.
- نجاح القراءة والكتابة وRollback و`integrity_check` بعد إعادة فتح العامل.
- اختبار إعادة تحميل الصفحة وتعدد التبويبات وPWA.
- إغلاق فجوة FileSystemDirectoryHandle وتصميم خزنة آمنة للأسرار قبل ترحيل كامل مخازن النظام.
