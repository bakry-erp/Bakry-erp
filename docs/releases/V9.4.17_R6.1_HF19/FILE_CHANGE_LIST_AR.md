# قائمة تغييرات الملفات — HF19

## ملفات مستبدلة / معدلة

### الواجهة والمنطق
1. `index.html` — إضافة تبويب مركز مراجعة وتسوية الخزينة ومحتواه وربط الأصول المحلية الجديدة وتحديث cache-busting.
2. `js/modules/accounting.js` — تشغيل فحص المراجعة عند فتح تبويبه.
3. `js/modules/sales.js` — إيقاف حذف الفاتورة إذا وُجدت حركات خزينة قديمة تشير لرقمها بلا ارتباط داخلي مؤكد.
4. `js/core/app-release.js` — رفع hotfixRevision إلى 19 وإضافة ملاحظات HF19.
5. `release.json` — تحديث hotfix/cache/resource set والبصمات وملاحظات HF19.
6. `tools/build_frontend_bundle.py` — التحقق من إدراج وحدة HF19 وملف تنسيقها داخل الحزمة الأمامية.
7. `frontend_bundle.zip` — إعادة بناء الحزمة الداخلية لتتضمن الملفات الجديدة.
8. `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` — إضافة سجل HF19 إلى الفهرس التراكمي.

### اختبارات قائمة (تحديث توقعات الإصدار التراكمي فقط)
9. `independent-api-repository/tests/v9417-r61-hf4-scanner-release-ui.test.js`
10. `independent-api-repository/tests/v9417-r61-hf6-cumulative-invoice-footer.test.js`
11. `independent-api-repository/tests/v9417-r61-hf9-feature-pages.test.js`
12. `independent-api-repository/tests/v9417-r61-hf12-stabilization-speed.test.js`
13. `independent-api-repository/tests/v9417-r61-hf13-three-fixes.test.js`
14. `independent-api-repository/tests/v9417-r61-hf14-five-ui-fixes.test.js`
15. `independent-api-repository/tests/v9417-r61-hf15-three-corrections.test.js`
16. `independent-api-repository/tests/v9417-r61-hf16-invoice-layout-print.test.js`
17. `independent-api-repository/tests/v9417-r61-hf17-purchase-print-contrast.test.js`
18. `independent-api-repository/tests/v9417-r61-hf18-customer-balance-review.test.js`
19. `independent-api-repository/tests/v9417-r61-hotfix-four-updates.test.js`

## ملفات جديدة
1. `js/modules/treasury-reconciliation.js` — محرك المطابقة وعرض الحالات في وضع قراءة فقط.
2. `css/treasury-reconciliation.css` — تنسيق مستقل ومتجاوب للتبويب الجديد.
3. `independent-api-repository/tests/v9417-r61-hf19-treasury-reconciliation.test.js` — خمس اختبارات HF19.
4. `docs/releases/V9.4.17_R6.1_HF19/IMPLEMENTATION_REPORT_AR.md` — تقرير التنفيذ وحدود المطابقة.
5. `docs/releases/V9.4.17_R6.1_HF19/TEST_RESULTS_AR.txt` — نتائج الاختبارات.
6. `docs/releases/V9.4.17_R6.1_HF19/FILE_CHANGE_LIST_AR.md` — قائمة التغييرات.
7. `docs/releases/V9.4.17_R6.1_HF19/FILE_CHANGE_MANIFEST.json` — بيان آلي بالملفات والبصمات.

## ملفات محذوفة
لا يوجد.

## الملفات التي لم تتغير
- محرك SQLite، مخطط قاعدة البيانات، وملفات الجداول/الترحيلات.
- `desktop/` وملفات PyInstaller / FastAPI / Uvicorn.
- ملفات إعداد Inno Setup ومتطلبات Windows 7 وWindows 10/11.
- قاعدة البيانات وملفات JSON التي رفعها المستخدم.
