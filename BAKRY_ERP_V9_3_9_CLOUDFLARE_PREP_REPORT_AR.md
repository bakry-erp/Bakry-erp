# تقرير تجهيز Bakry ERP V9.3.9 للانتقال إلى Cloudflare

**خط الأساس:** `Bakry_ERP_V9_3_9_Full_Project.zip` فقط  
**الغرض:** تجهيز Backend الحالي للنشر من GitHub إلى Cloudflare Workers، وربطه مستقبلًا بـ Neon عبر Hyperdrive وR2 عبر Binding مباشر.  
**حالة النشر:** لم يتم النشر، ولم يتم تغيير رابط API، ولم يتم إيقاف Render.

## 1. ما تم تجهيزه

- مدخل Cloudflare Worker يستخدم تطبيق Express الحالي بدل إعادة كتابة النظام أو استخدام محرر Cloudflare.
- ربط PostgreSQL من خلال Hyperdrive باستخدام `pg` بإصدار متوافق مع Hyperdrive.
- إضافة Binding باسم `BAKRY_BACKUPS` لحاوية R2 خاصة.
- إضافة مسار رفع النسخ الاحتياطية إلى R2 مباشرةً، بملفات GZIP ومسار منفصل لكل منشأة، دون مفاتيح R2 داخل واجهة الموقع.
- إضافة خيار Cloudflare R2 في إعدادات النسخ الاحتياطي، مع عدم تفعيله تلقائيًا إذا لم يكن Binding متاحًا.
- استخدام `CF-Connecting-IP` في مفتاح تحديد محاولات الدخول بدل الاعتماد على عنوان Socket المحلي الذي قد يظهر داخل Workers.
- إعداد دليل GitHub Builds بحيث يكون مصدر الكود GitHub، ومجلد البناء `backend`، والنشر بأمر Wrangler.

## 2. الملفات المستبدلة (15)

1. `backend/.env.example`
2. `backend/package.json`
3. `backend/server.js`
4. `backend/storage-services.js`
5. `backend/tests/bakry-v936-regression.test.js`
6. `backend/tests/cloud-login-stability.test.js`
7. `backend/tests/cloud-restore-regression.test.js`
8. `backend/tests/login-ui-regression.test.js`
9. `backend/tests/modular-architecture.test.js`
10. `backend/tests/owner-login-release.test.js`
11. `backend/tests/platform-isolation-v939.test.js`
12. `backend/tests/storage-services.test.js`
13. `index.html`
14. `js/modules/settings.js`
15. `sw.js`

تحديث ملفات الاختبار السبعة الخاصة بالكاش كان لمواءمة اسم Cache Storage الجديد `bakry-erp-local-v39`.

## 3. الملفات الجديدة (6)

1. `backend/CLOUDFLARE_DEPLOYMENT_AR.md`
2. `backend/cloudflare-worker.js`
3. `backend/wrangler.jsonc`
4. `backend/tests/cloudflare-worker-config.test.js`
5. `BAKRY_ERP_V9_3_9_CLOUDFLARE_PREP_REPORT_AR.md`
6. `README_APPLY_CLOUDFLARE_PATCH_AR.md`

## 4. الملفات المحذوفة

لا توجد ملفات محذوفة.

## 5. نتائج الفحوصات التي نُفذت فعليًا

- فحص صياغة JavaScript: **57 ملفًا، جميعها PASS**.
- فحص JSON الخاص بـ `package.json` و`wrangler.jsonc` و`manifest.webmanifest`: **PASS**.
- فحص مراجع HTML المحلية: **48 مرجعًا، ولا توجد ملفات ناقصة**.
- الاختبارات المحددة `storage-services.test.js` و`cloudflare-worker-config.test.js`: **12 ناجحة، 0 فاشلة**.
- اختبار R2 باستخدام Binding وهمي: نجح ضغط النسخة وكتابة المفتاح الخاص بالمنشأة والبيانات الوصفية، ونجح رفض الرفع عند غياب Binding.

**ما لم يكتمل:** محاولة `npm install` انتهت بمهلة اتصال في بيئة الفحص؛ لذلك لم تُشغّل مجموعة الاختبارات الكاملة البالغة 94 اختبارًا، ولم يتم تشغيل `wrangler deploy` أو اتصال فعلي بـ Neon/R2. لا ندّعي نجاح نشر أو اتصال حي.

## 6. إعدادات لا بد من استكمالها قبل النشر

- إنشاء R2 bucket باسم `bakry-erp-backups` مع إبقاء الوصول العام مغلقًا.
- إنشاء Hyperdrive باسم مناسب وربطه بعنوان Neon المباشر غير pooled.
- استبدال `REPLACE_WITH_CLOUDFLARE_HYPERDRIVE_ID` بالمعرّف الحقيقي في `backend/wrangler.jsonc`.
- إضافة Secrets إلى Worker من لوحة Cloudflare: `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `JWT_SECRET`, `APP_ORIGIN`. يجب نقل نفس قيم المالك و`JWT_SECRET` الحالية من Render، دون إرسالها في المحادثة أو GitHub. إذا كان `BACKUP_ENCRYPTION_KEY` مضبوطًا على Render، يجب نقل نفس القيمة أيضًا للحفاظ على إمكانية فك إعدادات التخزين المشفرة.
- ضبط GitHub Builds على Root directory=`backend`، وBuild command=`npm install`، وDeploy command=`npm run deploy:cloudflare`.

## 7. قاعدة Neon الجديدة فارغة

إنشاء مشروع Neon لا ينقل بيانات Render إليه. يلزم أخذ Dump كامل من قاعدة PostgreSQL الحالية واستعادته إلى Neon، ثم مطابقة الجداول والعلاقات وأعداد السجلات قبل اعتبار Worker صالحًا للإنتاج. لا تشغّل ترحيل الاشتراكات على الإنتاج عشوائيًا، ولا تستخدم قاعدة Neon الفارغة بدل قاعدة الإنتاج.

## 8. حماية الأنظمة الحالية

- لم يتغير `DEFAULT_API_BASE` في `js/cloud-sync.js`.
- لم تتغير روابط تسجيل الدخول أو التفعيل في الواجهة.
- لم يتم حذف أو تعديل بيانات Render أو قاعدة البيانات القديمة.
- لم يتم تغيير `schema.sql` أو `schema_subscription_v1.sql`.
- لم يتم تحويل حركة المستخدمين إلى Cloudflare.
- لم يتم حذف أي تخزين قديم.

## 9. ملاحظة مهمة عن GitHub

تم فحص المستودع `bakry-erp/Bakry-erp`. الفرع `main` الحالي يحتوي تعديلات لاحقة تختلف عن ملف V9.3.9 المعتمد؛ لذلك لا ينبغي استخدام `main` كخط أساس لهذا النقل. تم التحقق أن Commit `76e1c054f5b780a7031b4c2a11bb0225c7f87964` يحتوي نسخة `index.html` المطابقة لملف V9.3.9 المرفوع. صلاحية GitHub المتاحة أثناء هذه الجلسة قراءة فقط، لذلك لم يمكن إنشاء فرع أو دفع الملفات إلى المستودع من هنا.

## 10. Commit المقترح

`Prepare Bakry Cloudflare runtime`
