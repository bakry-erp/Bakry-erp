# تقرير تنفيذ Bakry ERP V9.3.74

## الخلاصة
تم تحديد سبب الشاشة البيضاء في تعديل توحيد رقم الإصدار، وليس في قاعدة البيانات أو SQLite أو استعادة الجلسة.

## السبب الجذري
النسختان V9.3.72 وV9.3.73 تحتويان داخل `js/core/app-release.js` على:
`document.documentElement.dataset.appRelease = RELEASE_VERSION;`

هذا يحول `<html>` إلى عنصر يحمل `data-app-release`. ثم يستهدف السكربت:
`document.querySelectorAll('[data-app-release]')`
ويكتب `node.textContent = RELEASE_VERSION` لكل عنصر. يتضمن ذلك عنصر `<html>` نفسه؛ والنتيجة حذف عناصر الصفحة التابعة له وترك النص `V9.3.72` أو `V9.3.73` ظاهرًا. هذا يطابق لقطة الشاشة والفيديو المرفقين.

## التعديل
1. استبدال `dataset.appRelease` بـ `dataset.releaseVersion` على عنصر الجذر، ليصبح attribute منفصلًا `data-release-version`.
2. الإبقاء على `[data-app-release]` للشارات المرئية.
3. إضافة استبعاد احتياطي لعنصري `document.documentElement` و`document.body`.
4. تحديث script URL في صفحات index/owner/sqlite-test إلى V9.3.74.
5. رفع Service Worker cache key إلى `bakry-erp-local-v9374`.
6. تحديث اختبارات التوافق القائمة وإضافة اختبار انحدار مخصص يحاكي سلوك selector.

## الاختبارات
الأمر:
`node --test tests/*.test.js`

النتيجة الفعلية:
- tests: 486
- pass: 484
- fail: 0
- skipped: 2

اختبار الانحدار الجديد:
`release marker never matches the html root and never replaces the page DOM` — ناجح.

لم يتم تشغيل متصفح Brave الحقيقي داخل بيئة الاختبار، لذلك يبقى التحقق الميداني مطلوبًا بعد النشر.

## قائمة التغييرات
### مستبدلة (9)
- `index.html`
- `owner.html`
- `sqlite-test.html`
- `sw.js`
- `js/core/app-release.js`
- `independent-api-repository/tests/v9372-release-centralization-and-stage5c-progress.test.js`
- `independent-api-repository/tests/v9373-auth-restore-fail-open.test.js`
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js`
- `independent-api-repository/tests/sqlite-stage3g-multitab-local.test.js`

### جديدة (7)
- `independent-api-repository/tests/v9374-release-root-dom-regression.test.js`
- `README_APPLY_V9_3_74_AR.md`
- `Bakry_ERP_V9_3_74_PHASE_CONTINUATION_AND_ROADMAP_AR.md`
- `release-notes/BAKRY_ERP_V9_3_74_IMPLEMENTATION_REPORT_AR.md`
- `release-notes/BAKRY_ERP_V9_3_74_FILE_CHANGE_MANIFEST.json`
- `release-notes/BAKRY_ERP_V9_3_74_TEST_RESULTS.txt`
- `release-notes/COMMIT_V9_3_74.txt`

### محذوفة
- لا يوجد (0).

## رسالة Commit
`Fix release badge page DOM wipe`

## حدود التنفيذ
- لم تُمس بيانات المعرض أو IndexedDB.
- لم يتم ترحيل IndexedDB إلى SQLite.
- لم يتم فتح SQLite التجريبية للكتابة.
- لم يتم استيراد نسخة Backup.
- Stage 5C والجرد الميداني ما زالا غير مكتملين.
