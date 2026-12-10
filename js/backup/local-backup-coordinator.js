/* Hourly and change-triggered local-only JSON backups. Never runs in a cloud tenant partition. */
(() => {
  'use strict';
  let timer = null;
  let running = false;
  let dirtyWhileRunning = false;
  let firstPendingAt = 0;
  let lastReason = 'data-change';
  const AUTO_INTERVAL_MS = 60 * 60 * 1000;
  let intervalStarted = false;

  function isStandaloneLocalWorkspace() {
    if (window.CloudSync?.isActive?.()) return false;
    if (window.BakryTenantStorage?.isTenantPartition?.()) return false;
    const dbName = String(window.MotoDB?.dbName || window.MotoDB?.db?.name || '');
    return !/_tenant_[0-9a-f]{32}$/i.test(dbName);
  }

  function importIsRunning() {
    if (window.App?.Settings?._jsonImportActive) return true;
    try {
      const guard = JSON.parse(localStorage.getItem('bakry_import_guard_v1') || 'null');
      const dbName = String(window.MotoDB?.dbName || window.MotoDB?.db?.name || '');
      return Boolean(guard && Number(guard.expiresAt) > Date.now() && (!guard.databaseName || guard.databaseName === dbName));
    } catch (_) { return false; }
  }

  function schedule(reason = 'data-change', delay = 4500) {
    if (!isStandaloneLocalWorkspace()) return false;
    lastReason = String(reason || 'data-change');
    const now = Date.now();
    if (!firstPendingAt) firstPendingAt = now;
    if (running) { dirtyWhileRunning = true; return true; }
    clearTimeout(timer);
    const maxWait = 30000;
    const wait = Math.max(250, Math.min(Number(delay) || 4500, maxWait - (now - firstPendingAt)));
    const runLater = () => {
      const work = () => run().catch(error => console.error('Bakry automatic local backup failed:', error));
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(work, { timeout: 12000 });
      else setTimeout(work, 900);
    };
    timer = setTimeout(runLater, wait);
    return true;
  }

  async function run() {
    if (running) { dirtyWhileRunning = true; return; }
    if (!isStandaloneLocalWorkspace()) { firstPendingAt = 0; return; }
    if (importIsRunning()) { timer = setTimeout(() => run().catch(console.error), 4000); return; }
    const settings = window.App?.Settings;
    if (window.App?.isDemoMode) { firstPendingAt = 0; return; }
    let enabled = settings?._storageSettings?.backup?.backup_local_enable !== false;
    if (!settings?._storageSettings) {
      try { const saved = JSON.parse(localStorage.getItem('bakry_storage_settings') || 'null'); if (saved?.backup?.backup_local_enable === false) enabled = false; } catch (_) {}
    }
    const desktopNative = window.BakryDesktopRuntime?.isDesktop === true;
    if (!enabled || (!desktopNative && typeof settings?.createLocalBackupSnapshot !== 'function')) { firstPendingAt = 0; return; }
    running = true;
    dirtyWhileRunning = false;
    try {
      if (window.BakryDesktopRuntime?.isDesktop === true) {
        // The native EXE already owns SQLite. Save one verified binary snapshot
        // and mirror it to the remembered Windows folder; do not build a second
        // full JSON/OPFS snapshot in WebView after every business mutation.
        const databaseName = String(window.MotoDB?.dbName || 'bakry_erp_clean_local_v1.sqlite');
        const backup = await window.BakrySQLiteBackupEngine?.createVerifiedSnapshot?.({ databaseName, automatic: true });
        if (!backup?.saved || backup.format !== 'sqlite') throw new Error('تعذر إنشاء نسخة SQLite تلقائية سليمة على Windows.');
        // The native write notification also schedules a fallback snapshot. This
        // coordinator has just completed the verified snapshot, so cancel that
        // pending duplicate and keep one backup per coalesced change batch.
        window.BakrySQLiteBackupEngine?.cancelScheduled?.();
        window.dispatchEvent(new CustomEvent('bakry:desktop-backup-saved', { detail: { filename: backup.filename, path: backup.path, externalMirror: backup.externalMirror || null } }));
      } else {
        await settings.createLocalBackupSnapshot(true, { automatic: true, reason: lastReason });
      }
    } catch (error) {
      console.error('Bakry automatic local backup failed:', error);
    } finally {
      running = false;
      if (dirtyWhileRunning) {
        dirtyWhileRunning = false;
        firstPendingAt = Date.now();
        schedule('change-during-backup', 1800);
      } else {
        firstPendingAt = 0;
      }
    }
  }

  async function writePrivateBackup(blob, filename) {
    if (!navigator.storage?.getDirectory) return { saved: false, reason: 'opfs-unavailable' };
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('Bakry ERP - النسخ التلقائية', { create: true });
    const fileHandle = await folder.getFileHandle(filename, { create: true });
    try {
      const writable = await fileHandle.createWritable({ keepExistingData: false });
      await writable.write(blob);
      await writable.close();
      const savedFile = await fileHandle.getFile();
      const savedText = await savedFile.text();
      const expectedText = await blob.text();
      if (savedText !== expectedText) throw new Error('فشل التحقق من النسخة داخل التخزين الخاص.');
      let removed = 0;
      let cleanupWarning = '';
      // Once verified, the new file is the good copy. Cleanup errors are reported
      // but must not cause the verified backup to be removed.
      try {
        const candidates = [];
        for await (const [name, entry] of folder.entries()) {
          if (entry.kind === 'file' && (name.startsWith('Bakry_ERP_Auto_') || name.startsWith('Bakry_ERP_Manual_'))) candidates.push(name);
        }
        candidates.sort().reverse();
        for (const oldName of candidates.slice(5)) {
          if (oldName === filename) continue;
          await folder.removeEntry(oldName);
          removed += 1;
        }
      } catch (cleanupError) {
        cleanupWarning = String(cleanupError?.message || cleanupError);
      }
      return { saved: true, location: 'opfs', removed, cleanup_warning: cleanupWarning };
    } catch (error) {
      // Only a failed write/read-back verification may remove the candidate.
      try { await folder.removeEntry(filename); } catch (_) {}
      throw error;
    }
  }

  function startHourlySchedule() {
    if (intervalStarted) return true;
    intervalStarted = true;
    let started = false;
    let hourlyTimer = null;
    // DOMContentLoaded can occur before SQLite owns OPFS. Wait for the app boot
    // signal or the first committed local DB change, then start exactly once.
    const startWhenReady = () => {
      if (started || !isStandaloneLocalWorkspace() || !window.MotoDB?.dbName) return false;
      started = true;
      schedule('hourly-safety-backup', 1500);
      hourlyTimer = setInterval(() => schedule('hourly-safety-backup', 1500), AUTO_INTERVAL_MS);
      window.removeEventListener('bakry:app-booted', startWhenReady);
      return true;
    };
    const onDatabaseChange = event => {
      startWhenReady();
      if (!started) return;
      const stores = Array.isArray(event?.detail?.stores) ? event.detail.stores : [];
      const businessStores = stores.filter(name => !['meta', 'backup_snapshots', 'cloud_outbox'].includes(String(name)));
      if (businessStores.length) schedule('sqlite-data-change', 4500);
    };
    window.addEventListener('bakry:app-booted', startWhenReady);
    window.addEventListener('bakry:sqlite-change', onDatabaseChange);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startWhenReady, {once:true});
    else setTimeout(startWhenReady, 0);
    // In case boot completes before this module subscribes, check once more
    // without polling or introducing work into the app's critical startup path.
    setTimeout(startWhenReady, 3000);
    return true;
  }
  window.BakryLocalBackupCoordinator = Object.freeze({
    schedule, run, writePrivateBackup, isStandaloneLocalWorkspace, startHourlySchedule,
    autoIntervalMs: AUTO_INTERVAL_MS
  });
  startHourlySchedule();
})();
