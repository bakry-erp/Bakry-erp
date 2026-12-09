# سجل تجهيز Windows 7

## إضافات فقط
1. `desktop/requirements-windows7.txt`
2. `desktop/BakryERP-Windows7.spec`
3. `.github/workflows/build-windows7-exe.yml`
4. `WINDOWS7_LEGACY_BUILD_AR.md`

## لم يتم استبداله أو حذفه
- لم يتم تغيير `desktop/main.py`.
- لم يتم تغيير `desktop/backend/` أو كود SQLite.
- لم يتم تغيير `desktop/requirements.txt` الخاص بـ Windows الحديث.
- لم يتم تغيير `desktop/BakryERP.spec` الخاص بـ Windows الحديث.
- لم يتم حذف أي ملف من ملفات المشروع أو قاعدة البيانات.

## ملاحظة
الحزم التنفيذية لا تنتج إلا بعد تشغيل Workflow بنجاح. يجب اختبار الناتج على Windows 7 SP1 حقيقي قبل اعتماده.
