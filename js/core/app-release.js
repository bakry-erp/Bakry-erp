/* Central release identity — V9.4.16 R6.0. */
(() => {
  'use strict';
  const RELEASE_VERSION = 'V9.4.16';
  const meta = document.querySelector('meta[name="bakry-app-version"]');
  if (meta) meta.content = RELEASE_VERSION.slice(1);
  const root = document.documentElement;
  if (root) root.dataset.releaseVersion = RELEASE_VERSION;
  document.querySelectorAll('.sidebar-build-version [data-app-release]').forEach(node => {
    node.textContent = RELEASE_VERSION;
    node.setAttribute('aria-label', `إصدار البرنامج ${RELEASE_VERSION}`);
  });
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R6.0', notes: [
    'إلغاء تحصيل القسط بكلمة مرور المدير مع الاحتفاظ بالإيصال الأصلي وتسجيل حركة خزينة عكسية ذرية.',
    'توحيد مفاتيح الشاسيه والموتور والأسماء البديلة لتحديث بيانات الوحدة دون تعارض SQLite.',
    'إضافة صفحة مستقلة للعقود مكتملة السداد ببحث داخلي وتصدير Excel وWord وPDF.',
    'دعم تصدير ملفات كبيرة بحفظ Windows على دفعات والتحقق من اكتمال الملف قبل نشره.',
    'تضمين الواجهة المحلية داخل frontend_bundle.zip بدل مجلد app مكشوف مع الحفاظ على موارد SQLite.',
    'الحفاظ على التشغيل المحلي دون اتصال، وعلى schemaVersion 8 وبناء ومتطلبات Windows الحالية.'
  ] });
})();
