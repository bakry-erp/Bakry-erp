# اختبار قبول SQLite Stage 3C — دليل QA

هذا الدليل مخصص لاختبار بيئة التطوير فقط. لا تستبدل به قاعدة البيانات الحية ولا تستخدم بيانات عملاء حقيقية.

## حدود الاختبار

- استخدم اسم قاعدة اختبار فقط: `bakry_erp_stage3c_probe.sqlite`.
- يجب أن يظهر في نتائج `inspect()` أن `liveWritesEnabled` تساوي `false` وأن مصدر التطبيق لا يزال `MotoDB/IndexedDB`.
- لا تنفذ أي ترحيل للبيانات ولا تغير محرك التشغيل الافتراضي.
- يلزم HTTPS/localhost ومتصفح يدعم SharedWorker وOPFS. فشل شرط من هذه الشروط لا يعطل IndexedDB.

## خطوات الاختبار عند توفر متصفح فعلي

1. افتح نسخة التطوير المنشورة بعد تحديث Service Worker.
2. من أدوات المطور، تحقق من وجود `window.BakrySQLiteBridge` و`window.MotoDBStorageAdapter`.
3. نفذ `await BakrySQLiteBridge.inspect()` وتأكد من أن `liveWritesEnabled` تساوي `false`.
4. أنشئ Driver بالاسم التجريبي أعلاه ثم نفذ `initialize()`.
5. نفذ كتابة وقراءة تجريبيتين في `customers` باستخدام سجل اختباري اصطناعي فقط.
6. اختبر معاملة متعددة العمليات بها تعارض مفتاح متعمد، وتأكد من أن السجل الأول لم يُحفظ بعد Rollback.
7. نفذ `integrityCheck()` وتأكد من نتيجة `ok`.
8. نفذ `close()`، ثم أعد فتح نفس قاعدة الاختبار وتأكد من استمرار نتيجة الاختبار.
9. اختبر إعادة تحميل الصفحة وتبويبًا ثانيًا. لا تفترض أن مشاركة القاعدة تعمل دون قياس.

## مثال اختبار معزول

```js
const sqliteDriver = MotoDBStorageAdapter.createSqliteDriver({
  databaseName: 'bakry_erp_stage3c_probe.sqlite'
});

await sqliteDriver.initialize();
await sqliteDriver.execute([{
  store: 'customers',
  method: 'put',
  value: { id: 930056, name: 'Stage 3C Probe — synthetic record' }
}]);

const rows = await sqliteDriver.execute([{
  store: 'customers',
  method: 'get',
  key: 930056
}]);
console.log(rows[0]);
console.log(await sqliteDriver.integrityCheck());
await sqliteDriver.close();
```

هذا المثال يكتب في ملف OPFS تجريبي منفصل فقط، ولا يمس IndexedDB أو قاعدة بيانات المعرض. لا تنفذ المثال إلا في نسخة اختبار؛ لا توجد وظيفة حذف ملف الاختبار في هذه الواجهة بعد.

## ما لم يختبر في بيئة البناء

لم يُشغّل OPFS أو SharedWorker داخل Chrome/Opera أو Android/PWA فعليًا. اختبارات V9.3.56 الآلية تستخدم SQLite من Node.js لاختبار منطق SQL والمعاملات، ولا تثبت توافق OPFS/VFS في المتصفح أو عمله Offline.
