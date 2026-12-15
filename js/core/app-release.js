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
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R6.1', hotfixRevision: 7, notes: [
    "إصلاح تعديل ملف العميل والضامن بالكامل عبر SQLite مع الحفاظ على العقود والأقساط والإيصالات والهوية المرتبطة.",
    "إضافة إحصائيات العملاء والأقساط في لوحة التحكم مع احتساب العملاء المميزين وتوحيد منطق السداد الكامل.",
    "الحفاظ على التشغيل المحلي دون اتصال، ومنع الكتابة إلى أي محرك بديل، دون تغيير مخطط قاعدة البيانات أو بناء EXE."
  ] });
})();
