/* IndexedDB lifecycle, schema versioning, safe open/close coordination. */
window.MotoDB.registerModule('core', {
dbName: 'bakry_erp_local',
  version: 7,
  stores: ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','audit_logs','branches','defaults','traffic','notifications','collection_notes'],
  db: null,
  initPromise: null,
  makeCloudLocalId() {
    const bytes = new Uint32Array(2);
    crypto.getRandomValues(bytes);
    return (bytes[0] & 0x000fffff) * 4294967296 + bytes[1] + 1;
  },
  makeRecordUuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  },
  init() {
    if (this.db && this._isDatabaseUsable()) return Promise.resolve(true);
    if (this.initPromise) return this.initPromise;
    if (!window.indexedDB) return Promise.reject(new Error('هذا المتصفح لا يدعم التخزين المحلي IndexedDB. افتح النظام في Chrome أو متصفح حديث.'));

    let resolveInit, rejectInit;
    const promise = new Promise((resolve, reject) => { resolveInit = resolve; rejectInit = reject; });
    this.initPromise = promise;
    const attemptId = (this._initGeneration = (this._initGeneration || 0) + 1);
    let request = null;
    let settled = false;
    let overallTimer = null;
    let blockedTimer = null;

    const clearTimers = () => {
      if (overallTimer) clearTimeout(overallTimer);
      if (blockedTimer) clearTimeout(blockedTimer);
      overallTimer = blockedTimer = null;
    };
    const fail = error => {
      if (settled) return;
      settled = true;
      clearTimers();
      if (this.initPromise === promise) this.initPromise = null;
      rejectInit(error instanceof Error ? error : new Error(String(error || 'تعذر فتح قاعدة البيانات المحلية.')));
    };
    const ensureTabCoordinator = () => {
      if (this.dbChannel || typeof window.BroadcastChannel !== 'function') return;
      try {
        this.dbChannel = new window.BroadcastChannel('bakry-erp-db-control-v1');
        this.dbChannel.onmessage = event => {
          if (event.data?.type !== 'close-database-for-upgrade' || event.data?.dbName !== this.dbName) return;
          try { this.db?.close(); } catch (_) {}
          this.db = null;
          this.initPromise = null;
          try { this.dbChannel.postMessage({ type: 'database-closed', dbName: this.dbName }); } catch (_) {}
        };
      } catch (error) {
        console.warn('تعذر تشغيل قناة تنسيق تبويبات قاعدة البيانات:', error);
      }
    };

    ensureTabCoordinator();
    overallTimer = setTimeout(() => {
      fail(new Error('انتهت مهلة فتح قاعدة البيانات المحلية. أغلق تبويبات Bakry ERP القديمة ثم أعد تحميل الصفحة. لم يتم حذف أي بيانات.'));
    }, 15000);

    try {
      request = window.indexedDB.open(this.dbName, this.version);
    } catch (error) {
      fail(this._describeOpenError(error));
      return promise;
    }

    request.onupgradeneeded = () => {
      try {
        const db = request.result;
        this.stores.forEach(name => {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
        });
        if (!db.objectStoreNames.contains('cloud_meta')) db.createObjectStore('cloud_meta', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('cloud_outbox')) db.createObjectStore('cloud_outbox', { keyPath: 'operation_uuid' });
        if (!db.objectStoreNames.contains('backup_snapshots')) db.createObjectStore('backup_snapshots', { keyPath: 'id', autoIncrement: true });
        if (!db.objectStoreNames.contains('file_handles')) db.createObjectStore('file_handles', { keyPath: 'key' });
        const installStore = request.transaction.objectStore('installments');
        if (!installStore.indexNames.contains('bySaleId')) installStore.createIndex('bySaleId', 'saleId', { unique: false });
        if (!installStore.indexNames.contains('byStatus')) installStore.createIndex('byStatus', 'status', { unique: false });
        const noteStore = request.transaction.objectStore('collection_notes');
        if (!noteStore.indexNames.contains('bySaleId')) noteStore.createIndex('bySaleId', 'saleId', { unique: false });
      } catch (error) {
        fail(new Error('تعذر تجهيز جداول قاعدة البيانات المحلية دون المساس بالسجلات الموجودة: ' + (error.message || error)));
      }
    };
    request.onsuccess = () => {
      const openedDb = request.result;
      if (settled || attemptId !== this._initGeneration) {
        try { openedDb.close(); } catch (_) {}
        return;
      }
      const requiredStores = [...this.stores, 'cloud_meta', 'cloud_outbox', 'backup_snapshots', 'file_handles'];
      const missing = requiredStores.filter(name => !openedDb.objectStoreNames.contains(name));
      if (missing.length) {
        try { openedDb.close(); } catch (_) {}
        fail(new Error('قاعدة البيانات المحلية لا تحتوي على بعض الجداول المطلوبة (' + missing.join(', ') + '). لم يتم حذف أو إعادة إنشاء قاعدة البيانات. أغلق التبويبات القديمة وحدّث الصفحة.'));
        return;
      }
      settled = true;
      clearTimers();
      this.db = openedDb;
      this.db.onversionchange = () => {
        try { this.db?.close(); } catch (_) {}
        this.db = null;
        this.initPromise = null;
      };
      this.db.onclose = () => {
        this.db = null;
        this.initPromise = null;
      };
      resolveInit(true);
    };
    request.onerror = () => fail(this._describeOpenError(request.error));
    request.onblocked = () => {
      console.warn('تحديث/فتح قاعدة بيانات Bakry ERP ينتظر إغلاق تبويب أقدم.');
      try { this.dbChannel?.postMessage({ type: 'close-database-for-upgrade', dbName: this.dbName, version: this.version }); } catch (_) {}
      if (!blockedTimer) {
        blockedTimer = setTimeout(() => {
          fail(new Error('قاعدة البيانات المحلية محجوزة بواسطة تبويب قديم مفتوح. أغلق جميع تبويبات Bakry ERP الأخرى، ثم أعد تحميل الصفحة. بياناتك الحالية لم تُحذف.'));
        }, 6000);
      }
    };
    return promise;
  },
  _describeOpenError(error) {
    const name = error?.name || '';
    if (name === 'VersionError') return new Error('إصدار قاعدة البيانات المحلية أحدث من ملفات الصفحة الحالية. حدّث الصفحة وتأكد من عدم فتح نسخة قديمة من Bakry ERP.');
    if (name === 'SecurityError' || name === 'NotAllowedError') return new Error('المتصفح منع التخزين المحلي. افتح الموقع عبر HTTPS وتأكد من السماح ببيانات المواقع.');
    if (name === 'QuotaExceededError') return new Error('مساحة التخزين المحلي المتاحة غير كافية. لم يتم حذف أي بيانات.');
    if (name === 'AbortError') return new Error('أوقف المتصفح فتح قاعدة البيانات المحلية. أغلق التبويبات الأخرى ثم أعد المحاولة.');
    return new Error(error?.message || 'تعذر فتح قاعدة البيانات المحلية. أغلق التبويبات القديمة ثم أعد المحاولة.');
  },
  _isDatabaseUsable() {
    if (!this.db) return false;
    try {
      const required = [...this.stores, 'cloud_meta', 'cloud_outbox'];
      if (required.some(name => !this.db.objectStoreNames.contains(name))) return false;
      this.db.transaction('cloud_meta', 'readonly');
      return true;
    } catch (_) {
      this.db = null;
      this.initPromise = null;
      return false;
    }
  },
  async ensureReady() {
    if (!this._isDatabaseUsable()) await this.init();
    if (!this._isDatabaseUsable()) throw new Error('تعذر تشغيل قاعدة البيانات المحلية. أغلق التبويبات القديمة وأعد تحميل الصفحة.');
    return this.db;
  },
  _store(name, mode='readonly') {
    if (!this.db) throw new Error('التخزين المحلي لم يبدأ بعد');
    if (!this.stores.includes(name)) throw new Error('جدول غير معروف: ' + name);
    return this.db.transaction(name, mode).objectStore(name);
  },
  _systemStore(name, mode='readonly') {
    if (!this.db || !['cloud_meta','cloud_outbox'].includes(name)) throw new Error('مخزن النظام غير متاح');
    return this.db.transaction(name, mode).objectStore(name);
  }
});
