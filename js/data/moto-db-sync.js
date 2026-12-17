/* Cloud metadata and durable outbox persistence adapter. */
window.MotoDB.registerModule('sync', {
async getMeta(key) { await this.ensureReady(); const row = await this.getStorageDriver().read('cloud_meta', 'get', { key }); return row?.value ?? null; },
  async putMeta(key,value) { await this.ensureReady(); await this.getStorageDriver().execute([{ store: 'cloud_meta', method: 'put', value: { key, value } }]); return true; },
  async deleteMeta(key) { await this.ensureReady(); await this.getStorageDriver().execute([{ store: 'cloud_meta', method: 'delete', key }]); return true; },
  async getOutbox() { await this.ensureReady(); return (await this.getStorageDriver().read('cloud_outbox', 'getAll')) || []; },
  async putOutbox(operation) { await this.ensureReady(); await this.getStorageDriver().execute([{ store: 'cloud_outbox', method: 'put', value: operation }]); return true; },
  async deleteOutbox(operationUuid) { await this.ensureReady(); await this.getStorageDriver().execute([{ store: 'cloud_outbox', method: 'delete', key: operationUuid }]); return true; },
  async acknowledgeOutboxBatch(operations = [], conflictMap = {}) {
    await this.ensureReady();
    const accepted = Array.isArray(operations) ? operations.filter(operation =>
      operation && typeof operation.operation_uuid === 'string' && operation.operation_uuid
    ) : [];
    const result = await this.getStorageDriver().acknowledgeOutboxBatch(accepted, conflictMap);
    const recordStores = [...new Set(accepted.filter(operation => operation.action === 'put' && this.stores.includes(operation.store_name))
      .map(operation => operation.store_name))];
    for (const storeName of recordStores) window.App?.invalidateDataSnapshot?.(storeName);
    return result;
  },
  async rawPut(name,item) { await this.ensureReady(); const results = await this.getStorageDriver().execute([{ store: name, method: 'put', value: { ...item, id: Number(item.id) } }]); window.App?.invalidateDataSnapshot?.(name); return results[0]; },
  async rawApplyRemoteBatch(name, puts = [], deletes = []) {
    await this.ensureReady();
    if (!this.stores.includes(name)) throw new Error('جدول غير معروف: ' + name);
    const safePuts = (puts || []).filter(item => Number.isFinite(Number(item?.id)) && Number(item.id) > 0);
    const safeDeletes = [...new Set((deletes || []).map(Number).filter(id => Number.isFinite(id) && id > 0))];
    if (!safePuts.length && !safeDeletes.length) return true;
    const operations = [
      ...safeDeletes.map(key => ({ store: name, method: 'delete', key })),
      ...safePuts.map(item => ({ store: name, method: 'put', value: { ...item, id: Number(item.id) } }))
    ];
    await this.getStorageDriver().execute(operations);
    window.App?.invalidateDataSnapshot?.(name);
    return true;
  },
  async rawDelete(name,id) { await this.ensureReady(); await this.getStorageDriver().execute([{ store: name, method: 'delete', key: Number(id) }]); window.App?.invalidateDataSnapshot?.(name); return true; }
});
