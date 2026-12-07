/* IndexedDB lifecycle, schema versioning, safe open/close coordination. */
window.MotoDB.registerModule('core', {
dbName: 'bakry_erp_local',
  version: 8,
  stores: ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','audit_logs','branches','defaults','traffic','notifications','collection_notes','outgoing_records'],
  db: null,
  initPromise: null,
  storageDriver: null,
  getStorageDriver() {
    if (!this.db) throw new Error('قاعدة البيانات المحلية غير جاهزة لإنشاء موصل التخزين.');
    if (!window.MotoDBStorageAdapter || typeof window.MotoDBStorageAdapter.createIndexedDbDriver !== 'function') {
      throw new Error('طبقة موصل التخزين غير محملة؛ أعد تحميل البرنامج. لم يتم تغيير قاعدة البيانات.');
    }
    if (!this.storageDriver || this.storageDriver.database !== this.db) {
      this.storageDriver = window.MotoDBStorageAdapter.createIndexedDbDriver(this.db);
    }
    return this.storageDriver;
  },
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
          this.storageDriver = null;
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
      this.storageDriver = null;
      this.db.onversionchange = () => {
        try { this.db?.close(); } catch (_) {}
        this.db = null;
        this.storageDriver = null;
        this.initPromise = null;
      };
      this.db.onclose = () => {
        this.db = null;
        this.storageDriver = null;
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
  async _switchDatabaseName(nextName) {
    if (!nextName || typeof nextName !== 'string') throw new Error('اسم قاعدة البيانات المحلية غير صالح.');
    if (this.dbName === nextName && this._isDatabaseUsable()) return this.db;
    try { this.db?.close(); } catch (_) {}
    this.db = null;
    this.storageDriver = null;
    this.initPromise = null;
    this._initGeneration = (this._initGeneration || 0) + 1;
    this.dbName = nextName;
    return this.ensureReady();
  },
  async selectTenantPartition(tenantId, remoteDataGeneration = 1) {
    const id = String(tenantId || '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('معرّف المنشأة غير صالح؛ أوقفنا اختيار قاعدة بياناتها لحماية البيانات.');
    }
    const baseName = 'bakry_erp_local';
    const targetName = `${baseName}_tenant_${id.replace(/-/g, '')}`;
    // Never bulk-copy V9.3.15's shared database into a tenant partition. Its
    // cloud_tenant_id marker was mutable and cannot prove every local row came
    // from that tenant. Keep it untouched for controlled/manual recovery.
    await this._switchDatabaseName(targetName);
    const existingPartition = await this.getMeta('tenant_partition_id').catch(() => null);
    const savedCloudTenant = await this.getMeta('cloud_tenant_id').catch(() => null);
    if ((existingPartition && String(existingPartition).toLowerCase() !== id) ||
        (savedCloudTenant && String(savedCloudTenant).toLowerCase() !== id)) {
      throw new Error('قاعدة البيانات المحلية مرتبطة بمعرّف منشأة مختلف. أوقفنا الدخول لمنع اختلاط بيانات المنشآت.');
    }

    // A verified remote generation increase means the owner explicitly cleared
    // this tenant's operational records from another device. Clear only this
    // UUID-scoped local replica (clearAll preserves audit_logs, backup snapshots,
    // file handles and the tenant identity markers) so stale outbox rows cannot
    // repopulate data that the owner intentionally removed. Never accept rollback.
    const savedGeneration = await this.getMeta('cloud_data_generation').catch(() => null);
    const remoteGeneration = Math.max(1, Number(remoteDataGeneration) || 1);
    const partitionIsVerified = Boolean(existingPartition || savedCloudTenant);
    const hasSavedGeneration = savedGeneration !== null && savedGeneration !== undefined && String(savedGeneration) !== '' && Number.isFinite(Number(savedGeneration));
    if (partitionIsVerified && hasSavedGeneration && remoteGeneration < Number(savedGeneration)) {
      throw new Error('جيل بيانات السيرفر أقدم من النسخة المحلية؛ أوقفنا الدخول دون حذف بياناتك لحمايتها.');
    }
    if (partitionIsVerified && ((hasSavedGeneration && remoteGeneration > Number(savedGeneration)) || (!hasSavedGeneration && remoteGeneration > 1))) {
      await this.clearAll();
      await this.putMeta('cloud_data_generation', String(remoteGeneration));
    }

    if (!existingPartition && !savedCloudTenant) {
      const snapshot = await this.getSnapshot(this.stores);
      const rowCount = Object.values(snapshot).reduce((total, rows) => total + rows.length, 0);
      const outboxCount = (await this.getOutbox()).length;
      if (rowCount || outboxCount) {
        // A generation greater than 1 proves the server admin explicitly reset
        // this tenant's data. Its UUID-scoped partition can now be safely cleaned
        // instead of blocking the tenant from signing in after an older clear.
        if (Number(remoteDataGeneration) > 1) await this.clearAll();
        else throw new Error('قاعدة بيانات المنشأة تحتوي سجلات دون معرّف مالك موثوق. لم نربطها تلقائيًا بأي منشأة؛ راجع النسخة القديمة قبل المتابعة.');
      }
    }
    await this.putMeta('tenant_partition_id', id);
    return { dbName: this.dbName, tenantId: id, migratedLegacyData: false, legacyDatabasePreserved: true };
  },
  async selectLocalPartition() {
    const baseName = 'bakry_erp_local';
    // Prefer the original unassigned local database so a user who had local-only
    // work before enabling cloud mode can still reach it after leaving a tenant.
    // If that database is already marked as a cloud tenant, isolate offline work.
    if (this.dbName !== baseName) await this._switchDatabaseName(baseName);
    const previousTenant = await this.getMeta('cloud_tenant_id').catch(() => null);
    const previousPartition = await this.getMeta('tenant_partition_id').catch(() => null);
    if (previousTenant || previousPartition) {
      await this._switchDatabaseName(`${baseName}_offline`);
      const offlineTenant = await this.getMeta('cloud_tenant_id').catch(() => null);
      const offlinePartition = await this.getMeta('tenant_partition_id').catch(() => null);
      if (offlineTenant || offlinePartition) {
        throw new Error('قاعدة البيانات المحلية الاحتياطية مرتبطة بمنشأة سحابية. أوقفنا الدخول المحلي لحماية بيانات المنشآت.');
      }
    }
    return { dbName: this.dbName, localOnly: true };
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
