# قائمة الملفات — HF24

## ملفات مستبدلة/معدلة

### كود التطبيق والإصدار
- `index.html` — تحديث مراجع التخزين المؤقت لملفات HF24 وملاحظة أمان التنظيف.
- `js/core/app-release.js` — توحيد تعريف HF24 وملاحظات الإصدار مع الإبقاء على V9.4.17 R6.1.
- `js/data/moto-db-records.js` — إضافة مسار SQLite آمن لتنظيف الحركات المختارة ومطابقة القسط مع صافي الخزينة، مع التحقق من الهوية واللقطات وسجل التدقيق والمعاملة الذرية.
- `js/modules/sales.js` — منع الانتقال القسري إلى إدارة المبيعات بعد نجاح المرتجع.
- `js/modules/treasury-reconciliation.js` — إضافة واجهة التنظيف اليدوي لكل حالة، معاينة أثر الرصيد، كلمة مرور المدير، النسخ الاحتياطي، والتعامل الآمن مع الفروق.
- `release.json` — تحديث HF24 ومجموعة موارد الإصدار وبصمات SHA-256 دون تغيير الإصدار العام أو مخطط SQLite.
- `tools/build_frontend_bundle.py` — إضافة تحقق بناء من مسار التنظيف والنسخ الاحتياطي وعدم الانتقال إلى صفحة المبيعات.
- `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` — إضافة مدخل HF24 إلى السجل التراكمي دون حذف تاريخ الإصلاحات السابقة.
- `frontend_bundle.zip` — إعادة بناء الحزمة الداخلية لتحتوي على ملفات الواجهة الجديدة.

### الاختبارات القائمة التي تم تحديثها لتوافق HF24
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js`
- `independent-api-repository/tests/v9417-r61-hf19-treasury-reconciliation.test.js`
- `independent-api-repository/tests/v9417-r61-hf20-finance-cleanup.test.js`

تم تحديث هذه الاختبارات لاستيعاب هوية موارد HF24 مع الاستمرار في اختبار سلوك HF19/HF20 وعلاقات SQLite السابقة.

## ملفات جديدة
- `independent-api-repository/tests/v9417-r61-hf24-treasury-cleanup.test.js` — 13 اختبارًا مخصصًا لسلوك HF24 وحواجز الحماية.
- `docs/releases/V9.4.17_R6.1_HF24/IMPLEMENTATION_REPORT_AR.md`
- `docs/releases/V9.4.17_R6.1_HF24/FILE_CHANGE_LIST_AR.md`
- `docs/releases/V9.4.17_R6.1_HF24/TEST_RESULTS_AR.txt`
- `docs/releases/V9.4.17_R6.1_HF24/FILE_CHANGE_MANIFEST_AR.json`
- `docs/releases/V9.4.17_R6.1_HF24/COMMIT_MESSAGE.txt`

## ملفات محذوفة
- لا يوجد.

## الملفات والأنظمة التي لم يتم تعديلها
- لم يتم تغيير مخطط SQLite أو ملفات ترحيل قاعدة البيانات.
- لم يتم تغيير مصادر بناء EXE أو ملفات PyInstaller أو إعدادات Windows.
- لم يتم تعديل ملفات قاعدة بيانات المستخدم أو نسخ JSON الأصلية.
