# تقرير تنفيذ المرحلة الثالثة — Bakry ERP Windows Desktop

**الإصدار الناتج من العمل:** V9.4.8 R5.2  
**النسخة المرجعية:** `Bakry_ERP_V9_4_7_R5_1_Full_Project.zip`  
**تاريخ التقرير:** 9 ديسمبر 2026

## 1) ملخص ما تم تنفيذه

تم تجهيز مسار تشغيل Windows أصلي داخل المشروع الحالي مع إعادة استخدام واجهة Bakry ERP الحالية وملفات HTML/CSS/JavaScript وصفحاتها، دون إنشاء واجهة بديلة أو حذف أي صفحة أو وحدة قائمة.

أضيفت طبقة تشغيل Python تتضمن:

- Python 3.12 كإصدار البناء المستهدف.
- SQLite من مكتبة Python القياسية كمحرك قاعدة بيانات Windows أصلي.
- FastAPI وUvicorn لخدمات التشغيل المحلية.
- واجهة محلية على `http://127.0.0.1:18080/`.
- API محلي على `127.0.0.1:18081`، ويُمرر للواجهة عبر same-origin proxy.
- إعداد PyInstaller بنمط `onedir`، مع تضمين ملفات التطبيق الحالية داخل الحزمة.
- مجلد بيانات مستقل خارج مجلد البرنامج داخل `%LOCALAPPDATA%\\BakryERP` حتى لا يستبدل تحديث البرنامج قاعدة البيانات أو النسخ الاحتياطية.

تم ربط جسر SQLite الأصلي بواجهة جسر التخزين الحالية، بحيث تواصل وحدات التطبيق استدعاء سطح التخزين نفسه قدر الإمكان، بينما يتولى Python تنفيذ عمليات SQLite.

## 2) التشغيل المحلي وسياسة الإنترنت

في وضع Windows المحلي:

- لا يجري فحص GitHub عند بدء التشغيل أو إعادة تحميل الصفحة.
- تُحجب طلبات `fetch` الخارجة عن الأصل المحلي، وتُسمح فقط بطلبات API المحلية المخصصة لمحرك SQLite الأصلي.
- لا يُسجل Service Worker في وضع Desktop؛ لذلك لا يعتمد تشغيل البرنامج على كاش PWA أو OPFS.
- يستخدم محرك SQLite وضع WAL و` synchronous=NORMAL ` ومهلة انتظار للكتابة، مع إعادة استخدام اتصال HTTP محلي لتقليل تكلفة طلبات RPC المتكررة.
- فحص التحديث لا يعمل إلا عندما يضغط المستخدم على رقم الإصدار ثم يطلب «فحص التحديثات».
- عند اعتماد تحديث Windows يفتح البرنامج صفحة GitHub Releases بعد تأكيد المستخدم. تنزيل حزمة Windows وإعادة تثبيتها خطوة يدوية؛ قاعدة البيانات والنسخ الاحتياطية موجودة خارج مجلد التطبيق.

**حدّ واضح:** التحديث الحالي لا يستبدل ملفات EXE تلقائيًا من داخل العملية المفتوحة. آليته المقصودة هي الفحص اليدوي ثم تنزيل الإصدار وإغلاق البرنامج وإعادة تثبيت/استبدال مجلد التطبيق. لا يوجد تحديث صامت أو تلقائي.

## 3) قاعدة البيانات ونقل البيانات

- يستخدم محرك Windows ملفات المخطط والترحيلات الحالية من `database/sqlite/` حتى Schema v7، ويتحقق من بصمات SHA-256 للترحيلات.
- قاعدة الأعمال الافتراضية: `%LOCALAPPDATA%\\BakryERP\\bakry_erp_clean_local_v1.sqlite`.
- قاعدة التراخيص المحلية: `%LOCALAPPDATA%\\BakryERP\\bakry_local_licenses_v1.sqlite`.
- النسخ الاحتياطية: `%LOCALAPPDATA%\\BakryERP\\backups\\`.
- توجد نسخة أمان قبل ترقية مخطط قاعدة موجودة، ولا يسمح المحرك بخفض مخطط قاعدة أحدث من مخطط البرنامج.

**تنبيه نقل مهم:** قاعدة SQLite الحالية في OPFS بالموقع المنشور مرتبطة بأصل المتصفح، ولا يستطيع برنامج Windows فتحها مباشرة لمجرد نسخ ملفات المشروع. قبل اعتماد نسخة Windows لبيانات حقيقية، يجب استخراج نسخة SQLite موثقة من الموقع الحالي، والتحقق منها، ثم وضعها في مسار قاعدة البيانات أعلاه قبل أول تشغيل أصلي. يجب الاحتفاظ بنسخة أمان وعدم استبدال قاعدة موجودة دون إغلاق البرنامج والتحقق من المصدر.

**استيراد JSON:** يوجد مسار Windows أولي يحفظ كل صف مصدر في الأرشيف، ويُدخل تشغيليًا الصفوف التي تجتاز قواعد المخطط. لكنه لا يحقق بعد كل قدرات مستورد الويب المتقدم في مطابقة العلاقات المعقدة وإعادة تعيين المعرفات؛ لذلك لا يُعتمد حاليًا كبديل وحيد لترحيل قاعدة قديمة معقدة قبل إنهاء اختبارات المطابقة.

## 4) رقم الإصدار والكاش والفاتورة

تم توحيد الهوية المركزية إلى **V9.4.8 R5.2** في:

- `release.json`.
- `js/core/app-release.js`.
- بيانات إصدار `index.html`.
- `manifest.webmanifest` و`sw.js`.
- مراجع الكاش وجسر SQLite وعامل SQLite.
- رقم إصدار الفاتورة في `js/modules/sales.js`.

كما تم تحديث بيان الموارد إلى **318 موردًا**، وتأكدت أعداد الموارد ومساراتها وبصمات SHA-256 بواسطة مدقق الإصدار. لم يتغير Schema الأعمال، ويظل الإصدار v7، وبروتوكول جسر التخزين 13.

## 5) التوسعة المستقبلية للصفحات

تم الاحتفاظ بعقد التسجيل الإضافي للصفحات والميزات عبر `BakrySQLiteFeatureRegistration.registerFeature()` مع تعريف Schema وRepository وPage Binding، وإضافة Migration جديد عند الحاجة. الصفحة الجديدة تُسجّل كوحدة مستقلة؛ ولا تعدّل الوحدات القديمة إلا عند وجود علاقة أو اعتماد وظيفي واضح ومعلن.

## 6) نتائج الاختبارات

| الاختبار | النتيجة |
|---|---:|
| اختبارات Python للمحرك الأصلي وAPI والواجهة والاستيراد والنسخ الاحتياطي | 6 ناجحة |
| اختبارات الإصدار والجسر والتحديث اليدوي ومسار Windows المركزة | 13 ناجحة |
| فحص بناء ملفات Python النحوي | ناجح |
| فحص JavaScript النحوي للملفات المضافة/المعدلة | 32 ملفًا ناجحًا |
| مدقق بيان الإصدار والموارد | 318 موردًا، جميع المسارات والبصمات صحيحة |

تم أيضًا تشغيل مجموعة اختبارات JavaScript الكاملة: **650 اختبارًا؛ 492 ناجحًا، و156 فاشلًا، و2 متجاوزان**. شُغّلت المجموعة نفسها على النسخة الأصلية المرفوعة، وكانت النتيجة **646 اختبارًا؛ 488 ناجحًا، و156 فاشلًا، و2 متجاوزان**. عدد الاختبارات الإضافي في النسخة الحالية زاد الاختبارات الناجحة، وظلت مجموعة الإخفاقات الـ156 نفسها الموجودة في الأساس؛ وهي اختبارات تاريخية مرتبطة بإصدارات/مسارات سابقة. لا أعتبر مجموعة الاختبارات الكاملة خضراء حتى تُراجع تلك الاختبارات التاريخية في مرحلة تنظيف مستقلة.

## 7) ملف EXE: ما تم وما لم يتم

تم إعداد ملف PyInstaller spec وسكربت بناء Windows، لكن **لم يُنتج ملف EXE فعلي داخل بيئة التنفيذ الحالية**؛ لأن البيئة المتاحة Linux وتعمل بـ Python 3.13.5، ولا تحتوي PyInstaller، بينما البناء المطلوب يجب أن يتم على Windows باستخدام Python 3.12.

على جهاز Windows 10/11 64-bit:

1. ثبّت Python 3.12 مع Python Launcher.
2. افتح مجلد المشروع وشغّل `desktop\\build_windows.bat`.
3. ينشئ السكربت البيئة الافتراضية ويثبت المتطلبات ويشغّل اختبارات Python ثم PyInstaller.
4. الناتج المتوقع `dist\\BakryERP\\BakryERP.exe`.
5. انقل مجلد `dist\\BakryERP` كاملًا، ولا تنقل ملف EXE منفردًا.

هذا يعني أن مصدر التحويل وملفات البناء موجودة، لكن مرحلة البناء والتحقق النهائي على Windows لم تُعتمد بعد.

## 8) الملفات الجديدة

1. `desktop/BakryERP.spec`
2. `desktop/README_WINDOWS_AR.md`
3. `desktop/app_paths.py`
4. `desktop/backend/__init__.py`
5. `desktop/backend/api.py`
6. `desktop/backend/native_sqlite.py`
7. `desktop/build_windows.bat`
8. `desktop/main.py`
9. `desktop/requirements.txt`
10. `desktop/tests/test_native_sqlite.py`
11. `desktop/ui_server.py`
12. `independent-api-repository/tests/windows-desktop-native-runtime.test.js`
13. `js/data/sqlite-desktop-runtime-bridge.js`

## 9) الملفات المستبدلة/المعدلة

عدد الملفات المعدلة: **35 ملفًا**. لا توجد ملفات محذوفة.

1. `css/cairo.css.css`
2. `css/release-updater.css`
3. `independent-api-repository/tests/owner-login-release.test.js`
4. `independent-api-repository/tests/release-manifest-r48-regression.test.js`
5. `independent-api-repository/tests/sqlite-r48-lossless-json-import-and-release.test.js`
6. `independent-api-repository/tests/v947-universal-update-bridge-and-local-login-ui.test.js`
7. `index.html`
8. `js/backup-import-compat.js`
9. `js/backup/local-backup-engine.js`
10. `js/backup/sqlite-backup-engine.js`
11. `js/core/app-release.js`
12. `js/data/moto-db-core.js`
13. `js/data/moto-db-storage-adapter.js`
14. `js/data/sqlite-db.dedicated-worker.js`
15. `js/data/sqlite-domain-schema-catalog.js`
16. `js/data/sqlite-extension-registration.js`
17. `js/data/sqlite-json-merge-import.js`
18. `js/data/sqlite-license-repository.js`
19. `js/data/sqlite-page-data-router.js`
20. `js/data/sqlite-page-repository-bindings.js`
21. `js/data/sqlite-platform-capabilities.js`
22. `js/data/sqlite-repository-runtime.js`
23. `js/data/sqlite-runtime-bridge.js`
24. `js/excel-export-worker.js`
25. `js/modules/local-license.js`
26. `js/modules/sales.js`
27. `js/modules/settings.js`
28. `js/platform/local-runtime-policy.js`
29. `js/platform/local-session-coordinator.js`
30. `js/platform/pwa-install.js`
31. `js/platform/release-updater.js`
32. `js/platform/service-worker-registration.js`
33. `manifest.webmanifest`
34. `release.json`
35. `sw.js`

## 10) الملفات المحذوفة

**لا يوجد.** لم يتم حذف صفحات أو وحدات أو ملفات من المشروع الأصلي.

## 11) المراحل المتبقية حتى الإغلاق النهائي

| المرحلة المتبقية | المطلوب لاعتمادها |
|---|---|
| A — بناء Windows | تشغيل `build_windows.bat` فعليًا على Windows + Python 3.12 واعتماد `dist\\BakryERP\\BakryERP.exe` ومجلده المرافق. |
| B — اختبار التشغيل الفعلي | اختبار البدء والإغلاق، تحرير منافذ 18080/18081، إعادة التشغيل، تعدد النوافذ، والطباعة والملفات على Windows 10/11. |
| C — مطابقة البيانات | نقل نسخة اختبار من SQLite الموقع إلى AppData ومطابقة أعداد كل جدول والعلاقات و`integrity_check` قبل اعتماد قاعدة العملاء. |
| D — اختبار الأنظمة | سيناريوهات حقيقية للمبيعات والأقساط والتحصيل والمخزون والعملاء والموردين والتقارير والفواتير والنسخ التلقائي والاستعادة. |
| E — اختبار التحديث | نشر Release تجريبي على GitHub، التحقق من أن الفحص لا يحدث إلا عند الضغط، ثم إعادة التثبيت والتأكد من بقاء قاعدة البيانات والنسخ الاحتياطية. |
| F — التوزيع النهائي | اختبار مجلد onedir على جهاز Windows نظيف، ثم اعتماد طريقة Setup/اختصار سطح المكتب وتعليمات النسخ الاحتياطي والاستعادة. |
| G — استيراد JSON | إكمال مطابقة العلاقات وإعادة تعيين المعرفات في محرك Windows ومقارنة النتائج بخوارزمية مستورد الويب. |

## 12) رسالة Commit المقترحة

```text
feat(desktop): add native Windows SQLite runtime with manual updates (V9.4.8 R5.2)

- Reuse the existing Bakry ERP UI in a local FastAPI/Uvicorn Windows host
- Add native Python SQLite bridge and per-user persistent data paths
- Add PyInstaller onedir spec and Python 3.12 Windows build script
- Keep desktop runtime offline with explicit manual release checks only
- Align release, cache, worker, manifest, and invoice version to V9.4.8 R5.2
- Add native runtime and release regression tests
```

---

**حالة المرحلة بدقة:** تم إعداد كود التحويل ومسار SQLite الأصلي وخادم الواجهة وملفات بناء EXE داخل نفس المشروع. لا يزال إخراج EXE واختبار تشغيله على Windows ونقل البيانات الفعلي مراحل مطلوبة قبل إعلان اكتمال التحويل النهائي.

---

## 10) تحديث لاحق: نافذة Windows مستقلة وSetup حقيقي (10 ديسمبر 2026)

هذا القسم هو أحدث حالة بعد فحص النسخة الكاملة V9.4.8 R5.2.

### التغييرات في طبقة التشغيل

- استبدال إطلاق Chrome/Edge بوظيفة `desktop/window_host.py` التي تنشئ نافذة Windows عبر `pywebview` وتفرض محرك `edgechromium`.
- إزالة أي مسار احتياطي يفتح المتصفح الافتراضي. إذا غاب WebView2 أو .NET تظهر رسالة تشغيل واضحة ولا يتم تشغيل متصفح خارجي.
- الاحتفاظ ببيانات WebView/localStorage في `%LOCALAPPDATA%\BakryERP\webview-data` مع وضع `private_mode=False`.
- استمرار تشغيل FastAPI وSQLite المحليين على المنفذين الحاليين 18080 و18081؛ واجهة الموقع نفسها هي المعروضة داخل النافذة.

### التثبيت وتخزين البيانات

- إضافة `setup/BakryERP.iss` لبناء ملف Setup.exe باستخدام Inno Setup.
- Setup ينسخ مجلد التطبيق، ويُنشئ Start Menu shortcut واختصار سطح المكتب الاختياري، ويحتفظ بقاعدة البيانات خارج مجلد التثبيت.
- تجهيز تضمين مثبت .NET Framework 4.8 Offline وWebView2 Evergreen Standalone Offline؛ ويتحقق Build workflow من توقيعات Microsoft قبل استخدامها.
- مجلد بيانات المستخدم `%LOCALAPPDATA%\BakryERP` لا يدخل في عملية إزالة البرنامج، وتظل ملفات SQLite والنسخ الاحتياطية محفوظة بعد حذف مجلد التثبيت.

### توافق Windows 7

يُستخدم WebView2 على نسخ Windows الحديثة، وعلى Windows 7 SP1 يستخدم آخر WebView2 متاح لذلك النظام (الإصدار 109). النظام نفسه خارج الدعم الأمني، كما أن WebView2 109 لم يعد يتلقى تحديثات أمنية مستقبلية. لذلك لا ينبغي اعتبار نسخة Windows 7 اختيارًا آمنًا طويل الأجل لبيانات العملاء؛ يوصى بـ Windows 10/11.

### حدود الإنجاز الحالي

تم تعديل المصدر وملفات البناء والمثبت، لكن بيئة التنفيذ هنا Linux ولا تستطيع تشغيل واجهة WinForms/WebView2 أو ترجمة EXE/Setup. لم يتم بعد إصدار حزمة تثبيت نهائية أو إجراء اختبار تثبيت/تشغيل حقيقي على Windows. يجب أن تنجح Workflows وتُجرّب Setup على جهاز Windows نظيف قبل التسليم النهائي.
