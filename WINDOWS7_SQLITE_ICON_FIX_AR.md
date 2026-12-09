# إصلاح فشل Windows 7 وتوحيد أيقونة EXE

## سبب الفشل الظاهر في GitHub Actions
اختبارات SQLite توقفت عند:
`sqlite3.OperationalError: no such function: json_valid`

السبب أن SQLite المرفقة مع Python 3.8 على بيئة البناء لا تحتوي على JSON1. تمت إضافة دوال توافق Python مسجلة على كل اتصال SQLite قبل تشغيل الترحيلات:
- `json_valid`
- `json_extract`
- `json_type`

وهي تغطي مسارات JSON المستخدمة في مخطط Bakry ERP وفهارسه.

## توحيد الأيقونة
- مصدر الأيقونة هو `icons/icon-512.png` المستخدم في الموقع.
- الملف الجديد `icons/bakry-erp.ico` يحتوي أحجام Windows الشائعة.
- إعداد PyInstaller الحديث وإعداد Windows 7 يستخدمان ملف ICO نفسه.
- لم تتغير أيقونات الموقع وPWA.

## الملفات المستبدلة
- `desktop/backend/native_sqlite.py`
- `desktop/tests/test_native_sqlite.py`
- `desktop/BakryERP.spec`
- `desktop/BakryERP-Windows7.spec`
- `.github/workflows/build-windows-exe.yml`
- `.github/workflows/build-windows7-exe.yml`

## الملفات الجديدة
- `icons/bakry-erp.ico`
- `WINDOWS7_SQLITE_ICON_FIX_AR.md`

## الملفات المحذوفة
لا توجد.

## نتيجة الاختبار المحلي
`desktop/tests/test_native_sqlite.py`: 8 passed.

## ملاحظة أيقونة نافذة التطبيق
أيقونة ملف EXE أصبحت نفس أيقونة الموقع. المشغّل الحالي يفتح واجهة Bakry داخل نافذة Chrome/Edge بنمط التطبيق؛ لذلك قد تعرض نافذة المتصفح أيقونة المتصفح نفسه. عند تثبيت PWA من الموقع، تظل أيقونة التطبيق المثبت مأخوذة من manifest وأيقونات الموقع.
