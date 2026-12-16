# قائمة تغييرات الملفات — HF13

## ملفات معدلة (20)

### ملفات التطبيق والإصدار (12)
| الملف | سبب التعديل |
|---|---|
| `index.html` | إضافة preload لخطوط Cairo المحلية، وربط ملف CSS الجديد، وتحديث مراجع ملفات HF13 المعدلة لمنع تقديم نسخ مخزنة قديمة. |
| `css/cairo.css` | تصحيح تعريفات Cairo WOFF2 وأوزان 400/600/700/800 وإعداد fallback ومنع توليد وزن اصطناعي. |
| `css/hf9-features.css` | توحيد عائلة الخطوط في صفحات الثيم الأبيض والأسود والأزرق/الذهبي دون تغيير ألوان الثيم. |
| `js/core/app-release.js` | تسجيل HF13 داخليًا مع الحفاظ على الإصدار العام V9.4.17 R6.1 وملاحظات الإصلاح. |
| `js/modules/duplicate-checker.js` | إرجاع التاريخ الكامل للمشتري والضامن أثناء التعديل، وفصل التاريخ عن قواعد تعارض الهوية. |
| `js/modules/customers.js` | إظهار تاريخ العميل الجاري تعديله، والتحقق بشكل مستقل من وجود عميل آخر يحمل الرقم القومي نفسه. |
| `js/modules/guarantors.js` | إظهار تاريخ الضامن وعدم إخفائه عند التعديل، مع الإبقاء على فحص تعارض الهوية عند تغيير الرقم. |
| `js/modules/hf9-features.js` | ربط العقود بالعميل المختار فقط، وتمييز العقود المستحقة والمسددّة وحالات السداد غير المكتملة. |
| `js/modules/hf9-followup-ux.js` | بناء بحث مباشر واقتراحات قابلة للنقر واختيار آلي ودعم لوحة المفاتيح دون ترقيم صفحات. |
| `release.json` | تحديث رقم HF الداخلي ومجموعة الموارد وذاكرة التخزين المؤقت وملاحظات HF13 وبصمات الموارد. |
| `docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md` | إضافة سجل HF13 إلى الفهرس التاريخي مع رابط صحيح لتقرير الإصدار. |
| `frontend_bundle.zip` | إعادة بناء حزمة الواجهة غير المتصلة لتضمين موارد HF13. |

### اختبارات موجودة تم تحديثها (8)
| الملف | سبب التحديث |
|---|---|
| `independent-api-repository/tests/v9417-r61-hf10-followup.test.js` | تحديث توقعات البحث المباشر في وعود السداد. |
| `independent-api-repository/tests/v9417-r61-hf11-credit-promise.test.js` | تحديث اختبار نمط البحث للعملاء المستحقين والمسددين. |
| `independent-api-repository/tests/v9417-r61-hf12-stabilization-speed.test.js` | مواءمة التحقق من رقم HF الداخلي مع HF13. |
| `independent-api-repository/tests/v9417-r61-hf4-scanner-release-ui.test.js` | تحديث توقعات بيانات الإصدار وذاكرة التخزين المؤقت. |
| `independent-api-repository/tests/v9417-r61-hf6-cumulative-invoice-footer.test.js` | تحديث توقعات بيانات الإصدار التراكمية. |
| `independent-api-repository/tests/v9417-r61-hf7-customer-installment-status.test.js` | تعديل توقعات تاريخ العميل أثناء تعديل سجله. |
| `independent-api-repository/tests/v9417-r61-hf9-feature-pages.test.js` | تحديث توقعات عائلة الخط الموحدة بين الثيمات. |
| `independent-api-repository/tests/v9417-r61-hotfix-four-updates.test.js` | تحديث توقع رقم HF الداخلي. |

## ملفات جديدة (7)
| الملف | سبب الإضافة |
|---|---|
| `css/hf13-refinements.css` | تنسيقات مستقلة لبحث واختيار العميل وتوحيد عرض الخطوط. |
| `independent-api-repository/tests/v9417-r61-hf13-three-fixes.test.js` | ستة اختبارات مركزة للتعديلات الثلاثة. |
| `docs/releases/V9.4.17_R6.1_HF13/IMPLEMENTATION_REPORT_AR.md` | تقرير التنفيذ. |
| `docs/releases/V9.4.17_R6.1_HF13/TEST_RESULTS_AR.md` | تقرير نتائج الاختبارات وحدود التحقق. |
| `docs/releases/V9.4.17_R6.1_HF13/FILE_CHANGE_LIST_AR.md` | قائمة الملفات المعدلة والجديدة والمحذوفة. |
| `docs/releases/V9.4.17_R6.1_HF13/FILE_CHANGE_MANIFEST.json` | سجل تغييرات آلي يتضمن البصمات الرقمية للملفات. |
| `docs/releases/V9.4.17_R6.1_HF13/COMMIT_MESSAGE.txt` | رسالة Commit المقترحة للتحديث. |

## ملفات محذوفة
**لا يوجد.** لم يُحذف أي ملف من المشروع.

## الأرقام
- ملفات معدلة: **20**.
- ملفات جديدة: **7**.
- ملفات محذوفة: **0**.
