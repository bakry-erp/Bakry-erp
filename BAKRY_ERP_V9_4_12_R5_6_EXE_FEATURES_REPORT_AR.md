# تقرير تنفيذ Bakry ERP V9.4.12 R5.6 — حزمة Windows EXE

**نطاق هذا التسليم:** تنفيذ طلبات Windows EXE السبعة فقط. لا يوجد رفع إلى GitHub أو نشر تلقائي من هذه الجلسة. مراجع الإصدار والكاش والفاتورة وموارد الحزمة تم توحيدها داخل المشروع كي تكون الحزمة قابلة للبناء، مع الإبقاء على سلوك التحديث اليدوي والعمل المحلي. لم يتم تشغيل EXE أو Setup على جهاز Windows فعلي في بيئة التنفيذ الحالية؛ يلزم ذلك عبر GitHub Actions ثم اختبار المستخدم.

## 1. ملخص الإصدار

| العنصر | القيمة |
|---|---|
| الإصدار المركزي | `V9.4.12` |
| رقم المراجعة | `R5.6` |
| Worker Build | `9.4.12-r56` |
| Worker Protocol | `13` دون تغيير |
| SQLite Runtime | `3.55.0` |
| SQLite Runtime Cache | `bakry-sqlite-runtime-3.55.0-r56` |
| كاش التطبيق | `bakry-erp-local-v9412-r56` |
| SQLite Schema | `8` |
| إصدار الفاتورة | `V9.4.12` |
| موارد release.json | `327` موردًا، وبصمات SHA-256 متطابقة |

الترحيل v8 إضافي؛ يضيف `cases_records` والفهارس/تعريفات الوحدة والعلاقات الوصفية، ولا يعيد كتابة سجلات العملاء أو المبيعات أو الأقساط السابقة. بروتوكول RPC بقي 13.

## 2. ملخص التنفيذ

### 2.1 التصدير والحفظ من EXE

- يخفي `تثبيت التطبيق` وواجهة مساعدة التثبيت في EXE فقط.
- يعترض مسار تنزيلات Blob/Data الناتجة من وظائف التصدير الحالية ويحوّلها إلى نافذة Windows الأصلية Save As.
- يحفظ PDF وWord وExcel بالاسم والمجلد اللذين يختارهما المستخدم، مع كتابة مؤقتة ثم استبدال ذري للملف لتجنب ملف جزئي.
- لم يتم استبدال محركات إنشاء التقارير؛ تمت إضافة طبقة الحفظ الأصلية لتقليل التغييرات على وظائف التصدير.

### 2.2 اختصارات لوحة المفاتيح

- `F5` و`Ctrl+R`: إعادة تحميل التبويب النشط داخل نافذة EXE.
- `F11`: تبديل ملء الشاشة عبر نافذة WebView2 الأصلية.
- `Ctrl+T` / `Ctrl+W` / `Ctrl+Tab` / `Ctrl+Shift+T`: فتح تبويب، إغلاق الحالي، التنقل بين التبويبات، وإعادة فتح آخر تبويب مغلق.
- `Ctrl+P`: الطباعة داخل التبويب الحالي.
- `Ctrl+S`: إرسال النموذج النشط للحفظ عند وجود نموذج، وإلا إظهار تنبيه بأن العمليات المؤكدة تُحفظ في SQLite.
- `Ctrl+F`: التركيز على حقل البحث داخل الصفحة النشطة عند توفره.
- الاختصارات الخاصة بالتبويبات لا تفتح Chrome أو متصفحًا خارجيًا.

### 2.3 الإشعارات وسجل العمليات

- إشعارات EXE أصبحت Toast غير حاجزة مع انتقالات قصيرة، زر إغلاق مستقل، وحد أقصى لعناصر الإشعار المعروضة حتى لا تتراكم.
- نقل إعداد ملخص الأقساط إلى استعلامات SQLite أصلية محدودة العينة بدل نقل عشرات الآلاف من الصفوف إلى WebView2.
- سجلات العمليات الجديدة تحمل `user` و`accountCategory` و`accountType` و`role`.
- السجلات القديمة لا تُنسب إلى فئة مستخدم بالتخمين؛ يُستنتج الدور فقط عند وجود تسلسل جلسة دخول/خروج محلي واضح، وإلا يظل السجل معروضًا كقديم/غير محدد.

### 2.4 رقم الرخصة في صفحة رقم الصادر

- في EXE فقط، يحفظ حقل رقم الرخصة النص كما كتبه المستخدم بما في ذلك المسافات والرموز.
- أزيلت قيود `pattern/title/data-format` ورسالة التنسيق الإلزامي من واجهة EXE.
- مسار المتصفح/PWA ليس هو المسار المستهدف لهذا التعديل؛ التحقق السابق يظل قائمًا هناك.

### 2.5 التبويبات الداخلية

- نافذة EXE تفتح `desktop-tabs.html` كحاوية متعددة التبويبات.
- كل تبويب يحمل صفحة مستقلة داخل iframe من نفس الأصل المحلي `127.0.0.1:18080`، وتُمنع الروابط الخارجية من فتح متصفح آخر.
- إغلاق تبويب لا يغلق التبويبات الأخرى؛ آخر تبويب يطلب تأكيد إغلاق التطبيق.
- جلسة الدخول المحلية مشتركة بين التبويبات، بينما حالة الواجهة والتنقل داخل كل تبويب منفصلة.
- محرك SQLite واحد يعمل في خدمة Python المحلية؛ الكتابات تُسلسل بقفل داخلي، ويتم بث إشعار التغيير إلى التبويبات الأخرى عبر `BroadcastChannel` مع fallback إلى حدث التخزين.
- عدد التبويبات غير محدد برمجيًا؛ الحد العملي يتأثر بذاكرة الجهاز وحجم الصفحات المفتوحة.

### 2.6 تحديث EXE وتنزيل المثبت

- فحص التحديثات يظل يدويًا من واجهة الإصدار فقط؛ لا يوجد فحص عند بدء التشغيل أو عند F5.
- عند اختيار «تنزيل وتحديث»، يجلب البرنامج آخر GitHub Release ويختار المثبت المناسب لمعمارية Windows المستهدفة.
- تُفتح نافذة Save As لاختيار مكان تنزيل المثبت، وتُعرض حالة التقدم.
- يُتحقق من رابط HTTPS ومضيف التنزيل المسموح وبصمة SHA-256 قبل اعتماد الملف.
- لا يشغّل المثبت تلقائيًا؛ يظهر تأكيد منفصل لتشغيله، ويمكن للمستخدم حفظ المثبت وتثبيته لاحقًا.
- قاعدة SQLite والنسخ الاحتياطية والسجلات والإعدادات وصور القضايا خارج مجلد البرنامج في `%LOCALAPPDATA%\\BakryERP`، ولذلك لا يستبدلها التحديث.
- فشل التنزيل أو التحقق لا يبدل النسخة الحالية ولا يحذف بيانات المستخدم.

### 2.7 صفحة القضايا

- صفحة مستقلة باسم «القضايا»، مفعلة لمدير النظام داخل EXE.
- حقولها: الاسم، الرقم القومي، الصفة (عميل/ضامن)، اختيار سجل الربط، رقم القضية، وصورة المحضر.
- العميل يُربط بمعرّفه الحالي في `customers`. الضامن يُربط بفاتورة `sales` مع رقم موضع الضامن (`guarantorSlot`)؛ لا تُنشأ نسخة جديدة من الشخص.
- البحث محلي داخل الصفحة بالاسم والرقم القومي ورقم القضية والصفة، مع تحميل 30 نتيجة بالصفحة.
- صورة المحضر تُضاف باختيار ملف أو مسح عبر WIA، مع fallback إلى اختيار ملف عند تعذر الاسكانر. الصور تحفظ في `%LOCALAPPDATA%\\BakryERP\\صورة القضايا` بأسماء آمنة وفريدة، ويحفظ SQLite اسم الملف فقط.
- المعاينة تقرأ الصورة عند طلبها ولا تحمل الصور مع جدول القضايا. تعديل/حذف سجل القضية لا يحذف العميل أو الضامن؛ وحذف القضية لا يحذف الصورة تلقائيًا للحفاظ على الدليل.
- تم تسجيل الصفحة والمخزن ضمن SQLite Schema/Module/Page bindings، وتوثيق عقد إضافة الصفحات المستقبلية في `docs/SQLITE_NEW_PAGE_REGISTRATION_AR.md`.

## 3. الملفات المستبدلة (61 ملفًا)

```text
.github/workflows/build-windows-exe.yml
.github/workflows/build-windows7-exe.yml
css/release-updater.css
database/sqlite/README_AR.md
database/sqlite/schema-migrations.json
database/sqlite/store-map-v1.json
desktop/BakryERP-Windows7.spec
desktop/BakryERP.spec
desktop/app_paths.py
desktop/backend/api.py
desktop/backend/native_sqlite.py
desktop/main.py
desktop/requirements-windows7.txt
desktop/requirements.txt
desktop/tests/test_native_sqlite.py
desktop/tests/test_platform_parity.py
desktop/window_host.py
independent-api-repository/tests/release-manifest-r48-regression.test.js
independent-api-repository/tests/sqlite-r48-lossless-json-import-and-release.test.js
independent-api-repository/tests/v947-universal-update-bridge-and-local-login-ui.test.js
independent-api-repository/tests/v948-cache-recovery-manual-update.test.js
independent-api-repository/tests/windows-desktop-native-runtime.test.js
index.html
js/backup-import-compat.js
js/backup/local-backup-engine.js
js/core/app-activity.js
js/core/app-navigation.js
js/core/app-permissions.js
js/core/app-release.js
js/data/moto-db-core.js
js/data/moto-db-records.js
js/data/moto-db-storage-adapter.js
js/data/sqlite-business-module-catalog.js
js/data/sqlite-db.dedicated-worker.js
js/data/sqlite-desktop-runtime-bridge.js
js/data/sqlite-domain-schema-catalog.js
js/data/sqlite-extension-registration.js
js/data/sqlite-json-merge-import.js
js/data/sqlite-license-repository.js
js/data/sqlite-page-data-router.js
js/data/sqlite-page-repository-bindings.js
js/data/sqlite-repository-contracts.js
js/data/sqlite-repository-runtime.js
js/data/sqlite-runtime-bridge.js
js/data/sqlite-storage-engine.js
js/db.js
js/excel-export-worker.js
js/modules/audit.js
js/modules/local-license.js
js/modules/outgoing-register.js
js/modules/sales.js
js/modules/settings.js
js/platform/local-runtime-policy.js
js/platform/local-session-coordinator.js
js/platform/pwa-install.js
js/platform/release-updater.js
js/platform/service-worker-registration.js
manifest.webmanifest
release.json
setup/BakryERP.iss
sw.js
```

## 4. الملفات الجديدة (12 ملفًا، إضافة إلى هذا التقرير)

```text
css/desktop-experience.css
database/sqlite/schema-v8.sql
desktop-tabs.html
desktop/native_bridge.py
desktop/tests/test_native_bridge.py
independent-api-repository/tests/desktop-exe-features.test.js
js/modules/cases.js
js/platform/desktop-experience.js
js/platform/desktop-native-bridge.js
js/platform/desktop-notifications.js
js/platform/desktop-tab-bridge.js
js/platform/desktop-tabs-shell.js
```

هذا التقرير نفسه ملف جديد في جذر المشروع:
`BAKRY_ERP_V9_4_12_R5_6_EXE_FEATURES_REPORT_AR.md`

## 5. الملفات المحذوفة

**لا توجد ملفات محذوفة.** هناك ملف واحد اسمه طويل/ترميزه تالف في الأرشيف الأساس تعذر استخراجه إلى مجلد العمل؛ تم الحفاظ عليه كما هو بنسخ محتواه الأصلي مباشرة من ZIP عند إنشاء الحزمة الجديدة، ولم يُحذف أو يُعدّل.

## 6. نتائج الاختبارات المنفذة

| الفحص | النتيجة |
|---|---:|
| `python -m pytest desktop/tests -q` | 37 ناجحًا |
| اختبارات JavaScript المركزة (6 ملفات) | 39 ناجحًا، 0 فاشل |
| فحص بناء Release Manifest | 327 موردًا، لا روابط مكررة، لا مسارات ناقصة، SHA-256 متطابق |
| فحص صياغة ملفات Python بتوافق Python 3.8 | 13 ملفًا، 0 أخطاء صياغة |
| `node --check` لملفات JavaScript الجديدة/المعدلة في المسارات الحرجة | ناجح |
| ترحيل SQLite v7 إلى v8 | اجتاز اختبار الحفاظ على سجل عميل سابق وظهور مخزن القضايا |

هذه اختبارات مصدر ومحاكاة محلية وليست تشغيلًا ميدانيًا. لم يُبنَ Setup/EXE في Windows داخل هذه الجلسة، ولم يتم اختبار WIA مع ماسح حقيقي.

## 7. مراحل الاستكمال المتبقية حتى الاعتماد

1. رفع اختبارات API المحدثة إلى `bakry-erp/Bakry-ERP-API`، ثم المشروع الرئيسي إلى `bakry-erp/Bakry-erp`؛ لا يتم النشر من هذه الجلسة.
2. انتظار Actions والتأكد من نجاح Windows x64 وWindows 7 x64 وWindows 7 x86، بما يشمل PyInstaller وSmoke Test وWebView2 Runtime وSetup.
3. اختبار تثبيت فوق نسخة قائمة مع وجود بيانات فعلية تجريبية، والتأكد أن قاعدة البيانات والنسخ الاحتياطية والصور تبقى في AppData.
4. تجربة Save As لتصدير PDF وWord وExcel وفتح الملفات الناتجة.
5. تجربة F5/F11 وCtrl+R/Ctrl+T/Ctrl+W/Ctrl+Tab/Ctrl+Shift+T وCtrl+P/Ctrl+S/Ctrl+F.
6. فتح عدة تبويبات معًا، تسجيل الدخول من أحدها، إنشاء/تعديل سجلات من أكثر من تبويب، ثم إغلاق بعضها والتأكد من استمرار الباقي دون تعارض.
7. تجربة الإشعارات وسرعة الإغلاق وسجل العمليات مع بيانات كثيفة، والتأكد من ظهور فئة الحساب للعمليات الجديدة.
8. اختبار إدخال رقم الرخصة مع مسافات ورموز وحروف ثم حفظه وإعادة فتحه، والتحقق أن القيمة محفوظة كما كُتبت.
9. تجربة إضافة قضية عميل وقضية ضامن، وربطهما بسجلات حقيقية موجودة، والبحث والتعديل والمعاينة والحذف، وتجربة WIA مع الاسكانر واختيار ملف بديل.
10. اختبار تحديث EXE من إصدار سابق: فحص يدوي، تنزيل المثبت المتوافق، التحقق من SHA-256، تثبيت فوق النسخة السابقة، والتأكد من بقاء قاعدة SQLite والصور.
11. اختبار نسخة Windows 7 على جهاز فعلي؛ مع العلم أن WebView2 Runtime المتوافق مع Windows 7 قديم ومختلف عن Runtime المستخدم على Windows الحديثة.
12. بعد اجتياز هذه الاختبارات، يمكن اعتماد الإصدار النهائي؛ أي عطل في Actions أو التشغيل الميداني يجب إصلاحه قبل الاعتماد.

## 8. ملاحظات صريحة

- لم يتم رفع الملفات إلى GitHub أو إنشاء Release فعلي.
- لم يتم إثبات نجاح بناء EXE النهائي أو تشغيله على Windows فعلي بعد هذه التعديلات.
- رقم الإصدار المركزي وإصدار الفاتورة والكاش تم توحيدها داخل الحزمة، لكن لا تتوفر نسخة مثبتة فعلية جديدة قبل نجاح Actions وإصدار المثبت.
- رقم الهوية الوطنية للقضية محفوظ في قاعدة SQLite المحلية كحقل بيانات؛ لا يدّعي هذا التحديث إضافة تشفير جديد للرقم القومي. احمِ حساب Windows وملف AppData والنسخ الاحتياطية وفق سياسة المعرض.
