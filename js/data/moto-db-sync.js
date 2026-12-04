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
    const recordStores = [...new Set(accepted
      .filter(operation => operation.action === 'put' && this.stores.includes(operation.store_name))
      .map(operation => operation.store_name))];
    const transactionStores = [...new Set(['cloud_outbox', 'cloud_meta', ...recordStores])];

    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = this.db.transaction(transactionStores, 'readwrite');
        const outbox = tx.objectStore('cloud_outbox');
        const meta = tx.objectStore('cloud_meta');
        for (const operation of accepted) {
          outbox.delete(operation.operation_uuid);
          if (operation.action !== 'put' || !this.stores.includes(operation.store_name)) continue;
          const id = Number(operation.record_data?.id);
          if (!Number.isSafeInteger(id) || id <= 0) continue;
          const store = tx.objectStore(operation.store_name);
          const request = store.get(id);
          request.onsuccess = () => {
            const current = request.result;
            if (!current || current._cloudUuid !== operation.record_uuid) return;
            const nextRevision = Math.max(
              Number(current._cloudRevision) || 0,
              Math.max(0, Number(operation.base_revision) || 0) + 1
            );
            store.put({ ...current, _cloudRevision: nextRevision });
          };
          request.onerror = () => { try { tx.abort(); } catch (_) {} };
        }
        meta.put({ key: 'cloud_sync_conflicts', value: JSON.stringify(conflictMap && typeof conflictMap === 'object' ? conflictMap : {}) });
      } catch (error) { reject(error); return; }
      tx.oncomplete = () => {
        for (const storeName of recordStores) window.App?.invalidateDataSnapshot?.(storeName);
        resolve({ acknowledged: accepted.length });
      };
      tx.onerror = () => reject(tx.error || new Error('فشل اعتماد دفعة المزامنة محليًا. ستبقى العمليات قابلة لإعادة المحاولة.'));
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء اعتماد دفعة المزامنة محليًا. ستبقى العمليات قابلة لإعادة المحاولة.'));
    });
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
