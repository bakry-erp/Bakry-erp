/* Permanent branch identity and cross-device record association. */
(() => {
  'use strict';
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const BRANCH_STORE = 'branches';
  const REFERENCE_STORES = ['sales', 'units'];
  const LEGACY = new Set(['فرع طنطا (الرئيسي)', 'فرع القاهرة', 'فرع الجيزة', 'فرع الحفرية']);
  let cache = [];
  let loading = null;

  const cleanName = value => String(value ?? '').trim().replace(/\s+/g, ' ');
  const uuid = () => window.MotoDB.makeRecordUuid();
  const tenantStorage = window.BakryTenantStorage || {
    isTenantPartition: () => Boolean(window.CloudSync?.tenant?.id),
    get: key => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value),
    remove: key => localStorage.removeItem(key)
  };
  const namesFromStorage = () => {
    // The old unscoped branch list can belong to another tenant. It is only
    // eligible for one-time migration into the standalone local workspace.
    if (tenantStorage.isTenantPartition()) return [];
    try {
      const parsed = JSON.parse(tenantStorage.get('motomax_branches') || '[]');
      return Array.isArray(parsed) ? [...new Set(parsed.map(cleanName).filter(name => name && !LEGACY.has(name)))] : [];
    } catch (_) { return []; }
  };
  const activeRows = rows => rows.filter(row => row?.configType === 'operating_branch' && row.name && row.active !== false && !LEGACY.has(cleanName(row.name)));

  async function ensureStableUuids(rows) {
    const normalized = [];
    for (const row of rows) {
      if (!row || row.configType !== 'operating_branch') continue;
      const stable = UUID_RE.test(String(row.branchUuid || '')) ? String(row.branchUuid) :
        UUID_RE.test(String(row._cloudUuid || '')) ? String(row._cloudUuid) : uuid();
      const cloudUuid = UUID_RE.test(String(row._cloudUuid || '')) ? String(row._cloudUuid) : stable;
      const next = { ...row, branchUuid: stable, _cloudUuid: cloudUuid, _cloudRevision: Number(row._cloudRevision) || 0 };
      if (next.branchUuid !== row.branchUuid || next._cloudUuid !== row._cloudUuid) await MotoDB.update(BRANCH_STORE, next);
      normalized.push(next);
    }
    return normalized;
  }

  async function migrateAndRepairReferences(rows) {
    const byUuid = new Map(rows.filter(row => row.branchUuid).map(row => [String(row.branchUuid), row]));
    const byHistoricalName = new Map();
    for (const row of rows) {
      const aliases = [cleanName(row.name), ...(Array.isArray(row.previousNames) ? row.previousNames.map(cleanName) : [])].filter(Boolean);
      for (const alias of aliases) {
        const existing = byHistoricalName.get(alias) || [];
        existing.push(row);
        byHistoricalName.set(alias, existing);
      }
    }
    let repaired = 0;
    for (const store of REFERENCE_STORES) {
      const records = await MotoDB.getAll(store);
      const changes = [];
      for (const record of records) {
        const existingBranchUuid = String(record.branchUuid || '');
        let branchRow = existingBranchUuid ? byUuid.get(existingBranchUuid) : null;
        if (!branchRow) {
          const candidates = byHistoricalName.get(cleanName(record.branch)) || [];
          if (candidates.length === 1) branchRow = candidates[0];
        }
        if (!branchRow) continue;
        const branchName = cleanName(branchRow.name);
        if (!branchName || !record.id) continue;
        if (existingBranchUuid !== branchRow.branchUuid || cleanName(record.branch) !== branchName) {
          changes.push({ ...record, branchUuid: branchRow.branchUuid, branch: branchName });
        }
      }
      if (changes.length) {
        await MotoDB.updateBatch(store, changes);
        repaired += changes.length;
      }
    }
    return repaired;
  }

  async function repairDirectoryReferences(rows = cache) {
    if (!rows?.length) return 0;
    await MotoDB.putMeta('branch_identity_repair_pending', 'yes');
    const repaired = await migrateAndRepairReferences(rows);
    await MotoDB.putMeta('branch_identity_migration_v1', 'done');
    await MotoDB.putMeta('branch_identity_repair_pending', 'no');
    return repaired;
  }

  async function load() {
    if (loading) return loading;
    loading = (async () => {
      // Do not turn a SQLite read error into an empty branch list.
      const dbRows = await MotoDB.getAll(BRANCH_STORE);
      let configRows = dbRows.filter(row => row?.configType === 'operating_branch' && cleanName(row.name));
      let fallbackNames = [];
      const partitionTenantId = await MotoDB.getMeta('tenant_partition_id').catch(() => null);
      const isTenantPartition = UUID_RE.test(String(partitionTenantId || ''));
      if (!configRows.length) {
        // Never seed a tenant partition from global browser storage. Cloud
        // provisioning/bootstrap supplies that tenant's own branch directory.
        const legacyNames = isTenantPartition ? [] : namesFromStorage();
        if (legacyNames.length && typeof currentRole !== 'undefined' && currentRole === 'admin' && !window.CloudSync?.isActive?.()) {
          for (const name of legacyNames) {
            const branchUuid = uuid();
            await MotoDB.add(BRANCH_STORE, { configType: 'operating_branch', name, branchUuid, active: true, previousNames: [], _cloudUuid: branchUuid });
          }
          const refreshed = await MotoDB.getAll(BRANCH_STORE);
          configRows = refreshed.filter(row => row?.configType === 'operating_branch' && cleanName(row.name));
        } else if (legacyNames.length) {
          // The standalone local workspace may keep its legacy view until an
          // admin migrates it. Cloud tenant partitions never use this fallback.
          fallbackNames = legacyNames;
        }
      }
      configRows = await ensureStableUuids(configRows);
      // Retire only known demo defaults; never delete or overwrite the user's rows.
      for (const row of configRows) {
        if (row.active !== false && LEGACY.has(cleanName(row.name))) {
          await MotoDB.update(BRANCH_STORE, { ...row, active: false });
          row.active = false;
        }
      }
      const cacheRows = configRows.map(row => ({ ...row, name: cleanName(row.name) }));
      const migrationDone = await MotoDB.getMeta('branch_identity_migration_v1');
      const repairPending = await MotoDB.getMeta('branch_identity_repair_pending');
      if (configRows.length && (migrationDone !== 'done' || repairPending === 'yes')) {
        await repairDirectoryReferences(cacheRows);
      }
      cache = cacheRows;
      const canonicalNames = [...new Set(activeRows(cache).map(row => row.name))];
      const names = configRows.length ? canonicalNames : (fallbackNames.length ? fallbackNames : (isTenantPartition ? ['الفرع الرئيسي'] : []));
      if (!isTenantPartition) tenantStorage.set('motomax_branches', JSON.stringify(names));
      const localBranch = await (window.BakryLocalPreferences?.getDefaultBranch(names)
        || Promise.resolve(tenantStorage.get('motomax_local_branch') || '')).catch(() => tenantStorage.get('motomax_local_branch') || '');
      if (configRows.length && localBranch && !names.includes(localBranch)) {
        const renamedRow = configRows.find(row => row.active !== false && Array.isArray(row.previousNames) && row.previousNames.map(cleanName).includes(cleanName(localBranch)));
        if (renamedRow) {
          await window.BakryLocalPreferences?.setDefaultBranch(cleanName(renamedRow.name), names).catch(() => {});
        }
        // Do not erase an unmatched preference on a partial/initial branch read.
      }
      return { rows: activeRows(cache), allRows: cache.map(row => ({ ...row })), inactiveRows: cache.filter(row => row.active === false && !LEGACY.has(cleanName(row.name))), names, migratedReferences: true };
    })().finally(() => { loading = null; });
    return loading;
  }

  async function refreshCache() {
    const rows = await MotoDB.getAll(BRANCH_STORE);
    cache = await ensureStableUuids(rows.filter(row => row?.configType === 'operating_branch' && cleanName(row.name)));
    return cache;
  }

  function uuidForName(name) {
    const target = cleanName(name);
    const row = cache.find(item => item.active !== false && cleanName(item.name) === target);
    return row?.branchUuid || null;
  }

  function matchesBranch(record, branchName) {
    const targetName = cleanName(branchName).toLocaleLowerCase();
    if (!targetName) return false;
    const target = cache.find(item => item.active !== false &&
      cleanName(item.name).toLocaleLowerCase() === targetName);
    if (!target) return cleanName(record?.branch).toLocaleLowerCase() === targetName ||
      cleanName(record?.branchName).toLocaleLowerCase() === targetName;
    const aliases = new Set([cleanName(target.name), ...(target.previousNames || []).map(cleanName)].filter(Boolean)
      .map(value => value.toLocaleLowerCase()));
    const identifiers = [record?.branchUuid, record?.branch_uuid, record?.branchId, record?.branch_id,
      record?.branch, record?.branchName].map(value => cleanName(value).toLocaleLowerCase()).filter(Boolean);
    return identifiers.some(value => aliases.has(value) || value === String(target.id).toLocaleLowerCase() ||
      value === String(target.branchUuid || '').toLocaleLowerCase() ||
      value === String(target._cloudUuid || '').toLocaleLowerCase());
  }

  async function add(name) {
    const branchName = cleanName(name);
    if (!branchName) throw new Error('يرجى إدخال اسم الفرع الجديد.');
    if (LEGACY.has(branchName)) throw new Error('هذا الاسم من أسماء الفروع التجريبية القديمة؛ اختر اسم فرع مخصصًا.')
    await refreshCache();
    const duplicate = cache.find(row => cleanName(row.name).toLocaleLowerCase() === branchName.toLocaleLowerCase());
    if (duplicate) {
      if (duplicate.active === false) {
        await MotoDB.update(BRANCH_STORE, { ...duplicate, active: true });
        await refreshCache();
        await repairDirectoryReferences(cache);
        return { row: cache.find(row => row.branchUuid === duplicate.branchUuid), reactivated: true };
      }
      throw new Error('هذا الفرع موجود بالفعل.');
    }
    const branchUuid = uuid();
    const id = await MotoDB.add(BRANCH_STORE, {
      configType: 'operating_branch', name: branchName, branchUuid,
      active: true, previousNames: [], _cloudUuid: branchUuid
    });
    await refreshCache();
    await repairDirectoryReferences(cache);
    return { row: cache.find(row => row.branchUuid === branchUuid) || { id, branchUuid, name: branchName, active: true }, reactivated: false };
  }

  async function updateReferences(branchUuid, oldName, newName) {
    for (const store of REFERENCE_STORES) {
      const rows = await MotoDB.getAll(store);
      const changes = rows.filter(row => cleanName(row.branch) === oldName || String(row.branchUuid || '') === branchUuid)
        .filter(row => row.id)
        .map(row => ({ ...row, branchUuid, branch: newName }));
      if (changes.length) await MotoDB.updateBatch(store, changes);
    }
  }

  async function rename(branchUuid, newName) {
    const name = cleanName(newName);
    if (!name) throw new Error('اسم الفرع لا يمكن أن يكون فارغًا.');
    if (LEGACY.has(name)) throw new Error('هذا الاسم من أسماء الفروع التجريبية القديمة؛ اختر اسمًا آخر.')
    await refreshCache();
    const row = cache.find(item => item.branchUuid === String(branchUuid) && item.active !== false);
    if (!row) throw new Error('الفرع المطلوب تعديله غير موجود أو غير نشط.');
    const duplicate = cache.find(item => item.active !== false && item.branchUuid !== row.branchUuid && cleanName(item.name).toLocaleLowerCase() === name.toLocaleLowerCase());
    if (duplicate) throw new Error('اسم الفرع موجود بالفعل. يرجى اختيار اسم آخر.');
    const oldName = cleanName(row.name);
    if (oldName === name) return row;
    // Mark repair before touching related records so an interrupted rename is resumed.
    await MotoDB.putMeta('branch_identity_repair_pending', 'yes');
    await updateReferences(row.branchUuid, oldName, name);
    const previousNames = [...new Set([...(row.previousNames || []).map(cleanName), oldName].filter(Boolean))].slice(-20);
    await MotoDB.update(BRANCH_STORE, { ...row, name, previousNames, active: true });
    await MotoDB.putMeta('branch_identity_migration_v1', 'done');
    await MotoDB.putMeta('branch_identity_repair_pending', 'no');
    const selectedLocalBranch = await (window.BakryLocalPreferences?.getDefaultBranch() || Promise.resolve(tenantStorage.get('motomax_local_branch') || '')).catch(() => '');
    if (cleanName(selectedLocalBranch) === oldName) {
      if (window.BakryLocalPreferences?.setDefaultBranch) await window.BakryLocalPreferences.setDefaultBranch(name).catch(() => {});
      else tenantStorage.set('motomax_local_branch', name);
    }
    await refreshCache();
    return cache.find(item => item.branchUuid === row.branchUuid);
  }

  async function reactivate(branchUuid) {
    await refreshCache();
    const row = cache.find(item => item.branchUuid === String(branchUuid));
    if (!row) throw new Error('الفرع المطلوب استعادته غير موجود.');
    const duplicate = cache.find(item => item.active !== false && item.branchUuid !== row.branchUuid && cleanName(item.name).toLocaleLowerCase() === cleanName(row.name).toLocaleLowerCase());
    if (duplicate) throw new Error('يوجد فرع نشط بالاسم نفسه بالفعل.');
    await MotoDB.update(BRANCH_STORE, { ...row, active: true });
    await refreshCache();
    await repairDirectoryReferences(cache);
    return cache.find(item => item.branchUuid === row.branchUuid);
  }

  async function deactivate(branchUuid) {
    await refreshCache();
    const row = cache.find(item => item.branchUuid === String(branchUuid) && item.active !== false);
    if (!row) throw new Error('الفرع المطلوب غير موجود أو غير نشط.');
    await MotoDB.update(BRANCH_STORE, { ...row, active: false });
    if (tenantStorage.get('motomax_local_branch') === cleanName(row.name)) tenantStorage.remove('motomax_local_branch');
    await refreshCache();
    return true;
  }

  async function ensureNames(names) {
    // Used by legacy import only: add/reactivate listed branches, never interpret
    // an incomplete import list as a request to deactivate existing branches.
    const result = [];
    for (const name of [...new Set((names || []).map(cleanName).filter(name => name && !LEGACY.has(name)))]) {
      try { result.push((await addOrKeep(name)).row); } catch (error) { if (!/موجود بالفعل/.test(error.message)) throw error; }
    }
    await refreshCache();
    await repairDirectoryReferences(cache);
    return result;
  }
  async function addOrKeep(name) {
    await refreshCache();
    const row = cache.find(item => cleanName(item.name).toLocaleLowerCase() === cleanName(name).toLocaleLowerCase());
    if (row?.active !== false) return { row, reactivated: false };
    return add(name);
  }

  async function resolveName(branchUuid, ...fallbackNames) {
    const key = String(branchUuid || '').trim();
    if (!cache.length) {
      try { await load(); } catch (_) { /* invoice rendering may use a historical fallback if branch settings cannot be read */ }
    }
    const names = [...new Set(fallbackNames.map(cleanName).filter(Boolean))];
    // invoiceBranch is an intentional invoice-level choice when it matches a
    // configured branch; resolve aliases after a rename to the current label.
    for (const candidate of names) {
      const exact = cache.filter(row => cleanName(row.name).toLocaleLowerCase() === candidate.toLocaleLowerCase());
      if (exact.length === 1) return cleanName(exact[0].name);
      const historical = cache.filter(row => Array.isArray(row.previousNames) &&
        row.previousNames.some(name => cleanName(name).toLocaleLowerCase() === candidate.toLocaleLowerCase()));
      if (historical.length === 1) return cleanName(historical[0].name);
    }
    // If the invoice label is missing or cannot be mapped, the permanent UUID
    // identifies the current configured branch without rewriting sales history.
    if (key) {
      const byId = cache.find(row => String(row.branchUuid || '') === key ||
        String(row._cloudUuid || '') === key || String(row.id) === key);
      if (byId && cleanName(byId.name)) return cleanName(byId.name);
    }
    return names[0] || '';
  }

  window.BakryBranchIdentity = Object.freeze({ load, add, rename, deactivate, reactivate, ensureNames, uuidForName, matchesBranch, resolveName, refreshCache });
})();
