# تقرير Bakry ERP V9.3.66 — Stage 5A.1: تشخيص سبب العلاقات اليتيمة

## الهدف

هذا الإصدار يعالج نقص التشخيص الذي ظهر في V9.3.65: كان التقرير يعلن وجود علاقة يتيمة واحدة دون تحديد المخزن والحقل والعلاقة المستهدفة. التغيير هنا تشخيصي فقط؛ لا يعدّل السجل المخالف ولا يصلح العلاقة تلقائيًا.

## ما الذي تغير؟

1. لكل علاقة غير موجود مفتاحها المستهدف، يعرض التقرير اسم مخزن المصدر، اسم الحقل المرجعي، ومخزن الهدف.
2. يحدد موضع السجل بترتيبه داخل المخزن حسب ترتيب مفتاح IndexedDB، دون كشف المفتاح الخام.
3. ينتج بصمة HMAC قصيرة لمفتاح السجل وبصمة منفصلة لقيمة المرجع. مفتاح HMAC عشوائي لكل تشغيل ولا يتم حفظه.
4. يميز بين حالتين:
   - `target-key-not-found`: لم يوجد مفتاح مطابق في المخزن الهدف.
   - `possible-key-type-mismatch`: لا يوجد تطابق حرفي، لكن توجد قيمة مرشحة في المخزن الهدف لها نفس التمثيل النصي ونوع مختلف، مثل رقم `27` مقابل نص `"27"`. هذا مؤشر للمراجعة وليس قبولًا تلقائيًا للعلاقة.
5. يجمع النتائج حسب `sourceStore.sourceField → targetStore`، ويحتفظ بحد أقصى 100 تفصيل في التقرير، ويعرض حتى 20 تفصيلًا في الواجهة مع العدد الكلي.

## حدود الحماية

- قاعدة IndexedDB تُفتح في معاملة `readonly` فقط.
- لا توجد أوامر `put` أو `add` أو `delete` أو `clear` على مصدر IndexedDB.
- لا يتم إصلاح السجل أو تغيير أي علاقة تلقائيًا.
- لا يتم نسخ أجسام السجلات إلى SQLite.
- لا يتم إرسال مفاتيح أو قيم العلاقات الخام إلى Worker أو حفظها في SQLite أو التقرير.
- تفاصيل التشخيص تتضمن أسماء المخازن والحقول وأنواع القيم وترتيب السجل وبصمات HMAC مختصرة فقط.
- SQLite تظل ملف اختبار منفصلًا يحفظ Manifest HMAC والملخصات فقط.
- `liveWritesEnabled=false`، وتظل IndexedDB محرك التشغيل الفعلي.
- لا توجد قراءة أو مزامنة سحابية مع Neon أو Cloudflare.

## ما الذي يجب أن يظهر في إعادة الاختبار؟

إذا استمرت العلاقة اليتيمة، سيعرض V9.3.66 تفصيلًا بالشكل التالي (مثال توضيحي فقط وليس نتيجة بياناتك):

- المخزن المصدر: `installments`
- الحقل: `saleId`
- المخزن الهدف: `sales`
- التصنيف: `target-key-not-found` أو `possible-key-type-mismatch`
- موضع السجل داخل المخزن حسب ترتيب المفتاح
- بصمة مصدر وبصمة مرجع مختصرتان دون إظهار القيم

لا يعني وجود مرشح اختلاف نوع أن الرقم والنص متكافئان في قاعدة البيانات. يجب مراجعة بنية البيانات ومنطق الربط أولًا.

## نتائج التحقق البرمجي في بيئة البناء

- اختبارات Node.js: 445 إجمالًا، 443 ناجحًا، صفر فاشل، واختباران متجاوزان.
- اختبارات جديدة/معدلة للمرحلة 5A.1: تغطي تحديد العلاقة اليتيمة، واكتشاف مرشح اختلاف نوع المفتاح، وحد التفاصيل الأقصى، وعدم تسريب القيم الخام.
- فحص صياغة JavaScript: 180 ملفًا، دون أخطاء.
- HTML IDs: `index.html` عدد 619 دون تكرار؛ `owner.html` عدد 32 دون تكرار؛ `sqlite-test.html` عدد 36 دون تكرار.
- Service Worker CORE: 127 مرجعًا محليًا، ولا توجد ملفات مفقودة.
- لا يمكن لاختبارات Node.js أن تحل محل إعادة الاختبار داخل Brave أو Chrome على أجهزتك؛ يلزم تشغيل V9.3.66 ميدانيًا.

## الملفات

- ملفات مستبدلة: 38.
- ملفات جديدة خاصة بالتقارير والتسليم: 6.
- ملفات محذوفة: 0.
- عدد ملفات المشروع بعد التسليم: 570.

### قائمة الملفات المستبدلة

- `independent-api-repository/tests/bakry-v936-regression.test.js`
- `independent-api-repository/tests/cloud-login-stability.test.js`
- `independent-api-repository/tests/cloud-restore-regression.test.js`
- `independent-api-repository/tests/login-ui-regression.test.js`
- `independent-api-repository/tests/moto-db-storage-adapter.test.js`
- `independent-api-repository/tests/owner-login-release.test.js`
- `independent-api-repository/tests/platform-isolation-v939.test.js`
- `independent-api-repository/tests/sqlite-foundation.test.js`
- `independent-api-repository/tests/sqlite-runtime-bridge.test.js`
- `independent-api-repository/tests/sqlite-stage3d-diagnostics.test.js`
- `independent-api-repository/tests/sqlite-stage3f-cross-device-runtime.test.js`
- `independent-api-repository/tests/sqlite-stage3g-desktop-3i.test.js`
- `independent-api-repository/tests/sqlite-stage3g-multitab-local.test.js`
- `independent-api-repository/tests/sqlite-stage4-migration-planner.test.js`
- `independent-api-repository/tests/sqlite-stage5-shadow-verification.test.js`
- `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js`
- `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js`
- `independent-api-repository/tests/v9325-primary-cloudonly-device-model.test.js`
- `independent-api-repository/tests/v9327-outbox-ownership.test.js`
- `independent-api-repository/tests/v9330-shared-session-idle.test.js`
- `independent-api-repository/tests/v9332-secondary-realtime-conflict-isolation.test.js`
- `independent-api-repository/tests/v9333_import_batch_and_deadline.test.js`
- `independent-api-repository/tests/v9335-cloud-connection-regression.test.js`
- `independent-api-repository/tests/v9340-tenant-login-diagnostic-stage.test.js`
- `independent-api-repository/tests/v9345-local-audit-storage.test.js`
- `independent-api-repository/tests/v9347-operations-performance.test.js`
- `independent-api-repository/tests/v9348-page-container-regression.test.js`
- `independent-api-repository/tests/v9349-outgoing-license-modal.test.js`
- `independent-api-repository/tests/v9350-local-backup-directory.test.js`
- `independent-api-repository/tests/v9351-database-export-repair.test.js`
- `index.html`
- `js/data/sqlite-db.dedicated-worker.js`
- `js/data/sqlite-diagnostics-page.js`
- `js/data/sqlite-runtime-bridge.js`
- `js/data/sqlite-stage5-shadow-verification.js`
- `js/data/sqlite-storage-engine.js`
- `sqlite-test.html`
- `sw.js`

### الملفات الجديدة

- `Bakry_ERP_V9_3_66_PHASE_CONTINUATION_AND_ROADMAP_AR.md`
- `README_APPLY_V9_3_66_AR.md`
- `release-notes/BAKRY_ERP_V9_3_66_STAGE_5A_1_RELATIONSHIP_DIAGNOSTICS_REPORT_AR.md`
- `release-notes/BAKRY_ERP_V9_3_66_TEST_RESULTS.txt`
- `release-notes/COMMIT_V9_3_66.txt`
- `release-notes/BAKRY_ERP_V9_3_66_FILE_CHANGE_MANIFEST.json`

## Commit

`Diagnose Stage 5 orphan relationships`

## القرار

V9.3.66 جاهز لإعادة تشغيل تشخيص Stage 5A.1. لن نصلح العلاقة في البيانات أو ننتقل إلى Stage 5B حتى يحدد التقرير الجديد المخزن والحقل والهدف ونوع الحالة، ثم تتم مراجعة السبب بصورة آمنة.
