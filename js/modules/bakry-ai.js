/* Bakry AI — adaptive local assistant UI for V9.4.17 R6.1. */
(() => {
  'use strict';
  const PREF = 'bakry-ai-settings-v2';
  const MEMORY = 'bakry-ai-memory-v2';
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function sanitizeChatText(value) {
    let text = String(value ?? '');
    // Hide source/debug lines even in messages restored from older sessions.
    text = text.split(/\r?\n/).filter(line => !/^\s*(?:المصدر|المصادر|source\s*:|references?\s*:)/i.test(line)).join('\n');
    text = text.replace(/\b(?:customers|sales|installments|transactions|units|suppliers|supplier_dues|purchases|purchase_items|collection_notes|audit_logs)\b/gi, '');
    text = text.replace(/(?:[A-Za-z]:\\[^\s]+|\/[^\s]+\.(?:sqlite|db|json|gguf))/gi, '');
    text = text.replace(/\s{2,}/g, ' ').replace(/\n{3,}/g, '\n\n');
    return text.trim();
  }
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
  async function readLocalStore(name) {
    await MotoDB.ensureReady();
    try {
      // Reuse page snapshots so repeated AI questions do not keep re-reading tables.
      const cached = await App.PageData?.get?.(name);
      if (Array.isArray(cached)) return cached;
    } catch (_) { /* fall back to authoritative local SQLite data */ }
    return MotoDB.getAll(name);
  }
  async function loadDataSummary() {
    await MotoDB.ensureReady();
    const names = ['customers','sales','installments','transactions','units','suppliers','supplier_dues','purchases','collection_notes'];
    const rows = await Promise.all(names.map(async name => [name, await readLocalStore(name)]));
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
  function normalizeCustomerLookup(value) {
    return String(value ?? '').normalize('NFKC').toLocaleLowerCase('ar-EG')
      .replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي')
      .replace(/[\s\-_/]+/g, '');
  }
  function decryptCustomerValue(value) {
    try { return window.App?.Security?.decrypt?.(value) || value || ''; } catch (_) { return value || ''; }
  }
  async function queryLocalCustomerAnswer(question) {
    const rawQuestion = String(question || '');
    if (!/(?:عميل|العميل|بيانات|تفاصيل|ملف العميل|ضامن|الضامنين)/i.test(rawQuestion)) return null;
    await MotoDB.ensureReady();
    const [customers,sales,installments,transactions,units,products] = await Promise.all([
      readLocalStore('customers'), readLocalStore('sales'), readLocalStore('installments'),
      readLocalStore('transactions'), readLocalStore('units'), readLocalStore('products')
    ]);
    const q = normalizeCustomerLookup(rawQuestion);
    const candidates = [];
    for (const customer of customers || []) {
      const fields = [customer.name, customer.code, customer.phone, decryptCustomerValue(customer.phone), customer.nid, decryptCustomerValue(customer.nid)]
        .map(normalizeCustomerLookup).filter(value => value.length >= 3 && q.includes(value));
      const score = fields.reduce((max,value)=>Math.max(max,value.length),0);
      if (score) candidates.push({customer,score});
    }
    candidates.sort((a,b)=>b.score-a.score);
    if (!candidates.length) {
      if (/(?:بيانات|تفاصيل|ملف العميل|ضامن|الضامنين)/.test(rawQuestion)) return 'اكتب اسم العميل أو كود العميل أو رقم هاتفه حتى أعرض ملفه الكامل من قاعدة البيانات المحلية.';
      return null;
    }
    const best = candidates.filter(item=>item.score===candidates[0].score);
    if (best.length > 1) {
      return 'وجدت أكثر من عميل مطابق. حدّد العميل بكود العميل أو رقم الهاتف:\n' +
        best.slice(0,6).map(item=>'• '+(item.customer.name||'بدون اسم')+' — '+(item.customer.code||'بدون كود')+' — '+(decryptCustomerValue(item.customer.phone)||'بدون هاتف')).join('\n');
    }
    const customer = candidates[0].customer;
    const customerId = Number(customer.id);
    const customerSales = (sales||[]).filter(sale=>Number(sale.customerId ?? sale.customer_id)===customerId);
    const saleIds = new Set(customerSales.map(sale=>Number(sale.id)));
    const customerInstallments = (installments||[]).filter(row=>saleIds.has(Number(row.saleId ?? row.sale_id)));
    const installmentIds = new Set(customerInstallments.map(row=>Number(row.id)));
    const customerTransactions = (transactions||[]).filter(row=>saleIds.has(Number(row.saleId??row.sale_id)) || installmentIds.has(Number(row.installmentId??row.installment_id)));
    const unitMap = new Map((units||[]).map(row=>[Number(row.id),row]));
    const productMap = new Map((products||[]).map(row=>[Number(row.id),row]));
    const adminView = String(window.currentRole||window.App?.currentRole||'viewer').toLowerCase()==='admin';
    const reveal = value => adminView ? (decryptCustomerValue(value)||'—') : (value?'محجوب حسب صلاحية المستخدم':'—');
    const lines = [
      'ملف العميل: '+(customer.name||'بدون اسم'),
      'كود العميل: '+(customer.code||'—')+' | الهاتف: '+(decryptCustomerValue(customer.phone)||'—'),
      'الرقم القومي: '+reveal(customer.nid)+' | العنوان: '+(customer.address||'—'),
      'عدد عقود البيع: '+customerSales.length+' | عقود التقسيط: '+customerSales.filter(s=>s.type==='installment').length
    ];
    const extraFields = [['المهنة',customer.job||customer.occupation],['جهة العمل',customer.workplace||customer.workAddress],['هاتف إضافي',customer.phone2||customer.alternativePhone],['ملاحظات',customer.notes]];
    for (const [label,value] of extraFields) if (value) lines.push(label+': '+value);
    const totalDebt = customerSales.reduce((sum,sale)=>sum+Math.max(0,Number(sale.remainingAmount)||0),0);
    lines.push('إجمالي المتبقي على العقود: '+money(totalDebt));
    for (const sale of customerSales) {
      const schedule = customerInstallments.filter(row=>Number(row.saleId ?? row.sale_id)===Number(sale.id))
        .sort((a,b)=>Number(a.installmentNumber)-Number(b.installmentNumber));
      const unit=unitMap.get(Number(sale.unitId)), product=unit?productMap.get(Number(unit.productId)):null;
      lines.push('', 'العقد / الفاتورة '+(sale.invoiceNo||sale.id)+': '+(sale.type==='installment'?'تقسيط':'بيع نقدي'));
      lines.push('التاريخ: '+(sale.saleDate||'—')+' | المنتج: '+([product?.brand||product?.name,product?.model||unit?.model].filter(Boolean).join(' ')||'—'));
      lines.push('القيمة: '+money(sale.salePrice??sale.totalAmount)+' | المقدم: '+money(sale.downpayment)+' | المتبقي المسجل: '+money(sale.remainingAmount));
      lines.push('عدد الأقساط: '+schedule.length+' | المكتمل: '+schedule.filter(row=>String(row.status||'').toLowerCase()==='paid'||Number(row.paidAmount)>=Number(row.amount)).length+' | المتبقي: '+schedule.filter(row=>Math.max(0,Number(row.amount)-Number(row.paidAmount||0))>0).length);
      for (let n=1;n<=3;n++) {
        const name=sale['g'+n+'_name'], phone=sale['g'+n+'_phone'], nid=sale['g'+n+'_nid'];
        if (!name && !phone && !nid && !sale['g'+n+'_address']) continue;
        lines.push('الضامن '+n+': '+(name||'—')+' | الهاتف: '+(decryptCustomerValue(phone)||'—')+' | الرقم القومي: '+reveal(nid)+' | الصلة: '+(sale['g'+n+'_rel']||'—')+' | العنوان: '+(sale['g'+n+'_address']||'—'));
      }
      for (const inst of schedule) {
        const paid=Math.max(0,Number(inst.paidAmount ?? (inst.status==='paid'?inst.amount:0))||0);
        lines.push('قسط '+(inst.installmentNumber||'—')+': '+money(inst.amount)+' | مسدد: '+money(paid)+' | مستحق: '+(inst.dueDate||'—')+' | الحالة: '+(inst.status||'—'));
      }
    }
    const recent = customerTransactions.slice().sort((a,b)=>String(b.date||b.createdAt||'').localeCompare(String(a.date||a.createdAt||''))).slice(0,12);
    lines.push('', 'آخر الحركات المالية المرتبطة: '+recent.length);
    for (const tx of recent) lines.push('• '+(tx.date||tx.createdAt||'—')+' | '+(tx.type||tx.transactionType||'—')+' | '+money(tx.amount)+' | '+(tx.description||tx.notes||tx.category||'حركة مسجلة'));
    lines.push('', 'البيانات معروضة للقراءة فقط من قاعدة SQLite المحلية؛ لم يتم تعديل أي سجل.');
    return lines.join('\n');
  }
  function explicitlyGeneralQuestion(question) {
    let q = String(question || '').normalize('NFKC').toLocaleLowerCase('ar-EG');
    q = q.replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا');
    return /(?:بدون|من غير|دون)\s+(?:(?:استخدام|الاستناد\s+الى|الرجوع\s+الى|الاعتماد\s+على)\s+)?(?:بيانات|معلومات|ارقام)(?:\s+(?:مبيعات\s+)?المعرض)?|سؤال عام|معلومات عامة/.test(q);
  }
  function needsShowroomContext(question) {
    let q = String(question || '').normalize('NFKC').toLocaleLowerCase('ar-EG');
    q = q.replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا');
    if (explicitlyGeneralQuestion(q)) return false;
    const explicitContext = /(?:المعرض|عندنا|عندي|في النظام|في البرنامج|مسجل(?:ة)?|بيانات العميل|بيانات المعرض)/.test(q);
    const dataIntent = /(?:كم|كام|عدد|اجمالي|قيمة|رصيد|متبقي|مديون|مستحق|متاخر|مين|من هو|ما اسم|اسم العميل|رقم|هاتف|تليفون|موبايل|هات|اعرض|ابحث|كشف|احصاء|احصائيات)/.test(q);
    const businessData = /(?:عميل|عملاء|مبيعات|بيع|تقسيط|قسط|تحصيل|مورد|شراء|مشتريات|فاتورة|مخزون|قطعة|وحدة|خزينة|قبض|صرف)/.test(q);
    return explicitContext || (dataIntent && businessData);
  }
  function isFollowUpQuestion(question) {
    let q = String(question || '').normalize('NFKC').toLocaleLowerCase('ar-EG').trim();
    q = q.replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا');
    return /^(?:طيب|طب|كمان|وماذا عن|وبالنسبة|وضح(?:لي)?|اشرح(?:لي)?|ليه|لماذا|اكمل|كمل|كمّل|هو ده|هي دي|ده|دي|ذلك)(?:\s|[؟?!.,]|$)/.test(q)
      || (/^(?:ممكن|يعني)\b/.test(q) && /(?:اكتر|اكثر|توضح|تكمل|تفصل|ليه)/.test(q));
  }
  function shouldSendChatOnEnter(event) {
    return Boolean(event && event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229);
  }
  function handleComposerKeydown(event, form, sendMessageHandler) {
    if (!shouldSendChatOnEnter(event)) return false;
    event.preventDefault();
    if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
    else if (typeof sendMessageHandler === 'function') sendMessageHandler(event);
    return true;
  }
  function renderMessages() {
    const host = $('bakry-ai-messages');
    if (!host) return;
    host.innerHTML = messages.map(item => `<article class="bakry-ai-message ${item.role === 'user' ? 'is-user' : 'is-assistant'}"><small>${item.role === 'user' ? 'أنت' : 'Bakry AI'}</small><p>${escapeHtml(item.role === 'assistant' ? sanitizeChatText(item.text) : item.text).replace(/\n/g,'<br>')}</p></article>`).join('') || '<div class="bakry-ai-empty">أهلًا بيك في Bakry AI ❤️ اسألني أو افتح أي موضوع تحب نتكلم فيه.</div>';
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
      if (!desktopAvailable()) node.textContent = 'المحادثة الحرة الكاملة تتطلب نسخة سطح المكتب مع محرك ونموذج محليين.';
      else if (engineStatus?.runtimeWarning) node.textContent = engineStatus.runtimeWarning + (engineStatus.ready ? ' تم استخدام المحرك المضمن.' : '');
      else if (engineStatus?.ready) node.textContent = 'تم اختيار النموذج المناسب تلقائيًا. المساعد جاهز للعمل دون إنترنت.';
      else if (engineStatus?.runnerAvailable && !engineStatus?.modelAvailable) node.textContent = 'محرك التشغيل جاهز. أضف ملف النموذج اللغوي عند توفره لتفعيل المحادثة الحرة.';
      else if (engineStatus?.device?.recommendedTier === 'rules-only') node.textContent = 'إمكانيات الجهاز محدودة؛ ستظل المساعدة الأساسية للمعرض متاحة دون تحميل نموذج.';
      else node.textContent = 'اختر ملف المحرك من الزر أدناه، ثم أضف النموذج اللغوي عند توفره.';
    }
    if (chatStatus) chatStatus.textContent = engineStatus?.runtimeWarning && engineStatus?.ready ? 'المحادثة المحلية جاهزة بالمحرك المضمن' : (engineStatus?.ready ? 'المحادثة المحلية جاهزة' : (engineStatus?.runnerAvailable ? 'محرك المساعد جاهز وينتظر النموذج' : 'المساعدة المحلية الأساسية متاحة'));
    updateAiPathFields();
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
      const form = $('bakry-ai-form');
      const input = $('bakry-ai-input');
      form.addEventListener('submit', sendMessage);
      input.addEventListener('keydown', event => handleComposerKeydown(event, form, sendMessage));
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
    const followUp = isFollowUpQuestion(question);
    const history = followUp ? messages.slice(-2).map(item => ({role:item.role,content:item.text})) : [];
    const priorDataQuestion = followUp && history.some(item => item.role === 'user' && needsShowroomContext(item.content));
    const needsData = !explicitlyGeneralQuestion(question) && (needsShowroomContext(question) || priorDataQuestion);
    messages.push({role:'user',text:question,at:new Date().toISOString()}); renderMessages();
    const send = $('bakry-ai-send'); if (send) send.disabled = true;
    const status = $('bakry-ai-status'); if (status) status.textContent = 'بفكر في سؤالك…';
    try {
      const summary = needsData ? await loadDataSummary() : {};
      const detailedCustomerAnswer = needsData ? await queryLocalCustomerAnswer(question) : null;
      let answer = needsData ? (detailedCustomerAnswer || localAnswer(question, summary)) : 'أقدر أساعدك في السؤال، لكن محرك المحادثة المحلي غير متاح الآن.';
      if (desktopAvailable()) {
        try {
          const result = await desktopRequest('chat',{prompt:question,dataContext:needsData ? summary : {},history});
          if (result.available && result.answer) answer = result.answer;
          else if (status) status.textContent = 'وضع المساعدة الخفيف متاح على هذا الجهاز.';
        } catch (_) { if (status) status.textContent = 'حصلت مشكلة مؤقتة؛ جرّب سؤالًا أقصر.'; }
      }
      answer = sanitizeChatText(answer);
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
  function updateAiPathFields() {
    const runner = $('bakry-ai-runner-path'), model = $('bakry-ai-model-path');
    if (runner) { runner.value = engineStatus?.runtimePath || ''; runner.placeholder = 'اختر ملف llama-cli.exe'; }
    if (model) { model.value = engineStatus?.modelPath || ''; model.placeholder = 'أضف ملف GGUF عند توفره'; }
    const native = desktopAvailable();
    ['bakry-ai-pick-runner','bakry-ai-pick-model','bakry-ai-save-paths'].forEach(id => {
      const button=$(id); if(button) button.disabled=!native;
    });
  }
  async function persistAiPaths() {
    if (!desktopAvailable()) throw new Error('اختيار مسارات الملفات متاح من نسخة Windows EXE فقط.');
    const runner=String($('bakry-ai-runner-path')?.value||'').trim();
    const model=String($('bakry-ai-model-path')?.value||'').trim();
    if(!runner&&!model) throw new Error('اختر ملف المحرك أولًا؛ ويمكن إضافة النموذج لاحقًا.');
    const result=await desktopRequest('config',{runner,model});
    engineStatus=result; updateEngineStatus(); updateAiPathFields();
    return result;
  }
  async function chooseAiPath(kind) {
    if(!desktopAvailable()) return;
    const info=$('bakry-ai-settings-status');
    try {
      info.textContent=kind==='runner'?'اختر ملف llama-cli.exe من مجلد المحرك…':'اختر ملف النموذج بامتداد GGUF…';
      const chooser=kind==='runner'?'chooseAiRuntimeFile':'chooseAiModelFile';
      const picked=await window.BakryDesktopBridge[chooser]();
      if(!picked?.selected||!picked.path){info.textContent='تم إلغاء اختيار الملف.';return;}
      const field=$(kind==='runner'?'bakry-ai-runner-path':'bakry-ai-model-path');
      if(field) field.value=picked.path;
      await persistAiPaths();
      info.textContent=kind==='runner'?'تم حفظ محرك التشغيل بنجاح. أضف النموذج لاحقًا.':'تم حفظ النموذج وفحص صيغته بنجاح.';
    } catch(error) { info.textContent=error?.message||'تعذر اختيار الملف.'; }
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
    card.innerHTML = `<div class="card-header"><h3><i class="fa-solid fa-robot"></i> مساعد Bakry AI المحلي</h3></div><div class="card-body"><label class="bakry-ai-setting-toggle"><input id="bakry-ai-enabled" type="checkbox"><span><strong>تشغيل المساعد الذكي</strong><small>يظهر زر المساعد يسار الشاشة عند التفعيل ويختفي عند الإيقاف.</small></span></label><p class="bakry-ai-settings-note">يحدد المساعد تلقائيًا أنسب وضع تشغيل حسب إمكانيات الجهاز. لا يحتاج اتصالًا بالإنترنت أثناء الاستخدام، ولا يغيّر بيانات المعرض تلقائيًا.</p><div class="bakry-ai-auto-model"><div><strong>اختيار النموذج تلقائيًا</strong><small id="bakry-ai-model-status">جارٍ فحص إمكانيات الجهاز…</small></div><button type="button" class="btn btn-secondary" id="bakry-ai-auto-select">فحص واختيار تلقائي</button></div><div class="bakry-ai-path-settings"><label>ملف محرك التشغيل<input id="bakry-ai-runner-path" type="text" readonly placeholder="اختر ملف llama-cli.exe"></label><button type="button" class="btn btn-secondary" id="bakry-ai-pick-runner">اختيار المحرك</button><label>ملف النموذج اللغوي<input id="bakry-ai-model-path" type="text" readonly placeholder="أضف ملف GGUF عند توفره"></label><button type="button" class="btn btn-secondary" id="bakry-ai-pick-model">اختيار النموذج</button><small>يُحفظ كل مسار محليًا. يمكنك اختيار المحرك الآن وإضافة النموذج لاحقًا دون إعادة تثبيت البرنامج.</small><button type="button" class="btn btn-outline-secondary btn-sm" id="bakry-ai-save-paths">حفظ المسارات المحددة</button></div><div class="bakry-ai-memory-search"><label>البحث في محادثاتك<input id="bakry-ai-memory-query" type="search" placeholder="ابحث في المحادثات السابقة"></label><button type="button" class="btn btn-secondary btn-sm" id="bakry-ai-memory-search-btn">بحث</button><div id="bakry-ai-memory-results"></div></div><div class="bakry-ai-settings-actions"><button type="button" class="btn btn-primary" id="bakry-ai-save-settings">حفظ الإعدادات</button><button type="button" class="btn btn-secondary" id="bakry-ai-clear-memory">مسح ذاكرة المحادثات</button></div><p id="bakry-ai-settings-status" role="status" aria-live="polite"></p></div>`;
    host.appendChild(card);
    $('bakry-ai-save-settings').addEventListener('click',saveSettings);
    $('bakry-ai-pick-runner').addEventListener('click',()=>chooseAiPath('runner'));
    $('bakry-ai-pick-model').addEventListener('click',()=>chooseAiPath('model'));
    $('bakry-ai-save-paths').addEventListener('click',async()=>{try{await persistAiPaths();$('bakry-ai-settings-status').textContent='تم حفظ مسارات المساعد محليًا.';}catch(error){$('bakry-ai-settings-status').textContent=error.message||'تعذر حفظ المسارات.';}});
    $('bakry-ai-memory-search-btn').addEventListener('click',()=>searchMemory($('bakry-ai-memory-query').value));
    $('bakry-ai-clear-memory').addEventListener('click',async()=>{messages=[];await MotoDB.deleteLocalPreference(MEMORY);if(desktopAvailable()){try{await desktopRequest('memory/clear',{});}catch(_){}}renderMessages();$('bakry-ai-settings-status').textContent='تم مسح ذاكرة المحادثات المحلية.';});
    $('bakry-ai-auto-select').addEventListener('click',async()=>{
      const info=$('bakry-ai-model-status'); info.textContent='جارٍ فحص الجهاز والملفات المحلية…';
      try { const result=await desktopRequest('auto-configure',{}); engineStatus=result; updateEngineStatus(); updateAiPathFields(); if(info)info.textContent=result.ready?'تم تجهيز المحرك والنموذج تلقائيًا.':(result.runnerAvailable?'تم اكتشاف المحرك وحفظه. أضف النموذج اللغوي عند توفره.':'لم يتم العثور على محرك متوافق؛ يمكنك اختياره يدويًا.'); }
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
    updateAiPathFields();
    searchMemory('');
  }
  window.BakryAI = Object.freeze({open:()=>setOpen(true),close:()=>setOpen(false),isEnabled:()=>Boolean(settings.enabled),refresh:renderAssistant,refreshEngineStatus});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})();

