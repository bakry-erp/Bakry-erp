/* Local-license registry for the standalone owner PWA. Signing keys are never loaded here. */
(() => {
  'use strict';
  const DB_NAME = 'bakry-owner-local-license-registry-v1';
  const DB_VERSION = 3;
  const STORE = 'issued_local_licenses';
  const AUTH_STORE = 'owner_local_auth';
  const AUTH_KEY = 'local-admin-v2';
  // One-time bootstrap credential: Admin / user-provided password. PBKDF2-SHA256 only; plaintext is never stored.
  const BOOTSTRAP_SALT = '128f49091e373ae5cace75ecf2598773';
  const BOOTSTRAP_HASH = 'e3f0aea7686e2dc51f28fce5a46341036a168ae874bb25335880cab6e27db8e6';
  const PBKDF2_ITERATIONS = 310000;
  let localManagerUnlocked = false;
  const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEmtqcYgRviY5AQDO32qshyoUVdjpD
/u/hbMuxigINQCIFOeCxPS3jMdxwYuq2KD3/EuXjyPk4h6Ckq8MIo5kr2w==
-----END PUBLIC KEY-----`;
  const $ = id => document.getElementById(id);
  let dbPromise;
  let verificationKeyPromise;
  const encoder = new TextEncoder();
  const labels = { permanent:'دائم', annual:'سنوي', semiannual:'نصف سنوي', quarterly:'ربع سنوي', custom:'مدة مخصصة' };

  function db() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        let store;
        if (!database.objectStoreNames.contains(STORE)) {
          store = database.createObjectStore(STORE, { keyPath:'licenseId' });
          store.createIndex('byInstallationId','installationId',{unique:false});
          store.createIndex('byIssuedAt','issuedAt',{unique:false});
          store.createIndex('byTokenFingerprint','tokenFingerprint',{unique:true});
        }
        if (!database.objectStoreNames.contains(AUTH_STORE)) database.createObjectStore(AUTH_STORE, { keyPath:'id' });
      };
      request.onsuccess = () => { const d=request.result; d.onversionchange=()=>d.close(); seedBootstrapAuth(d).then(()=>resolve(d),reject); };
      request.onerror = () => reject(request.error || new Error('تعذر فتح سجل التراخيص المحلي.'));
      request.onblocked = () => reject(new Error('قاعدة سجل التراخيص مستخدمة في تبويب آخر؛ أغلق التبويبات الإضافية ثم أعد المحاولة.'));
    });
    return dbPromise;
  }
  function seedBootstrapAuth(database) {
    return new Promise((resolve,reject)=>{
      const tx=database.transaction(AUTH_STORE,'readwrite');
      const store=tx.objectStore(AUTH_STORE);
      const request=store.get(AUTH_KEY);
      request.onsuccess=()=>{
        if(!request.result) store.put({id:AUTH_KEY,username:'Admin',salt:BOOTSTRAP_SALT,hash:BOOTSTRAP_HASH,iterations:PBKDF2_ITERATIONS,updatedAt:new Date().toISOString(),bootstrap:true});
      };
      tx.oncomplete=()=>resolve();
      tx.onerror=()=>reject(tx.error||new Error('تعذر تهيئة دخول مدير التراخيص المحلي.'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء تهيئة دخول مدير التراخيص المحلي.'));
    });
  }
  function transaction(mode, action) {
    return db().then(database => new Promise((resolve,reject)=>{
      const tx=database.transaction(STORE,mode); const store=tx.objectStore(STORE); let value;
      try { value=action(store); } catch(error) { reject(error); return; }
      tx.oncomplete=()=>resolve(value?.result ?? value);
      tx.onerror=()=>reject(tx.error || new Error('تعذر تنفيذ العملية على سجل التراخيص.'));
      tx.onabort=()=>reject(tx.error || new Error('تم إلغاء عملية سجل التراخيص.'));
    }));
  }
  function authTransaction(mode, action) {
    return db().then(database => new Promise((resolve,reject)=>{
      const tx=database.transaction(AUTH_STORE,mode);const store=tx.objectStore(AUTH_STORE);let request;
      try{request=action(store);}catch(error){reject(error);return;}
      tx.oncomplete=()=>resolve(request?.result ?? request);
      tx.onerror=()=>reject(tx.error||new Error('تعذر قراءة إعدادات دخول المدير المحلي.'));
      tx.onabort=()=>reject(tx.error||new Error('تم إلغاء إعدادات دخول المدير المحلي.'));
    }));
  }
  async function derivePasswordHash(password,salt){
    const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
    const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:PBKDF2_ITERATIONS,hash:'SHA-256'},material,256);
    return new Uint8Array(bits);
  }
  function toHex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
  function fromHex(hex){return Uint8Array.from(String(hex).match(/.{2}/g)||[],part=>parseInt(part,16));}
  function equalBytes(left,right){if(left.length!==right.length)return false;let diff=0;for(let i=0;i<left.length;i++)diff|=left[i]^right[i];return diff===0;}
  async function getAuth(){return authTransaction('readonly',store=>store.get(AUTH_KEY));}
  async function saveAuth(password){
    const salt=crypto.getRandomValues(new Uint8Array(16));const hash=await derivePasswordHash(password,salt);
    await authTransaction('readwrite',store=>store.put({id:AUTH_KEY,username:'Admin',salt:toHex(salt),hash:toHex(hash),iterations:PBKDF2_ITERATIONS,updatedAt:new Date().toISOString()}));
  }
  function authMessage(text,kind='error'){
    const el=$('local-manager-auth-message');if(!el)return;el.textContent=text;el.className='message wide '+(text?kind:'');
  }
  async function refreshAuthGate(){
    const configured=Boolean(await getAuth());
    $('local-manager-confirm-wrap')?.classList.toggle('hidden',configured);
    $('local-manager-auth-submit').textContent=configured?'دخول إدارة التراخيص':'إنشاء كلمة مرور المدير المحلية';
    $('local-manager-auth-hint').textContent=configured?'أدخل كلمة مرور مدير التراخيص المحلية لفتح السجل.':'لم يتم إعداد كلمة مرور محلية بعد؛ أنشئ كلمة مرور لا تقل عن 8 أحرف.';
  }
  async function unlockLocalManager(password){
    const record=await getAuth();
    if(!record){
      const confirm=$('local-manager-confirm')?.value||'';
      if(password.length<8)throw new Error('كلمة المرور يجب ألا تقل عن 8 أحرف.');
      if(password!==confirm)throw new Error('تأكيد كلمة المرور غير مطابق.');
      await saveAuth(password);
    }else{
      const actual=await derivePasswordHash(password,fromHex(record.salt));
      if(!equalBytes(actual,fromHex(record.hash)))throw new Error('كلمة مرور مدير التراخيص المحلية غير صحيحة.');
    }
    localManagerUnlocked=true;
    $('local-manager-gate').classList.add('hidden');$('local-manager-content').classList.remove('hidden');
    $('local-manager-password').value='';if($('local-manager-confirm'))$('local-manager-confirm').value='';
    authMessage('');await render();
  }
  function lockLocalManager(){
    localManagerUnlocked=false;$('local-manager-content')?.classList.add('hidden');$('local-manager-gate')?.classList.remove('hidden');
    ['local-manager-password','local-manager-confirm','local-manager-current-password','local-manager-new-password','local-manager-new-confirm'].forEach(id=>{const el=$(id);if(el)el.value='';});
    authMessage('');
  }

  async function resetLocalPassword(){
    const accepted=window.confirm('سيتم حذف إعداد كلمة مرور مدير التراخيص فقط، مع الاحتفاظ بكل سجلات التراخيص المحلية دون حذف. هل تريد المتابعة؟');
    if(!accepted)return;
    await authTransaction('readwrite',store=>store.delete(AUTH_KEY));
    localManagerUnlocked=false;
    $('local-manager-content')?.classList.add('hidden');
    $('local-manager-gate')?.classList.remove('hidden');
    await refreshAuthGate();
    authMessage('تمت إعادة ضبط كلمة المرور فقط. سجلات التراخيص المحلية محفوظة؛ أنشئ كلمة مرور جديدة الآن.','success');
  }
  async function changeLocalPassword(event){
    event.preventDefault();const current=$('local-manager-current-password').value;const next=$('local-manager-new-password').value;const repeat=$('local-manager-new-confirm').value;
    if(next.length<8)throw new Error('كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف.');
    if(next!==repeat)throw new Error('تأكيد كلمة المرور الجديدة غير مطابق.');
    const record=await getAuth();const actual=await derivePasswordHash(current,fromHex(record.salt));
    if(!equalBytes(actual,fromHex(record.hash)))throw new Error('كلمة المرور الحالية غير صحيحة.');
    await saveAuth(next);$('local-manager-change-password-form').reset();
    show('تم تغيير كلمة مرور المدير المحلي بنجاح.','success');
  }

  function decode64url(text) {
    const normalized=String(text||'').replace(/-/g,'+').replace(/_/g,'/');
    const binary=atob(normalized+'='.repeat((4-normalized.length%4)%4));
    return Uint8Array.from(binary,ch=>ch.charCodeAt(0));
  }
  function key() {
    if(!verificationKeyPromise){
      const base64=PUBLIC_KEY_PEM.replace(/-----[^-]+-----/g,'').replace(/\s+/g,'');
      const bytes=Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0));
      verificationKeyPromise=crypto.subtle.importKey('spki',bytes,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    }
    return verificationKeyPromise;
  }
  async function verify(token) {
    const parts=String(token||'').trim().split('.');
    if(parts.length!==3||parts[0]!=='BKRY1') throw new Error('صيغة الكود غير صحيحة.');
    let payload;
    try{payload=JSON.parse(new TextDecoder().decode(decode64url(parts[1])));}catch{throw new Error('محتوى الكود غير قابل للقراءة.');}
    const plans=new Set(['permanent','annual','semiannual','quarterly','custom']);
    const issued=Date.parse(payload.issuedAt||'');
    const expiry=payload.expiresAt===null?null:Date.parse(payload.expiresAt||'');
    if(payload.app!=='bakry-erp-local'||payload.version!==1||!/^[0-9a-f-]{36}$/i.test(String(payload.licenseId||''))||!/^[0-9a-f-]{36}$/i.test(String(payload.installationId||''))||!plans.has(payload.plan)||!Number.isFinite(issued)||(payload.expiresAt!==null&&(!Number.isFinite(expiry)||expiry<=issued))||(payload.plan==='permanent'&&payload.expiresAt!==null)||(payload.plan!=='permanent'&&payload.expiresAt===null)) throw new Error('حقول الترخيص أو تواريخه غير صالحة.');
    let valid=false;
    try{valid=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},await key(),decode64url(parts[2]),encoder.encode(parts[1]));}catch{throw new Error('تعذر التحقق من التوقيع. افتح التطبيق عبر HTTPS في متصفح حديث.');}
    if(!valid) throw new Error('التوقيع غير صحيح أو تم تعديل الكود.');
    const digest=await crypto.subtle.digest('SHA-256',encoder.encode(token.trim()));
    const fingerprint=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    return {payload,token:token.trim(),fingerprint};
  }
  function show(message,kind='error') { const el=$('local-license-manager-message'); if(!el)return; el.textContent=message; el.className='message wide '+(message?kind:''); }
  function formatDate(value) { if(!value)return 'دائم'; const d=new Date(value); return Number.isNaN(d.getTime())?String(value):d.toLocaleDateString('ar-EG'); }
  function status(record) { if(record.expiresAt && Date.parse(record.expiresAt)<=Date.now())return 'منتهي'; return 'نشط'; }
  async function list() { return transaction('readonly',store=>store.getAll()); }
  async function render() {
    const all=await list();
    const q=String($('local-license-search')?.value||'').trim().toLowerCase();
    const rows=all.filter(r=>!q||[r.customerNameAr,r.customerNameEn,r.installationId,r.licenseId].some(v=>String(v||'').toLowerCase().includes(q)));
    $('local-license-record-count').textContent=String(all.length);
    const body=$('local-license-records-body'); body.replaceChildren();
    if(!rows.length){const tr=document.createElement('tr');const td=document.createElement('td');td.colSpan=7;td.className='empty';td.textContent=all.length?'لا توجد نتائج مطابقة.':'لا توجد تراخيص محلية مسجلة على هذا الجهاز.';tr.append(td);body.append(tr);return;}
    rows.sort((a,b)=>String(b.issuedAt).localeCompare(String(a.issuedAt)));
    for(const r of rows){
      const tr=document.createElement('tr');
      const values=[r.customerNameAr||r.customerNameEn||'—',r.installationId,labels[r.plan]||r.plan,formatDate(r.issuedAt),formatDate(r.expiresAt),status(r),`••••${String(r.token).slice(-4)}`];
      for(const v of values){const td=document.createElement('td');td.textContent=String(v);tr.append(td);} body.append(tr);
    }
  }
  function addMonths(date,months){const d=new Date(date);const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d;}
  function getRequest(){
    const installationId=$('local-installation-id').value.trim();
    if(!/^[0-9a-f-]{36}$/i.test(installationId))throw new Error('أدخل Installation ID صحيحاً بصيغة UUID.');
    const plan=$('local-plan').value; const now=new Date(); let expiresAt=null; let planLabel=labels[plan];
    if(plan==='annual')expiresAt=addMonths(now,12).toISOString();
    if(plan==='semiannual')expiresAt=addMonths(now,6).toISOString();
    if(plan==='quarterly')expiresAt=addMonths(now,3).toISOString();
    if(plan==='custom'){
      const months=Number($('local-custom-months').value||0),days=Number($('local-custom-days').value||0);
      if((months>0)===(days>0))throw new Error('حدد مدة مخصصة بالأشهر أو بالأيام، وليس الاثنين معاً.');
      if(months>0&&(!Number.isInteger(months)||months>120))throw new Error('عدد الأشهر يجب أن يكون من 1 إلى 120.');
      if(days>0&&(!Number.isInteger(days)||days>3650))throw new Error('عدد الأيام يجب أن يكون من 1 إلى 3650.');
      const end=new Date(now); if(months>0)end.setTime(addMonths(now,months).getTime()); else end.setUTCDate(end.getUTCDate()+days);
      expiresAt=end.toISOString(); planLabel=`مدة مخصصة (${months?months+' شهر':days+' يوم'})`;
    }
    return {format:'bakry-local-license-request-v1',app:'bakry-erp-local',customer:{nameAr:$('local-customer-ar').value.trim(),nameEn:$('local-customer-en').value.trim()},installationId,plan,planLabel,requestedAt:now.toISOString(),requestedExpiry:expiresAt,custom:{months:Number($('local-custom-months').value||0)||null,days:Number($('local-custom-days').value||0)||null},notes:$('local-license-notes').value.trim()};
  }
  function download(name,text,type){const blob=new Blob([text],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  async function exportCsv(){
    const rows=await list(); const cols=['customerNameAr','customerNameEn','installationId','licenseId','planLabel','issuedAt','expiresAt','status','notes'];
    const header=['اسم العميل بالعربية','اسم العميل بالإنجليزية','Installation ID','License ID','نوع الاشتراك','تاريخ الإصدار','تاريخ الانتهاء','الحالة','ملاحظات'];
    const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
    const lines=[header,...rows.map(r=>[r.customerNameAr,r.customerNameEn,r.installationId,r.licenseId,r.planLabel,r.issuedAt,r.expiresAt||'دائم',status(r),r.notes])].map(row=>row.map(quote).join(','));
    download('Bakry_Local_License_Register.csv','\ufeff'+lines.join('\r\n'),'text/csv;charset=utf-8');
  }
  function bind(){
    $('local-manager-auth-form')?.addEventListener('submit',async event=>{event.preventDefault();try{await unlockLocalManager($('local-manager-password').value);}catch(e){authMessage(e.message||'تعذر فتح إدارة التراخيص.');}});
    $('local-manager-lock')?.addEventListener('click',lockLocalManager);
    $('local-manager-reset-password')?.addEventListener('click',()=>resetLocalPassword().catch(e=>authMessage(e.message||'تعذر إعادة ضبط كلمة المرور.')));
    $('local-manager-change-password-form')?.addEventListener('submit',async event=>{try{await changeLocalPassword(event);}catch(e){show(e.message);}});
    function setWorkspaceView(view, updateUrl=true){
      const selected=document.body.querySelector('[data-owner-view]')?'local':(view==='local'?'local':'cloud');
      document.querySelectorAll('[data-owner-view]').forEach(btn=>{
        const active=btn.dataset.ownerView===selected;
        btn.classList.toggle('is-active',active);
        btn.setAttribute('aria-selected',String(active));
      });
      $('cloud-admin-view')?.classList.toggle('hidden',selected!=='cloud');
      $('local-admin-view')?.classList.toggle('hidden',selected!=='local');
      document.documentElement.dataset.ownerView=selected;
      if(updateUrl){
        const url=new URL(location.href);
        url.searchParams.set('view',selected);
        history.replaceState({ownerView:selected},'',url);
      }
      if(selected==='local' && localManagerUnlocked) render().catch(e=>show(e.message));
    }
    document.querySelectorAll('[data-owner-view]').forEach(btn=>btn.addEventListener('click',()=>setWorkspaceView(btn.dataset.ownerView,true)));
    window.addEventListener('popstate',()=>setWorkspaceView(new URL(location.href).searchParams.get('view')||'cloud',false));
    const requestedView=new URL(location.href).searchParams.get('view');
    setWorkspaceView(requestedView==='local'?'local':'cloud',false);
    $('local-plan')?.addEventListener('change',()=>{const custom=$('local-plan').value==='custom';$('local-custom-months-wrap').classList.toggle('hidden',!custom);$('local-custom-days-wrap').classList.toggle('hidden',!custom);});
    $('local-license-request-form')?.addEventListener('submit',event=>{event.preventDefault();try{const request=getRequest();download(`Bakry_Local_License_Request_${request.installationId.slice(0,8)}.json`,JSON.stringify(request,null,2),'application/json');show('تم إنشاء طلب الإصدار. هذا الطلب لا يحتوي على توقيع أو مفتاح خاص؛ استخدم قناة التوقيع الآمنة المعتمدة لإصدار الكود.','success');}catch(e){show(e.message);}});
    $('local-installation-copy')?.addEventListener('click',async()=>{const v=$('local-installation-id').value.trim();if(!v){show('أدخل Installation ID أولاً.');return;}try{await navigator.clipboard.writeText(v);show('تم نسخ Installation ID.','success');}catch{show('تعذر النسخ؛ حدّد المعرف وانسخه يدوياً.');}});
    $('local-license-import-form')?.addEventListener('submit',async event=>{
      event.preventDefault();
      try{
        const token=$('local-license-token').value.trim();const verified=await verify(token);const p=verified.payload;
        const customerNameAr=$('local-customer-ar').value.trim(),customerNameEn=$('local-customer-en').value.trim();
        const expectedId=$('local-installation-id').value.trim();
        if(expectedId&&expectedId!==p.installationId)throw new Error('Installation ID في الكود لا يطابق المعرف الموجود في نموذج الطلب.');
        if(!customerNameAr&&!customerNameEn)throw new Error('أدخل اسم العميل بالعربية أو الإنجليزية في نموذج الطلب قبل التسجيل.');
        const record={licenseId:p.licenseId,installationId:p.installationId,plan:p.plan,planLabel:p.planLabel||labels[p.plan]||p.plan,issuedAt:p.issuedAt,expiresAt:p.expiresAt,token:verified.token,tokenFingerprint:verified.fingerprint,customerNameAr,customerNameEn,notes:$('local-license-notes').value.trim(),registeredAt:new Date().toISOString(),source:'verified-signed-token'};
        await transaction('readwrite',store=>store.add(record));
        $('local-license-token').value='';show('تم التحقق من التوقيع وتسجيل الترخيص المحلي بنجاح.','success');await render();
      }catch(e){if(e?.name==='ConstraintError')show('هذا الكود أو الترخيص مسجل بالفعل؛ تم منع التكرار.');else show(e.message||'تعذر تسجيل الترخيص.');}
    });
    $('local-license-search')?.addEventListener('input',()=>render().catch(e=>show(e.message)));
    $('local-license-export-csv')?.addEventListener('click',()=>exportCsv().catch(e=>show(e.message)));
  }
  document.addEventListener('DOMContentLoaded',()=>{
    bind();
    db().then(async()=>{
      await refreshAuthGate();
    }).catch(error=>authMessage(error.message||'تعذر تهيئة مدير التراخيص المحلي.'));
  },{once:true});
})();
