/*
 * Bakry ERP SQLite SharedWorker coordinator — V9.3.59 / Stage 3F.
 * The SharedWorker never opens OPFS. It multiplexes clients to one Dedicated Worker,
 * because FileSystemFileHandle.createSyncAccessHandle is DedicatedWorker-only.
 * IndexedDB remains the production engine; this bridge exposes isolated diagnostics only.
 */
const COORDINATOR_BUILD_VERSION = '9.3.59';
const PROTOCOL_VERSION = 2;
const DEDICATED_WORKER_URL = new URL('./sqlite-db.dedicated-worker.js?v=9.3.59', import.meta.url);
const DEDICATED_WORKER_NAME = 'bakry-erp-sqlite-opfs-owner-v9-3-59';

let sqliteWorker = null;
let nextWorkerRequestId = 1;
const pending = new Map();

function errorPayload(error) {
  return { name: error?.name || 'Error', message: String(error?.message || error || 'Unknown error') };
}

function postError(port, requestId, error) {
  try { port.postMessage({ requestId, ok: false, error: errorPayload(error) }); } catch (_) {}
}

function failPending(error) {
  for (const [workerRequestId, entry] of pending) {
    pending.delete(workerRequestId);
    postError(entry.port, entry.clientRequestId, error);
  }
}

function ensureDedicatedWorker() {
  if (sqliteWorker) return sqliteWorker;
  if (typeof Worker !== 'function') {
    throw new Error('بيئة SharedWorker لا تسمح بإنشاء Dedicated Worker؛ لا يمكن تشغيل OPFS SAH-pool بأمان هنا.');
  }
  try {
    const nextWorker = new Worker(DEDICATED_WORKER_URL, {
      type: 'module',
      name: DEDICATED_WORKER_NAME
    });
    nextWorker.onmessage = event => {
      const message = event.data || {};
      const entry = pending.get(message.requestId);
      if (!entry) return;
      pending.delete(message.requestId);
      if (!message.ok) {
        postError(entry.port, entry.clientRequestId, message.error || new Error('فشل تنفيذ طلب SQLite داخل Dedicated Worker.'));
        return;
      }
      const result = entry.action === 'hello'
        ? { ...message.result, coordinatorVersion: COORDINATOR_BUILD_VERSION, coordinatorType: 'SharedWorker', protocolVersion: PROTOCOL_VERSION }
        : message.result;
      try { entry.port.postMessage({ requestId: entry.clientRequestId, ok: true, result }); } catch (_) {}
    };
    nextWorker.onerror = event => {
      event.preventDefault?.();
      const reason = new Error(`تعذر تشغيل Dedicated Worker الخاص بـ OPFS: ${event.message || 'خطأ تحميل أو تشغيل غير معروف'}`);
      failPending(reason);
      try { nextWorker.terminate(); } catch (_) {}
      if (sqliteWorker === nextWorker) sqliteWorker = null;
    };
    nextWorker.onmessageerror = () => {
      failPending(new Error('تعذر استقبال رسالة من Dedicated Worker الخاص بـ SQLite.'));
      try { nextWorker.terminate(); } catch (_) {}
      if (sqliteWorker === nextWorker) sqliteWorker = null;
    };
    sqliteWorker = nextWorker;
    return sqliteWorker;
  } catch (error) {
    sqliteWorker = null;
    throw new Error(`فشل إنشاء Dedicated Worker لتشغيل OPFS: ${error.message}`);
  }
}

function handleClientMessage(port, request) {
  const clientRequestId = request?.requestId;
  const workerRequestId = nextWorkerRequestId++;
  try {
    const worker = ensureDedicatedWorker();
    pending.set(workerRequestId, { port, clientRequestId, action: request?.action || '' });
    worker.postMessage({ requestId: workerRequestId, action: request?.action, payload: request?.payload || {} });
  } catch (error) {
    postError(port, clientRequestId, error);
  }
}

self.onconnect = event => {
  const port = event.ports[0];
  port.onmessage = messageEvent => handleClientMessage(port, messageEvent.data || {});
  port.onmessageerror = () => postError(port, null, new Error('تعذر قراءة طلب التشخيص من الصفحة.'));
  port.start();
};
