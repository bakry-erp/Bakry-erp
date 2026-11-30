# فصل تشغيل Cloudflare Worker عن تحديثات بقية المشروع

## الهدف

Worker باسم `bakry-erp-api` لا يحتاج إلى Build/Deploy عند تعديل واجهة GitHub Pages أو ملفات Neon أو التوثيق. إعداد **Build watch paths** يتم من لوحة Cloudflare، وليس من `wrangler.jsonc` أو `package.json`.

## إعداد Cloudflare المطلوب

من لوحة Cloudflare:

1. افتح **Workers & Pages**.
2. اختر Worker: `bakry-erp-api`.
3. افتح **Settings > Build**.
4. تأكد من إعدادات الاتصال الحالية ولا تغيّر المستودع أو الفرع أو أوامر النشر.
5. افتح **Build watch paths** واضبط:

   **Include paths**
   ```text
   backend/*
   ```

   **Exclude paths**
   اتركها فارغة.

6. احفظ الإعدادات.

النمط `backend/*` يشمل الملفات والمجلدات الفرعية داخل `backend/`، مثل `backend/server.js` و`backend/tests/*` و`backend/wrangler.jsonc`.

## إعدادات يجب الحفاظ عليها

لا تغيّر الإعدادات التالية كجزء من هذه الخطوة:

- Repository: `bakry-erp/Bakry-erp`
- Production branch: `main`
- Root directory: `backend`
- Build command: `npm install` (إذا كان هو الإعداد الحالي)
- Deploy command: `npm run deploy:cloudflare` (إذا كان هو الإعداد الحالي)
- Worker name في `backend/wrangler.jsonc`: `bakry-erp-api`

لا تغيّر Secrets أو Variables أو Hyperdrive أو R2 bindings.

## السلوك المتوقع بعد الحفظ

| الملفات التي تغيّرت في Commit | النتيجة المتوقعة |
|---|---|
| `index.html` أو `js/*` أو `css/*` | لا يتم تشغيل Worker Build |
| `database/neon/*` | لا يتم تشغيل Worker Build |
| ملفات Markdown خارج `backend/` | لا يتم تشغيل Worker Build |
| أي ملف داخل `backend/*` | يتم تشغيل Worker Build |

تنبيه: GitHub Pages سيظل يتبع إعداداته المستقلة. هذه الخطوة لا تغيّر مسار نشر Pages.

## التحقق الآمن

بعد حفظ Build watch paths، نفّذ Commit تجريبيًا يغيّر ملفًا غير تشغيلي داخل `database/neon/` فقط، أو استخدم Commit توثيق منفصلًا. المتوقع أن يظهر GitHub Pages check كالمعتاد، وألا يظهر Worker Build جديد لهذا التغيير.

بعد ذلك، عند تعديل Backend فعلًا، يجب أن يبدأ Worker Build. فشل Worker Build عند تغيير `backend/*` يظل خطأ بناء مستقلًا يحتاج إلى Build Logs؛ إعداد watch paths لا يصلح أخطاء البناء.

## حدود ما تم تغييره

هذا الملف يوثّق إعدادًا يجب تطبيقه يدويًا في Cloudflare Dashboard. لا يمكن تفعيل Build watch paths من ملفات المشروع وحدها، ولم يتم تغيير إعدادات Cloudflare أو نشر Worker من هذا التحديث.
