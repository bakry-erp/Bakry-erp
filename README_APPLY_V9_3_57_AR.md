# تطبيق Bakry ERP V9.3.57 — اختبار SQLite عبر OPFS

## الإصدار

`Bakry_ERP_V9_3_57_Stage_3D_SQLite_OPFS_Diagnostics.zip`

المشروع كامل، مبني مباشرة على V9.3.56، وليس Patch.

## ما الجديد؟

أُضيفت صفحة تشخيص مستقلة لا تحتاج تسجيل دخول أو أدوات مطور:

`https://bakry-erp.github.io/Bakry-erp/sqlite-test.html`

بعد استبدال ملفات المستودع بالمشروع الكامل ونشر GitHub Pages، افتح الرابط من Chrome على الهاتف واضغط **بدء اختبار SQLite الآن**. إذا ظهر استمرار البيانات «بانتظار»، أعد تحميل الصفحة وشغّل الاختبار مرة ثانية، ثم انسخ التقرير وأرسله.

## النشر على GitHub

1. احتفظ بنسخة V9.3.56 كنسخة رجوع.
2. استبدل ملفات المستودع بمحتويات هذا ZIP كاملة، مع الاحتفاظ بإعدادات GitHub وSecrets خارج الملفات.
3. استخدم رسالة Commit:

```text
Add mobile SQLite OPFS diagnostics
```

4. انتظر اكتمال نشر GitHub Pages، ثم افتح رابط صفحة الاختبار أعلاه.

## حدود السلامة

- لا يوجد ترحيل بيانات في V9.3.57.
- IndexedDB يظل محرك التشغيل الأساسي، وإصداره يظل 8.
- الاختبار يكتب فقط في قاعدة OPFS منفصلة باسم `bakry_erp_stage3c_mobile_probe.sqlite`، كما ينشئ محرك الفحص ملف Probe تقنيًا منفصلًا باسم `bakry_erp_runtime_probe.sqlite`.
- لا تُحذف قواعد IndexedDB أو النسخ الاحتياطية، ولا يتم فتح قاعدة المعرض الحقيقية أو تعديلها.
- لا توجد تغييرات على Neon أو Cloudflare أو تسجيل الدخول والاشتراكات.

## ملفات وتقارير الإصدار

راجع:
- `release-notes/BAKRY_ERP_V9_3_57_STAGE_3D_REPORT_AR.md`
- `release-notes/BAKRY_ERP_V9_3_57_PHASE_CONTINUATION_AND_ROADMAP_AR.md`
- `release-notes/BAKRY_ERP_V9_3_57_FILE_CHANGE_MANIFEST.json`
- `release-notes/BAKRY_ERP_V9_3_57_TEST_RESULTS.txt`
- `database/sqlite/SQLITE_STAGE_3D_MOBILE_TEST_AR.md`

الاختبارات الآلية لا تغني عن تشغيل الاختبار الفعلي من الهاتف. لم يتم ادعاء نجاح OPFS على جهاز فعلي قبل استلام تقرير الصفحة.
