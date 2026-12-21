/* HF28 — local EXE notification center. Browser and PWA are not modified. */
(() => {
  'use strict';
  if (window.BakryDesktopRuntime?.isDesktop !== true && window.__BAKRY_LOCAL_DESKTOP__ !== true) return;
  const PREF_KEY = 'desktop-notification-settings-v1';
  const SOUNDS = {
    gentle: ['هادئ', 'assets/notification-sounds/gentle.wav'],
    bell: ['جرس واضح', 'assets/notification-sounds/bell.wav'],
    reminder: ['تذكير', 'assets/notification-sounds/reminder.wav'],
    urgent: ['تنبيه مهم', 'assets/notification-sounds/urgent.wav'],
    success: ['نجاح', 'assets/notification-sounds/success.wav'],
    cash: ['مالي', 'assets/notification-sounds/cash.wav'],
    soft_chime: ['رنين ناعم', 'assets/notification-sounds/soft-chime.wav'],
    mellow_pair: ['نغمتان هادئتان', 'assets/notification-sounds/mellow-pair.wav'],
    clear_ding: ['جرس واضح وناعم', 'assets/notification-sounds/clear-ding.wav'],
    warm_rise: ['نغمة صاعدة دافئة', 'assets/notification-sounds/warm-rise.wav'],
    gentle_success: ['نجاح هادئ', 'assets/notification-sounds/gentle-success.wav'],
    soft_attention: ['تنبيه لطيف وواضح', 'assets/notification-sounds/soft-attention.wav']
  };
  const CATEGORIES = {
    general: ['الإشعارات العامة', 'soft_chime'], installment_approaching: ['اقتراب موعد القسط', 'mellow_pair'],
    installment_due: ['حلول موعد القسط', 'clear_ding'], installment_overdue: ['تأخر سداد القسط', 'soft_attention'],
    payment_promise: ['وعود السداد', 'warm_rise'], payment_success: ['نجاح تحصيل القسط', 'gentle_success'],
    treasury: ['عمليات الخزينة والمحاسبة', 'mellow_pair'], sales: ['عمليات المبيعات والفروع', 'gentle_success'],
    supplier: ['الموردون والمستحقات', 'warm_rise'], system_error: ['أخطاء وتحذيرات النظام', 'soft_attention']
  };
  const defaults = () => ({
    enabled: true, soundEnabled: true, volume: .55, duration: 6500, installmentLeadDays: 1,
    promiseLeadMinutes: 30, customSoundDataUrl: '', customSoundName: '',
    categories: Object.fromEntries(Object.entries(CATEGORIES).map(([key, value]) => [key, { enabled: true, sound: value[1] }]))
  });
  let prefs = defaults(), timer = null, scanTimer = null, scanning = false, starting = false, toastRoot = null, seq = 0;
  const audio = new Map();
  let activePlayer = null;
  let delivered = {};
  try { delivered = JSON.parse(localStorage.getItem('bakry.desktop.notification-delivered.v1') || '{}') || {}; } catch (_) {}
  const digits = value => String(value || '').replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[۰-۹]/g, c => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[^0-9+() -]/g, '').trim();
  const decrypt = value => { try { return String(App.Security?.decrypt?.(value) ?? value ?? '').trim(); } catch (_) { return String(value || '').trim(); } };
  const localDate = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const plusDays = (date, days) => { const d = new Date(date); d.setDate(d.getDate()+days); return d; };
  const dateLabel = date => window.BakryDateFields?.formatDate?.(date) || String(date || '');
  const safePrefs = raw => {
    const result = defaults(); if (!raw || typeof raw !== 'object') return result;
    for (const k of ['enabled','soundEnabled']) if (typeof raw[k] === 'boolean') result[k] = raw[k];
    result.volume = Math.max(0, Math.min(1, Number(raw.volume ?? result.volume)));
    result.duration = Math.max(2500, Math.min(20000, Number(raw.duration ?? result.duration)));
    result.installmentLeadDays = Math.max(0, Math.min(7, Number(raw.installmentLeadDays ?? result.installmentLeadDays)));
    result.promiseLeadMinutes = Math.max(0, Math.min(1440, Number(raw.promiseLeadMinutes ?? result.promiseLeadMinutes)));
    if (typeof raw.customSoundDataUrl === 'string' && raw.customSoundDataUrl.length < 1800000) result.customSoundDataUrl = raw.customSoundDataUrl;
    result.customSoundName = String(raw.customSoundName || '').slice(0, 80);
    for (const [key, base] of Object.entries(result.categories)) {
      const saved = raw.categories?.[key]; if (!saved) continue;
      if (typeof saved.enabled === 'boolean') base.enabled = saved.enabled;
      if (SOUNDS[saved.sound] || (saved.sound === 'custom' && result.customSoundDataUrl)) base.sound = saved.sound;
    }
    return result;
  };
  async function load() {
    try { await MotoDB.ensureReady(); const raw = await MotoDB.getLocalPreference(PREF_KEY); if (raw) prefs = safePrefs(JSON.parse(raw)); }
    catch (e) { console.warn('Notification preferences fallback:', e); }
    return prefs;
  }
  async function save() {
    try { await MotoDB.saveLocalPreference(PREF_KEY, JSON.stringify(prefs)); status('تم حفظ إعدادات الإشعارات محليًا داخل SQLite.', true); return true; }
    catch (e) { status(`تعذر حفظ الإعدادات: ${e.message || e}`, false); return false; }
  }
  function status(message, ok) { const node = document.getElementById('desktop-notification-settings-status'); if (node) { node.textContent = message; node.dataset.state = ok ? 'ok' : 'error'; } }
  function allowed(category) { return prefs.enabled && prefs.categories[category]?.enabled !== false; }
  function sound(category, force = false) {
    if (!prefs.soundEnabled || (!force && !allowed(category))) return;
    const id = prefs.categories[category]?.sound || CATEGORIES[category]?.[1] || 'gentle';
    const src = id === 'custom' ? prefs.customSoundDataUrl : SOUNDS[id]?.[1]; if (!src) return;
    try {
      let player = audio.get(src); if (!player) { player = new Audio(src); player.preload = 'auto'; audio.set(src, player); }
      if (activePlayer && activePlayer !== player) { activePlayer.pause(); activePlayer.currentTime = 0; }
      player.pause(); player.currentTime = 0; player.volume = prefs.volume; activePlayer = player;
      const promise = player.play(); promise?.catch?.(() => { if (activePlayer === player) activePlayer = null; });
      player.onended = () => { if (activePlayer === player) activePlayer = null; };
    } catch (_) {}
  }
  function root() {
    if (toastRoot?.isConnected) return toastRoot;
    toastRoot = document.getElementById('bakry-desktop-toast-container');
    if (!toastRoot) { toastRoot = document.createElement('div'); toastRoot.id = 'bakry-desktop-toast-container'; toastRoot.setAttribute('aria-live','polite'); document.body.appendChild(toastRoot); }
    return toastRoot;
  }
  function close(card) { if (!card || card.dataset.closing) return; card.dataset.closing = '1'; card.classList.remove('is-visible'); card.classList.add('is-leaving'); const remove = () => card.remove(); card.addEventListener('transitionend', remove, { once:true }); setTimeout(remove, 200); }
  function categoryFor(options) { if (CATEGORIES[options.category]) return options.category; return options.kind === 'error' ? 'system_error' : 'general'; }
  function toast(title, message, options = {}) {
    const category = categoryFor(options); if (!allowed(category)) return { close() {}, element: null, suppressed: true };
    const host = root(); if (host.children.length >= 5) close(host.firstElementChild);
    const card = document.createElement('section'); card.className = `bakry-desktop-toast bakry-desktop-toast-${options.kind || 'info'}`; card.dataset.toastId = String(++seq);
    const icon = document.createElement('span'); icon.className = 'bakry-desktop-toast-icon'; icon.textContent = options.kind === 'success' ? '✓' : options.kind === 'error' ? '!' : '🔔';
    const content = document.createElement('div'); const heading = document.createElement('h3'); heading.className = 'bakry-desktop-toast-title'; heading.textContent = String(title || 'Bakry ERP');
    const body = document.createElement('div'); body.className = 'bakry-desktop-toast-body'; body.textContent = String(message || ''); content.append(heading, body);
    const button = document.createElement('button'); button.type = 'button'; button.className = 'bakry-desktop-toast-close'; button.textContent = '×'; button.setAttribute('aria-label','إغلاق'); button.addEventListener('click', () => close(card), { once:true });
    card.append(icon, content, button); host.appendChild(card); requestAnimationFrame(() => card.classList.add('is-visible'));
    if (!options.silent) sound(category); const duration = options.duration === 0 ? 0 : Math.max(2500, Number(options.duration) || prefs.duration); if (duration) setTimeout(() => close(card), duration);
    return { close: () => close(card), element: card };
  }
  function notifyOnce(key, title, message, category, silent = false) {
    if (delivered[key] || !allowed(category)) return false;
    const item = toast(title, message, { category, kind:'warning', silent }); if (item.suppressed) return false;
    delivered[key] = Date.now(); const keys = Object.keys(delivered).sort((a,b) => delivered[b]-delivered[a]); keys.slice(500).forEach(k => delete delivered[k]);
    try { localStorage.setItem('bakry.desktop.notification-delivered.v1', JSON.stringify(delivered)); } catch (_) {}
    return true;
  }
  function contacts(row) {
    const lines = []; const customerPhone = digits(decrypt(row.customerPhone)); if (customerPhone) lines.push(`هاتف العميل: ${customerPhone}`);
    for (let i=1;i<=3;i++) { const name=String(row[`g${i}Name`]||'').trim(), number=digits(decrypt(row[`g${i}Phone`])); if (name || number) lines.push(`الضامن ${i}: ${name || 'بدون اسم'}${number ? ` — ${number}` : ''}`); }
    return lines;
  }
  function installmentMessage(row) {
    const remaining = Math.max(0, Number(row.amount||0)-Number(row.paidAmount||0));
    return [`العميل: ${row.customerName || 'عميل'}`, ...contacts(row), `الفاتورة: ${row.invoiceNo || '—'}`, `القسط: ${row.installmentNumber ?? '—'}`, `المتبقي: ${remaining.toLocaleString('ar-EG')} ج.م`, `الاستحقاق: ${dateLabel(row.dueDate)}`].join('\n');
  }
  function promiseMessage(row) {
    return [`العميل: ${row.customerName || 'عميل'}`, ...contacts(row), `الفاتورة: ${row.invoiceNo || '—'}`, `مبلغ الوعد: ${Number(row.amount||0).toLocaleString('ar-EG')} ج.م`, `موعد السداد: ${dateLabel(row.promisedDate)} — ${row.promisedTime || '09:00'}`].join('\n');
  }
  async function scan() {
    if (scanning || !document.documentElement.classList.contains('bakry-authenticated') || !prefs.enabled) return false;
    scanning = true;
    try {
      await MotoDB.ensureReady(); const now = new Date(), today = localDate(now), until = localDate(plusDays(now, prefs.installmentLeadDays));
      const digest = await BakrySQLiteBridge.request('desktop-notification-digest', { today, until }, 12000);
      let emitted = 0;
      const emit = (key, title, message, category) => {
        if (emitted >= 6) return false;
        const deliveredNow = notifyOnce(key, title, message, category, emitted > 0);
        if (deliveredNow) emitted += 1;
        return deliveredNow;
      };
      for (const row of digest?.installments || []) {
        const due = String(row.dueDate || ''), balance = Math.max(0, Number(row.amount||0)-Number(row.paidAmount||0)); if (balance <= .009) continue;
        let category='', key='', title='';
        if (due < today) { category='installment_overdue'; key=`inst-over:${row.id}:${due}:${today}`; title='قسط متأخر عن السداد'; }
        else if (due === today) { category='installment_due'; key=`inst-due:${row.id}:${due}`; title='موعد سداد القسط اليوم'; }
        else if (due <= until && prefs.installmentLeadDays > 0) { category='installment_approaching'; key=`inst-soon:${row.id}:${due}`; title='اقتراب موعد تحصيل قسط'; }
        if (category) emit(key, title, installmentMessage(row), category);
        if (emitted >= 6) break;
      }
      if (emitted < 6) for (const row of digest?.promises || []) {
        const dueDate=String(row.promisedDate||''), dueTime=String(row.promisedTime||'09:00').slice(0,5); if (!dueDate) continue;
        const validTime=/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)?dueTime:'09:00'; const target=new Date(`${dueDate}T${validTime}:00`); if (!Number.isFinite(target.getTime())) continue;
        const diff=(target.getTime()-now.getTime())/60000; let key='', title='';
        if (diff < 0) { key=dueDate<today?`promise-over:${row.id}:${today}`:`promise-due:${row.id}:${dueDate}:${validTime}`; title=dueDate<today?'وعد سداد متأخر':'حان موعد وعد السداد'; }
        else if (prefs.promiseLeadMinutes>0 && diff<=prefs.promiseLeadMinutes) { key=`promise-soon:${row.id}:${dueDate}:${validTime}`; title='اقترب موعد وعد السداد'; }
        if (key) emit(key,title,promiseMessage(row),'payment_promise');
        if (emitted >= 6) break;
      }
      return true;
    } catch (error) { console.warn('تعذر فحص مواعيد الإشعارات:', error); return false; }
    finally { scanning=false; }
  }
  function scheduleScan(delay=1100) { clearTimeout(scanTimer); scanTimer=setTimeout(() => { if ('requestIdleCallback' in window) requestIdleCallback(() => void scan(), { timeout:1000 }); else void scan(); }, delay); }
  async function start() {
    if (timer || starting || !document.documentElement.classList.contains('bakry-authenticated')) return;
    starting = true;
    await load(); await scan(); timer=setInterval(() => { void scan(); }, 60000);
    starting = false;
  }
  function stop() { clearInterval(timer); timer=null; clearTimeout(scanTimer); starting=false; }

  function buildSettings() {
    const wrapper=document.getElementById('settings-admin-wrapper'); if (!wrapper || document.getElementById('desktop-notification-settings-card')) return;
    const anchor=document.getElementById('primary-device-settings-card'); const card=document.createElement('section'); card.id='desktop-notification-settings-card'; card.className='card glass-card mb-4 border-glow';
    card.innerHTML=`<div class="card-header"><h3><i class="fa-solid fa-bell header-icon text-cyan"></i> مركز التحكم في الإشعارات الصوتية — هذا الجهاز</h3></div><div class="card-body">
      <div class="desktop-notify-main-grid"><label class="desktop-notify-toggle"><input id="dn-enabled" type="checkbox"><span>تشغيل الإشعارات</span></label><label class="desktop-notify-toggle"><input id="dn-sound-enabled" type="checkbox"><span>تشغيل الصوت</span></label>
      <label>مستوى الصوت <output id="dn-volume-value">55%</output><input id="dn-volume" type="range" min="0" max="100" step="5"></label>
      <label>مدة ظهور الإشعار<select id="dn-duration"><option value="3500">3.5 ثانية</option><option value="5000">5 ثوانٍ</option><option value="6500">6.5 ثانية</option><option value="9000">9 ثوانٍ</option><option value="12000">12 ثانية</option><option value="20000">20 ثانية</option></select></label>
      <label>التذكير قبل القسط<select id="dn-lead-days"><option value="0">يوم الاستحقاق فقط</option><option value="1">قبل الموعد بيوم</option><option value="2">قبل الموعد بيومين</option><option value="3">قبل الموعد بثلاثة أيام</option><option value="7">قبل الموعد بأسبوع</option></select></label>
      <label>التذكير قبل وعد السداد<select id="dn-promise-lead"><option value="0">عند الموعد فقط</option><option value="15">15 دقيقة</option><option value="30">نصف ساعة</option><option value="60">ساعة</option><option value="180">3 ساعات</option><option value="1440">يوم كامل</option></select></label></div>
      <h4 class="desktop-notify-section-title">تشغيل وإيقاف كل نوع واختيار صوته</h4><div id="desktop-notification-category-settings" class="desktop-notify-category-list"></div>
      <div class="desktop-notify-custom-sound"><label>إضافة ملف صوتي محلي WAV / MP3 / OGG<input id="dn-custom-file" type="file" accept="audio/wav,audio/mpeg,audio/ogg,.wav,.mp3,.ogg"></label><span id="dn-custom-name">لا يوجد صوت مخصص.</span><button type="button" class="btn btn-secondary btn-xs" id="dn-clear-custom">إزالة الصوت المخصص</button></div>
      <div class="desktop-notify-actions"><button type="button" class="btn btn-secondary" id="dn-test-sound">تجربة الصوت</button><button type="button" class="btn btn-secondary" id="dn-test-toast">تجربة الإشعار</button><button type="button" class="btn btn-secondary" id="dn-reset">استعادة الإعدادات الافتراضية</button></div><div id="desktop-notification-settings-status" role="status" aria-live="polite"></div>
      <small class="text-muted">تُحفظ الإعدادات محليًا في SQLite على هذا الجهاز فقط. لا تحتاج إنترنت ولا تؤثر على الموقع أو PWA.</small></div>`;
    if (anchor?.parentNode===wrapper) wrapper.insertBefore(card,anchor); else wrapper.appendChild(card);
    const rows=card.querySelector('#desktop-notification-category-settings');
    for (const [key, def] of Object.entries(CATEGORIES)) {
      const row=document.createElement('div'); row.className='desktop-notify-category-row'; const label=document.createElement('strong'); label.textContent=def[0];
      const toggleLabel=document.createElement('label'); toggleLabel.className='desktop-notify-toggle'; const toggle=document.createElement('input'); toggle.type='checkbox'; toggle.dataset.catEnabled=key; toggle.checked=prefs.categories[key].enabled; const text=document.createElement('span'); text.textContent='مفعل'; toggleLabel.append(toggle,text);
      const select=document.createElement('select'); select.dataset.catSound=key; select.setAttribute('aria-label',`صوت ${def[0]}`);
      for (const [id,soundDef] of Object.entries(SOUNDS)) { const opt=document.createElement('option'); opt.value=id; opt.textContent=soundDef[0]; select.append(opt); }
      if (prefs.customSoundDataUrl) { const opt=document.createElement('option'); opt.value='custom'; opt.textContent=`مخصص: ${prefs.customSoundName}`; select.append(opt); }
      select.value=prefs.categories[key].sound;
      const preview=document.createElement('button'); preview.type='button'; preview.className='btn btn-secondary btn-xs desktop-notify-preview'; preview.textContent='تجربة'; preview.dataset.testSound=key; preview.setAttribute('aria-label',`تجربة صوت ${def[0]}`);
      row.append(label,toggleLabel,select,preview); rows.append(row);
    }
    card.addEventListener('change', async event => {
      const el=event.target;
      if (el.id==='dn-custom-file') { const file=el.files?.[0]; if(!file)return; if(!/^audio\/(wav|mpeg|ogg)$/.test(file.type)||file.size>1024*1024){alert('اختر WAV أو MP3 أو OGG بحجم لا يتجاوز 1 ميجابايت.');el.value='';return;} const reader=new FileReader(); reader.onload=async()=>{prefs.customSoundDataUrl=String(reader.result||'');prefs.customSoundName=file.name;await save();buildSettingsRefresh();};reader.readAsDataURL(file);return; }
      if (el.dataset.catEnabled) prefs.categories[el.dataset.catEnabled].enabled=el.checked;
      else if (el.dataset.catSound) prefs.categories[el.dataset.catSound].sound=el.value;
      else if(el.id==='dn-enabled')prefs.enabled=el.checked; else if(el.id==='dn-sound-enabled')prefs.soundEnabled=el.checked;
      else if(el.id==='dn-volume'){prefs.volume=Number(el.value)/100;document.getElementById('dn-volume-value').textContent=`${el.value}%`;}
      else if(el.id==='dn-duration')prefs.duration=Number(el.value); else if(el.id==='dn-lead-days')prefs.installmentLeadDays=Number(el.value); else if(el.id==='dn-promise-lead')prefs.promiseLeadMinutes=Number(el.value); else return;
      await save(); if(el.id==='dn-enabled'||el.id==='dn-lead-days'||el.id==='dn-promise-lead'||el.dataset.catEnabled) scheduleScan(400);
    });
    card.addEventListener('click', async event => { const button=event.target.closest('button'); if(!button)return;
      if(button.dataset.testSound){ sound(button.dataset.testSound, true); }
      else if(button.id==='dn-test-sound'){ const cat=Object.keys(CATEGORIES).find(k=>prefs.categories[k].enabled)||'general'; sound(cat, true); }
      else if(button.id==='dn-test-toast') toast('تجربة الإشعار','يمكنك إغلاق الإشعار من علامة ×. تم استخدام إعدادات الصوت الحالية.',{category:'general',kind:'success'});
      else if(button.id==='dn-reset'){prefs=defaults();await save();buildSettingsRefresh();}
      else if(button.id==='dn-clear-custom'){prefs.customSoundDataUrl='';prefs.customSoundName='';for(const [key,def] of Object.entries(CATEGORIES))if(prefs.categories[key].sound==='custom')prefs.categories[key].sound=def[1];await save();buildSettingsRefresh();}
    });
    buildSettingsRefresh();
  }
  function buildSettingsRefresh() {
    const card=document.getElementById('desktop-notification-settings-card'); if(!card)return;
    const set=(id,v)=>{const el=card.querySelector('#'+id);if(el)el.value=String(v);}; const check=(id,v)=>{const el=card.querySelector('#'+id);if(el)el.checked=!!v;};
    check('dn-enabled',prefs.enabled);check('dn-sound-enabled',prefs.soundEnabled);set('dn-volume',Math.round(prefs.volume*100));set('dn-duration',prefs.duration);set('dn-lead-days',prefs.installmentLeadDays);set('dn-promise-lead',prefs.promiseLeadMinutes);
    const vol=card.querySelector('#dn-volume-value');if(vol)vol.textContent=`${Math.round(prefs.volume*100)}%`;const custom=card.querySelector('#dn-custom-name');if(custom)custom.textContent=prefs.customSoundName||'لا يوجد صوت مخصص.';
    card.querySelectorAll('[data-cat-enabled]').forEach(el=>el.checked=prefs.categories[el.dataset.catEnabled].enabled);
    card.querySelectorAll('[data-cat-sound]').forEach(el=>{
      const selected=prefs.categories[el.dataset.catSound].sound; let customOption=el.querySelector('option[value="custom"]');
      if(prefs.customSoundDataUrl&&!customOption){customOption=document.createElement('option');customOption.value='custom';customOption.textContent=`مخصص: ${prefs.customSoundName}`;el.append(customOption);}
      if(!prefs.customSoundDataUrl&&customOption)customOption.remove();
      if(customOption&&prefs.customSoundName)customOption.textContent=`مخصص: ${prefs.customSoundName}`;
      el.value=selected;
    });
  }
  async function openSettings(){await load();buildSettings();buildSettingsRefresh();document.getElementById('desktop-notification-settings-card')?.scrollIntoView?.({behavior:'smooth',block:'start'});}
  async function showNotifications(){
    const loading=toast('تنبيهات الأقساط','جارٍ تجهيز ملخص التنبيهات…',{duration:0,silent:true,category:'general'});
    try { const now=new Date(),today=localDate(now),until=localDate(plusDays(now,7)); const summary=await BakrySQLiteBridge.request('desktop-notification-summary',{today,until},12000); loading.close(); const item=toast('تنبيهات ومتابعة الأقساط',`المتأخر: ${Number(summary?.overdueCount||0).toLocaleString('ar-EG')} قسط\nالمستحق خلال 7 أيام: ${Number(summary?.soonCount||0).toLocaleString('ar-EG')} قسط`,{category:'general',duration:9000}); if(Number(summary?.overdueCount||0)>0&&item.element){const action=document.createElement('div');action.className='bakry-desktop-toast-actions';const btn=document.createElement('button');btn.textContent='فتح الأقساط المتأخرة';btn.addEventListener('click',()=>{item.close();App.switchTab('installments').then(()=>App.Installments.switchSubTab('overdues'));});action.append(btn);item.element.querySelector('.bakry-desktop-toast-body')?.append(action);} }
    catch(e){loading.close();toast('تعذر تحميل التنبيهات',String(e.message||e),{kind:'error',category:'system_error'});}
  }
  function authCheck(){if(document.documentElement.classList.contains('bakry-authenticated'))void start();else stop();}
  window.addEventListener('bakry:auth-ready',authCheck);window.addEventListener('bakry:app-booted',authCheck);
  new MutationObserver(authCheck).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')scheduleScan(400);});
  window.addEventListener('bakry:sqlite-change', event => { const stores=new Set(event?.detail?.stores||[]); if (timer && (['installments','collection_notes','customers','sales'].some(x=>stores.has(x))||stores.has('*'))) scheduleScan(1400); });
  window.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.bakry-desktop-toast').forEach(close);},true);
  window.App=window.App||{};window.App.showDesktopToast=toast;window.App.showNotifications=showNotifications;window.App.openDesktopNotificationSettings=openSettings;
  window.BakryDesktopNotificationCenter=Object.freeze({loadPreferences:load,savePreferences:save,scanReminders:scan,startScheduler:start,stopScheduler:stop,getPreferences:()=>JSON.parse(JSON.stringify(prefs)),showToast:toast});
  buildSettings();void load().then(()=>{buildSettingsRefresh();authCheck();});
})();
