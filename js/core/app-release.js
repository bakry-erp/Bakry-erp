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
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R6.1', notes: [
    'صفحة مسح ضوئي مستقلة للقضايا بهوية معرض البكري مع معاينة وإدارة الصفحات.',
    'دعم WIA وADF وDuplex حسب إمكانيات تعريف السكانر، مع صور منفصلة أو PDF متعدد الصفحات.',
    'حفظ صفحات المسح مؤقتًا حتى حفظ القضية مع تذكر صيغة الحفظ المفضلة.',
    'الحفاظ على مجلد صور القضايا الحالي واختيار المسار دون تغيير.',
    'إخفاء أزرار الطباعة والإغلاق من النسخ المطبوعة مع بقائها داخل البرنامج.',
    'تحسين وضوح نصوص بطاقات التنبيهات الذكية والعمليات العاجلة.',
    'الحفاظ على SQLite المحلي وschemaVersion 8 وworkerProtocol 13 ومتطلبات Windows الحالية.'
  ] });
})();
