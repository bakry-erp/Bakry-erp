# طريقة تطبيق Bakry ERP V9.3.43

هذه الحزمة تحتوي المشروع الكامل، بما فيه واجهة GitHub Pages ومستودع API المستقل.

## محتويات التسليم

- `Bakry_ERP_V9_3_43_Complete_Project.zip`: المشروع الكامل.
- `Bakry_ERP_V9_3_43_API_Repository.zip`: محتويات مستودع API جاهزة للنقل إلى مستودع `Bakry-ERP-API`.
- `BAKRY_ERP_V9_3_43_FIX_REPORT_AR.md`: تقرير الإصلاح والاختبارات.
- `BAKRY_ERP_V9_3_43_NEXT_PHASE_HANDOFF_AR.md`: خطوات الاستكمال بعد النشر.
- `BAKRY_ERP_V9_3_43_FILE_CHANGE_MANIFEST.json`: بيان الملفات.
- `BAKRY_ERP_V9_3_43_TEST_RESULTS.txt`: ملخص نتائج الاختبار.

## ترتيب النشر

1. خذ نسخًا احتياطية من Neon وR2.
2. حدّث مستودع API بالملفات الكاملة من حزمة API، خصوصًا `server.js` و`sync-batch-engine.js` و`package.json`.
3. انشر Worker من مستودع API بالطريقة المعتمدة لديك.
4. اختبر API وتسجيل الدخول وتجديد الجلسات أولًا.
5. بعد ذلك انشر الواجهة الأمامية على GitHub Pages من المشروع الكامل.
6. لا تمسح بيانات المتصفح ولا تحذف Outbox أو التعارضات.

لا توجد Migration أو تعليمات SQL مطلوبة لهذا الإصدار. لا تنشر الإصدار قبل أخذ نسخ احتياطية وإجراء اختبار API بعد النشر.

## Commit المقترح

`Optimize safe cloud sync batches`
