/* Stage B4 read-only page binding verification UI. */
(() => {
  'use strict';
  const button = document.getElementById('sqlite-page-bindings-run');
  const status = document.getElementById('sqlite-page-bindings-status');
  const output = document.getElementById('sqlite-page-bindings-output');
  if (!button || !output) return;

  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    if (status) status.textContent = 'جارٍ فحص تسجيل الصفحات والمخازن في SQLite بوضع القراءة فقط...';
    try {
      const bindings = window.BakrySQLitePageBindings;
      if (!bindings) throw new Error('ملف ربط صفحات SQLite غير محمّل. حدّث ملفات الإصدار V9.3.84.');
      const report = await bindings.verifyDatabaseBindings();
      output.textContent = JSON.stringify(report, null, 2);
      if (status) status.textContent = report.status === 'page-bindings-ready-readonly'
        ? 'نجح فحص ربط الأنظمة والصفحات والمخازن. تمت القراءة بالعد فقط، دون قراءة أجسام السجلات أو تنفيذ أي كتابة.'
        : 'اكتمل الفحص مع وجود عناصر تحتاج مراجعة. أرسل التقرير كما هو.';
    } catch (error) {
      const report = {
        release: window.BakryAppRelease?.version || 'V9.3.84',
        stage: 'B4-page-repository-bindings',
        status: 'blocked',
        error: error?.message || String(error),
        indexedDbTouched: false,
        liveWritesEnabled: false
      };
      output.textContent = JSON.stringify(report, null, 2);
      if (status) status.textContent = 'تعذر إكمال فحص ربط صفحات SQLite. أرسل التقرير للمراجعة.';
    } finally {
      button.disabled = false;
    }
  });
})();
