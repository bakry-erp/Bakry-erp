# تطبيق Bakry ERP V9.3.56

## النسخة
`Bakry_ERP_V9_3_56_SQLite_Adapter_Implementation.zip`

هذا ملف مشروع كامل مبني على V9.3.55، وليس Patch منفصلًا.

## خطوات GitHub

1. احتفظ بنسخة V9.3.55 كنسخة رجوع.
2. استبدل ملفات المستودع بمحتويات ZIP كاملة، مع الحفاظ على إعدادات المستودع والـ Secrets خارج ملفات المشروع.
3. راجع قائمة التغييرات في `release-notes/BAKRY_ERP_V9_3_56_FILE_CHANGE_MANIFEST.json`.
4. استخدم رسالة Commit:

```text
Add isolated SQLite adapter engine
```

## تنبيهات مهمة

- IndexedDB ما زال محرك التشغيل الفعلي. لا يوجد تحويل أو ترحيل تلقائي.
- موصل SQLite اختياري ومعزول ومخصص لقاعدة Stage 3C.
- لا تحذف IndexedDB أو بيانات المتصفح أو النسخ الاحتياطية.
- لا تنفذ SQL على Neon ولا تغيّر Cloudflare أو إعدادات تسجيل الدخول/الاشتراكات لهذا الإصدار.
- ملفات SQLite WASM الرسمية تُحمّل أول مرة من مصدر إصدار ثابت وتُخزن بعد التحقق في Cache Storage؛ يلزم الإنترنت أول مرة لتهيئة المحرك التجريبي.

## النتائج
راجع `release-notes/BAKRY_ERP_V9_3_56_TEST_RESULTS.txt` و`release-notes/BAKRY_ERP_V9_3_56_STAGE_3C_REPORT_AR.md`.
