/* Bakry ERP cloud client: tenant-scoped sync with durable outbox and optimistic concurrency. */
(() => {
  const STORES = ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','audit_logs','branches','defaults','traffic','notifications','collection_notes'];
  const READABLE = {
    admin: STORES,
    accounting: STORES,
    viewer: STORES,
    sales: ['customers','guarantors','products','units','sales','installments','branches','traffic','defaults','notifications']
  };
  const WRITABLE = {
    admin: STORES,
    accounting: ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','audit_logs','branches','defaults','traffic','notifications','collection_notes'],
    sales: ['customers','guarantors','products','units','sales','installments','traffic','defaults','notifications'],
    viewer: []
  };
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,c=>(c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
  const stripMeta = row => { const copy={...row}; delete copy._cloudUuid; delete copy._cloudRevision; return copy; };
  const CloudSync = {
    DEFAULT_API_BASE:(window.BakryApiConfig?.primaryBase || 'https://bakry-erp-api.cinajone222.workers.dev'), VERSION:'1.4.9', active:false, apiBase:'', token:'', user:null, tenant:null, timer:null, running:false, bootstrapping:false, needsSync:false, inFlight:new Set(), lastError:'', lastSyncedAt:null,
    isActive(){ return this.active && Boolean(this.token && this.apiBase); },
    _lastPrewarmAt:0,
    _prewarmPromise:null,
    async prewarm(apiBase) {
      const now=Date.now();
      if(this._prewarmPromise) return this._prewarmPromise;
      if(now-this._lastPrewarmAt<45000) return false;
      let base;
      try { base=this.normalizeBase(apiBase||this.getConfiguredApiBase()); }
      catch(error) { window.BakryLoginDiagnostics?.record('server_prewarm_invalid_url',{error_code:error.name||'invalid_url'}); return false; }
      this._lastPrewarmAt=now;
      const started=Date.now();
      const controller=typeof AbortController!=='undefined'?new AbortController():null;
      const timer=controller?setTimeout(()=>controller.abort(),55000):null;
      this._prewarmPromise=(async()=>{
        try {
          const response=await fetch(`${base}/api/health`,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',...(controller?{signal:controller.signal}:{})});
          const data=await response.json().catch(()=>({}));
          window.BakryLoginDiagnostics?.record('server_prewarm_completed',{http_status:response.status,duration_ms:Date.now()-started,database:data.database,api_version:data.api_version,prewarm_result:response.ok?'ok':'server_not_ready'});
          return response.ok;
        } catch(error) {
          window.BakryLoginDiagnostics?.record('server_prewarm_failed',{duration_ms:Date.now()-started,error_code:error?.name||'network_error',network_online:Boolean(navigator.onLine),prewarm_result:error?.name==='AbortError'?'timeout':'network_error'});
          return false;
        } finally { if(timer) clearTimeout(timer); this._prewarmPromise=null; }
      })();
      return this._prewarmPromise;
    },
    getConfiguredApiBase(){
      // Single source of truth shared with the owner console and activation flow.
      return window.BakryApiConfig?.getTenantApiBase?.() || this.DEFAULT_API_BASE;
    },
    configure({apiBase,token,user,tenant}) { this.apiBase=this.normalizeBase(apiBase); this.token=token; this.user=user||null; this.tenant=tenant||null; this.active=true; this.lastError=''; },
    normalizeBase(value) {
      let u; try { u=new URL(String(value||'').trim()); } catch { throw new Error('رابط السيرفر غير صحيح.'); }
      const local=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
      if(u.protocol!=='https:' && !(local&&u.protocol==='http:')) throw new Error('يجب استخدام HTTPS مع السيرفر الخارجي.');
      u.hash='';u.search='';
      const normalizedPath=u.pathname.replace(/\/+$/,'').replace(/\/api$/i,'');
      return u.origin+normalizedPath;
    },
    async request(path,options={}) {
      const controller=typeof AbortController!=='undefined'?new AbortController():null;
      const timeoutMs=Number(options.timeoutMs)||65000;
      const timer=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
      const requestOptions={...options};
      delete requestOptions.timeoutMs;
      let response;
      try {
        response=await fetch(`${this.apiBase}${path}`,{cache:'no-store',credentials:'omit',...requestOptions,...(controller?{signal:controller.signal}:{}),headers:{...(requestOptions.headers||{}),'Authorization':`Bearer ${this.token}`}});
      } catch(error) {
        if(error?.name==='AbortError') { const wrapped = new Error(`انتهت مهلة طلب السحابة (${path}) بعد ${Math.round(timeoutMs/1000)} ثانية. أعد المحاولة؛ البيانات المحلية لم تُحذف.`); wrapped.path=String(path); wrapped.code='cloud_request_timeout'; throw wrapped; }
        if(error instanceof TypeError) { const wrapped = new Error(`تعذر الاتصال بالخادم أثناء الطلب ${path}. تحقق من اتصال Cloudflare Worker وCORS؛ لا تحوّل الكتابة تلقائيًا إلى Render لتجنب انقسام البيانات.`); wrapped.path=String(path); wrapped.code='cloud_network_error'; throw wrapped; }
        throw error;
      } finally { if(timer) clearTimeout(timer); }
      const body=await response.json().catch(()=>({}));
      if(!response.ok){
        if (body.error === 'tenant_data_reset_required') {
          sessionStorage.removeItem('bakry_tenant_token');
          localStorage.setItem('bakry_login_mode','cloud');
          if (!window.__bakryTenantResetReloading) {
            window.__bakryTenantResetReloading = true;
            setTimeout(() => window.location.reload(), 250);
          }
        }
        const requestId=String(body.request_id || response.headers.get('X-Request-Id') || '');
        const failedPath=String(path || '').slice(0,120);
        const map={internal_error:`حدث خطأ داخلي في الخادم أثناء الطلب ${failedPath} (HTTP ${response.status}). رقم المتابعة: ${requestId || 'غير متاح'}. لم يتم حذف بياناتك؛ أرسل رقم المتابعة لفحص سجلات Cloudflare Worker.`,origin_not_allowed:'الخادم رفض الطلب بسبب إعداد CORS. تأكد من السماح لأصل https://bakry-erp.github.io في إعداد CORS لدى Cloudflare Worker.',tenant_unauthorized:'انتهت جلسة السيرفر؛ سجّل الدخول مرة أخرى.',tenant_data_reset_required:'تم مسح بيانات المنشأة من جهاز آخر. سيتم تحديث الجلسة؛ سجّل الدخول مرة أخرى للمتابعة.',license_inactive:'حالة ترخيص المنشأة غير معروفة أو غير مفعّلة.',tenant_suspended:'تم إيقاف المنشأة من لوحة المالك.',tenant_user_inactive:'حساب المستخدم موقوف؛ راجع مدير المنشأة.',subscription_missing:'لا يوجد اشتراك مرتبط بهذه المنشأة.',subscription_suspended:'الاشتراك موقوف من لوحة المالك.',subscription_expired:'انتهى الاشتراك.',subscription_not_started:'لم يبدأ الاشتراك بعد.',subscription_schema_not_migrated:'قاعدة بيانات الاشتراكات لم يتم تجهيزها بعد.',forbidden:'صلاحيات حسابك لا تسمح بهذه العملية.',sync_conflict:'يوجد تعديل متعارض على سجل من جهاز آخر؛ تم إيقاف المزامنة لحماية البيانات.',unknown_store:'جدول غير معروف على السيرفر.',engine_not_enabled_yet:'هذا المحرك محفوظ للتفعيل مستقبلًا؛ PostgreSQL ما زال محرك التشغيل الفعلي.',s3_backup_config_incomplete:'أكمل رابط التخزين واسم الحاوية ومفتاح الوصول والمفتاح السري قبل تفعيل النسخ السحابي.',cloud_backup_disabled:'النسخ السحابي غير مفعّل.',backup_too_large:'حجم النسخة الاحتياطية تجاوز الحد المسموح (25 ميجابايت).',webhook_url_must_be_public_https:'يجب أن يكون رابط الاستقبال HTTPS عامًا وليس عنوانًا محليًا أو خاصًا.',webhook_host_unresolved:'تعذر التحقق من عنوان خادم الاستقبال.',s3_credentials_missing:'بيانات دخول التخزين S3 غير مكتملة.',s3_endpoint_invalid:'رابط S3 غير صالح. استخدم عنوان HTTPS أساسيًا بدون مسار إضافي.',s3_bucket_invalid:'اسم حاوية S3 غير صالح.',webhook_url_invalid:'رابط Webhook غير صالح. أدخل عنوان HTTPS صحيحًا.',backup_provider_invalid:'نوع النسخ السحابي غير مدعوم.',settings_encryption_key_unavailable:'مفتاح تشفير الإعدادات غير مضبوط بشكل صحيح (32 حرفًا على الأقل).',backup_upload_timeout:'انتهت مهلة رفع النسخة السحابية. افحص اتصال الخادم وحاول مرة أخرى.',backup_upload_network_error:'تعذر الاتصال بمخزن النسخ السحابي. راجع الرابط وإعدادات التخزين.',backup_upload_failed_400:'رفض مخزن النسخ السحابية الطلب (400). راجع إعدادات الحاوية والمنطقة.',backup_upload_failed_401:'مخزن النسخ السحابي رفض بيانات الاعتماد (401).',backup_upload_failed_403:'لا توجد صلاحية للرفع إلى مخزن النسخ السحابي (403).',backup_upload_failed_404:'لم يتم العثور على الحاوية أو مسار النسخ السحابي (404).'};
        const uploadFailure=/^backup_upload_failed_(\d+)$/.exec(String(body.error||''));
        const fallbackError=uploadFailure?`رفض مخزن النسخ السحابي الطلب (HTTP ${uploadFailure[1]}). راجع صلاحيات الحاوية وإعدادات الوجهة.`:body.error;
        let message=map[body.error]||fallbackError||`فشل اتصال السيرفر أثناء الطلب ${failedPath} (HTTP ${response.status}).`;
        if (response.status >= 500 && body.error !== 'internal_error') {
          message += ` المسار: ${failedPath}. رقم المتابعة: ${requestId || 'غير متاح'}.`;
        }
        const error=new Error(message);
        error.status=response.status;error.payload=body;error.path=failedPath;error.requestId=requestId;throw error;
      }
      return body;
    },
    async validateSession(){ return this.request('/api/auth/me'); },
    async enqueue(store,action,row){
      if(!STORES.includes(store)) return;
      const recordUuid=row._cloudUuid || uuid();
      const baseRevision=Math.max(0,Number(row._cloudRevision)||0);
      const pending=await MotoDB.getOutbox();
      const sameRecord=pending.filter(op=>op.store_name===store&&op.record_uuid===recordUuid);
      const existing=sameRecord.find(op=>!this.inFlight.has(op.operation_uuid));
      const sending=sameRecord.find(op=>this.inFlight.has(op.operation_uuid));
      // Coalesce not-yet-sent edits. If a prior operation is already being sent,
      // chain this edit onto the next revision rather than reusing its old revision.
      const nextBase=existing?.base_revision ?? (sending ? Number(sending.base_revision)+1 : baseRevision);
      const operation={
        operation_uuid:existing?.operation_uuid||uuid(), record_uuid:recordUuid, store_name:store,
        action, base_revision:nextBase,
        created_at:existing?.created_at||new Date().toISOString(),
        record_id:Number(row.id),
        ...(action==='put'?{record_data:stripMeta(row)}:{record_snapshot:stripMeta(row)})
      };
      await MotoDB.putOutbox(operation);
      const latest=await MotoDB.getOutbox().catch(()=>[]);
      window.__bakryPendingCount=latest.length;
      this.updateBadge();
      if(this.isActive()) this.schedule(300);
    },
    schedule(delay=0){ if(!this.isActive()||this.bootstrapping)return; if(this.running){this.needsSync=true;return;} clearTimeout(this._scheduleTimer); this._scheduleTimer=setTimeout(()=>this.sync().catch(e=>this.setError(e.message)),delay); },
    setError(message){ this.lastError=String(message||'تعذر الاتصال'); this.updateBadge(); },
    updateBadge(){
      const badge=document.getElementById('dashboard-cloud-status'); if(!badge)return;
      const label=document.createElement('span');
      label.className='badge-status';
      const pendingCount=window.__bakryPendingCount||0;
      if(!this.isActive()){ label.textContent=`وضع محلي على هذا الجهاز${pendingCount?` — ${pendingCount} تغييرات محفوظة وستُرفع عند الدخول السحابي`:''}`; badge.replaceChildren(label); return; }
      if(this.lastError){ label.classList.add('danger'); label.textContent=`مزامنة متوقفة: ${this.lastError}`; }
      else { label.classList.add('success'); label.textContent=`سحابي متصل${pendingCount?` — ${pendingCount} عملية معلقة`:''}`; }
      badge.replaceChildren(label);
    },
    async fetchAll(){
      const allowed=READABLE[this.user?.role]||[];
      const result={};
      await Promise.all(allowed.map(async store=>{ const data=await this.request(`/api/stores/${encodeURIComponent(store)}`); result[store]=data.items||[]; }));
      return result;
    },
    async ensureTenantDataGeneration(){
      const remoteGeneration=Math.max(1,Number(this.tenant?.data_generation)||1);
      const savedGeneration=await MotoDB.getMeta('cloud_data_generation').catch(()=>null);
      if(savedGeneration!==null && savedGeneration!==undefined && Number(savedGeneration)>remoteGeneration){
        const error=new Error('إصدار بيانات السيرفر أقدم من آخر إصدار محفوظ محليًا. أوقفنا المزامنة لحماية البيانات؛ لا تمسح قاعدة الجهاز.');
        error.code='tenant_data_generation_regressed';
        throw error;
      }
      if(savedGeneration!==null && savedGeneration!==undefined && Number(savedGeneration)<remoteGeneration){
        await MotoDB.clearAll();
        await MotoDB.putMeta('cloud_data_generation',String(remoteGeneration));
        console.info('Cloud reset generation changed; cleared only the matching tenant partition before restoring its server snapshot.');
        return true;
      }
      if((savedGeneration===null || savedGeneration===undefined) && remoteGeneration>1){
        // This is a tenant-scoped DB with no reset marker from an older client.
        // Server generation >1 proves an administrator has already cleared it.
        await MotoDB.clearAll();
      }
      await MotoDB.putMeta('cloud_data_generation',String(remoteGeneration));
      return false;
    },
    async bootstrap(){
      if(this.bootstrapping) return;
      this.bootstrapping=true;
      let bootstrapPhase='prepare_local_database';
      try {
        await MotoDB.ensureReady();
        const localCounts=await MotoDB.getSnapshot(STORES);
        let localTotal=0,legacyTotal=0;
        for(const store of STORES){const rows=localCounts[store]||[];localTotal+=rows.length;legacyTotal+=rows.filter(r=>!r._cloudUuid).length;}
        const previousTenant=await MotoDB.getMeta('cloud_tenant_id');
        const partitionTenant=await MotoDB.getMeta('tenant_partition_id');
        if(!this.tenant?.id || !partitionTenant || String(partitionTenant).toLowerCase()!==String(this.tenant.id).toLowerCase()) {
          throw new Error('لم يتم تأكيد مساحة التخزين الخاصة بهذه المنشأة. أوقفنا المزامنة قبل قراءة أو رفع أي سجل.');
        }
        if(previousTenant && String(previousTenant).toLowerCase()!==String(this.tenant.id).toLowerCase()) {
          throw new Error('معرّف المنشأة المحفوظ لا يطابق جلسة الدخول الحالية. أوقفنا المزامنة لحماية البيانات.');
        }
        bootstrapPhase='fetch_tenant_records';
        let remote=await this.fetchAll();

        bootstrapPhase='reconcile_pending_deletes';
        // Resolve deletes created from legacy local rows by matching their saved pre-delete snapshot.
        const pendingDeletes=(await MotoDB.getOutbox()).filter(op=>op.action==='delete' && Number(op.base_revision)===0 && Number(op.record_id)>0);
        const deleteConflicts=[];
        for(const op of pendingDeletes){
          const candidates=(remote[op.store_name]||[]).filter(item=>Number(item.record_data?.id)===Number(op.record_id));
          if(!candidates.length) continue;
          const exact=candidates.find(item=>!item.deleted_at && this.stableRecord(item.record_data||{})===this.stableRecord(op.record_snapshot||{}));
          if(!exact){deleteConflicts.push(`${op.store_name}#${op.record_id}`);continue;}
          op.record_uuid=exact.record_uuid;
          op.base_revision=Number(exact.revision)||0;
          await MotoDB.putOutbox(op);
        }
        if(deleteConflicts.length) throw new Error(`لم نرسل بعض عمليات الحذف المحلية بسبب تعارض مع سجلات سحابية مختلفة: ${deleteConflicts.slice(0,8).join('، ')}. احتفظنا بالحذف محليًا ولم نحذف أي سجل من السيرفر.`);

        bootstrapPhase='preflight_local_records';
        // Convert pre-v4 local rows into cloud records automatically. Preflight every
        // possible numeric-ID collision first, so no row is tagged/queued if any conflict exists.
        const allowedStores = new Set(READABLE[this.user?.role] || []);
        const adoptPlan=[]; const attachPlan=[]; const conflicts=[];
        for(const store of STORES){
          if(!allowedStores.has(store)) continue;
          const remoteItems=remote[store]||[];
          const remoteById=new Map(); const remoteByUuid=new Map(remoteItems.map(item=>[item.record_uuid,item]));
          for(const item of remoteItems){ const id=Number(item.record_data?.id); if(Number.isFinite(id)&&id>0){ if(remoteById.has(id) && remoteById.get(id).record_uuid!==item.record_uuid) conflicts.push(`${store}#${id} (تكرار رقم على السيرفر)`); else remoteById.set(id,item); } }
          for(const row of localCounts[store]){
            const remoteBySameUuid=row._cloudUuid?remoteByUuid.get(row._cloudUuid):null;
            if(remoteBySameUuid){
              if(Number(remoteBySameUuid.record_data?.id)!==Number(row.id)) conflicts.push(`${store}#${row.id} (معرّف سحابي مختلف)`);
              continue;
            }
            const remoteItem=remoteById.get(Number(row.id));
            if(remoteItem){
              if(!row._cloudUuid && !remoteItem.deleted_at && this.stableRecord(remoteItem.record_data||{})===this.stableRecord(row)) attachPlan.push({store,row,remoteItem});
              else conflicts.push(`${store}#${row.id}`);
              continue;
            }
            if(!row._cloudUuid) adoptPlan.push({store,row});
          }
        }
        if(conflicts.length){
          throw new Error(`أوقفنا النقل التلقائي لحماية البيانات؛ توجد أرقام سجلات متعارضة بين التخزين المحلي والسيرفر: ${conflicts.slice(0,8).join('، ')}${conflicts.length>8?'…':''}. لم يتم رفع أو استبدال أي سجل محلي في هذه المرحلة.`);
        }
        bootstrapPhase='apply_matching_local_records';
        if(attachPlan.length){
          const grouped=new Map();
          for(const {store,row,remoteItem} of attachPlan){
            if(!grouped.has(store)) grouped.set(store,[]);
            grouped.get(store).push({...row,_cloudUuid:remoteItem.record_uuid,_cloudRevision:Number(remoteItem.revision)||1});
          }
          await Promise.all([...grouped].map(([store,rows])=>MotoDB.rawApplyRemoteBatch(store,rows,[])));
        }
        for(const {store,row} of adoptPlan){
          const tagged={...row,_cloudUuid:uuid(),_cloudRevision:0};
          await MotoDB.rawPut(store,tagged);
          await this.enqueue(store,'put',tagged);
        }
        bootstrapPhase='upload_new_local_records';
        if(adoptPlan.length){
          if(document.getElementById('login-hint')){
            const hint=document.getElementById('login-hint');hint.style.display='block';hint.textContent=`تم العثور على ${adoptPlan.length} سجل محلي جديد. جارٍ رفع التغييرات إلى السحابة تلقائيًا…`;
          }
          await this.flushOutbox();
          remote=await this.fetchAll();
        }
        if(attachPlan.length) console.info(`Cloud bootstrap: ${attachPlan.length} سجل محلي مطابق تم ربطه بسجلاته السحابية.`);

        bootstrapPhase='reconcile_local_changes';
        // If a user worked locally after the previous cloud session, detect unsent
        // edits by comparing local rows to the last known server revision before pull.
        await this.reconcileLocalChanges(remote);
        bootstrapPhase='flush_pending_changes';
        const pending=await MotoDB.getOutbox();
        if(pending.length){
          await this.flushOutbox();
          remote=await this.fetchAll();
        }
        bootstrapPhase='apply_remote_snapshot';
        await this.applyRemote(remote);
        await MotoDB.putMeta('cloud_tenant_id',this.tenant?.id||'');
        await MotoDB.putMeta('cloud_initialized',true);
        await MotoDB.putMeta('cloud_last_snapshot_at',new Date().toISOString());
        this.lastSyncedAt=new Date(); this.lastError=''; this.updateBadge();
      } catch(error) {
        if (!error.code) error.code = `cloud_bootstrap_${bootstrapPhase}`;
        window.BakryLoginDiagnostics?.record('cloud_bootstrap_failed', {
          error_code: error.payload?.error || error.code,
          http_status: error.status,
          request_path: error.path,
          request_id: error.requestId || error.payload?.request_id,
          ...(error.diagnostics || {})
        });
        throw error;
      } finally {
        this.bootstrapping=false;
        const queued=await MotoDB.getOutbox().catch(()=>[]);
        window.__bakryPendingCount=queued.length;
        if(queued.length) this.schedule(300);
      }
    },
    stableRecord(row){
      const sort=(value)=>Array.isArray(value)?value.map(sort):(value&&typeof value==='object'?Object.keys(value).sort().reduce((out,key)=>{if(value[key]!==undefined)out[key]=sort(value[key]);return out;},{}):value);
      return JSON.stringify(sort(stripMeta(row||{})));
    },
    async exportLocalConflictBackup(){
      await MotoDB.ensureReady();
      const data=await MotoDB.getSnapshot(STORES);
      const outbox=await MotoDB.getOutbox();
      const tenantId=String(this.tenant?.id || await MotoDB.getMeta('tenant_partition_id') || 'unknown');
      const payload={
        format:'bakry-erp-local-conflict-recovery', format_version:1,
        exported_at:new Date().toISOString(), tenant_id:tenantId,
        note:'نسخة محلية خاصة بالمراجعة والاسترداد. لا تحتوي كلمات مرور أو رموز جلسات.',
        counts:Object.fromEntries(Object.entries(data).map(([key,rows])=>[key,(rows||[]).length])),
        records:data, pending_operations:outbox
      };
      const blob=new Blob([JSON.stringify(payload)],{type:'application/json;charset=utf-8'});
      const url=URL.createObjectURL(blob);
      const link=document.createElement('a');
      const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
      const filename=`Bakry_Local_Recovery_${tenantId}_${stamp}.json`;
      link.href=url; link.download=filename; link.hidden=true; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),5000);
      return {filename,counts:payload.counts,total:Object.values(payload.counts).reduce((a,b)=>a+b,0)};
    },
    async restoreLocalReplicaFromCloud(){
      const tenant=this.tenant;
      if(!tenant?.id) throw new Error('لا توجد هوية منشأة سحابية لاستعادة بياناتها.');
      await MotoDB.clearTenantReplicaForCloudRestore(tenant.id,tenant.data_generation);
      await this.bootstrap();
      return true;
    },
    async reconcileLocalChanges(remote){
      const outbox=await MotoDB.getOutbox();
      const pending=new Set(outbox.map(op=>`${op.store_name}:${op.record_uuid}`));
      const conflict=(type,message,store,row,server)=>{
        const error=new Error(message);
        error.code=`cloud_sync_conflict_${type}`;
        error.diagnostics={
          conflict_type:type,
          store_name:store,
          record_id:Number(row?.id)||0,
          local_revision:Number(row?._cloudRevision)||0,
          server_revision:Number(server?.revision)||0,
          pending_count:pending.size
        };
        throw error;
      };
      for(const [store,items] of Object.entries(remote)){
        if(!STORES.includes(store)) continue;
        const remoteByUuid=new Map(items.map(item=>[item.record_uuid,item]));
        const localRows=await MotoDB.getAll(store);
        for(const row of localRows){
          if(!row._cloudUuid || pending.has(`${store}:${row._cloudUuid}`)) continue;
          const server=remoteByUuid.get(row._cloudUuid);
          if(server && Number(server.record_data?.id)!==Number(row.id)) {
            conflict('record_id_mismatch',`تعارض في ربط سجل ${store} رقم ${row.id} بين الجهاز والسيرفر. لم نغيّر أي بيانات.`,store,row,server);
          }
          if(!server){
            if(Number(row._cloudRevision||0)===0){ await this.enqueue(store,'put',row); continue; }
            conflict('server_record_missing',`يوجد سجل محلي مرتبط بالسحابة في جدول ${store} رقم ${row.id} لكنه غير موجود على السيرفر. لم نرفع أو نحذف السجل.`,store,row,null);
          }
          // An explicit server tombstone is authoritative. Do not block login: applyRemote()
          // will remove this exact UUID locally after the full snapshot passes validation.
          if(server.deleted_at) continue;
          const localRevision=Number(row._cloudRevision)||0;
          const serverRevision=Number(server.revision)||0;
          if(localRevision===serverRevision && this.stableRecord(row)!==this.stableRecord(server.record_data||{})){
            await this.enqueue(store,'put',row);
          } else if(localRevision>serverRevision){
            conflict('local_revision_ahead',`السجل المحلي ${store} رقم ${row.id} يحمل مراجعة أحدث من السيرفر. احتفظنا به وأوقفنا الاستبدال التلقائي.`,store,row,server);
          }
        }
      }
    },
    async applyRemote(remote){
      const outbox=await MotoDB.getOutbox();
      const pending=new Set(outbox.map(op=>`${op.store_name}:${op.record_uuid}`));
      // Validate the complete remote snapshot before writing any row from it.
      for(const [store,items] of Object.entries(remote)){
        if(!STORES.includes(store))continue;
        const idOwners=new Map();
        for(const item of items){
          const id=Number(item.record_data?.id);
          if(!Number.isFinite(id)||id<=0) continue;
          const owner=idOwners.get(id);
          if(owner && owner!==item.record_uuid) { const error=new Error(`حماية البيانات: السيرفر يحتوي سجلين مختلفين بالرقم نفسه في جدول ${store} (${id}). أوقفنا التحديث حتى لا يُستبدل أي سجل.`); error.code='cloud_sync_conflict_server_duplicate_record_id'; error.diagnostics={conflict_type:'server_duplicate_record_id',store_name:store,record_id:id}; throw error; }
          idOwners.set(id,item.record_uuid);
        }
        if(items.length===0){
          const localRows=await MotoDB.getAll(store);
          const confirmed=localRows.filter(row=>row._cloudUuid && Number(row._cloudRevision)>0 && !pending.has(`${store}:${row._cloudUuid}`));
          if(confirmed.length) { const error=new Error(`حماية البيانات: السيرفر أعاد جدول ${store} فارغًا رغم وجود ${confirmed.length} سجل محلي متزامن. لم نحذف أي سجل؛ راجع اتصال وقاعدة بيانات السيرفر.`); error.code='cloud_sync_conflict_server_empty_store'; error.diagnostics={conflict_type:'server_empty_store',store_name:store,record_id:0,local_revision:confirmed.length,server_revision:0,pending_count:pending.size}; throw error; }
        }
      }
      for(const [store,items] of Object.entries(remote)){
        if(!STORES.includes(store))continue;
        const activeUuids=new Set(items.map(x=>x.record_uuid));
        const puts=[]; const deletes=[];
        const localBefore=await MotoDB.getAll(store);
        const localById=new Map(localBefore.map(row=>[Number(row.id),row]));
        // Never let an incoming row/tombstone overwrite a different local record that
        // happens to share its numeric key. Validate the entire store before the batch.
        for(const remoteItem of items){
          const data=remoteItem.record_data||{}; const id=Number(data.id);
          if(!Number.isFinite(id)||id<=0)continue;
          const local=localById.get(id);
          if(local && local._cloudUuid && local._cloudUuid!==remoteItem.record_uuid){
            const error=new Error(`حماية البيانات: تعارض معرّف السجل ${store} رقم ${id} بين الجهاز والسيرفر. لم نستبدل أو نحذف السجل المحلي.`); error.code='cloud_sync_conflict_local_uuid_collision'; error.diagnostics={conflict_type:'local_uuid_collision',store_name:store,record_id:id,local_revision:Number(local._cloudRevision)||0,server_revision:Number(remoteItem.revision)||0,pending_count:pending.size}; throw error;
          }
          if(local && !local._cloudUuid && this.stableRecord(local)!==this.stableRecord(data)){
            const error=new Error(`حماية البيانات: السجل المحلي ${store} رقم ${id} لا يطابق سجل السيرفر. احتفظنا بالبيانات المحلية دون استبدال.`); error.code='cloud_sync_conflict_unowned_local_record'; error.diagnostics={conflict_type:'unowned_local_record',store_name:store,record_id:id,local_revision:0,server_revision:Number(remoteItem.revision)||0,pending_count:pending.size}; throw error;
          }
          if(remoteItem.deleted_at){
            if(local && local._cloudUuid===remoteItem.record_uuid) deletes.push(id);
            else if(local) { const error=new Error(`حماية البيانات: يوجد سجل محلي غير مرتبط بنفس معرّف الحذف في ${store} رقم ${id}. لم نحذفه.`); error.code='cloud_sync_conflict_tombstone_uuid_collision'; error.diagnostics={conflict_type:'tombstone_uuid_collision',store_name:store,record_id:id,local_revision:Number(local._cloudRevision)||0,server_revision:Number(remoteItem.revision)||0,pending_count:pending.size}; throw error; }
            continue;
          }
          if(pending.has(`${store}:${remoteItem.record_uuid}`))continue;
          puts.push({...data,id,_cloudUuid:remoteItem.record_uuid,_cloudRevision:Number(remoteItem.revision)||1});
        }
        if(typeof MotoDB.rawApplyRemoteBatch==='function') await MotoDB.rawApplyRemoteBatch(store,puts,deletes);
        else {
          for(const id of deletes) await MotoDB.rawDelete(store,id).catch(()=>{});
          for(const row of puts) await MotoDB.rawPut(store,row);
        }
        const local=await MotoDB.getAll(store);
        for(const row of local){
          if(!row._cloudUuid) continue;
          if(pending.has(`${store}:${row._cloudUuid}`)) continue;
          if(!activeUuids.has(row._cloudUuid)) {
            if(Number(row._cloudRevision||0)===0){
              // Recover an unsent row if the browser closed between local save and outbox write.
              await this.enqueue(store,'put',row);
              continue;
            }
            // A missing row is not proof of deletion. Only an explicit tombstone may delete locally.
            const error=new Error(`حماية البيانات: السجل ${store} رقم ${row.id} غير موجود في استجابة السيرفر ولا يوجد سجل حذف صريح. احتفظنا بالبيانات المحلية.`); error.code='cloud_sync_conflict_server_record_missing_after_apply'; error.diagnostics={conflict_type:'server_record_missing_after_apply',store_name:store,record_id:Number(row.id)||0,local_revision:Number(row._cloudRevision)||0,server_revision:0,pending_count:pending.size}; throw error;
          }
        }
      }
    },
    async flushOutbox(){
      const operations=(await MotoDB.getOutbox()).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));
      const writable=new Set(WRITABLE[this.user?.role]||[]);
      const blocked=operations.filter(op=>!writable.has(op.store_name));
      if(blocked.length) throw new Error(`توجد ${blocked.length} تغييرات محلية معلقة في جداول لا تسمح صلاحية هذا المستخدم برفعها. سجّل الدخول بحساب مدير المنشأة لمزامنة كل التغييرات.`);
      for(let offset=0;offset<operations.length;offset+=200){
        const chunk=operations.slice(offset,offset+200);
        chunk.forEach(op=>this.inFlight.add(op.operation_uuid));
        try{
          await this.request('/api/sync/batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operations:chunk})});
          for(const op of chunk){
            await MotoDB.deleteOutbox(op.operation_uuid);
            if(op.action==='put'){
              const id=Number(op.record_data?.id);
              if(Number.isFinite(id)&&id>0){
                const current=await MotoDB.getById(op.store_name,id);
                if(current&&current._cloudUuid===op.record_uuid){current._cloudRevision=op.base_revision+1;await MotoDB.rawPut(op.store_name,current);}
              }
            }
          }
        } finally { chunk.forEach(op=>this.inFlight.delete(op.operation_uuid)); }
      }
    },
    async sync(){
      if(!this.isActive()||!navigator.onLine)return false;
      if(this.running){this.needsSync=true;return false;}
      const execute=()=>this._syncExclusive();
      // Serialize sync across tabs on the same browser profile. Separate devices still
      // coordinate through server revisions and operation UUIDs.
      if(navigator.locks?.request){
        return navigator.locks.request('bakry-erp-cloud-sync',{mode:'exclusive',ifAvailable:true},async lock=>{
          if(!lock){this.schedule(1200);return false;}
          return execute();
        });
      }
      return execute();
    },
    async _syncExclusive(){
      if(this.running){this.needsSync=true;return false;}
      this.running=true; this.needsSync=false;
      try{
        await this.flushOutbox();
        const remote=await this.fetchAll();
        await this.applyRemote(remote);
        await MotoDB.putMeta('cloud_last_snapshot_at',new Date().toISOString());
        this.lastSyncedAt=new Date(); this.lastError='';
        const remaining=await MotoDB.getOutbox(); window.__bakryPendingCount=remaining.length;
        this.updateBadge(); return true;
      }catch(e){ this.setError(e.message); throw e; }
      finally {
        this.running=false;
        const remaining=await MotoDB.getOutbox().catch(()=>[]);
        window.__bakryPendingCount=remaining.length;
        if(this.isActive() && this.needsSync) { this.needsSync=false; this.schedule(500); }
      }
    },
    startPolling(){
      clearInterval(this.timer);
      this.timer=setInterval(()=>this.sync().catch(()=>{}),30000);
      window.addEventListener('online',this._onlineHandler ||= (()=>this.sync().catch(()=>{})));
      window.addEventListener('beforeunload',()=>clearInterval(this.timer),{once:true});
    },
    stop(){ this.active=false;this.token='';clearInterval(this.timer);clearTimeout(this._scheduleTimer);this.updateBadge(); }
  };
  window.CloudSync=CloudSync;
})();
