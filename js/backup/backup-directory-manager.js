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
    const handle = await capabilities?.get?.('backup-directory-v1').catch(() => null);
    return handle?.kind === 'directory' ? handle : null;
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

  function isDesktopRuntime() { return window.BakryDesktopRuntime?.isDesktop === true && typeof window.BakryDesktopBridge?.chooseBackupDirectory === 'function'; }

  async function choose(appFolderName) {
    if (isDesktopRuntime()) {
      const result = await window.BakryDesktopBridge.chooseBackupDirectory();
      if (result?.cancelled) throw new DOMException('تم إلغاء اختيار المجلد.', 'AbortError');
      if (!result?.selected || !result?.available) throw new Error(result?.message || 'تعذر اعتماد مجلد النسخ على Windows.');
      return getStatus();
    }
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
    if (isDesktopRuntime()) {
      const status = await window.BakryDesktopBridge.getBackupDirectoryStatus();
      if (!status?.selected) throw new Error(status?.message || 'المجلد المحفوظ غير متاح حاليًا. أعد توصيل القرص أو اختر مسارًا آخر.');
      return status;
    }
    if (!isStandaloneLocalWorkspace()) throw new Error('إعادة تفعيل مجلد النسخ متاحة في التسجيل المحلي فقط.');
    const handle = await getHandle();
    if (!handle) throw new Error('لم يتم العثور على مجلد محفوظ. اختر مجلد الحفظ أولاً.');
    const permission = await getPermission(handle, true);
    if (permission !== 'granted') throw new Error('لم يمنح المتصفح إذن الكتابة. اختر المجلد مرة أخرى أو راجع أذونات المتصفح.');
    await persistHandle(handle);
    return getStatus();
  }

  async function getStatus() {
    if (isDesktopRuntime()) return window.BakryDesktopBridge.getBackupDirectoryStatus();
    const info = readInfo();
    const supported = typeof window.showDirectoryPicker === 'function';
    if (!isStandaloneLocalWorkspace()) return { supported, local: false, selected: false, permission: 'unavailable', info };
    const handle = await getHandle();
    if (!handle) return { supported, local: true, selected: false, permission: 'missing', info };
    const permission = await getPermission(handle, false);
    return { supported, local: true, selected: true, name: handle.name, permission, handle, info };
  }

  async function writeVerified(blob, filename, options = {}) {
    if (isDesktopRuntime()) {
      const status = await getStatus();
      if (!status?.selected) return { saved: false, reason: 'directory-unavailable', path: status?.path || null };
      return window.BakryDesktopBridge.saveBackupFile(blob, filename);
    }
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
          const keepLast = Math.max(1, Math.min(20, Number(options.keepLast) || 5));
          const candidates = [];
          for await (const [name, entry] of handle.entries()) {
            if (entry?.kind === 'file' && name.startsWith(prunePrefix)) candidates.push(name);
          }
          candidates.sort().reverse();
          for (const oldName of candidates.slice(keepLast)) {
            if (oldName === filename) continue;
            await handle.removeEntry(oldName);
            removed += 1;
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
    if (isDesktopRuntime()) return window.BakryDesktopBridge.clearBackupDirectory();
    await window.BakryLocalCapabilities?.remove?.('backup-directory-v1').catch(() => {});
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
