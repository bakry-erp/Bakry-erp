# تقرير إصدار Bakry ERP V9.3.9

**النسخة الأساسية:** V9.3.8  
**نوع التحديث:** عزل واجهة PWA عن وضع Desktop Site وإضافة طبقة منصات مستقلة  
**تاريخ إعداد التقرير:** 29 نوفمبر 2026

## 1. سبب المشكلة الذي ظهر من فحص الكود والفيديو

أكد فحص V9.3.8 أن ملفات التصميم كانت تعتمد على عرض الـ viewport فقط لتحديد واجهة الهاتف أو الكمبيوتر:

- في `css/mobile.css` توجد قاعدة داخل `@media (min-width: 801px)` تخفي زر قائمة الهاتف وتجعل الشريط الجانبي ظاهرًا دائمًا.
- في `css/bakry-responsive.css` توجد قاعدة أخرى عند العرض الأكبر من 800px تفرض `transform: none` وتجعل الشريط الجانبي ظاهرًا.
- في `js/ui-preferences.js` كان JavaScript يضع `data-bakry-surface` و`data-layout-mode` على عنصر HTML، لكن ملفات CSS لا تحتوي على طبقة فعلية تستخدم هذه السمات لفرض واجهة PWA.

عند تشغيل Chrome Android بوضع «موقع سطح المكتب»، قد يستخدم المتصفح viewport واسعًا؛ عندها تنطبق قواعد الكمبيوتر حتى على نافذة PWA إذا لم توجد قواعد CSS خاصة بسطح PWA تتغلب عليها. وتُظهر تسجيلات المستخدم نافذة التطبيق المثبت وهي تعرض الشريط الجانبي الثابت بتصميم الكمبيوتر داخل شاشة الهاتف.

## 2. ما تم تنفيذه

### أ. طبقة منصات مستقلة

أنشئ مجلد `js/platform/` ويحتوي على:

- `browser-engine.js`: تعريف وضع المتصفح وتفضيل عرض المتصفح.
- `pwa-engine.js`: اكتشاف وضع التطبيق المثبت باستخدام Display Mode وعلامة إطلاق PWA ومرجع Android وميزة iOS.
- `responsive-engine.js`: تطبيق سمات سطح التشغيل وإعداد viewport المناسب.
- `platform-manager.js`: الربط بين المحركات وتثبيت وضع الهاتف عند استعادة التطبيق أو تغيير الاتجاه/الحجم أو الرجوع من الخلفية.
- `PLATFORM_GUIDE_AR.md`: توثيق حدود كل وحدة وقواعد الاعتماد.

### ب. طبقة CSS مستقلة للتطبيق المثبت

أضيف `css/pwa-mobile.css` بعد بقية ملفات CSS، وتطبق قواعد الهاتف باستخدام `data-bakry-surface="pwa"` بدل الاعتماد على `@media (max-width: 800px)` وحدها.

الطبقة الجديدة تفرض داخل PWA:
- إظهار زر القائمة الهاتفية.
- تحويل الشريط الجانبي إلى Drawer قابل للفتح والإغلاق حتى لو كان viewport واسعًا.
- إزالة هامش الكمبيوتر من المحتوى الرئيسي.
- تكييف رأس الصفحة والبحث والبطاقات والنماذج والجداول والنوافذ المنبثقة.
- عدم تغيير هذه القواعد لمجرد تشغيل Desktop Site في Chrome.

### ج. ربط التفضيلات

أعيد تنظيم `js/ui-preferences.js` ليستخدم `BakryPlatformManager` مع الحفاظ على الواجهة العامة `window.BakryUIPreferences` ومفاتيح التفضيلات المنفصلة:
- `bakry_ui_preferences_v1_browser`
- `bakry_ui_preferences_v1_pwa`

بيانات المعرض وIndexedDB والمزامنة تظل مشتركة؛ العزل يخص طريقة العرض فقط.

### د. التحديث والتخزين المؤقت

- أضيفت ملفات المحركات وCSS الجديد إلى Service Worker precache.
- رُفع اسم الكاش من `bakry-erp-local-v37` إلى `bakry-erp-local-v38`.
- أصبح تنظيف الكاش يحذف إصدارات Bakry ERP القديمة فقط، ولا يحذف Cache Storage لمشروعات أخرى على النطاق نفسه.
- أضيف `display_override: ["standalone"]` إلى Manifest مع الحفاظ على `id` و`start_url` و`scope` الحالية.

## 3. الملفات المستبدلة (10)

1. `index.html`
2. `js/ui-preferences.js`
3. `manifest.webmanifest`
4. `sw.js`
5. `backend/tests/bakry-v936-regression.test.js`
6. `backend/tests/cloud-login-stability.test.js`
7. `backend/tests/cloud-restore-regression.test.js`
8. `backend/tests/login-ui-regression.test.js`
9. `backend/tests/modular-architecture.test.js`
10. `backend/tests/owner-login-release.test.js`

تم تحديث اختبارات النسخة السابقة لتعكس رقم إصدار الواجهة والكاش الجديد، وإضافة تحقق واضح من طبقة المنصات.

## 4. الملفات الجديدة (9)

1. `js/platform/browser-engine.js`
2. `js/platform/pwa-engine.js`
3. `js/platform/responsive-engine.js`
4. `js/platform/platform-manager.js`
5. `js/platform/PLATFORM_GUIDE_AR.md`
6. `css/pwa-mobile.css`
7. `backend/tests/platform-isolation-v939.test.js`
8. `BAKRY_ERP_V9_3_9_RELEASE_REPORT_AR.md`
9. `BAKRY_ERP_V9_3_9_TEST_RESULTS.txt`

## 5. الملفات المحذوفة

لا توجد ملفات محذوفة.

## 6. الاختبارات التي نُفذت فعليًا

- `npm test` من `backend/`: **94 اختبارًا ناجحًا من 94، دون فشل**.
- `node --check` لكل ملفات JavaScript: **55 ملفًا، كلها سليمة نحويًا**.
- تحليل CSS: **18 ملف CSS، دون أخطاء تحليل**.
- التحقق من Manifest: JSON صالح، و`display` و`start_url` و`id` و`scope` موجودة وصحيحة.
- مراجع الملفات المحلية في `index.html`: جميعها موجودة.
- موارد Service Worker: **57 موردًا محليًا**، جميعها موجودة.
- اختبارات عزل المنصات الجديدة: تشمل PWA مع User-Agent مكتبي وviewport عريض، متصفح Desktop Site عادي، فصل التفضيلات، وعلامة الإطلاق.

## 7. ما لم يُختبر بعد

لم يتم إجراء اختبار يدوي مباشر على هاتف Android الخاص بالمستخدم أو تثبيت/تحديث PWA فعليًا داخل بيئة التنفيذ. لذلك لا أزعم أن الاختبار الواقعي على الجهاز اكتمل. الاختبار النهائي المطلوب بعد النشر موضح أدناه.

## 8. أثر التحديث على الأنظمة والبيانات

- لا توجد تعديلات على Backend أو PostgreSQL أو مخطط قاعدة البيانات.
- لا توجد تعديلات على منطق المبيعات أو الحسابات أو الأقساط.
- لم يتم حذف بيانات أو IndexedDB أو نسخ احتياطية.
- لم يتم ربط Cloudflare R2.
- لا يتطلب التحديث إعادة نشر Render؛ التغيير في ملفات الواجهة وPWA فقط.

## 9. خطوات النشر والاختبار

1. ارفع محتويات ZIP إلى جذر مستودع GitHub Pages.
2. انتظر اكتمال نشر GitHub Pages.
3. افتح الموقع في Chrome بالإنترنت وأعد تحميله مرة واحدة حتى يلتقط Service Worker الجديد.
4. أغلق تطبيق PWA بالكامل من شاشة التطبيقات الأخيرة، ثم افتحه من أيقونته.
5. فعّل «موقع سطح المكتب» في تبويب Chrome العادي، ثم ارجع إلى PWA وافتحه من جديد.
6. تحقق أن PWA يحتفظ بواجهة الهاتف وأن الشريط الجانبي يفتح من زر القائمة، بينما تبويب Chrome يحتفظ بواجهة الكمبيوتر.
7. كرر التجربة بعد إغلاق Chrome وPWA وإعادة فتحهما.

**لا تمسح بيانات الموقع أو IndexedDB ولا تحذف التطبيق المثبت قبل الاختبار.**

## 10. Commit

`Fix PWA mobile surface isolation`
