/* Native Windows RPC bridge exposed to the EXE iframe through its trusted shell. */
(() => {
  'use strict';
  if (window.__BAKRY_LOCAL_DESKTOP__ !== true) return;
  let sequence = 0;
  const pending = new Map();
  function callNative(method, ...args) {
    return new Promise((resolve, reject) => {
      const requestId = `native-${Date.now()}-${++sequence}`;
      const timeoutMs = method === 'download_latest_installer' ? 15 * 60 * 1000 : 120000;
      const timer = setTimeout(() => { pending.delete(requestId); reject(new Error('انتهت مهلة الاتصال بخدمات Windows. تحقق من أن خدمة Bakry ERP المحلية تعمل.')); }, timeoutMs);
      pending.set(requestId, { resolve, reject, timer });
      parent.postMessage({ type: 'BAKRY_DESKTOP_NATIVE_RPC', requestId, method, args }, location.origin);
    });
  }
  window.addEventListener('keydown', event => {
    if (event.key === 'F11') { event.preventDefault(); event.stopPropagation(); callNative('toggle_fullscreen').catch(error => notify(error.message)); return; }
    if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'p') {
      event.preventDefault(); event.stopPropagation(); window.print();
    }
  }, true);
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== parent || event.data?.type !== 'BAKRY_DESKTOP_NATIVE_RPC_RESULT') return;
    const item = pending.get(event.data.requestId);
    if (!item) return;
    clearTimeout(item.timer); pending.delete(event.data.requestId);
    if (event.data.error) item.reject(new Error(String(event.data.error)));
    else item.resolve(event.data.result);
  });
  function notify(message) {
    try { window.App?.showDesktopToast?.(String(message || '')); } catch (_) {}
  }
  function bytesToBase64(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer); let binary = '';
    const chunk = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunk) binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
    return btoa(binary);
  }
  async function saveBlob(blob, filename) {
    if (!(blob instanceof Blob)) throw new TypeError('ملف التصدير غير صالح.');
    if (blob.size > 120 * 1024 * 1024) throw new Error('حجم الملف يتجاوز 120 ميجابايت.');
    const encoded = bytesToBase64(await blob.arrayBuffer());
    const result = await callNative('save_file', String(filename || 'BakryERP-export'), encoded, blob.type || 'application/octet-stream');
    if (result?.saved) notify(`تم حفظ الملف: ${result.filename}`);
    return result;
  }
  const originalAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function() {
    const anchor = this;
    const filename = anchor.download;
    if (filename && !anchor.dataset.bakryNativeSaveBusy) {
      const href = anchor.href || '';
      if (href.startsWith('blob:') || href.startsWith('data:')) {
        anchor.dataset.bakryNativeSaveBusy = '1';
        (async () => {
          try {
            const response = await fetch(href);
            if (!response.ok) throw new Error('تعذر قراءة ملف التصدير الناتج.');
            const result = await saveBlob(await response.blob(), filename);
            if (result?.cancelled) notify('تم إلغاء حفظ الملف.');
          } catch (error) { notify(error?.message || 'تعذر حفظ الملف.'); }
          finally { anchor.dataset.bakryNativeSaveBusy = ''; }
        })();
        return;
      }
    }
    return originalAnchorClick.call(anchor);
  };
  window.BakryDesktopBridge = Object.freeze({
    callNative,
    saveBlob,
    toggleFullscreen: () => callNative('toggle_fullscreen'),
    closeApp: () => callNative('close_app'),
    notify,
    getLatestInstallerInfo: () => callNative('get_latest_installer_info'),
    downloadLatestInstaller: () => callNative('download_latest_installer'),
    getDownloadProgress: () => callNative('get_download_progress'),
    launchDownloadedInstaller: () => callNative('launch_downloaded_installer'),
    importCaseImage: (name, number) => callNative('import_case_image', name, number),
    scanCaseImage: (name, number) => callNative('scan_case_image', name, number),
    readCaseImage: filename => callNative('read_case_image', filename),
    getAppDataLocation: () => callNative('get_app_data_location'),
    chooseBackupDirectory: () => callNative('choose_backup_directory'),
    getBackupDirectoryStatus: () => callNative('get_backup_directory_status'),
    clearBackupDirectory: () => callNative('clear_backup_directory'),
    mirrorBackupFile: (path, filename) => callNative('mirror_backup_file', path, filename),
    async saveBackupFile(blob, filename) {
      if (!(blob instanceof Blob)) throw new TypeError('ملف النسخ الاحتياطي غير صالح.');
      const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = '';
      for (let offset=0; offset<bytes.length; offset+=0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset+0x8000));
      return callNative('save_backup_file', String(filename || 'Bakry_ERP_Backup.json'), btoa(binary), blob.type || 'application/octet-stream');
    }
  });
})();
