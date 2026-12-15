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
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R6.1', hotfixRevision: 6, notes: [
    "استكمال تهيئة الجزء السفلي من الفاتورة التفصيلية ليتوافق مع الثيمين الأسود والأزرق، مع الحفاظ على الثيم الأبيض والطباعة الورقية.",
    "تثبيت سجل HF2 إلى HF5 التاريخي والحفاظ على إصلاحات الأقساط والفروع والمبيعات والماسح الضوئي ومعاينة القضايا.",
    "تحديث موارد وكاش HF6 دون تغيير رقم الإصدار الأساسي أو مخطط SQLite أو بروتوكول العامل المحلي."
  ] });
})();
