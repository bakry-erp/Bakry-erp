/* Bakry AI — modular, local-only assistant for V9.4.17 R6.1 / HF31. */
(() => {
  'use strict';
  const PREF = 'bakry-ai-settings-v1';
  const MEMORY = 'bakry-ai-memory-v1';
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = value => `${(Number(value)||0).toLocaleString('ar-EG',{maximumFractionDigits:2})} ج.م`;
  let settings = {enabled:false};
  let messages = [];
  let busy = false;
  let panelOpen = false;
  let initialized = false;

  async function readPref(key, fallback) {
    try { const raw = await MotoDB.getLocalPreference(key); return raw ? JSON.parse(raw) : fallback; }
    catch (_) { return fallback; }
  }
  async function writePref(key, value) {
    await MotoDB.saveLocalPreference(key, JSON.stringify(value));
  }
  function desktopAvailable() {
    return window.__BAKRY_LOCAL_DESKTOP__ === true && typeof window.BakryDesktopBridge?.getDesktopToken === 'function';
  }
  async function desktopRequest(path, body) {
    if (!desktopAvailable()) throw new Error('محرك النماذج غير متاح في هذا الوضع. يمكنك استخدام التحليلات المحلية المدمجة.');
    const token = await window.BakryDesktopBridge.getDesktopToken();
    const response = await fetch(`/api/local-ai/${path}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
      headers: {'Accept':'application/json','Content-Type':'application/json','X-Bakry-Desktop-Token':token},
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || data.detail || `تعذر تنفيذ طلب محلي (${response.status}).`);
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
      counts: Object.fromEntries(names.map(name => [name, (data[name] || []).length])),
      salesTotal, debt, overdueCount: overdue.length,
      overdueAmount: overdue.reduce((sum,row) => sum + Math.max(0, (Number(row.amount)||0) - (Number(row.paidAmount)||0)), 0),
      inventoryAvailable, cashIn, cashOut,
      supplierSalesCount: supplierSales.length, supplierSalesTotal, supplierSalesReceivable,
      sources: ['customers','sales','installments','transactions','units','suppliers','supplier_dues','purchases','collection_notes'],
      note: 'ملخص قراءة فقط محسوب من SQLite المحلي. لا يتم تعديل السجلات.'
    };
  }
  function localAnswer(question, summary) {
    const q = String(question || '').toLocaleLowerCase('ar-EG');
    if (/متأخر|تأخير|متأخرات|قسط|أقساط/.test(q)) return `عدد الأقساط المتأخرة حاليًا: ${summary.overdueCount.toLocaleString('ar-EG')}، وقيمتها المتبقية التقريبية ${money(summary.overdueAmount)}.\nالمصدر: installments — تمت المقارنة بتاريخ الاستحقاق مع المسدد المسجل.`;
    if (/مديون|متبقي|ديون|رصيد العملاء|مستحقات العملاء/.test(q)) return `إجمالي المتبقي المسجل على عقود البيع: ${money(summary.debt)}.\nالمصدر: sales.remainingAmount. هذا إجمالي أرصدة العقود وليس صافي حسابات الخزينة.`;
    if (/مبيعات|بيع|إجمالي البيع/.test(q)) return `إجمالي قيم فواتير البيع المسجلة: ${money(summary.salesTotal)} عبر ${summary.counts.sales.toLocaleString('ar-EG')} فاتورة/سجل بيع.\nالمصدر: sales.salePrice.`;
    if (/خزين|نقد|قبض|صرف/.test(q)) return `حركات القبض المسجلة: ${money(summary.cashIn)}، وحركات الصرف المسجلة: ${money(summary.cashOut)}.\nالمصدر: transactions.type وtransactions.amount. هذه مجاميع الحركات وليست رصيد خزينة افتتاحي/ختامي.`;
    if (/مخزون|متاح|قطع|وحدات/.test(q)) return `الوحدات التي تحمل حالة «متاح» حاليًا: ${summary.inventoryAvailable.toLocaleString('ar-EG')}.\nالمصدر: units.status. لم أحتسب الحالات الأخرى كمخزون متاح.`;
    if (/مورد/.test(q) && /بيع|مبيعات|مديون|متبقي|حساب/.test(q)) return `عمليات البيع للموردين: ${summary.supplierSalesCount.toLocaleString('ar-EG')} عملية، إجمالي قيمتها ${money(summary.supplierSalesTotal)}، والمتبقي المستحق للمعرض ${money(summary.supplierSalesReceivable)}.\nالمصدر: collection_notes حيث noteType = supplier-sale. لا تشمل هذه القيمة مقاصة مع مستحقات شراء المورد.`;
    if (/عميل|عملاء/.test(q)) return `عدد سجلات العملاء: ${summary.counts.customers.toLocaleString('ar-EG')}، وإجمالي سجلات البيع: ${summary.counts.sales.toLocaleString('ar-EG')}.\nالمصدر: customers وsales.`;
    return `أستطيع حاليًا استخراج ملخصات موثقة من SQLite المحلي.\nالعملاء: ${summary.counts.customers} · المبيعات: ${summary.counts.sales} · الأقساط: ${summary.counts.installments} · الموردون: ${summary.counts.suppliers} · الوحدات المتاحة: ${summary.inventoryAvailable}.\nجرّب السؤال عن الأقساط المتأخرة أو المديونية أو المبيعات أو حركة الخزينة أو المخزون.\nالمصادر: ${summary.sources.join('، ')}.`;
  }
  function renderMessages() {
    const host = $('bakry-ai-messages');
    if (!host) return;
    host.innerHTML = messages.map(item => `<article class="bakry-ai-message ${item.role === 'user' ? 'is-user' : 'is-assistant'}"><small>${item.role === 'user' ? 'أنت' : 'Bakry AI'}</small><p>${escapeHtml(item.text).replace(/\n/g,'<br>')}</p></article>`).join('') || '<div class="bakry-ai-empty">أهلاً بك في Bakry AI. اسأل عن العملاء أو الأقساط أو المبيعات أو الخزينة أو المخزون.</div>';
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
      panel.innerHTML = `<header class="bakry-ai-header"><div><span class="bakry-ai-header-icon"><i class="fa-solid fa-robot"></i></span><div><strong>Bakry AI</strong><small>مساعد محلي لمعرض البكري · Offline</small></div></div><button type="button" id="bakry-ai-close" aria-label="إغلاق">×</button></header><div id="bakry-ai-messages" class="bakry-ai-messages" aria-live="polite"></div><div id="bakry-ai-status" class="bakry-ai-status">تحليلات محلية للقراءة فقط</div><form id="bakry-ai-form" class="bakry-ai-form"><textarea id="bakry-ai-input" rows="2" maxlength="4000" placeholder="اسأل عن بيانات المعرض…" required></textarea><button id="bakry-ai-send" type="submit" aria-label="إرسال"><i class="fa-solid fa-paper-plane"></i></button></form><footer class="bakry-ai-footer">القراءة من SQLite فقط · لا تُجرى تغييرات مالية تلقائيًا</footer>`;
      document.body.appendChild(panel);
      $('bakry-ai-close').addEventListener('click', () => setOpen(false));
      $('bakry-ai-form').addEventListener('submit', sendMessage);
    }
    button.hidden = !settings.enabled;
    button.setAttribute('aria-hidden', settings.enabled ? 'false' : 'true');
    if (!settings.enabled) setOpen(false);
    renderMessages();
  }
  async function sendMessage(event) {
    event?.preventDefault?.();
    const input = $('bakry-ai-input');
    const question = String(input?.value || '').trim();
    if (!question || busy) return false;
    busy = true; input.value = ''; messages.push({role:'user',text:question,at:new Date().toISOString()}); renderMessages();
    const send = $('bakry-ai-send'); if (send) send.disabled = true;
    const status = $('bakry-ai-status'); if (status) status.textContent = 'جارٍ قراءة المؤشرات المحلية…';
    try {
      const summary = await loadDataSummary();
      let answer = localAnswer(question, summary);
      if (desktopAvailable()) {
        try {
          const result = await desktopRequest('chat',{prompt:question,dataContext:summary});
          if (result.available && result.answer) answer = `${result.answer}\n\nالمصادر المحملة: ${summary.sources.join('، ')}.`;
          else if (status) status.textContent = 'النموذج غير مضبوط؛ تم استخدام التحليل المحلي المدمج.';
        } catch (error) { if (status) status.textContent = `التحليل المحلي متاح؛ تعذر تشغيل النموذج: ${error.message}`; }
      }
      messages.push({role:'assistant',text:answer,at:new Date().toISOString()});
      messages = messages.slice(-100);
      await writePref(MEMORY,messages);
    } catch (error) {
      messages.push({role:'assistant',text:`تعذر قراءة بيانات SQLite المحلية: ${error.message}. لم يتم إجراء أي تعديل على البيانات.`,at:new Date().toISOString()});
    } finally {
      busy = false; if (send) send.disabled = false; renderMessages();
      if (status && status.textContent === 'جارٍ قراءة المؤشرات المحلية…') status.textContent = 'تم التحليل محليًا · بيانات للقراءة فقط';
      input?.focus();
    }
    return false;
  }
  function searchMemory(query) {
    const q=String(query||'').trim().toLocaleLowerCase('ar-EG');
    const host=$('bakry-ai-memory-results');if(!host)return;
    const matches=q?messages.filter(item=>String(item.text||'').toLocaleLowerCase('ar-EG').includes(q)).slice(-30).reverse():messages.slice(-10).reverse();
    host.innerHTML=matches.map(item=>`<article><small>${item.role==='user'?'سؤال':'إجابة'} · ${escapeHtml(item.at||'')}</small><p>${escapeHtml(item.text||'')}</p></article>`).join('')||'<small>لا توجد نتائج مطابقة في ذاكرة المحادثات المحلية.</small>';
  }
  async function saveSettings() {
    const enabled = Boolean($('bakry-ai-enabled')?.checked);
    settings = {...settings,enabled};
    await writePref(PREF,settings);
    renderAssistant();
    const state = $('bakry-ai-settings-status'); if (state) state.textContent = enabled ? 'تم تفعيل زر Bakry AI.' : 'تم إيقاف المساعد وإخفاء الزر.';
  }
  function addSettingsCard() {
    const host = $('settings-admin-wrapper');
    if (!host || $('bakry-ai-settings-card')) return;
    const card = document.createElement('section'); card.id = 'bakry-ai-settings-card'; card.className = 'card glass-card mb-4 bakry-ai-settings-card';
    card.innerHTML = `<div class="card-header"><h3><i class="fa-solid fa-robot"></i> مساعد Bakry AI المحلي</h3></div><div class="card-body"><label class="bakry-ai-setting-toggle"><input id="bakry-ai-enabled" type="checkbox"><span><strong>تشغيل المساعد الذكي</strong><small>عند التفعيل يظهر زر عائم يسار الشاشة بجوار مساحة العمل. عند الإيقاف يختفي تمامًا.</small></span></label><p class="bakry-ai-settings-note">يعمل التحليل الأساسي من قاعدة SQLite المحلية دون إنترنت أو مفاتيح API، ولا يكتب أو يحذف قيودًا مالية. يمكن ربط llama.cpp وملف GGUF محلي موجود مسبقًا في إصدار Windows Desktop. لا يتم تنزيل النماذج تلقائيًا.</p><details class="bakry-ai-model-settings"><summary>إعداد محرك النموذج المحلي (اختياري)</summary><div class="form-grid"><label>مسار مشغل llama.cpp<input id="bakry-ai-runner" type="text" placeholder="مسار llama-cli.exe أو الملف التنفيذي المتوافق"></label><label>مسار ملف GGUF<input id="bakry-ai-model" type="text" placeholder="مسار النموذج المحلي .gguf"></label><label>حجم السياق<input id="bakry-ai-context" type="number" min="1024" max="8192" value="4096"></label><label>عدد الخيوط<input id="bakry-ai-threads" type="number" min="0" max="64" value="0"></label></div><button type="button" class="btn btn-secondary" id="bakry-ai-configure">حفظ إعداد النموذج</button><small id="bakry-ai-model-status">إعداد النموذج متاح على نسخة Windows Desktop فقط.</small></details><div class="bakry-ai-memory-search"><label>البحث في ذاكرة المحادثات<input id="bakry-ai-memory-query" type="search" placeholder="ابحث في محادثاتك المحلية"></label><button type="button" class="btn btn-secondary btn-sm" id="bakry-ai-memory-search-btn">بحث</button><div id="bakry-ai-memory-results"></div></div><div class="bakry-ai-settings-actions"><button type="button" class="btn btn-primary" id="bakry-ai-save-settings">حفظ إعداد المساعد</button><button type="button" class="btn btn-secondary" id="bakry-ai-clear-memory">مسح ذاكرة المحادثات</button></div><p id="bakry-ai-settings-status" role="status" aria-live="polite"></p><small>التعرف على الصوت وتحويل النص إلى صوت: مرحلة لاحقة بعد اعتماد محركات وأصوات متوافقة وترخيصها للنسخة التجارية.</small></div>`;
    host.appendChild(card);
    $('bakry-ai-save-settings').addEventListener('click',saveSettings);
    $('bakry-ai-memory-search-btn').addEventListener('click',()=>searchMemory($('bakry-ai-memory-query').value));
    $('bakry-ai-clear-memory').addEventListener('click',async()=>{messages=[];await MotoDB.deleteLocalPreference(MEMORY);renderMessages();$('bakry-ai-settings-status').textContent='تم مسح ذاكرة المحادثات المحلية.';});
    $('bakry-ai-configure').addEventListener('click',async()=>{
      const info=$('bakry-ai-model-status');
      try {
        if (!desktopAvailable()) throw new Error('إعداد النموذج المحلي متاح داخل نسخة Windows Desktop فقط.');
        const result=await desktopRequest('config',{runner:$('bakry-ai-runner').value,model:$('bakry-ai-model').value,contextSize:Number($('bakry-ai-context').value)||4096,threads:Number($('bakry-ai-threads').value)||0});
        info.textContent=result.configured?`تم إعداد النموذج: ${result.modelName}`:'لم يكتمل إعداد النموذج.';
      } catch(error) { info.textContent=error.message; }
    });
  }
  async function init() {
    if (initialized) return; initialized = true;
    try { settings = {...settings,...await readPref(PREF,{enabled:false})}; messages = await readPref(MEMORY,[]); if (!Array.isArray(messages)) messages=[]; }
    catch (_) { settings={enabled:false};messages=[]; }
    addSettingsCard();
    const toggle=$('bakry-ai-enabled'); if(toggle) toggle.checked=Boolean(settings.enabled);
    renderAssistant();
    searchMemory('');
  }
  window.BakryAI = Object.freeze({open:()=>setOpen(true),close:()=>setOpen(false),isEnabled:()=>Boolean(settings.enabled),refresh:renderAssistant});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})();
