/* Local backup snapshots and File System Access handles. */
window.MotoDB.registerModule('backups', {
async addBackupSnapshot(snapshot) {
    await this.ensureReady();
    return new Promise((resolve, reject) => {
      let request;
      try { request = this.db.transaction('backup_snapshots', 'readwrite').objectStore('backup_snapshots').add({ created_at: new Date().toISOString(), snapshot }); }
      catch (error) { reject(error); return; }
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('تعذر حفظ النسخة المحلية'));
    });
  },
  async saveBackupDirectoryHandle(handle) {
    await this.ensureReady();
    return new Promise((resolve, reject) => {
      let request;
      try { request = this.db.transaction('file_handles', 'readwrite').objectStore('file_handles').put({ key: 'backup-directory', handle }); }
      catch (error) { reject(error); return; }
      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error || new Error('تعذر حفظ مجلد النسخ الاحتياطية'));
    });
  },
  async getBackupDirectoryHandle() {
    await this.ensureReady();
    return new Promise((resolve, reject) => {
      let request;
      try { request = this.db.transaction('file_handles', 'readonly').objectStore('file_handles').get('backup-directory'); }
      catch (error) { reject(error); return; }
      request.onsuccess = () => resolve(request.result?.handle || null);
      request.onerror = () => reject(request.error || new Error('تعذر قراءة مجلد النسخ الاحتياطية'));
    });
  },
  async clearBackupDirectoryHandle() {
    await this.ensureReady();
    return new Promise((resolve, reject) => {
      let request;
      try { request = this.db.transaction('file_handles', 'readwrite').objectStore('file_handles').delete('backup-directory'); }
      catch (error) { reject(error); return; }
      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error || new Error('تعذر إزالة مجلد النسخ الاحتياطية'));
    });
  },
  async saveLocalPreference(key, value) {
    await this.ensureReady();
    const safeKey = `local-pref:${String(key || '').trim()}`;
    if (safeKey === 'local-pref:') throw new Error('مفتاح التفضيل المحلي غير صالح.');
    return new Promise((resolve, reject) => {
      let request;
      try { request = this.db.transaction('file_handles', 'readwrite').objectStore('file_handles').put({ key: safeKey, value: String(value ?? '') }); }
      catch (error) { reject(error); return; }
      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error || new Error('تعذر حفظ التفضيل المحلي الدائم.'));
    });
  },
  async getLocalPreference(key) {
    await this.ensureReady();
    const safeKey = `local-pref:${String(key || '').trim()}`;
    return new Promise((resolve, reject) => {
      let request;
      try { request = this.db.transaction('file_handles', 'readonly').objectStore('file_handles').get(safeKey); }
      catch (error) { reject(error); return; }
      request.onsuccess = () => resolve(request.result?.value ?? '');
      request.onerror = () => reject(request.error || new Error('تعذر قراءة التفضيل المحلي الدائم.'));
    });
  },
  async deleteLocalPreference(key) {
    await this.ensureReady();
    const safeKey = `local-pref:${String(key || '').trim()}`;
    return new Promise((resolve, reject) => {
      let request;
      try { request = this.db.transaction('file_handles', 'readwrite').objectStore('file_handles').delete(safeKey); }
      catch (error) { reject(error); return; }
      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error || new Error('تعذر حذف التفضيل المحلي.'));
    });
  },
  async getBackupSnapshots() {
    await this.ensureReady();
    return new Promise((resolve, reject) => {
      let request;
      try { request = this.db.transaction('backup_snapshots', 'readonly').objectStore('backup_snapshots').getAll(); }
      catch (error) { reject(error); return; }
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('تعذر قراءة النسخ المحلية'));
    });
  },
  async pruneBackupSnapshots(keep = 5) {
    await this.ensureReady();
    const rows = await this.getBackupSnapshots();
    rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || Number(b.id || 0) - Number(a.id || 0));
    const remove = rows.slice(Math.max(1, Number(keep) || 5));
    if (!remove.length) return 0;
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = this.db.transaction('backup_snapshots', 'readwrite'); remove.forEach(row => tx.objectStore('backup_snapshots').delete(row.id)); }
      catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(remove.length);
      tx.onerror = () => reject(tx.error || new Error('تعذر تنظيف النسخ القديمة'));
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء تنظيف النسخ القديمة'));
    });
  },
  async getSnapshot(names) {
    await this.ensureReady();
    return new Promise((resolve, reject) => {
      const unique = [...new Set(names || [])];
      if (!unique.length || unique.some(name => !this.stores.includes(name))) { reject(new Error('قائمة جداول غير صالحة لقراءة اللقطة')); return; }
      let tx; const snapshot = {};
      try { tx = this.db.transaction(unique, 'readonly'); unique.forEach(name => { const request = tx.objectStore(name).getAll(); request.onsuccess = () => { snapshot[name] = request.result || []; }; }); }
      catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(snapshot);
      tx.onerror = () => reject(tx.error || new Error('فشلت قراءة لقطة البيانات'));
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء قراءة لقطة البيانات'));
    });
  }
});
