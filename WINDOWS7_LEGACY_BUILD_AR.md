# Bakry ERP — إصدار Windows 7 Legacy

هذا مسار بناء مستقل، ولا يستبدل إصدار Windows الحديث V9.4.8 R5.2.

## مواصفات التوافق المستهدفة
- Windows 7 SP1.
- إصداران منفصلان: x64 وx86.
- Python 3.8.10.
- PyInstaller 5.13.2.
- FastAPI / Uvicorn / HTTPX بإصدارات مثبتة متوافقة مع Python 3.8.
- cryptography 42.0.7 تحديداً؛ تم اختيار هذا الإصدار لأن سجل إصداراته يذكر استعادة توافق عجلات Windows 7.

## ملفات أضيفت
- `desktop/requirements-windows7.txt`: تبعيات Legacy منفصلة.
- `desktop/BakryERP-Windows7.spec`: إعداد PyInstaller 5.13.2 دون وسيط Analysis.optimize غير المدعوم في هذه النسخة.
- `.github/workflows/build-windows7-exe.yml`: يبني حزمتي x86 وx64 ويرفعهما كـ Artifacts منفصلين.

## طريقة البناء
ارفع الملفات الجديدة إلى نفس المسارات في فرع `main`، ثم افتح GitHub Actions وشغّل:
`Build Bakry ERP Windows 7 EXE`

النتيجة المتوقعة:
- `BakryERP-Windows7-x64-V9.4.8-R5.2`
- `BakryERP-Windows7-x86-V9.4.8-R5.2`

## متطلبات الجهاز القديم
- Windows 7 Service Pack 1.
- تحديث Universal C Runtime لنظام Windows 7 (KB2999226) إذا لم يكن مثبتاً.
- يفضّل تثبيت تحديثات Windows 7 SP1 الأساسية قبل التجربة.
- استخدم حزمة x64 فقط إذا كان Windows 7 لديك 64-bit، وحزمة x86 إذا كان 32-bit.

## تنبيه توافق
نجاح بناء PyInstaller واختبارات CI لا يثبت وحده أن التطبيق يعمل على كل جهاز Windows 7. يجب تجربة الحزمة على جهاز Windows 7 فعلي، والتحقق من فتح التطبيق، اتصال SQLite، الحفظ بعد إعادة التشغيل، والنسخ الاحتياطي. Windows 7 وPython 3.8 خارج الدعم الأمني العام؛ هذا إصدار توافق Legacy للاستخدام الاضطراري وليس توصية أمنية.

## الحفاظ على النسخة الحديثة
لم يتم تغيير `desktop/requirements.txt` أو `desktop/BakryERP.spec` أو Workflow الإصدار الحديث. لم تُحذف ملفات أو تُعدّل قاعدة بيانات المستخدم.
