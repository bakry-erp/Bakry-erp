/* Bakry ERP cloud client: tenant-scoped sync with durable outbox and optimistic concurrency. */
(() => {
  const STORES = ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','audit_logs','branches','defaults','traffic','notifications','collection_notes','outgoing_records'];
  const READABLE = {
    admin: STORES,
    accounting: STORES,
    viewer: STORES,
    sales: ['customers','guarantors','products','units','sales','installments','branches','traffic','defaults','notifications']
  };
  const WRITABLE = {
    admin: STORES,
    accounting: ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','audit_logs','branches','defaults','traffic','notifications','collection_notes','outgoing_records'],
    sales: ['customers','guarantors','products','units','sales','installments','traffic','defaults','notifications'],
    viewer: []
  };
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,c=>(c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
  const stripMeta = row => { const copy={...row}; delete copy._cloudUuid; delete copy._cloudRevision; return copy; };
  const CloudSync = {
    DEFAULT_API_BASE:(window.BakryApiConfig?.primaryBase || 'https://bakry-erp-api.cinajone222.workers.dev'), VERSION:'1.9.6', active:false, apiBase:'', token:'', user:null, tenant:null, timer:null, running:false, bootstrapping:false, sessionMode:'cloud', deviceMode:'cloud_only', initialSyncReady:false, blockedOutboxCount:0, primarySnapshotLoading:false, primaryReconcileInProgress:false, _authorizedImport:false, _refreshPromise:null, _trialTimer:null, needsSync:false, inFlight:new Set(), lastError:'', _syncRetryState:null, lastSyncedAt:null, syncConflictCount:0, _realtimeChannel:null, _realtimeBound:false, _pendingViewRefreshStores:new Set(), _viewRefreshRunning:false,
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
    configure({apiBase,token,user,tenant,sessionMode='cloud',deviceMode}) {
      this.apiBase=this.normalizeBase(apiBase); this.token=token; this.user=user||null; this.tenant=tenant||null;
      this.deviceMode=deviceMode||tenant?.device_mode||'cloud_only';
      this.sessionMode=sessionMode; this.active=true; this.initialSyncReady=false; this.blockedOutboxCount=0; this.syncConflictCount=0; this.setupRealtimeCoordinator(); this.primarySnapshotLoading=false; this.primaryReconcileInProgress=false; this.lastError=''; this._syncRetryState=null; this.getSyncRetryState().then(()=>this.updateBadge()).catch(()=>{}); this.updateTrialBanner(); this.updateBadge();
    },
    setupRealtimeCoordinator(){
      if(this._realtimeBound || typeof BroadcastChannel==='undefined') return;
      try {
        this._realtimeChannel=new BroadcastChannel('bakry-erp-cloud-sync-v1');
        this._realtimeChannel.onmessage=(event)=>{
          const data=event?.data||{};
          const tenantId=String(this.tenant?.id||'').toLowerCase();
          if(data.tenantId && tenantId && String(data.tenantId).toLowerCase()===tenantId && data.source!==this.getDeviceIdentity() && this.isActive()) this.schedule(80);
        };
        this._realtimeBound=true;
      } catch(_) { this._realtimeChannel=null; }
    },
    broadcastRealtimeHint(reason='changed'){
      try { this._realtimeChannel?.postMessage({tenantId:String(this.tenant?.id||'').toLowerCase(),source:this.getDeviceIdentity(),reason,at:Date.now()}); } catch(_) {}
    },
    async getConflictMap(){
      const raw=await MotoDB.getMeta('cloud_sync_conflicts').catch(()=>null);
      if(!raw) return {};
      if(typeof raw==='object') return raw;
      try { const parsed=JSON.parse(raw); return parsed&&typeof parsed==='object'?parsed:{}; } catch(_) { return {}; }
    },
    async flushPendingViewRefresh(){
      if(!this._pendingViewRefreshStores.size || this._viewRefreshRunning) return false;
      const activePage=document.querySelector?.('.page.active');
      const tabId=String(activePage?.id||'').replace(/-page$/,'');
      if(!tabId || typeof window.App?.switchTab!=='function') return false;
      if(document.querySelector?.('.modal-overlay:not(.hidden)')) return false;
      const focused=document.activeElement;
      if(focused && focused!==document.body && focused.matches?.('input,textarea,select,[contenteditable="true"]')) return false;
      this._viewRefreshRunning=true;
      try {
        // Re-render only the currently visible page after remote rows have been
        // committed locally. Never steal focus from an open form or modal.
        await window.App.switchTab(tabId);
        this._pendingViewRefreshStores.clear();
        return true;
      } catch(error) {
        console.warn('Bakry remote view refresh deferred:',error);
        return false;
      } finally { this._viewRefreshRunning=false; }
    },
    isPrimaryDevice(){ return this.deviceMode === 'primary'; },
    isCloudOnlyDevice(){ return this.deviceMode !== 'primary'; },
    getDeviceIdentity(){
      const key='bakry_device_identity_v1';
      let id='';
      try { id=String(localStorage.getItem(key)||'').trim().toLowerCase(); } catch(_) {}
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)){
        id=uuid().toLowerCase();
        try { localStorage.setItem(key,id); } catch(_) { throw new Error('تعذر حفظ هوية هذا الجهاز بشكل دائم. اسمح ببيانات الموقع ثم أعد المحاولة.'); }
      }
      return id;
    },
    getDeviceLabel(){
      const platform=navigator.userAgentData?.platform||navigator.platform||'device';
      const mobile=/Android|iPhone|iPad/i.test(navigator.userAgent||'');
      return `${mobile?'Mobile':'Desktop'} ${String(platform).slice(0,48)}`;
    },
    async rememberSharedSession(token=this.token, user=this.user, tenant=this.tenant, expiresInSeconds=28800) {
      if (!token || !tenant?.id) return false;
      const existing = await MotoDB.getMeta('cloud_shared_session_v1').catch(() => null);
      const now = Date.now();
      const lastActivityAt = Number(localStorage.getItem('bakry_cloud_last_activity_v1')) ||
        Number(existing?.lastActivityAt) || Number(await MotoDB.getMeta('cloud_session_last_activity_at').catch(() => 0)) || now;
      const snapshot = {
        accessToken: String(token), accessExpiresAt: now + Math.max(60, Number(expiresInSeconds) || 28800) * 1000,
        tenantId: String(tenant.id).toLowerCase(), user: user || null, tenant: tenant || null,
        deviceId: String(tenant.device_id || this.getDeviceIdentity()), deviceMode: this.deviceMode || tenant.device_mode || 'cloud_only',
        lastActivityAt
      };
      await MotoDB.putMeta('cloud_shared_session_v1', snapshot);
      await MotoDB.putMeta('cloud_session_last_activity_at', lastActivityAt);
      localStorage.setItem('bakry_cloud_session_tenant_id', snapshot.tenantId);
      if (!localStorage.getItem('bakry_cloud_last_activity_v1')) localStorage.setItem('bakry_cloud_last_activity_v1', String(lastActivityAt));
      return true;
    },
    async persistCloudSession(refreshToken,{paired=this.isPrimaryDevice()}={}){
      if (!this.tenant?.id || !refreshToken) return false;
      await MotoDB.putMeta('cloud_refresh_token', String(refreshToken));
      await MotoDB.putMeta('cloud_refresh_saved_at', new Date().toISOString());
      await MotoDB.putMeta('cloud_subscription', JSON.stringify(this.tenant?.subscription || null));
      await MotoDB.putMeta('cloud_device_mode', this.deviceMode);
      localStorage.setItem('bakry_cloud_device_mode',this.deviceMode);
      localStorage.setItem('bakry_cloud_session_tenant_id', String(this.tenant.id).toLowerCase());
      const now=Date.now();
      localStorage.setItem('bakry_cloud_last_activity_v1',String(now));
      await MotoDB.putMeta('cloud_session_last_activity_at',now);
      if(paired && this.isPrimaryDevice()) localStorage.setItem('bakry_paired_tenant_id', String(this.tenant.id));
      else localStorage.removeItem('bakry_paired_tenant_id');
      if (this.tenant.slug) localStorage.setItem('bakry_tenant_slug', String(this.tenant.slug));
      if (this.user?.username) localStorage.setItem('bakry_tenant_username', String(this.user.username));
      await this.rememberSharedSession(this.token,this.user,this.tenant,28800);
      return true;
    },
    async persistPairedSession(refreshToken){ return this.persistCloudSession(refreshToken,{paired:true}); },
    async withAuthRefreshLock(task) {
      const tenantId=String(localStorage.getItem('bakry_cloud_session_tenant_id')||localStorage.getItem('bakry_paired_tenant_id')||'tenant').toLowerCase();
      const lockName=`bakry-auth-refresh:${tenantId}`;
      if (navigator.locks?.request) return navigator.locks.request(lockName,{mode:'exclusive'},task);
      await MotoDB.ensureReady();
      if (!MotoDB.db || typeof MotoDB.db.transaction !== 'function') return task();
      const owner=uuid();
      const deadline=Date.now()+30000;
      const acquire=()=>new Promise((resolve,reject)=>{
        let acquired=false,tx;
        try {
          tx=MotoDB.db.transaction('cloud_meta','readwrite');
          const store=tx.objectStore('cloud_meta');
          const request=store.get('cloud_auth_refresh_lock');
          request.onsuccess=()=>{
            const lock=request.result?.value;
            if(!lock || Number(lock.expiresAt)<=Date.now() || lock.owner===owner){
              store.put({key:'cloud_auth_refresh_lock',value:{owner,expiresAt:Date.now()+20000}});
              acquired=true;
            }
          };
          request.onerror=()=>reject(request.error);
          tx.oncomplete=()=>resolve(acquired);
          tx.onerror=()=>reject(tx.error||new Error('تعذر تنسيق تجديد الجلسة بين التبويبات.'));
          tx.onabort=()=>reject(tx.error||new Error('تم إلغاء قفل تجديد الجلسة.'));
        } catch(error){ reject(error); }
      });
      while(Date.now()<deadline){
        if(await acquire()){
          try { return await task(); }
          finally {
            await new Promise(resolve=>{
              try {
                const tx=MotoDB.db.transaction('cloud_meta','readwrite');
                const store=tx.objectStore('cloud_meta');
                const request=store.get('cloud_auth_refresh_lock');
                request.onsuccess=()=>{ if(request.result?.value?.owner===owner) store.delete('cloud_auth_refresh_lock'); };
                tx.oncomplete=resolve; tx.onerror=resolve; tx.onabort=resolve;
              } catch(_){ resolve(); }
            });
          }
        }
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      throw new Error('تعذر الحصول على قفل آمن لتجديد الجلسة المشتركة؛ أعد المحاولة دون إغلاق بيانات الموقع.');
    },
    async restoreSharedSession() {
      const tenantId=String(localStorage.getItem('bakry_cloud_session_tenant_id')||'').trim().toLowerCase();
      if(!/^[0-9a-f-]{36}$/.test(tenantId)) return false;
      const sharedLast=Number(localStorage.getItem('bakry_cloud_last_activity_v1'))||0;
      if(sharedLast && Date.now()-sharedLast>=3600000){
        await window.BakryAuthSessionCoordinator?.expire('idle');
        return false;
      }
      await MotoDB.selectTenantPartition(tenantId,null);
      await MotoDB.ensureReady();
      const shared=await MotoDB.getMeta('cloud_shared_session_v1').catch(()=>null);
      const refreshToken=await MotoDB.getMeta('cloud_refresh_token').catch(()=>null);
      if(!refreshToken) {
        await window.BakryAuthSessionCoordinator?.expire('logout');
        return false;
      }
      const localActivity=sharedLast||Number(shared?.lastActivityAt)||Number(await MotoDB.getMeta('cloud_session_last_activity_at').catch(()=>0));
      if(localActivity && Date.now()-localActivity>=3600000){
        await window.BakryAuthSessionCoordinator?.expire('idle');
        return false;
      }
      this.apiBase=this.normalizeBase(this.getConfiguredApiBase());
      if(shared?.accessToken && Number(shared.accessExpiresAt)>Date.now()+60000 && String(shared.tenantId).toLowerCase()===tenantId){
        this.token=String(shared.accessToken); this.user=shared.user||null; this.tenant=shared.tenant||null;
        this.deviceMode=shared.deviceMode||shared.tenant?.device_mode||'cloud_only'; this.active=true;
        sessionStorage.setItem('bakry_tenant_token',this.token);
        if(this.user?.role) sessionStorage.setItem('motomax_session',this.user.role);
        return true;
      }
      if(!await this.refreshSession()) return false;
      if(String(this.tenant?.id||'').toLowerCase()!==tenantId) throw new Error('الجلسة المحفوظة لا تخص المنشأة الحالية؛ أوقفنا الاستعادة لحماية البيانات.');
      if(this.user?.role) sessionStorage.setItem('motomax_session',this.user.role);
      return true;
    },
    async refreshSession() {
      if (this._refreshPromise) return this._refreshPromise;
      this._refreshPromise = this.withAuthRefreshLock(async () => {
        const refreshToken = await MotoDB.getMeta('cloud_refresh_token').catch(() => null);
        if (!refreshToken || !navigator.onLine) return false;
        const base = this.normalizeBase(this.apiBase || this.getConfiguredApiBase());
        let response;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
        try { response = await fetch(`${base}/api/auth/tenant-refresh`, { method:'POST', mode:'cors', credentials:'omit', cache:'no-store', headers:{'Content-Type':'application/json','Accept':'application/json'}, body:JSON.stringify({refresh_token:refreshToken}), ...(controller ? {signal:controller.signal} : {}) }); }
        catch (error) { if (error instanceof TypeError || error?.name === 'AbortError') return false; throw error; }
        finally { if (timer) clearTimeout(timer); }
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.token || !data.tenant?.id) {
          this.lastRefreshError=data.error||`http_${response.status}`;
          if (response.status === 401 && ['refresh_session_invalid','refresh_token_invalid','tenant_idle_timeout'].includes(data.error)) await MotoDB.putMeta('cloud_refresh_invalid', new Date().toISOString()).catch(()=>{});
          return false;
        }
        const expected=String(localStorage.getItem('bakry_cloud_session_tenant_id')||localStorage.getItem('bakry_paired_tenant_id')||'').toLowerCase();
        if(expected && expected!==String(data.tenant.id).toLowerCase()) throw new Error('معرّف المنشأة في جلسة المزامنة لا يطابق مساحة التخزين المحلية. أوقفنا المزامنة لحماية البيانات.');
        const localGeneration = await MotoDB.getMeta('cloud_data_generation').catch(() => null);
        const remoteGeneration = String(data.tenant.data_generation || 1);
        if (localGeneration && String(localGeneration) !== remoteGeneration) {
          const error = new Error('اكتشفنا أن بيانات المنشأة على السيرفر أُعيد ضبطها بعد آخر مزامنة لهذا الجهاز. أوقفنا المزامنة ولم نحذف النسخة المحلية؛ نزّل نسخة استرداد ثم نفّذ استعادة السحابة من شاشة الدخول.');
          error.code = 'tenant_data_reset_required';
          throw error;
        }
        const deviceMode=data.device_mode||data.tenant.device_mode||'cloud_only';
        this.token = data.token; this.user = data.user; this.tenant = data.tenant; this.active = true;
        this.deviceMode=deviceMode;
        await MotoDB.putMeta('cloud_device_mode', deviceMode);
        this.sessionMode=deviceMode==='primary'?'local':'cloud';
        this.apiBase = base; sessionStorage.setItem('bakry_tenant_token', data.token);
        localStorage.setItem('bakry_cloud_device_mode',deviceMode);
        localStorage.setItem('bakry_cloud_session_tenant_id',String(data.tenant.id).toLowerCase());
        if(deviceMode==='primary') localStorage.setItem('bakry_paired_tenant_id',String(data.tenant.id));
        else localStorage.removeItem('bakry_paired_tenant_id');
        await MotoDB.putMeta('cloud_refresh_token', String(data.refresh_token || refreshToken));
        await MotoDB.putMeta('cloud_subscription', JSON.stringify(data.tenant.subscription || null));
        await MotoDB.putMeta('cloud_data_generation', String(data.tenant.data_generation || 1));
        if (data.tenant.slug) localStorage.setItem('bakry_tenant_slug', String(data.tenant.slug));
        if (data.user?.username) localStorage.setItem('bakry_tenant_username', String(data.user.username));
        await this.rememberSharedSession(data.token,data.user,data.tenant,data.expires_in||28800);
        this.lastRefreshError='';
        this.updateTrialBanner(); this.updateBadge();
        return true;
      }).finally(() => { this._refreshPromise = null; });
      return this._refreshPromise;
    },
    async restorePairedSession(tenantId, expectedRole) {
      const id = String(tenantId || localStorage.getItem('bakry_paired_tenant_id') || '').toLowerCase();
      if (!id || !/^[0-9a-f-]{36}$/.test(id)) return false;
      const base = this.normalizeBase(this.getConfiguredApiBase());
      this.apiBase = base;
      this.sessionMode = 'local';
      const ok = await this.refreshSession();
      if (!ok) return false;
      if (this.deviceMode !== 'primary') { localStorage.removeItem('bakry_paired_tenant_id'); this.stop(); return false; }
      if (String(this.tenant?.id || '').toLowerCase() !== id) { this.stop(); throw new Error('الجلسة السحابية التي تم استعادتها تخص منشأة أخرى؛ أوقفنا المزامنة.'); }
      if (expectedRole && this.user?.role !== expectedRole) { this.stop(); return false; }
      this.sessionMode = 'local';
      this.active = true;
      return true;
    },
    enablePairedRetry(tenantId, expectedRole) {
      this._pairedTenantId = String(tenantId || '');
      this._pairedExpectedRole = String(expectedRole || '');
      if (this._pairedRetryHandler) window.removeEventListener('online', this._pairedRetryHandler);
      this._pairedRetryHandler = async () => {
        if (this.isActive() || !navigator.onLine || !this._pairedTenantId) return;
        try {
          const restored = await this.restorePairedSession(this._pairedTenantId, this._pairedExpectedRole);
          if (!restored) return;
          await this.bootstrap();
          this.startPolling();
        } catch (error) { this.setError(error.message); }
      };
      window.addEventListener('online', this._pairedRetryHandler);
      clearInterval(this._pairedRetryTimer);
      this._pairedRetryTimer=setInterval(()=>this._pairedRetryHandler?.(),15000);
      if(navigator.onLine)setTimeout(()=>this._pairedRetryHandler?.(),500);
    },
    updateTrialBanner() {
      const banner = document.getElementById('trial-mode-banner');
      if (!banner) return;
      const subscription = this.tenant?.subscription || {};
      const durationCode = subscription.duration_code || subscription.durationCode;
      if (durationCode !== 'trial_2days') { banner.classList.add('hidden'); banner.textContent=''; return; }
      const end = subscription.ends_at || subscription.endsAt;
      const remaining = end ? Math.max(0, new Date(end).getTime() - Date.now()) : 0;
      const hours = Math.floor(remaining / 3600000); const minutes = Math.floor((remaining % 3600000) / 60000);
      banner.textContent = remaining > 0 ? `هذه نسخة تجريبية — متبقي ${hours} ساعة و${minutes} دقيقة` : 'انتهت الفترة التجريبية؛ تواصل مع إدارة النظام لتفعيل الاشتراك.';
      banner.classList.remove('hidden');
    },
    normalizeBase(value) {
      let u; try { u=new URL(String(value||'').trim()); } catch { throw new Error('رابط السيرفر غير صحيح.'); }
      const local=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
      if(u.protocol!=='https:' && !(local&&u.protocol==='http:')) throw new Error('يجب استخدام HTTPS مع السيرفر الخارجي.');
      u.hash='';u.search='';
      const normalizedPath=u.pathname.replace(/\/+$/,'').replace(/\/api$/i,'');
      return u.origin+normalizedPath;
    },
    async diagnoseTransportFailure(path) {
      // A read-only health probe distinguishes an unreachable Worker from a
      // failed POST preflight. It never sends or refreshes an auth token.
      const controller=typeof AbortController!=='undefined'?new AbortController():null;
      const timer=controller?setTimeout(()=>controller.abort(),5000):null;
      try {
        const response=await fetch(`${this.apiBase}/api/health`,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',headers:{'Accept':'application/json'},...(controller?{signal:controller.signal}:{})});
        const body=await response.json().catch(()=>({}));
        if (body?.error==='worker_runtime_configuration_missing') return 'وصل الطلب إلى Cloudflare Worker، لكن توجد إعدادات تشغيل ناقصة بالخادم. راجع سجلات Worker وإعداداته.';
        if (body?.database==='unavailable') return 'Cloudflare Worker يعمل، لكن الاتصال بقاعدة Neon غير متاح حاليًا.';
        if (response.ok) return `Cloudflare Worker يستجيب، لكن طلب ${path} لم يكتمل. يُرجى فحص طلب OPTIONS/CORS وسجلات Worker.`;
        return `Cloudflare Worker يستجيب بحالة HTTP ${response.status}، لكن طلب ${path} لم يكتمل. راجع سجلات Worker.`;
      } catch (_) {
        return 'تعذر الوصول إلى Cloudflare Worker من المتصفح. تحقق من نشر Worker وعنوانه واتصال الإنترنت وإعدادات CORS.';
      } finally { if(timer) clearTimeout(timer); }
    },
    async request(path,options={}) {
      const controller=typeof AbortController!=='undefined'?new AbortController():null;
      const timeoutMs=Number(options.timeoutMs)||65000;
      const timer=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
      const requestOptions={...options};
      delete requestOptions.timeoutMs;
      const authRetried = requestOptions._authRetried === true;
      delete requestOptions._authRetried;
      let response;
      try {
        response=await fetch(`${this.apiBase}${path}`,{cache:'no-store',credentials:'omit',...requestOptions,...(controller?{signal:controller.signal}:{}),headers:{...(requestOptions.headers||{}),'Authorization':`Bearer ${this.token}`}});
      } catch(error) {
        if(timer) clearTimeout(timer);
        if(error?.name==='AbortError') { const wrapped = new Error(`انتهت مهلة طلب السحابة (${path}) بعد ${Math.round(timeoutMs/1000)} ثانية. أعد المحاولة؛ البيانات المحلية لم تُحذف.`); wrapped.path=String(path); wrapped.code='cloud_request_timeout'; throw wrapped; }
        if(error instanceof TypeError) { const diagnosis=await this.diagnoseTransportFailure(path); const wrapped = new Error(diagnosis); wrapped.path=String(path); wrapped.code='cloud_network_error'; throw wrapped; }
        throw error;
      }
      // Keep the deadline active until the response body is fully consumed. Large
      // tenant snapshots can spend far longer in response.json() than in fetch().
      let body={};
      const responseContentType=String(response.headers?.get?.('content-type')||'');
      const responseIsJson=/application\/(?:[a-z0-9.+-]*\+)?json/i.test(responseContentType);
      try {
        if(responseIsJson || !responseContentType) body=await response.json().catch(()=>({}));
        else if(!response.ok) await response.text().catch(()=>'' );
      }
      catch(error) {
        if(error?.name==='AbortError') { const wrapped = new Error(`انتهت مهلة قراءة استجابة السحابة (${path}) بعد ${Math.round(timeoutMs/1000)} ثانية. لم تُحذف البيانات المحلية.`); wrapped.path=String(path); wrapped.code='cloud_response_timeout'; throw wrapped; }
        throw error;
      } finally { if(timer) clearTimeout(timer); }
      if(!response.ok){
        if (response.status === 401 && body.error === 'tenant_unauthorized' && !authRetried) {
          const refreshed = await this.refreshSession().catch(() => false);
          if (refreshed) return this.request(path, { ...options, _authRetried: true });
        }
        if (body.error === 'tenant_data_reset_required') {
          sessionStorage.removeItem('bakry_tenant_token');
          localStorage.setItem('bakry_login_mode','cloud');
          if (!window.__bakryTenantResetReloading) {
            window.__bakryTenantResetReloading = true;
            setTimeout(() => window.location.reload(), 250);
          }
        }
        const requestId=String(body.request_id || response.headers?.get?.('X-Request-Id') || response.headers?.get?.('X-Worker-Request-Id') || '');
        const cfRay=String(response.headers?.get?.('cf-ray')||'').slice(0,100);
        const retryAfterHeader=Number(response.headers?.get?.('Retry-After'));
        const failedPath=String(path || '').slice(0,120);
        const edgeHtml503=response.status===503 && !responseIsJson;
        const map={invalid_password:'كلمة مرور مدير المنشأة غير صحيحة. لم يتم تغيير الجهاز الأساسي.',primary_device_confirmation_required:'يجب تأكيد نقل صلاحية الجهاز الأساسي وإدخال كلمة مرور المدير.',tenant_device_revoked:'تم إلغاء اعتماد هذا الجهاز. سجّل الدخول مجددًا من جهاز معتمد أو اطلب من مدير المنشأة اعتماد الجهاز الحالي.',internal_error:`حدث خطأ داخلي في الخادم أثناء الطلب ${failedPath} (HTTP ${response.status}). رقم المتابعة: ${requestId || 'غير متاح'}. لم يتم حذف بياناتك؛ أرسل رقم المتابعة لفحص سجلات Cloudflare Worker.`,origin_not_allowed:'الخادم رفض الطلب بسبب إعداد CORS. تأكد من السماح لأصل https://bakry-erp.github.io في إعداد CORS لدى Cloudflare Worker.',tenant_unauthorized:'انتهت جلسة السيرفر؛ سجّل الدخول مرة أخرى.',tenant_idle_timeout:'انتهت الجلسة بعد ساعة من عدم النشاط. سجّل الدخول مرة أخرى لحماية بياناتك.',tenant_session_invalid:'الجلسة غير صالحة؛ سجّل الدخول مرة أخرى.',tenant_data_reset_required:'تم مسح بيانات المنشأة من جهاز آخر. سيتم تحديث الجلسة؛ سجّل الدخول مرة أخرى للمتابعة.',license_inactive:'حالة ترخيص المنشأة غير معروفة أو غير مفعّلة.',tenant_suspended:'تم إيقاف المنشأة من لوحة المالك.',tenant_user_inactive:'حساب المستخدم موقوف؛ راجع مدير المنشأة.',subscription_missing:'لا يوجد اشتراك مرتبط بهذه المنشأة.',subscription_suspended:'الاشتراك موقوف من لوحة المالك.',subscription_expired:'انتهى الاشتراك.',subscription_not_started:'لم يبدأ الاشتراك بعد.',subscription_schema_not_migrated:'قاعدة بيانات الاشتراكات لم يتم تجهيزها بعد.',forbidden:'صلاحيات حسابك لا تسمح بهذه العملية.',sync_conflict:'يوجد تعديل متعارض على سجل محدد؛ احتفظنا به للمراجعة وتستمر مزامنة السجلات السليمة.',sync_tenant_mismatch:'رفض الخادم عملية لا تخص المنشأة المسجلة في الجلسة. احتفظنا بالعملية ولم نرفعها.',sync_device_mismatch:'رفض الخادم عملية من جهاز آخر. احتفظنا بالعملية ولم نرفعها.',sync_device_mode_mismatch:'وضع الجهاز لا يسمح برفع هذه العملية. احتفظنا بها للمراجعة.',device_identity_required:'لا توجد هوية جهاز معتمدة لهذه الجلسة؛ لم نرفع العمليات المعلقة.',sync_device_mode_required:'بيانات وضع الجهاز ناقصة؛ لم نرفع العملية.',unknown_store:'جدول غير معروف على السيرفر.',engine_not_enabled_yet:'هذا المحرك محفوظ للتفعيل مستقبلًا؛ PostgreSQL ما زال محرك التشغيل الفعلي.',s3_backup_config_incomplete:'أكمل رابط التخزين واسم الحاوية ومفتاح الوصول والمفتاح السري قبل تفعيل النسخ السحابي.',cloud_backup_disabled:'النسخ السحابي غير مفعّل.',backup_too_large:'حجم النسخة الاحتياطية تجاوز الحد المسموح (25 ميجابايت).',webhook_url_must_be_public_https:'يجب أن يكون رابط الاستقبال HTTPS عامًا وليس عنوانًا محليًا أو خاصًا.',webhook_host_unresolved:'تعذر التحقق من عنوان خادم الاستقبال.',s3_credentials_missing:'بيانات دخول التخزين S3 غير مكتملة.',s3_endpoint_invalid:'رابط S3 غير صالح. استخدم عنوان HTTPS أساسيًا بدون مسار إضافي.',s3_bucket_invalid:'اسم حاوية S3 غير صالح.',webhook_url_invalid:'رابط Webhook غير صالح. أدخل عنوان HTTPS صحيحًا.',backup_provider_invalid:'نوع النسخ السحابي غير مدعوم.',settings_encryption_key_unavailable:'مفتاح تشفير الإعدادات غير مضبوط بشكل صحيح (32 حرفًا على الأقل).',backup_upload_timeout:'انتهت مهلة رفع النسخة السحابية. افحص اتصال الخادم وحاول مرة أخرى.',backup_upload_network_error:'تعذر الاتصال بمخزن النسخ السحابي. راجع الرابط وإعدادات التخزين.',backup_upload_failed_400:'رفض مخزن النسخ السحابية الطلب (400). راجع إعدادات الحاوية والمنطقة.',backup_upload_failed_401:'مخزن النسخ السحابي رفض بيانات الاعتماد (401).',backup_upload_failed_403:'لا توجد صلاحية للرفع إلى مخزن النسخ السحابي (403).',backup_upload_failed_404:'لم يتم العثور على الحاوية أو مسار النسخ السحابي (404).'};
        const uploadFailure=/^backup_upload_failed_(\d+)$/.exec(String(body.error||''));
        const fallbackError=uploadFailure?`رفض مخزن النسخ السحابي الطلب (HTTP ${uploadFailure[1]}). راجع صلاحيات الحاوية وإعدادات الوجهة.`:body.error;
        let message=edgeHtml503
          ? `أعاد Cloudflare استجابة HTML بحالة 503 بدل استجابة API لطلب ${failedPath}. احتفظنا بالعمليات محليًا ولم نعتبرها مرفوعة. أوقفنا المحاولات المتكررة مؤقتًا. رقم المتابعة: ${requestId || cfRay || 'غير متاح'}.`
          : (map[body.error]||fallbackError||`فشل اتصال السيرفر أثناء الطلب ${failedPath} (HTTP ${response.status}).`);
        if (response.status >= 500 && body.error !== 'internal_error' && !edgeHtml503) {
          message += ` المسار: ${failedPath}. رقم المتابعة: ${requestId || cfRay || 'غير متاح'}.`;
        }
        const error=new Error(message);
        error.status=response.status;error.payload=body;error.path=failedPath;error.requestId=requestId;error.cfRay=cfRay;
        error.retryAfterSeconds=Number.isFinite(retryAfterHeader)&&retryAfterHeader>0?retryAfterHeader:null;
        error.code=String(body.error || (edgeHtml503?'cloudflare_edge_503':`http_${response.status}`));
        throw error;
      }
      return body;
    },
    async validateSession(){ return this.request('/api/auth/me'); },
    async claimPrimaryDevice(){
      if(!this.isActive() || this.user?.role!=='admin') throw new Error('اعتماد الجهاز الأساسي متاح لمدير المنشأة فقط.');
      if(!this.initialSyncReady) throw new Error('انتظر اكتمال تنزيل بيانات المنشأة قبل اعتماد هذا الجهاز.');
      const current=await MotoDB.getOutbox();
      const password=window.prompt(current.length ? `توجد ${current.length} تغييرات محلية محفوظة. سيحاول هذا الجهاز مزامنتها بعد اعتماده أساسيًا، ولن تُحذف إذا ظهر تعارض. أدخل كلمة مرور مدير المنشأة للمتابعة:` : 'أدخل كلمة مرور مدير المنشأة لتأكيد اعتماد هذا الجهاز الأساسي:');
      if(!password) return false;
      if(!window.confirm('سيصبح هذا الجهاز هو الجهاز الأساسي الوحيد. ستتحول بقية الأجهزة إلى وضع سحابي فقط. هل تريد المتابعة؟')) return false;
      const data=await this.request('/api/auth/tenant-device/claim-primary',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password,confirm:true,device_label:this.getDeviceLabel()})});
      this.token=data.token; this.deviceMode='primary'; this.sessionMode='primary';
      if(this.tenant) this.tenant.device_mode='primary';
      sessionStorage.setItem('bakry_tenant_token',data.token);
      localStorage.setItem('bakry_cloud_device_mode','primary');
      await MotoDB.putMeta('cloud_device_mode','primary');
      localStorage.setItem('bakry_paired_tenant_id',String(this.tenant.id));
      const refreshToken=await MotoDB.getMeta('cloud_refresh_token').catch(()=>null);
      if(refreshToken) await this.persistCloudSession(refreshToken,{paired:true});
      this.initialSyncReady=true;
      this.blockedOutboxCount=0;
      this.updateBadge();
      try { await this.sync(); } catch(error) { this.setError(error.message); window.alert('تم اعتماد هذا الجهاز كالجهاز الأساسي، لكن توجد تغييرات تحتاج مراجعة قبل رفعها. لم تُحذف البيانات المحلية: '+error.message); return true; }
      window.alert('تم اعتماد هذا الجهاز كالجهاز الأساسي. سيعمل الآن بالتخزين المحلي والمزامنة السحابية التلقائية.');
      return true;
    },
    stableRecord(record){ return JSON.stringify(stripMeta(record || {})); },
    async enqueue(store,action,row){
      if(!STORES.includes(store)) return;
      const recordUuid=row._cloudUuid || uuid();
      const baseRevision=Math.max(0,Number(row._cloudRevision)||0);
      const sessionTenant=String(this.tenant?.id||'').trim().toLowerCase();
      const partition=String(await MotoDB.getMeta('tenant_partition_id').catch(()=> '')||'').trim().toLowerCase();
      const savedTenant=String(await MotoDB.getMeta('cloud_tenant_id').catch(()=> '')||'').trim().toLowerCase();
      if(partition && savedTenant && partition!==savedTenant) throw new Error('هوية مساحة التخزين المحلية غير متطابقة؛ لم نضف العملية إلى طابور المزامنة.');
      if(sessionTenant && ((partition && partition!==sessionTenant)||(savedTenant && savedTenant!==sessionTenant))) throw new Error('جلسة المنشأة لا تطابق مساحة التخزين المحلية؛ أوقفنا إضافة العملية لحماية البيانات.');
      const tenantId=sessionTenant || (partition && (!savedTenant || partition===savedTenant) ? partition : '');
      const deviceId=this.getDeviceIdentity();
      const storedMode=await MotoDB.getMeta('cloud_device_mode').catch(()=>null);
      const deviceMode=String(this.isActive()?this.deviceMode:(storedMode||localStorage.getItem('bakry_cloud_device_mode')||'')).trim().toLowerCase();
      const identity=tenantId && deviceId && ['primary','cloud_only'].includes(deviceMode)
        ? {tenant_id:tenantId,device_id:deviceId,device_mode:deviceMode}
        : {};
      const pending=await MotoDB.getOutbox();
      const sameRecord=pending.filter(op=>op.store_name===store&&op.record_uuid===recordUuid);
      const sameIdentity=op=>identity.tenant_id && op.tenant_id===identity.tenant_id && op.device_id===identity.device_id && ['primary','cloud_only'].includes(op.device_mode);
      const existing=sameRecord.find(op=>sameIdentity(op)&&!this.inFlight.has(op.operation_uuid));
      const sending=sameRecord.find(op=>sameIdentity(op)&&this.inFlight.has(op.operation_uuid));
      // Never coalesce a new edit into an operation whose tenant/device ownership is unknown or different.
      const nextBase=existing?.base_revision ?? (sending ? Number(sending.base_revision)+1 : baseRevision);
      const operation={
        operation_uuid:existing?.operation_uuid||uuid(), record_uuid:recordUuid, store_name:store,
        action, base_revision:nextBase,
        created_at:existing?.created_at||new Date().toISOString(),
        ...identity,
        record_id:Number(row.id),
        ...(action==='put'?{record_data:stripMeta(row)}:{record_snapshot:stripMeta(row)})
      };
      await MotoDB.putOutbox(operation);
      const latest=await MotoDB.getOutbox().catch(()=>[]);
      window.__bakryPendingCount=latest.length;
      this.updateBadge();
      if(this.isActive()) { this.broadcastRealtimeHint('local-change'); this.schedule(180); }
    },
    isTransientSyncFailure(error){
      const status=Number(error?.status)||0;
      if(status>=500 || [408,425,429].includes(status)) return true;
      const code=String(error?.code||'').toLowerCase();
      if(['cloud_request_timeout','cloud_response_timeout','cloud_network_error','cloudflare_edge_503','networkerror'].includes(code)) return true;
      return error?.name==='TypeError';
    },
    async getSyncRetryState(){
      try {
        const value=await MotoDB.getMeta('cloud_sync_retry_state');
        if(!value || typeof value!=='object') { this._syncRetryState=null; return null; }
        const currentTenant=String(this.tenant?.id||'').trim().toLowerCase();
        const savedTenant=String(value.tenantId||'').trim().toLowerCase();
        if(savedTenant && currentTenant && savedTenant!==currentTenant) { this._syncRetryState=null; return null; }
        this._syncRetryState={
          failures:Math.max(0,Number(value.failures)||0),retryAt:Number(value.retryAt)||0,
          lastCode:String(value.lastCode||''),lastStatus:Number(value.lastStatus)||0,
          tenantId:currentTenant||savedTenant
        };
        return this._syncRetryState;
      } catch(_) { return this._syncRetryState||null; }
    },
    async deferAutomaticSync(){
      if(this._syncRetryState?.retryAt>Date.now()) return true;
      const state=await this.getSyncRetryState();
      return Boolean(state && state.retryAt>Date.now());
    },
    async recordSyncFailure(error){
      if(!this.isTransientSyncFailure(error)) return null;
      try {
        const previous=await this.getSyncRetryState();
        const failures=Math.min(8,(previous?.failures||0)+1);
        // 30s, 60s, 120s, 240s, then 5m. Persisted in tenant IndexedDB so reloads do not restart a tight loop.
        const backoffMs=Math.min(300000,30000*Math.pow(2,Math.min(4,failures-1)));
        const retryAfterMs=Math.max(0,Math.min(300000,(Number(error?.retryAfterSeconds)||0)*1000));
        const delayMs=Math.min(300000,Math.max(backoffMs,retryAfterMs));
        const state={version:1,tenantId:String(this.tenant?.id||'').trim().toLowerCase(),failures,retryAt:Date.now()+delayMs,lastCode:String(error?.code||error?.status||error?.name||'sync_failed').slice(0,80),lastStatus:Number(error?.status)||0};
        await MotoDB.putMeta('cloud_sync_retry_state',state);
        this._syncRetryState=state;
        return state;
      } catch(_) { return null; }
    },
    async clearSyncRetryState(){
      this._syncRetryState=null;
      try { await MotoDB.deleteMeta('cloud_sync_retry_state'); } catch(_) {}
    },
    schedule(delay=0){ if(!this.isActive()||this.bootstrapping)return; if(this.running){this.needsSync=true;return;} clearTimeout(this._scheduleTimer); this._scheduleTimer=setTimeout(()=>this.sync().catch(e=>this.setError(e.message)),delay); },
    setError(message){ this.lastError=String(message||'تعذر الاتصال'); this.updateBadge(); },
    updateBadge(){
      const badge=document.getElementById('dashboard-cloud-status'); if(!badge)return;
      const label=document.createElement('span');
      label.className='badge-status';
      const pendingCount=window.__bakryPendingCount||0;
      if(!this.isActive()){ label.textContent=`وضع محلي مستقل على هذا الجهاز${pendingCount?` — ${pendingCount} تغييرات محفوظة محليًا`:''}`; badge.replaceChildren(label); return; }
      if(this._syncRetryState?.retryAt>Date.now()) { label.classList.add('pending'); label.textContent=`المزامنة مؤجلة مؤقتًا بعد تعذر الاتصال؛ ${pendingCount} عملية محفوظة محليًا وستتم إعادة المحاولة تلقائيًا.`; }
      else if(this.lastError){ label.classList.add('danger'); label.textContent=`مزامنة متوقفة: ${this.lastError}`; }
      else if(!this.initialSyncReady) { label.classList.add('pending'); label.textContent=this.isPrimaryDevice()?'جارٍ تجهيز التخزين المحلي والسحابي للجهاز الأساسي.':'جارٍ تحميل نسخة المنشأة السحابية؛ التعديل سيتاح بعد اكتمال التحميل.'; }
      else { label.classList.add('success'); label.textContent=`${this.isPrimaryDevice()?'الجهاز الأساسي — تخزين محلي وسحابي':'جهاز سحابي — المزامنة التلقائية'}${pendingCount?` — ${pendingCount} عملية معلقة`:''}`; }
      const warnings=[];
      if(this.blockedOutboxCount>0){ const warning=document.createElement('small'); warning.className='badge-status danger'; warning.textContent=`هناك ${this.blockedOutboxCount} عمليات محفوظة محليًا خارج نطاق هذا الجهاز/المنشأة أو ناقصة الهوية؛ تم الاحتفاظ بها دون رفع أو حذف.`; warnings.push(warning); }
      if(this.syncConflictCount>0){ const warning=document.createElement('small'); warning.className='badge-status pending'; warning.textContent=`يوجد ${this.syncConflictCount} تعارض سجل معزول للمراجعة؛ تستمر مزامنة العمليات السليمة.`; warnings.push(warning); }
      badge.replaceChildren(label,...warnings);
      window.App?.DeviceManagement?.refreshPrimaryPanel?.();
    },
    async fetchAll({onProgress}={}){
      const allowed=READABLE[this.user?.role]||[];
      const result={}; const cursors=[]; let completed=0;
      await Promise.all(allowed.map(async store=>{
        const data=await this.request(`/api/stores/${encodeURIComponent(store)}`,{timeoutMs:120000});
        result[store]=data.items||[];
        if(data.server_time)cursors.push(new Date(data.server_time).getTime());
        completed++;
        try { onProgress?.({completed,total:allowed.length,store,records:(data.items||[]).length}); } catch(_) {}
      }));
      if(cursors.length){ const minTime=Math.min(...cursors); result.__syncCursor={updated_at:new Date(minTime).toISOString(),record_uuid:'00000000-0000-0000-0000-000000000000'}; }
      return result;
    },
    async fetchChanges(cursor){
      const updatedAt=cursor?.updated_at || '1970-01-01T00:00:00.000Z';
      const recordUuid=cursor?.record_uuid || '00000000-0000-0000-0000-000000000000';
      const query=`?since_updated_at=${encodeURIComponent(updatedAt)}&since_record_uuid=${encodeURIComponent(recordUuid)}`;
      return this.request(`/api/sync/changes${query}`);
    },
    async _applyRemoteDeltaUnlocked(items=[]){
      const pendingOps=await MotoDB.getOutbox();
      const pending=new Set(pendingOps.map(op=>`${op.store_name}:${op.record_uuid}`));
      const grouped=new Map();
      const localCache=new Map();
      for(const item of items){
        const store=item.store_name;
        if(!STORES.includes(store))continue;
        if(pending.has(`${store}:${item.record_uuid}`))continue;
        if(!grouped.has(store)){
          grouped.set(store,{puts:[],deletes:[]});
          const rows=await MotoDB.getAll(store);
          localCache.set(store,{rows,byUuid:new Map(rows.filter(row=>row._cloudUuid).map(row=>[row._cloudUuid,row])),byId:new Map(rows.map(row=>[Number(row.id),row]))});
        }
        const bucket=grouped.get(store); const cache=localCache.get(store);
        const local=cache.byUuid.get(item.record_uuid) || cache.byId.get(Number(item.record_data?.id));
        if(local && local._cloudUuid && local._cloudUuid!==item.record_uuid){
          const error=new Error(`حماية المزامنة: يوجد تعارض في رقم السجل ${store} رقم ${item.record_data?.id}. لم نستبدل البيانات المحلية.`);
          error.code='cloud_sync_conflict_local_uuid_collision';
          error.diagnostics={conflict_type:'local_uuid_collision',store_name:store,record_id:Number(item.record_data?.id)||0,local_revision:Number(local._cloudRevision)||0,server_revision:Number(item.revision)||0,pending_count:pending.size};
          throw error;
        }
        if(item.deleted_at){
          if(local && local._cloudUuid===item.record_uuid)bucket.deletes.push(Number(local.id));
          continue;
        }
        const row={...(item.record_data||{}),_cloudUuid:item.record_uuid,_cloudRevision:Number(item.revision)||1};
        if(local && local._cloudUuid===item.record_uuid && Number(local._cloudRevision||0)>=Number(item.revision||0) && this.stableRecord(local)!==this.stableRecord(row)){
          const rebased={...local,_cloudRevision:Number(item.revision)||0};
          await MotoDB.rawPut(store,rebased);
          await this.enqueue(store,'put',rebased);
          pending.add(`${store}:${item.record_uuid}`);
          continue;
        }
        bucket.puts.push(row);
        cache.byUuid.set(item.record_uuid,row);cache.byId.set(Number(row.id),row);
      }
      for(const [store,change] of grouped){
        if(typeof MotoDB.rawApplyRemoteBatch==='function') await MotoDB.rawApplyRemoteBatch(store,change.puts,change.deletes);
        else { for(const id of change.deletes)await MotoDB.rawDelete(store,id);for(const row of change.puts)await MotoDB.rawPut(store,row); }
        window.App?.invalidateDataSnapshot?.(store);
        this._pendingViewRefreshStores.add(store);
      }
      await this.flushPendingViewRefresh();
    },
    async exportLocalConflictBackup(){
      if(!this.tenant?.id)throw new Error('لا توجد هوية منشأة مؤكدة لتصدير النسخة المحلية.');
      const partition=await MotoDB.getMeta('tenant_partition_id');
      const cloudTenant=await MotoDB.getMeta('cloud_tenant_id');
      if(String(partition||'').toLowerCase()!==String(this.tenant.id).toLowerCase() || (cloudTenant && String(cloudTenant).toLowerCase()!==String(this.tenant.id).toLowerCase()))
        throw new Error('قاعدة البيانات المحلية لا تطابق المنشأة السحابية؛ أوقفنا التصدير لحماية البيانات.');
      const stores={}; let total=0;
      for(const store of STORES){ stores[store]=await MotoDB.getAll(store); total+=stores[store].length; }
      const payload={format:'bakry-erp-local-conflict-recovery',version:1,created_at:new Date().toISOString(),tenant:{id:this.tenant.id,slug:this.tenant.slug||'',name:this.tenant.name||''},
        metadata:{tenant_partition_id:partition,cloud_tenant_id:cloudTenant,data_generation:await MotoDB.getMeta('cloud_data_generation')},stores,outbox:await MotoDB.getOutbox()};
      const filename=`Bakry_ERP_Recovery_${String(this.tenant.slug||this.tenant.id).replace(/[^a-z0-9_-]/gi,'_')}_${new Date().toISOString().replace(/[:.]/g,'-')}.json`;
      const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'});
      const url=URL.createObjectURL(blob); const link=document.createElement('a'); link.href=url; link.download=filename; link.style.display='none'; document.body.appendChild(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),1500);
      return {filename,total,bytes:blob.size};
    },
    async restoreLocalReplicaFromCloud(){
      const outcome=await this.withSyncLock(async()=>{
        if(!this.isActive() || !this.tenant?.id)throw new Error('سجّل الدخول السحابي أولًا قبل استعادة نسخة Neon.');
        const partition=await MotoDB.getMeta('tenant_partition_id');
        const cloudTenant=await MotoDB.getMeta('cloud_tenant_id');
        if(String(partition||'').toLowerCase()!==String(this.tenant.id).toLowerCase() || (cloudTenant && String(cloudTenant).toLowerCase()!==String(this.tenant.id).toLowerCase()))
          throw new Error('قاعدة البيانات المحلية لا تطابق المنشأة السحابية؛ أوقفنا الاستعادة لحماية البيانات.');
        await MotoDB.clearTenantReplicaForCloudRestore(this.tenant.id, this.tenant.data_generation || 1);
        const remote=await this.fetchAll();
        await this.applyRemote(remote);
        if(remote.__syncCursor)await MotoDB.putMeta('cloud_sync_cursor',JSON.stringify(remote.__syncCursor));
        await MotoDB.putMeta('cloud_last_snapshot_at',new Date().toISOString());
        return true;
      });
      if(!outcome?.acquired)throw new Error('توجد عملية أخرى تستخدم قاعدة بيانات المنشأة؛ لم ننفذ الاستعادة.');
      return outcome.value;
    },
    async _applyRemoteUnlocked(remote){
      const outbox=await MotoDB.getOutbox();
      // Safely reconcile a legacy numeric-ID delete only when one remote row has
      // the same store, numeric ID and exact business payload as the saved snapshot.
      // This avoids turning an old local delete into a tombstone for another record.
      for (const operation of outbox) {
        if (operation?.action !== 'delete' || !operation.record_snapshot || !Number.isFinite(Number(operation.record_id))) continue;
        const candidates = (remote[operation.store_name] || []).filter(item =>
          !item.deleted_at && Number(item.record_data?.id) === Number(operation.record_id)
        );
        if (candidates.length !== 1) continue;
        const candidate = candidates[0];
        if (this.stableRecord(candidate.record_data) !== this.stableRecord(operation.record_snapshot)) continue;
        operation.record_uuid = candidate.record_uuid;
        operation.base_revision = Number(candidate.revision) || 0;
        operation.record_snapshot = candidate.record_data;
        await MotoDB.putOutbox(operation);
      }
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
          // The authenticated tenant generation has already been checked. An empty
          // server table with no tombstones is a missing snapshot, not proof that the
          // local table should be erased. Re-seed the cloud from the tenant partition.
          for(const row of confirmed){
            const recovered={...row,_cloudRevision:0};
            await MotoDB.rawPut(store,recovered);
            await this.enqueue(store,'put',recovered);
            pending.add(`${store}:${row._cloudUuid}`);
            window.BakryLoginDiagnostics?.record('cloud_empty_store_reseeded',{store_name:store,record_id:Number(row.id)||0,prior_revision:Number(row._cloudRevision)||0});
          }
        }
      }
      const verifiedTenantId = String(this.tenant?.id || '').toLowerCase();
      const localPartitionId = String(await MotoDB.getMeta('tenant_partition_id') || '').toLowerCase();
      const savedCloudTenantId = String(await MotoDB.getMeta('cloud_tenant_id') || '').toLowerCase();
      const canAdoptLegacyRows = Boolean(verifiedTenantId && localPartitionId === verifiedTenantId &&
        (!savedCloudTenantId || savedCloudTenantId === verifiedTenantId) && this.user?.role === 'admin');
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
            const error=new Error(`حماية البيانات: تعارض؛ السجل المحلي ${store} رقم ${id} لا يطابق سجل السيرفر. احتفظنا بالبيانات المحلية دون استبدال.`); error.code='cloud_sync_conflict_unowned_local_record'; error.diagnostics={conflict_type:'unowned_local_record',store_name:store,record_id:id,local_revision:0,server_revision:Number(remoteItem.revision)||0,pending_count:pending.size}; throw error;
          }
          if(remoteItem.deleted_at){
            if(local && local._cloudUuid===remoteItem.record_uuid) deletes.push(id);
            else if(local) { const error=new Error(`حماية البيانات: يوجد سجل محلي غير مرتبط بنفس معرّف الحذف في ${store} رقم ${id}. لم نحذفه.`); error.code='cloud_sync_conflict_tombstone_uuid_collision'; error.diagnostics={conflict_type:'tombstone_uuid_collision',store_name:store,record_id:id,local_revision:Number(local._cloudRevision)||0,server_revision:Number(remoteItem.revision)||0,pending_count:pending.size}; throw error; }
            continue;
          }
          if(pending.has(`${store}:${remoteItem.record_uuid}`))continue;
          const incoming={...data,id,_cloudUuid:remoteItem.record_uuid,_cloudRevision:Number(remoteItem.revision)||1};
          if(local && local._cloudUuid===remoteItem.record_uuid && Number(local._cloudRevision||0)>=Number(remoteItem.revision||0) && this.stableRecord(local)!==this.stableRecord(incoming)){
            const rebased={...local,_cloudRevision:Number(remoteItem.revision)||0};
            await MotoDB.rawPut(store,rebased);
            await this.enqueue(store,'put',rebased);
            pending.add(`${store}:${remoteItem.record_uuid}`);
            window.BakryLoginDiagnostics?.record('cloud_local_edit_rebased',{store_name:store,record_id:id,local_revision:Number(local._cloudRevision)||0,server_revision:Number(remoteItem.revision)||0});
            continue;
          }
          puts.push(incoming);
        }
        if(typeof MotoDB.rawApplyRemoteBatch==='function') await MotoDB.rawApplyRemoteBatch(store,puts,deletes);
        else {
          for(const id of deletes) await MotoDB.rawDelete(store,id).catch(()=>{});
          for(const row of puts) await MotoDB.rawPut(store,row);
        }
        const local=await MotoDB.getAll(store);
        for(const row of local){
          if(!row._cloudUuid) {
            // Legacy numeric-ID records can be adopted only from the already
            // UUID-bound tenant partition, and only by its admin. Unassigned
            // shared local databases never enter this path.
            const remoteSameId = items.find(item => Number(item.record_data?.id) === Number(row.id));
            if (canAdoptLegacyRows && !remoteSameId) {
              const adopted = { ...row, _cloudUuid: uuid(), _cloudRevision: 0 };
              await MotoDB.rawPut(store, adopted);
              await this.enqueue(store, 'put', adopted);
              pending.add(`${store}:${adopted._cloudUuid}`);
              window.BakryLoginDiagnostics?.record('cloud_legacy_tenant_record_adopted', { store_name: store, record_id: Number(row.id) || 0 });
            }
            continue;
          }
          if(pending.has(`${store}:${row._cloudUuid}`)) continue;
          if(!activeUuids.has(row._cloudUuid)) {
            const serverIdOwner=items.find(item=>Number(item.record_data?.id)===Number(row.id));
            if(serverIdOwner && serverIdOwner.record_uuid!==row._cloudUuid){
              const error=new Error(`حماية البيانات: السجل ${store} رقم ${row.id} له معرّف مختلف على السيرفر. احتفظنا بالنسخة المحلية ولم ندمجها.`); error.code='cloud_sync_conflict_server_record_id_collision'; error.diagnostics={conflict_type:'server_record_id_collision',store_name:store,record_id:Number(row.id)||0,local_revision:Number(row._cloudRevision)||0,server_revision:Number(serverIdOwner.revision)||0,pending_count:pending.size}; throw error;
            }
            // A physically missing row without an explicit tombstone is not a deletion.
            // The authenticated tenant generation already matched; restore this local row
            // as a new insert (base revision 0) so other devices can receive it.
            const recovered={...row,_cloudRevision:0};
            await MotoDB.rawPut(store,recovered);
            await this.enqueue(store,'put',recovered);
            pending.add(`${store}:${row._cloudUuid}`);
            window.BakryLoginDiagnostics?.record('cloud_orphan_record_requeued',{store_name:store,record_id:Number(row.id)||0,prior_revision:Number(row._cloudRevision)||0});
            continue;
          }
        }
      }
    },
    async applyRemoteDelta(...args){ return this.withRemoteApplyLock(()=>this._applyRemoteDeltaUnlocked(...args)); },
    async applyRemote(...args){ return this.withRemoteApplyLock(()=>this._applyRemoteUnlocked(...args)); },
    async flushOutbox({onProgress}={}){
      // Hold the data barrier while a batch is read, uploaded and acknowledged.
      // This prevents a second tab from coalescing an edit into an operation that
      // is already in flight, while the larger snapshot network fetch remains
      // outside the barrier so the primary device stays local-first.
      return this.withRemoteApplyLock(()=>this._flushOutboxUnlocked({onProgress}));
    },
    async _flushOutboxUnlocked({onProgress}={}){
      const allOperations=(await MotoDB.getOutbox()).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));
      const tenantId=String(this.tenant?.id||'').trim().toLowerCase();
      const partition=String(await MotoDB.getMeta('tenant_partition_id').catch(()=> '')||'').trim().toLowerCase();
      const savedTenant=String(await MotoDB.getMeta('cloud_tenant_id').catch(()=> '')||'').trim().toLowerCase();
      const deviceId=this.getDeviceIdentity();
      const registeredDeviceId=String(this.tenant?.device_id||deviceId).trim().toLowerCase();
      if(!tenantId || partition!==tenantId || (savedTenant && savedTenant!==tenantId)) throw new Error('لا تتطابق جلسة الدخول مع قسمي التخزين المحلي والسحابي؛ أوقفنا رفع العمليات دون حذفها.');
      if(!deviceId || registeredDeviceId!==deviceId) throw new Error('هوية الجهاز الحالية لا تطابق الجهاز المعتمد في جلسة المنشأة؛ احتفظنا بالعمليات ولم نرفعها.');
      const eligible=[];
      const conflictMap=await this.getConflictMap();
      const audit={total:allOperations.length,eligible:0,backfilledTenant:0,missingIdentity:0,tenantMismatch:0,deviceMismatch:0,invalidMode:0,modeMismatch:0,conflicts:0};
      for(const op of allOperations){
        // A legacy row may be bound to this tenant only when its device ID already
        // matches the authenticated device and the current DB partition is verified.
        if(!op.tenant_id && op.device_id===deviceId && ['primary','cloud_only'].includes(op.device_mode)){
          op.tenant_id=tenantId;
          await MotoDB.putOutbox(op);
          audit.backfilledTenant++;
        }
        if(!op.tenant_id || !op.device_id || !op.device_mode){audit.missingIdentity++;continue;}
        if(String(op.tenant_id).toLowerCase()!==tenantId){audit.tenantMismatch++;continue;}
        if(String(op.device_id).toLowerCase()!==deviceId){audit.deviceMismatch++;continue;}
        if(!['primary','cloud_only'].includes(op.device_mode)){audit.invalidMode++;continue;}
        if(this.isCloudOnlyDevice() && op.device_mode!=='cloud_only'){audit.modeMismatch++;continue;}
        if(conflictMap[op.operation_uuid]){audit.conflicts++;continue;}
        eligible.push(op);
      }
      const operations=eligible;
      try { onProgress?.({stage:'outbox-start',total:operations.length,blocked:this.blockedOutboxCount}); } catch(_) {}
      audit.eligible=operations.length;
      this.outboxAudit=audit;
      this.blockedOutboxCount=allOperations.length-operations.length-audit.conflicts;
      this.syncConflictCount=audit.conflicts;
      const writable=new Set(WRITABLE[this.user?.role]||[]);
      const blocked=operations.filter(op=>!writable.has(op.store_name));
      if(blocked.length) throw new Error(`توجد ${blocked.length} تغييرات محلية معلقة في جداول لا تسمح صلاحية هذا المستخدم برفعها. سجّل الدخول بحساب مدير المنشأة لمزامنة كل التغييرات.`);
      for(let offset=0;offset<operations.length;offset+=200){
        const chunk=operations.slice(offset,offset+200);
        chunk.forEach(op=>this.inFlight.add(op.operation_uuid));
        try{
          const response=await this.request('/api/sync/batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operations:chunk})});
          if(!Array.isArray(response.accepted_operation_uuids) || !Array.isArray(response.conflicts)){
            throw new Error('استجابة المزامنة غير مكتملة؛ احتفظنا بالعمليات المحلية ولم نعتمد أي حذف من الطابور.');
          }
          const chunkIds=new Set(chunk.map(op=>op.operation_uuid));
          const accepted=new Set(response.accepted_operation_uuids.map(String));
          const conflicts=response.conflicts;
          const conflictIds=new Set();
          for(const conflict of conflicts){
            const operationId=String(conflict?.operation_uuid||'');
            if(!operationId || !chunkIds.has(operationId) || accepted.has(operationId) || conflictIds.has(operationId)){
              throw new Error('استجابة المزامنة تحتوي معرفات غير متطابقة؛ احتفظنا بكل العمليات المحلية دون اعتمادها.');
            }
            conflictIds.add(operationId);
            conflictMap[operationId]={...conflict,detected_at:new Date().toISOString()};
          }
          for(const operationId of accepted){
            if(!chunkIds.has(operationId) || conflictIds.has(operationId)){
              throw new Error('استجابة المزامنة غير متطابقة مع الدفعة؛ لم نحذف أي عملية محلية.');
            }
            delete conflictMap[operationId];
          }
          if([...chunkIds].some(operationId=>!accepted.has(operationId) && !conflictIds.has(operationId))){
            throw new Error('الخادم لم يؤكد بعض العمليات ولم يحددها كتعارض؛ احتفظنا بالدفعة لإعادة المحاولة الآمنة.');
          }
          const acknowledged=chunk.filter(op=>accepted.has(op.operation_uuid));
          if(typeof MotoDB.acknowledgeOutboxBatch==='function'){
            await MotoDB.acknowledgeOutboxBatch(acknowledged,conflictMap);
          }else{
            // Compatibility fallback for older test harnesses only; production MotoDB exposes the atomic method.
            for(const op of acknowledged){
              await MotoDB.deleteOutbox(op.operation_uuid);
              if(op.action==='put'){
                const id=Number(op.record_data?.id);
                if(Number.isFinite(id)&&id>0){
                  const current=await MotoDB.getById(op.store_name,id);
                  if(current&&current._cloudUuid===op.record_uuid){current._cloudRevision=op.base_revision+1;await MotoDB.rawPut(op.store_name,current);}
                }
              }
            }
            await MotoDB.putMeta('cloud_sync_conflicts',JSON.stringify(conflictMap));
          }
          this.syncConflictCount=Object.keys(conflictMap).length;
          if(accepted.size) this.broadcastRealtimeHint('server-commit');
          try { onProgress?.({stage:'outbox',completed:Math.min(offset+chunk.length,operations.length),total:operations.length,accepted:accepted.size,conflicts:conflicts.length}); } catch(_) {}
        } finally { chunk.forEach(op=>this.inFlight.delete(op.operation_uuid)); }
      }
      const remaining=await MotoDB.getOutbox();
      window.__bakryPendingCount=remaining.length;
      this.updateBadge();
      return {sent:operations.length, preserved:this.blockedOutboxCount};
    },
    async _withIndexedDbSyncLease(task,{ifAvailable=false,timeoutMs=300000}={}){
      await MotoDB.ensureReady();
      const db=MotoDB.db;
      if(!db?.transaction) throw new Error('تعذر تنسيق التبويبات بأمان؛ لم يتم بدء المزامنة أو الاستيراد. أعد تحميل الصفحة ثم حاول مرة أخرى.');
      const scope=String(MotoDB.dbName||'bakry_erp_local').replace(/[^a-z0-9_-]/gi,'_');
      const key=`__bakry_lock_bakry-erp-cloud-sync-v2:${scope}`;
      const owner=uuid();
      const leaseMs=180000;
      const tryAcquire=()=>new Promise((resolve,reject)=>{
        let tx,acquired=false;
        try{
          tx=db.transaction('cloud_meta','readwrite');
          const store=tx.objectStore('cloud_meta');
          const request=store.get(key);
          request.onsuccess=()=>{
            const current=request.result?.value;
            if(!current || Number(current.expiresAt||0)<=Date.now() || current.owner===owner){
              store.put({key,value:{owner,expiresAt:Date.now()+leaseMs}});
              acquired=true;
            }
          };
          request.onerror=()=>{try{tx.abort();}catch(_){}};
        }catch(error){reject(error);return;}
        tx.oncomplete=()=>resolve(acquired);
        tx.onerror=()=>reject(tx.error||new Error('تعذر قراءة قفل المزامنة المحلي.'));
        tx.onabort=()=>reject(tx.error||new Error('تم إلغاء محاولة قفل المزامنة.'));
      });
      const deadline=Date.now()+timeoutMs;
      while(!(await tryAcquire())){
        if(ifAvailable)return {acquired:false};
        if(Date.now()>=deadline)throw new Error('هناك عملية مزامنة أو استيراد أخرى لم تنتهِ. لم نبدأ العملية لتجنب تعارض البيانات؛ حاول مرة أخرى بعد انتهائها.');
        await new Promise(resolve=>setTimeout(resolve,250+Math.floor(Math.random()*250)));
      }
      let leaseLost=false;
      const renew=()=>new Promise(resolve=>{
        let tx;
        try{
          tx=db.transaction('cloud_meta','readwrite');
          const store=tx.objectStore('cloud_meta');
          const request=store.get(key);
          request.onsuccess=()=>{
            const current=request.result?.value;
            if(current?.owner===owner)store.put({key,value:{owner,expiresAt:Date.now()+leaseMs}});
            else leaseLost=true;
          };
          tx.oncomplete=()=>resolve(true);
          tx.onerror=tx.onabort=()=>{leaseLost=true;resolve(false);};
        }catch(_){leaseLost=true;resolve(false);}
      });
      const heartbeat=setInterval(()=>{renew().catch(()=>{leaseLost=true;});},30000);
      try{
        const value=await task();
        if(leaseLost)throw new Error('فُقد قفل تنسيق التبويبات أثناء العملية. أوقفنا المتابعة لتجنب دمج غير آمن؛ راجع البيانات المحلية قبل إعادة المحاولة.');
        return {acquired:true,value,fallback:'indexeddb'};
      }finally{
        clearInterval(heartbeat);
        await new Promise(resolve=>{
          let tx;
          try{
            tx=db.transaction('cloud_meta','readwrite');
            const store=tx.objectStore('cloud_meta');
            const request=store.get(key);
            request.onsuccess=()=>{if(request.result?.value?.owner===owner)store.delete(key);};
            tx.oncomplete=tx.onerror=tx.onabort=()=>resolve(true);
          }catch(_){resolve(false);}
        });
      }
    },
    async withSyncLock(task,{ifAvailable=false,timeoutMs=300000}={}){
      if(typeof task!=='function')throw new TypeError('مهمة القفل غير صالحة.');
      const scope=String(MotoDB?.dbName||'bakry_erp_local').replace(/[^a-z0-9_-]/gi,'_');
      const lockName=`bakry-erp-cloud-sync:${scope}`;
      if(typeof navigator!=='undefined' && navigator.locks?.request){
        return navigator.locks.request(lockName,{mode:'exclusive',...(ifAvailable?{ifAvailable:true}:{})},async lock=>{
          if(!lock)return {acquired:false};
          return {acquired:true,value:await task(),fallback:'web-locks'};
        });
      }
      if(MotoDB?.db?.transaction || (typeof window!=='undefined' && window.indexedDB)){
        return this._withIndexedDbSyncLease(task,{ifAvailable,timeoutMs});
      }
      // Non-browser unit-test/embedded harness without IndexedDB only. Real app
      // sessions fail closed if neither Web Locks nor IndexedDB coordination exists.
      if(typeof window!=='undefined' && window.document){
        throw new Error('متصفحك لا يوفر وسيلة آمنة لتنسيق التبويبات. حدّث Chrome أو افتح التطبيق في متصفح حديث؛ لم ننفذ العملية.');
      }
      return {acquired:true,value:await task(),fallback:'test-harness'};
    },
    _dataWriteLockName(){
      const scope=String(MotoDB?.dbName||'bakry_erp_local').replace(/[^a-z0-9_-]/gi,'_');
      return `bakry-erp-data-write:${scope}`;
    },
    async withUserMutationLock(task){
      if(typeof task!=='function')throw new TypeError('مهمة تعديل البيانات غير صالحة.');
      if(typeof navigator!=='undefined' && navigator.locks?.request){
        return navigator.locks.request(this._dataWriteLockName(),{mode:'shared'},()=>task());
      }
      // Older browsers fall back to the exclusive IndexedDB/Web Lock coordinator.
      const outcome=await this.withSyncLock(task,{timeoutMs:300000});
      if(!outcome?.acquired)throw new Error('لم نتمكن من تأمين التعديل بين التبويبات؛ لم يتم تغيير البيانات.');
      return outcome.value;
    },
    async withRemoteApplyLock(task){
      if(typeof task!=='function')throw new TypeError('مهمة تطبيق بيانات السحابة غير صالحة.');
      // JSON import already owns the exclusive data barrier and sync lock.
      if(this._authorizedImport)return task();
      if(typeof navigator!=='undefined' && navigator.locks?.request){
        return navigator.locks.request(this._dataWriteLockName(),{mode:'exclusive'},()=>task());
      }
      // All fallback callers (bootstrap, restore, periodic sync) already own withSyncLock.
      return task();
    },
    async withImportLock(task,{timeoutMs=300000}={}){
      if(typeof task!=='function')throw new TypeError('مهمة استيراد النسخة غير صالحة.');
      const outcome=await this.withSyncLock(async()=>{
        if(typeof navigator!=='undefined' && navigator.locks?.request){
          return navigator.locks.request(this._dataWriteLockName(),{mode:'exclusive'},()=>task());
        }
        return task();
      },{timeoutMs});
      if(!outcome?.acquired)throw new Error('تعذر تأمين مساحة البيانات للاستيراد؛ لم يبدأ الاستيراد ولم تُحذف أي بيانات.');
      return outcome.value;
    },
    async sync(){
      if(!this.isActive()||!navigator.onLine)return false;
      // A failed edge/DB request must not be retried every polling tick or after every reload.
      if(await this.deferAutomaticSync()) return false;
      if(this.running){this.needsSync=true;return false;}
      const outcome=await this.withSyncLock(()=>this._syncExclusive(),{ifAvailable:true});
      if(!outcome?.acquired){this.schedule(1200);return false;}
      return outcome.value;
    },
    async _syncExclusive({onProgress}={}){
      if(this.running){this.needsSync=true;return false;}
      this.running=true; this.needsSync=false;
      try{
        let cursorValue=await MotoDB.getMeta('cloud_sync_cursor').catch(()=>null);
        const initialInProgress=await MotoDB.getMeta('cloud_initial_sync_in_progress').catch(()=>null);
        const initialCompleted=await MotoDB.getMeta('cloud_initial_sync_completed_at').catch(()=>null);
        if(this.isCloudOnlyDevice() && (!cursorValue || initialInProgress)){
          this.initialSyncReady=false; this.updateBadge();
          await MotoDB.putMeta('cloud_initial_sync_in_progress','1');
          let cursor=cursorValue ? (typeof cursorValue==='string'?JSON.parse(cursorValue):cursorValue) : {updated_at:'1970-01-01T00:00:00.000Z',record_uuid:'00000000-0000-0000-0000-000000000000'};
          let pageCount=0; let hasMore=true;
          while(hasMore){
            const page=await this.fetchChanges(cursor);
            await this.applyRemoteDelta(page.items||[]);
            try { onProgress?.({stage:'incremental',page:pageCount+1,records:(page.items||[]).length,hasMore:page.has_more===true}); } catch(_) {}
            if(page.cursor){cursor=page.cursor;cursorValue=JSON.stringify(cursor);await MotoDB.putMeta('cloud_sync_cursor',cursorValue);}
            hasMore=page.has_more===true;pageCount++;
            if(pageCount>1000) throw new Error('تجاوز تنزيل بيانات المنشأة الحد الوقائي للصفحات. احتفظنا بما تم تنزيله ويمكن استكماله دون إعادة البدء.');
          }
          await MotoDB.putMeta('cloud_initial_sync_completed_at',new Date().toISOString());
          await MotoDB.deleteMeta?.('cloud_initial_sync_in_progress');
          this.initialSyncReady=true;
          // A cloud-only device may upload only operations created by itself in cloud-only mode.
          // Older untagged/primary operations stay safely on the original device for review.
          await this.flushOutbox({onProgress:progress=>onProgress?.(progress)});
        } else if(!cursorValue){
          // Primary device: retain the restored local replica and reconcile once with cloud.
          // Local-first edits remain available while the initial background upload is running.
          this.initialSyncReady=false; this.updateBadge();
          this.primarySnapshotLoading=true;
          let remote;
          try { remote=await this.fetchAll({onProgress:progress=>onProgress?.({stage:'snapshot',...progress})}); }
          finally { this.primarySnapshotLoading=false; }
          this.primaryReconcileInProgress=true;
          try { await this.applyRemote(remote); await this.flushOutbox({onProgress:progress=>onProgress?.(progress)}); }
          finally { this.primaryReconcileInProgress=false; }
          if(remote.__syncCursor){cursorValue=JSON.stringify(remote.__syncCursor);await MotoDB.putMeta('cloud_sync_cursor',cursorValue);}
          await MotoDB.putMeta('cloud_initial_sync_completed_at',new Date().toISOString());
          this.initialSyncReady=true;
        } else {
          // A saved cursor from an older release means the full snapshot was already verified.
          if(!initialCompleted && !initialInProgress) await MotoDB.putMeta('cloud_initial_sync_completed_at',new Date().toISOString());
          this.initialSyncReady=true;
          await this.flushOutbox({onProgress:progress=>onProgress?.(progress)});
          let cursor=typeof cursorValue==='string'?JSON.parse(cursorValue):cursorValue;
          let pageCount=0; let hasMore=true;
          while(hasMore && pageCount<12){
            const page=await this.fetchChanges(cursor);
            await this.applyRemoteDelta(page.items||[]);
            pageCount++;
            try { onProgress?.({stage:'incremental',page:pageCount,records:(page.items||[]).length,hasMore:page.has_more===true}); } catch(_) {}
            if(page.cursor){cursor=page.cursor;await MotoDB.putMeta('cloud_sync_cursor',JSON.stringify(cursor));}
            hasMore=page.has_more===true;
          }
          if(hasMore)this.schedule(250);
        }
        await MotoDB.putMeta('cloud_data_generation',String(this.tenant?.data_generation||this.tenant?.dataGeneration||1));
        await MotoDB.putMeta('cloud_last_snapshot_at',new Date().toISOString());
        this.lastSyncedAt=new Date(); this.lastError='';
        await this.clearSyncRetryState();
        const remaining=await MotoDB.getOutbox(); window.__bakryPendingCount=remaining.length;
        this.updateBadge(); await this.flushPendingViewRefresh(); return true;
      }catch(e){ await this.recordSyncFailure(e); this.setError(e.message); throw e; }
      finally {
        this.running=false;
        const remaining=await MotoDB.getOutbox().catch(()=>[]);
        window.__bakryPendingCount=remaining.length;
        if(this.isActive() && this.needsSync) { this.needsSync=false; this.schedule(250); }
      }
    },
    async bootstrap(){
      if(!this.isActive())throw new Error('لا توجد جلسة سحابية موثقة لبدء المزامنة.');
      if(this.bootstrapping)return this._bootstrapPromise;
      this.bootstrapping=true;
      this._bootstrapPromise=(async()=>{
        const outcome=await this.withSyncLock(async()=>{
          const partition=await MotoDB.getMeta('tenant_partition_id');
          const cloudTenant=await MotoDB.getMeta('cloud_tenant_id');
          if(String(partition||'').toLowerCase()!==String(this.tenant?.id||'').toLowerCase() || (cloudTenant && String(cloudTenant).toLowerCase()!==String(this.tenant?.id||'').toLowerCase()))
            throw new Error('رفضنا بدء المزامنة لأن مساحة التخزين الخاصة بهذه المنشأة لا تطابق UUID المنشأة الموثق.');
          const savedCursor=await MotoDB.getMeta('cloud_sync_cursor').catch(()=>null);
          const inProgress=await MotoDB.getMeta('cloud_initial_sync_in_progress').catch(()=>null);
          const completed=await MotoDB.getMeta('cloud_initial_sync_completed_at').catch(()=>null);
          if(savedCursor && !inProgress && !completed){
            // Backward compatibility: V9.3.24 wrote the cursor only after a completed snapshot.
            await MotoDB.putMeta('cloud_initial_sync_completed_at',new Date().toISOString());
          }
          if(savedCursor && !inProgress){ this.initialSyncReady=true; this.updateBadge(); }
          else { this.initialSyncReady=false; this.updateBadge(); }
          // First reconcile the tenant's existing records and pending local
          // operations. Only then may the server add missing defaults; otherwise
          // a legacy primary device with unsent branch rows could collide with
          // a freshly generated default branch ID. When a completed local snapshot
          // exists and a transient-failure cooldown is active, don't block session
          // restoration on a known failing network call; leave Outbox untouched.
          const retryState=await this.getSyncRetryState();
          const verifiedSnapshot=Boolean(savedCursor && !inProgress && completed);
          const retryDeferred=Boolean(retryState && retryState.retryAt>Date.now());
          if(!retryDeferred) await this._syncExclusive();
          if(!retryDeferred && this.user?.role==='admin') {
            const seeded = await this.request('/api/tenant/bootstrap-defaults', {
              method:'POST',
              headers:{'Content-Type':'application/json'},
              body:'{}'
            });
            const defaults = seeded?.defaults || {};
            if(defaults.branchCreated || defaults.settingsCreated) {
              await this._syncExclusive();
            }
          }
          return {ok:true,pending:(await MotoDB.getOutbox()).length,reused_snapshot:Boolean(savedCursor&&!inProgress),retry_deferred:retryDeferred,retry_at:retryDeferred?retryState.retryAt:null};
        });
        if(!outcome?.acquired)throw new Error('توجد عملية أخرى تستخدم قاعدة بيانات المنشأة. انتظر انتهاءها؛ لم يتم تغيير البيانات.');
        // The first dashboard may have rendered before the initial cloud snapshot.
        // Re-hydrate tenant branding/branches after server defaults and records land.
        await window.App?.Settings?.refreshTenantConfiguration?.().catch(error=>console.warn('تعذر تحديث هوية المنشأة بعد المزامنة الأولية:',error.message));
        return outcome.value;
      })().catch(error=>{this.setError(error.message);throw error;}).finally(()=>{
        this.bootstrapping=false;this._bootstrapPromise=null;
        MotoDB.getOutbox().then(rows=>{window.__bakryPendingCount=rows.length;this.updateBadge();if(rows.length&&this.isActive()&&this.blockedOutboxCount<rows.length)this.schedule(300);}).catch(()=>{});
      });
      return this._bootstrapPromise;
    },
    startPolling(){
      clearInterval(this.timer);
      this.timer=setInterval(()=>{ if(document.visibilityState==='visible')this.sync().catch(()=>{}); },2500);
      clearInterval(this._trialTimer); this._trialTimer=setInterval(()=>this.updateTrialBanner(),60000);
      window.addEventListener('online',this._onlineHandler ||= (()=>{ if(this.isActive()) this.sync().catch(()=>{}); else if(this._pairedTenantId) this._pairedRetryHandler?.(); }));
      window.addEventListener('focus',this._focusHandler ||= (()=>this.schedule(100)));
      document.addEventListener('visibilitychange',this._visibilityHandler ||= (()=>{if(document.visibilityState==='visible')this.schedule(100);}));
      window.addEventListener('beforeunload',()=>clearInterval(this.timer),{once:true});
    },
    stop(){ this.active=false;this.token='';this.user=null;this.tenant=null;this.initialSyncReady=false;this.blockedOutboxCount=0;this.primarySnapshotLoading=false;this.primaryReconcileInProgress=false;clearInterval(this.timer);clearInterval(this._trialTimer);clearInterval(this._pairedRetryTimer);clearTimeout(this._scheduleTimer);if(this._pairedRetryHandler)window.removeEventListener('online',this._pairedRetryHandler);this._pairedRetryHandler=null;this._pairedRetryTimer=null;this._pairedTenantId=null;this._pairedExpectedRole=null;this.timer=null;this._trialTimer=null;this.updateTrialBanner();this.updateBadge(); }
  };
  window.CloudSync=CloudSync;
})();
