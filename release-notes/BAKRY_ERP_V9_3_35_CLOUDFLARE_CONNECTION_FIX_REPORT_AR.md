# Bakry ERP V9.3.35 — إصلاح اتصال Cloudflare ودمج D2A

## ملخص المشكلة التي ظهرت في صور المستخدم

ظهرت رسائل فشل عند الطلبين `/api/sync/batch` و`/api/settings/backups/cloud`، وكانت الواجهة تعرض خطأ اتصال عامًا يتضمن ذكر Render. فحص مصدر V9.3.33 أكد أن `js/core/api-config.js` يقفل الاتصالات الإنتاجية على عنوان Cloudflare Worker، ولا يحوّل طلبات الكتابة إلى Render. لذلك ظهور Render كان نصًا تحذيريًا قديمًا في الرسالة، وليس دليلًا على أن التطبيق يرسل البيانات إلى Render.

كما كشف الفحص أن Worker كان يمرر طلبات `OPTIONS` إلى مسار تهيئة Express/Neon قبل الرد على CORS preflight، وأن ردود فحص الصحة التي يصدرها Worker مباشرة لم تكن تضيف رؤوس CORS. إذا فشلت تهيئة Worker أثناء preflight فقد يرى المتصفح `Failed to fetch` بدل رسالة خطأ قابلة للقراءة.

## الإصلاحات في V9.3.35

1. إضافة `independent-api-repository/worker-cors.js` كطبقة CORS مستقلة وصغيرة.
2. الرد على طلبات `OPTIONS` المسموح بها من حافة Cloudflare Worker مباشرة، دون تهيئة Express أو الاتصال بـ Neon.
3. قصر السماح على أصل GitHub Pages المعتمد وأي أصول HTTPS صريحة في `APP_ORIGIN`، مع السماح فقط بالطرق والرؤوس المستخدمة في التطبيق (`GET/POST/PUT/PATCH/DELETE` و`Authorization/Content-Type`). لا توجد wildcard origins.
4. إضافة رؤوس CORS لردود `/api/health` و`/api/health/runtime-config` التي يصدرها Worker مباشرة.
5. تحويل فشل تهيئة Worker إلى JSON آمن قابل للقراءة من المتصفح مع `request_id`، دون كشف الأسرار أو رسائل الاستثناء الداخلية.
6. إضافة فحص اتصال تشخيصي read-only إلى `/api/health` عند تعذر طلب المزامنة، دون إرسال JWT أو Refresh Token أو تغيير الجلسة. يميز بين تعذر الوصول إلى Worker وبين فشل POST/OPTIONS/CORS وبين عدم توفر Neon.
7. إزالة ذكر Render من رسائل الواجهة القديمة المتعلقة بالمزامنة والنسخ الاحتياطي؛ لم يعد نص الواجهة يوحي بأن Render جزء من مسار التشغيل.
8. دمج جميع تغييرات النسخ الاحتياطي التلقائي في V9.3.34 كما هي: علامة تغيّر البيانات، فحص Cron كل 10 دقائق، النسخة الكاملة على R2، والاحتفاظ بمفتاح النسخة الأحدث مع تنظيف النسخ السابقة بعد نجاح رفع الجديدة.

## حماية تسجيل الدخول والاستيراد

- لم تتغير مسارات تسجيل الدخول أو التحقق من كلمة المرور أو JWT أو Refresh Token أو منطق الجلسات.
- ملفات `js/modules/auth.js` و`js/modules/auth-login-controller.js` و`js/owner/api-client.js` و`js/owner/auth-controller.js` مطابقة للنسخة الأساسية V9.3.34.
- لم تتغير ملفات منطق استيراد JSON: `js/data/moto-db-records.js` و`js/backup-import-compat.js` مطابقة للنسخة الأساسية.
- ملف `js/modules/settings.js` تغير في نص تأكيد إغلاق البرنامج فقط لإزالة ذكر Render؛ لم يتغير كود الاستيراد. مقارنة الملف أظهرت سطرًا واحدًا فقط مختلفًا.
- لم تُنفذ أي SQL أو migration، ولم تتغير بيانات Neon أو إعدادات Cloudflare الحية.

## الملفات المستبدلة

- `independent-api-repository/cloudflare-worker.js`
- `independent-api-repository/package.json`
- `independent-api-repository/server.js`
- `js/cloud-sync.js`
- `js/modules/settings.js` (تغيير نص تأكيد فقط؛ لا تغيير لمنطق الاستيراد)
- `index.html`
- `owner.html`
- `sw.js`
- ملفات اختبارات الانحدار الحالية التي حدثت توقعاتها لتعكس رقم الإصدار وإصدارات التخزين المؤقت الجديدة.

## الملفات الجديدة

- `independent-api-repository/worker-cors.js`
- `independent-api-repository/tests/worker-cors.test.js`
- `independent-api-repository/tests/v9335-cloud-connection-regression.test.js`
- تقارير الإصدار والاختبارات وقائمة التغييرات ورسالة Commit.

## الملفات المحذوفة

لا يوجد.

## نتائج الاختبارات المحلية

- `npm test`: 270 ناجح، 0 فاشل، 0 ملغى، 0 متخطى.
- `node --check` لملفات `cloudflare-worker.js` و`worker-cors.js` و`server.js` و`cloud-sync.js` و`settings.js`: ناجح.
- فحص ثبات ملفات تسجيل الدخول: ناجح بالمقارنة مع V9.3.34.
- فحص ثبات ملفات استيراد JSON الأساسية: ناجح بالمقارنة مع V9.3.34.
- فحص ZIP: يجرى عند تجهيز الحزمة.

## ما لم يتم اختباره بعد

لم يتم نشر Worker ولم يتم الاتصال ببيئة Cloudflare/Neon الإنتاجية من هذه الجلسة؛ لذلك لا يمكن ادعاء أن الاتصال الحي أصبح سليمًا قبل نشر نسخة Worker واختبار `/api/health` وطلب المزامنة من المتصفح. هذا الإصدار يحسن مسار CORS ويجعل أخطاء تهيئة Worker قابلة للتشخيص، لكنه لا يستطيع إصلاح متغيرات Secrets أو Binding غير مضبوطة في حساب Cloudflare دون فحصها هناك.

## خطوات النشر والاختبار

1. انشر مجلد `independent-api-repository` إلى Worker الحالي `bakry-erp-api` باستخدام إعداد `wrangler.jsonc` المرفق، مع الإبقاء على Secrets وHyperdrive وR2 bindings الحالية دون تغيير.
2. بعد نجاح النشر، افتح `https://bakry-erp-api.cinajone222.workers.dev/api/health` وتأكد من استجابة JSON وعدم ظهور Worker exception.
3. انشر ملفات الموقع من جذر الحزمة إلى GitHub Pages.
4. افتح الموقع بعد تحديث Service Worker، ثم اختبر تسجيل الدخول أولًا، وبعده مزامنة صغيرة، ثم رفع نسخة احتياطية يدويًا.
5. لا تبدأ معالجة العمليات المعلقة أو D2B قبل التأكد من نجاح اتصال Worker وNeon.

## Commit

`fix: harden Worker CORS and cloud backup`
