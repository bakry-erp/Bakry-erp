/* Read-only sync/outbox/conflict diagnostics. Record payloads and credentials are never exported. */
(() => {
  const VERSION = '1.0.0';
  const isoOrNull = value => {
    const date = value ? new Date(value) : null;
    return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  };
  const safeText = (value, max = 80) => String(value ?? '').replace(/[\r\n\t]/g, ' ').slice(0, max);

  async function countStores(names) {
    const db = await MotoDB.ensureReady();
    return new Promise((resolve, reject) => {
      let tx;
      const counts = {};
      try {
        tx = db.transaction(names, 'readonly');
        for (const name of names) {
          const request = tx.objectStore(name).count();
          request.onsuccess = () => { counts[name] = Number(request.result) || 0; };
          request.onerror = () => { try { tx.abort(); } catch (_) {} };
        }
      } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(counts);
      tx.onerror = () => reject(tx.error || new Error('تعذر حساب أحجام جداول التخزين المحلي.'));
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء فحص أحجام التخزين المحلي.'));
    });
  }

  function summarize(outbox, conflictMap, { tenantId = '', deviceId = '' } = {}) {
    const rows = Array.isArray(outbox) ? outbox : [];
    const conflicts = conflictMap && typeof conflictMap === 'object' ? conflictMap : {};
    const operationMap = new Map(rows.map(op => [String(op.operation_uuid || ''), op]));
    const byStore = {};
    const byAction = {};
    const byIdentity = { missing_tenant: 0, missing_device: 0, tenant_mismatch: 0, device_mismatch: 0, invalid_mode: 0 };
    const recordGroups = new Map();
    const now = Date.now();
    let oldest = null;
    let invalidRows = 0;

    for (const op of rows) {
      const store = safeText(op.store_name || 'unknown', 48);
      const action = safeText(op.action || 'unknown', 16);
      byStore[store] = (byStore[store] || 0) + 1;
      byAction[action] = (byAction[action] || 0) + 1;
      if (!op.operation_uuid || !op.record_uuid || !op.store_name || !Number.isInteger(Number(op.base_revision))) invalidRows++;
      if (!op.tenant_id) byIdentity.missing_tenant++;
      else if (tenantId && String(op.tenant_id).toLowerCase() !== tenantId) byIdentity.tenant_mismatch++;
      if (!op.device_id) byIdentity.missing_device++;
      else if (deviceId && String(op.device_id).toLowerCase() !== deviceId) byIdentity.device_mismatch++;
      if (!['primary', 'cloud_only'].includes(String(op.device_mode || ''))) byIdentity.invalid_mode++;
      const groupKey = `${store}:${String(op.record_uuid || '')}`;
      recordGroups.set(groupKey, (recordGroups.get(groupKey) || 0) + 1);
      const createdAt = isoOrNull(op.created_at);
      if (createdAt && (!oldest || createdAt < oldest)) oldest = createdAt;
    }

    const conflictDetails = [];
    const conflictsByStore = {};
    let orphanConflicts = 0;
    for (const [operationId, conflict] of Object.entries(conflicts)) {
      const op = operationMap.get(operationId);
      const store = safeText(op?.store_name || conflict?.store_name || 'unknown', 48);
      conflictsByStore[store] = (conflictsByStore[store] || 0) + 1;
      const exists = Boolean(op);
      if (!exists) orphanConflicts++;
      conflictDetails.push({
        operation_uuid: safeText(operationId, 64),
        record_uuid: safeText(op?.record_uuid || conflict?.record_uuid || '', 64),
        store_name: store,
        action: safeText(op?.action || '', 16),
        base_revision: Number.isFinite(Number(op?.base_revision)) ? Number(op.base_revision) : null,
        server_revision: Number.isFinite(Number(conflict?.server_revision)) ? Number(conflict.server_revision) : null,
        client_base_revision: Number.isFinite(Number(conflict?.client_base_revision)) ? Number(conflict.client_base_revision) : null,
        conflict_type: safeText(conflict?.conflict_type || 'revision_mismatch_or_unknown', 48),
        detected_at: isoOrNull(conflict?.detected_at),
        operation_still_queued: exists,
        base_snapshot_available: Boolean(op?.base_record_data),
        automatic_merge_eligible: false
      });
    }

    const repeatedRecords = [...recordGroups.entries()]
      .filter(([, count]) => count > 1)
      .map(([key, count]) => {
        const split = key.indexOf(':');
        return { store_name: key.slice(0, split), record_uuid: key.slice(split + 1), pending_operations: count };
      });

    let newestMs = null;
    for (const op of rows) {
      if (!op.created_at) continue;
      const time = new Date(op.created_at).getTime();
      if (Number.isFinite(time) && (newestMs === null || time > newestMs)) newestMs = time;
    }
    const newest = newestMs === null ? null : new Date(newestMs).toISOString();
    const oldestPendingMs = oldest ? Math.max(0, now - new Date(oldest).getTime()) : 0;

    return {
      outbox: {
        total: rows.length,
        by_store: byStore,
        by_action: byAction,
        by_identity_issue: byIdentity,
        invalid_rows: invalidRows,
        repeated_record_groups: repeatedRecords.length,
        repeated_record_details: repeatedRecords.slice(0, 250),
        oldest_created_at: oldest,
        newest_created_at: newest,
        oldest_age_hours: Math.round(oldestPendingMs / 3600000 * 10) / 10
      },
      conflicts: {
        total: Object.keys(conflicts).length,
        by_store: conflictsByStore,
        orphan_conflicts: orphanConflicts,
        details: conflictDetails.sort((a, b) => String(a.detected_at || '').localeCompare(String(b.detected_at || '')))
      }
    };
  }

  async function collect() {
    await MotoDB.ensureReady();
    const [outbox, conflictMap, storeCounts, backupCount] = await Promise.all([
      MotoDB.getOutbox(),
      window.CloudSync?.getConflictMap?.().catch(() => ({})) || Promise.resolve({}),
      countStores(MotoDB.stores),
      countStores(['backup_snapshots']).then(value => value.backup_snapshots || 0).catch(() => null)
    ]);
    const tenantId = String(window.CloudSync?.tenant?.id || await MotoDB.getMeta('tenant_partition_id').catch(() => '') || '').trim().toLowerCase();
    let deviceId = '';
    try { deviceId = String(window.CloudSync?.getDeviceIdentity?.() || '').trim().toLowerCase(); } catch (_) {}
    const retry = await MotoDB.getMeta('cloud_sync_retry_state').catch(() => null);
    const lastBackupAt = await MotoDB.getMeta('bakry_local_backup_last_at').catch(() => null);
    const analysis = summarize(outbox, conflictMap, { tenantId, deviceId });
    return {
      product: 'Bakry ERP',
      report_type: 'read_only_sync_forensics',
      report_version: VERSION,
      generated_at: new Date().toISOString(),
      privacy: 'لا يحتوي التقرير على بيانات العملاء أو أرقام الهواتف أو مبالغ المعاملات أو كلمات المرور أو رموز الجلسات أو محتوى السجلات.',
      tenant: {
        active_cloud_session: Boolean(window.CloudSync?.isActive?.()),
        tenant_id_suffix: tenantId ? tenantId.slice(-8) : null,
        partition_matches_session: !window.CloudSync?.tenant?.id || tenantId === String(window.CloudSync.tenant.id).toLowerCase(),
        device_identity_present: Boolean(deviceId),
        device_mode: safeText(window.CloudSync?.deviceMode || await MotoDB.getMeta('cloud_device_mode').catch(() => ''), 24)
      },
      runtime: {
        initial_sync_ready: Boolean(window.CloudSync?.initialSyncReady),
        pending_outbox_count: outbox.length,
        displayed_pending_count: Number(window.__bakryPendingCount) || 0,
        blocked_outbox_count: Number(window.CloudSync?.blockedOutboxCount) || 0,
        displayed_conflict_count: Number(window.CloudSync?.syncConflictCount) || 0,
        retry_state: retry && typeof retry === 'object' ? {
          failures: Number(retry.failures) || 0,
          retry_at: isoOrNull(retry.retryAt),
          last_code: safeText(retry.lastCode || '', 80),
          last_status: Number(retry.lastStatus) || 0
        } : null,
        last_synced_at: isoOrNull(window.CloudSync?.lastSyncedAt)
      },
      local_storage: {
        database_name: safeText(MotoDB.dbName || '', 80),
        record_counts: storeCounts,
        backup_snapshot_count: backupCount,
        last_local_backup_at: isoOrNull(lastBackupAt)
      },
      ...analysis,
      safety: {
        report_is_read_only: true,
        outbox_was_modified: false,
        conflicts_were_modified: false,
        automatic_conflict_resolution_performed: false,
        reason_existing_conflicts_need_a_three_way_base_snapshot: 'لا يوجد في عناصر Outbox القديمة لقطة أساس موثوقة تكفي لتمييز تعديلات الجهاز عن تعديلات السحابة؛ لذلك لم يُقترح دمج تلقائي.'
      }
    };
  }

  function download(report) {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    anchor.download = `Bakry_Sync_Audit_${stamp}.json`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return anchor.download;
  }

  window.BakrySyncAudit = Object.freeze({ collect, summarize, download, version: VERSION });
})();
