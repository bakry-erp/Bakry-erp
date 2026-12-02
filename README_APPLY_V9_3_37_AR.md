# تطبيق تحديث Bakry ERP V9.3.37

## هذه النسخة تنقسم إلى نشرين مستقلين

### 1) نشر API / Cloudflare Worker أولاً

- افتح مستودع GitHub المرتبط ببناء Cloudflare: `bakry-erp/Bakry-ERP-API`.
- فك ملف `Bakry_ERP_V9_3_37_API_Repository.zip` محلياً.
- استبدل محتويات جذر المستودع بمحتويات الحزمة (لا تضف مجلداً خارجياً فوق الجذر).
- Commit ثم Push إلى الفرع المحدد في إعدادات Cloudflare Builds.
- بناء Cloudflare الحالي حسب الصورة يستخدم `npm install` و`npm run deploy:cloudflare`؛ انتظر اكتمال Deploy وليس Installing فقط.
- لا تعدّل Secrets أو Hyperdrive أو R2 Bindings ولا تشغّل SQL.

### 2) نشر واجهة الموقع بعد نجاح Worker

- ارفع ملفات مشروع `Bakry_ERP_V9_3_37_Cloud_Sync_Root_Cause_Fix` من الحزمة الكاملة إلى مستودع GitHub Pages بالطريقة المعتادة، مع الحفاظ على بنية المجلدات في جذر الموقع.
- لا ترفع مجلد `independent-api-repository` إلى جذر GitHub Pages؛ هذا المجلد له حزمة API منفصلة.
- تحديث Service Worker cache سيجلب `cloud-sync.js?v=9.3.37` ويستخدم اسم Cache جديداً. هذا لا يمس IndexedDB ولا Outbox.

## تحقق بعد النشر

- افتح `/api/health` وتأكد من 200.
- في DevTools > Network راقب POST `/api/sync/batch`.
- المتوقع عند نجاح الاتصال: 200 JSON مع `accepted_operation_uuids`.
- عند عطل قاعدة مؤقت: 503 JSON مع CORS وRequest ID وRetry-After، وليس HTML مجهولاً.
- تأكد أن عدد Outbox ينخفض فقط بعد إقرار الخادم، وأن إعادة التحميل لا تصفّر التأجيل ولا تحذف البيانات.

## الأمان

لا ترسل صوراً تحتوي Authorization Bearer Token أو كلمات مرور أو Secrets. لا تمسح IndexedDB ولا Outbox ولا ملفات الاستيراد، ولا تغيّر CORS الخاص بـ R2 يدوياً لهذا المسار.
