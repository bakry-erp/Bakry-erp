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
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R6.1', hotfixRevision: 8, notes: [
    "مزامنة displayName وname عند تعديل العميل لإزالة التعارض مع الاسم البديل في SQLite.",
    "إضافة إحصائية العملاء الذين اشتروا نقدًا فقط وربطها بفلتر مطابق في إدارة العملاء.",
    "توحيد تصنيفات العملاء: متبقي، مكتمل، كاش فقط، وغير مصنف مع تشخيص أسباب الفروقات.",
    "تحسين تخطيط بطاقات العملاء الأربع وأحجام النصوص وألوان الثيمات الأبيض والأسود والأزرق.",
    "الحفاظ على التشغيل المحلي دون اتصال ودون تغيير مخطط SQLite أو محركها أو بناء EXE ومتطلبات Windows."
  ] });
})();
