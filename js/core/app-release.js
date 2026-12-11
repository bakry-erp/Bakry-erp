/* Central release identity — V9.4.15 R5.9. */
(() => {
  'use strict';
  const RELEASE_VERSION = 'V9.4.15';
  const meta = document.querySelector('meta[name="bakry-app-version"]');
  if (meta) meta.content = RELEASE_VERSION.slice(1);
  const root = document.documentElement;
  if (root) root.dataset.releaseVersion = RELEASE_VERSION;
  document.querySelectorAll('.sidebar-build-version [data-app-release]').forEach(node => {
    node.textContent = RELEASE_VERSION;
    node.setAttribute('aria-label', `إصدار البرنامج ${RELEASE_VERSION}`);
  });
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R5.9', notes: [
    'إضافة سجل تغييرات JSONL آمن مع نقاط نسخ JSON كاملة دورية والإبقاء على نسخ SQLite.',
    'تحسين معاينة صور القضايا ومجلد الصور وإضافة دعم Windows WIA للمسح الضوئي.',
    'حذف الفواتير بصلاحية Admin ضمن معاملة SQLite ذرية مع تحديث البيانات المرتبطة، وتنظيف عرض سجل العمليات دون حذف السجلات.',
    'تحسين وضوح شارات الحالة والبطاقات، وتنسيق البحث وتسجيل البيع.',
    'تطوير شريط تبويبات Windows وإضافة ساعة محلية تفاعلية قابلة لضبط العرض.',
    'إضافة جرد مخزون بفترة زمنية محددة مع بيان حدود البيانات التاريخية المتاحة.',
    'الحفاظ على التشغيل المحلي دون اتصال، وعلى schemaVersion 8 وبناء EXE الحالي.'
  ] });
})();
