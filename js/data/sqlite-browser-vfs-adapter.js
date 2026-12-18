/* Bakry ERP V9.3.88 — deterministic browser-specific SQLite OPFS backend selection. */
export const SQLITE_VFS_PROFILE_VERSION = 1;
export const SQLITE_VFS_PROFILE_FILE = 'bakry-erp-sqlite-vfs-profile-v1.json';

const BACKEND_ORDER = Object.freeze(['opfs-sahpool', 'opfs-wl', 'opfs']);
const BACKEND_CLASSES = Object.freeze({
  'opfs-wl': module => module?.oo1?.OpfsWlDb,
  opfs: module => module?.oo1?.OpfsDb
});

function makeError(message, details = {}) {
  const error = new Error(message);
  error.name = 'SQLiteStorageBackendError';
  error.details = details;
  return error;
}

export function listSQLiteStorageBackends(sqlite3Module, poolUtil) {
  const available = [];
  if (typeof poolUtil?.OpfsSAHPoolDb === 'function') available.push('opfs-sahpool');
  for (const name of ['opfs-wl', 'opfs']) {
    if (typeof BACKEND_CLASSES[name](sqlite3Module) === 'function') available.push(name);
  }
  return available;
}

export function createSQLiteBrowserVfsAdapter(sqlite3Module, poolUtil, storage = globalThis.navigator?.storage) {
  let activeBackend = null;

  async function readProfile() {
    if (typeof storage?.getDirectory !== 'function') return null;
    const root = await storage.getDirectory();
    let handle;
    try { handle = await root.getFileHandle(SQLITE_VFS_PROFILE_FILE); }
    catch (error) {
      if (error?.name === 'NotFoundError') return null;
      throw error;
    }
    const file = await handle.getFile();
    const text = await file.text();
    const profile = JSON.parse(text);
    if (profile?.formatVersion !== SQLITE_VFS_PROFILE_VERSION || !BACKEND_ORDER.includes(profile?.backend)) {
      throw makeError('ملف تعريف محرك SQLite المحلي غير صالح. أوقفنا التبديل التلقائي لحماية قاعدة البيانات.', {
        profileFile: SQLITE_VFS_PROFILE_FILE,
        profileFormatVersion: profile?.formatVersion ?? null
      });
    }
    return profile;
  }

  async function writeProfile(backend) {
    if (typeof storage?.getDirectory !== 'function') {
      throw makeError('لا يمكن تثبيت اختيار محرك SQLite لهذا المتصفح لأن OPFS غير متاح.');
    }
    const root = await storage.getDirectory();
    const handle = await root.getFileHandle(SQLITE_VFS_PROFILE_FILE, { create: true });
    const writable = await handle.createWritable();
    try {
      await writable.write(JSON.stringify({
        formatVersion: SQLITE_VFS_PROFILE_VERSION,
        backend,
        selectedAt: new Date().toISOString(),
        policy: 'sticky-per-origin-no-silent-backend-switch'
      }));
      await writable.close();
    } catch (error) {
      try { await writable.abort?.(); } catch (_) {}
      throw error;
    }
  }

  function constructorFor(backend) {
    if (backend === 'opfs-sahpool') return poolUtil?.OpfsSAHPoolDb;
    return BACKEND_CLASSES[backend]?.(sqlite3Module);
  }

  const TRANSIENT_OPFS_ERRORS = new Set(['AbortError', 'InvalidStateError', 'OperationError', 'TimeoutError', 'UnknownError']);
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

  async function openBackendDatabase(backend, databaseName, attempts) {
    const DbClass = constructorFor(backend);
    if (typeof DbClass !== 'function') return { db: null, unavailable: true };
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        // SAH-pool's documented constructor accepts the absolute filename only;
        // the other OO1 OPFS VFS wrappers use the normal DB flags argument.
        const db = backend === 'opfs-sahpool'
          ? new DbClass('/' + databaseName)
          : new DbClass('/' + databaseName, 'c');
        attempts.push({ backend, attempt, opened: true });
        return { db, attempt };
      } catch (error) {
        const item = { backend, attempt, opened: false, error: String(error?.message || error), name: error?.name || 'Error' };
        attempts.push(item);
        if (attempt === 1 && TRANSIENT_OPFS_ERRORS.has(String(error?.name || ''))) {
          await delay(250);
          continue;
        }
        return { db: null, error, attempt };
      }
    }
    return { db: null, error: new Error('تعذر فتح قاعدة OPFS بعد محاولتين.'), attempt: 2 };
  }

  async function openDatabase(databaseName, { allowFirstUseFallback = false } = {}) {
    if (typeof databaseName !== 'string' || !/^[a-z][a-z0-9_]{2,79}\.sqlite$/.test(databaseName)) {
      throw makeError('اسم ملف قاعدة SQLite غير صالح لمحرك التخزين المحلي.');
    }
    const profile = await readProfile();
    const available = listSQLiteStorageBackends(sqlite3Module, poolUtil);
    const order = profile ? [profile.backend] : BACKEND_ORDER.filter(name => available.includes(name));
    const attempts = [];

    if (profile && !available.includes(profile.backend)) {
      throw makeError(`محرك SQLite المحلي المحفوظ (${profile.backend}) غير متاح في هذا الإصدار من المتصفح. لم ننتقل لمحرك آخر حتى لا نفتح نسخة مختلفة من قاعدة البيانات.`, {
        profileLocked: true, selectedBackend: profile.backend, availableBackends: available, attempts
      });
    }

    for (const backend of order) {
      const opened = await openBackendDatabase(backend, databaseName, attempts);
      if (!opened.db) {
        if (opened.unavailable) continue;
        const error = opened.error || new Error('تعذر فتح قاعدة SQLite.');
        if (profile) {
          throw makeError(`تعذر فتح قاعدة SQLite باستخدام المحرك المحلي المعتمد (${backend}) بعد إعادة محاولة آمنة. لم نبدّل المحرك تلقائيًا حتى لا ننشئ قاعدة منفصلة أو نخفي بيانات موجودة.`, {
            profileLocked: true, selectedBackend: backend, availableBackends: available, attempts,
            cause: { name: error?.name || 'Error', message: String(error?.message || error) }
          });
        }
        if (!allowFirstUseFallback) {
          throw makeError(`تعذر فتح SQLite باستخدام المحرك الافتراضي (${backend}) بعد إعادة محاولة آمنة. لم نستخدم محركًا مؤقتًا أو نفتح قاعدة بديلة.`, {
            profileLocked: false, selectedBackend: backend, availableBackends: available, attempts,
            fallbackSuppressed: true, cause: { name: error?.name || 'Error', message: String(error?.message || error) }
          });
        }
        continue;
      }
      const db = opened.db;

      // Once a backend successfully opens a database, failure to persist the
      // per-origin choice must stop here. Falling through would risk opening a
      // second physical database under a different VFS.
      if (!profile) {
        try {
          await writeProfile(backend);
        } catch (error) {
          try { db.close(); } catch (_) {}
          if (attempts.length) attempts[attempts.length - 1].profileSaved = false;
          throw makeError('تم فتح ملف SQLite، لكن تعذر حفظ اختيار محرك التخزين لهذا المتصفح. أوقفنا المتابعة لمنع الانتقال إلى ملف قاعدة مختلف.', {
            profileLocked: false, selectedBackend: backend, availableBackends: available,
            attempts: [...attempts],
            profileError: { name: error?.name || 'Error', message: String(error?.message || error) }
          });
        }
      }

      activeBackend = backend;
      return {
        db,
        backend,
        vfsName: backend,
        profileLocked: true,
        fallbackUsed: !profile && backend !== BACKEND_ORDER.find(name => available.includes(name)),
        availableBackends: available,
        attempts: [...attempts]
      };
    }

    throw makeError('تعذر فتح ملف SQLite باستخدام أي محرك OPFS متاح في هذا المتصفح.', {
      profileLocked: false,
      availableBackends: available,
      attempts
    });
  }

  return Object.freeze({
    openDatabase,
    get activeBackend() { return activeBackend; },
    get availableBackends() { return listSQLiteStorageBackends(sqlite3Module, poolUtil); },
    readProfile
  });
}

export async function diagnoseSQLiteOpfsAccess(storage = globalThis.navigator?.storage) {
  const report = {
    testedAt: new Date().toISOString(),
    workerContext: typeof DedicatedWorkerGlobalScope !== 'undefined' && globalThis instanceof DedicatedWorkerGlobalScope,
    secureContext: globalThis.isSecureContext === true,
    getDirectoryAvailable: typeof storage?.getDirectory === 'function',
    directoryOpened: false,
    testFileCreated: false,
    syncAccessHandleCreated: false,
    writeReadVerified: false,
    cleanupCompleted: false,
    error: null
  };
  let directory;
  let fileName;
  let handle;
  let accessHandle;
  try {
    if (!report.getDirectoryAvailable) throw new Error('navigator.storage.getDirectory غير متاح.');
    const root = await storage.getDirectory();
    directory = await root.getDirectoryHandle('bakry-erp-runtime-diagnostics', { create: true });
    report.directoryOpened = true;
    fileName = `opfs-access-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`;
    handle = await directory.getFileHandle(fileName, { create: true });
    report.testFileCreated = true;
    if (typeof handle.createSyncAccessHandle !== 'function') throw new Error('createSyncAccessHandle غير متاح على ملف OPFS.');
    accessHandle = await handle.createSyncAccessHandle();
    report.syncAccessHandleCreated = true;
    const payload = new TextEncoder().encode('BAKRY-OPFS-84');
    const written = accessHandle.write(payload, { at: 0 });
    accessHandle.flush();
    const readBack = new Uint8Array(payload.length);
    const readCount = accessHandle.read(readBack, { at: 0 });
    report.writeReadVerified = written === payload.length && readCount === payload.length
      && readBack.every((value, index) => value === payload[index]);
    if (!report.writeReadVerified) throw new Error('فشل اختبار الكتابة والقراءة العكسية لملف OPFS المؤقت.');
  } catch (error) {
    report.error = { name: error?.name || 'Error', message: String(error?.message || error) };
  } finally {
    try { accessHandle?.close(); } catch (_) {}
    if (directory && fileName) {
      try { await directory.removeEntry(fileName); report.cleanupCompleted = true; } catch (_) {}
    }
  }
  return report;
}
