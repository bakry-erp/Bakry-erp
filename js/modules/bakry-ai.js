/* Bakry AI — adaptive local assistant UI for V9.4.17 R6.1. */
(() => {
  'use strict';
  const PREF = 'bakry-ai-settings-v2';
  const MEMORY = 'bakry-ai-memory-v2';
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = value => `${(Number(value)||0).toLocaleString('ar-EG',{maximumFractionDigits:2})} ج.م`;
  let settings = {enabled:false};
  let messages = [];
  let busy = false;
  let panelOpen = false;
  let initialized = false;
  let engineStatus = null;

  async function readPref(key, fallback) {
    try { const raw = await MotoDB.getLocalPreference(key); return raw ? JSON.parse(raw) : fallback; }
    catch (_) { return fallback; }
  }
  async function writePref(key, value) { await MotoDB.saveLocalPreference(key, JSON.stringify(value)); }
  function desktopAvailable() {
    return window.__BAKRY_LOCAL_DESKTOP__ === true && typeof window.BakryDesktopBridge?.getDesktopToken === 'function';
  }
  async function desktopRequest(path, body) {
    if (!desktopAvailable()) throw new Error('خدمة المساعد المحلي غير متاحة في هذا الوضع.');
    const token = await window.BakryDesktopBridge.getDesktopToken();
    const response = await fetch(`/api/local-ai/${path}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
      headers: {'Accept':'application/json','Content-Type':'application/json','X-Bakry-Desktop-Token':token},
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'تعذر تنفيذ الطلب المحلي.');
    return data;
  }
  async function loadDataSummary() {
    await MotoDB.ensureReady();
    const names = ['customers','sales','installments','transactions','units','suppliers','supplier_dues','purchases','collection_notes'];
    const rows = await Promise.all(names.map(async name => [name, await MotoDB.getAll(name)]));
    const data = Object.fromEntries(rows);
    const today = new Date().toISOString().slice(0,10);
    const overdue = (data.installments || []).filter(row => {
      const paid = Math.max(0, Number(row.paidAmount ?? (row.status === 'paid' ? row.amount : 0)) || 0);
      return String(row.dueDate || '').slice(0,10) < today && paid + 0.009 < Math.max(0, Number(row.amount) || 0);
    });
    const debt = (data.sales || []).reduce((sum,row) => sum + Math.max(0, Number(row.remainingAmount) || 0), 0);
    const salesTotal = (data.sales || []).reduce((sum,row) => sum + Math.max(0, Number(row.salePrice) || 0), 0);
    const inventoryAvailable = (data.units || []).filter(row => ['متاح','available','in_stock'].includes(String(row.status || '').toLowerCase())).length;
    const cashIn = (data.transactions || []).filter(row => String(row.type || row.transactionType || '') === 'قبض').reduce((sum,row) => sum + Math.max(0, Number(row.amount) || 0), 0);
    const cashOut = (data.transactions || []).filter(row => String(row.type || row.transactionType || '') === 'صرف').reduce((sum,row) => sum + Math.max(0, Number(row.amount) || 0), 0);
    const supplierSales = (data.collection_notes || []).filter(row => row.noteType === 'supplier-sale');
    const supplierSalesTotal = supplierSales.reduce((sum,row) => sum + Math.max(0, Number(row.totalAmount) || 0), 0);
    const supplierSalesReceivable = supplierSales.reduce((sum,row) => sum + Math.max(0, Number(row.remainingAmount) || 0), 0);
    return {
      generatedAt: new Date().toISOString(),
      counts: {customers:(data.customers||[]).length,sales:(data.sales||[]).length,installments:(data.installments||[]).length,suppliers:(data.suppliers||[]).length,units:(data.units||[]).length},
      salesTotal, debt, overdueCount: overdue.length,
      overdueAmount: overdue.reduce((sum,row) => sum + Math.max(0, (Number(row.amount)||0) - (Number(row.paidAmount)||0)), 0),
      inventoryAvailable, cashIn, cashOut,
      supplierSalesCount: supplierSales.length, supplierSalesTotal, supplierSalesReceivable,
      readOnly: true
    };
  }
  function localAnswer(question, summary) {
    const q = String(question || '').toLocaleLowerCase('ar-EG');
    if (/^(اهلا|أهلا|السلام عليكم|صباح الخير|مساء الخير|عامل ايه|إزيك|ازيك|شكرا|شكرًا|تمام)[؟!. ]*$/.test(q)) return 'أهلًا بيك يا صديقي ❤️ أنا معاك. تحب نتكلم في إيه؟';
    if (/متأخر|تأخير|متأخرات|قسط|أقساط/.test(q)) return `عدد الأقساط المتأخرة حاليًا ${summary.overdueCount.toLocaleString('ar-EG')} قسط، وإجمالي المتبقي عليها ${money(summary.overdueAmount)}. تحب أساعدك تراجعها؟`;
    if (/مديون|متبقي|ديون|رصيد العملاء|مستحقات العملاء/.test(q)) return `إجمالي المبالغ المتبقية على عقود البيع المسجلة ${money(summary.debt)}. وده رصيد العقود، مش رصيد الخزينة. تحب نفصّله؟`;
    if (/مبيعات|بيع|إجمالي البيع/.test(q)) return `إجمالي قيم فواتير البيع المسجلة ${money(summary.salesTotal)} من خلال ${summary.counts.sales.toLocaleString('ar-EG')} عملية بيع.`;
    if (/خزين|نقد|قبض|صرف/.test(q)) return `إجمالي المقبوضات المسجلة ${money(summary.cashIn)}، وإجمالي المصروفات النقدية ${money(summary.cashOut)}. دي حركة القبض والصرف وليست رصيد الخزينة الختامي.`;
    if (/مخزون|متاح|قطع|وحدات/.test(q)) return `المتاح حاليًا في المخزون ${summary.inventoryAvailable.toLocaleString('ar-EG')} قطعة.`;
    if (/مورد/.test(q) && /بيع|مبيعات|مديون|متبقي|حساب/.test(q)) return `عمليات البيع للموردين ${summary.supplierSalesCount.toLocaleString('ar-EG')} عملية، بإجمالي ${money(summary.supplierSalesTotal)}، والمتبقي المستحق للمعرض ${money(summary.supplierSalesReceivable)}. ولا يتم خصمها تلقائيًا من مستحقات الشراء.`;
    if (/عميل|عملاء/.test(q)) return `عندك ${summary.counts.customers.toLocaleString('ar-EG')} سجل عميل و${summary.counts.sales.toLocaleString('ar-EG')} عملية بيع مسجلة.`;
    return `أنا معاك ❤️ أقدر أراجع لك أرقام المعرض المتاحة، وأساعدك في الأسئلة العامة لما يكون محرك المحادثة الذكي متاحًا على جهازك. تحب نبدأ بإيه؟`;
  }
  function renderMessages() {
    const host = $('bakry-ai-messages');
    if (!host) return;
    host.innerHTML = messages.map(item => `<article class="bakry-ai-message ${item.role === 'user' ? 'is-user' : 'is-assistant'}"><small>${item.role === 'user' ? 'أنت' : 'Bakry AI'}</small><p>${escapeHtml(item.text).replace(/\n/g,'<br>')}</p></article>`).join('') || '<div class="bakry-ai-empty">أهلًا بيك في Bakry AI ❤️ اسألني أو افتح أي موضوع تحب نتكلم فيه.</div>';
    host.scrollTop = host.scrollHeight;
  }
  function setOpen(open) {
    panelOpen = Boolean(open);
    const panel = $('bakry-ai-panel'), button = $('bakry-ai-fab');
    panel?.classList.toggle('is-open', panelOpen);
    panel?.setAttribute('aria-hidden', panelOpen ? 'false' : 'true');
    button?.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
    if (panelOpen) setTimeout(() => $('bakry-ai-input')?.focus(), 120);
  }
  async function refreshEngineStatus() {
    if (!desktopAvailable()) { engineStatus = null; updateEngineStatus(); return; }
    try { engineStatus = await desktopRequest('status'); }
    catch (_) { engineStatus = null; }
    updateEngineStatus();
  }
  function updateEngineStatus() {
    const node = $('bakry-ai-model-status');
    const chatStatus = $('bakry-ai-status');
    if (node) {
      if (!desktopAvailable()) node.textContent = 'المحادثة الكاملة متاحة في نسخة سطح المكتب عند توفر الحزمة المحلية المتوافقة.';
      else if (engineStatus?.ready) node.textContent = `تم اختيار الوضع ${engineStatus.selectedModelTier || 'المناسب'} تلقائيًا. المساعد جاهز للعمل دون إنترنت.`;
      else if (engineStatus?.device?.recommendedTier === 'rules-only') node.textContent = 'إمكانيات هذا الجهاز محدودة؛ ستظل وظائف المعرض الأساسية تعمل دون تحميل نموذج لغوي.';
      else node.textContent = 'لم يتم العثور على حزمة تشغيل ونموذج متوافقين داخل ملفات البرنامج حتى الآن.';
    }
    if (chatStatus) chatStatus.textContent = engineStatus?.ready ? 'المحادثة المحلية جاهزة' : 'المساعد المحلي يعمل بالوظائف المتاحة على هذا الجهاز';
  }
  function renderAssistant() {
    let button = $('bakry-ai-fab');
    if (!button) {
      button = document.createElement('button'); button.id = 'bakry-ai-fab'; button.type = 'button'; button.className = 'bakry-ai-fab';
      button.setAttribute('aria-label','فتح مساعد Bakry AI'); button.setAttribute('aria-expanded','false');
      button.innerHTML = '<span class="bakry-ai-fab-mark"><i class="fa-solid fa-robot"></i></span><span>AI</span>';
      button.addEventListener('click', () => setOpen(!panelOpen)); document.body.appendChild(button);
    }
    let panel = $('bakry-ai-panel');
    if (!panel) {
      panel = document.createElement('section'); panel.id = 'bakry-ai-panel'; panel.className = 'bakry-ai-panel'; panel.setAttribute('aria-hidden','true'); panel.setAttribute('dir','rtl');
      panel.innerHTML = `<header class="bakry-ai-header"><div><span class="bakry-ai-header-icon"><i class="fa-solid fa-robot"></i></span><div><strong>Bakry AI</strong><small>مساعدك الشخصي · يعمل محليًا</small></div></div><button type="button" id="bakry-ai-close" aria-label="إغلاق">×</button></header><div id="bakry-ai-messages" class="bakry-ai-messages" aria-live="polite"></div><div id="bakry-ai-status" class="bakry-ai-status">المساعد المحلي جاهز</div><form id="bakry-ai-form" class="bakry-ai-form"><textarea id="bakry-ai-input" rows="2" maxlength="4000" placeholder="قولّي اللي في بالك…" required></textarea><button id="bakry-ai-send" type="submit" aria-label="إرسال"><i class="fa-solid fa-paper-plane"></i></button></form><footer class="bakry-ai-footer">محادثة محلية · لا يتم تعديل بيانات المعرض تلقائيًا</footer>`;
      document.body.appendChild(panel);
      $('bakry-ai-close').addEventListener('click', () => setOpen(false));
      $('bakry-ai-form').addEventListener('submit', sendMessage);
    }
    button.hidden = !settings.enabled;
    button.setAttribute('aria-hidden', settings.enabled ? 'false' : 'true');
    if (!settings.enabled) setOpen(false);
    renderMessages();
    updateEngineStatus();
  }
  async function sendMessage(event) {
    event?.preventDefault?.();
    const input = $('bakry-ai-input');
    const question = String(input?.value || '').trim();
    if (!question || busy) return false;
    busy = true; input.value = ''; 
    const history = messages.slice(-12).map(item => ({role:item.role,content:item.text}));
    messages.push({role:'user',text:question,at:new Date().toISOString()}); renderMessages();
    const send = $('bakry-ai-send'); if (send) send.disabled = true;
    const status = $('bakry-ai-status'); if (status) status.textContent = 'بفكر في سؤالك…';
    try {
      const summary = await loadDataSummary();
      let answer = localAnswer(question, summary);
      if (desktopAvailable()) {
        try {
          const result = await desktopRequest('chat',{prompt:question,dataContext:summary,history});
          if (result.available && result.answer) answer = result.answer;
          else if (status) status.textContent = 'وضع المساعدة الخفيف متاح على هذا الجهاز.';
        } catch (_) { if (status) status.textContent = 'حصلت مشكلة مؤقتة؛ جرّب سؤالًا أقصر.'; }
      }
      messages.push({role:'assistant',text:answer,at:new Date().toISOString()});
      messages = messages.slice(-100);
      await writePref(MEMORY,messages);
      if (desktopAvailable()) {
        try { await desktopRequest('memory/index',{messages:messages.slice(-20)}); } catch (_) { /* local preference remains the primary memory */ }
      }
    } catch (_) {
      messages.push({role:'assistant',text:'حصلت مشكلة مؤقتة أثناء تجهيز الرد. جرّب مرة تانية، وبيانات المعرض لم يتم تعديلها.',at:new Date().toISOString()});
    } finally {
      busy = false; if (send) send.disabled = false; renderMessages();
      if (status && status.textContent === 'بفكر في سؤالك…') status.textContent = engineStatus?.ready ? 'جاهز للمحادثة المحلية' : 'المساعدة المحلية الأساسية متاحة';
      input?.focus();
    }
    return false;
  }
  async function searchMemory(query) {
    const q=String(query||'').trim().toLocaleLowerCase('ar-EG');
    const host=$('bakry-ai-memory-results');if(!host)return;
    host.textContent='جارٍ البحث…';
    let matches=[];
    if (q && desktopAvailable()) {
      try { const result=await desktopRequest(`memory/search?q=${encodeURIComponent(q)}`); if(result.available) matches=result.results||[]; } catch (_) {}
    }
    if (!matches.length) matches=q?messages.filter(item=>String(item.text||'').toLocaleLowerCase('ar-EG').includes(q)).slice(-30).reverse():messages.slice(-10).reverse();
    host.innerHTML=matches.map(item=>`<article><small>${item.role==='user'?'سؤال':'إجابة'} · ${escapeHtml(item.at||'')}</small><p>${escapeHtml(item.text||'')}</p></article>`).join('')||'<small>لا توجد محادثات مطابقة.</small>';
  }
  async function saveSettings() {
    const enabled = Boolean($('bakry-ai-enabled')?.checked);
    settings = {...settings,enabled};
    await writePref(PREF,settings);
    renderAssistant();
    const state = $('bakry-ai-settings-status'); if (state) state.textContent = enabled ? 'تم تفعيل مساعد Bakry AI.' : 'تم إيقاف المساعد وإخفاء الزر.';
  }
  function addSettingsCard() {
    const host = $('settings-admin-wrapper');
    if (!host || $('bakry-ai-settings-card')) return;
    const card = document.createElement('section'); card.id = 'bakry-ai-settings-card'; card.className = 'card glass-card mb-4 bakry-ai-settings-card';
    card.innerHTML = `<div class="card-header"><h3><i class="fa-solid fa-robot"></i> مساعد Bakry AI المحلي</h3></div><div class="card-body"><label class="bakry-ai-setting-toggle"><input id="bakry-ai-enabled" type="checkbox"><span><strong>تشغيل المساعد الذكي</strong><small>يظهر زر المساعد يسار الشاشة عند التفعيل ويختفي عند الإيقاف.</small></span></label><p class="bakry-ai-settings-note">يحدد المساعد تلقائيًا أنسب وضع تشغيل حسب إمكانيات الجهاز. لا يحتاج اتصالًا بالإنترنت أثناء الاستخدام، ولا يغيّر بيانات المعرض تلقائيًا.</p><div class="bakry-ai-auto-model"><div><strong>اختيار النموذج تلقائيًا</strong><small id="bakry-ai-model-status">جارٍ فحص إمكانيات الجهاز…</small></div><button type="button" class="btn btn-secondary" id="bakry-ai-auto-select">فحص واختيار تلقائي</button></div><div class="bakry-ai-memory-search"><label>البحث في محادثاتك<input id="bakry-ai-memory-query" type="search" placeholder="ابحث في المحادثات السابقة"></label><button type="button" class="btn btn-secondary btn-sm" id="bakry-ai-memory-search-btn">بحث</button><div id="bakry-ai-memory-results"></div></div><div class="bakry-ai-settings-actions"><button type="button" class="btn btn-primary" id="bakry-ai-save-settings">حفظ الإعدادات</button><button type="button" class="btn btn-secondary" id="bakry-ai-clear-memory">مسح ذاكرة المحادثات</button></div><p id="bakry-ai-settings-status" role="status" aria-live="polite"></p></div>`;
    host.appendChild(card);
    $('bakry-ai-save-settings').addEventListener('click',saveSettings);
    $('bakry-ai-memory-search-btn').addEventListener('click',()=>searchMemory($('bakry-ai-memory-query').value));
    $('bakry-ai-clear-memory').addEventListener('click',async()=>{messages=[];await MotoDB.deleteLocalPreference(MEMORY);if(desktopAvailable()){try{await desktopRequest('memory/clear',{});}catch(_){}}renderMessages();$('bakry-ai-settings-status').textContent='تم مسح ذاكرة المحادثات المحلية.';});
    $('bakry-ai-auto-select').addEventListener('click',async()=>{
      const info=$('bakry-ai-model-status'); info.textContent='جارٍ فحص الجهاز والملفات المحلية…';
      try { const result=await desktopRequest('auto-configure',{}); engineStatus=result; updateEngineStatus(); if(info)info.textContent=result.ready?`تم اختيار الوضع ${result.selectedModelTier||'المناسب'} تلقائيًا.`:'لم تتوفر حزمة محلية متوافقة بعد. سيظل البرنامج يعمل بالوظائف الخفيفة.'; }
      catch (_) { if(info)info.textContent='تعذر فحص المحرك المحلي في الوقت الحالي.'; }
    });
  }
  async function init() {
    if (initialized) return; initialized = true;
    try { settings = {...settings,...await readPref(PREF,{enabled:false})}; messages = await readPref(MEMORY,[]); if (!Array.isArray(messages)) messages=[]; }
    catch (_) { settings={enabled:false};messages=[]; }
    addSettingsCard();
    const toggle=$('bakry-ai-enabled'); if(toggle) toggle.checked=Boolean(settings.enabled);
    renderAssistant();
    await refreshEngineStatus();
    searchMemory('');
  }
  window.BakryAI = Object.freeze({open:()=>setOpen(true),close:()=>setOpen(false),isEnabled:()=>Boolean(settings.enabled),refresh:renderAssistant,refreshEngineStatus});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})();
