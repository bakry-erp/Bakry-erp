# تقرير إصدار Bakry ERP V9.3.8

**النسخة الأساسية:** V9.3.7  
**نوع الإصدار:** تحديث الواجهة وPWA وتنظيم ملفات التطبيق  
**تاريخ إعداد الحزمة:** 29 نوفمبر 2026

## 1. ملخص الإصدار

يركّز الإصدار V9.3.8 على ثلاث نقاط طلبها المستخدم:

1. فصل واجهة المتصفح عن واجهة التطبيق المثبت PWA، بحيث يحتفظ المتصفح بإعداد العرض الخاص به، بينما يظل التطبيق المثبت مقيدًا بواجهة الهاتف.
2. تفكيك كتلة الأنظمة الكبيرة في `js/app.js` إلى وحدات مستقلة مرتبطة بكائن `App` والخدمات المشتركة القائمة.
3. اعتماد الشعار الذي اختاره المستخدم وتجهيز أيقونات التثبيت والمتصفح بالمقاسات المناسبة.

لم تتم إعادة كتابة التطبيق من الصفر، ولم يتم تغيير قواعد الحسابات المالية أو مخطط PostgreSQL أو مخازن IndexedDB.

## 2. فصل المتصفح عن PWA

تم تحديث `js/ui-preferences.js` ليكتشف وضع التطبيق المثبت باستخدام أوضاع العرض المستقل وملء الشاشة وiOS standalone وAndroid TWA، مع مسار احتياطي لعلامة الإطلاق `bakry_surface=pwa`.

- تفضيلات المتصفح تحفظ في `bakry_ui_preferences_v1_browser`.
- تفضيلات التطبيق المثبت تحفظ في `bakry_ui_preferences_v1_pwa`.
- واجهة PWA تُثبت على وضع الهاتف ولا يقبل محدد العرض داخل التطبيق المثبت تحويلها إلى Desktop.
- إعداد Desktop داخل تبويب المتصفح يظل منفصلًا ولا يُكتب فوق إعداد PWA.
- عند استخدام علامة إطلاق PWA الاحتياطية، تُحذف من شريط العنوان وتُحفظ في `sessionStorage` للجلسة الحالية.
- يعاد تطبيق قفل واجهة PWA عند استعادة الصفحة وتغيير الاتجاه والحجم والعودة إلى التطبيق.

**حد الاختبار:** تم اختبار منطق الفصل آليًا، لكن لم يتم تشغيل التطبيق المثبت فعليًا على أجهزة Android أو iOS أو Windows في هذه البيئة.

## 3. Modular Architecture — فصل الأنظمة

تم نقل 17 نطاقًا وظيفيًا من كائن التطبيق الكبير إلى 17 ملفًا مستقلًا، وفصل متحكم الدخول في ملف مستقل إضافي؛ أي **18 وحدة JavaScript** داخل `js/modules/`.

| الملف | مساحة النظام |
|---|---|
| `calculator.js` | `App.Calculator` |
| `security.js` | `App.Security` |
| `duplicate-checker.js` | `App.DuplicateChecker` |
| `auth.js` | `App.Auth` |
| `dashboard.js` | `App.Dashboard` |
| `customers.js` | `App.Customers` |
| `guarantors.js` | `App.Guarantors` |
| `suppliers.js` | `App.Suppliers` |
| `products.js` | `App.Products` |
| `sales.js` | `App.Sales` |
| `installments.js` | `App.Installments` |
| `accounting.js` | `App.Accounting` |
| `defaults.js` | `App.Defaults` |
| `traffic.js` | `App.Traffic` |
| `reports.js` | `App.Reports` |
| `settings.js` | `App.Settings` |
| `audit.js` | `App.Audit` |
| `auth-login-controller.js` | `window.BakryLoginController` |

انخفض حجم `js/app.js` من **727,387 بايت** في V9.3.7 إلى **40,969 بايت** في V9.3.8، وبقي منسقًا للتطبيق والوظائف العامة وبدء التشغيل.

### حدود الوحدات والربط

- تسجل كل وحدة وظائفها في مساحة `App.<Module>` بدل استبدال كائن `App`.
- تستمر كل الوحدات في استخدام `MotoDB` و`CloudSync` الحاليين؛ لم تُنشأ قواعد بيانات أو قنوات مزامنة موازية.
- ملف `auth-login-controller.js` يفصل تدفق تنفيذ الدخول، ويستدعيه `App.Auth.login` عبر واجهة واضحة.
- تم توثيق حدود الوحدات وقواعد إضافة وحدات مستقبلية في `js/modules/MODULES_AR.md`.
- أُضيف اختبار بنية يتحقق من وجود الوحدات، وترتيب تحميلها، وتسجيلها داخل `App`، ووجودها في موارد Service Worker.

هذا فصل تدريجي محافظ للوظائف الحالية؛ وليس ادعاءً بأن كل التداخل التاريخي في النظام اختفى بالكامل. أي تطوير لاحق يجب أن يتبع قواعد ملف التوثيق واختبارات الانحدار.

## 4. الدخول السحابي والتشخيص

تم وضع متحكم تدفق الدخول في `js/modules/auth-login-controller.js` وفصل ملفه عن كتلة التطبيق المركزية، مع إبقاء المصادقة واستدعاءات Backend وCloudSync القائمة كما كانت في V9.3.7 لتجنب تغيير مسار حساس دون إعادة إنتاج مشكلة Chrome/Opera على جهاز فعلي.

**بالتالي، هذا الإصدار لا يدّعي إثبات حل مشكلة اختلاف تسجيل الدخول بين Chrome وOpera.** تم الحفاظ على التشخيص ورسائل الأخطاء الحالية، ويظل اختبار الدخول الحقيقي بعد النشر مطلوبًا. لم يتم تعديل Backend في هذا الإصدار؛ وقد كان فحص Render الذي أرسله المستخدم يظهر API V9.3.7 وقاعدة البيانات متصلة.

## 5. الأيقونات والعلامة البصرية

تم تجهيز الأيقونات انطلاقًا من التصميم الذي اختاره المستخدم، مع الحفاظ على خلفية كحلية وموتوسيكل رياضي وإضاءة سماوية وزرقاء وبنفسجية واسم معرض البكري.

| الملف | المقاس | الاستخدام |
|---|---:|---|
| `icons/icon-192.png` | 192×192 | أيقونة PWA |
| `icons/icon-512.png` | 512×512 | أيقونة PWA عالية الدقة |
| `icons/icon-512-maskable.png` | 512×512 | Android Maskable |
| `icons/apple-touch-icon.png` | 180×180 | iPhone/iPad |
| `icons/favicon-48.png` | 48×48 | أيقونة المتصفح |
| `icons/favicon-32.png` | 32×32 | Favicon |
| `icons/bakry-motorcycles-logo-source.png` | 1024×1024 | مصدر الهوية المستخدم لإنتاج الأيقونات |

تم تحديث `manifest.webmanifest` وروابط الأيقونات داخل `index.html` وقائمة موارد `sw.js`.

## 6. Service Worker والتخزين المؤقت

تم رفع اسم ذاكرة التخزين المؤقت إلى `bakry-erp-local-v37`، وإضافة ملفات الوحدات والأيقونات الجديدة إلى موارد التثبيت المسبق. لم يتم حذف قاعدة بيانات IndexedDB ولم تُنفذ أي عملية مسح لبيانات المستخدم.

## 7. الملفات المستبدلة

عدد الملفات المستبدلة: **11**

1. `index.html`
2. `sw.js`
3. `manifest.webmanifest`
4. `js/app.js`
5. `js/ui-preferences.js`
6. `backend/tests/cloud-restore-regression.test.js`
7. `backend/tests/bakry-v936-regression.test.js`
8. `backend/tests/owner-login-release.test.js`
9. `backend/tests/login-ui-regression.test.js`
10. `backend/tests/ui-preferences.test.js`
11. `backend/tests/cloud-login-stability.test.js`

## 8. الملفات الجديدة

عدد الملفات الجديدة: **29**

### اختبارات وتوثيق
- `backend/tests/modular-architecture.test.js`
- `js/modules/MODULES_AR.md`
- `BAKRY_ERP_V9_3_8_RELEASE_REPORT_AR.md`
- `BAKRY_ERP_V9_3_8_TEST_RESULTS.txt`

### وحدات التطبيق
- `js/modules/calculator.js`
- `js/modules/security.js`
- `js/modules/duplicate-checker.js`
- `js/modules/auth.js`
- `js/modules/dashboard.js`
- `js/modules/customers.js`
- `js/modules/guarantors.js`
- `js/modules/suppliers.js`
- `js/modules/products.js`
- `js/modules/sales.js`
- `js/modules/installments.js`
- `js/modules/accounting.js`
- `js/modules/defaults.js`
- `js/modules/traffic.js`
- `js/modules/reports.js`
- `js/modules/settings.js`
- `js/modules/audit.js`
- `js/modules/auth-login-controller.js`

### أيقونات
- `icons/bakry-motorcycles-logo-source.png`
- `icons/icon-192.png`
- `icons/icon-512.png`
- `icons/icon-512-maskable.png`
- `icons/apple-touch-icon.png`
- `icons/favicon-32.png`
- `icons/favicon-48.png`

## 9. الملفات المحذوفة

**لا توجد ملفات محذوفة.**

مقارنةً بملفات المصدر الفعلية لنسخة V9.3.7: 100 ملف أساس، 11 ملفًا مستبدلًا، 29 ملفًا جديدًا، و0 ملفات محذوفة؛ إجمالي ملفات المصدر بعد الإصدار 129 ملفًا.

## 10. الاختبارات المنفذة ونتائجها

- اختبارات Node.js: **88 ناجحًا من 88، دون فشل**.
- فحص الصياغة بـ `node --check`: **50 ملف JavaScript ناجحًا**.
- التحقق من صيغة JSON للـ Manifest: ناجح.
- التحقق من مقاسات PNG للأيقونات: ناجح.
- التحقق من مسارات ملفات JavaScript في `index.html`: ناجح.
- التحقق من مسارات موارد Service Worker: ناجح.
- التحقق من ترتيب تحميل ملفات الوحدات بعد منسق `App`: ناجح.
- التحقق من تسجيل الوحدات داخل `App` ومن تفويض `App.Auth.login` لمتحكم الدخول: ناجح.
- فحص سلامة أرشيف ZIP: مدرج بعد إنشاء الحزمة النهائية.

## 11. ما لم يُختبر بعد

1. تسجيل دخول سحابي فعلي من Chrome على كمبيوتر المستخدم ومن Opera على جهاز المستخدم.
2. تثبيت PWA وتشغيله فعليًا على Android وiOS وWindows/macOS.
3. تحديث أيقونة الشاشة الرئيسية على كل Launcher بعد نشر GitHub Pages؛ بعض الأنظمة قد تحتفظ مؤقتًا بأيقونة قديمة.
4. اختبار كامل لكل شاشة تجارية على جهاز حقيقي بعد إعادة تنظيم ملفاتها.

لا تُعد نتائج الاختبارات الآلية بديلًا عن هذه الاختبارات الميدانية، ولا نؤكد نجاح الدخول الحقيقي من جميع المتصفحات قبل تنفيذها.

## 12. النشر

هذا إصدار واجهة أمامية وPWA؛ لم تتغير ملفات Backend أو قاعدة البيانات.

1. ارفع **محتويات** `Bakry_ERP_V9_3_8_Full_Project.zip` إلى جذر مستودع GitHub `bakry-erp/Bakry-erp` على فرع `main`، مع استبدال الملفات المتطابقة وإضافة الملفات الجديدة.
2. لا تحذف ملفات المشروع غير المذكورة في تقرير الإصدار.
3. انتظر تحديث GitHub Pages، ثم افتح الموقع مرة واحدة مع اتصال الإنترنت حتى يستلم Service Worker النسخة الجديدة.
4. أغلق تبويب الموقع وافتحه مجددًا. ثم افتح تطبيق PWA المثبت؛ لا تمسح بيانات الموقع أو IndexedDB ولا تحذف بيانات المتصفح.
5. لا يلزم نشر Render مجددًا في هذا الإصدار؛ Backend يظل على V9.3.7.

إذا ظلت أيقونة الشاشة الرئيسية القديمة بعد تحديث الواجهة، لا تحذف التطبيق أو بياناته مباشرة؛ أرسل صورة الأيقونة الحالية أولًا حتى لا نخاطر ببيانات محلية.

## 13. رسالة Commit

`Modularize app and refresh PWA branding`

(أقل من 50 حرفًا.)
