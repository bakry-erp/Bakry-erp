/* SQLite binary backup snapshots. OPFS is the persistent automatic primary; a chosen folder is an optional mirror. */
(() => {
  'use strict';
  const INTERNAL_DIR = 'bakry-erp-sqlite-backups';
  const KEEP_INTERNAL = 5;

  const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  async function digest(blob) {
    if (!crypto?.subtle) throw new Error('SHA-256 غير متاح للتحقق من نسخة SQLite.');
    return hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  }
  function stamp(date = new Date()) {
    const p = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}${p(date.getMonth()+1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  }
  async function writeInternal(blob, filename, checksum) {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle(INTERNAL_DIR, { create: true });
    let created = false;
    try {
      const file = await directory.getFileHandle(filename, { create: true });
      created = true;
      const writable = await file.createWritable({ keepExistingData: false });
      try { await writable.write(blob); await writable.close(); }
      catch (error) { try { await writable.abort?.(); } catch (_) {} throw error; }
      const readback = await file.getFile();
      if (readback.size !== blob.size || await digest(readback) !== checksum) throw new Error('فشل التحقق من نسخة SQLite داخل OPFS.');
    } catch (error) {
      if (created) { try { await directory.removeEntry(filename); } catch (_) {} }
      throw error;
    }
    // Prune only after successful read-back verification. Keep several verified snapshots.
    const names = [];
    for await (const [name, handle] of directory.entries()) {
      if (handle.kind === 'file' && name.startsWith('Bakry_ERP_SQLite_Auto_') && name !== filename) names.push(name);
    }
    names.sort().reverse();
    for (const name of names.slice(Math.max(0, KEEP_INTERNAL - 1))) {
      try { await directory.removeEntry(name); } catch (_) {}
    }
    return { location: 'OPFS', directory: INTERNAL_DIR, filename, bytes: blob.size, sha256: checksum };
  }

  async function createVerifiedSnapshot({ databaseName, automatic = false, createdAt = new Date() } = {}) {
    if (!databaseName) throw new TypeError('اسم قاعدة SQLite مطلوب لإنشاء النسخة.');
    const bridge = window.BakrySQLiteBridge;
    if (!bridge?.request) throw new Error('جسر SQLite غير محمل.');
    if (bridge.status?.().desktopNative === true && typeof bridge.saveBackup === 'function') {
      const native = await bridge.saveBackup({ automatic });
      if (native?.saved !== true || native?.verified !== true) throw new Error('لم يكتمل حفظ النسخة الاحتياطية الأصلية والتحقق منها.');
      let externalMirror = null;
      if (native.path && window.BakryDesktopBridge?.mirrorBackupFile) {
        try { externalMirror = await window.BakryDesktopBridge.mirrorBackupFile(native.path, native.filename); }
        catch (error) { externalMirror = { saved: false, reason: String(error?.message || error) }; }
      }
      return { ...native, automatic, location: 'Windows Local AppData', sha256: native.sha256, format: 'sqlite', externalMirror }; 
    }
    const bytes = await bridge.request('database-export-snapshot', { databaseName }, 180000);
    const storageStats = await bridge.request('database-storage-stats', { databaseName }, 30000).catch(() => null);
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (data.byteLength < 100 || !(String.fromCharCode(...data.subarray(0, 15)) === 'SQLite format 3' && data[15] === 0)) {
      throw new Error('المحرك لم يرجع ملف SQLite سليماً.');
    }
    const blob = new Blob([data], { type: 'application/vnd.sqlite3' });
    const checksum = await digest(blob);
    const prefix = automatic ? 'Bakry_ERP_SQLite_Auto_' : 'Bakry_ERP_SQLite_Manual_';
    const filename = `${prefix}${stamp(createdAt instanceof Date ? createdAt : new Date(createdAt))}.sqlite`;
    const internalName = filename;
    // Commit and verify the private origin copy first. This is the automatic
    // backup guarantee and does not depend on a File System Access permission.
    const internal = await writeInternal(blob, internalName, checksum);
    const selected = await window.BakryBackupDirectory?.getStatus?.().catch(() => null);
    let externalMirror = null;
    if (selected?.selected && selected.permission === 'granted') {
      try {
        externalMirror = await window.BakryBackupDirectory.writeVerified(blob, filename, {
          handle: selected.handle,
          prunePrefix: automatic ? 'Bakry_ERP_SQLite_Auto_' : '', keepLast: 5
        });
      } catch (error) {
        console.warn('SQLite backup is safe in OPFS; optional external mirror failed:', error);
        externalMirror = { saved: false, reason: String(error?.message || error) };
      }
    }
    return { saved: true, ...internal, sha256: checksum, format: 'sqlite', automatic,
      externalMirror, externalFolderPermission: selected?.permission || 'not-selected', storageStats };
  }

  let timer = null;
  function scheduleAutomatic({ databaseName, delayMs = 30000 } = {}) {
    if (!databaseName) return false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      void createVerifiedSnapshot({ databaseName, automatic: true }).catch(error => {
        console.error('Bakry automatic SQLite backup failed:', error);
        window.dispatchEvent(new CustomEvent('bakry:sqlite-backup-error', { detail: { message: String(error?.message || error) } }));
      });
    }, Math.max(5000, Math.min(300000, Number(delayMs) || 30000)));
    return true;
  }

  window.BakrySQLiteBackupEngine = Object.freeze({ createVerifiedSnapshot, scheduleAutomatic, cancelScheduled() { clearTimeout(timer); timer = null; }, internalDirectory: INTERNAL_DIR });
})();
