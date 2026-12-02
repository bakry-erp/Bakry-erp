# تقرير الإصدار — Bakry ERP V9.3.32

## نقطة الأساس والنطاق
- بُني الإصدار على الأرشيف الكامل V9.3.31 الذي سلّمه المستخدم بعد المرحلة B.
- هذه دفعة تحسين للمرحلة C مع أساس أولي لعزل تعارضات المزامنة.
- لم يتم تعديل تدفق تسجيل الدخول أو كلمات المرور أو JWT أو Refresh Token أو جلسات المصادقة.
- لم يتم تنفيذ SQL على Neon أو نشر Worker أو واجهة GitHub Pages.

## ما تم فحصه وتنفيذه

### 1) صلاحيات الأجهزة الثانوية
- تمت مراجعة `/api/sync/batch` و`roleCanWrite` في الخادم.
- قرار الكتابة مرتبط بدور حساب الموظف والجداول المسموح بها، وليس بكون الجهاز Primary.
- مسار العميل يقبل عمليات Outbox الموسومة `cloud_only` من الجهاز الثانوي بعد اكتمال المزامنة الأولية ومع وجود اتصال.
- بقيت صلاحيات النسخ الاحتياطي الكامل والاستيراد/الاستعادة الرئيسية في مسار Primary-only كما كانت.
- أضيف اختبار تراجع يثبت عدم وجود شرط Primary على مسار رفع عمليات الأعمال.

### 2) عزل تعارض سجل واحد
- سابقًا كان وجود تعارض واحد يعيد `ROLLBACK` للدفعة كلها، فيمنع اعتماد العمليات السليمة معها.
- أصبح الخادم يحدد العمليات المقبولة والمتعارضة داخل معاملة المنشأة نفسها.
- يعتمد الخادم العمليات السليمة ويعيد معرفات العمليات المقبولة `accepted_operation_uuids`، بينما يعيد تفاصيل التعارضات منفصلة.
- العميل يحذف من Outbox العمليات التي أكد الخادم قبولها فقط.
- تبقى العملية المتعارضة محفوظة في Outbox وتُسجل في `cloud_sync_conflicts` للمراجعة، ولا يعاد إرسالها آليًا في كل دورة.
- لا تتم الكتابة فوق السجل المتعارض ولا يُستخدم `last-write-wins`.
- تستمر بقية الدفعة وبقية جداول المزامنة.

### 3) تسريع انعكاس التغييرات
- تمت إضافة إشارات `BroadcastChannel` بين التبويبات وPWA على الأصل نفسه لتسريع بدء المزامنة دون مشاركة بيانات حساسة عبر القناة.
- خُفّضت دورة المزامنة التزايدية للأجهزة الظاهرة من 6 ثوانٍ إلى 2.5 ثانية.
- بعد تطبيق تغييرات الخادم محليًا، يعاد رسم الصفحة المفتوحة تلقائيًا إذا لم يكن المستخدم يكتب داخل حقل أو يحرر نافذة؛ تؤجل إعادة الرسم عند وجود نموذج/نافذة مفتوحة حتى لا تضيع مدخلات المستخدم.
- تظل المزامنة محددة بـ `tenant_id` وتستخدم مؤشر التغييرات التزايدي الحالي.
- هذا يحقق تحديثًا شبه فوري (near-real-time) وليس بثًا فوريًا مضمونًا من الخادم؛ لا يوجد حاليًا Durable Object أو مزود Pub/Sub/Reatime مربوط في إعداد Worker. لم نضف قناة دفع غير موثوقة أو معتمدة على ذاكرة Worker محلية حتى لا نعرض البيانات أو الجلسات للخطر.

## ما لم يكتمل ويحتاج المرحلة التالية
- لا يوجد دمج آلي آمن لتعديلات الحقل نفسه؛ التعارض يبقى معزولًا ويحتاج شاشة مراجعة/حل.
- لا يوجد حتى الآن سجل أحداث مالي append-only مستقل؛ ضمانات المبيعات والتحصيلات والأقساط تحتاج المرحلة المالية المتخصصة.
- البث الخادمي الحقيقي WebSocket/SSE يحتاج اختيارًا وتجهيزًا للبنية (مثل Cloudflare Durable Objects) واختبارات نشر منفصلة.
- لا تُعد فترة 2.5 ثانية ضمانًا لظهور التغيير لحظيًا؛ المتصفح/النظام قد يؤخر المؤقتات عند الخلفية أو توفير الطاقة.

## حماية تسجيل الدخول
- لم تتغير مسارات Login أو Refresh أو Logout.
- لم تتغير خوارزمية كلمة المرور أو سر JWT أو تنسيق رمز المصادقة.
- التغيير الخادمي محصور في استجابة `/api/sync/batch` وإصدار API.
- التغيير الأمامي محصور في تنسيق المزامنة وإشارات التبويبات ودورة المزامنة.

## الملفات المستبدلة
- `independent-api-repository/package.json`
- `independent-api-repository/server.js`
- `independent-api-repository/tests/bakry-v936-regression.test.js`
- `independent-api-repository/tests/cloud-login-stability.test.js`
- `independent-api-repository/tests/cloud-restore-regression.test.js`
- `independent-api-repository/tests/cloud-sync.test.js`
- `independent-api-repository/tests/initial-tenant-provisioning.test.js`
- `independent-api-repository/tests/login-ui-regression.test.js`
- `independent-api-repository/tests/owner-login-release.test.js`
- `independent-api-repository/tests/platform-isolation-v939.test.js`
- `independent-api-repository/tests/subscription-api-contract.test.js`
- `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js`
- `independent-api-repository/tests/v9319-background-sync-trial-finance.test.js`
- `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js`
- `independent-api-repository/tests/v9325-primary-cloudonly-device-model.test.js`
- `independent-api-repository/tests/v9327-outbox-ownership.test.js`
- `independent-api-repository/tests/v9330-shared-session-idle.test.js`
- `index.html`
- `js/cloud-sync.js`
- `sw.js`

## الملفات الجديدة
- `independent-api-repository/tests/v9332-secondary-realtime-conflict-isolation.test.js`

## الملفات المحذوفة
- لا توجد ملفات محذوفة.

## نتائج الاختبارات الفعلية
- `node --test tests/*.test.js`: **249 ناجحًا، 0 فشل، 0 إلغاء، 0 تخطٍ**.
- `node --check independent-api-repository/server.js`: PASS.
- `node --check js/cloud-sync.js`: PASS.
- `node --check sw.js`: PASS.
- `node --check independent-api-repository/tests/v9332-secondary-realtime-conflict-isolation.test.js`: PASS.
- اختبارات التراجع تشمل تسجيل الدخول والجلسات وRefresh Token، وملكية Outbox، وصلاحيات Secondary، واعتماد العمليات المقبولة فقط وعزل المتعارض.

## حدود الاختبار
- الاختبارات محلية آلية؛ لم تُختبر قاعدة Neon الحية أو Cloudflare Worker المنشور.
- لم تُختبر أجهزة Android/iPhone/Windows فعلية أو Chrome/Opera/PWA ميدانيًا.
- لم يتم اختبار زمن وصول حقيقي عبر شبكة إنتاج.
- لا يوجد ضمان بانعدام التعارضات أو الثغرات؛ التعارضات الحقيقية تُحفظ وتُعزل بدل فقدها.

## SQL والنشر
- لا توجد Migration جديدة مطلوبة لهذا الإصدار.
- لم يُنفذ SQL ولم يحدث نشر خارجي.
- لا تنشر هذه النسخة قبل اختبارها على بيئة مرحلية ومراجعة توافق واجهة Worker مع استجابة المزامنة الجديدة.

## Commit
`feat: isolate sync conflicts and speed updates`
