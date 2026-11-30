# تقرير تجهيز تشغيل Bakry ERP على Neon وCloudflare — V9.3.11

## الحالة

تم تجهيز ملفات المشروع محليًا وإعداد مستودع API ليكون قابلًا للاختبار مستقلًا. هذه الحزمة **ليست إعلانًا عن اكتمال النشر أو تحويل الإنتاج**؛ لم يتم إجراء أي تغيير داخل حساب Cloudflare أو Neon أو GitHub، ولم يتم إيقاف Render.

## التغييرات

### ملفات مستبدلة — 12 ملفًا

1. `independent-api-repository/server.js`
   - تحديث رقم API الظاهر في فحوص الصحة إلى `9.3.11`.
   - تحميل `dotenv` فقط عند تشغيل Node محليًا، وليس أثناء تحميل التطبيق داخل Worker.
   - توحيد تعليق CORS دون ربطه باستضافة Render.
2. `independent-api-repository/wrangler.jsonc`
   - تفعيل `workers_dev: true` صراحةً.
   - الإبقاء على اسم Worker وربط Hyperdrive ومعرّفه وربط R2 كما وردت في النسخة التي رفعها المستخدم.
3. `independent-api-repository/package.json`
   - جعل `npm test` خاصًا باختبارات API المستقلة القابلة للتشغيل من المستودع المنفصل.
   - إضافة `npm run test:combined` لاختبارات الانحدار المشتركة داخل الحزمة المجمعة.
4. `independent-api-repository/.env.example`
   - توضيح أنه للتشغيل المحلي فقط، وأن الإنتاج يستخدم Hyperdrive وR2 من إعدادات Cloudflare.
5. `independent-api-repository/README.md`
   - تصحيح إعدادات بناء Cloudflare ليكون Root directory هو جذر مستودع API.
   - توثيق تغيير اسم نطاق حساب `workers.dev` واحتياطات النشر.
6. `independent-api-repository/README_AR.md`
   - تحديث حالة الإصدار وتعليمات Neon/Cloudflare واختبارات الاشتراكات.
7. `independent-api-repository/CLOUDFLARE_DEPLOYMENT_AR.md`
   - إعداد دليل نشر وانتقال جديد يشمل Neon وHyperdrive وR2 واسم `workers.dev` واختبارات صفحة الاشتراكات وتحويل الواجهة.
8. `independent-api-repository/tests/bakry-v936-regression.test.js`
   - تصحيح مسار قراءة ملف Backend بعد فصله في المستودع المستقل.
9. `independent-api-repository/tests/cloud-restore-regression.test.js`
   - تصحيح مسار قراءة ملف Backend.
10. `independent-api-repository/tests/cloud-sync.test.js`
    - تحديث قيمة نسخة API التجريبية إلى `9.3.11`.
11. `independent-api-repository/tests/login-ui-regression.test.js`
    - تصحيح مسار قراءة ملف Backend.
12. `independent-api-repository/tests/owner-login-release.test.js`
    - تصحيح مسارات ملفات Backend وتحديث اختبار نسخة API.

### ملفات جديدة — ملفان

- `independent-api-repository/tests/subscription-api-contract.test.js`
  - يراجع وجود مسارات إدارة الأكواد والمنشآت والتراخيص، وتعريف جداول الاشتراكات، وربط Neon/R2، ورقم الإصدار في health.
- `BAKRY_ERP_V9_3_11_CLOUDFLARE_NEON_PREP_REPORT_AR.md` — هذا التقرير التفصيلي للتغييرات والاختبارات وحدود التنفيذ.

### الملفات المحذوفة

لا توجد ملفات محذوفة.

### الملفات التي لم تتغير

كل ملفات واجهة التطبيق في الجذر، بما فيها `index.html` و`owner.html` و`js/` و`css/`، وملفات `database/neon/`، وكذلك ملفات API التي لم تُذكر ضمن قائمة المستبدلة أو الجديدة.

## نتائج الاختبارات المحلية

- `npm test` داخل `independent-api-repository`: **27 اختبارًا ناجحًا، 0 فشل**.
- `npm run test:combined` داخل الحزمة المجمعة: **105 اختبارات ناجحة، 0 فشل**.
- `node --check` لملفات JavaScript الخاصة بالواجهة وملفات Backend الأساسية: ناجح.
- فحص JSON لـ`package.json` و`wrangler.jsonc`: ناجح.
- لم يكتمل `npm install` في بيئة الفحص بسبب انتهاء المهلة؛ لذلك لم يتم تشغيل `wrangler deploy --dry-run` أو بناء Worker محلي كامل.

## ما لم يتم تنفيذه — حمايةً للبيانات والإنتاج

- لم يتم الاتصال بقاعدة Neon أو تشغيل SQL أو استيراد JSON/SQL.
- لم يتم التحقق من أن Hyperdrive ID الموجود في الملف يشير فعليًا إلى قاعدة Neon المستهدفة.
- لم يتم التحقق من وجود R2 bucket أو صلاحياته في الحساب الحي.
- لم يتم إنشاء أو تعديل Secrets في Cloudflare.
- لم يتم تغيير Account Subdomain أو نشر Worker.
- لم يتم تغيير روابط API في الواجهة؛ ما زالت تشير إلى Render مؤقتًا حتى معرفة عنوان Worker النهائي واجتياز اختبارات التكامل.
- لم يتم إيقاف Render أو حذف أي بيانات.

## الخطوة التالية المطلوبة من لوحة Cloudflare

من `Workers & Pages` اختر `Change` بجوار `Your subdomain`، ثم اختر اسمًا احترافيًا متاحًا مثل `bakry-erp`. راجع أثر التغيير على جميع Workers في الحساب قبل الحفظ. بعد تأكيد الاسم، سيكون شكل رابط هذا Worker:

`https://bakry-erp-api.<new-account-subdomain>.workers.dev`

لا يُكتب العنوان النهائي في الواجهة قبل تأكيد Cloudflare له واختبار `/api/health` وصفحة الاشتراكات عليه.

## Commit

`Prepare Neon Cloudflare cutover`
