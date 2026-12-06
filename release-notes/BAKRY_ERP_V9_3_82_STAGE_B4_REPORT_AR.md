# Bakry ERP V9.3.82 — تقرير المرحلة B4: ربط صفحات البرنامج بمستودعات SQLite

**الإصدار الأساسي:** V9.3.81  
**الإصدار الناتج:** V9.3.82  
**نطاق الإصدار:** Stage B4 — Page Repository Integration  
**نوع التسليم:** مشروع كامل، تحديث واحد شامل

## 1. ملخص التنفيذ

تم إنشاء طبقة ربط بين صفحات Bakry ERP الحالية ووحدات SQLite Repository، مع إبقاء `MotoDB` هو مزود البيانات التشغيلي الافتراضي. أصبح بالإمكان توجيه قراءات الأعمال إلى SQLite في وضع تجريبي للقراءة فقط، مع حظر مسارات الكتابة أثناء هذا الوضع.

هذا الإصدار لا يحوّل SQLite إلى محرك التشغيل الحي، ولا يفعّل عمليات الحفظ أو التعديل أو الحذف على SQLite. التحويل التشغيلي مؤجل إلى B5 وبعد اختبارات التكامل وموافقة المستخدم الصريحة.

## 2. ما تم تنفيذه

### أ. سجل ربط صفحات البرنامج

أضيف `sqlite-page-repository-bindings.js`، ويتضمن:

- ربط 16 صفحة/مكوّنًا حاليًا بوحدات SQLite المسجلة.
- إتاحة واجهة موحدة لكل صفحة للوصول إلى Repository المصرح به.
- دعم `readSnapshot` و`countStores` وواجهات تجهيز خطط الإنشاء والتعديل والحذف؛ هذه الخطط لا تنفذ كتابة تشغيلية.
- تسجيل صفحة مستقبلية عبر `registerPage` مع التحقق من المفتاح والمعرف والوحدات وعدم التكرار.
- إضافة الصفحة الجديدة من خلال Registry وSchema extension عند الحاجة، دون تعديل تعريفات الأنظمة القديمة لمجرد تسجيل الصفحة.

### ب. توجيه مزود البيانات

أضيف `sqlite-page-data-router.js`:

- `MotoDB` يظل المزود الافتراضي في التطبيق.
- يمكن اختيار `sqlite-readonly` لتوجيه قراءات الأعمال إلى SQLite.
- جميع واجهات الكتابة التجارية محظورة عند اختيار SQLite للقراءة فقط، بما فيها مسارات CRUD والدفعات والتحصيل وتغيير جدول الأقساط والعمليات الخام ومسارات المسح.
- العودة إلى `motodb` تغلق اتصال SQLite وتحرر قفل OPFS/Web Lock.
- لا يوجد مزج بين قراءة مزود وكتابة مزود آخر أثناء وضع SQLite التجريبي.

### ج. تشخيص B4

أضيف `sqlite-page-integration-diagnostics.js` وقسم جديد في `sqlite-test.html` بعنوان **Stage B4 — ربط صفحات البرنامج بمستودعات SQLite**.

الفحص:

- يتحقق من سجل الوحدات والصفحات.
- ينفذ `COUNT` فقط على مخازن السجلات الـ19.
- لا يقرأ محتوى السجلات أو البيانات الشخصية.
- لا ينفذ أي كتابة.
- يعرض عدد الوحدات والصفحات والمخازن وحالة القراءة فقط.

### د. الأنظمة ذات الطبيعة الخاصة

- **رقم الصادر:** صفحة مستقلة مرتبطة بوحدة `outgoing-register` ومخزن `outgoing_records`.
- **الجرد الشامل:** صفحة مشتقة تقرأ من أنظمة المصدر ولا تمتلك نسخة بيانات تشغيلية مكررة.
- **جرد تجاوز 6 شهور:** صفحة مشتقة من المبيعات والأقساط والتحصيل والبيانات المرتبطة.
- **الضامنون:** صفحة العرض الحالية مشتقة من ضمانات الفواتير؛ أضيف تعريف `guarantor-directory` كمستودع مستقل قابل للاستخدام لاحقًا دون تحويل صفحة الضامنين الحالية إلى مصدر بيانات مكرر.
- **المشتريات:** الوحدة موجودة في كتالوج الأنظمة، لكن صفحة شراء مستقلة غير موجودة في واجهة V9.3.82؛ لا ندعي أن صفحة مشتريات تم ربطها.

## 3. عدد الوحدات والصفحات والمخازن

| البند | العدد |
|---|---:|
| وحدات SQLite المسجلة | 23 |
| روابط الصفحات/المكونات الحالية | 16 |
| مخازن السجلات التي يفحصها B4 | 19 |

هذه أعداد التسجيل في طبقة الربط، وليست دليلًا على أن جميع شاشات البرنامج أصبحت تعمل تشغيليًا على SQLite.

## 4. ما لم يتم في هذا الإصدار

- لم يتم تحويل مزود البيانات الافتراضي من MotoDB إلى SQLite.
- لم يتم تفعيل الكتابة التشغيلية في SQLite.
- لم يتم تنفيذ عمليات CRUD حية على قاعدة المعرض.
- لم يتم إجراء ترحيل أو نسخ أو مطابقة بيانات من IndexedDB.
- لم يتم تغيير Schema V3 أو Protocol 3.
- لم يتم تنفيذ CloudSync أو أي ربط Neon/Cloudflare/Render.
- لم يتم اعتماد B5 أو التحويل التشغيلي.
- لم يتم إجراء اختبار ميداني على أجهزة المستخدم لهذا الإصدار بعد.

## 5. الإصدار والكاش ومراجع الملفات

| العنصر | القيمة |
|---|---|
| التطبيق المركزي | `V9.3.82` |
| SQLite Bridge | `9.3.82` |
| Dedicated Worker | `9.3.82` |
| Service Worker Cache | `bakry-erp-local-v9382` |
| SQLite Schema | V3 دون تغيير |
| Bridge Protocol | 3 دون تغيير |

تم تحديث مراجع التحميل في HTML وWorker وService Worker، وإضافة ملفات Router وPage Bindings وتشخيص B4 إلى التحميل والكاش.

## 6. الملفات المتغيرة

### ملفات جديدة — 4 ملفات برمجية

```text
js/data/sqlite-page-data-router.js
js/data/sqlite-page-repository-bindings.js
js/data/sqlite-page-integration-diagnostics.js
independent-api-repository/tests/sqlite-page-integration-b4.test.js
```

### ملفات مستبدلة — 29 ملفًا

```text
index.html
owner.html
sqlite-test.html
sw.js
js/core/app-release.js
js/data/sqlite-business-module-catalog.js
js/data/sqlite-db.dedicated-worker.js
js/data/sqlite-desktop-surface-diagnostics.js
js/data/sqlite-diagnostics-page.js
js/data/sqlite-domain-schema-catalog.js
js/data/sqlite-repository-contracts.js
js/data/sqlite-repository-runtime.js
js/data/sqlite-runtime-bridge.js
js/data/sqlite-storage-engine.js
independent-api-repository/tests/sqlite-clean-engine-foundation.test.js
independent-api-repository/tests/sqlite-repository-core.test.js
independent-api-repository/tests/sqlite-runtime-bridge.test.js
independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js
independent-api-repository/tests/sqlite-stage3d-diagnostics.test.js
independent-api-repository/tests/sqlite-stage3f-cross-device-runtime.test.js
independent-api-repository/tests/sqlite-stage3g-desktop-3i.test.js
independent-api-repository/tests/sqlite-stage3g-multitab-local.test.js
independent-api-repository/tests/sqlite-stage4-migration-planner.test.js
independent-api-repository/tests/sqlite-stage5-shadow-verification.test.js
independent-api-repository/tests/sqlite-stage5b-worker-version-handshake.test.js
independent-api-repository/tests/sqlite-typed-repository.test.js
independent-api-repository/tests/v9372-release-centralization-and-stage5c-progress.test.js
independent-api-repository/tests/v9373-auth-restore-fail-open.test.js
independent-api-repository/tests/v9374-release-root-dom-regression.test.js
```

### ملفات محذوفة

لا توجد.

القائمة المرجعية الكاملة مع بصمات SHA-256 موجودة في:
`release-notes/BAKRY_ERP_V9_3_82_FILE_CHANGE_MANIFEST.json`.

## 7. نتائج الاختبارات الآلية

- `npm test`: 518 اختبارًا إجمالًا.
- 516 ناجحًا.
- صفر فشل.
- اختباران متجاوزان بسبب عدم تثبيت تبعيات اختبارات HTTP الخاصة بالخادم في بيئة التنفيذ.
- فحص صياغة JavaScript للملفات الأساسية الجديدة والمتغيرة: ناجح.
- فحص مراجع Service Worker: 143 مرجعًا، صفر ملفات مفقودة.

التفاصيل في `release-notes/BAKRY_ERP_V9_3_82_TEST_RESULTS.txt`.

## 8. الاختبار الميداني المطلوب

بعد نشر V9.3.82:

1. افتح صفحة اختبار SQLite.
2. لا تشغّل Stage 5B أو Stage 5C؛ فهما تدقيق تاريخي منفصل عن مسار بناء SQLite النظيفة.
3. شغّل القسم 11: **فحص ربط صفحات B4 ومخازن SQLite**.
4. صدّر/انسخ JSON الناتج وأرسله للمراجعة.

النتيجة المتوقعة في قاعدة الاختبار النظيفة: `page-bindings-ready-readonly`، مع 23 وحدة و16 ربط صفحة و19 مخزن سجل، وعدم تفعيل الكتابة.

لا تحذف قاعدة OPFS ولا تمسح تخزين المتصفح. لم يتغير Schema في هذا الإصدار، ولذلك لا توجد ترقية مخطط مطلوبة من V3.

## 9. رسالة Commit

```text
Bind ERP pages to SQLite repositories
```

## 10. القرار التالي

بعد نجاح فحص B4 ميدانيًا، ننتقل إلى **B5 — اختبارات التكامل والتحويل التشغيلي**. يظل MotoDB مزود التشغيل الافتراضي إلى أن تكتمل اختبارات B5، وتُعتمد خطة التحويل، ويصدر إذن صريح من المستخدم. كما يبقى اختبار استعادة سلوك Reload والتبويبات مقارنةً بـV9.3.67 ضمن اختبارات الاستقرار، ولا يُعد مكتملًا بمجرد نجاح تشخيص B4.
