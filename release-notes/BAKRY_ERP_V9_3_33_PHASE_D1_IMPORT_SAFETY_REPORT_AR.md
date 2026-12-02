# تقرير تسليم Bakry ERP V9.3.33 — المرحلة D / الدفعة الأولى

## نقطة الأساس
- مبني على المشروع الكامل V9.3.32 Phase C Smart Sync.
- هذه الدفعة الأولى من المرحلة D وتركّز على سلامة استيراد JSON الكبير ومراجعة المزامنة السابقة للاستيراد.
- المرحلة D لم تكتمل بعد؛ البث الخادمي الحقيقي وواجهة حل التعارضات ودمج الحقول ما زالت ضمن الدفعات التالية.

## ما تم فحصه
- مسار استيراد JSON داخل `js/modules/settings.js`.
- قفل الاستيراد والمزامنة في `js/cloud-sync.js`.
- عمليات IndexedDB الفردية والجماعية وطابور Outbox في `js/data/moto-db-records.js`.
- طلبات السحابة وتحميل الاستجابات الكبيرة.
- تسجيل الدخول وتجديد الجلسات كمسارات حساسة يجب عدم تغييرها.

## سبب المشكلة المحتمل في شاشة 34%
كانت واجهة الاستيراد تعرض 34% قبل استدعاء `CloudSync._syncExclusive()`، ثم لا تعرض تفاصيل تقدم المصالحة السحابية. كما أن مهلة الطلب كانت تُلغى بعد اكتمال `fetch()` وقبل اكتمال قراءة `response.json()`؛ لذلك لم تكن المهلة تغطي كامل استهلاك استجابة كبيرة.

كذلك كان مسار الدمج يستدعي `MotoDB.add()` داخل قفل استيراد حصري. في المتصفحات التي تدعم Web Locks، هذا قد يؤدي إلى طلب قفل مشترك متداخل بالاسم نفسه من داخل القفل الحصري، وهو نمط غير آمن وقد ينتظر دون تقدم. وكان كل سجل يُحفظ في عملية مستقلة مع قراءة Outbox المتراكم، ما يرفع تكلفة استيراد عشرات الآلاف من السجلات.

هذه نتائج مراجعة للكود تفسر أسبابًا محتملة قوية؛ لا يمكن الجزم بأن سبب تعليق جلسة المستخدم السابقة واحد منها دون سجلات تشغيل تلك الجلسة.

## التعديلات
1. أبقينا مهلة طلب السحابة فعالة حتى انتهاء قراءة جسم الاستجابة JSON، وأضفنا خطأ مهلة واضحًا لقراءة الجسم.
2. أضفنا مهلة أطول ومحددة (120 ثانية) لقراءة جداول اللقطة الكاملة أثناء المزامنة الأولية.
3. أضفنا callbacks لتقدم مصالحة اللقطة، صفحات التغييرات، ورفع Outbox؛ شاشة الاستيراد لم تعد تبقى صامتة عند 34% أثناء هذه المراحل.
4. قسمنا إدخال سجلات JSON إلى دفعات IndexedDB من 100 سجل لكل جدول/دفعة.
5. استخدمنا `_addBatchUnlocked` داخل قفل الاستيراد الحالي لتجنب طلب قفل مستخدم متداخل.
6. أضفنا مسار رجوع آمنًا: إذا فشلت دفعة بسبب قيد IndexedDB، تتم محاولة السجلات منفردة حتى لا تسقط الدفعة كلها.
7. أضفنا مسار Outbox سريعًا للسجلات ذات الهويات السحابية الجديدة، لتجنب إعادة قراءة Outbox بالكامل في كل دفعة.
8. أضفنا كشف تصادم المعرف الداخلي قبل الكتابة، مع تخطي السجل المتصادم بدل استبدال سجل موجود.
9. حدّثنا cache-busting للملفات المعدلة ورفعنا Service Worker cache إلى v60.

## حماية تسجيل الدخول
- لم يتم تعديل `server.js` أو مسارات Login/Refresh/Logout.
- لم يتم تعديل `auth-token.js` أو خوارزمية توقيع JWT أو سر JWT.
- لم يتم تعديل كلمات المرور أو آلية تدوير Refresh Token.
- تم تعديل مهلة قراءة استجابة `CloudSync.request` المشتركة؛ لذلك شمل الاختبار بقاء وظائف refresh-token والتنسيق بين الجلسات كما هي.

## الملفات المستبدلة
### ملفات التشغيل
- `index.html`
- `sw.js`
- `js/cloud-sync.js`
- `js/modules/settings.js`
- `js/data/moto-db-records.js`

### ملفات الاختبارات التي تم تحديث توقعاتها لتتوافق مع إصدار الملفات وذاكرة PWA الجديدة
- `independent-api-repository/tests/bakry-v936-regression.test.js`
- `independent-api-repository/tests/cloud-login-stability.test.js`
- `independent-api-repository/tests/cloud-restore-regression.test.js`
- `independent-api-repository/tests/login-ui-regression.test.js`
- `independent-api-repository/tests/owner-login-release.test.js`
- `independent-api-repository/tests/platform-isolation-v939.test.js`
- `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js`
- `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js`
- `independent-api-repository/tests/v9325-primary-cloudonly-device-model.test.js`
- `independent-api-repository/tests/v9327-outbox-ownership.test.js`
- `independent-api-repository/tests/v9330-shared-session-idle.test.js`
- `independent-api-repository/tests/v9332-secondary-realtime-conflict-isolation.test.js`

## الملفات الجديدة
- `independent-api-repository/tests/v9333_import_batch_and_deadline.test.js`
- `release-notes/BAKRY_ERP_V9_3_33_PHASE_D1_IMPORT_SAFETY_REPORT_AR.md`
- `release-notes/BAKRY_ERP_V9_3_33_TEST_RESULTS.txt`
- `release-notes/BAKRY_STAGE_D1_COMPLETION_AND_D2_HANDOFF_AR.md`
- `release-notes/BAKRY_ERP_V9_3_33_FILE_CHANGE_MANIFEST.json`
- `release-notes/COMMIT_V9_3_33.txt`

## الملفات المحذوفة
- لا توجد ملفات محذوفة.

## الاختبارات
- `npm test`: 255 ناجحًا، 0 فشل، 0 إلغاء، 0 تخطٍ.
- فحوص Syntax للملفات JavaScript المعدلة: PASS.
- لم يتم اختبار استيراد 45 ألف سجل على جهاز Android فعلي بعد.
- لم يتم اختبار Neon/Cloudflare الإنتاجي أو شبكة متعددة الأجهزة في هذه الدفعة.

## قواعد النشر
- لم يتم تنفيذ SQL.
- لم يتم نشر Worker أو GitHub Pages.
- لم يتم تغيير أي بيانات Neon أو R2.
- هذه نسخة فحص وتجربة محلية؛ لا تستبدل بها النسخة العاملة قبل اختبارها على نسخة احتياطية/منشأة اختبار.

## Commit
`fix: batch large JSON imports safely`
