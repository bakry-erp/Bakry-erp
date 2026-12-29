/* Verified local snapshot creation. Keeps the previous good snapshot until the new one verifies. */
(() => {
  const FORMAT = 'bakry-erp-local-backup';
  const FORMAT_VERSION = 2;
  const MAX_DIGEST_BYTES = 160 * 1024 * 1024;

  function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  }

  async function digestOnMainThread(payload, maxBytes = 32 * 1024 * 1024) {
    if (!globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') {
      throw new Error('المتصفح لا يدعم فحص سلامة النسخة SHA-256؛ احتفظنا بالنسخة السابقة دون استبدالها.');
    }
    const encoded = new TextEncoder().encode(canonical(payload));
    if (encoded.byteLength > maxBytes) {
      throw new Error('تعذر تشغيل فحص النسخة في الخلفية بهذا المتصفح؛ احتفظنا بالنسخة السابقة دون استبدالها.');
    }
    const hash = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function digest(payload) {
    if (!globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') {
      throw new Error('المتصفح لا يدعم فحص سلامة النسخة SHA-256؛ احتفظنا بالنسخة السابقة دون استبدالها.');
    }
    const workerUrl = globalThis.document?.baseURI
      ? new URL('js/backup/local-backup-hash-worker.js?v=9.4.18-r62-hf62', globalThis.document.baseURI)
      : null;
    if (typeof globalThis.Worker === 'function' && workerUrl) {
      try {
        return await new Promise((resolve, reject) => {
          const worker = new globalThis.Worker(workerUrl);
          const timeout = setTimeout(() => { worker.terminate(); reject(new Error('انتهت مهلة فحص النسخة الاحتياطية.')); }, 90000);
          worker.onmessage = event => {
            clearTimeout(timeout);
            worker.terminate();
            if (event.data?.ok && /^[a-f0-9]{64}$/i.test(String(event.data.hash || ''))) resolve(event.data.hash);
            else reject(new Error(event.data?.error || 'فشل فحص سلامة النسخة في الخلفية.'));
          };
          worker.onerror = event => {
            clearTimeout(timeout);
            worker.terminate();
            reject(new Error(event?.message || 'تعذر تشغيل عامل فحص النسخ الاحتياطية.'));
          };
          worker.postMessage(payload);
        });
      } catch (error) {
        console.warn('Bakry backup hash worker unavailable; using a small-payload fallback.', error);
      }
    }
    return digestOnMainThread(payload);
  }

  function makeCounts(stores, pending) {
    const recordCounts = {};
    for (const [name, rows] of Object.entries(stores || {})) recordCounts[name] = Array.isArray(rows) ? rows.length : -1;
    return { record_counts: recordCounts, total_records: Object.values(recordCounts).reduce((sum, count) => sum + Math.max(0, count), 0), pending_operations: Array.isArray(pending) ? pending.length : -1 };
  }

  async function verifySnapshot(snapshot) {
    if (!snapshot || snapshot.format !== FORMAT || snapshot.format_version !== FORMAT_VERSION || !snapshot.stores || !Array.isArray(snapshot.pending_cloud_operations)) {
      return { ok: false, reason: 'invalid_snapshot_shape' };
    }
    const actualCounts = makeCounts(snapshot.stores, snapshot.pending_cloud_operations);
    const expectedCounts = snapshot.integrity?.counts;
    if (!expectedCounts || canonical(actualCounts) !== canonical(expectedCounts)) return { ok: false, reason: 'count_mismatch' };
    try {
      const calculated = await digest({ stores: snapshot.stores, pending_cloud_operations: snapshot.pending_cloud_operations });
      return calculated === snapshot.integrity.sha256
        ? { ok: true, sha256: calculated, counts: actualCounts }
        : { ok: false, reason: 'checksum_mismatch' };
    } catch (error) { return { ok: false, reason: 'checksum_unavailable', message: String(error?.message || error) }; }
  }

  async function createVerifiedSnapshot({ tenant = null, branding = null, branches = [], uiPreferences = null, now = new Date() } = {}) {
    await MotoDB.ensureReady();
    const stores = await MotoDB.getSnapshot(MotoDB.stores);
    const pending = await MotoDB.getOutbox();
    const payload = { stores, pending_cloud_operations: pending };
    const sha256 = await digest(payload);
    const snapshot = {
      format: FORMAT,
      format_version: FORMAT_VERSION,
      created_at: now.toISOString(),
      tenant: tenant ? { id: tenant.id || null, slug: tenant.slug || '', name: tenant.name || '' } : null,
      branding: branding && typeof branding === 'object' ? { ...branding } : null,
      branches: Array.isArray(branches) ? [...branches] : [],
      ui_preferences: uiPreferences || null,
      stores,
      pending_cloud_operations: pending,
      integrity: { algorithm: 'SHA-256', sha256, counts: makeCounts(stores, pending) }
    };

    // Verify the full snapshot in memory, then keep only a compact manifest in the
    // operational SQLite database. The full JSON artifact is written separately by
    // the settings backup flow; embedding a second full copy inside the DB inflated
    // every .sqlite export and accumulated free pages after pruning.
    const verification = await verifySnapshot(snapshot);
    if (!verification.ok) throw new Error(`فشل التحقق من النسخة الجديدة (${verification.reason || 'unknown'}). احتفظنا بالنسخة السابقة ولم نحذفها.`);
    const createdAt = now.toISOString();
    const manifest = {
      backup_kind: 'verified-manifest-only',
      format: snapshot.format,
      format_version: snapshot.format_version,
      created_at: createdAt,
      integrity: { algorithm: 'SHA-256', sha256, counts: verification.counts },
      store_names: Object.keys(stores || {})
    };
    // The manifest contains no customer, sale, installment, or audit row bodies.
    const id = await MotoDB.addBackupSnapshot(manifest);
    const storedRows = await MotoDB.getBackupSnapshots();
    const stored = storedRows.find(row => Number(row.id) === Number(id));
    const persisted = stored?.snapshot;
    if (!persisted || persisted.backup_kind !== manifest.backup_kind || persisted.integrity?.sha256 !== sha256 || canonical(persisted.integrity?.counts) !== canonical(verification.counts)) {
      throw new Error('فشل التحقق من بيان النسخة الاحتياطية داخل SQLite؛ لم نعتمد النسخة الجديدة.');
    }
    let pruned = 0;
    let pruneWarning = '';
    try { pruned = await MotoDB.pruneBackupSnapshots(1); }
    catch (error) { pruneWarning = String(error?.message || error); }
    return { id, created_at: createdAt, snapshot, manifest, verification, pruned, prune_warning: pruneWarning };
  }

  window.BakryLocalBackupEngine = Object.freeze({ createVerifiedSnapshot, verifySnapshot, version: FORMAT_VERSION });
})();
