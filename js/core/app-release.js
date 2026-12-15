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
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R6.1', hotfixRevision: 4, notes: [
    "تحسين ألوان صفحة الماسح الضوئي في الثيمين الداكن والأزرق فقط، مع إبقاء الثيم الأبيض دون تغيير.",
    "إضافة مؤشر حالة وتقدم للمسح الضوئي: نبض أصفر أثناء التشغيل وأخضر عند الاكتمال، مع إظهار أعداد الصفحات والملفات الفعلية بعد التجهيز والحفظ.",
    "إضافة معاينة موسعة للصفحات الممسوحة عند الضغط على الصورة المصغرة، مع التكبير والتصغير والتنقل بلوحة المفاتيح وعجلة الماوس.",
    "تطوير نافذة معلومات الإصدار لدعم التمرير بعجلة الماوس مع تثبيت العنوان وزر الإغلاق.",
    "عرض ملاحظات Hotfix الحالي فقط في نافذة الإصدار، مع حفظ الملاحظات السابقة في سجل تاريخي منفصل."
  ] });
})();
