/* Persistent per-device File System Access handle management and verified backup writes. */
(() => {
  'use strict';

  const INFO_KEY = 'bakry_backup_directory_info_v1';
  const BACKUP_FOLDER_NAME = 'النسخ الاحتياطية';

  function isStandaloneLocalWorkspace() {
    if (window.CloudSync?.isActive?.()) return false;
    if (window.BakryTenantStorage?.isTenantPartition?.()) return false;
    const dbName = String(window.MotoDB?.dbName || window.MotoDB?.db?.name || '');
    return !/_tenant_[0-9a-f]{32}$/i.test(dbName);
  }

  function readInfo() {
    try {
      const value = JSON.parse(localStorage.getItem(INFO_KEY) || 'null');
      return value && typeof value === 'object' ? value : null;
    } catch (_) { return null; }
  }

  function writeInfo(handle) {
    try {
      localStorage.setItem(INFO_KEY, JSON.stringify({
        name: String(handle?.name || ''),
        selectedAt: new Date().toISOString(),
        origin: location.origin
      }));
    } catch (_) { /* IndexedDB handle remains the authoritative record. */ }
  }

  async function getHandle() {
    if (!isStandaloneLocalWorkspace()) return null;
    const capabilities = window.BakryLocalCapabilities;
    let handle = await capabilities?.get?.('backup-directory-v1').catch(() => null);
    if (handle?.kind === 'directory') return handle;
    // One-time, non-destructive compatibility copy from the old MotoDB file_handles store.
    try { await window.MotoDB?.ensureReady?.(); } catch (_) {}
    handle = await window.MotoDB?.getBackupDirectoryHandle?.().catch(() => null);
    if (handle?.kind === 'directory') {
      try { await capabilities?.put?.('backup-directory-v1', handle); } catch (error) { console.warn('Could not copy legacy backup directory capability:', error); }
      return handle;
    }
    return null;
  }

  async function persistHandle(handle) {
    if (!handle || handle.kind !== 'directory') throw new Error('المجلد المحدد غير صالح.');
    const capabilities = window.BakryLocalCapabilities;
    if (!capabilities?.put || !capabilities?.get) throw new Error('خزنة صلاحيات الجهاز غير محملة؛ لم نعتمد اختيار المجلد.');
    await capabilities.put('backup-directory-v1', handle);
    const stored = await capabilities.get('backup-directory-v1');
    if (!stored || stored.kind !== 'directory' || String(stored.name) !== String(handle.name)) {
      throw new Error('لم يتمكن البرنامج من استعادة مقبض المجلد بعد حفظه في خزنة الصلاحيات.');
    }
    writeInfo(stored);
    try { await window.BakryLocalPreferences?.requestPersistentStorage?.(); } catch (_) {}
    return stored;
  }

  async function getPermission(handle, request = false) {
    if (!handle) return 'missing';
    let permission = 'prompt';
    try { permission = await handle.queryPermission({ mode: 'readwrite' }); } catch (_) {}
    if (permission !== 'granted' && request && typeof handle.requestPermission === 'function') {
      try { permission = await handle.requestPermission({ mode: 'readwrite' }); } catch (_) { permission = 'denied'; }
    }
    return permission;
  }

  async function choose(appFolderName) {
    if (!isStandaloneLocalWorkspace()) throw new Error('اختيار مجلد النسخ متاح في تسجيل الدخول المحلي المستقل فقط.');
    if (typeof window.showDirectoryPicker !== 'function') throw new Error('هذا المتصفح لا يدعم اختيار مجلد مباشر. استخدم زر إنشاء نسخة JSON لتنزيل النسخة على جهازك.');
    const root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'bakry-erp-local-backups' });
    const appName = String(appFolderName || 'Bakry ERP').trim() || 'Bakry ERP';
    const appFolder = await root.getDirectoryHandle(appName, { create: true });
    const backupFolder = await appFolder.getDirectoryHandle(BACKUP_FOLDER_NAME, { create: true });
    const permission = await getPermission(backupFolder, true);
    if (permission !== 'granted') throw new Error('لم يمنح المتصفح إذن الكتابة داخل مجلد النسخ الاحتياطية.');
    await persistHandle(backupFolder);
    return getStatus();
  }

  async function reconnectPermission() {
    if (!isStandaloneLocalWorkspace()) throw new Error('إعادة تفعيل مجلد النسخ متاحة في التسجيل المحلي فقط.');
    const handle = await getHandle();
    if (!handle) throw new Error('لم يتم العثور على مجلد محفوظ. اختر مجلد الحفظ أولاً.');
    const permission = await getPermission(handle, true);
    if (permission !== 'granted') throw new Error('لم يمنح المتصفح إذن الكتابة. اختر المجلد مرة أخرى أو راجع أذونات المتصفح.');
    await persistHandle(handle);
    return getStatus();
  }

  async function getStatus() {
    const info = readInfo();
    const supported = typeof window.showDirectoryPicker === 'function';
    if (!isStandaloneLocalWorkspace()) return { supported, local: false, selected: false, permission: 'unavailable', info };
    const handle = await getHandle();
    if (!handle) return { supported, local: true, selected: false, permission: 'missing', info };
    const permission = await getPermission(handle, false);
    return { supported, local: true, selected: true, name: handle.name, permission, handle, info };
  }

  async function writeVerified(blob, filename, options = {}) {
    const handle = options.handle || await getHandle();
    if (!handle) return { saved: false, reason: 'directory-not-selected' };
    const permission = await getPermission(handle, Boolean(options.requestPermission));
    if (permission !== 'granted') return { saved: false, reason: 'permission-required', permission };

    let created = false;
    try {
      const fileHandle = await handle.getFileHandle(filename, { create: true });
      created = true;
      const writable = await fileHandle.createWritable({ keepExistingData: false });
      await writable.write(blob);
      await writable.close();
      const savedBytes = new Uint8Array(await (await fileHandle.getFile()).arrayBuffer());
      const expectedBytes = new Uint8Array(await blob.arrayBuffer());
      if (savedBytes.byteLength !== expectedBytes.byteLength || savedBytes.some((byte, index) => byte !== expectedBytes[index])) {
        throw new Error('فشل التحقق الثنائي من تطابق ملف النسخة الاحتياطية بعد الحفظ.');
      }

      let removed = 0;
      let cleanupWarning = '';
      const prunePrefix = String(options.prunePrefix || '');
      if (prunePrefix && typeof handle.entries === 'function') {
        try {
          for await (const [name, entry] of handle.entries()) {
            if (entry?.kind === 'file' && name.startsWith(prunePrefix) && name !== filename) {
              await handle.removeEntry(name);
              removed += 1;
            }
          }
        } catch (error) {
          cleanupWarning = String(error?.message || error);
        }
      }
      return { saved: true, filename, directory: handle.name, removed, cleanupWarning };
    } catch (error) {
      // Never remove an older verified backup. Remove only this failed candidate.
      if (created) {
        try { await handle.removeEntry(filename); } catch (_) {}
      }
      throw error;
    }
  }

  async function clear() {
    await window.BakryLocalCapabilities?.remove?.('backup-directory-v1').catch(() => {});
    // Remove the legacy duplicate only after the user explicitly chose Clear Selection.
    await window.MotoDB?.clearBackupDirectoryHandle?.().catch(() => {});
    try { localStorage.removeItem(INFO_KEY); } catch (_) {}
    return true;
  }

  window.BakryBackupDirectory = Object.freeze({
    choose,
    getHandle,
    getStatus,
    persistHandle,
    reconnectPermission,
    writeVerified,
    clear,
    isStandaloneLocalWorkspace,
    infoKey: INFO_KEY
  });
})();
