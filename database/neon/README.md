# Neon database preparation — Bakry ERP V9.3.11

This folder contains the SQL preparation script for the Neon database.

## Important status
- The JSON backup has **not** been restored/imported by this script.
- This script only prepares the schema.
- It does not deploy the backend or change production hosting.
- It does not import licensing secrets or cloud-backup credentials.
- It does not assign existing records to a tenant.

## Before running
1. Create a Neon backup/branch.
2. Confirm that the selected Neon database is the intended database.
3. Review existing tables and data before applying the script.
4. Review `001_schema_preparation.sql` before execution.
5. Run it only after confirming the backup and target database.

After execution, use the verification queries at the end of the SQL file.
Do not proceed to JSON restore until the schema checks pass and the import
plan has been reviewed.


## V9.3.20 — إصلاح مخطط تسجيل الدخول

يُظهر تقرير تشخيص 1 ديسمبر 2026 أن اتصال Worker بقاعدة البيانات نجح، لكن تسجيل الدخول السحابي أعاد `HTTP 503` بالرمز `subscription_schema_not_migrated`. هذا ليس دليلًا على خطأ كلمة المرور؛ بل يشير إلى أن مخطط الاشتراكات الذي يحتاجه مسار المصادقة ناقص.

بعد أخذ نسخة Neon احتياطية والتحقق من قاعدة البيانات الصحيحة:
1. إذا لم تكن هجرة المنشآت الأساسية قد نُفذت، راجع ونفّذ `001_schema_preparation.sql` أولًا.
2. نفّذ `002_v9_3_19_trial_refresh.sql` إذا لم تكن هجرة V9.3.19 قد نُفذت.
3. نفّذ `003_v9_3_20_auth_schema_repair.sql` لإضافة الحقول الداعمة الناقصة بأمان والتحقق من اكتمال مخطط المصادقة.
4. بعد نشر Worker V9.3.20، افحص `/api/health`؛ لا تعتبر الإصلاح مكتملًا قبل `subscriptions_schema_ready: true` وقائمة نقص فارغة.

لا تُسنِد السجلات القديمة إلى منشأة ولا تحذف أو تعيد إنشاء بيانات المبيعات أثناء هذا الإصلاح. ملف 003 إضافي ولا ينقل `tenant_id` للسجلات القديمة.
