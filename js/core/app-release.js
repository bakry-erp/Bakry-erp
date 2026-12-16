/* Central release identity — V9.4.17 R6.1. */
(() => {
  'use strict';
  const RELEASE_VERSION = 'V9.4.17';
  const meta = document.querySelector('meta[name="bakry-app-version"]');
  if (meta) meta.content = RELEASE_VERSION.slice(1);
  const root = document.documentElement;
  if (root) root.dataset.releaseVersion = RELEASE_VERSION;
  document.querySelectorAll('.sidebar-build-version [data-app-release]').forEach(node => {
    node.textContent = RELEASE_VERSION;
    node.setAttribute('aria-label', `إصدار البرنامج ${RELEASE_VERSION}`);
  });
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R6.1', hotfixRevision: 9, notes: [
    "استعادة نسخ SQLite موثقة على دفعات مع نسخة أمان وفحص سلامة وتراجع عند الفشل.",
    "توسيع صفحة الإعدادات لتستخدم عرض الصفحة بالكامل مع الحفاظ على وظائفها.",
    "فتح قوائم العملاء غير المصنفين من إحصائيات لوحة التحكم مع أسباب التصنيف والتعديل والحذف الآمن.",
    "إضافة صفحة مشتريات مرتبطة بالموردين والمخزون ومستحقات الموردين والخزينة والطباعة.",
    "إضافة الملف الائتماني للعميل وبطاقة تقييم استرشادي أثناء البيع وإدخال بيانات الضامن.",
    "إضافة سجل وعود السداد والتنبيه بالمواعيد، وتحليلًا استرشاديًا لمخاطر الضامنين.",
    "تنسيق تنبيهات المعاملات السابقة للضامنين وتحسين هوية الثيمات للصفحات الجديدة.",
    "الإبقاء على إصدار V9.4.17 R6.1 ومخطط SQLite الحالي وبناء EXE ومتطلبات Windows كما هي."
  ] });
})();
