/* User-controlled JSON import into a new SQLite shadow file; never cuts over live data. */
(() => {
  'use strict';
  const DATABASE = 'bakry_erp_json_import_stage_v1.sqlite';
  const MAX_FILE_BYTES = 512 * 1024 * 1024;
  const inputId = 'sqlite-shadow-import-file';
  const statusId = 'sqlite-shadow-import-status';
  const setStatus = (message, type = 'info') => {
    const node = document.getElementById(statusId);
    if (node) { node.textContent = message; node.dataset.state = type; }
  };
  async function importSelected() {
    const input = document.getElementById(inputId);
    const file = input?.files?.[0];
    if (!file) { setStatus('اختر ملف JSON أولاً.', 'warning'); return; }
    if (file.size > MAX_FILE_BYTES) { setStatus('حجم الملف أكبر من 512 ميجابايت؛ لم نقرأه لتجنب استهلاك ذاكرة المتصفح.', 'error'); return; }
    let opened = false;
    try {
      setStatus('جارٍ قراءة ملف JSON والتحقق من سلامته...', 'busy');
      const document = JSON.parse(await file.text());
      const bridge = window.BakrySQLiteBridge;
      if (!bridge) throw new Error('محرك SQLite غير متاح في هذه النسخة.');
      setStatus('جارٍ فتح قاعدة SQLite الظلية المنفصلة داخل OPFS...', 'busy');
      await bridge.openDatabase(DATABASE);
      opened = true;
      setStatus('تم فتح القاعدة الظلية. جارٍ استيراد السجلات داخل معاملة ذرية...', 'busy');
      const result = await bridge.request('import-json-stage', { databaseName: DATABASE, document }, 600000);
      setStatus('جارٍ إنشاء نسخة SQLite ثنائية والتحقق منها...', 'busy');
      const backup = await window.BakrySQLiteBackupEngine.createVerifiedSnapshot({ databaseName: DATABASE, automatic: false });
      const summary = `نجح الاستيراد الظلي: ${result.totalImported.toLocaleString('en-US')} سجل. سلامة SQLite: ${result.sqliteIntegrityCheck}. مخالفات العلاقات: ${result.foreignKeyViolations}.\nملف القاعدة: ${DATABASE}\nالنسخة الاحتياطية: ${backup.filename} (${backup.location || backup.directory})\nلم يتم تغيير MotoDB أو IndexedDB، ولم تُفعّل الكتابة التشغيلية أو التحويل إلى SQLite.`;
      setStatus(summary, 'success');
      window.dispatchEvent(new CustomEvent('bakry:sqlite-shadow-import-complete', { detail: { result, backup } }));
    } catch (error) {
      setStatus(`فشل الاستيراد الظلي: ${error?.message || error}. لم يتم تحويل محرك التشغيل.`, 'error');
    } finally {
      if (opened) {
        try { await window.BakrySQLiteBridge.closeDatabase(DATABASE); } catch (_) {}
      }
      try { await window.BakrySQLiteBridge?.close?.(); } catch (_) {}
    }
  }
  window.BakrySQLiteShadowImport = Object.freeze({ importSelected, databaseName: DATABASE });
})();
