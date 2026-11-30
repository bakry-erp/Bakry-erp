(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = { apiBase: '', token: '', tenants: [], codes: [], initialTenantStatus: null };
  const DURATION_LABELS = { month_1:'شهر', month_2:'شهران', month_4:'4 أشهر', year_1:'سنة', lifetime:'مدى الحياة' };
  const STATUS_LABELS = { active:'نشط', suspended:'موقوف', expired:'منتهي', renewed:'مُجدد', unused:'غير مستخدم', activated:'تم التفعيل', cancelled:'ملغي' };
  const escapeText = value => String(value ?? '');
  const formatDate = value => value ? new Date(value).toLocaleDateString('ar-EG',{year:'numeric',month:'short',day:'numeric'}) : 'بدون تاريخ انتهاء';
  const message = (target, text, kind='error') => { const el=$(target); el.textContent=text||''; el.className='message '+(text?kind:''); };
  const API_TIMEOUT_MS = 65000;
  function normalizeBase(value){ let url; try{url=new URL(String(value||'').trim());}catch{throw new Error('رابط API غير صحيح.');} const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname); if(url.protocol!=='https:'&&!(local&&url.protocol==='http:')) throw new Error('استخدم HTTPS مع الخادم الخارجي.'); url.hash='';url.search='';url.pathname=url.pathname.replace(/\/+$/,'').replace(/\/api$/i,'');return url.origin+(url.pathname==='/'?'':url.pathname.replace(/\/+$/,'')); }
  // Build API URLs safely even if an old saved value contains trailing slashes.
  function apiUrl(base,path){ const root=String(base||'').trim().replace(/\/+$/,'')+'/'; return new URL(String(path||'').replace(/^\/+/,''),root).toString(); }
  async function fetchApi(url, options={}){
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    try {
      return await fetch(url, { mode:'cors', credentials:'omit', cache:'no-store', ...options, signal:controller.signal });
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('لم يستجب خادم Cloudflare Worker خلال 65 ثانية. تحقق من /api/health ثم أعد المحاولة؛ لم يتم تحويل الطلب تلقائيًا إلى Render.');
      if (error instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(String(error?.message || ''))) {
        throw new Error('تعذر الاتصال بخادم Cloudflare Worker. تحقق من اتصال Worker وإعداد CORS لأصل https://bakry-erp.github.io. يمكن استخدام Render يدويًا كخيار طوارئ بعد التأكد من قاعدة البيانات المستهدفة.');
      }
      throw error;
    } finally { clearTimeout(timer); }
  }
  async function readJsonResponse(response) {
    const text = await response.text().catch(() => '');
    if (!text) return {};
    try { return JSON.parse(text); } catch (_) { return { _raw: text.slice(0, 240) }; }
  }
  async function diagnoseOwnerLoginFailure(apiBase, failedPath) {
    try {
      const statusResponse = await fetchApi(apiUrl(apiBase,'/api/auth/owner-login-status'), {
        method: 'GET', headers: { 'Accept': 'application/json' }
      });
      const status = await readJsonResponse(statusResponse);
      if (statusResponse.ok && status.owner_login_ready === true) {
        return `الخادم يعمل بإصدار ${status.api_version || 'غير معروف'}. المسار الذي أعاد 404 هو ${failedPath}. المسارات المسجلة فعليًا: ${(status.registered_owner_login_paths || []).join('، ') || 'لا توجد'}. أصل المتصفح: ${status.request_origin || 'غير ظاهر'}؛ سماح CORS: ${status.request_origin_allowed === true ? 'نعم' : 'لا'}.`;
      }
      if (statusResponse.ok) {
        return `خادم API يرد بإصدار ${status.api_version || 'غير معروف'}، لكن مسارات دخول المالك غير مكتملة. المسارات المسجلة: ${(status.registered_owner_login_paths || []).join('، ') || 'لا توجد'}؛ أصل المتصفح: ${status.request_origin || 'غير ظاهر'}؛ سماح CORS: ${status.request_origin_allowed === true ? 'نعم' : 'لا'}.`;
      }
    } catch (_) { /* Fall through to the general health diagnostic. */ }
    try {
      const healthResponse = await fetchApi(apiUrl(apiBase,'/api/health'), {
        method: 'GET', headers: { 'Accept': 'application/json' }
      });
      const health = await readJsonResponse(healthResponse);
      if (healthResponse.ok && health.api_version && health.auth_routes?.owner_login === true) {
        return `فحص الصحة يعمل بإصدار ${health.api_version}، لكن واجهة V9 لم تجد فحص مسار دخول المالك. غالبًا لم يتم نشر ملفات Backend V9 بعد؛ لا تغيّر إعدادات قاعدة البيانات.`;
      }
      const detail = health._raw ? ` رد الخادم: ${health._raw}` : '';
      return `فشل فحص GET ${apiUrl(apiBase,'/api/health')} من صفحة المالك (HTTP ${healthResponse.status}).${detail} عنوان API المستخدم: ${apiBase}. هذا مختلف عن اختبار فتح الرابط يدويًا؛ راجع سجلات Cloudflare Worker لمعرفة الطلب الوارد من صفحة GitHub Pages.`;
    } catch (_) {
      return 'تعذر الوصول إلى فحص Backend. تأكد من رابط Cloudflare Worker والاتصال به، ثم أعد المحاولة.';
    }
  }
  async function postOwnerLogin(apiBase, credentials) {
    const paths = ['/api/auth/login', '/api/owner/login', '/api/auth/owner-login'];
    let last404 = null;
    for (const path of paths) {
      const response = await fetchApi(apiUrl(apiBase,path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(credentials)
      });
      if (response.status !== 404) return { response, path };
      last404 = { response, path };
    }
    return last404;
  }


  async function request(path, options={}){
    const headers={...(options.headers||{})}; if(state.token) headers.Authorization=`Bearer ${state.token}`;
    const response=await fetchApi(apiUrl(state.apiBase,path),{...options,headers});
    const body=await response.json().catch(()=>({}));
    if(!response.ok){const errors={owner_unauthorized:'انتهت جلسة المالك؛ سجّل الدخول مرة أخرى.',invalid_credentials:'بيانات دخول المالك غير صحيحة.',subscription_schema_not_migrated:'ترحيل قاعدة بيانات الاشتراكات لم يُنفذ على الخادم.',forbidden:'هذا الحساب ليس حساب مالك النظام.',invalid_duration:'مدة الاشتراك غير صحيحة.',month_mode_required:'اختر طريقة حساب الشهر.',user_limit_decision_required:'حدد عدد المستخدمين أو اختر غير محدود.',tenant_not_found:'المنشأة غير موجودة.',tenant_slug_already_exists:'كود المنشأة مستخدم بالفعل.',invalid_tenant_slug:'كود المنشأة غير صالح.',invalid_tenant_name:'اسم المنشأة غير صالح.',subscription_missing:'لا يوجد اشتراك لهذه المنشأة.',invalid_admin_username:'اسم المستخدم الإداري يجب أن يكون من 3 إلى 64 حرفًا إنجليزيًا أو رقمًا أو . _ -.',invalid_admin_password:'كلمة مرور المدير يجب أن تكون من 10 إلى 256 حرفًا.',initial_provisioning_confirmation_required:'أكد مربع الموافقة قبل إنشاء أول منشأة.',initial_provisioning_not_available:'لم تعد قاعدة Neon فارغة؛ أوقفنا الإنشاء حمايةً للبيانات الموجودة.',user_limit_decision_required:'حدد حد المستخدمين أو اختر غير محدود.'};const error=new Error(errors[body.error]||body.error||`فشل الطلب (HTTP ${response.status}).`);error.status=response.status;throw error;}
    return body;
  }
  function setAuthenticated(yes){ $('login-panel').classList.toggle('hidden',yes); $('dashboard-panel').classList.toggle('hidden',!yes); $('logout-btn').classList.toggle('hidden',!yes); }
  function td(text){const cell=document.createElement('td');cell.textContent=escapeText(text);return cell;}
  function pill(status){const el=document.createElement('span');el.className='pill '+(status||'');el.textContent=STATUS_LABELS[status]||status||'غير معروف';return el;}
  function button(label,klass,handler){const b=document.createElement('button');b.type='button';b.className=`btn ${klass}`;b.textContent=label;b.addEventListener('click',handler);return b;}
  function renderTenants(items){
    state.tenants=items||[]; $('tenant-count').textContent=String(state.tenants.length); const body=$('tenants-body');body.replaceChildren();
    if(!state.tenants.length){const row=document.createElement('tr');const cell=td('لا توجد منشآت حتى الآن.');cell.colSpan=6;cell.className='empty';row.append(cell);body.append(row);return;}
    for(const tenant of state.tenants){
      const row=document.createElement('tr');row.append(td(tenant.display_name));const slugCell=td('');slugCell.textContent=tenant.slug||'';if(tenant.id){const idLine=document.createElement('small');idLine.className='tenant-id-small';idLine.textContent=tenant.id;idLine.title='معرّف المنشأة المطلوب لربط النسخة الاحتياطية';slugCell.append(idLine);}row.append(slugCell);const status=td('');status.append(pill(tenant.status));row.append(status);
      const subscription=tenant.duration_code?`${DURATION_LABELS[tenant.duration_code]||tenant.duration_code} — ${tenant.ends_at?formatDate(tenant.ends_at):'مدى الحياة'}`:'لا يوجد اشتراك';row.append(td(subscription));
      const limit=tenant.user_limit_unlimited?'غير محدود':String(tenant.user_limit??'—');row.append(td(`${tenant.active_users||0} / ${limit}`));
      const actions=td('');actions.className='row-actions';
      actions.append(button('تعديل الاسم والكود','btn-secondary',()=>editTenantIdentity(tenant)));
      actions.append(button('تمديد','btn-secondary',()=>extendTenant(tenant)));
      actions.append(button('حد المستخدمين','btn-secondary',()=>changeLimit(tenant)));
      if(tenant.status==='active') actions.append(button('إيقاف','btn-danger',()=>suspendTenant(tenant)));
      row.append(actions);body.append(row);
    }
  }
  function renderCodes(items){
    state.codes=items||[];$('code-count').textContent=String(state.codes.length);const body=$('codes-body');body.replaceChildren();
    if(!state.codes.length){const row=document.createElement('tr');const cell=td('لا توجد أكواد مسجلة.');cell.colSpan=6;cell.className='empty';row.append(cell);body.append(row);return;}
    for(const code of state.codes){const row=document.createElement('tr');row.append(td(`•••• ${code.code_hint||'????'}`),td(DURATION_LABELS[code.duration_code]||code.duration_code),td(code.user_limit_unlimited?'غير محدود':String(code.user_limit??'—')));const status=td('');status.append(pill(code.status));row.append(status,td(formatDate(code.created_at)));const action=td('');if(code.status==='unused')action.append(button('إلغاء الكود','btn-danger',()=>cancelCode(code)));else action.textContent='—';row.append(action);body.append(row);}
  }
  function renderInitialTenantStatus(status){
    state.initialTenantStatus=status||null;
    const panel=$('initial-tenant-panel');
    if(!panel)return;
    const available=Boolean(status?.can_create_initial_tenant);
    panel.classList.toggle('hidden',!available);
    const notice=$('initial-tenant-notice');
    if(notice){
      notice.textContent=available?'':status?.reason==='database_already_initialized'
        ? 'قاعدة Neon تحتوي بالفعل على منشأة أو سجلات. لم ننشئ منشأة مكررة، ويجب مراجعة الموجود قبل أي استيراد.'
        : 'تعذر فحص جاهزية تهيئة المنشأة. تأكد من نشر Backend V9.3.14 ثم حدّث البيانات.';
      notice.className='message '+(notice.textContent?'error':'');
    }
    const statusEl=$('initial-tenant-status');
    if(statusEl){
      statusEl.textContent=available
        ? 'تم التحقق: قاعدة Neon لا تحتوي منشآت أو سجلات أعمال أو عمليات مزامنة. يمكنك الآن إنشاء هوية معرض البكري مرة واحدة.'
        : 'تهيئة أول منشأة غير متاحة؛ توجد بيانات أو منشأة بالفعل، أو أن Worker لم يستقبل تحديث V9.3.14 بعد.';
    }
    const button=$('initial-tenant-submit');
    if(button)button.disabled=!available;
  }
  async function refresh(){
    message('global-message','');$('refresh-btn').disabled=true;
    try{
      const results=await Promise.allSettled([
        request('/api/owner/tenants'),
        request('/api/owner/activation-codes'),
        request('/api/owner/initial-tenant-status')
      ]);
      if(results[0].status==='rejected')throw results[0].reason;
      if(results[1].status==='rejected')throw results[1].reason;
      renderTenants(results[0].value.items);
      renderCodes(results[1].value.items);
      if(results[2].status==='fulfilled')renderInitialTenantStatus(results[2].value);
      else renderInitialTenantStatus({can_create_initial_tenant:false,reason:'endpoint_unavailable'});
    }
    catch(error){message('global-message',error.message);if(error.status===401||/انتهت|غير صحيحة/.test(error.message)){state.token='';sessionStorage.removeItem('bakry_owner_token');setAuthenticated(false);}}
    finally{$('refresh-btn').disabled=false;}
  }
  async function login(event){event.preventDefault();message('login-message','');const button=document.querySelector('#owner-login-form button[type="submit"]');if(button){button.disabled=true;button.dataset.originalText ||= button.textContent;button.textContent='جارٍ الاتصال بالخادم...';}
    try{state.apiBase=normalizeBase($('api-base').value);const username=$('owner-username').value.trim();const password=$('owner-password').value;
      if(!username||!password) throw new Error('أدخل اسم المستخدم وكلمة المرور.');
      const loginAttempt = await postOwnerLogin(state.apiBase, { username, password });
      const result = loginAttempt.response;
      const body = await readJsonResponse(result);
      if(!result.ok) {
        if(result.status===404) throw new Error(await diagnoseOwnerLoginFailure(state.apiBase, loginAttempt.path));
        const errors={invalid_credentials:'بيانات دخول المالك غير صحيحة.',too_many_attempts:'محاولات الدخول كثيرة؛ انتظر قليلًا ثم حاول مجددًا.'};
        throw new Error(errors[body.error]||body.error||`فشل تسجيل الدخول (HTTP ${result.status}).`);
      }
      if(!body.token) throw new Error('استجاب الخادم دون إصدار جلسة دخول صالحة. راجع سجلات Cloudflare Worker.');
      state.token=body.token;sessionStorage.setItem('bakry_owner_token',state.token);localStorage.setItem('bakry_owner_api_base',state.apiBase);$('owner-password').value='';message('login-message','تم تسجيل الدخول بنجاح.','success');setAuthenticated(true);await refresh();
    }catch(error){message('login-message',error.message||'تعذر تسجيل الدخول إلى لوحة المالك.');}finally{if(button){button.disabled=false;button.textContent=button.dataset.originalText||'دخول آمن';}}
  }
  function getUserLimit(){const mode=$('code-user-limit-mode').value;if(mode==='unlimited')return 'unlimited';if(mode==='custom'){const n=Number($('code-user-limit-custom').value);if(!Number.isInteger(n)||n<1)throw new Error('أدخل حدًا صحيحًا أكبر من صفر.');return n;}return Number(mode);}
  async function createCode(event){event.preventDefault();const button=document.querySelector('#code-form button[type="submit"]');if(button)button.disabled=true;message('global-message','');$('new-code-card').classList.add('hidden');
    try{const duration=$('code-duration').value;const body={duration,userLimit:getUserLimit()};if(duration.startsWith('month_'))body.monthMode=$('code-month-mode').value;const result=await request('/api/owner/activation-codes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});$('new-code-value').textContent=result.code;$('new-code-card').classList.remove('hidden');message('global-message','تم إنشاء كود التفعيل. انسخه الآن؛ لن يظهر كاملًا مرة أخرى.','success');await refresh();}
    catch(error){message('global-message',error.message);}finally{if(button)button.disabled=false;}
  }
  async function provisionInitialTenant(event){
    event.preventDefault();
    if(!state.initialTenantStatus?.can_create_initial_tenant){message('global-message','تهيئة أول منشأة غير متاحة؛ حدّث الحالة أولًا.');return;}
    const button=$('initial-tenant-submit');
    if(button)button.disabled=true;
    message('global-message','');
    const duration=$('initial-tenant-duration').value;
    const userLimitValue=$('initial-user-limit').value;
    const body={
      displayName:$('initial-tenant-name').value.trim(),
      slug:$('initial-tenant-slug').value.trim().toLowerCase(),
      username:$('initial-admin-username').value.trim(),
      password:$('initial-admin-password').value,
      duration,
      userLimit:userLimitValue==='unlimited'?'unlimited':Number(userLimitValue),
      confirmInitialProvisioning:$('initial-tenant-confirm').checked
    };
    if(duration.startsWith('month_'))body.monthMode=$('initial-month-mode').value;
    try{
      const result=await request('/api/owner/tenants/initial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      $('initial-admin-password').value='';
      $('initial-tenant-confirm').checked=false;
      $('initial-tenant-id').textContent=result.tenant.id;
      $('initial-tenant-result-panel').classList.remove('hidden');
      localStorage.setItem('bakry_initial_tenant_id',result.tenant.id);
      message('global-message',`تم إنشاء منشأة ${result.tenant.display_name} والمستخدم الإداري ${result.user.username} والاشتراك بنجاح. لم يتم استيراد بيانات JSON بعد.`,'success');
      await refresh();
    }catch(error){
      message('global-message',error.message||'تعذر إنشاء المنشأة. لم يتم استيراد أي بيانات.');
      if(error.status===409)await refresh();
    }finally{
      if(button)button.disabled=!state.initialTenantStatus?.can_create_initial_tenant;
    }
  }
  async function cancelCode(code){if(!confirm('هل تريد إلغاء كود التفعيل غير المستخدم؟'))return;try{await request(`/api/owner/activation-codes/${encodeURIComponent(code.id)}/cancel`,{method:'POST'});message('global-message','تم إلغاء الكود.','success');await refresh();}catch(error){message('global-message',error.message);}}
  async function editTenantIdentity(tenant){
    const displayName=prompt('اكتب اسم المنشأة الظاهر في النظام:',tenant.display_name||'');
    if(displayName===null)return;
    const slug=prompt('اكتب كود منشأة سهلًا (حروف إنجليزية صغيرة وأرقام وشرطة فقط):',tenant.slug||'');
    if(slug===null)return;
    const normalizedSlug=slug.trim().toLowerCase();
    if(displayName.trim().length<2||displayName.trim().length>120){message('global-message','اسم المنشأة يجب أن يكون من حرفين إلى 120 حرفًا.');return;}
    if(!/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(normalizedSlug)){message('global-message','كود المنشأة يجب أن يبدأ وينتهي بحرف أو رقم، ويتكون من 3 إلى 48 حرفًا أو رقمًا مع شرطات داخلية.');return;}
    if(!confirm(`تأكيد تعديل بيانات المنشأة؟\nالاسم: ${displayName.trim()}\nالكود الجديد: ${normalizedSlug}\nسيستخدم الكود الجديد عند تسجيل الدخول القادم.`))return;
    try{
      const result=await request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}/identity`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName:displayName.trim(),slug:normalizedSlug})});
      message('global-message',result.note||'تم تحديث اسم وكود المنشأة بنجاح.','success');
      await refresh();
    }catch(error){
      const errors={tenant_slug_already_exists:'هذا الكود مستخدم لمنشأة أخرى. اختر كودًا مختلفًا.',invalid_tenant_slug:'صيغة كود المنشأة غير صحيحة.',invalid_tenant_name:'اسم المنشأة غير صحيح.'};
      message('global-message',errors[error.message]||error.message);
    }
  }
  async function suspendTenant(tenant){if(!confirm(`سيتم إيقاف دخول منشأة «${tenant.display_name}». هل تتابع؟`))return;try{await request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}/suspend`,{method:'POST'});message('global-message','تم إيقاف المنشأة.','success');await refresh();}catch(error){message('global-message',error.message);}}
  async function changeLimit(tenant){const initial=tenant.user_limit_unlimited?'unlimited':String(tenant.user_limit||5);const input=prompt('أدخل عدد المستخدمين المسموح به، أو اكتب unlimited:',initial);if(input===null)return;const limit=input.trim()==='unlimited'?'unlimited':Number(input);if(!(limit==='unlimited'||Number.isInteger(limit)&&limit>=1)){message('global-message','أدخل رقمًا موجبًا صحيحًا أو unlimited.');return;}try{await request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}/user-limit`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userLimit:limit})});message('global-message','تم تحديث حد المستخدمين.','success');await refresh();}catch(error){message('global-message',error.message);}}
  async function extendTenant(tenant){const duration=prompt('اختر مدة التمديد بكتابة واحدة من: month_1 أو month_2 أو month_4 أو year_1 أو lifetime','year_1');if(!duration)return;if(!Object.prototype.hasOwnProperty.call(DURATION_LABELS,duration)){message('global-message','قيمة مدة غير صحيحة.');return;}const body={duration};if(duration.startsWith('month_')){const mode=prompt('طريقة حساب الشهر: calendar أو 30_days','calendar');if(!['calendar','30_days'].includes(mode))return;body.monthMode=mode;}try{await request(`/api/owner/tenants/${encodeURIComponent(tenant.id)}/extend`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});message('global-message','تم تمديد الاشتراك وإعادة تفعيل المنشأة.','success');await refresh();}catch(error){message('global-message',error.message);}}
  function updateCodeForm(){const duration=$('code-duration').value;$('code-month-mode-wrap').classList.toggle('hidden',!duration.startsWith('month_'));const custom=$('code-user-limit-mode').value==='custom';$('code-user-limit-custom-wrap').classList.toggle('hidden',!custom);}
  function logout(){state.token='';sessionStorage.removeItem('bakry_owner_token');setAuthenticated(false);}
  $('owner-login-form').addEventListener('submit',login);$('code-form').addEventListener('submit',createCode);$('initial-tenant-form').addEventListener('submit',provisionInitialTenant);$('refresh-btn').addEventListener('click',refresh);$('logout-btn').addEventListener('click',logout);$('code-duration').addEventListener('change',updateCodeForm);$('code-user-limit-mode').addEventListener('change',updateCodeForm);$('initial-tenant-duration').addEventListener('change',()=>{$('initial-month-mode-wrap').classList.toggle('hidden',!$('initial-tenant-duration').value.startsWith('month_'));});$('copy-code-btn').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('new-code-value').textContent);message('global-message','تم نسخ كود التفعيل.','success');}catch{message('global-message','تعذر النسخ التلقائي؛ حدّد الكود وانسخه يدويًا.');}});$('copy-initial-tenant-id').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('initial-tenant-id').textContent);message('global-message','تم نسخ معرّف المنشأة.','success');}catch{message('global-message','تعذر النسخ التلقائي؛ حدّد المعرّف وانسخه يدويًا.');}});
  const savedApiBase = localStorage.getItem('bakry_owner_api_base');
  const legacyDefault = 'https://bakry-erp.onrender.com';
  const primaryApi = 'https://bakry-erp-api.cinajone222.workers.dev';
  if (savedApiBase && savedApiBase.replace(/\/+$/,'') !== legacyDefault) $('api-base').value = savedApiBase;
  else { $('api-base').value = primaryApi; if(savedApiBase) localStorage.setItem('bakry_owner_api_base',primaryApi); }
  updateCodeForm();
  $('initial-month-mode-wrap').classList.toggle('hidden',!$('initial-tenant-duration').value.startsWith('month_'));
  const lastTenantId=localStorage.getItem('bakry_initial_tenant_id');if(lastTenantId){$('initial-tenant-id').textContent=lastTenantId;$('initial-tenant-result-panel').classList.remove('hidden');}
  const savedToken=sessionStorage.getItem('bakry_owner_token');if(savedToken){state.token=savedToken;try{state.apiBase=normalizeBase(localStorage.getItem('bakry_owner_api_base')||'');setAuthenticated(true);refresh();}catch{logout();}}
})();
