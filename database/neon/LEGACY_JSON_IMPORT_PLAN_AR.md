# خطة استيراد نسخة Bakry JSON إلى Neon

## ما الذي يفعله المستورد؟

المستورد ينقل سجلات النسخة القديمة إلى نموذج التخزين الذي يستخدمه Backend الحالي في V9.3.14:

- `app_records`: سجل موحد لكل عنصر، مع `store_name` يحدد المجال و`record_data` يحتفظ بكائن JSON الأصلي.
- `tenant_id`: يربط كل سجل بالمنشأة المستهدفة بعد إنشاء المنشأة وتفعيل اشتراكها.
- `sync_operations`: لا تُنشأ عمليات مزامنة تاريخية مصطنعة عند استيراد النسخة.

هذا هو نموذج الكود الموجود حاليًا؛ Backend الحالي لا يستعلم من جداول مستقلة باسم `customers` و`sales` و`installments`، بل من `app_records`. التحويل إلى جداول علائقية مستقلة يتطلب مشروع ترحيل وتغيير استعلامات API واختبارات منفصلًا، لذلك لم نغيّر نموذج التخزين في عملية الانتقال الحالية.

## التعيين

| مفتاح JSON | store_name في Neon |
|---|---|
| suppliers | suppliers |
| products | products |
| customers | customers |
| units | units |
| sales | sales |
| installments | installments |
| supplier_dues | supplier_dues |
| transactions | transactions |
| activity_log | audit_logs |
| collection_notes | collection_notes |

`licensing` و`backup_config` مستبعدان عمدًا: الأول ترخيص محلي قديم، والثاني قد يحتوي إعدادات أو بيانات اعتماد تخزين. لا يُعاد استخدام هذه القيم في Cloudflare.

## حماية البيانات

- الوضع الافتراضي Preview فقط؛ لا يفتح اتصالًا بقاعدة البيانات.
- الاستيراد الفعلي يتطلب `--apply` و`--confirm-empty-tenant` وUUID منشأة موجودة.
- يتحقق المستورد من وجود المنشأة، وحالتها، ووجود مدير نشط واشتراك فعال.
- يرفض الاستيراد إذا كانت المنشأة تحتوي أي سجلات أو عمليات مزامنة مسبقًا.
- ينفذ جميع الإدخالات في Transaction واحدة؛ أي خطأ يؤدي إلى ROLLBACK.
- يولد UUID ثابتًا لكل منشأة/مجال/رقم سجل، لسهولة إعادة إنتاج الخطة مع منع اختلاط المنشآت.
- يتحقق من أعداد السجلات قبل COMMIT.
- لا يحذف أو يبدل بيانات موجودة.
- المراجع اليتيمة تحفظ كما هي ويصدر عنها تحذير؛ لا يخترع المستورد سجلات بديلة ولا يغير معرفاتها.

## التشغيل بعد تجهيز Neon وإنشاء المنشأة

Preview:

```bash
node scripts/neon-json-import.mjs --file /path/to/backup.json
```

الاستيراد، بعد التأكد من فرع Neon الصحيح وأن المنشأة فارغة، مع توفير `DATABASE_URL` محليًا دون وضعه في Git أو المحادثة:

```bash
node scripts/neon-json-import.mjs --file /path/to/backup.json --tenant-id <TENANT_UUID> --apply --confirm-empty-tenant
```

لا تستخدم عنوان Hyperdrive في هذا الأمر؛ الاستيراد الإداري المحلي يستخدم اتصال Neon المباشر. أما Worker في الإنتاج فيستخدم Hyperdrive.

## ملاحظة مهمة

هذا المستورد لا ينشئ المنشأة أو حساب المدير ولا ينشئ كود التفعيل. يتم ذلك أولًا من مسار الترخيص/لوحة المالك بعد تطبيق مخطط Neon واختبار `/api/health`.
