# قائمة الملفات — V9.4.13 R5.7 HF1

## الملفات المستبدلة (20)

```text
.github/workflows/build-windows-exe.yml
.github/workflows/build-windows7-exe.yml
desktop-tabs.html
desktop/backend/api.py
desktop/main.py
desktop/native_bridge.py
desktop/tests/test_desktop_launcher.py
desktop/tests/test_native_bridge.py
desktop/tests/test_native_sqlite.py
desktop/ui_server.py
desktop/window_host.py
independent-api-repository/tests/desktop-exe-features.test.js
independent-api-repository/tests/windows-desktop-native-runtime.test.js
index.html
js/core/app-release.js
js/modules/settings.js
js/platform/desktop-native-bridge.js
js/platform/desktop-tabs-shell.js
release.json
setup/BakryERP.iss
```

## الملفات الجديدة

لا توجد ملفات تشغيلية جديدة. تمت إضافة 4 ملفات توثيق لهذا الإصلاح:

```text
docs/releases/V9.4.13_R5.7_HF1/IMPLEMENTATION_REPORT_AR.md
docs/releases/V9.4.13_R5.7_HF1/FILE_CHANGE_LIST_AR.md
docs/releases/V9.4.13_R5.7_HF1/REMAINING_WINDOWS_TESTS_AR.md
docs/releases/V9.4.13_R5.7_HF1/COMMIT_MESSAGE.txt
```

## الملفات المحذوفة

لا توجد ملفات محذوفة.

## ملخص أهم التغييرات

- `desktop/backend/api.py`: إضافة نقاط API محلية موثّقة لفحص الجسر واستدعاء وظائف Windows المسموح بها.
- `desktop/native_bridge.py`: توحيد استدعاء الوظائف الأصلية بقائمة سماح وفحص جاهزية واضح.
- `desktop/main.py`: مشاركة كائن Windows Native Bridge نفسه مع API ونافذة البرنامج.
- `desktop/window_host.py`: ربط كائن النافذة قبل العرض وإزالة الاعتماد على حقن `js_api`.
- `desktop/ui_server.py`: رفع مهلة عمليات Windows الأصلية طويلة التفاعل إلى 900 ثانية.
- `js/platform/desktop-native-bridge.js`: نقل استدعاءات Windows إلى API المحلي الموثّق.
- `js/platform/desktop-tabs-shell.js`: إزالة مسار pywebview القديم وربط F11 بالجسر المحلي.
- `js/modules/settings.js`: إزالة استدعاء النسخ التلقائي القديم وتوجيهه للجسر الموحد.
- `index.html` و`desktop-tabs.html` و`release.json`: تحديث مراجع الملفات والبصمات وCache-busting.
- `setup/BakryERP.iss` وملفات GitHub Actions: تمييز ملفات بناء المثبت باسم `R5.7-HF1` مع عدم تغيير الإصدار الظاهر أو إصدار الفاتورة.
