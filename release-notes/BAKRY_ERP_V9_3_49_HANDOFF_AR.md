# تقرير الاستكمال — Bakry ERP V9.3.49

## نقطة البداية

- الإصدار الأساسي: V9.3.48.
- الإصدار الناتج: V9.3.49.
- نطاق العمل: نموذج سجل رقم الصادر والبحث الخاص به فقط، بالإضافة إلى تحديث كاش الواجهة واختبارات التوافق.

## ما تم إنجازه

- إضافة حقل «رقم الرخصة» بعد «اسم التاجر» وقبل «رقم الشاسيه».
- إعادة ترتيب بقية الحقول وفق طلب المستخدم.
- دعم إدخال الحروف والأرقام والشرطة المائلة `/` في رقم الرخصة.
- جعل رقم الرخصة مطلوباً في الحفظ.
- إدراج رقم الرخصة في نتائج الجدول والبحث الفوري.
- إعادة بناء نافذة الإضافة/التعديل لتكون محدودة بعرض الشاشة وقابلة للتمرير دون قص الجوانب.
- استبدال × النصية بزر SVG دائري، وتوسيط الرسم داخله.
- الإبقاء على حجم الصفحة 40 سجلاً.

## اختبارات القبول اليدوية بعد النشر

1. افتح «رقم الصادر» على الكمبيوتر والهاتف.
2. اضغط «إضافة رقم صادر» وتأكد أن النافذة كاملة داخل الشاشة ولا تُقص من اليمين أو اليسار.
3. تحقق أن زر الإغلاق SVG في منتصف الدائرة، وأنه يغلق النافذة.
4. جرّب إدخال رقم رخصة مثل `أ/12345` أو `A/12345`.
5. جرّب إدخال رموز غير مسموح بها في رقم الرخصة وتأكد من ظهور رسالة التحقق.
6. أكمل الحقول واضغط حفظ، ثم ابحث برقم الرخصة نفسه وتأكد من ظهور السجل.
7. عدّل السجل وتأكد أن رقم الرخصة يظهر في النموذج والجدول.
8. جرّب سجلاً قديماً لا يحتوي على `licenseNumber`؛ يجب أن يظهر مكان الرقم «—»، ويُطلب إدخال الرقم عند حفظ التعديل.
9. اختبر أول وآخر صفحة في ترقيم 40 سجلاً.

## النشر والكاش

- ارفع محتويات ZIP كاملة إلى GitHub Pages.
- Service Worker أصبح `bakry-erp-local-v73` ويخزن ملف CSS الجديد والوحدة المحدّثة.
- أغلق التبويبات القديمة وافتح التطبيق مجدداً بعد النشر لتفعيل الكاش الجديد.
- لا تمسح IndexedDB أو بيانات الموقع.
- لا توجد أوامر SQL أو تغييرات Neon/Cloudflare مطلوبة.

## قائمة الملفات

### الملفات المستبدلة (21)

**ملفات التشغيل:**
- `index.html` — تحديث حقول النموذج والجدول والبحث، وتحسين بنية النافذة وإضافة ملف CSS الجديد.
- `js/modules/outgoing-register.js` — إضافة خاصية رقم الرخصة، والتحقق منها، والبحث والعرض والتعديل والحفظ.
- `sw.js` — رفع كاش Service Worker إلى V73 وإضافة مراجع الأصول الجديدة.

**ملفات الاختبارات (18):**
- `independent-api-repository/tests/login-ui-regression.test.js`
- `independent-api-repository/tests/v9348-page-container-regression.test.js`
- `independent-api-repository/tests/v9340-tenant-login-diagnostic-stage.test.js`
- `independent-api-repository/tests/platform-isolation-v939.test.js`
- `independent-api-repository/tests/v9325-primary-cloudonly-device-model.test.js`
- `independent-api-repository/tests/owner-login-release.test.js`
- `independent-api-repository/tests/v9327-outbox-ownership.test.js`
- `independent-api-repository/tests/v9347-operations-performance.test.js`
- `independent-api-repository/tests/v9330-shared-session-idle.test.js`
- `independent-api-repository/tests/cloud-restore-regression.test.js`
- `independent-api-repository/tests/v9318-tenant-hard-delete-cloud-login-recovery.test.js`
- `independent-api-repository/tests/v9333_import_batch_and_deadline.test.js`
- `independent-api-repository/tests/v9335-cloud-connection-regression.test.js`
- `independent-api-repository/tests/v9332-secondary-realtime-conflict-isolation.test.js`
- `independent-api-repository/tests/bakry-v936-regression.test.js`
- `independent-api-repository/tests/v9324-multitab-import-sync-coordination.test.js`
- `independent-api-repository/tests/v9345-local-audit-storage.test.js`
- `independent-api-repository/tests/cloud-login-stability.test.js`

تم تحديث توقعات إصدار الكاش في الاختبارات السابقة إلى V73، وتوسيع اختبار سجل الصادر ليتحقق من البحث برقم الرخصة.

### الملفات الجديدة (8)

- `css/outgoing-register.css` — تنسيق النافذة المنبثقة ورأسها وزر SVG والتمرير والاستجابة للشاشات الصغيرة.
- `independent-api-repository/tests/v9349-outgoing-license-modal.test.js` — اختبارات رقم الرخصة والنافذة والبحث والكاش.
- `README_APPLY_V9_3_49_AR.md` — تعليمات التطبيق.
- `release-notes/BAKRY_ERP_V9_3_49_FIX_REPORT_AR.md` — تقرير الإصلاح.
- `release-notes/BAKRY_ERP_V9_3_49_HANDOFF_AR.md` — تقرير الاستكمال.
- `release-notes/BAKRY_ERP_V9_3_49_TEST_RESULTS.txt` — نتائج الاختبارات.
- `release-notes/BAKRY_ERP_V9_3_49_FILE_MANIFEST.json` — سجل الملفات والبصمات.
- `release-notes/COMMIT_V9_3_49.txt` — رسالة Commit.

### الملفات المحذوفة

لا توجد ملفات محذوفة.

## رسالة Commit المقترحة

`Improve outgoing register form and license search`

لم يتم تنفيذ Commit أو Push أو نشر GitHub Pages حتى إعداد هذا التقرير.
