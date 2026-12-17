/* Bakry ERP clean SQLite foundation — opt-in diagnostic only; live app stays on IndexedDB. */
(() => {
  'use strict';
  const DATABASE_NAME = 'bakry_erp_clean_local_v1.sqlite';
  const runButton = document.getElementById('sqlite-clean-init');
  const status = document.getElementById('sqlite-clean-status');
  const output = document.getElementById('sqlite-clean-output');
  let running = false;

  function setStatus(message) { if (status) status.textContent = message; }
  function render(payload) {
    if (output) output.textContent = JSON.stringify(payload, null, 2);
  }
  async function initialize() {
    if (running || !runButton) return;
    running = true; runButton.disabled = true;
    setStatus('جارٍ تهيئة قاعدة SQLite المحلية النظيفة وفحصها...');
    let opened = false;
    let connected = false;
    try {
      const bridge = window.BakrySQLiteBridge;
      if (!bridge) throw new Error('جسر SQLite غير محمّل.');
      await bridge.connect(); connected = true;
      const connection = bridge.status();
      if (!connection.originLockHeld || connection.workerType !== 'DedicatedWorker' || connection.liveWritesEnabled !== false) {
        throw new Error('لم يتم تأكيد Dedicated Worker وقفل Web Locks أو وضع منع الكتابة الحية.');
      }
      const openResult = await bridge.openCleanDatabase(); opened = true;
      const inspection = await bridge.inspectCleanDatabase();
      const result = {
        release: window.BakryAppRelease?.version || null,
        databaseName: DATABASE_NAME,
        workerType: connection.workerType,
        webLockHeld: connection.originLockHeld,
        opfsDatabaseOpened: openResult.opened === true,
        sqliteVersion: openResult.sqliteVersion || null,
        schemaVersion: openResult.schemaVersion || inspection.schemaVersion,
        integrityCheck: inspection.integrityCheck,
        integrityPassed: inspection.integrityPassed === true,
        operationalRows: inspection.totalOperationalRows,
        clean: inspection.clean === true,
        sourceDatabaseCopied: false,
        indexedDbTouched: false,
        liveWritesEnabled: false,
        status: inspection.clean && inspection.integrityPassed ? 'clean-foundation-ready' : 'review-existing-file'
      };
      render(result);
      if (result.status === 'clean-foundation-ready') {
        setStatus('نجح إنشاء/فتح قاعدة SQLite المستقلة النظيفة وفحص سلامتها. لا توجد سجلات تشغيلية، ولم يتم ترحيل أو لمس IndexedDB.');
      } else {
        setStatus('تم فتح القاعدة دون حذف أي شيء، لكن وُجدت سجلات أو لم ينجح فحص السلامة. لم ننظفها تلقائيًا.');
      }
    } catch (error) {
      render({ status: 'blocked', databaseName: DATABASE_NAME, error: error?.message || String(error), indexedDbTouched: false, liveWritesEnabled: false });
      setStatus(`لم تكتمل تهيئة SQLite النظيفة: ${error?.message || error}. سيظل محرك البرنامج الحالي دون تغيير.`);
    } finally {
      if (opened) { try { await window.BakrySQLiteBridge.closeCleanDatabase(); } catch (_) {} }
      if (connected) { try { await window.BakrySQLiteBridge.close(); } catch (_) {} }
      runButton.disabled = false; running = false;
    }
  }
  runButton?.addEventListener('click', initialize);
  window.BakrySQLiteCleanEngine = Object.freeze({ databaseName: DATABASE_NAME, initialize });
})();
