/* Native Windows RPC bridge — V9.4.18 R6.2 HF62 hotfix 1.
 * Calls the existing Python native layer over the authenticated loopback API.
 * This intentionally does not depend on pywebview JS injection or iframe postMessage.
 */
(() => {
  'use strict';
  if (window.__BAKRY_LOCAL_DESKTOP__ !== true) return;

  const ALLOWED_METHODS = new Set([
    'save_file', 'begin_save_file', 'write_save_file_chunk', 'finalize_save_file', 'cancel_save_file', 'toggle_fullscreen', 'close_app',
    'get_latest_installer_info', 'download_latest_installer',
    'get_download_progress', 'launch_downloaded_installer',
    'import_case_image', 'scan_case_image', 'read_case_image',
    'get_case_scanner_sources', 'stage_scan_case_image', 'stage_import_case_images',
    'read_pending_case_image', 'finalize_pending_case_images', 'discard_pending_case_images',
    'rollback_case_images',
    'choose_case_image_folder', 'get_case_image_folder_status',
    'get_app_data_location', 'get_native_status',
    'choose_backup_directory', 'get_backup_directory_status',
    'choose_ai_runtime_file', 'choose_ai_model_file',
    'clear_backup_directory', 'mirror_backup_file', 'save_backup_file', 'save_change_journal_file'
  ]);
  let token = null;
  let tokenPromise = null;
  let sequence = 0;

  function makeError(body, status) {
    const error = new Error(body?.error || body?.detail || `فشل الاتصال بخدمة Windows المحلية (HTTP ${status}).`);
    error.name = body?.name || 'DesktopNativeError';
    error.status = status;
    if (body?.detail) error.detail = body.detail;
    return error;
  }

  async function ensureToken() {
    if (token) return token;
    if (tokenPromise) return tokenPromise;
    tokenPromise = (async () => {
      // Reuse the authenticated token already used by the native SQLite service.
      try {
        const existing = await window.BakryDesktopRuntime?.getToken?.();
        if (typeof existing === 'string' && existing.length >= 40) {
          token = existing;
          return token;
        }
      } catch (_) { /* Retry the explicit local bootstrap below. */ }

      const response = await fetch('/api/local-sqlite/bootstrap', {
        method: 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.token !== 'string' || body.token.length < 40) {
        throw makeError(body, response.status);
      }
      token = body.token;
      return token;
    })().finally(() => { tokenPromise = null; });
    return tokenPromise;
  }

  async function callNative(method, ...args) {
    const name = String(method || '');
    if (!ALLOWED_METHODS.has(name)) throw new Error('طلب خدمة Windows غير مسموح به.');
    const auth = await ensureToken();
    const controller = new AbortController();
    const timeoutMs = name === 'download_latest_installer' ? 15 * 60 * 1000 : 180000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const requestId = `native-${Date.now()}-${++sequence}`;
    try {
      const response = await fetch('/api/local-sqlite/native/rpc', {
        method: 'POST', cache: 'no-store', credentials: 'same-origin',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json', Accept: 'application/json',
          'X-Bakry-Desktop-Token': auth, 'X-Bakry-Native-Request': requestId
        },
        body: JSON.stringify({ method: name, args })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw makeError(body, response.status);
      return body;
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new Error(`انتهت مهلة تنفيذ خدمة Windows (${name}). تحقق من سجل التشغيل المحلي.`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function notify(message) {
    try { window.App?.showDesktopToast?.(String(message || '')); }
    catch (_) { /* Notifications must never break a native operation. */ }
  }

  function bytesToBase64(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const chunk = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunk) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
    }
    return btoa(binary);
  }

  async function saveBlob(blob, filename) {
    if (!(blob instanceof Blob)) throw new TypeError('ملف التصدير غير صالح.');
    if (!Number.isSafeInteger(blob.size) || blob.size <= 0) throw new Error('ملف التصدير فارغ أو حجمه غير مدعوم.');
    let session = null;
    try {
      const started = await callNative('begin_save_file', String(filename || 'BakryERP-export'), blob.type || 'application/octet-stream', blob.size);
      if (started?.cancelled || !started?.sessionId) return { saved: false, cancelled: true };
      session = started.sessionId;
      const chunkSize = 2 * 1024 * 1024;
      const totalChunks = Math.ceil(blob.size / chunkSize);
      let lastNotified = -1;
      for (let index = 0; index < totalChunks; index++) {
        const chunk = blob.slice(index * chunkSize, Math.min(blob.size, (index + 1) * chunkSize));
        const encoded = bytesToBase64(await chunk.arrayBuffer());
        const progress = await callNative('write_save_file_chunk', session, index, encoded);
        const percent = Math.floor(Number(progress?.percent) || 0);
        const milestone = Math.floor(percent / 20) * 20;
        if (milestone >= 20 && milestone !== lastNotified) {
          notify(`جاري حفظ ملف التصدير… ${milestone}%`);
          lastNotified = milestone;
        }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      const result = await callNative('finalize_save_file', session);
      session = null;
      if (result?.saved) notify(`تم حفظ الملف بنجاح: ${result.filename}`);
      return result;
    } catch (error) {
      if (session) { try { await callNative('cancel_save_file', session); } catch (_) {} }
      throw error;
    }
  }

  window.addEventListener('keydown', event => {
    if (event.key === 'F11') {
      event.preventDefault();
      event.stopPropagation();
      callNative('toggle_fullscreen').catch(error => notify(error.message));
      return;
    }
    if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'p') {
      event.preventDefault();
      event.stopPropagation();
      window.print();
    }
  }, true);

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
    transport: 'authenticated-loopback-fastapi',
    getDesktopToken: ensureToken,
    callNative,
    saveBlob,
    toggleFullscreen: () => callNative('toggle_fullscreen'),
    closeApp: () => callNative('close_app'),
    getNativeStatus: () => callNative('get_native_status'),
    notify,
    getLatestInstallerInfo: () => callNative('get_latest_installer_info'),
    downloadLatestInstaller: () => callNative('download_latest_installer'),
    getDownloadProgress: () => callNative('get_download_progress'),
    launchDownloadedInstaller: () => callNative('launch_downloaded_installer'),
    importCaseImage: (name, number) => callNative('import_case_image', name, number),
    scanCaseImage: (name, number) => callNative('scan_case_image', name, number),
    readCaseImage: (filename, folderPath) => callNative('read_case_image', filename, folderPath || null),
    getCaseScannerSources: () => callNative('get_case_scanner_sources'),
    stageScanCaseImage: (scannerId, options) => callNative('stage_scan_case_image', scannerId || '', options || {}),
    stageImportCaseImages: () => callNative('stage_import_case_images'),
    readPendingCaseImage: pendingId => callNative('read_pending_case_image', pendingId),
    finalizePendingCaseImages: (pendingIds, name, number, format) => callNative('finalize_pending_case_images', pendingIds, name, number, format || 'image'),
    discardPendingCaseImages: pendingIds => callNative('discard_pending_case_images', pendingIds || []),
    rollbackCaseImages: (filenames, folderPath) => callNative('rollback_case_images', filenames || [], folderPath || ''),
    chooseCaseImageFolder: () => callNative('choose_case_image_folder'),
    getCaseImageFolderStatus: () => callNative('get_case_image_folder_status'),
    saveChangeJournalRecords: records => callNative('save_change_journal_file', records),
    getAppDataLocation: () => callNative('get_app_data_location'),
    chooseBackupDirectory: () => callNative('choose_backup_directory'),
    chooseAiRuntimeFile: () => callNative('choose_ai_runtime_file'),
    chooseAiModelFile: () => callNative('choose_ai_model_file'),
    getBackupDirectoryStatus: () => callNative('get_backup_directory_status'),
    clearBackupDirectory: () => callNative('clear_backup_directory'),
    mirrorBackupFile: (path, filename) => callNative('mirror_backup_file', path, filename),
    async saveBackupFile(blob, filename) {
      if (!(blob instanceof Blob)) throw new TypeError('ملف النسخ الاحتياطي غير صالح.');
      const encoded = bytesToBase64(await blob.arrayBuffer());
      return callNative('save_backup_file', String(filename || 'Bakry_ERP_Backup.json'), encoded, blob.type || 'application/octet-stream');
    }
  });

  // Report transport readiness without relying on WebView2's JS bridge injection.
  callNative('get_native_status').then(status => {
    if (!status?.ready) notify('خدمات Windows لم تكتمل تهيئتها. راجع سجل Bakry ERP المحلي.');
  }).catch(error => {
    console.error('Bakry native loopback bridge initialization failed:', error);
    notify(`تعذر بدء خدمات Windows المحلية: ${error.message || error}`);
  });
})();
