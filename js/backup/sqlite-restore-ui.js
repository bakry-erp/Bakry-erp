/* HF9 — Verified, rollback-protected SQLite restore UI. */
(() => {
  'use strict';
  const DB_NAME = 'bakry_erp_clean_local_v1.sqlite';
  const MAX_BYTES = 160 * 1024 * 1024;
  const el = id => document.getElementById(id);
  const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  function toBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x8000)));
    }
    return btoa(binary);
  }
  function update(percent, message, state = 'busy') {
    const bar = el('hf9-sqlite-restore-progress');
    const fill = el('hf9-sqlite-restore-progress-fill');
    const text = el('hf9-sqlite-restore-status');
    if (bar) bar.hidden = state === 'idle';
    if (fill) fill.style.width = `${Math.max(0, Math.min(100, Number(percent) || 0))}%`;
    if (text) { text.textContent = message; text.dataset.state = state; }
  }
  async function restore() {
    const input = el('hf9-sqlite-restore-file');
    const file = input?.files?.[0];
    const button = el('hf9-sqlite-restore-button');
    if (!file) { update(0, 'اختر ملف نسخة SQLite أولاً.', 'warning'); return; }
    if (!/\.(sqlite|sqlite3|db)$/i.test(file.name)) { update(0, 'اختر ملفًا بامتداد .sqlite أو .sqlite3 أو .db.', 'error'); return; }
    if (file.size < 100 || file.size > MAX_BYTES) { update(0, 'حجم الملف غير صالح أو يتجاوز حد 160 ميجابايت في هذه العملية.', 'error'); return; }
    if (!window.BakrySQLiteBridge?.request) { update(0, 'محرك SQLite غير متاح حاليًا.', 'error'); return; }
    const accepted = await (window.BakryDialogs?.confirm?.(
      `سيتم استبدال بيانات التشغيل الحالية بمحتوى النسخة المحددة:\n${file.name}\n\nسيتم أولًا إنشاء نسخة أمان موثقة من قاعدة البيانات الحالية، ثم فحص النسخة والاستعادة على دفعات. هل تريد المتابعة؟`
    ) ?? Promise.resolve(window.confirm('هل تريد استعادة قاعدة SQLite المحددة؟ سيتم استبدال بيانات التشغيل الحالية بعد التحقق وإنشاء نسخة أمان.')));
    if (!accepted) return;

    button && (button.disabled = true);
    if (input) input.disabled = true;
    try {
      update(2, 'جارٍ قراءة ملف SQLite وحساب بصمة SHA-256…');
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (String.fromCharCode(...bytes.subarray(0, 15)) !== 'SQLite format 3' || bytes[15] !== 0) {
        throw new Error('الملف لا يحمل ترويسة SQLite صحيحة. لم يتم تغيير قاعدة البيانات.');
      }
      const digest = hex(await crypto.subtle.digest('SHA-256', buffer));
      await window.MotoDB.ensureReady();
      if (String(window.MotoDB.dbName || window.MotoDB.db?.name || DB_NAME) !== DB_NAME) {
        throw new Error('قاعدة البيانات المفتوحة ليست قاعدة الأعمال المحلية المعتمدة.');
      }
      update(6, 'إنشاء نسخة أمان موثقة من البيانات الحالية…');
      const safety = await window.BakrySQLiteBackupEngine.createVerifiedSnapshot({ databaseName: DB_NAME, automatic: false });
      if (safety?.saved !== true || !/^[a-f0-9]{64}$/i.test(String(safety?.sha256 || ''))) throw new Error('لم يتم تأكيد نسخة الأمان السابقة للاستعادة.');

      update(8, 'تم إنشاء نسخة الأمان. جارٍ انتظار قفل SQLite الحصري…');
      const runRestore = async () => {
        const bridge = window.BakrySQLiteBridge;
        const native = bridge.status?.().desktopNative === true;
        const payload = native
          ? { databaseName: DB_NAME, sourceFileName: file.name, bytesBase64: toBase64(buffer), sha256: digest }
          : { databaseName: DB_NAME, sourceFileName: file.name, bytes: buffer, sha256: digest };
        return bridge.request('database-restore-sqlite-batched', payload, 30 * 60 * 1000, progress => {
          const phase = progress.phase === 'validated' ? 'اجتاز الملف الفحص الأولي…'
            : progress.phase === 'safety-snapshot' ? 'إنشاء صورة التراجع الداخلية…'
            : progress.phase === 'rolling-back' ? 'حدث خطأ؛ جارٍ استعادة الحالة السابقة…'
            : 'استعادة صفحات SQLite على دفعات…';
          const percent = Math.max(8, Math.min(96, Number(progress.percent) || 8));
          const current = Number(progress.processedPages || 0);
          const total = Number(progress.totalPages || 0);
          update(percent, `${phase} ${current.toLocaleString('en-US')} / ${total.toLocaleString('en-US')} صفحة.`);
        });
      };
      let outcome;
      if (window.BakryBackupImportCoordinator?.withImportLock) {
        const locked = await window.BakryBackupImportCoordinator.withImportLock(runRestore, { timeoutMs: 30 * 60 * 1000, databaseName: DB_NAME });
        if (!locked?.acquired) throw new Error('تعذر الحصول على قفل SQLite الحصري؛ لم تبدأ الاستعادة.');
        outcome = locked.value;
      } else outcome = await runRestore();

      if (!outcome?.restored || outcome.integrityCheck !== 'ok' || Number(outcome.foreignKeyViolations || 0) !== 0) {
        throw new Error('لم يؤكد محرك SQLite نجاح الاستعادة وفحص العلاقات.');
      }
      const safetyLabel = safety.filename || safety.path || safety.directory || 'نسخة الأمان المحلية';
      update(100, `تمت الاستعادة بنجاح والتحقق من سلامة SQLite.\nملف المصدر: ${file.name}\nنسخة الأمان: ${safetyLabel}\nالطريقة: دفعات صفحات SQLite (${outcome.batchPages || 128} صفحة).`, 'success');
      input.value = '';
      await (window.BakryDialogs?.alert?.('تمت استعادة قاعدة SQLite بنجاح. سيتم إعادة تحميل البرنامج لقراءة البيانات المستعادة.') ?? Promise.resolve(window.alert('تمت الاستعادة والتحقق بنجاح. سيتم إعادة تحميل البرنامج.')));
      window.location.reload();
    } catch (error) {
      update(0, `فشلت الاستعادة: ${error?.message || error}\nلم نعرض نجاحًا غير مكتمل. احتفظ بنسخة الأمان ولا تحذفها.`, 'error');
    } finally {
      if (button) button.disabled = false;
      if (input) input.disabled = false;
    }
  }
  window.BakrySQLiteRestoreUI = Object.freeze({ restore, databaseName: DB_NAME, maxBytes: MAX_BYTES });
})();
