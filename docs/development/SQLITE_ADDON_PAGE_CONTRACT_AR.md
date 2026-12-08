# عقد إضافة صفحات وأنظمة جديدة إلى Bakry ERP — SQLite

## الهدف

يجب أن تُضاف أي صفحة مستقبلية كوحدة مستقلة قابلة للتسجيل عبر واجهات SQLite الحالية، من دون نسخ منطق قاعدة البيانات داخل الصفحة أو تعديل الأنظمة القديمة لمجرد إظهار الصفحة. لا تُنشأ علاقة مع نظام قائم إلا إذا كانت علاقة عمل فعلية ومطلوبة.

## الحالة الأولى: صفحة جديدة تستخدم مخازن موجودة

استخدم `window.BakrySQLiteFeatureRegistration.registerPage()` لتعريف الصفحة وربطها بوحدات SQLite المسجلة مسبقًا. يجب أن يتضمن التعريف:

- `key`: مفتاح فريد للصفحة بصيغة `kebab-case`.
- `pageId`: معرّف عنصر DOM فريد مطابق للعنصر الموجود في الواجهة.
- `title`: عنوان واضح.
- `component`: اسم المكون عند الحاجة.
- `modules`: قائمة بالوحدات الموجودة التي تحتاجها الصفحة فقط.

بعد التسجيل، احصل على Repository عبر `window.BakrySQLitePageBindings.getRepositoryForStore()` أو واجهة الوحدة المسجلة. لا تكتب SQL أو تخزن بيانات أعمال في `localStorage` أو `IndexedDB` من داخل الصفحة.

مثال توضيحي:

```js
const page = window.BakrySQLiteFeatureRegistration.registerPage({
  key: 'warranty-followup',
  pageId: 'warranty-followup-page',
  title: 'متابعة الضمان',
  component: 'WarrantyFollowup',
  modules: ['sales', 'units']
});
```

## الحالة الثانية: ميزة جديدة تحتاج مخزن SQLite جديدًا

استخدم `registerFeature()` لتسجيل تعريف Schema + Repository Module + Page Binding كوحدة إضافية واحدة. يجب أن تتوفر:

1. `schema.moduleId` و`module.id` متطابقان وفريدان.
2. `schema.schemaVersion` أكبر من رقم المخطط الحالي، و`module.schemaVersion` مطابق له.
3. `schema.migrationKey` فريد ومطابق لملف ترحيل SQL المخصص.
4. قائمة `schema.stores` مطابقة تمامًا لقائمة `module.stores`.
5. العلاقات المعرفة في `schema.relationships` تكون ضرورية وظيفيًا فقط، وتشير إلى مخازن مسجلة.
6. تعتمد الصفحة على `moduleId` ووحدات أخرى موجودة تحتاجها فعليًا.

التسجيل الأولي يبقى بحالة `pending-migration` ولا يسمح بكتابة بيانات تشغيلية قبل إضافة ترحيل SQL المرقّم واختبار تطبيقه على قاعدة فارغة وقاعدة تحتوي بيانات. واجهة التسجيل تتراجع عن التسجيلات الجزئية إذا فشل أحد مكونات Schema/Registry/Page Binding.

## حدود يجب عدم تجاوزها

- لا تعدّل جداول أو شاشات العملاء والمبيعات والأقساط أو غيرها لمجرد إضافة صفحة مستقلة.
- لا تضف fallback إلى IndexedDB أو تخزين داخل الذاكرة لبيانات المعرض.
- لا تفتح قاعدة SQLite ثانية من الصفحة؛ جميع العمليات تمر عبر Dedicated Worker وRepository Runtime الحاليين.
- لا تضف Foreign Key أو Cascade أو علاقة افتراضية من دون سبب تجاري موثق واختبار حذف/تحديث.
- سجّل الأحداث والتغييرات عبر طبقة Repository وعمليات التدقيق القائمة.
- حدّث بيان الإصدار ونسخ الكاش وService Worker واختبارات الانحدار ضمن الإصدار نفسه عند تعديل أصول التشغيل.

## مرجع التنفيذ

- `js/data/sqlite-extension-registration.js`
- `js/data/sqlite-domain-schema-catalog.js`
- `js/data/sqlite-module-registry.js`
- `js/data/sqlite-page-repository-bindings.js`
- `js/data/sqlite-repository-contracts.js`
- `js/data/sqlite-repository-runtime.js`

وجود هذا العقد لا يعني أن الصفحة الجديدة سُجلت تلقائيًا؛ يجب أن يستدعي تنفيذ الميزة واجهة التسجيل، وتُضاف اختبارات تثبت الربط مع SQLite والمخطط والتراجع عند فشل التسجيل.
