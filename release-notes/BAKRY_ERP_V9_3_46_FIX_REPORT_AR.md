# تقرير إصلاحات Bakry ERP V9.3.46

**النسخة الأساسية:** V9.3.45  
**الإصدار الناتج:** V9.3.46  
**تاريخ البناء:** 03-12-2026  
**كاش Service Worker:** `bakry-erp-local-v70`

## ملخص التنفيذ

تم تنفيذ الإصلاحات الستة المطلوبة على المشروع المرفق، مع إبقاء التغييرات في الواجهة المحلية فقط وعدم تعديل Neon أو Cloudflare Worker أو SQL.

## 1. تسريع صفحة الجرد الشامل

- أصبح إنشاء التقرير الأولي يبني القسم المفتوح فقط بدلاً من تجهيز جداول جميع الأقسام مرة واحدة.
- الأقسام الأخرى يتم بناؤها عند فتحها، وتُحفظ داخل التقرير حتى لا يعاد بناؤها عند التنقل بينها.
- عند التصدير يتم تجهيز جميع الأقسام مرة واحدة لضمان اكتمال الملف.
- خُفّض عدد السجلات المعروضة في الصفحة الواحدة من 40 إلى 25.
- تم تقليل حجم دفعات المعالجة إلى 240 سجلاً مع إتاحة التوقف عند مغادرة الصفحة.
- تم تقليل المسح الكامل للمخزون عند تجهيز قائمة الفروع، وإزالة قراءة مخزن الضامنين المنفصل غير المستخدم في بناء التقرير.
- تمت مراجعة بعض عمليات التجميع المتكررة في ملخص المنتجات والعملاء والموردين.

**النتيجة التصميمية:** لا يتم تجهيز تفاصيل كل الأقسام عند أول دخول للجرد؛ ويُجهز كل قسم عند طلبه.

## 2. إصلاح PDF — تنزيل مباشر

**سبب السلوك السابق:** زر PDF كان يعتمد على `window.print()` ومنطقة طباعة داخل الصفحة، ولذلك كان يفتح واجهة معاينة/طباعة المتصفح وقد يسبب تعليقاً عند العودة منها.

**الحل الجديد:**
- أضيف ملف مستقل `js/modules/inventory-audit-pdf.js`.
- يتم رسم صفحات التقرير على Canvas محلياً، ثم تجميعها في ملف PDF بصيغة PDF 1.4.
- يتم تنزيل الملف من نفس الصفحة عن طريق رابط تنزيل مؤقت.
- لا يتم فتح `about:blank` أو نافذة جديدة أو نافذة طباعة.
- لا توجد حاجة لاتصال إنترنت أو مكتبة PDF خارجية.
- التصميم عربي RTL بخط Cairo عند توفره، مع غلاف وملخص تنفيذي وجداول مقسمة إلى صفحات.

**ملاحظة:** صفحات PDF المولدة بهذه الطريقة تكون صوراً داخل PDF؛ لذلك مظهر العربية محفوظ، لكن النص ليس قابلاً للتحديد والبحث مثل PDF النصي.

## 3. إصلاح رجوع اسم المعرض للاسم الافتراضي في الدخول المحلي

**السبب الجذري:** تحميل إعدادات الهوية كان يعطي أولوية لسجل `business_settings` داخل قاعدة البيانات المحلية، ويستخدم `motomax_branding` كخيار احتياطي فقط. عند وجود سجل قديم، كان يتغلب على قيمة الاسم الأحدث المحفوظة في تفضيلات المتصفح.

**الإصلاح:**
- إضافة مفتاح تفضيل محلي مستقل `local-branding-v1` داخل مخزن التفضيلات الدائم في IndexedDB.
- حفظ اسم المعرض محلياً قبل تحديث سجل `business_settings` الثانوي.
- في الوضع المحلي، تتم قراءة التفضيل المحلي أولاً حتى لا يستبدله سجل قديم.
- في الجلسة السحابية النشطة، تظل إعدادات المنشأة السحابية هي المصدر المعتمد، ولا يتم تجاوز عزل المنشآت.

## 4. مشاركة جلسة الدخول المحلي بين التبويبات

**السبب الجذري:** الجلسة المحلية كانت تعتمد على `sessionStorage`، وهي مساحة مستقلة لكل تبويب؛ لذلك لم يجد التبويب الجديد جلسة التبويب الأصلي.

**الإصلاح:**
- إضافة `js/platform/local-session-coordinator.js`.
- مشاركة دور المستخدم المحلي فقط عبر مفتاح `bakry_local_shared_session_v1` في `localStorage`.
- التبويب الجديد يستعيد الدور المحلي نفسه دون طلب كلمة المرور من جديد.
- مزامنة تسجيل الخروج بين التبويبات.
- مسح المفتاح المشترك عند تسجيل الخروج.
- المشاركة محصورة في الوضع المحلي، ولا يتم تخزين كلمة مرور أو Refresh Token أو رمز جلسة سحابي في المفتاح الجديد.
- مسارات مصادقة الخادم وملفات Worker لم تتغير.

## 5. الضامنون: ثلاثة بدلاً من اثنين وجميعهم اختياريون

- إضافة اختيار: بدون ضامن، ضامن واحد، ضامنان، ثلاثة ضامنين.
- إضافة بيانات الضامن الثالث إلى فاتورة البيع والتعديل والإيصال وكشف الضامنين والتصدير.
- جميع حقول الضامنين اختيارية؛ يمكن تسجيل عقد تقسيط دون أي ضامن.
- إذا أُدخل رقم قومي لأي ضامن، يجب أن يكون 14 رقماً وألا يتكرر بين الضامنين أو يطابق رقم المشتري.
- لم يتم تغيير سجلات الضامنين القديمة أو حذفها.

## 6. منع حفظ فاتورة أو وحدة ناقصة

تم تدعيم مرحلة التحقق السابقة لأي كتابة في قاعدة البيانات، وتشمل:
- بيانات العميل الإلزامية.
- اختيار الفرع.
- سعر البيع.
- اختيار وحدة صالحة أو إدخال وحدة جديدة.
- رقم الشاسيه ورقم الموتور.
- عدم تكرار الشاسيه أو الموتور.
- المورد والموديل في حالة إدخال وحدة جديدة.
- بيانات جدول الأقساط والمقدم وتاريخ أول قسط، والتحقق من عدم تجاوز 120 شهراً.
- التحقق من رقم قومي الضامن عند إدخاله فقط.

تم أيضاً إزالة إعادة التحقق المتأخرة عن الشاسيه والموتور بعد إنشاء العميل؛ لأن التحقق الأساسي يجب أن يسبق أول عملية كتابة.

**ضمان مهم:** إذا كانت بيانات الشاسيه أو الموتور فارغة أو مكررة، يتم رفض العملية قبل حفظ العميل أو الوحدة أو الفاتورة. توجد أيضاً معالجة تراجع للكيانات الجديدة في مسار الاستثناءات، لكن هذا الإصدار لا يقدم معاملة IndexedDB واحدة عابرة لكل مخازن البيع؛ لذلك يظل اختبار حفظ/فشل فعلي ضرورياً قبل اعتماد الإصدار على بيانات الإنتاج.

## 7. إضافة البحث برقم الموتور

تم توسيع البحث في الأقسام المرتبطة بالوحدات والمبيعات ليشمل رقم الموتور، بما في ذلك:
- البحث العام.
- الموديلات والوحدات.
- الموردون المرتبطون بوحدات.
- العملاء المرتبطون بمبيعات.
- سجل المبيعات.
- خطط الأقساط.
- سجل الضامنين.
- الجرد الشامل.

## الملفات المستبدلة

### ملفات التطبيق (17 ملفاً)
- `index.html`
- `js/core/local-preferences.js`
- `js/excel-export-worker.js`
- `js/live-search.js`
- `js/modules/auth-login-controller.js`
- `js/modules/auth.js`
- `js/modules/customers.js`
- `js/modules/guarantors.js`
- `js/modules/installments.js`
- `js/modules/inventory-audit.js`
- `js/modules/products.js`
- `js/modules/sales.js`
- `js/modules/settings.js`
- `js/modules/suppliers.js`
- `js/platform/auth-session-coordinator.js`
- `js/platform/auth-state-bootstrap.js`
- `sw.js`

### ملفات الاختبارات المحدثة (19 ملفاً)
- `independent-api-repository/tests/bakry-v936-regression.test.js`
- `independent-api-repository/tests/cloud-login-stability.test.js`
- `independent-api-repository/tests/cloud-restore-regression.test.js`
- `independent-api-repository/tests/login-ui-regression.test.js`
- `independent-api-repository/tests/owner-login-release.test.js`
- `independent-api-repository/tests/platform-isolation-v939.test.js`
- `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js`
- `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js`
- `independent-api-repository/tests/v9325-primary-cloudonly-device-model.test.js`
- `independent-api-repository/tests/v9326-tenant-defaults-isolation.test.js`
- `independent-api-repository/tests/v9327-outbox-ownership.test.js`
- `independent-api-repository/tests/v9330-shared-session-idle.test.js`
- `independent-api-repository/tests/v9332-secondary-realtime-conflict-isolation.test.js`
- `independent-api-repository/tests/v9333_import_batch_and_deadline.test.js`
- `independent-api-repository/tests/v9335-cloud-connection-regression.test.js`
- `independent-api-repository/tests/v9340-tenant-login-diagnostic-stage.test.js`
- `independent-api-repository/tests/v9342-login-isolation.test.js`
- `independent-api-repository/tests/v9344-ui-features.test.js`
- `independent-api-repository/tests/v9345-local-audit-storage.test.js`

## الملفات الجديدة

### ملفات التطبيق والاختبار
- `js/modules/inventory-audit-pdf.js` — توليد PDF عربي وتنزيله مباشرة دون نافذة طباعة.
- `js/platform/local-session-coordinator.js` — مشاركة جلسة الدخول المحلي بين التبويبات.
- `independent-api-repository/tests/v9346-local-fixes.test.js` — اختبارات الإصدار الجديد.

### ملفات التوثيق
- `release-notes/BAKRY_ERP_V9_3_46_FIX_REPORT_AR.md`
- `release-notes/BAKRY_ERP_V9_3_46_HANDOFF_AR.md`
- `release-notes/BAKRY_ERP_V9_3_46_TEST_RESULTS.txt`
- `release-notes/BAKRY_ERP_V9_3_46_FILE_MANIFEST.json`
- `release-notes/COMMIT_V9_3_46.txt`

## الملفات المحذوفة

**لا توجد ملفات محذوفة.**

## الأنظمة التي لم تتغير

- لم يتم تعديل Neon أو SQL.
- لم يتم تعديل Cloudflare Worker.
- لم يتم تعديل `independent-api-repository/auth-token.js` أو `tenant-auth-schema.js`.
- لم يتم تغيير مخطط قاعدة البيانات أو تنفيذ ترحيل بيانات.

## الاختبارات وحدود الاعتماد

- إجمالي الاختبارات: 340.
- ناجح: 338.
- فاشل: 0.
- متجاوز: 2.
- فحص JavaScript: ناجح.
- فحص HTML: لا توجد معرفات مكررة.
- اختبار PDF برمجياً: تم إنشاء Blob PDF وتنفيذ مسار التنزيل داخل محاكاة المتصفح.

لم يتوفر اختبار دخول حي بحساب المنشأة أو اختبار قبول مرئي فعلي على جهاز Android/PWA في بيئة البناء. يجب تنفيذ خطوات القبول في تقرير الاستكمال قبل نشر النسخة على المستخدمين.

## رسالة Commit المقترحة

`Fix audit, local session and sales validation`

**لم يتم تنفيذ Commit أو رفع إلى GitHub أو نشر إلى الموقع.**
