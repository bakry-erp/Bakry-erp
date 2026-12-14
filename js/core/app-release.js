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
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R6.1', hotfixRevision: 2, notes: [
    'صفحة مسح ضوئي مستقلة للقضايا بهوية معرض البكري مع معاينة وإدارة الصفحات.',
    'دعم WIA وADF وDuplex حسب إمكانيات تعريف السكانر، مع صور منفصلة أو PDF متعدد الصفحات.',
    'حفظ صفحات المسح مؤقتًا حتى حفظ القضية مع تذكر صيغة الحفظ المفضلة.',
    'الحفاظ على مجلد صور القضايا الحالي واختيار المسار دون تغيير.',
    'إخفاء أزرار الطباعة والإغلاق من النسخ المطبوعة مع بقائها داخل البرنامج.',
    'تحسين وضوح نصوص بطاقات التنبيهات الذكية والعمليات العاجلة.',
    'إصلاح إعادة جدولة الأقساط داخل معاملة SQLite محمية دون السماح بالحذف العام للسجلات المالية.',
    'تسجيل اسم العميل في سجلات تحصيل الأقساط الجديدة اعتمادًا على سجل العميل المرتبط، مع ترك التاريخ القديم كما هو.',
    'تحسين تنسيق الفواتير وخانات البحث في الثيمين الداكن والأزرق فقط دون تغيير الثيم الأبيض.',
    'إصلاح تعديل العقود والأقساط بمعاملة SQLite ذرية مع الحفاظ على الأقساط والإيصالات المحصلة.',
    'تسجيل تسوية فرق المقدم كحركة خزينة مستقلة عند اعتماد التعديل، دون إعادة كتابة إيصالات المقدم القديمة.',
    'إظهار اسم العميل في سجلات تحصيل الأقساط الجديدة فقط مع ترك السجلات القديمة دون تغيير.',
    'تقليل وقت فتح إدارة المبيعات بتحميل بياناتها الرئيسية فقط وإعادة استخدام كاش SQLite عند صلاحيته وتخفيف إعادة بناء القوائم.',
    'الحفاظ على SQLite المحلي وschemaVersion 8 وworkerProtocol 13 ومتطلبات Windows الحالية.'
  ] });
})();
