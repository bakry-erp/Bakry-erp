# تقرير Bakry ERP V9.3.13 — إخفاء رابط API وتحسين رسائل الدخول

## نطاق التحديث
انطلق هذا التحديث من ملف المشروع الكامل V9.3.12 بعد الدمج السابق، دون تغيير قاعدة البيانات أو مخطط Neon أو إعدادات Cloudflare Worker.

### ما تم تنفيذه
- إخفاء حقل رابط API من واجهة تسجيل الدخول السحابي بتحويله إلى حقل داخلي مخفي، مع إبقاء قيمته متاحة لكود الاتصال.
- إزالة تسمية «رابط السيرفر الآمن» من شاشة تسجيل الدخول السحابي على الكمبيوتر والموبايل.
- نقل منطقة رسائل الدخول لتظهر أسفل زر «تفعيل اشتراك / إنشاء منشأة جديدة».
- جعل منطقة الرسائل متوافقة مع قارئات الشاشة باستخدام `role=alert` و`aria-live=assertive`.
- عرض رسالة واضحة عند كلمة المرور الخاطئة، ورسالة مختلفة عند تعذر الاتصال أو انتهاء مهلة الاتصال.
- إزالة الإشارات القديمة إلى Render من رسائل أخطاء تسجيل الدخول السحابي.
- الحفاظ على زر تنزيل تقرير التشخيص الآمن بعد فشل تسجيل الدخول، دون تخزين كلمة المرور أو بيانات الاعتماد.
- رفع إصدار CSS الخاص بالاستقرار إلى 1.7.0 وإصدار ملفات تسجيل الدخول إلى 9.3.13، ورفع Service Worker cache إلى v41 لتجنب تحميل النسخة القديمة.

## الملفات المستبدلة (13)
1. `index.html` — إخفاء رابط API ونقل منطقة الرسائل أسفل زر التفعيل وتحديث مراجع الملفات.
2. `js/modules/auth.js` — تنظيف حالة الرسالة عند تغيير طريقة الدخول، وتحديث تعليق فحص الاتصال.
3. `js/modules/auth-login-controller.js` — تحسين نصوص أخطاء الاتصال وكلمة المرور، وعرض الرسالة في موضعها الجديد.
4. `css/bakry-stability.css` — تنسيق صندوق الرسائل الجديد لسطحي الكمبيوتر والموبايل.
5. `sw.js` — تحديث cache إلى v41 وتحديث مراجع ملفات تسجيل الدخول وCSS.
6. `independent-api-repository/package.json` — إدراج اختبارات واجهة الدخول في أمر `npm test`.
7. `independent-api-repository/tests/bakry-v936-regression.test.js` — تحديث توقع رقم Cache.
8. `independent-api-repository/tests/cloud-login-stability.test.js` — تحديث توقع رقم Cache.
9. `independent-api-repository/tests/cloud-restore-regression.test.js` — تحديث توقع رقم Cache.
10. `independent-api-repository/tests/login-ui-regression.test.js` — إضافة اختبارات إخفاء الرابط وموضع الرسائل والأخطاء.
11. `independent-api-repository/tests/modular-architecture.test.js` — تحديث مراجع إصدار وحدات تسجيل الدخول.
12. `independent-api-repository/tests/owner-login-release.test.js` — تحديث توقع رقم Cache.
13. `independent-api-repository/tests/platform-isolation-v939.test.js` — تحديث توقع رقم Cache.

## الملفات الجديدة (2)
1. `BAKRY_ERP_V9_3_13_LOGIN_UI_CLOUDFLARE_FIX_REPORT_AR.md` — تقرير هذا التحديث.
2. `BAKRY_ERP_V9_3_13_TEST_RESULTS.txt` — ملخص نتائج الفحوصات.

## الملفات المحذوفة (0)
لا توجد ملفات محذوفة.

## الملفات التي لم تتغير
عدد الملفات التي لم تتغير: **151** ملفًا (SHA-256 متطابق بين النسختين).

## حدود الاختبار
- اختبارات `npm test` واختبارات `npm run test:combined` محلية على ملفات المشروع.
- لم يُنشر هذا التحديث على GitHub Pages.
- لم يتم إجراء اختبار دخول حي بعد التعديل.
- لم يتم إنشاء حساب جديد أو تغيير حساب المدير أو استيراد بيانات Neon.
- لا يزال Backend المنشور يُظهر API version 9.3.11 في آخر فحص سابق؛ هذا التحديث لا يغير Worker أو مستودع Backend.

## Commit المقترح
`Polish cloud login feedback`
