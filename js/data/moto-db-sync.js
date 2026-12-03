/* Cloud metadata and durable outbox persistence adapter. */
window.MotoDB.registerModule('sync', {
async getMeta(key) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._systemStore('cloud_meta').get(key); } catch(e){reject(e);return;} r.onsuccess=()=>resolve(r.result?.value ?? null); r.onerror=()=>reject(r.error); }); },
  async putMeta(key,value) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._systemStore('cloud_meta','readwrite').put({key,value}); } catch(e){reject(e);return;} r.onsuccess=()=>resolve(true); r.onerror=()=>reject(r.error); }); },
  async deleteMeta(key) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._systemStore('cloud_meta','readwrite').delete(key); } catch(e){reject(e);return;} r.onsuccess=()=>resolve(true); r.onerror=()=>reject(r.error); }); },
  async getOutbox() { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._systemStore('cloud_outbox').getAll(); } catch(e){reject(e);return;} r.onsuccess=()=>resolve(r.result||[]); r.onerror=()=>reject(r.error); }); },
  async putOutbox(operation) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._systemStore('cloud_outbox','readwrite').put(operation); } catch(e){reject(e);return;} r.onsuccess=()=>resolve(true); r.onerror=()=>reject(r.error); }); },
  async deleteOutbox(operationUuid) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._systemStore('cloud_outbox','readwrite').delete(operationUuid); } catch(e){reject(e);return;} r.onsuccess=()=>resolve(true); r.onerror=()=>reject(r.error); }); },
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
  async rawPut(name,item) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._store(name,'readwrite').put({...item,id:Number(item.id)}); } catch(e){reject(e);return;} r.onsuccess=()=>{ window.App?.invalidateDataSnapshot?.(name); resolve(r.result); }; r.onerror=()=>reject(r.error); }); },
  async rawApplyRemoteBatch(name, puts = [], deletes = []) {
    await this.ensureReady();
    if (!this.stores.includes(name)) throw new Error('جدول غير معروف: ' + name);
    const safePuts = (puts || []).filter(item => Number.isFinite(Number(item?.id)) && Number(item.id) > 0);
    const safeDeletes = [...new Set((deletes || []).map(Number).filter(id => Number.isFinite(id) && id > 0))];
    if (!safePuts.length && !safeDeletes.length) return true;
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = this.db.transaction(name, 'readwrite');
        const store = tx.objectStore(name);
        safeDeletes.forEach(id => store.delete(id));
        safePuts.forEach(item => store.put({ ...item, id: Number(item.id) }));
      } catch (error) { reject(error); return; }
      tx.oncomplete = () => { window.App?.invalidateDataSnapshot?.(name); resolve(true); };
      tx.onerror = () => reject(tx.error || new Error('فشل تطبيق دفعة المزامنة المحلية.'));
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء دفعة المزامنة المحلية.'));
    });
  },
  async rawDelete(name,id) { await this.ensureReady(); return new Promise((resolve,reject)=>{ let r; try { r=this._store(name,'readwrite').delete(Number(id)); } catch(e){reject(e);return;} r.onsuccess=()=>{ window.App?.invalidateDataSnapshot?.(name); resolve(true); }; r.onerror=()=>reject(r.error); }); }
});
