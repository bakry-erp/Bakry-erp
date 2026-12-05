# خارطة استكمال Bakry ERP — V9.3.73

## الإصلاح الحالي
تم إصلاح مسار الشاشة البيضاء الناتج عن حالة `bakry-auth-pending` التي كانت تخفي شاشة الدخول والتطبيق معًا. أضيفت آلية fail-open بمهلة محددة، وتحديث اسم Cache الخاص بالـ Service Worker.

## الملفات المستبدلة
- `index.html`
- `owner.html`
- `sqlite-test.html`
- `sw.js`
- `css/bakry-stability.css`
- `css/app-release.css`
- `js/core/app-release.js`
- `js/platform/auth-state-bootstrap.js`

## ملفات جديدة
- `independent-api-repository/tests/v9373-auth-restore-fail-open.test.js`
- `README_APPLY_V9_3_73_AR.md`
- `Bakry_ERP_V9_3_73_PHASE_CONTINUATION_AND_ROADMAP_AR.md`
- `release-notes/BAKRY_ERP_V9_3_73_IMPLEMENTATION_REPORT_AR.md`
- `release-notes/BAKRY_ERP_V9_3_73_FILE_CHANGE_MANIFEST.json`
- `release-notes/BAKRY_ERP_V9_3_73_TEST_RESULTS.txt`

## المحذوف
لا يوجد.

## المراحل المتبقية
1. اختبار ميداني لظهور الدخول واستعادة الجلسة على Brave والهاتف والكمبيوتر.
2. إصلاح أي أخطاء متبقية في استعادة الجلسة بناءً على Console والتقرير.
3. استكمال Stage 5C للقراءة فقط وإصدار جرد العلاقات.
4. تحليل العلاقات العشر القديمة دون تعديل البيانات.
5. استكمال واختبار SQLite مستقلًا.
6. بعد اعتماد SQLite فقط: إنشاء قاعدة نظيفة واستيراد نسخة Backup الأصلية ومطابقة الأرصدة والسجلات.
7. اعتماد التشغيل المحلي دون إنترنت؛ المزامنة السحابية مؤجلة.

## الثوابت
لا ترحيل من IndexedDB إلى SQLite، لا حذف أو تعديل بيانات Brave، لا استيراد Backup في هذا الإصدار، ولا مزامنة سحابية.
