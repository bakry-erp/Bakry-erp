/* Central release identity — V9.4.13 R5.7. */
(() => {
  'use strict';
  const RELEASE_VERSION = 'V9.4.13';
  const meta = document.querySelector('meta[name="bakry-app-version"]');
  if (meta) meta.content = RELEASE_VERSION.slice(1);
  const root = document.documentElement;
  if (root) root.dataset.releaseVersion = RELEASE_VERSION;
  document.querySelectorAll('.sidebar-build-version [data-app-release]').forEach(node => {
    node.textContent = RELEASE_VERSION;
    node.setAttribute('aria-label', `إصدار البرنامج ${RELEASE_VERSION}`);
  });
  window.BakryAppRelease = Object.freeze({ version: RELEASE_VERSION, build: 'R5.7', notes: [
    'حفظ مسار النسخ الاحتياطي الخارجي في إعدادات Windows واستعادة المسار تلقائيًا بعد إعادة تشغيل البرنامج.',
    'إصلاح حذف الفاتورة بترتيب السجلات التابعة أولًا مع الحفاظ على العميل والضامنين المرتبطين بمعاملات أخرى.',
    'تحسين التخزين المؤقت لبيانات المبيعات والأقساط والتقارير والبحث لتقليل القراءة المتكررة من SQLite.',
    'تحسين عمل اختصارات F11 وCtrl+P وجسر خدمات Windows للملفات والصور والنسخ الاحتياطية.',
    'إضافة مسح إداري آمن لسجل العمليات فقط، وضبط نافذة إدخال القضايا للشاشات المختلفة.',
    'تحويل نافذة الإصدار في نسخة EXE إلى معلومات إصدار وسجل تغييرات محلي دون فحص GitHub أو تحديث تلقائي.',
    'HF1: إصلاح قناة اتصال خدمات Windows الأصلية عبر API محلي موثّق، دون الاعتماد على حقن JavaScript داخل WebView2.'
  ] });
})();
