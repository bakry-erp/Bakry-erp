/* Dedicated local/cloud login workflow. Loaded after App.Auth. */
window.BakryLoginController = Object.freeze({ login: async function(e) {
            if(e) e.preventDefault();
            const hint=document.getElementById('login-hint');
            const mode=document.getElementById('login-mode-select')?.value||'local';
            let loginStage='start';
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
                    const loginController=new AbortController();
                    const loginTimer=setTimeout(()=>loginController.abort(),90000);
                    let response;
                    try {
                        response=await fetch(`${apiBase}/api/auth/tenant-login`,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({tenantSlug,username,password}),signal:loginController.signal});
                    } catch(fetchError) {
                        if(fetchError?.name==='AbortError') throw new Error('انتهت مهلة الاتصال بالسيرفر السحابي بعد 90 ثانية. لم يكتمل تسجيل الدخول؛ تحقق من اتصال الإنترنت ثم حاول مرة أخرى.');
                        if(fetchError instanceof TypeError) throw new Error('تعذر الاتصال بالسيرفر السحابي. تحقق من الإنترنت ثم حاول مرة أخرى. لم يتم حذف أو تغيير بياناتك.');
                        throw fetchError;
                    } finally { clearTimeout(loginTimer); }
                    const responseText=await response.text().catch(()=> '');
                    let result={};
                    try { result=responseText?JSON.parse(responseText):{}; } catch(_) { result={error:'non_json_response'}; }
                    diagnostics?.stage('cloud_auth_response',{http_status:response.status,error_code:result.error||'none',request_id:result.request_id||response.headers?.get?.('X-Request-Id')||''});
                    if(!response.ok) {
                        const known=({invalid_password:'كلمة المرور غير صحيحة. راجع كلمة المرور وحاول مرة أخرى.',invalid_credentials:'كود المنشأة أو اسم المستخدم غير صحيح.',license_inactive:'حالة ترخيص المنشأة غير معروفة أو غير مفعّلة.',tenant_suspended:'تم إيقاف المنشأة من لوحة المالك. راجع حالة المنشأة.',tenant_user_inactive:'حساب المستخدم موقوف. راجع مدير المنشأة.',subscription_missing:'لا يوجد اشتراك مرتبط بهذه المنشأة. راجع لوحة إدارة الاشتراكات.',subscription_suspended:'الاشتراك موقوف. راجع لوحة إدارة الاشتراكات.',subscription_expired:'انتهى اشتراك المنشأة. يلزم التجديد من لوحة المالك.',subscription_not_started:'لم يبدأ موعد الاشتراك بعد. راجع تاريخ بداية الاشتراك.',too_many_attempts:'تم إيقاف محاولات الدخول مؤقتًا للحماية. انتظر قليلًا ثم حاول مجددًا.',subscription_schema_not_migrated:`جداول قاعدة البيانات غير مكتملة (HTTP ${response.status}). رقم المتابعة: ${result.request_id||'غير متاح'}.`,origin_not_allowed:'السيرفر رفض الطلب بسبب إعدادات السماح بعنوان الموقع (CORS).',non_json_response:`رد خادم الدخول بصيغة غير متوقعة (HTTP ${response.status}).`,internal_error:`حدث خطأ داخلي في مسار تسجيل الدخول (HTTP ${response.status}). رقم المتابعة: ${result.request_id||'غير متاح'}.`});
                        throw new Error(known[result.error]||result.error||`تعذر تسجيل الدخول إلى السيرفر (HTTP ${response.status}).`);
                    }
                    if(!result.token||!result.user||!result.tenant) throw new Error('الخادم قبل الطلب لكنه لم يُرجع جلسة وبيانات منشأة مكتملة.');
                    localStorage.setItem('bakry_api_base_url',apiBase);
                    localStorage.setItem('bakry_tenant_slug',tenantSlug);
                    localStorage.setItem('bakry_tenant_username',username);
                    localStorage.setItem('bakry_login_mode','cloud');
                    sessionStorage.setItem('bakry_tenant_token',result.token);
                    await withTimeout(MotoDB.selectTenantPartition(result.tenant.id, result.tenant.data_generation),30000,'تعذر تجهيز قاعدة البيانات المنفصلة للمنشأة. لم يتم دمج بيانات أي منشأة.');
                    CloudSync.configure({apiBase,token:result.token,user:result.user,tenant:result.tenant});
                    loginStage='cloud_bootstrap'; diagnostics?.stage(loginStage);
                    progress('تم التحقق من الحساب. جارٍ تحميل بيانات المنشأة السحابية...');
                    await withTimeout(CloudSync.bootstrap(),90000,'تم تسجيل الدخول، لكن مزامنة بيانات المنشأة استغرقت أكثر من 90 ثانية. أعد المحاولة؛ لم نحذف بياناتك.');
                    diagnostics?.stage('cloud_bootstrap_completed');
                    currentRole=result.user.role;
                    sessionStorage.setItem('motomax_session',currentRole);
                    progress('اكتملت المزامنة. جارٍ فتح لوحة التحكم...');
                    loginStage='opening_dashboard'; diagnostics?.stage(loginStage);
                    await withTimeout(App.switchTab('dashboard'),30000,'تم تسجيل الدخول، لكن فتح لوحة التحكم استغرق أكثر من 30 ثانية. أعد المحاولة.');
                    CloudSync.startPolling();
                    // Backups are maintenance work; never hold the login screen open for them.
                    setTimeout(()=>App.Settings.runAutomaticBackups({silent:true}).catch(error=>console.warn('Bakry automatic backup:',error.message)),30000);
                } else {
                    loginStage='local_database'; diagnostics?.stage(loginStage);
                    progress('جارٍ فتح قاعدة البيانات المحلية...');
                    await MotoDB.selectLocalPartition();
                    await MotoDB.ensureReady();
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
                    await withTimeout(App.switchTab('dashboard'),30000,'تم التحقق من كلمة المرور، لكن تحميل لوحة التحكم استغرق أكثر من 30 ثانية. لم يتم حذف بياناتك؛ أعد المحاولة بعد إغلاق التبويبات الأخرى.');
                    if(role==='admin') setTimeout(() => App.Settings.runAutomaticBackups({ silent: true }).catch(error => console.warn('Bakry automatic backup:', error.message)), 30000);
                    sessionStorage.setItem('motomax_session',role);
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
                diagnostics?.finish(false, error, {mode,stage:loginStage});
                if(mode==='cloud') { sessionStorage.removeItem('bakry_tenant_token'); sessionStorage.removeItem('motomax_session'); CloudSync.stop(); }
                else { sessionStorage.removeItem('motomax_session'); }
                if(hint){hint.textContent=error.message||'تعذر تسجيل الدخول.';hint.style.display='block';hint.classList.add('is-visible');diagnostics?.attachDownloadButton(hint);}
            } finally {
                if(button){
                    button.disabled=false;
                    button.removeAttribute('aria-busy');
                    button.innerHTML=button.dataset.originalHtml||'<i class="fa-solid fa-right-to-bracket"></i> تسجيل الدخول للنظام';
                }
            }
        } });
