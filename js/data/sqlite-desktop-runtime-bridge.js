/* Bakry ERP native Windows SQLite bridge — V9.4.19 R6.3.
 * Implements the existing SQLite RPC contract over a loopback-only FastAPI service.
 * It intentionally exposes the same bridge surface consumed by existing repositories.
 */
(() => {
  'use strict';
  const isDesktop = window.__BAKRY_LOCAL_DESKTOP__ === true
    && location.protocol === 'http:' && location.hostname === '127.0.0.1' && location.port === '18080';
  if (!isDesktop) {
    window.BakryDesktopRuntime = Object.freeze({ isDesktop: false });
    return;
  }

  let token = null;
  let bootstrapPromise = null;
  let connected = false;
  let databaseOpen = false;
  let databaseName = null;
  let workerInfo = null;
  let requestSequence = 0;
  const clientId = globalThis.crypto?.randomUUID?.() || `desktop-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const changeChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('bakry-desktop-sqlite-changes-v1') : null;

  function errorFromResponse(body, fallback, status) {
    const error = new Error(body?.error || body?.detail || fallback || `HTTP ${status}`);
    error.name = body?.name || 'DesktopRuntimeError';
    error.status = status;
    return error;
  }
  async function ensureToken() {
    if (token) return token;
    if (bootstrapPromise) return bootstrapPromise;
    bootstrapPromise = (async () => {
      const response = await fetch('/api/local-sqlite/bootstrap', {
        method: 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.token !== 'string' || body.token.length < 40) {
        throw errorFromResponse(body, 'تعذر تهيئة اتصال برنامج Windows المحلي.', response.status);
      }
      token = body.token;
      return token;
    })().finally(() => { bootstrapPromise = null; });
    return bootstrapPromise;
  }
  async function rpc(action, payload = {}, timeoutMs = 90000, onProgress = null) {
    const auth = await ensureToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 90000));
    const requestId = ++requestSequence;
    let polling = false;
    let progressTask = null;
    if (['database-import-json-batch', 'database-restore-sqlite-batched'].includes(action) && typeof onProgress === 'function') {
      polling = true;
      progressTask = (async () => {
        while (polling) {
          try {
            const progressResponse = await fetch(`/api/local-sqlite/progress/${requestId}`, { cache: 'no-store', credentials: 'same-origin', headers: { 'X-Bakry-Desktop-Token': auth, Accept: 'application/json' } });
            if (progressResponse.ok) { const state = await progressResponse.json(); if (state?.progress) onProgress(state.progress); }
          } catch (_) {}
          await new Promise(resolve => setTimeout(resolve, 450));
        }
      })();
    }
    try {
      const response = await fetch('/api/local-sqlite/rpc', {
        method: 'POST', cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Bakry-Desktop-Token': auth },
        body: JSON.stringify({ requestId, action: String(action), payload: payload || {} })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw errorFromResponse(body, 'تعذر تنفيذ عملية SQLite الأصلية.', response.status);
      return body;
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(`انتهت مهلة تنفيذ ${action} في محرك SQLite المحلي.`);
      throw error;
    } finally {
      polling = false;
      if (progressTask) await progressTask.catch(() => {});
      clearTimeout(timer);
    }
  }
  function announceChange(action, payload = {}) {
    const stores = new Set();
    for (const operation of payload.operations || payload.payload?.writes || []) if (operation?.store) stores.add(String(operation.store));
    for (const change of payload.payload?.outbox?.changes || []) if (change?.store) stores.add(String(change.store));
    if (action === 'database-clear-audit-logs') stores.add('audit_logs');
    if (action === 'database-restore-sqlite-batched') for (const store of ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','purchases','purchase_items','collection_notes','sale_guarantors','audit_logs','branches','defaults','traffic','notifications','outgoing_records','cases_records']) stores.add(store);
    for (const store of payload.storesToClear || []) stores.add(String(store));
    for (const entry of payload.sourceEntries || []) if (entry?.targetStore) stores.add(String(entry.targetStore));
    const detail = { action, stores: [...stores], at: new Date().toISOString(), originClientId: clientId };
    try { window.dispatchEvent(new CustomEvent('bakry:sqlite-change', { detail })); } catch (_) {}
    try { changeChannel?.postMessage({ type: 'sqlite-change', detail }); } catch (_) {}
    if (!changeChannel) {
      try { localStorage.setItem('bakry:desktop-sqlite-change-v1', JSON.stringify({ ...detail, nonce: `${Date.now()}-${Math.random()}` })); } catch (_) {}
    }
  }
  function receiveRemoteChange(data) {
    if (data?.type !== 'sqlite-change' || !data.detail || data.detail.originClientId === clientId) return;
    try { window.dispatchEvent(new CustomEvent('bakry:sqlite-change', { detail: { ...data.detail, remote: true } })); } catch (_) {}
  }
  if (changeChannel) changeChannel.addEventListener('message', event => receiveRemoteChange(event.data));
  else window.addEventListener('storage', event => {
    if (event.key !== 'bakry:desktop-sqlite-change-v1' || !event.newValue) return;
    try { receiveRemoteChange({ type: 'sqlite-change', detail: JSON.parse(event.newValue) }); } catch (_) {}
  });
  let journalFlushPromise = null;
  let journalFlushRequested = false;
  async function flushChangeJournal() {
    if (!connected || window.BakryDesktopRuntime?.isDesktop !== true || !window.BakryDesktopBridge?.saveChangeJournalRecords) return { saved: false, reason: 'not-ready' };
    if (journalFlushPromise) { journalFlushRequested = true; return journalFlushPromise; }
    journalFlushPromise = (async () => {
      let lastResult = { saved: true, empty: true };
      do {
        journalFlushRequested = false;
        // Drain in bounded batches. A long JSON import can create many thousands
        // of journal rows, and must not leave the tail unexported after one pass.
        for (let batch = 0; batch < 10000; batch += 1) {
          const pending = await bridge.request('database-change-journal-pending', {}, 60000);
          if (!Array.isArray(pending?.records) || !pending.records.length) break;
          const file = await window.BakryDesktopBridge.saveChangeJournalRecords(pending.records);
          if (!file?.saved || !file?.verified) throw new Error('لم يتم التحقق من ملف سجل تغييرات JSON المحلي.');
          await bridge.request('database-change-journal-ack', { throughSequence: Number(pending.throughSequence) }, 60000);
          lastResult = file;
          if (pending.records.length < 1000) break;
        }
      } while (journalFlushRequested);
      return lastResult;
    })().finally(() => {
      journalFlushPromise = null;
      if (journalFlushRequested) setTimeout(() => flushChangeJournal().catch(error => console.error('Bakry deferred JSON journal flush failed:', error)), 0);
    });
    return journalFlushPromise;
  }

  function isWrite(action, payload) {
    if (['database-commit-batch', 'database-clear-operational-data', 'database-clear-audit-logs', 'database-acknowledge-outbox', 'database-meta-lease', 'database-import-json-batch', 'database-restore-sqlite-batched'].includes(action)) return true;
    if (action !== 'database-execute') return false;
    return payload?.options?.mode === 'readwrite' || (payload?.operations || []).some(item => ['add', 'put', 'delete', 'clear'].includes(String(item?.method)));
  }
  function status() {
    return Object.freeze({
      connected, bridgeMode: 'desktop-native', tabOwner: true, sharedOwnerConnected: false,
      workerType: 'LocalFastAPI', workerVersion: workerInfo?.workerVersion || '9.4.19-r63-native',
      bridgeProtocol: workerInfo?.bridgeProtocol || 13, opfsSyncAccessHandle: false,
      originLockRequired: false, originLockHeld: false, nativeReady: connected,
      desktopNative: true, liveWritesEnabled: connected,
      businessDatabaseOpen: connected && databaseOpen,
      operationalDatabaseName: connected && databaseOpen ? databaseName : null,
      sourceEngine: 'SQLite Native/Python', engineVersion: workerInfo?.engineVersion || '1.0.0-native',
      storageBackend: 'Local File + WAL', storageBackends: ['SQLite Native / Local File', 'WAL']
    });
  }
  const bridge = Object.freeze({
    version: '9.4.19-r63-native', protocolVersion: 13,
    status,
    flushChangeJournal,
    async connect() {
      if (connected && token) return true;
      await ensureToken();
      const hello = await rpc('hello', {}, 30000);
      if (hello?.workerType !== 'LocalFastAPI' || hello?.sourceEngine !== 'SQLite Native/Python' || hello?.bridgeProtocol !== 13) {
        throw new Error('هوية محرك SQLite الأصلي غير مطابقة لإصدار البرنامج.');
      }
      workerInfo = hello;
      connected = true;
      return true;
    },
    async request(action, payload = {}, timeout = 90000, onProgress = null) {
      if (!connected) await this.connect();
      const result = await rpc(action, payload, timeout, onProgress);
      if (isWrite(action, payload)) {
        announceChange(action, payload);
        // The per-mutation change record is already committed in SQLite's
        // transaction. Flush it to JSONL asynchronously; never block the UI write.
        setTimeout(() => flushChangeJournal().catch(error => {
          console.error('Bakry durable JSON change-journal flush failed:', error);
          window.BakryDesktopBridge?.notify?.('تعذر تحديث سجل النسخ الاحتياطي JSON. لا تزال بيانات SQLite محفوظة؛ راجع مجلد النسخ.');
        }), 0);
      }
      if (action === 'database-export-snapshot' && result?.format === 'sqlite-base64') {
        const binary = atob(result.bytesBase64 || '');
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        if (result.sha256 && result.size !== bytes.byteLength) throw new Error('حجم نسخة SQLite لا يطابق بيانات التصدير.');
        return bytes;
      }
      return result;
    },
    async openCleanDatabase() {
      await this.connect();
      const result = await this.request('open-clean-database', { databaseName: 'bakry_erp_clean_local_v1.sqlite' }, 120000);
      if (result?.opened) { databaseOpen = true; databaseName = result.databaseName; }
      return result;
    },
    async inspectCleanDatabase() { return this.request('inspect-clean-database', {}, 45000); },
    async closeCleanDatabase() {
      const result = await this.request('close-clean-database', { databaseName: databaseName || 'bakry_erp_clean_local_v1.sqlite' }, 45000);
      databaseOpen = false; databaseName = null; return result;
    },
    async openDatabase(name) {
      await this.connect();
      const result = await this.request('open-database', { databaseName: String(name || '') }, 120000);
      if (result?.opened) { databaseOpen = true; databaseName = result.databaseName; }
      return result;
    },
    async closeDatabase(name) {
      const result = await this.request('close-database', { databaseName: String(name || databaseName || '') }, 45000);
      if (databaseName === String(name)) { databaseOpen = false; databaseName = null; }
      return result;
    },
    async openLicenseDatabase(payload = {}) { await this.connect(); return this.request('license-db-open', payload, 45000); },
    async closeLicenseDatabase() { return this.request('license-db-close', {}, 45000); },
    async readLicenseState(payload = {}) { return this.request('license-db-read-atomic', payload, 45000); },
    async activateLocalLicense(record) { return this.request('license-db-activate-atomic', { record }, 45000); },
    async touchLicenseClock(data) { return this.request('license-db-touch-atomic', { data }, 45000); },
    async inspectLicenseDatabase(payload = {}) { return this.request('license-db-inspect-atomic', payload, 45000); },
    async getDeviceIdentity() {
      const auth = await ensureToken();
      const response = await fetch('/api/local-sqlite/device-identity', {
        method: 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'X-Bakry-Desktop-Token': auth }
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !/^[a-f0-9]{64}$/i.test(String(body.fingerprint || ''))) {
        throw errorFromResponse(body, 'تعذر التحقق من بصمة جهاز Windows.', response.status);
      }
      return body;
    },
    async saveBackup({ automatic = false } = {}) {
      return this.request('desktop-save-backup', { databaseName: databaseName || 'bakry_erp_clean_local_v1.sqlite', automatic }, 180000);
    },
    async clearAuditLogs({ adminConfirmed = false } = {}) {
      return this.request('database-clear-audit-logs', { adminConfirmed }, 60000);
    },
    async close() {
      try { if (databaseOpen) await this.closeCleanDatabase(); } finally { connected = false; token = null; workerInfo = null; }
      return { closed: true, nativeDatabaseReleased: true };
    }
  });
  window.BakryDesktopRuntime = Object.freeze({ isDesktop: true, createBridge: () => bridge, getToken: ensureToken,
    async fetchUpdateManifest() {
      const auth = await ensureToken();
      const response = await fetch('/api/local-sqlite/updates/manifest', { method: 'GET', cache: 'no-store',
        headers: { Accept: 'application/json', 'X-Bakry-Desktop-Token': auth } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw errorFromResponse(body, 'فشل فحص تحديثات Windows.', response.status);
      return body;
    }
  });
  window.BakrySQLiteBridge = bridge;
})();
