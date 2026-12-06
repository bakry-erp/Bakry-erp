# V9.3.86 — تفاصيل الملفات

## الملفات المستبدلة / المعدلة
- `sw.js`
- `owner.html`
- `sqlite-test.html`
- `index.html`
- `js/data/sqlite-db.dedicated-worker.js`
- `js/data/sqlite-stage5-shadow-verification.js`
- `js/data/sqlite-page-repository-bindings.js`
- `js/data/sqlite-page-integration-diagnostics.js`
- `js/data/sqlite-clean-engine.js`
- `js/data/sqlite-business-module-catalog.js`
- `js/data/sqlite-stage-b5-core-tests.js`
- `js/data/sqlite-repository-runtime.js`
- `js/data/sqlite-browser-vfs-adapter.js`
- `js/data/sqlite-stage-b52-stability-tests.js`
- `js/data/sqlite-runtime-bridge.js`
- `js/data/sqlite-diagnostics-page.js`
- `js/data/sqlite-storage-engine.js`
- `js/data/sqlite-stage5b-smart-shadow-verification.js`
- `js/data/sqlite-migration-planner.js`
- `js/data/sqlite-stage-b52-stability-probe.js`
- `js/data/sqlite-domain-schema-catalog.js`
- `js/data/sqlite-page-data-router.js`
- `js/data/sqlite-repository-contracts.js`
- `js/core/app-release.js`
- `independent-api-repository/tests/sqlite-typed-repository.test.js`
- `independent-api-repository/tests/sqlite-sale-cascade-relationship-fix.test.js`
- `independent-api-repository/tests/sqlite-stage-b5-core-tests.test.js`
- `independent-api-repository/tests/v9374-release-root-dom-regression.test.js`
- `independent-api-repository/tests/sqlite-clean-engine-foundation.test.js`
- `independent-api-repository/tests/sqlite-stage3g-desktop-3i.test.js`
- `independent-api-repository/tests/sqlite-stage4-migration-planner.test.js`
- `independent-api-repository/tests/sqlite-stage3f-cross-device-runtime.test.js`
- `independent-api-repository/tests/sqlite-stage-b52-stability-tests.test.js`
- `independent-api-repository/tests/v9373-auth-restore-fail-open.test.js`
- `independent-api-repository/tests/sqlite-page-integration-b4.test.js`
- `independent-api-repository/tests/sqlite-stage5b-worker-version-handshake.test.js`
- `independent-api-repository/tests/sqlite-runtime-bridge.test.js`
- `independent-api-repository/tests/v9372-release-centralization-and-stage5c-progress.test.js`
- `independent-api-repository/tests/sqlite-stage3g-multitab-local.test.js`
- `independent-api-repository/tests/sqlite-repository-core.test.js`
- `independent-api-repository/tests/sqlite-stage3d-diagnostics.test.js`

## الملفات الجديدة
- `Bakry_ERP_V9_3_86_PHASE_CONTINUATION_AND_ROADMAP_AR.md`
- `COMMIT_V9_3_86.txt`
- `README_APPLY_V9_3_86_AR.md`
- `release-notes/BAKRY_ERP_V9_3_86_PHASE_CONTINUATION_AND_ROADMAP_AR.md`
- `release-notes/BAKRY_ERP_V9_3_86_TEST_RESULTS.txt`
- `release-notes/COMMIT_V9_3_86.txt`
- `release-notes/BAKRY_ERP_V9_3_86_FILE_CHANGE_MANIFEST.json`
- `release-notes/BAKRY_ERP_V9_3_86_FILE_CHANGE_DETAILS_AR.md`
- `release-notes/README_APPLY_V9_3_86_AR.md`
- `release-notes/BAKRY_ERP_V9_3_86_B5_2_ORIGIN_LOCK_FIX_REPORT_AR.md`

## الملفات المحذوفة
- لا توجد ملفات محذوفة.

## سبب التعديلات
- إصلاح دورة حياة Web Locks داخل `js/data/sqlite-runtime-bridge.js`: حفظ وعد طلب القفل وانتظار انتهاء callback قبل إرجاع نتيجة التحرير.
- جعل `close()` غير متزامن، وإضافة حالة `originLockReleasePending` ونتيجة `originLockReleased`.
- تحديث Runner الخاص بـ B5.2 لاستخدام نتيجة الإغلاق المؤكدة قبل إعادة الحيازة وبعد انتهاء الاختبار.
- تحديث جميع مستهلكي Bridge التي تستدعي `close()` لتنتظر اكتمال تحرير القفل.
- تحديث رقم الإصدار المركزي ومراجع أصول SQLite والـWorker وصفحات HTML وService Worker Cache واختبارات الإصدار.
- إضافة تقارير الإصدار وخريطة الطريق وتعليمات التطبيق وملف نتائج الاختبارات.

رسالة Commit المقترحة: `Fix SQLite Origin lock release lifecycle`
