/* Dedicated local/cloud login workflow. Loaded after App.Auth. */
window.BakryLoginController = Object.freeze({
    async recoverCloudConflictFromServer(){
        const context=window.__bakryCloudRecoveryContext;
        if(!context?.tenant?.id || !context?.token) throw new Error('انتهت بيانات جلسة الاسترداد؛ سجّل الدخول السحابي مرة أخرى.');
        if(!window.__bakryCloudRecoveryBackupReady) throw new Error('نزّل النسخة المحلية أولًا قبل استعادة نسخة السحابة.');
        const button=document.querySelector('[data-bakry-cloud-recover]');
        if(button){button.disabled=true;button.textContent='جارٍ استعادة بيانات السحابة...';}
        const hint=document.getElementById('login-hint');
        try {
            CloudSync.configure(context);
            await CloudSync.restoreLocalReplicaFromCloud();
            currentRole=context.user.role;
            sessionStorage.setItem('bakry_tenant_token',context.token);
            sessionStorage.setItem('motomax_session',currentRole);
            await App.switchTab('dashboard');
            localStorage.setItem('bakry_login_mode', 'cloud');
            CloudSync.startPolling();
            window.BakryAuthSessionCoordinator?.start();
            setTimeout(()=>App.Settings.runAutomaticBackups({silent:true}).catch(error=>console.warn('Bakry automatic backup:',error.message)),30000);
            const passwordInput=document.getElementById('login-password'); if(passwordInput) passwordInput.value='';
            const overlay=document.getElementById('login-overlay'); if(overlay) overlay.style.display='none';
            document.getElementById('app-wrapper')?.setAttribute('aria-hidden','false');
            document.documentElement.classList.add('bakry-authenticated');
            document.documentElement.classList.remove('bakry-auth-pending');
            document.documentElement.removeAttribute('data-auth-restore');
            window.__bakryCloudRecoveryContext=null;
            window.__bakryCloudRecoveryBackupReady=false;
            if(hint){hint.textContent='';hint.style.display='none';hint.classList.remove('is-visible');}
            window.BakryLoginDiagnostics?.start('cloud_conflict_recovery');
            window.BakryLoginDiagnostics?.finish(true,null,{mode:'cloud',stage:'cloud_conflict_recovery_completed'});
            App.Settings.applyBrandingToUI();
            return true;
        } catch(error) {
            if(hint){hint.textContent='تعذرت استعادة نسخة Neon: '+(error.message||error)+' لم نحذف بيانات السيرفر.';hint.style.display='block';}
            if(button){button.disabled=false;button.textContent='بعد حفظ النسخة: استعادة نسخة السحابة';}
            throw error;
        }
    },
    login: async function(e) {
            if(e) e.preventDefault();
            const hint=document.getElementById('login-hint');
            const mode=document.getElementById('login-mode-select')?.value||'local';
            let loginStage='start';
            let cloudRecoveryContext=null;
            const diagnostics=window.BakryLoginDiagnostics;
            diagnostics?.start(mode);
            const pwdEl=document.getElementById('login-password');
            const password=pwdEl?.value||'';
            const button=document.querySelector('#main-login-form button[type="submit"]');
            if (button?.disabled) return;
            const progress=()=>{}; // Keep internal stages silent; only genuine errors are shown.
            const withTimeout=(promise,ms,message)=>{
                let timer;
                return Promise.race([
                    Promise.resolve(promise),
                    new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms);})
                ]).finally(()=>clearTimeout(timer));
            };
            if(hint){hint.style.display='none';hint.textContent='';hint.querySelector?.('[data-bakry-diagnostics-download]')?.remove();}
            if(button){
                button.disabled=true;
                button.dataset.originalHtml ||= button.innerHTML;
                button.setAttribute('aria-busy','true');
                button.innerHTML='<span class="bakry-login-spinner" aria-hidden="true"></span>';
            }
            try {
                if(mode==='cloud') {
                    loginStage='local_database'; diagnostics?.stage(loginStage);
                    await withTimeout(MotoDB.ensureReady(),30000,'تجهيز قاعدة البيانات المحلية استغرق وقتًا أطول من المتوقع. أعد المحاولة.');
                    const apiBase=CloudSync.normalizeBase(CloudSync.getConfiguredApiBase());
                    const tenantSlug=document.getElementById('login-tenant-slug')?.value.trim()||'';
                    const username=document.getElementById('login-cloud-username')?.value.trim()||'';
                    if(!tenantSlug||!username||!password) throw new Error('أدخل كود المنشأة واسم المستخدم وكلمة المرور.');
                    loginStage='cloud_auth_request'; diagnostics?.stage(loginStage);
                    progress('جارٍ الاتصال بخادم المنشأة والتحقق من الحساب...');
                    const deviceId=CloudSync.getDeviceIdentity();
                    const deviceLabel=CloudSync.getDeviceLabel();
                    const loginController=new AbortController();
                    const loginTimer=setTimeout(()=>loginController.abort(),90000);
                    let response;
                    try {
                        response=await fetch(`${apiBase}/api/auth/tenant-login`,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({tenantSlug,username,password,device_id:deviceId,device_label:deviceLabel}),signal:loginController.signal});
                    } catch(fetchError) {
                        if(fetchError?.name==='AbortError') throw new Error('انتهت مهلة الاتصال بالسيرفر السحابي بعد 90 ثانية. لم يكتمل تسجيل الدخول؛ تحقق من اتصال الإنترنت ثم حاول مرة أخرى.');
                        if(fetchError instanceof TypeError) throw new Error('تعذر الاتصال بالسيرفر السحابي. تحقق من الإنترنت ثم حاول مرة أخرى. لم يتم حذف أو تغيير بياناتك.');
                        throw fetchError;
                    } finally { clearTimeout(loginTimer); }
                    const responseText=await response.text().catch(()=> '');
                    let result={};
                    try { result=responseText?JSON.parse(responseText):{}; } catch(_) { result={error:'non_json_response'}; }
                    diagnostics?.stage('cloud_auth_response',{http_status:response.status,error_code:result.error||'none',request_id:result.request_id||response.headers?.get?.('X-Request-Id')||'',failure_stage:result.failure_stage||'',diagnostic_code:result.diagnostic_code||''});
                    if(!response.ok) {
                        const known=({invalid_password:'كلمة المرور غير صحيحة. راجع كلمة المرور وحاول مرة أخرى.',invalid_credentials:'كود المنشأة أو اسم المستخدم غير صحيح.',license_inactive:'حالة ترخيص المنشأة غير معروفة أو غير مفعّلة.',tenant_suspended:'تم إيقاف المنشأة من لوحة المالك. راجع حالة المنشأة.',tenant_user_inactive:'حساب المستخدم موقوف. راجع مدير المنشأة.',subscription_missing:'لا يوجد اشتراك مرتبط بهذه المنشأة. راجع لوحة إدارة الاشتراكات.',subscription_suspended:'الاشتراك موقوف. راجع لوحة إدارة الاشتراكات.',subscription_expired:'انتهى اشتراك المنشأة. يلزم التجديد من لوحة المالك.',subscription_not_started:'لم يبدأ موعد الاشتراك بعد. راجع تاريخ بداية الاشتراك.',too_many_attempts:'تم إيقاف محاولات الدخول مؤقتًا للحماية. انتظر قليلًا ثم حاول مجددًا.',subscription_schema_not_migrated:`جداول قاعدة البيانات غير مكتملة (HTTP ${response.status}). رقم المتابعة: ${result.request_id||'غير متاح'}.`,auth_schema_incomplete:`مخطط المصادقة في قاعدة Neon غير مكتمل: ${(result.missing_objects||[]).join('، ')||'راجع ترحيلات قاعدة البيانات'}. لم يتم تعديل أي بيانات. رقم المتابعة: ${result.request_id||'غير متاح'}.`,origin_not_allowed:'السيرفر رفض الطلب بسبب إعدادات السماح بعنوان الموقع (CORS).',non_json_response:`رد خادم الدخول بصيغة غير متوقعة (HTTP ${response.status}).`,internal_error:`تعذر إكمال تسجيل الدخول السحابي (HTTP ${response.status}). المرحلة: ${result.failure_stage||'غير محددة'}؛ التشخيص: ${result.diagnostic_code||'غير محدد'}. رقم المتابعة: ${result.request_id||'غير متاح'}.` });
                        throw new Error(known[result.error]||result.error||`تعذر تسجيل الدخول إلى السيرفر (HTTP ${response.status}).`);
                    }
                    if(!result.token||!result.user||!result.tenant) throw new Error('الخادم قبل الطلب لكنه لم يُرجع جلسة وبيانات منشأة مكتملة.');
                    localStorage.setItem('bakry_api_base_url',apiBase);
                    localStorage.setItem('bakry_tenant_slug',tenantSlug);
                    localStorage.setItem('bakry_tenant_username',username);
                    localStorage.setItem('bakry_login_mode','cloud');
                    sessionStorage.setItem('bakry_tenant_token',result.token);
                    const deviceMode=result.device_mode||result.tenant.device_mode||'cloud_only';
                    result.tenant.device_mode=deviceMode;
                    result.tenant.device_id=result.device_id||result.tenant.device_id||deviceId;
                    localStorage.setItem('bakry_device_identity_v1',deviceId);
                    localStorage.setItem('bakry_cloud_device_mode',deviceMode);
                    await withTimeout(MotoDB.selectTenantPartition(result.tenant.id, result.tenant.data_generation),30000,'تعذر تجهيز قاعدة البيانات المنفصلة للمنشأة. لم يتم دمج بيانات أي منشأة.');
                    CloudSync.configure({apiBase,token:result.token,user:result.user,tenant:result.tenant,deviceMode,sessionMode:deviceMode==='primary'?'primary':'cloud'});
                    CloudSync.initialSyncReady=false; // Bootstrap validates the saved cursor and in-progress marker before enabling writes.
                    if(deviceMode==='primary') localStorage.setItem('bakry_paired_tenant_id',String(result.tenant.id));
                    else localStorage.removeItem('bakry_paired_tenant_id');
                    await CloudSync.persistCloudSession(result.refresh_token,{paired:deviceMode==='primary'}).catch(error=>console.warn('تعذر حفظ جلسة المزامنة المستمرة:',error.message));
                    cloudRecoveryContext={apiBase,token:result.token,user:result.user,tenant:result.tenant};
                    loginStage='cloud_bootstrap'; diagnostics?.stage(loginStage);
                    progress(deviceMode==='primary'?'تم اعتماد هذا الكمبيوتر كجهاز أساسي. ستعمل المزامنة السحابية في الخلفية.':'تم التحقق من الحساب. جارٍ تحميل بيانات المنشأة في الخلفية...');
                    currentRole=result.user.role;
                    sessionStorage.setItem('motomax_session',currentRole);
                    progress('تم التحقق من الحساب. جارٍ فتح لوحة التحكم والمزامنة في الخلفية...');
                    loginStage='opening_dashboard'; diagnostics?.stage(loginStage);
                    await withTimeout(App.switchTab('dashboard'),30000,'تم تسجيل الدخول، لكن فتح لوحة التحكم استغرق أكثر من 30 ثانية. أعد المحاولة.');
                    // First snapshot can be large after restoring a JSON backup. Never keep
                    // the login overlay open for the full transfer; sync continues safely
                    // in the background and cloud-only devices remain read-only until ready.
                    CloudSync.bootstrap().then(()=>diagnostics?.stage('cloud_bootstrap_completed')).catch(error=>{
                      CloudSync.setError(error.message);
                      window.BakryLoginDiagnostics?.record('background_cloud_bootstrap_failed',{error_code:error.code||error.name||'Error',request_id:error.requestId||''});
                    });
                    CloudSync.startPolling();
                    window.BakryAuthSessionCoordinator?.start();
                    window.__bakryCloudRecoveryContext=null;
                    // Backups are maintenance work; never hold the login screen open for them.
                    setTimeout(()=>App.Settings.runAutomaticBackups({silent:true}).catch(error=>console.warn('Bakry automatic backup:',error.message)),30000);
                } else {
                    loginStage='local_database'; diagnostics?.stage(loginStage);
                    progress('جارٍ فتح قاعدة البيانات المحلية...');
                    const savedDeviceMode=localStorage.getItem('bakry_cloud_device_mode')||'unregistered';
                    const pairedTenantId=savedDeviceMode==='primary'?localStorage.getItem('bakry_paired_tenant_id'):null;
                    if (pairedTenantId) await MotoDB.selectTenantPartition(pairedTenantId, null);
                    else { localStorage.removeItem('bakry_paired_tenant_id'); await MotoDB.selectLocalPartition(); }
                    await MotoDB.ensureReady();
                    await window.BakryLocalLicense?.initialize?.();
                    const roleEl=document.getElementById('login-role');
                    const role=roleEl?roleEl.value:'admin';
                    const attemptKey='bakry_local_login_attempts';
                    let attempts={count:0,lockedUntil:0};
                    try{ attempts=JSON.parse(sessionStorage.getItem(attemptKey)||'{"count":0,"lockedUntil":0}'); }catch(_){}
                    if(Number(attempts.lockedUntil)>Date.now()){
                        const seconds=Math.ceil((Number(attempts.lockedUntil)-Date.now())/1000);
                        throw new Error(`تم إيقاف المحاولات مؤقتًا لحماية الدخول. حاول بعد ${seconds} ثانية.`);
                    }
                    loginStage='local_password_check'; diagnostics?.stage(loginStage);
                    if(!this.checkPasswordMatch(role,password)){
                        attempts.count=(Number(attempts.count)||0)+1;
                        if(attempts.count>=5){attempts.count=0;attempts.lockedUntil=Date.now()+60000;}
                        sessionStorage.setItem(attemptKey,JSON.stringify(attempts));
                        throw new Error(attempts.lockedUntil? 'تم إيقاف المحاولات لمدة دقيقة بعد 5 محاولات غير صحيحة.':'كلمة المرور المحلية غير صحيحة.');
                    }
                    sessionStorage.removeItem(attemptKey);
                    progress('تم التحقق من كلمة المرور. جارٍ تجهيز لوحة التحكم...');
                    CloudSync.stop();
                    sessionStorage.removeItem('bakry_tenant_token');
                    sessionStorage.removeItem('motomax_session');
                    currentRole=role;
                    App.switchUserRole(role,true);
                    App.logActivity('تسجيل الدخول',`نجاح تسجيل الدخول المحلي بالفئة المحددة: ${role}`);
                    let pairedSyncReady = false;
                    if (pairedTenantId) {
                        pairedSyncReady = await CloudSync.restorePairedSession(pairedTenantId, role).catch(error => { console.warn('تعذر استعادة ربط المزامنة السحابية:', error.message); return false; });
                    }
                    const stillPrimaryOnServer = Boolean(pairedTenantId &&
                        localStorage.getItem('bakry_cloud_device_mode') === 'primary' &&
                        String(localStorage.getItem('bakry_paired_tenant_id') || '').toLowerCase() === String(pairedTenantId).toLowerCase());
                    if (!pairedSyncReady && pairedTenantId && !stillPrimaryOnServer) {
                        // The server may have demoted this browser after another device
                        // explicitly claimed primary. Local login on this device must
                        // then become a truly independent offline workspace.
                        CloudSync.stop();
                        await MotoDB.selectLocalPartition();
                        await MotoDB.ensureReady();
                    }
                    // Load the branding only after the final local/tenant partition is selected.
                    await withTimeout(App.Settings.loadSharedBranchConfiguration(),12000,'تعذر تحميل اسم المعرض والفرع المحفوظين محلياً. لم يتم تغيير أي بيانات.');
                    App.Settings.applyBrandingToUI();
                    await withTimeout(App.switchTab('dashboard'),30000,'تم التحقق من كلمة المرور، لكن تحميل لوحة التحكم استغرق أكثر من 30 ثانية. لم يتم حذف بياناتك؛ أعد المحاولة بعد إغلاق التبويبات الأخرى.');
                    if (pairedSyncReady) {
                        // Only the server-designated primary device may use local+cloud paired mode.
                        setTimeout(() => CloudSync.bootstrap().then(() => CloudSync.startPolling()).catch(error => CloudSync.setError(error.message)), 40);
                    } else if (stillPrimaryOnServer) {
                        // Keep the local primary partition available during a transient network failure.
                        CloudSync.stop();
                        CloudSync.enablePairedRetry?.(pairedTenantId, role);
                    }
                    if(role==='admin') setTimeout(() => App.Settings.runAutomaticBackups({ silent: true }).catch(error => console.warn('Bakry automatic backup:', error.message)), 30000);
                    sessionStorage.setItem('motomax_session',role);
                    window.BakryLocalSession?.write?.(role);
                    window.BakryLocalLicense?.applyUi?.();
                }
                diagnostics?.finish(true, null, {mode});
                if(pwdEl) pwdEl.value='';
                const overlay=document.getElementById('login-overlay'); if(overlay) overlay.style.display='none';
                document.documentElement.classList.add('bakry-authenticated');
                document.documentElement.classList.remove('bakry-auth-pending');
                document.documentElement.removeAttribute('data-auth-restore');
                document.getElementById('app-wrapper')?.setAttribute('aria-hidden','false');
                App.Settings.applyBrandingToUI();
                if(hint){hint.style.display='none';hint.textContent='';hint.querySelector?.('[data-bakry-diagnostics-download]')?.remove();}
            } catch(error) {
                console.error('Login failed:',error);
                diagnostics?.finish(false,error,{mode,stage:loginStage});
                const recoverableConflict=mode==='cloud' && String(error?.code||'').startsWith('cloud_sync_conflict_') && cloudRecoveryContext;
                if(mode==='cloud') {
                    if(recoverableConflict){
                        window.__bakryCloudRecoveryContext=cloudRecoveryContext;
                        window.__bakryCloudRecoveryBackupReady=false;
                        sessionStorage.setItem('bakry_tenant_token',cloudRecoveryContext.token);
                        sessionStorage.removeItem('motomax_session');
                        CloudSync.stop();
                    } else {
                        sessionStorage.removeItem('bakry_tenant_token'); sessionStorage.removeItem('motomax_session'); CloudSync.stop();
                        window.__bakryCloudRecoveryContext=null;
                    }
                } else { sessionStorage.removeItem('motomax_session'); }
                if(hint){
                    hint.textContent=error.message||'تعذر تسجيل الدخول.';hint.style.display='block';hint.classList.add('is-visible');diagnostics?.attachDownloadButton(hint);
                    if(recoverableConflict){
                        const info=document.createElement('p');
                        info.textContent='تم التحقق من الحساب السحابي، لكن توجد سجلات محلية لا تتطابق مع نسخة Neon. لم نحذف أو نستبدل أي سجل. نزّل نسخة محلية للمراجعة أولًا، ثم يمكنك اختيار استعادة نسخة السيرفر لهذه المنشأة فقط.';
                        info.style.cssText='margin:10px 0;font-size:12px;line-height:1.9;';
                        const backupButton=document.createElement('button'); backupButton.type='button'; backupButton.textContent='1) تنزيل نسخة احتياطية من بيانات هذا الجهاز';
                        backupButton.className='btn btn-secondary'; backupButton.style.cssText='display:block;width:100%;margin:8px 0;padding:10px;';
                        const restoreButton=document.createElement('button'); restoreButton.type='button'; restoreButton.dataset.bakryCloudRecover='true'; restoreButton.textContent='2) بعد حفظ النسخة: استعادة نسخة السحابة';
                        restoreButton.className='btn btn-primary'; restoreButton.disabled=true; restoreButton.style.cssText='display:block;width:100%;margin:8px 0;padding:10px;';
                        const status=document.createElement('small'); status.textContent='لن يتم مسح النسخة المحلية قبل تنزيل ملف الاسترداد وتأكيد العملية.'; status.style.cssText='display:block;margin-top:6px;';
                        backupButton.addEventListener('click',async()=>{
                            backupButton.disabled=true; backupButton.textContent='جارٍ تجهيز النسخة المحلية...';
                            try {
                                const exported=await CloudSync.exportLocalConflictBackup();
                                window.__bakryCloudRecoveryBackupReady=true;
                                backupButton.textContent='تم طلب تنزيل النسخة المحلية';
                                restoreButton.disabled=false;
                                status.textContent=`ملف الاسترداد: ${exported.filename} — ${exported.total} سجل. تحقق من وجود الملف في التنزيلات قبل المتابعة.`;
                            } catch(exportError){ backupButton.disabled=false;backupButton.textContent='1) إعادة محاولة تنزيل النسخة المحلية';status.textContent='تعذر إنشاء النسخة: '+(exportError.message||exportError); }
                        });
                        restoreButton.addEventListener('click',async()=>{
                            if(!confirm('سيتم مسح سجلات هذه المنشأة من هذا الجهاز فقط بعد حفظ نسخة الاسترداد، ثم تنزيل السجلات الحالية من Neon. لن يتم حذف أي بيانات من Neon أو R2. هل تؤكد؟')) return;
                            try { await window.BakryLoginController.recoverCloudConflictFromServer(); }
                            catch(recoveryError){ console.error('Bakry cloud conflict recovery failed:',recoveryError); }
                        });
                        hint.append(info,backupButton,restoreButton,status);
                    }
                }
            } finally {
                if(button){
                    button.disabled=false;
                    button.removeAttribute('aria-busy');
                    button.innerHTML=button.dataset.originalHtml||'<i class="fa-solid fa-right-to-bracket"></i> تسجيل الدخول للنظام';
                }
            }
        } });
