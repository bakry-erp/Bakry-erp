# تقرير تنفيذ Bakry ERP — V9.4.14 R5.8

**تاريخ إعداد التقرير:** 11 ديسمبر 2026  
**النسخة الأساسية:** `Bakry_ERP_V9_4_13_R5_7_HF1_CI_FIXED_FULL_PROJECT.zip`  
**الإصدار الناتج:** `V9.4.14` — **Release:** `R5.8`  
**قاعدة البيانات:** SQLite محلي — `schemaVersion = 8` (لم يتم تغيير مخطط البيانات العام)

---

## 1. ملخص التنفيذ

تم تطبيق التعديلات السبعة المطلوبة على نسخة المشروع التي تم استخراجها من الملف المرجعي، مع إبقاء قاعدة البيانات المحلية ومجلد بيانات المستخدم خارج مجلد التثبيت، والإبقاء على آلية بناء EXE الحالية ومتطلبات Python وPyInstaller وحزم Windows كما هي.

التعديلات المنفذة:

1. **نسخ احتياطي مزدوج:** سجل تغييرات JSONL لكل عملية كتابة ناجحة، مع نقاط تحقق كاملة JSON وSQLite دورية. يُكتب سجل التغيير داخل معاملة SQLite نفسها، ثم يُصدّر إلى ملف JSONL بطريقة ذرية مع التحقق من الملف قبل تأكيد موضع التصدير في SQLite. وتُستكمل أي تغييرات بقيت في سجل SQLite عند تشغيل التطبيق مجددًا.
2. **صور القضايا والماسح الضوئي:** معاينة مركزية للصورة، حفظ مجلد صور القضايا المختار في تفضيلات Windows، دعم المسح عبر Windows Image Acquisition (WIA) مع الرجوع لاختيار ملف صورة عند تعذر خدمة WIA، وإبقاء مسار المجلد مع سجل القضية حتى يمكن قراءة الصور من مجلدها الأصلي.
3. **حذف الفاتورة:** قصر الإجراء على المدير والتحقق من كلمة المرور، مع اختيار الفاتورة المقصودة عندما يكون للعميل أكثر من فاتورة، ثم استدعاء آلية الحذف الذري الموجودة في طبقة سجلات SQLite ضمن معاملة واحدة. تتم معالجة الأقساط والحركات النقدية وملاحظات التحصيل والوحدة المرتبطة، مع فك ربط القضية القانونية دون حذف صورها. أضيف أيضًا تنظيف عرض سجل العمليات دون حذف السجلات المحفوظة في قاعدة البيانات.
4. **الثيم الأبيض والبطاقات:** رفع تباين النصوص والشارات، توحيد محاذاة النص داخل البطاقات الصغيرة، وتحسين المسافات في أدوات الأقساط.
5. **البحث وتسجيل البيع:** توسيع حقل بحث القضايا، وإعادة تنظيم قسم بيانات المركبة/المكنة في تسجيل البيع إلى ثلاثة اختيارات متوازنة، مع وضع إدخال بيانات المكنة والشاسيه الجديد أسفلها، ويُستخدم التنسيق نفسه في مساري العميل المسجل والعميل الجديد.
6. **شريط تبويبات Windows والساعة:** جعل الشريط يتبع ثيم الصفحة النشطة (أبيض/أسود/أزرق)، واستبدال اسم Bakry ERP بساعة SVG مرتبطة بوقت Windows المحلي وتتحدث كل ثانية. يمكن تغيير عرض الوقت 12/24 ساعة وإظهار التاريخ أو إخفاؤه، وتُحفظ الإعدادات محليًا. حُدّثت أيقونة إضافة التبويب إلى SVG.
7. **الجرد حسب الفترة:** إضافة تاريخ بداية ونهاية، وحساب رصيد بداية الفترة والوارد والمباع ورصيد نهاية الفترة حسب تواريخ الحركة المتاحة، مع إمكان تحديد الفرع، وتوضيح السجلات التي لا تحمل تاريخًا موثوقًا. التقرير للقراءة فقط ولا يغيّر المخزون.

## 2. الإصدار والكاش والمراجع

| العنصر | القيمة المعتمدة |
|---|---|
| رقم التطبيق | `9.4.14` / `V9.4.14` |
| الإصدار التطويري | `R5.8` |
| رقم إصدار الفاتورة | `V9.4.14` |
| Worker build للويب | `9.4.14-r58` |
| Native worker build | `9.4.14-r58-native` |
| Worker protocol | `13` — دون تغيير |
| SQLite runtime | `3.55.0` — دون تغيير |
| SQLite schemaVersion | `8` — دون ترحيل جديد |
| SQLite runtime cache | `bakry-sqlite-runtime-3.55.0-r58` |
| App cache | `bakry-erp-local-v9414-r58` |
| موارد الإصدار في manifest | `328` موردًا مع بصمات SHA-256 متحققة |
| إصدار Inno Setup | `9.4.14.58` |

تم توحيد مراجع الإصدار في `release.json` و`js/core/app-release.js` وملفات الواجهة والخدمة والـWorker ومثبت Inno Setup وملفي GitHub Actions. وتم تحديث أسماء حزم الإصدار في workflows ومرجع ملفات التثبيت داخل `release.json`.

**لم يتم** تغيير بروتوكول الجسر أو مخطط SQLite العام أو أسماء قواعد البيانات الحالية أو مسارات بيانات المستخدم أو إصدارات حزم البناء أو نمط `onedir`.

## 3. الملفات المستبدلة / المعدلة

لم يُحذف أي ملف من ملفات المشروع الأصلية. الملفات التالية عُدلت (44 ملفًا):

### الواجهة وتجربة الاستخدام
- `index.html`
- `desktop-tabs.html`
- `css/desktop-experience.css`
- `css/release-updater.css`
- `js/platform/desktop-tabs-shell.js`
- `js/ui/dialogs.js`
- `js/modules/cases.js`
- `js/modules/sales.js`
- `js/modules/audit.js`
- `js/modules/inventory-audit.js`

### SQLite والنسخ الاحتياطي والجسر المحلي
- `desktop/backend/native_sqlite.py`
- `desktop/native_bridge.py`
- `js/platform/desktop-native-bridge.js`
- `js/data/sqlite-desktop-runtime-bridge.js`
- `js/data/sqlite-runtime-bridge.js`
- `js/data/sqlite-page-data-router.js`
- `js/data/sqlite-domain-schema-catalog.js`
- `js/data/sqlite-db.dedicated-worker.js`
- `js/data/sqlite-page-repository-bindings.js`
- `js/data/sqlite-extension-registration.js`
- `js/data/moto-db-storage-adapter.js`
- `js/data/sqlite-repository-runtime.js`
- `js/data/sqlite-license-repository.js`
- `js/data/sqlite-json-merge-import.js`
- `js/backup/local-backup-coordinator.js`
- `js/backup/local-backup-engine.js`
- `js/backup-import-compat.js`
- `js/modules/settings.js`
- `js/modules/local-license.js`
- `js/excel-export-worker.js`

### تشغيل التطبيق والتحديثات والإصدار
- `js/core/app-release.js`
- `js/platform/service-worker-registration.js`
- `js/platform/release-updater.js`
- `js/platform/local-runtime-policy.js`
- `js/platform/local-session-coordinator.js`
- `js/platform/pwa-install.js`
- `sw.js`
- `manifest.webmanifest`
- `release.json`
- `setup/BakryERP.iss`
- `.github/workflows/build-windows-exe.yml`
- `.github/workflows/build-windows7-exe.yml`

### الاختبارات
- `desktop/tests/test_native_sqlite.py`
- `desktop/tests/test_native_bridge.py`

## 4. الملفات الجديدة

- `css/bakry-requested-ux-v9414.css` — تنسيقات إضافية منفصلة لتحسين الثيم الأبيض والبطاقات والبحث وتسجيل البيع، مع تجنب بعثرة التعديلات في ملفات CSS العامة.
- `docs/releases/V9.4.14_R5.8/IMPLEMENTATION_REPORT_AR.md` — هذا التقرير داخل حزمة المشروع.

يوجد بالفعل في النسخة المرجعية عقد تطوير الصفحات الجديدة `docs/development/SQLITE_ADDON_PAGE_CONTRACT_AR.md`. يظل هذا العقد المرجع الإلزامي لإضافة صفحات مستقبلية عبر سجل الوحدات ومستودعات SQLite وواجهات البيانات المعتمدة، دون إنشاء قاعدة أعمال ثانية أو تعديل أنظمة قديمة إلا عند وجود علاقة وظيفية موثقة.

## 5. الملفات المحذوفة

**لا توجد ملفات مشروع أصلية محذوفة.**

## 6. الاختبارات والتحقق المنفذ

| الاختبار | النتيجة |
|---|---|
| `python -m compileall -q desktop` | ناجح |
| `PYTHONPATH=. pytest -q desktop/tests` | **50 passed** |
| `node --check` لكل ملفات JavaScript داخل `js/` | ناجح |
| اختبارات حذف الفاتورة وعلاقات الحذف الذري المحددة | **11 passed / 0 failed** |
| `node scripts/release/prepare-release-manifest.mjs --write` | اكتمل؛ 328 موردًا |
| `node scripts/release/prepare-release-manifest.mjs --check` | ناجح؛ جميع المسارات موجودة وبصمات SHA-256 مطابقة |
| مقارنة ملفات المشروع مع ZIP المرجعي | 44 ملفًا معدلًا، ملفا مشروع جديدان، ولا توجد ملفات أصلية مفقودة |

## 7. نقاط تحتاج اختبارًا على أجهزة Windows قبل اعتماد التثبيت النهائي

تم إجراء الفحوص البرمجية والاختبارات المتاحة داخل بيئة العمل الحالية، لكن لم يتم تشغيل Windows فعليًا أو إنشاء مثبت EXE من هذه البيئة. لذلك يلزم إكمال التالي على أجهزة الاختبار:

1. تشغيل GitHub Actions لكلا مساري Windows 10/11 وWindows 7 والتحقق من ملفات ZIP وSetup.exe الناتجة، ثم Smoke Test للتثبيت والتشغيل والترقية فوق نسخة سابقة مع قاعدة بيانات مستخدم موجودة.
2. اختبار الماسح الضوئي على جهاز فعلي له تعريف WIA متوافق، والتحقق من اختيار الجهاز والمسح والحفظ وفتح الصورة بعد إعادة تشغيل البرنامج. إذا كان الجهاز يعتمد TWAIN فقط ولا يوفّر WIA، فقد يلزم دعم TWAIN منفصل.
3. اختبار الساعة والتبويبات والألوان على WebView2 في Windows 7 وWindows 10/11، والتحقق من جميع حالات التنقل بين الثيمات.
4. اختبار حذف فاتورة فعلية تجريبية لكل من الكاش والقسط، مع مراجعة حركات الخزنة والأقساط والمخزون وتقارير العميل قبل وبعد العملية، وعدم استخدام قاعدة بيانات المعرض الحقيقية لهذا الاختبار الأول.
5. إجراء اختبار فصل طاقة/إغلاق قسري على نسخة تجريبية، ثم التأكد من إعادة تصدير كل تغييرات JSONL المعلقة من سجل SQLite ومن صلاحية نقطة JSON وSQLite الكاملة.
6. اختبار جرد فترة قديمة ومطابقة أرقامها مع مستندات الشراء والبيع والحركات المتاحة.

### حدود دقة الجرد التاريخي

الجرد التاريخي يعتمد على التواريخ الموجودة حاليًا في سجلات الوحدات والمشتريات والمبيعات. السجلات التي لا تحتوي تاريخ دخول/بيع موثوق تُظهر منفصلة ولا تُحتسب ضمن إجمالي الفترة. كما أن النسخة الحالية لا تحتوي سجلًا تاريخيًا مستقلًا كاملًا لتحويلات الفروع؛ لذلك لا يمكن إعادة بناء حركة كل فرع في الماضي بدقة كاملة من الحقل الحالي وحده، ويُعرض هذا القيد في التقرير بدل اختلاق حركة تاريخية.

### حدود اختبار الاسكانر

تم إضافة مسار WIA في جسر Windows مع fallback لاختيار صورة من الملفات، لكن لم يتوفر جهاز ماسح فعلي داخل بيئة الاختبار. توافق كل طراز يعتمد على تعريف الشركة المصنعة وخدمة WIA في Windows.

## 8. حالة البناء والنشر

- إعدادات `desktop/BakryERP.spec` و`desktop/BakryERP-Windows7.spec` لم تتغير.
- ملفات `desktop/requirements.txt` و`desktop/requirements-windows7.txt` وإصدارات Python/PyInstaller الخاصة بالبناء لم تتغير.
- إعداد Inno Setup ومسارا GitHub Actions تم تحديثهما لأسماء الإصدار `V9.4.14-R5.8` فقط، مع الحفاظ على بنية `onedir` ومتطلبات التشغيل المضمنة.
- لم يتم تنفيذ `git commit` أو `git push` أو نشر Release من هذه البيئة؛ رسالة Commit المقترحة بالأسفل جاهزة للاستخدام.

## 9. المراحل المتبقية حتى الاعتماد النهائي

1. رفع المشروع إلى المستودع وتشغيل CI لبناء نسخ Windows 10/11 وWindows 7.
2. تثبيت نسخة Windows 10/11 تجريبية فوق بيانات نسخة سابقة والتحقق من سلامة SQLite والنسخ الاحتياطية.
3. تثبيت نسخة Windows 7 x64 وx86 بحسب الأجهزة المتاحة، واختبار WebView2 و.NET والمتطلبات المضمنة.
4. تنفيذ سيناريوهات الاختبار اليدوي السبعة، وخاصة الاسكانر، انقطاع الطاقة، حذف الفاتورة، ومقارنة الجرد التاريخي.
5. بعد نجاح هذه الاختبارات فقط، اعتماد Release `V9.4.14 R5.8` للتوزيع.

## 10. رسالة Commit المقترحة

```text
feat(release): deliver Bakry ERP V9.4.14 R5.8 backup, finance, cases, UX and audit updates

- Add durable SQLite change journal with verified JSONL export and periodic JSON/SQLite checkpoints
- Improve case image handling and add Windows WIA scanning support
- Protect invoice deletion with admin authorization and atomic related-record cleanup
- Keep audit history intact when clearing the page view
- Polish light-theme badges, case search and new-sale layout
- Add theme-aware desktop tabs and a configurable live local clock
- Add date-range inventory audit and refresh release/cache references
- Preserve SQLite schema version and existing Windows EXE build configurations
```
