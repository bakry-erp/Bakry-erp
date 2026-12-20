/* Bakry ERP — SQLite-only local business storage lifecycle. Legacy IndexedDB business databases are never opened or modified. */
window.MotoDB.registerModule('core', {
  dbName: 'bakry_erp_clean_local_v1.sqlite',
  version: 5,
  stores: ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','audit_logs','branches','defaults','traffic','notifications','collection_notes','outgoing_records','purchases','purchase_items','sale_guarantors','cases_records'],
  db: null,
  initPromise: null,
  storageDriver: null,
  _sqliteReady: false,
  getStorageDriver() {
    if (!this._sqliteReady || !this.db) throw new Error('محرك SQLite المحلي غير جاهز.');
    if (!window.MotoDBStorageAdapter || typeof window.MotoDBStorageAdapter.createSqliteDriver !== 'function') {
      throw new Error('موصل SQLite غير محمل؛ لم يتم استخدام أي محرك بديل.');
    }
    if (!this.storageDriver || this.storageDriver.databaseName !== this.dbName || this.storageDriver._closed) {
      this.storageDriver = window.MotoDBStorageAdapter.createSqliteDriver({ databaseName: this.dbName, bridge: window.BakrySQLiteBridge });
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
    if (this._isDatabaseUsable()) return Promise.resolve(true);
    if (this.initPromise) return this.initPromise;
    const bridge = window.BakrySQLiteBridge;
    if (!bridge || typeof bridge.connect !== 'function' || typeof bridge.openCleanDatabase !== 'function') {
      return Promise.reject(new Error('محرك SQLite WASM المحلي غير محمل. لم يتم فتح IndexedDB أو تشغيل محرك بديل.'));
    }
    this.initPromise = (async () => {
      try {
        await bridge.connect();
        const state = bridge.status?.() || {};
        const nativeReady = state.desktopNative === true && state.nativeReady === true
          && state.workerType === 'LocalFastAPI' && state.sourceEngine === 'SQLite Native/Python';
        const browserReady = (state.originLockHeld === true || state.sharedOwnerConnected === true)
          && state.sourceEngine === 'SQLite WASM/OPFS';
        if (state.connected !== true || (!nativeReady && !browserReady) || state.liveWritesEnabled !== true) {
          throw new Error('لم يتم تأكيد اتصال محرك SQLite المحلي أو صلاحية الكتابة.');
        }
        const opened = await bridge.openCleanDatabase();
        const afterOpen = bridge.status?.() || {};
        if (opened?.opened !== true || opened.databaseName !== this.dbName || opened.liveWritesEnabled !== true || Number(opened.schemaVersion) < this.version
          || afterOpen.connected !== true || afterOpen.businessDatabaseOpen !== true || afterOpen.operationalDatabaseName !== this.dbName) {
          throw new Error('لم يتم فتح قاعدة SQLite التشغيلية النظيفة أو أن اتصال العامل/مخطط القاعدة غير مكتمل.');
        }
        const startupCheck = await bridge.request('database-startup-check', { databaseName: this.dbName }, 30000);
        if (startupCheck?.passed !== true || startupCheck.quickCheck !== 'ok') {
          throw new Error(`فشل فحص بدء التشغيل السريع لقاعدة SQLite: ${startupCheck?.quickCheck || 'نتيجة غير معروفة'}.`);
        }
        this.db = Object.freeze({ name: this.dbName, version: Number(opened.schemaVersion), engine: nativeReady ? 'sqlite-native' : 'sqlite-opfs' });
        this.storageDriver = null;
        this._sqliteReady = true;
        // Force the adapter to open the same canonical SQLite file now, not lazily on a later page action.
        await this.getStorageDriver().initialize();
        return true;
      } catch (error) {
        this.db = null;
        this.storageDriver = null;
        this._sqliteReady = false;
        throw error;
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  },
  _describeOpenError(error) {
    return new Error(error?.message || 'تعذر تشغيل محرك SQLite المحلي.');
  },
  _isDatabaseUsable() {
    const state = window.BakrySQLiteBridge?.status?.() || {};
    const nativeReady = state.desktopNative === true && state.nativeReady === true
      && state.workerType === 'LocalFastAPI' && state.sourceEngine === 'SQLite Native/Python';
    const browserReady = (state.originLockHeld === true || state.sharedOwnerConnected === true)
      && state.sourceEngine === 'SQLite WASM/OPFS';
    return Boolean(this._sqliteReady && this.db && this.db.name === this.dbName
      && state.connected === true && (nativeReady || browserReady) && state.liveWritesEnabled === true
      && state.businessDatabaseOpen === true && state.operationalDatabaseName === this.dbName);
  },
  async _switchDatabaseName(nextName) {
    if (String(nextName || '') !== this.dbName) throw new Error('الوضع المحلي يستخدم قاعدة SQLite واحدة مستقلة؛ تم تعطيل تقسيم قواعد المنشآت.');
    await this.ensureReady();
    return this.db;
  },
  async selectTenantPartition() {
    throw new Error('تسجيل الدخول السحابي وتقسيم قواعد المنشآت معطلان في إصدار SQLite المحلي فقط.');
  },
  async selectLocalPartition() {
    await this.ensureReady();
    return { dbName: this.dbName, localOnly: true, engine: 'SQLite' };
  },
  async ensureReady() {
    if (!this._isDatabaseUsable()) await this.init();
    if (!this._isDatabaseUsable()) throw new Error('تعذر تشغيل قاعدة SQLite المحلية. لم يتم التحويل إلى IndexedDB.');
    return this.db;
  },
  _store() { throw new Error('الوصول المباشر إلى كائنات قواعد البيانات غير مسموح؛ استخدم MotoDB Repository/Storage API.'); },
  _systemStore() { throw new Error('الوصول المباشر إلى مخازن النظام غير مسموح؛ استخدم MotoDB Storage API.'); }
});
