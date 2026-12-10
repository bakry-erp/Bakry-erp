# تقرير تنفيذ تحويل Bakry ERP إلى تطبيق Windows مستقل

**الأساس:** Bakry ERP V9.4.8 R5.2 – EXE Stability Full Project  
**التاريخ:** 10 ديسمبر 2026  
**نوع الحزمة:** نسخة المشروع كاملة بعد تعديل طبقة تشغيل Windows، وليست Patch منفصلًا.

## ما تم تعديله

1. إضافة `desktop/window_host.py` لإنشاء نافذة Desktop مستقلة باستخدام pywebview ومحرك Microsoft Edge WebView2.
2. تعديل `desktop/main.py` لإيقاف تشغيل Chrome/Edge كعمليات متصفح، وعدم استخدام متصفح النظام كحل احتياطي.
3. إضافة فحص مسبق لمتطلبات .NET Framework وWebView2؛ عند غيابها تظهر رسالة واضحة.
4. جعل بيانات WebView وlocalStorage دائمة في `%LOCALAPPDATA%\BakryERP\webview-data` بدل مسحها مع كل جلسة.
5. توسيع مجلد بيانات Bakry ERP المحلي ليشمل النسخ الاحتياطية والسجلات والصادرات والواردات ونسخ الأمان، مع الإبقاء على أسماء قواعد SQLite الحالية ومواقعها الحالية لتجنب كسر البيانات السابقة.
6. إضافة مثبت Inno Setup في `setup/BakryERP.iss` لإنشاء Setup.exe، اختصارات Start/Desktop، وإلغاء تثبيت لا يحذف بيانات المستخدم.
7. تحديث Workflows لتضمين مثبتات Microsoft غير المتصلة لـ .NET 4.8 وWebView2، والتحقق من توقيعاتها قبل تضمينها داخل Setup.
8. تحديث ملفات PyInstaller لتجميع موارد pywebview وpythonnet.
9. تحديث تعليمات البناء والتشغيل والقيود في `desktop/README_WINDOWS_AR.md`.
10. تحديث اختبار التكامل الخاص بسطح Windows ليتحقق من النافذة المضمّنة وعدم تشغيل متصفح خارجي.

## الملفات المستبدلة/المعدلة

- `desktop/main.py`
- `desktop/app_paths.py`
- `desktop/BakryERP.spec`
- `desktop/BakryERP-Windows7.spec`
- `desktop/requirements.txt`
- `desktop/requirements-windows7.txt`
- `desktop/build_windows.bat`
- `desktop/tests/test_desktop_launcher.py`
- `desktop/README_WINDOWS_AR.md`
- `desktop/PHASE3_WINDOWS_DESKTOP_REPORT_AR.md`
- `.github/workflows/build-windows-exe.yml`
- `.github/workflows/build-windows7-exe.yml`
- `independent-api-repository/tests/windows-desktop-native-runtime.test.js`

## الملفات الجديدة

- `desktop/window_host.py`
- `setup/BakryERP.iss`
- `runtime/README_AR.md`
- `BAKRY_ERP_V9_4_8_R5_2_NATIVE_DESKTOP_PROGRESS_AR.md`

## الملفات المحذوفة

لا توجد ملفات محذوفة.

## مكان البيانات بعد التثبيت

`%LOCALAPPDATA%\BakryERP\`

| المحتوى | المسار |
|---|---|
| قاعدة الأعمال SQLite | `bakry_erp_clean_local_v1.sqlite` |
| قاعدة التراخيص | `bakry_local_licenses_v1.sqlite` |
| بيانات WebView الدائمة | `webview-data\` |
| النسخ الاحتياطية | `backups\` |
| سجل التشغيل | `logs\bakry-desktop.log` |
| نسخ أمان الترحيل | `migration-safety\` |
| الملفات المصدرة | `exports\` |
| الملفات المستوردة | `imports\` |

المثبت لا يحذف هذا المجلد عند إلغاء التثبيت. لم يتم تغيير اسم قاعدة SQLite أو نقلها من مسارها الحالي حتى لا يتم إنشاء قاعدة فارغة بدل قاعدة العميل.

## الاختبارات التي تمت هنا

- اختبارات Python الخاصة بـ Desktop/SQLite بعد التعديلات: 18 ناجحة.
- فحص صياغة Python المتوافقة مع Python 3.8: اجتازته ملفات desktop العشرة.
- اختبارات JavaScript المركزة لمسار Windows: 4 ناجحة.
- مجموعة JavaScript الكاملة: 650 اختبارًا؛ 499 ناجحًا، 149 فاشلًا، و2 متجاوزان. فيها اختبارات تاريخية كثيرة تعود لمراحل V9.3 السابقة؛ ما زالت المجموعة غير خضراء ولا يجوز وصفها بأنها ناجحة بالكامل.

## ما لم يتم اختباره بعد

- ترجمة PyInstaller على Windows x64 أو Windows 7 x86/x64.
- ترجمة Inno Setup والتحقق من ملفات Setup.exe الناتجة.
- تثبيت Setup على Windows نظيف مع فصل الإنترنت.
- بدء WebView2 داخل نافذة Windows فعلية وتسجيل الدخول والتنقل بين كل الصفحات.
- سيناريوهات المبيعات والأقساط والتحصيل والمخزون والطباعة والنسخ الاحتياطي والاستعادة بعد تثبيت نظيف.
- نقل قاعدة حقيقية من النظام السابق ومطابقة كل الجداول والعلاقات.

لا تعتبر هذه الحزمة نسخة EXE جاهزة للتسليم النهائي قبل اكتمال اختبارات Windows أعلاه. نجاح اختبارات المصدر لا يثبت وحده التشغيل الفعلي.
