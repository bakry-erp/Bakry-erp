/* Local backup snapshots and File System Access handles. */
window.MotoDB.registerModule('backups', {
async addBackupSnapshot(snapshot) {
    await this.ensureReady();
    const results = await this.getStorageDriver().execute([{ store: 'backup_snapshots', method: 'add', value: { created_at: new Date().toISOString(), snapshot } }]);
    return results[0];
  },
  async saveBackupDirectoryHandle(handle) {
    await this.ensureReady();
    await this.getStorageDriver().execute([{ store: 'file_handles', method: 'put', value: { key: 'backup-directory', handle } }]);
    return true;
  },
  async getBackupDirectoryHandle() {
    await this.ensureReady();
    const row = await this.getStorageDriver().read('file_handles', 'get', { key: 'backup-directory' });
    return row?.handle || null;
  },
  async clearBackupDirectoryHandle() {
    await this.ensureReady();
    await this.getStorageDriver().execute([{ store: 'file_handles', method: 'delete', key: 'backup-directory' }]);
    return true;
  },
  async saveLocalPreference(key, value) {
    await this.ensureReady();
    const safeKey = `local-pref:${String(key || '').trim()}`;
    if (safeKey === 'local-pref:') throw new Error('مفتاح التفضيل المحلي غير صالح.');
    await this.getStorageDriver().execute([{ store: 'file_handles', method: 'put', value: { key: safeKey, value: String(value ?? '') } }]);
    return true;
  },
  async getLocalPreference(key) {
    await this.ensureReady();
    const safeKey = `local-pref:${String(key || '').trim()}`;
    const row = await this.getStorageDriver().read('file_handles', 'get', { key: safeKey });
    return row?.value ?? '';
  },
  async deleteLocalPreference(key) {
    await this.ensureReady();
    const safeKey = `local-pref:${String(key || '').trim()}`;
    await this.getStorageDriver().execute([{ store: 'file_handles', method: 'delete', key: safeKey }]);
    return true;
  },
  async getBackupSnapshots() {
    await this.ensureReady();
    return (await this.getStorageDriver().read('backup_snapshots', 'getAll')) || [];
  },
  async pruneBackupSnapshots(keep = 5) {
    await this.ensureReady();
    const rows = await this.getBackupSnapshots();
    rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || Number(b.id || 0) - Number(a.id || 0));
    const remove = rows.slice(Math.max(1, Number(keep) || 5));
    if (!remove.length) return 0;
    await this.getStorageDriver().execute(remove.map(row => ({ store: 'backup_snapshots', method: 'delete', key: row.id })));
    return remove.length;
  },
  async getSnapshot(names) {
    await this.ensureReady();
    const unique = [...new Set(names || [])];
    if (!unique.length || unique.some(name => !this.stores.includes(name))) throw new Error('قائمة جداول غير صالحة لقراءة اللقطة');
    return this.getStorageDriver().snapshot(unique);
  }
});
