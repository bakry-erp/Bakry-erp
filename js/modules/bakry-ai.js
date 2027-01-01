/* Bakry AI — adaptive local offline assistant UI for V9.4.23 R6.7 HF67. */
(() => {
  'use strict';
  const PREF = 'bakry-ai-settings-v2';
  const MEMORY = 'bakry-ai-memory-v2';
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function sanitizeChatText(value) {
    let text = String(value ?? '');
    // Remove source blocks and obvious command/code lines from saved and new chat text.
    text = text.replace(/```[\s\S]*?(?:```|$)/g, '');
    text = text.split(/\r?\n/).filter(line =>
      !/^\s*(?:import\s+[\w.]+|from\s+[\w.]+\s+import\b|def\s+\w+\s*\(|class\s+\w+\s*[:(]|(?:const|let|var)\s+[$\w]+\s*=|function\s+[$\w]+\s*\(|SELECT\b|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b|CREATE\s+TABLE\b|git\s+(?:clone|commit|push|pull)\b|npm\s+(?:install|run)\b|pip\s+install\b|<script\b)/i.test(line)
    ).join('\n');
    // Stop at the first literal EOS token. Some model builds expose the
    // terminator as printable text instead of consuming it internally.
    const eos = /\[\s*end\s+of\s+(?:text|task)\s*\]|\bend\s+of\s+text\b|<\|(?:end_of_text|im_end|eot_id|fim_suffix|endoftext|end_of_task)\|>|<\|[^|]+\|>|<\/s>/i;
    const eosMatch = eos.exec(text);
    if (eosMatch) text = text.slice(0, eosMatch.index);
    text = text.replace(
      /\[\s*(?:الإجابة\s+على\s+المستخدم|إجابة\s+على\s+المستخدم|answer\s+to\s+(?:the\s+)?user|answer\s+for\s+(?:the\s+)?user|user[- ]facing\s+answer|final\s+answer)\s*\]/gi,
      ''
    );
    // Hide source/debug lines even in messages restored from older sessions.
    text = text.split(/\r?\n/).filter(line => !/^\s*(?:المصدر|المصادر|source\s*:|references?\s*:)/i.test(line)).join('\n');
    text = text.replace(/\b(?:customers|sales|installments|transactions|units|suppliers|supplier_dues|purchases|purchase_items|collection_notes|audit_logs)\b/gi, '');
    text = text.replace(/(?:[A-Za-z]:\\[^\s]+|\/[^\s]+\.(?:sqlite|db|json|gguf))/gi, '');
    text = text.replace(/\s{2,}/g, ' ').replace(/\n{3,}/g, '\n\n');
    return text.trim();
  }
  const money = value => `${(Number(value)||0).toLocaleString('ar-EG',{maximumFractionDigits:2})} ج.م`;
  // Use the computer's local calendar date. UTC conversion can move the
  // overdue boundary one day forward/backward around local midnight.
  function localDateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  let settings = {enabled:false};
  let messages = [];
  let busy = false;
  let panelOpen = false;
  let initialized = false;
  let engineStatus = null;
  let cancelRequested = false;
  let activeInference = false;

  async function readPref(key, fallback) {
    try { const raw = await MotoDB.getLocalPreference(key); return raw ? JSON.parse(raw) : fallback; }
    catch (_) { return fallback; }
  }
  async function writePref(key, value) { await MotoDB.saveLocalPreference(key, JSON.stringify(value)); }
  function desktopAvailable() {
    return window.__BAKRY_LOCAL_DESKTOP__ === true && typeof window.BakryDesktopBridge?.getDesktopToken === 'function';
  }
  async function desktopRequest(path, body, options = {}) {
    if (!desktopAvailable()) throw new Error('خدمة المساعد المحلي غير متاحة في هذا الوضع.');
    const token = await window.BakryDesktopBridge.getDesktopToken();
    const timeoutMs = Math.max(0, Number(options.timeoutMs) || 0);
    const controller = timeoutMs && typeof AbortController === 'function' ? new AbortController() : null;
    let timedOut = false, timeoutHandle = null;
    if (controller) timeoutHandle = setTimeout(() => {
      timedOut = true;
      try { controller.abort(); } catch (_) {}
    }, timeoutMs);
    try {
      const response = await fetch(`/api/local-ai/${path}`, {
        method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: {'Accept':'application/json','Content-Type':'application/json','X-Bakry-Desktop-Token':token},
        body: body ? JSON.stringify(body) : undefined,
        signal: controller ? controller.signal : undefined
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'تعذر تنفيذ الطلب المحلي.');
      return data;
    } catch (error) {
      if (timedOut) {
        const timeoutError = new Error('انتهت مهلة انتظار الرد المحلي.');
        timeoutError.name = 'TimeoutError';
        throw timeoutError;
      }
      throw error;
    } finally {
      if (timeoutHandle !== null) clearTimeout(timeoutHandle);
    }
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
    const today = localDateKey();
    const overdue = (data.installments || []).filter(row => {
      const paid = Math.max(0, Number(row.paidAmount ?? (row.status === 'paid' ? row.amount : 0)) || 0);
      return String(row.dueDate || '').slice(0,10) < today && paid + 0.009 < Math.max(0, Number(row.amount) || 0);
    });
    const debt = (data.sales || []).reduce((sum,row) => sum + Math.max(0, Number(row.remainingAmount) || 0), 0);
    const salesTotal = (data.sales || []).reduce((sum,row) => sum + Math.max(0, Number(row.salePrice) || 0), 0);
    const inventoryAvailable = (data.units || []).filter(row => ['متاح','available','in_stock'].includes(String(row.status || '').toLowerCase())).length;
    const cashIn = (data.transactions || []).filter(row => String(row.type || row.transactionType || '') === 'قبض').reduce((sum,row) => sum + Math.max(0, Number(row.amount) || 0), 0);
    const cashOut = (data.transactions || []).filter(row => String(row.type || row.transactionType || '') === 'صرف').reduce((sum,row) => sum + Math.max(0, Number(row.amount) || 0), 0);
    // Use the same signed ledger calculator as the treasury dashboard. Never
    // derive a closing balance from gross receipts/payments when this service is
    // unavailable, and keep cash and bank balances separate.
    const treasuryMetrics = typeof window.BakryLiveMetrics?.calculateTreasury === 'function'
      ? window.BakryLiveMetrics.calculateTreasury(data.transactions || [], data.purchases || [])
      : null;
    const supplierSales = (data.collection_notes || []).filter(row => row.noteType === 'supplier-sale');
    const supplierSalesTotal = supplierSales.reduce((sum,row) => sum + Math.max(0, Number(row.totalAmount) || 0), 0);
    const supplierSalesReceivable = supplierSales.reduce((sum,row) => sum + Math.max(0, Number(row.remainingAmount) || 0), 0);
    return {
      generatedAt: new Date().toISOString(),
      counts: {customers:(data.customers||[]).length,sales:(data.sales||[]).length,installments:(data.installments||[]).length,suppliers:(data.suppliers||[]).length,units:(data.units||[]).length},
      salesTotal, debt, overdueCount: overdue.length,
      overdueAmount: overdue.reduce((sum,row) => sum + Math.max(0, (Number(row.amount)||0) - (Number(row.paidAmount)||0)), 0),
      inventoryAvailable, cashIn, cashOut,
      treasuryBalanceAvailable: Boolean(treasuryMetrics),
      treasuryCashBalance: treasuryMetrics ? Number(treasuryMetrics.cashBalance) : null,
      treasuryBankBalance: treasuryMetrics ? Number(treasuryMetrics.bankBalance) : null,
      treasuryTotalBalance: treasuryMetrics ? Number(treasuryMetrics.safeBalance) : null,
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
    if (/(?:رصيد|الموجود|كام|كم|متبقي|الإجمالي)/.test(q) && /(?:خزين|خزنة|الخزنة|نقد|بنك|البنك)/.test(q)) {
      if (!summary.treasuryBalanceAvailable ||
          !Number.isFinite(Number(summary.treasuryCashBalance)) ||
          !Number.isFinite(Number(summary.treasuryBankBalance)) ||
          !Number.isFinite(Number(summary.treasuryTotalBalance))) {
        return 'تعذر حساب رصيد الخزنة النقدي والبنكي من محرك دفتر الخزينة الآن؛ لن أقدّر الرصيد من إجمالي القبض والصرف.';
      }
      return `الرصيد الحالي المحسوب من دفتر الخزينة في SQLite: النقدية ${money(summary.treasuryCashBalance)}، البنك ${money(summary.treasuryBankBalance)}، والإجمالي ${money(summary.treasuryTotalBalance)}. ده رصيد الحركات المسجلة، وليس توقعًا أو تقديرًا.`;
    }
    if (/خزين|خزنة|الخزنة|نقد|نقدية|قبض|صرف|حركة|بنك|البنك/.test(q)) return `إجمالي المقبوضات المسجلة ${money(summary.cashIn)}، وإجمالي المصروفات المسجلة ${money(summary.cashOut)}. دي حركة القبض والصرف وليست رصيد الخزنة الختامي.`;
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
  function normalizedArabicWords(value) {
    return String(value ?? '').normalize('NFKC').toLocaleLowerCase('ar-EG')
      .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي')
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
      .replace(/[^a-z0-9\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/gi, ' ')
      .trim().split(/\s+/).filter(Boolean);
  }
  function resolveEntityMatches(matches) {
    const ordered = (Array.isArray(matches) ? matches : [])
      .filter(item => Number.isFinite(Number(item?.score)) && Number(item.score) > 0)
      .slice()
      .sort((a,b) => Number(b.score) - Number(a.score));
    if (!ordered.length) return { match: null, ambiguous: [] };
    const highest = Number(ordered[0].score);
    const best = ordered.filter(item => Number(item.score) === highest);
    return best.length === 1
      ? { match: best[0], ambiguous: [] }
      : { match: null, ambiguous: best };
  }
  function localInstallmentPaidAmount(row) {
    const amount = Math.max(0, Number(row?.amount) || 0);
    if (row?.paidAmount === null || row?.paidAmount === undefined) {
      return String(row?.status || '').toLowerCase() === 'paid' ? amount : 0;
    }
    return Math.min(amount, Math.max(0, Number(row.paidAmount) || 0));
  }
  function localInstallmentBalance(row) {
    return Math.max(0, (Number(row?.amount) || 0) - localInstallmentPaidAmount(row));
  }

  async function queryLocalCustomerAnswer(question, allowBareName = false) {
    const rawQuestion = String(question || '');
    if (!allowBareName && !/(?:عميل|العميل|عملاء|اسم العميل|ملف العميل|بياناته|بياناتها|حسابه|حسابها|عقده|عقدها|اقساطه|أقساطه|مبيعاته|رصيده|دفع|دفعته|سدد|سدّد|اشترى|اشتري|عليه|عليها|عنده|عندها|متبقي|مدفوع|قسط|أقساط|هاتف|موبايل|تليفون|رقم الهاتف|رقم الموبايل|العنوان|عنوانه|عنوانها|عنوان|الرقم القومي)/i.test(rawQuestion)) return null;
    await MotoDB.ensureReady();
    // Match the customer before loading any contract data. The previous
    // all-store snapshot copied every installment (30k+ records on larger
    // exhibitions) for each name lookup, which made legacy PCs appear frozen.
    const customerSnapshot = await MotoDB.getSnapshot(['customers']);
    const { customers } = customerSnapshot;
    const q = normalizeCustomerLookup(rawQuestion);
    const queryWords = new Set(normalizedArabicWords(rawQuestion).filter(word => word.length >= 2));
    const candidates = [];
    for (const customer of customers || []) {
      const fields = [customer.name, customer.code, customer.phone, decryptCustomerValue(customer.phone), customer.nid, decryptCustomerValue(customer.nid)]
        .map(normalizeCustomerLookup).filter(value => value.length >= 3 && q.includes(value));
      let score = fields.reduce((max,value)=>Math.max(max,value.length),0);
      const nameWords = normalizedArabicWords(customer.name);
      const matchedNameWords = nameWords.filter(word => {
        if (word.length < 2) return false;
        if (queryWords.has(word)) return true;
        return [...queryWords].some(queryWord => queryWord.length >= 3 &&
          (word.startsWith(queryWord) || queryWord.startsWith(word)));
      });
      if (matchedNameWords.length >= 2) {
        score = Math.max(score, 1000 + matchedNameWords.reduce((sum,word)=>sum+word.length,0));
      } else if (matchedNameWords.length === 1 && matchedNameWords[0].length >= 4) {
        score = Math.max(score, 100 + matchedNameWords[0].length);
      }
      if (score) candidates.push({customer,score});
    }
    candidates.sort((a,b)=>b.score-a.score);
    if (!candidates.length) {
      if (allowBareName || /(?:بيانات|تفاصيل|ملف العميل|بياناته|حسابه|عقده|أقساطه|دفع|سدد|عليه|عليها)/.test(rawQuestion)) {
        const nameHint = rawQuestion.replace(/(?:عميل|العميل|بياناته|بيانات|تفاصيل|عاوز|عايز|محتاج|اعرض|هاتلي|هات|ملفه|حسابه|من فضلك|كام|كم|دفع|دفعته|سدد|عليه|عليها|عنده|عندها|متبقي|مدفوع|قسط|أقساط)/g, ' ').trim();
        return nameHint
          ? `لم أجد سجل عميل مطابقًا لعبارة «${nameHint}» في البيانات المحلية. لم يتم تعديل أي بيانات.`
          : 'لم أجد اسم عميل واضحًا في السؤال. جرّب كتابة الاسم كما هو مسجل في المعرض.';
      }
      return null;
    }
    const best = candidates.filter(item=>item.score===candidates[0].score);
    if (best.length > 1) {
      return 'وجدت أكثر من عميل مطابق. حدّد العميل بكود العميل أو رقم الهاتف:\n' +
        best.slice(0,6).map(item=>'• '+(item.customer.name||'بدون اسم')+' — '+(item.customer.code||'بدون كود')+' — '+(currentAiRole()==='admin'?(decryptCustomerValue(item.customer.phone)||'بدون هاتف'):(item.customer.phone?'الهاتف محجوب حسب الصلاحية':'بدون هاتف'))).join('\n');
    }
    const customer = candidates[0].customer;
    const customerId = Number(customer.id);
    // The customer is now known. Load the smaller related collections, then
    // use the sale indexes to retrieve only this customer's installment and
    // guarantor rows instead of materializing the entire 30k+ installment set.
    const relatedSnapshot = await MotoDB.getSnapshot(['sales','transactions','units','products','guarantors']);
    const { sales, transactions, units, products, guarantors } = relatedSnapshot;
    const customerSales = (sales||[]).filter(sale=>Number(sale.customerId ?? sale.customer_id)===customerId);
    const saleIds = new Set(customerSales.map(sale=>Number(sale.id)));
    const installmentLists = await Promise.all(customerSales.map(sale =>
      MotoDB.getAllByIndex('installments','bySaleId',Number(sale.id))
    ));
    const customerInstallments = installmentLists.flat();
    // This store has no guaranteed legacy SQL index on every installed schema.
    // Read the small link collection once and filter it to the selected contracts.
    const saleGuarantors = (await MotoDB.getAll('sale_guarantors'))
      .filter(link => saleIds.has(Number(link.saleId ?? link.sale_id)));
    const guarantorsById = new Map((guarantors || []).map(row=>[Number(row.id),row]));
    const installmentIds = new Set(customerInstallments.map(row=>Number(row.id)));
    const customerTransactions = (transactions||[]).filter(row=>saleIds.has(Number(row.saleId??row.sale_id)) || installmentIds.has(Number(row.installmentId??row.installment_id)));
    const unitMap = new Map((units||[]).map(row=>[Number(row.id),row]));
    const productMap = new Map((products||[]).map(row=>[Number(row.id),row]));
    const adminView = currentAiRole()==='admin';
    const maskPlain = value => adminView ? (value||'—') : (value?'محجوب حسب صلاحية المستخدم':'—');
    const reveal = value => adminView ? (decryptCustomerValue(value)||'—') : (value?'محجوب حسب صلاحية المستخدم':'—');
    const lines = [
      'ملف العميل: '+(customer.name||'بدون اسم'),
      'كود العميل: '+(customer.code||'—')+' | الهاتف: '+reveal(customer.phone),
      'الرقم القومي: '+reveal(customer.nid)+' | العنوان: '+reveal(customer.address),
      'عدد عقود البيع: '+customerSales.length+' | عقود التقسيط: '+customerSales.filter(s=>s.type==='installment').length
    ];
    const extraFields = [['المهنة',customer.job||customer.occupation],['جهة العمل',adminView?(customer.workplace||customer.workAddress):((customer.workplace||customer.workAddress)?'محجوبة حسب الصلاحية':'')],['هاتف إضافي',(adminView?decryptCustomerValue(customer.phone2||customer.alternativePhone):((customer.phone2||customer.alternativePhone)?'محجوب حسب الصلاحية':''))],['ملاحظات',adminView?customer.notes:(customer.notes?'محجوبة حسب الصلاحية':'')]];
    for (const [label,value] of extraFields) if (value) lines.push(label+': '+value);
    const totalDebt = customerSales.reduce((sum,sale)=>sum+Math.max(0,Number(sale.remainingAmount)||0),0);
    const totalContractValue = customerSales.reduce((sum,sale)=>sum+Math.max(0,Number(sale.salePrice??sale.totalAmount)||0),0);
    const totalPaidFromContracts = customerSales.reduce((sum,sale)=>{
      const contractValue=Math.max(0,Number(sale.salePrice??sale.totalAmount)||0);
      const remaining=Math.max(0,Number(sale.remainingAmount)||0);
      return sum+Math.max(0,contractValue-Math.min(contractValue,remaining));
    },0);
    lines.push('إجمالي قيمة العقود المسجل: '+money(totalContractValue));
    lines.push('إجمالي المدفوع حسب بيانات العقود: '+money(totalPaidFromContracts));
    lines.push('إجمالي المتبقي على العقود: '+money(totalDebt));
    for (const sale of customerSales) {
      const schedule = customerInstallments.filter(row=>Number(row.saleId ?? row.sale_id)===Number(sale.id))
        .sort((a,b)=>Number(a.installmentNumber)-Number(b.installmentNumber));
      const unit=unitMap.get(Number(sale.unitId)), product=unit?productMap.get(Number(unit.productId)):null;
      lines.push('', 'العقد / الفاتورة '+(sale.invoiceNo||sale.id)+': '+(sale.type==='installment'?'تقسيط':'بيع نقدي'));
      lines.push('التاريخ: '+(sale.saleDate||'—')+' | المنتج: '+([product?.brand||product?.name,product?.model||unit?.model].filter(Boolean).join(' ')||'—'));
      lines.push('القيمة: '+money(sale.salePrice??sale.totalAmount)+' | المقدم: '+money(sale.downpayment)+' | المتبقي المسجل: '+money(sale.remainingAmount));
      lines.push('عدد الأقساط: '+schedule.length+' | المكتمل: '+schedule.filter(row=>localInstallmentBalance(row)<=0.009).length+' | المتبقي: '+schedule.filter(row=>localInstallmentBalance(row)>0.009).length);
      const printedGuarantors = new Set();
      const linkedGuarantors=(saleGuarantors||[]).filter(link=>Number(link.saleId??link.sale_id)===Number(sale.id));
      for(const link of linkedGuarantors){
        const guarantor=guarantorsById.get(Number(link.guarantorId??link.guarantor_id))||{};
        const name=guarantor.name||guarantor.fullName||guarantor.personName||link.name||link.guarantorName||'';
        const phone=decryptCustomerValue(guarantor.phone||guarantor.mobile||link.phone||link.guarantorPhone);
        const nid=decryptCustomerValue(guarantor.nid||guarantor.nationalId||link.nid||link.nationalId);
        const address=guarantor.address||link.address||link.guarantorAddress||'';
        const key=normalizeCustomerLookup(nid||phone||name);
        if(key)printedGuarantors.add(key);
        lines.push('الضامن '+(link.slot??link.guarantorSlot??'')+': '+(name||'—')+' | الهاتف: '+maskPlain(phone)+' | الرقم القومي: '+maskPlain(nid)+' | الصلة: '+(link.rel||link.relationship||guarantor.relationship||'—')+' | العنوان: '+maskPlain(address)+' | المهنة: '+(guarantor.job||guarantor.occupation||'—'));
      }
      for (let n=1;n<=3;n++) {
        const name=sale['g'+n+'_name'], phone=decryptCustomerValue(sale['g'+n+'_phone']), nid=decryptCustomerValue(sale['g'+n+'_nid']);
        if (!name && !phone && !nid && !sale['g'+n+'_address']) continue;
        const key=normalizeCustomerLookup(nid||phone||name);
        if(key&&printedGuarantors.has(key))continue;
        if(key)printedGuarantors.add(key);
        lines.push('الضامن '+n+': '+(name||'—')+' | الهاتف: '+maskPlain(phone)+' | الرقم القومي: '+maskPlain(nid)+' | الصلة: '+(sale['g'+n+'_rel']||'—')+' | العنوان: '+maskPlain(sale['g'+n+'_address']));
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
  function currentAiRole() {
    try { return String(window.currentRole || App.currentRole || sessionStorage.getItem('motomax_session') || '').toLowerCase(); }
    catch (_) { return String(window.currentRole || App.currentRole || '').toLowerCase(); }
  }
  async function queryLocalGuarantorAnswer(question) {
    if (!/(?:ضامن|الضامنين|الضامن|كفيل|الكفيل)/i.test(String(question || ''))) return null;
    await MotoDB.ensureReady();
    const q = normalizeCustomerLookup(question);
    const guarantorSnapshot = await MotoDB.getSnapshot(['sales','customers','installments','units','products','guarantors','sale_guarantors']);
    const { sales, customers, installments, units, products, guarantors, sale_guarantors: saleGuarantors } = guarantorSnapshot;
    const guarantorsById = new Map((guarantors || []).map(row=>[Number(row.id),row]));
    const matches = [];
    const addMatch = (candidate) => {
      const nameKey=normalizeCustomerLookup(candidate.name), phoneKey=normalizeCustomerLookup(candidate.phone), nidKey=normalizeCustomerLookup(candidate.nid);
      const duplicate=matches.some(item=>Number(item.sale.id)===Number(candidate.sale.id) && (
        (nidKey && normalizeCustomerLookup(item.nid)===nidKey) ||
        (phoneKey && normalizeCustomerLookup(item.phone)===phoneKey) ||
        (nameKey && normalizeCustomerLookup(item.name)===nameKey)
      ));
      if(!duplicate) matches.push(candidate);
    };
    for (const sale of sales || []) {
      const links=(saleGuarantors||[]).filter(row=>Number(row.saleId??row.sale_id)===Number(sale.id));
      for(const link of links){
        const guarantor=guarantorsById.get(Number(link.guarantorId??link.guarantor_id)) || {};
        const name=guarantor.name||guarantor.fullName||guarantor.personName||link.name||link.guarantorName||'';
        const phone=decryptCustomerValue(guarantor.phone||guarantor.mobile||link.phone||link.guarantorPhone);
        const nid=decryptCustomerValue(guarantor.nid||guarantor.nationalId||link.nid||link.nationalId);
        const address=guarantor.address||link.address||link.guarantorAddress||'';
        const rel=link.rel||link.relationship||guarantor.relationship||'—';
        const values=[name,phone,nid].map(normalizeCustomerLookup).filter(v=>v.length>=3);
        const score=values.reduce((best,value)=>q.includes(value)?Math.max(best,value.length):best,0);
        if(score) addMatch({sale,slot:Number(link.slot??link.guarantorSlot??link.number)||null,name,phone,nid,address,rel,guarantor,score});
      }
      for (let slot=1;slot<=3;slot++) {
        const name = sale['g'+slot+'_name'] || '';
        const phone = decryptCustomerValue(sale['g'+slot+'_phone']);
        const nid = decryptCustomerValue(sale['g'+slot+'_nid']);
        const values = [name,phone,nid].map(normalizeCustomerLookup).filter(v=>v.length>=3);
        const score = values.reduce((best,value)=>q.includes(value)?Math.max(best,value.length):best,0);
        if(score) addMatch({sale,slot,name,phone,nid,address:sale['g'+slot+'_address']||'',rel:sale['g'+slot+'_rel']||'—',guarantor:null,score});
      }
    }
    matches.sort((a,b)=>b.score-a.score);
    if(!matches.length) return 'لم أجد ضامنًا مطابقًا للاسم أو الهاتف المذكور. اكتب اسم الضامن أو رقم هاتفه كما هو مسجل في العقد.';
    const best=matches.filter(item=>item.score===matches[0].score);
    if(best.length>1){
      return 'وجدت أكثر من سجل مطابق للضامن. حدّد الضامن برقم الهاتف أو رقم الفاتورة:\n'+
        best.slice(0,8).map(item=>'• '+(item.name||'بدون اسم')+' — '+(currentAiRole()==='admin'?(item.phone||'بدون هاتف'):(item.phone?'الهاتف محجوب حسب الصلاحية':'بدون هاتف'))+' — فاتورة '+(item.sale.invoiceNo||item.sale.id)).join('\n');
    }
    const match=best[0], sale=match.sale;
    const customer=(customers||[]).find(row=>Number(row.id)===Number(sale.customerId));
    const schedule=(installments||[]).filter(row=>Number(row.saleId??row.sale_id)===Number(sale.id));
    const unit=(units||[]).find(row=>Number(row.id)===Number(sale.unitId));
    const product=(products||[]).find(row=>Number(row.id)===Number(unit?.productId));
    const admin=currentAiRole()==='admin';
    const reveal=value=>admin?(decryptCustomerValue(value)||'—'):(value?'محجوب حسب صلاحية المستخدم':'—');
    const paid=schedule.filter(row=>String(row.status||'').toLowerCase()==='paid'||Number(row.paidAmount)>=Number(row.amount)).length;
    return [
      'ملف الضامن — معرض البكري',
      'الاسم: '+(match.name||'—')+' | الهاتف: '+reveal(match.phone),
      'الرقم القومي: '+reveal(match.nid)+' | الصلة: '+(match.rel||'—'),
      'العنوان: '+reveal(match.address),
      'العمل/المهنة: '+(match.guarantor?.job||match.guarantor?.occupation||match.guarantor?.workplace||'—')+' | كود الضامن: '+(match.guarantor?.code||match.guarantor?.id||'—'),
      'رقم الفاتورة: '+(sale.invoiceNo||sale.id)+' | العميل المرتبط: '+(customer?.name||'—'),
      'هاتف العميل: '+reveal(customer?.phone),
      'المنتج: '+([product?.brand,product?.year,product?.cc,unit?.model].filter(Boolean).join(' ')||'—'),
      'الشاسيه: '+(unit?.chassis||unit?.chassisNumber||'—')+' | الموتور: '+(unit?.motor||unit?.motorNumber||'—'),
      'قيمة العقد: '+money(sale.salePrice??sale.totalAmount)+' | المتبقي المسجل: '+money(sale.remainingAmount),
      'الأقساط: '+schedule.length+' | المكتمل: '+paid+' | المتبقي: '+Math.max(0,schedule.length-paid),
      'البيانات مستخرجة للقراءة فقط من SQLite المحلية.'
    ].join('\n');
  }
  async function queryLocalProgramEntityAnswer(question) {
    const raw=String(question||'');
    const q=normalizeCustomerLookup(raw);
    const asksSupplier=/(?:مورد|المورد|الموردين|حساب المورد|بيانات المورد)/.test(raw)&&!/(?:مرتجع)/.test(raw);
    const asksProduct=/(?:مخزون|المخزون|منتج|موديل|دراجة|موتور|شاسيه|قطعة|الوحدات المتاحة|موتوسيكل|اسكوتر|فيسبا|تروكسيل|توك توك|سيارة)/.test(raw)&&!/(?:فاتورة|عقد بيع|عقد تقسيط|مبيعات)/.test(raw);
    const asksPurchase=/(?:مشتريات|شراء|فاتورة شراء|المشتريات)/.test(raw)&&!/(?:مرتجع)/.test(raw);
    const asksSales=/(?:مبيعات|فاتورة بيع|فواتير البيع|رقم الفاتورة|تفاصيل الفاتورة|بيانات الفاتورة|عقد بيع|عقد تقسيط|بيع نقدي|بيع كاش|فاتورة\s*(?:رقم\s*)?(?:INV[-/]|[0-9]))/i.test(raw);
    const asksSupplierReturns=/(?:مرتجع مشتريات|مرتجع مورد|مرتجعات الموردين|مرتجع شراء|مرتجعات المشتريات)/.test(raw);
    const asksTreasury=/(?:خزينة|الخزينة|خزنة|الخزنة|بنك|البنك|نقدية|سند|حركة مالية|قبض|صرف|عكوسات)/.test(raw)||(!asksSupplierReturns&&/(?:مرتجع)/.test(raw));
    const asksBranch=/(?:فرع|الفروع)/.test(raw);
    const asksCases=/(?:قضية|القضايا|قضايا|رقم القضية)/.test(raw);
    const asksOutgoing=/(?:رقم صادر|الصادر|الصادرات|الصادرين)/.test(raw);
    const asksPromises=/(?:وعد سداد|وعود السداد|ميعاد السداد|موعد السداد المتفق)/.test(raw);
    const asksAudit=/(?:سجل العمليات|سجل النشاط|حركة المستخدم|من عمل|من حذف|من عدل)/.test(raw);
    if(!asksSupplier&&!asksProduct&&!asksPurchase&&!asksSales&&!asksSupplierReturns&&!asksTreasury&&!asksBranch&&!asksCases&&!asksOutgoing&&!asksPromises&&!asksAudit) return null;
    const role=currentAiRole(),admin=role==='admin';
    const reveal=value=>admin?(decryptCustomerValue(value)||'—'):(value?'محجوب حسب صلاحية المستخدم':'—');
    const lines=[];
    if(asksSupplier){
      const [suppliers,dues,purchases,transactions]=await Promise.all([
        readLocalStore('suppliers'),readLocalStore('supplier_dues'),
        readLocalStore('purchases'),readLocalStore('transactions')
      ]);
      const matches=(suppliers||[]).map(row=>{
        const values=[row.name,row.code,row.phone,decryptCustomerValue(row.phone),row.nid,decryptCustomerValue(row.nid)].map(normalizeCustomerLookup).filter(v=>v.length>=3);
        return {row,score:values.reduce((best,v)=>q.includes(v)?Math.max(best,v.length):best,0)};
      }).filter(x=>x.score).sort((a,b)=>b.score-a.score);
      const selection=resolveEntityMatches(matches);
      if(selection.ambiguous.length){
        lines.push('وجدت أكثر من مورد مطابق بنفس درجة التشابه. حدّد المورد بكوده أو رقم هاتفه: '+
          selection.ambiguous.slice(0,8).map(item=>(item.row.name||'بدون اسم')+' — '+(item.row.code||'بدون كود')+' — '+(admin?(admin?(decryptCustomerValue(item.row.phone)||'بدون هاتف'):(item.row.phone?'الهاتف محجوب حسب الصلاحية':'بدون هاتف')):(item.row.phone?'الهاتف محجوب حسب الصلاحية':'بدون هاتف'))).join(' | '));
      }else if(selection.match){
        const row=selection.match.row;
        const supplierDues=(dues||[]).filter(d=>Number(d.supplierId)===Number(row.id));
        const supplierPurchases=(purchases||[]).filter(p=>Number(p.supplierId)===Number(row.id));
        const remaining=supplierDues.reduce((sum,d)=>sum+Math.max(0,Number(d.totalAmount)-Number(d.paidAmount)),0);
        const paid=supplierDues.reduce((sum,d)=>sum+Math.max(0,Number(d.paidAmount)||0),0);
        lines.push('ملف المورد: '+(row.name||'—'),'الكود: '+(row.code||'—')+' | الهاتف: '+reveal(row.phone),
          'الرقم القومي: '+reveal(row.nid)+' | العنوان: '+(row.address||'—')+' | النوع: '+(row.type||'—'),
          'فواتير الشراء: '+supplierPurchases.length+' | مديونيات المورد: '+supplierDues.length,
          'المسدد للمورد: '+money(paid)+' | المتبقي المستحق: '+money(remaining));
        for(const due of supplierDues.slice().sort((a,b)=>Number(b.id)-Number(a.id)).slice(0,8))
          lines.push('• فاتورة '+(due.invoiceNo||due.purchaseId||due.id)+' | الإجمالي '+money(due.totalAmount)+' | المدفوع '+money(due.paidAmount)+' | المتبقي '+money(Math.max(0,Number(due.totalAmount)-Number(due.paidAmount)))+' | الاستحقاق '+(due.dueDate||'—'));
        if(!admin) lines.push('ملاحظة: تم إخفاء الرقم القومي وفق صلاحية المستخدم.');
      } else if(!selection.ambiguous.length) {
        lines.push('عدد الموردين المسجلين: '+(suppliers||[]).length+'. اكتب اسم المورد أو كوده أو رقم هاتفه لعرض ملفه الكامل.');
      }
    }
    if(asksProduct){
      const [products,units,suppliers]=await Promise.all([readLocalStore('products'),readLocalStore('units'),readLocalStore('suppliers')]);
      const matched=(products||[]).map(p=>{
        const productUnits=(units||[]).filter(u=>Number(u.productId)===Number(p.id));
        const tokens=[p.code,p.brand,p.type,p.year,p.cc,...productUnits.flatMap(u=>[u.type,u.motor,u.chassis,u.model])].map(normalizeCustomerLookup).filter(v=>v.length>=3);
        const score=tokens.reduce((best,v)=>q.includes(v)?Math.max(best,v.length):best,0);
        return {p,productUnits,score};
      }).filter(x=>x.score).sort((a,b)=>b.score-a.score);
      const selection=resolveEntityMatches(matched);
      if(selection.ambiguous.length){
        lines.push('وجدت أكثر من موديل أو صنف مطابق. حدّد الصنف بكود الموديل أو الشاسيه أو رقم الموتور: '+
          selection.ambiguous.slice(0,8).map(item=>(item.p.brand||'صنف')+' '+(item.p.year||'')+' '+(item.p.cc||'')+' — '+(item.p.code||'بدون كود')).join(' | '));
      }else if(selection.match){
        const {p,productUnits}=selection.match,supplier=(suppliers||[]).find(s=>Number(s.id)===Number(p.supplierId));
        lines.push('بيانات الصنف: '+(p.brand||'—')+' '+(p.year||'')+' '+(p.cc||''),
          'النوع: '+(p.type||productUnits.find(u=>u.type)?.type||'غير محدد'),
          'الكود: '+(p.code||'—')+' | السعر المسجل: '+money(p.price)+' | المورد: '+(supplier?.name||'—'),
          'إجمالي الوحدات: '+productUnits.length+' | المتاح: '+productUnits.filter(u=>u.status==='متاح').length+' | المباع/غير المتاح: '+productUnits.filter(u=>u.status!=='متاح').length);
        for(const unit of productUnits.slice(0,20))
          lines.push('• '+(unit.chassis||unit.chassisNumber||'بدون شاسيه')+' | موتور '+(unit.motor||unit.motorNumber||'—')+' | '+(unit.branch||'—')+' | '+(unit.status||'—'));
      }else if(!selection.ambiguous.length) lines.push('عدد موديلات المخزون: '+(products||[]).length+'، وعدد الوحدات: '+(units||[]).length+'. اكتب كود الموديل أو الشاسيه أو رقم الموتور لعرض السجل.');
    }
    if(asksPurchase){
      const [purchases,purchaseItems,units,products,suppliers,dues]=await Promise.all([
        readLocalStore('purchases'),readLocalStore('purchase_items'),readLocalStore('units'),
        readLocalStore('products'),readLocalStore('suppliers'),readLocalStore('supplier_dues')
      ]);
      const matches=(purchases||[]).map(p=>{
        const supplier=(suppliers||[]).find(s=>Number(s.id)===Number(p.supplierId));
        const tokens=[p.invoiceNo,p.code,p.id,supplier?.name,supplier?.code].map(normalizeCustomerLookup).filter(v=>v.length>=3);
        return {p,supplier,score:tokens.reduce((best,v)=>q.includes(v)?Math.max(best,v.length):best,0)};
      }).filter(x=>x.score).sort((a,b)=>b.score-a.score);
      const selection=resolveEntityMatches(matches);
      if(selection.ambiguous.length){
        lines.push('وجدت أكثر من فاتورة شراء مطابقة. حدّد رقم الفاتورة أو كودها: '+
          selection.ambiguous.slice(0,8).map(item=>(item.p.invoiceNo||item.p.code||item.p.id)+' — '+(item.supplier?.name||'مورد غير محدد')).join(' | '));
      }else if(selection.match){
        const {p,supplier}=selection.match,due=(dues||[]).find(d=>Number(d.purchaseId)===Number(p.id));
        const rows=(purchaseItems||[]).filter(item=>Number(item.purchaseId)===Number(p.id));
        lines.push('فاتورة شراء: '+(p.invoiceNo||p.code||p.id)+' | المورد: '+(supplier?.name||'—'),
          'التاريخ: '+(p.date||p.createdAt||p.purchaseDate||'—')+' | الإجمالي: '+money(p.totalAmount),
          'المدفوع: '+money(due?.paidAmount??p.paidAmount)+' | المتبقي: '+money(due?Number(due.totalAmount)-Number(due.paidAmount):p.remainingAmount),
          'عدد الأصناف/القطع: '+rows.length);
        for(const item of rows.slice(0,20)){
          const unit=(units||[]).find(u=>Number(u.id)===Number(item.unitId));
          const product=(products||[]).find(prod=>Number(prod.id)===Number(unit?.productId));
          lines.push('• '+(product?.brand||'صنف')+' '+(product?.year||'')+' | شاسيه '+(unit?.chassis||'—')+' | موتور '+(unit?.motor||'—')+' | '+money(item.purchasePrice??item.price));
        }
      } else if(!selection.ambiguous.length) lines.push('عدد فواتير الشراء المسجلة: '+(purchases||[]).length+'. اكتب رقم الفاتورة أو اسم المورد لعرض تفاصيلها.');
    }

    if (asksSales) {
      const [sales, customers, units, products, installments, transactions, saleGuarantors, guarantors] = await Promise.all([
        readLocalStore('sales'), readLocalStore('customers'), readLocalStore('units'),
        readLocalStore('products'), readLocalStore('installments'), readLocalStore('transactions'),
        readLocalStore('sale_guarantors'), readLocalStore('guarantors')
      ]);
      const customerMap = new Map((customers || []).map(row => [Number(row.id), row]));
      const unitMap = new Map((units || []).map(row => [Number(row.id), row]));
      const productMap = new Map((products || []).map(row => [Number(row.id), row]));
      const guarantorMap = new Map((guarantors || []).map(row => [Number(row.id), row]));
      const candidates = (sales || []).map(sale => {
        const customer = customerMap.get(Number(sale.customerId || sale.customer_id)) || {};
        const unit = unitMap.get(Number(sale.unitId || sale.unit_id));
        const product = unit ? productMap.get(Number(unit.productId || unit.product_id)) || {} : {};
        const invoiceDigits = String(sale.invoiceNo || '').replace(/\D/g, '');
        const values = [sale.invoiceNo, invoiceDigits, sale.code, sale.id, customer.name, customer.code,
          unit && (unit.chassis || unit.chassisNumber), unit && (unit.motor || unit.motorNumber),
          product.brand, product.model].map(normalizeCustomerLookup).filter(value => value.length >= 3);
        return { sale, customer, unit, product, score: values.reduce((best, value) =>
          q.includes(value) ? Math.max(best, value.length) : best, 0) };
      }).filter(item => item.score > 0);
      const selection = resolveEntityMatches(candidates);
      if (selection.ambiguous.length) {
        lines.push('وجدت أكثر من فاتورة بيع مطابقة. حدّد رقم الفاتورة أو كود العميل: ' +
          selection.ambiguous.slice(0, 8).map(item =>
            (item.sale.invoiceNo || item.sale.id) + ' — ' + (item.customer.name || 'عميل غير محدد')).join(' | '));
      } else if (selection.match) {
        const item = selection.match;
        const sale = item.sale;
        const saleId = Number(sale.id);
        const schedule = (installments || []).filter(row => Number(row.saleId || row.sale_id) === saleId)
          .sort((a, b) => Number(a.installmentNumber) - Number(b.installmentNumber));
        const scheduleIds = new Set(schedule.map(row => Number(row.id)));
        const linked = (transactions || []).filter(tx =>
          Number(tx.saleId || tx.sale_id) === saleId ||
          scheduleIds.has(Number(tx.installmentId || tx.installment_id)) ||
          (scheduleIds.has(Number(tx.refId || tx.ref_id)) && ['قسط شهري', 'عكس تحصيل قسط'].includes(String(tx.category || ''))));
        const paidCount = schedule.filter(row =>
          String(row.status || '').toLowerCase() === 'paid' ||
          Number(row.paidAmount || 0) >= Number(row.amount || 0)).length;
        const netCollected = linked.reduce((sum, tx) => {
          const type = String(tx.type || tx.transactionType || '');
          const category = String(tx.category || '');
          const amount = Math.max(0, Number(tx.amount) || 0);
          if (type === 'قبض' && ['مبيعات كاش', 'مقدم قسط', 'قسط شهري'].includes(category)) return sum + amount;
          if (type === 'صرف' && (['عكس تحصيل قسط', 'عكس مقدم بيع', 'رد مقدم بيع', 'مرتجع تحصيل', 'استرداد عميل'].includes(category) || String(tx.sourceKind || tx.source_kind || '') === 'sale-initial-payment-reversal')) return sum - amount;
          return sum;
        }, 0);
        const linesForSale = [
          'ملف فاتورة البيع — معرض البكري',
          'رقم الفاتورة: ' + (sale.invoiceNo || sale.id) + ' | النوع: ' + (sale.type === 'installment' ? 'تقسيط' : 'نقدي'),
          'العميل: ' + (item.customer.name || '—') + ' | كود العميل: ' + (item.customer.code || '—'),
          'هاتف العميل: ' + (admin ? decryptCustomerValue(item.customer.phone) || '—' : (item.customer.phone ? 'محجوب حسب الصلاحية' : '—')),
          'التاريخ: ' + (sale.saleDate || sale.date || '—') + ' | الفرع: ' + (sale.branch || '—'),
          'المنتج: ' + ([item.product.brand, item.product.model, item.product.year, item.product.cc, item.unit && item.unit.model].filter(Boolean).join(' ') || '—'),
          'الشاسيه: ' + (item.unit && (item.unit.chassis || item.unit.chassisNumber) || '—') +
            ' | الموتور: ' + (item.unit && (item.unit.motor || item.unit.motorNumber) || '—'),
          'قيمة البيع: ' + money(sale.salePrice || sale.totalAmount) + ' | المقدم: ' + money(sale.downpayment) +
            ' | المتبقي المسجل: ' + money(sale.remainingAmount),
          'صافي المقبوضات والعكوسات المرتبطة: ' + money(netCollected),
          'عدد الأقساط: ' + schedule.length + ' | المكتمل: ' + paidCount + ' | المتبقي: ' + Math.max(0, schedule.length - paidCount)
        ];
        if (admin) {
          const links = (saleGuarantors || []).filter(row => Number(row.saleId || row.sale_id) === saleId);
          const printed = new Set();
          for (const link of links) {
            const guarantor = guarantorMap.get(Number(link.guarantorId || link.guarantor_id)) || {};
            const name = guarantor.name || guarantor.fullName || link.name || link.guarantorName || '—';
            const phone = decryptCustomerValue(guarantor.phone || guarantor.mobile || link.phone || link.guarantorPhone);
            const key = normalizeCustomerLookup(phone || name);
            if (key) printed.add(key);
            linesForSale.push('الضامن: ' + name + ' | الهاتف: ' + (phone || '—') +
              ' | الصلة: ' + (link.relationship || link.rel || guarantor.relationship || '—'));
          }
          if (!links.length) {
            for (let slot = 1; slot <= 3; slot++) {
              const name = sale['g' + slot + '_name'];
              const phone = decryptCustomerValue(sale['g' + slot + '_phone']);
              const key = normalizeCustomerLookup(phone || name);
              if (!name && !phone) continue;
              if (key && printed.has(key)) continue;
              if (key) printed.add(key);
              linesForSale.push('الضامن ' + slot + ': ' + (name || '—') + ' | الهاتف: ' + (phone || '—'));
            }
          }
        }
        for (const row of schedule.slice(0, 30)) {
          const paid = Math.max(0, Number(row.paidAmount || (row.status === 'paid' ? row.amount : 0)) || 0);
          linesForSale.push('• قسط ' + (row.installmentNumber || '—') + ' | القيمة ' + money(row.amount) +
            ' | المسدد ' + money(paid) + ' | المتبقي ' + money(Math.max(0, Number(row.amount) - paid)) +
            ' | الموعد ' + (row.dueDate || '—') + ' | ' + (row.status || '—'));
        }
        for (const tx of linked.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 12)) {
          linesForSale.push('• حركة ' + (tx.code || tx.id) + ' | ' + (tx.date || '—') + ' | ' +
            (tx.type || '—') + ' | ' + (tx.category || '—') + ' | ' + money(tx.amount));
        }
        lines.push(...linesForSale);
      } else {
        const today = new Date().toISOString().slice(0, 10);
        const todayOnly = /(?:اليوم|النهارده|النهاردة)/.test(raw);
        const rows = (sales || []).filter(row => !todayOnly ||
          String(row.saleDate || row.date || '').slice(0, 10) === today);
        const total = rows.reduce((sum, row) => sum + Math.max(0, Number(row.salePrice || row.totalAmount) || 0), 0);
        const debt = rows.reduce((sum, row) => sum + Math.max(0, Number(row.remainingAmount) || 0), 0);
        lines.push((todayOnly ? 'ملخص مبيعات اليوم ' + today : 'ملخص المبيعات المسجلة') +
          ': عدد الفواتير ' + rows.length + ' | قيمة البيع ' + money(total) + ' | المتبقي ' + money(debt));
        for (const row of rows.slice().sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 10)) {
          const customer = customerMap.get(Number(row.customerId || row.customer_id)) || {};
          lines.push('• ' + (row.invoiceNo || row.id) + ' | ' + (customer.name || '—') + ' | ' +
            (row.type === 'installment' ? 'تقسيط' : 'نقدي') + ' | ' + money(row.salePrice || row.totalAmount) +
            ' | ' + (row.saleDate || row.date || '—'));
        }
        lines.push('اكتب رقم الفاتورة أو اسم العميل لعرض تفاصيل فاتورة بعينها.');
      }
    }

    if (asksSupplierReturns) {
      const [purchases, suppliers, transactions] = await Promise.all([
        readLocalStore('purchases'), readLocalStore('suppliers'), readLocalStore('transactions')
      ]);
      const supplierMap = new Map((suppliers || []).map(row => [Number(row.id), row]));
      const returns = (purchases || []).flatMap(purchase =>
        (Array.isArray(purchase.returnHistory) ? purchase.returnHistory : [])
          .filter(row => String(row.returnStatus || '') === 'committed')
          .map(row => ({ purchase, row, supplier: supplierMap.get(Number(purchase.supplierId)) || {} }))
      );
      const matches = returns.map(item => {
        const tokens = [item.purchase.invoiceNo, item.purchase.purchaseNumber, item.purchase.code,
          item.supplier.name, item.row.returnNumber, item.row.id]
          .map(normalizeCustomerLookup).filter(value => value.length >= 3);
        return { ...item, score: tokens.reduce((best, value) =>
          q.includes(value) ? Math.max(best, value.length) : best, 0) };
      }).filter(item => item.score > 0);
      if (matches.length) {
        const selection = resolveEntityMatches(matches);
        if (selection.ambiguous.length) {
          lines.push('وجدت أكثر من مرتجع مشتريات مطابق. حدّد رقم فاتورة الشراء أو رقم المرتجع: ' +
            selection.ambiguous.slice(0, 8).map(item =>
              (item.row.returnNumber || item.row.id) + ' — ' +
              (item.purchase.invoiceNo || item.purchase.id) + ' — ' + (item.supplier.name || 'مورد')).join(' | '));
        } else if (selection.match) {
          const item = selection.match;
          const purchase = item.purchase;
          const row = item.row;
          lines.push(
            'مرتجع مشتريات: ' + (row.returnNumber || row.id) +
              ' | فاتورة الشراء: ' + (purchase.invoiceNo || purchase.purchaseNumber || purchase.id),
            'المورد: ' + (item.supplier.name || '—') + ' | التاريخ: ' + (row.date || '—') +
              ' | الحالة: ' + (row.returnStatus || '—'),
            'إجمالي المرتجع: ' + money(row.amount) +
              ' | رد نقدي للخزنة: ' + money(row.cashRefund) +
              ' | تخفيض مديونية المورد: ' + money(row.dueOffset),
            'القطع المرتجعة: ' + (row.returnedItemIds || []).length +
              ' | الوحدات المرتجعة: ' + (row.returnedUnitIds || []).length
          );
          const refund = (transactions || []).find(tx =>
            String(tx.sourceKind || '') === 'purchase_return_cash_refund' &&
            String(tx.sourceId || '') === String(row.id));
          if (refund) {
            lines.push('سند الرد النقدي: ' + (refund.code || refund.id) +
              ' | المبلغ: ' + money(refund.amount) + ' | التاريخ: ' + (refund.date || '—'));
          }
        }
      } else {
        const total = returns.reduce((sum, item) => sum + Math.max(0, Number(item.row.amount) || 0), 0);
        const cash = returns.reduce((sum, item) => sum + Math.max(0, Number(item.row.cashRefund) || 0), 0);
        const offset = returns.reduce((sum, item) => sum + Math.max(0, Number(item.row.dueOffset) || 0), 0);
        lines.push('مرتجعات المشتريات المعتمدة: ' + returns.length +
          ' | إجمالي المرتجع: ' + money(total) + ' | رد نقدي: ' + money(cash) +
          ' | تخفيض مديونية: ' + money(offset));
        lines.push('اكتب رقم فاتورة الشراء أو رقم المرتجع لعرض حركة محددة.');
      }
    }
    if(asksTreasury){
      const transactions=await readLocalStore('transactions');
      const reverse=/مرتجع|عكوسات/.test(raw);
      const asksClosingBalance=/(?:رصيد|الموجود|كام|كم|متبقي|الإجمالي)/.test(raw);
      if(asksClosingBalance&&!reverse){
        const purchases=await readLocalStore('purchases');
        const metrics=typeof window.BakryLiveMetrics?.calculateTreasury==='function'
          ? window.BakryLiveMetrics.calculateTreasury(transactions||[],purchases||[])
          : null;
        if(metrics&&Number.isFinite(Number(metrics.cashBalance))&&
            Number.isFinite(Number(metrics.bankBalance))&&Number.isFinite(Number(metrics.safeBalance))){
          lines.push('الرصيد الحالي من دفتر الخزينة المعتمد',
            'النقدية: '+money(metrics.cashBalance)+' | البنك: '+money(metrics.bankBalance)+' | إجمالي الخزينة: '+money(metrics.safeBalance),
            'تم احتساب الرصيد من كامل الحركات المسجلة مع فصل النقدية عن البنك، وليس من نتائج بحث جزئية.');
        }else{
          lines.push('تعذر حساب الرصيد الختامي من محرك دفتر الخزينة المعتمد؛ لم نقدر الرصيد من إجمالي القبض والصرف.');
        }
      }else{
        const subset=(transactions||[]).filter(tx=>!reverse||/(?:مرتجع|عكس|استرداد)/.test(String(tx.category||'')+' '+String(tx.description||'')));
        const querySubset=q.length>7?subset.filter(tx=>[tx.code,tx.category,tx.description,tx.date,tx.user].map(normalizeCustomerLookup).some(v=>v.length>2&&q.includes(v))):subset;
        const chosen=querySubset.length?querySubset:subset;
        const income=chosen.filter(tx=>String(tx.type||tx.transactionType)==='قبض').reduce((sum,tx)=>sum+Math.max(0,Number(tx.amount)||0),0);
        const expense=chosen.filter(tx=>String(tx.type||tx.transactionType)==='صرف').reduce((sum,tx)=>sum+Math.max(0,Number(tx.amount)||0),0);
        lines.push(reverse?'حركات المرتجعات والعكوسات المسجلة':'ملخص حركات الخزينة',
          'عدد الحركات: '+chosen.length+' | إجمالي القبض: '+money(income)+' | إجمالي الصرف: '+money(expense)+' | صافي الحركات المعروضة: '+money(income-expense));
        for(const tx of chosen.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,15))
          lines.push('• '+(tx.code||tx.id)+' | '+(tx.date||'—')+' | '+(tx.type||'—')+' | '+(tx.category||'—')+' | '+money(tx.amount)+' | '+(tx.description||''));
        lines.push('الأرقام هنا إجمالي الحركات المعروضة وليست بالضرورة رصيد الخزينة الختامي.');
      }
    }
    if(asksBranch){
      const [branches,sales,units]=await Promise.all([readLocalStore('branches'),readLocalStore('sales'),readLocalStore('units')]);
      lines.push('الفروع المسجلة: '+(branches||[]).length);
      for(const branch of branches||[]){
        const name=branch.name||branch.branchName||branch.title||'فرع';
        const branchSales=(sales||[]).filter(s=>String(s.branch||'')===String(name));
        const branchUnits=(units||[]).filter(u=>String(u.branch||'')===String(name));
        lines.push('• '+name+' | مبيعات '+branchSales.length+' | وحدات مخزون '+branchUnits.length);
      }
    }
    if(asksCases){
      const records=await readLocalStore('cases_records');
      const matches=(records||[]).map(row=>{
        const values=[row.personName,row.nationalId,row.caseNumber,row.linkedLabel].map(normalizeCustomerLookup).filter(v=>v.length>=3);
        return {row,score:values.reduce((best,value)=>q.includes(value)?Math.max(best,value.length):best,0)};
      }).filter(x=>x.score).sort((a,b)=>b.score-a.score);
      if(matches.length){
        for(const {row} of matches.slice(0,12)){
          lines.push('ملف قضية: '+(row.caseNumber||'—')+' | الاسم: '+(row.personName||'—'),
            'الصفة: '+(row.partyType==='guarantor'?'ضامن':'عميل')+' | الربط: '+(row.linkedLabel||'—'),
            'رقم السجل المرتبط: '+(row.linkedPersonId||row.linkedCustomerId||'—')+' | تاريخ التحديث: '+(row.updatedAt||row.createdAt||'—'));
        }
      } else lines.push('عدد القضايا المسجلة: '+(records||[]).length+'. اكتب اسم الشخص أو رقم القضية للبحث.');
    }
    if(asksOutgoing){
      const records=await readLocalStore('outgoing_records');
      const matches=(records||[]).map(row=>{
        const values=[row.name,row.nid,row.trader,row.licenseNumber,row.chassis,row.motor,row.outgoingNumber,row.authority].map(normalizeCustomerLookup).filter(v=>v.length>=3);
        return {row,score:values.reduce((best,value)=>q.includes(value)?Math.max(best,value.length):best,0)};
      }).filter(x=>x.score).sort((a,b)=>b.score-a.score);
      if(matches.length){
        for(const {row} of matches.slice(0,12))
          lines.push('سجل صادر رقم: '+(row.outgoingNumber||'—')+' | الاسم: '+(row.name||'—'),
            'التاجر: '+(row.trader||'—')+' | رقم الرخصة: '+(row.licenseNumber||'—')+' | الجهة: '+(row.authority||'—'),
            'الشاسيه: '+(row.chassis||'—')+' | الموتور: '+(row.motor||'—')+' | تاريخ الصدور: '+(row.issueDate||'—'));
      } else lines.push('عدد سجلات الصادر: '+(records||[]).length+'. اكتب الاسم أو رقم الصادر أو الشاسيه أو الموتور.');
    }
    if(asksPromises){
      const [notes,customers,sales]=await Promise.all([readLocalStore('collection_notes'),readLocalStore('customers'),readLocalStore('sales')]);
      const customerMap=new Map((customers||[]).map(row=>[Number(row.id),row]));
      const salesMap=new Map((sales||[]).map(row=>[Number(row.id),row]));
      const promises=(notes||[]).filter(row=>row.noteType==='payment-promise').map(row=>{
        const customer=customerMap.get(Number(row.customerId))||{};
        const sale=salesMap.get(Number(row.saleId))||{};
        const values=[customer.name,row.customerName,sale.invoiceNo,row.promisedDate,row.status].map(normalizeCustomerLookup).filter(v=>v.length>=3);
        const score=values.reduce((best,value)=>q.includes(value)?Math.max(best,value.length):best,0);
        return {row,customer,sale,score};
      }).filter(x=>x.score).sort((a,b)=>String(b.row.promisedDate||'').localeCompare(String(a.row.promisedDate||'')));
      if(promises.length){
        for(const item of promises.slice(0,12)){
          const {row,customer,sale}=item;
          lines.push('وعد سداد: '+(customer.name||row.customerName||'—')+' | الفاتورة: '+(sale.invoiceNo||row.saleId||'—'),
            'المبلغ المتعهد به: '+money(row.amount)+' | الموعد: '+(row.promisedDate||'—')+' '+(row.promisedTime||''),
            'الحالة: '+(row.status||'—')+' | ملاحظات: '+(row.note||row.notes||'—'));
        }
      } else lines.push('لا توجد وعود سداد مطابقة. إجمالي الوعود المسجلة: '+(notes||[]).filter(row=>row.noteType==='payment-promise').length);
    }
    if(asksAudit){
      if(!admin){
        lines.push('سجل العمليات متاح للمدير فقط. لا أستطيع عرض تفاصيل نشاط المستخدمين بهذه الصلاحية.');
      }else{
        const logs=await readLocalStore('audit_logs');
        const ordered=(logs||[]).slice().sort((a,b)=>String(b.timestamp||b.date||b.createdAt||'').localeCompare(String(a.timestamp||a.date||a.createdAt||''))).slice(0,20);
        for(const row of ordered)
          lines.push('عملية: '+(row.action||row.activity||row.event||'—')+' | المستخدم: '+(row.user||row.role||'غير محدد'),
            'التاريخ: '+(row.timestamp||row.date||row.createdAt||'—')+' | التفاصيل: '+(row.details||row.description||'—'));
        lines.push('هذا سجل تدقيق للقراءة فقط؛ لا يحتوي على كلمات مرور أو مفاتيح ترخيص.');
      }
    }
    if(!lines.length) return null;
    lines.push('البيانات قراءة فقط من قاعدة SQLite المحلية؛ لم يتم تنفيذ أي تعديل.');
    return lines.join('\n');
  }
  function formatLocalAnswerForQuestion(question, answer) {
    const raw = String(question || '');
    const text = String(answer || '').trim();
    if (!text || /(?:كل البيانات|البيانات الكاملة|كامل البيانات|تفاصيل كاملة|الملف كامل|كل التفاصيل)/.test(raw)) return text;
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const pick = patterns => lines.find(line => patterns.some(pattern => pattern.test(line))) || '';
    const field = (line, label) => {
      const match = String(line || '').match(new RegExp(label + '\\s*[:：]\\s*([^|]+)', 'i'));
      return match ? match[1].trim() : '';
    };
    if (/(?:رقم الموبايل|رقم موبايل|موبايله|رقم الهاتف|رقم هاتف|رقم التليفون|رقم تليفون|الموبايل|الهاتف|التليفون|تليفونه)/.test(raw)) {
      const line = pick([/الهاتف|الموبايل|التليفون/]);
      const value = field(line, '(?:رقم\\s*)?(?:هاتف|الهاتف|موبايل|الموبايل|التليفون)');
      return value ? 'رقم الهاتف: ' + value : (line || 'لم أجد رقم هاتف مسجلًا لهذا السجل.');
    }
    if (/(?:عنوانه|عنوانها|العنوان|عنوان|محل السكن|مكان السكن)/.test(raw)) {
      const line = pick([/العنوان|السكن/]);
      const value = field(line, '(?:محل\\s+)?(?:الإقامة|السكن|العنوان)');
      return value ? 'العنوان: ' + value : (line || 'لم أجد عنوانًا مسجلًا لهذا السجل.');
    }
    if (/(?:الشاسيه|رقم الشاسيه|الموتور|رقم الموتور)/.test(raw) && !/(?:مورد|المورد)/.test(raw)) {
      const line = pick([/الشاسيه|الموتور/]);
      if (line) return line.replace(/^.*?(الشاسيه|الموتور)/, '$1');
    }
    if (/(?:عليه كام قسط|فاضل كام قسط|متبقي كام قسط|عدد الأقساط المتبقية|عدد الاقساط المتبقية)/.test(raw)) {
      const line = pick([/عدد الأقساط|عدد الاقساط/]);
      const match = line.match(/المتبقي\s*[:：]\s*(\d+)/);
      return match ? 'عدد الأقساط المتبقية: ' + match[1] + ' قسط.' : (line || 'لم أجد جدول أقساط لهذا السجل.');
    }
    if (/(?:قيمة القسط|القسط الشهري|القسط كام|القسط بكام)/.test(raw)) {
      const line = pick([/القسط|قيمة القسط/]);
      return line || 'لم أجد قيمة القسط في البيانات المسجلة.';
    }
    if (/(?:المتبقي|فاضل|باقي|عليه كام|مديون|المديونية|المستحق)/.test(raw)) {
      const line = pick([/إجمالي المتبقي|المتبقي المسجل|المتبقي المستحق|المتبقي على|المديونية المتبقية|المبلغ المستحق/]);
      if (line) return line.replace(/^.*?(إجمالي المتبقي|المتبقي المسجل|المتبقي المستحق|المتبقي على|المديونية المتبقية|المبلغ المستحق)/, '$1');
    }
    if (/(?:آخر قسط|اخر قسط|تاريخ آخر سداد|اخر سداد)/.test(raw)) {
      const line = pick([/آخر سداد|اخر سداد|تاريخ السداد|تاريخ التحصيل/]);
      return line || 'لم أجد تاريخ سداد مسجلًا لهذا السجل.';
    }
    return text;
  }

  async function queryLocalUnitSupplierAnswer(question) {
    const raw = String(question || '');
    if (!/(?:مورد|المورد|الموردين)/.test(raw) || !/(?:شاسيه|الشاسيه|موتور|الموتور)/.test(raw)) return null;
    await MotoDB.ensureReady();
    const [units, products, purchases, purchaseItems, suppliers] = await Promise.all([
      readLocalStore('units'), readLocalStore('products'), readLocalStore('purchases'),
      readLocalStore('purchase_items'), readLocalStore('suppliers')
    ]);
    const q = normalizeCustomerLookup(raw);
    const candidates = [];
    for (const unit of units || []) {
      const chassis = normalizeCustomerLookup(unit.chassis || unit.chassisNumber || '');
      const motor = normalizeCustomerLookup(unit.motor || unit.motorNumber || '');
      const matched = [chassis, motor].filter(value => value.length >= 4 && q.includes(value));
      if (!matched.length) continue;
      const product = (products || []).find(row => Number(row.id) === Number(unit.productId || unit.product_id)) || {};
      const linkedItems = (purchaseItems || []).filter(item =>
        Number(item.unitId || item.unit_id) === Number(unit.id) ||
        (chassis && normalizeCustomerLookup(item.chassis || item.chassisNumber || '') === chassis) ||
        (motor && normalizeCustomerLookup(item.motor || item.motorNumber || '') === motor)
      );
      const linkedPurchases = linkedItems.map(item =>
        (purchases || []).find(purchase => Number(purchase.id) === Number(item.purchaseId || item.purchase_id))
      ).filter(Boolean);
      const supplierIds = new Set([
        unit.supplierId, unit.supplier_id, product.supplierId, product.supplier_id,
        ...linkedPurchases.map(purchase => purchase.supplierId || purchase.supplier_id)
      ].map(Number).filter(value => Number.isFinite(value) && value > 0));
      const supplierRows = [...supplierIds].map(id => (suppliers || []).find(row => Number(row.id) === id)).filter(Boolean);
      candidates.push({unit, product, linkedPurchases, supplierRows, score: Math.max(...matched.map(value => value.length))});
    }
    candidates.sort((a,b) => b.score - a.score);
    if (!candidates.length) return 'لم أجد رقم شاسيه أو موتور مطابقًا في سجلات المخزون المحلية.';
    const best = candidates.filter(item => item.score === candidates[0].score);
    if (best.length > 1) return 'وجدت أكثر من وحدة مطابقة. اكتب رقم الشاسيه أو الموتور كاملًا لتحديد المورد بدقة.';
    const item = best[0];
    const unique = new Map();
    for (const supplier of item.supplierRows) unique.set(Number(supplier.id), supplier);
    if (!unique.size) return 'وجدت الوحدة، لكن لم أجد ارتباط مورد موثقًا لها في بيانات الشراء أو المخزون.';
    const rows = [...unique.values()];
    if (rows.length === 1) {
      const supplier = rows[0];
      const invoices = item.linkedPurchases.map(purchase => purchase.invoiceNo || purchase.purchaseNumber || purchase.id).filter(Boolean);
      return 'المورد: ' + (supplier.name || 'غير محدد') +
        (invoices.length ? '\nفاتورة الشراء: ' + [...new Set(invoices)].join('، ') : '') +
        '\nالشاسيه: ' + (item.unit.chassis || item.unit.chassisNumber || '—') +
        ' | الموتور: ' + (item.unit.motor || item.unit.motorNumber || '—');
    }
    return 'الموردون المرتبطون بهذه الوحدة:\n' + rows.map(row => '• ' + (row.name || 'مورد غير محدد')).join('\n');
  }

  async function queryLocalProgramAnswer(question) {
    const rawAnswer = await queryLocalUnitSupplierAnswer(question)
      || await queryLocalGuarantorAnswer(question)
      || await queryLocalCustomerAnswer(question)
      || await queryLocalProgramEntityAnswer(question);
    return rawAnswer ? formatLocalAnswerForQuestion(question, rawAnswer) : null;
  }
  function explicitlyGeneralQuestion(question) {
    let q = String(question || '').normalize('NFKC').toLocaleLowerCase('ar-EG');
    q = q.replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا');
    const withoutStoreData = /(?:بدون|من غير|دون)\s+(?:(?:استخدام|الاستناد\s+الى|الرجوع\s+الى|الاعتماد\s+على)\s+)?(?:بيانات|معلومات|ارقام)(?:\s+(?:مبيعات\s+)?المعرض)?|سؤال عام|معلومات عامة/.test(q);
    const conceptualDifference = /(?:ما|ايه)\s+الفرق\s+بين|الفرق\s+بين/.test(q);
    const explicitStoreDetail = /(?:في المعرض|عندنا|بيانات|ارقام|عدد|كم|كام|اسم العميل|اسم المورد|رصيد|متبقي|محمود|محمد|احمد|أحمد|عميل|فاتورة|رقم الفاتورة)/.test(q);
    return withoutStoreData || (conceptualDifference && !explicitStoreDetail);
  }
  function needsShowroomContext(question) {
    let q = String(question || '').normalize('NFKC').toLocaleLowerCase('ar-EG');
    q = q.replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا');
    if (explicitlyGeneralQuestion(q)) return false;
    const sectionHelp = /(?:اشرح|وضح|كيف|ازاي|طريقة|وظيفة|قسم|صفحة|فين|اين|أين)/.test(q);
    const sectionDataDetail = /(?:كم|كام|عدد|اجمالي|قيمة|رصيد|متبقي|مديون|مستحق|رقم|هاتف|اسم العميل|بيانات|تفاصيل|ملف|فاتورة|محمود|محمد|احمد|أحمد|دفع|سدد|اشترى|تحصيل)/.test(q);
    if (sectionHelp && !sectionDataDetail) return false;
    const explicitContext = /(?:المعرض|عندنا|عندي|في النظام|في البرنامج|مسجل(?:ة)?|بيانات العميل|بيانات المعرض|بيانات الضامن|ملف العميل|ملف المورد|بياناته|بياناتها|حسابه|حسابها|ملفه|ملفها|عقده|عقدها|أقساطه|اقساطه|مبيعاته|رصيده|تاريخه)/.test(q);
    const dataIntent = /(?:كم|كام|هل|فيه|موجود|موجوده|متوفر|متوفرة|متاح|متاحة|عندك|عندي|عايز اعرف|عاوز اعرف|عدد|اجمالي|إجمالي|قيمة|رصيد|متبقي|مديون|مستحق|متاخر|متأخر|متعثر|تعثر|مين|من هو|ما اسم|اسم العميل|اسم المورد|اسم الضامن|اسم الفرع|رقم|هاتف|تليفون|موبايل|عنوان|العنوان|الرقم القومي|هات|هاتلي|جيبلي|اعرض|وريني|ابحث|دور على|كشف|تقرير|ملخص|حساب|احصاء|احصائيات|تفاصيل|بيانات|معلومات|ملف|حركة|الحركات|اخر|آخر|احدث|أحدث|دفع|سدد|سدّد|اشترى|بيع|اشترى|سداد)/.test(q);
    const businessData = /(?:عميل|عملاء|مبيعات|بيع|اشترى|شراء|تقسيط|قسط|اقساط|أقساط|سداد|تحصيل|مورد|مشتريات|فاتورة|مخزون|موديل|دراجة|موتوسيكل|قطع|قطعة|وحدة|خزينة|خزنة|البنك|بنك|نقدية|قبض|صرف|ضامن|كفيل|فرع|فروع|شاسيه|موتور|مرتجع|عكوسات|سند|قضية|قضايا|الصادر|رقم صادر|صادر|وعد سداد|وعود السداد|مستحقات|متعثر|تعثر|سجل العمليات|سجل النشاط|هاتف|موبايل|تليفون|العنوان|عنوان|رقم قومي)/.test(q);
    const namedRecord = /(?:العميل|عميل|الضامن|ضامن|المورد|مورد|القضية|قضية|الصادر|رقم صادر|كود|رقم|فاتورة|الشاسيه|شاسيه|الموتور|موتور)\s+[\u0621-\u064A\d]/.test(q);
    const namedPersonDataQuestion = /(?:^|\s)[\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,}){0,3}\s+(?:دفع|دفعته|سدد|سدّد|سداد|عليه|عليها|عنده|عندها|له|لها|معاه|معاها|اشترى|اشترت|امتى|متى|بياناته|بياناتها|حسابه|حسابها|عقده|عقدها|اقساطه|اقساطها|مبيعاته|رصيده|اخر قسط|آخر قسط)/.test(q);
    return explicitContext || namedRecord || namedPersonDataQuestion || (dataIntent && businessData);
  }
  function isFollowUpQuestion(question) {
    let q = String(question || '').normalize('NFKC').toLocaleLowerCase('ar-EG').trim();
    q = q.replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا');
    return /^(?:طيب|طب|كمان|وماذا عن|وبالنسبة|وضح(?:لي)?|اشرح(?:لي)?|ليه|لماذا|اكمل|كمل|كمّل|هو ده|هي دي|ده|دي|ذلك)(?:\s|[؟?!.,]|$)/.test(q)
      || (/^(?:ممكن|يعني)\b/.test(q) && /(?:اكتر|اكثر|توضح|تكمل|تفصل|ليه)/.test(q));
  }
  // A bare name is a customer lookup only after the assistant requested the
  // name to resolve a prior showroom-data question.
  function isCustomerNameFollowUp(question) {
    const recent = messages.slice(-4);
    const lastAssistant = [...recent].reverse().find(item => item.role === 'assistant');
    const previousUser = [...recent].reverse().find(item => item.role === 'user');
    if (!lastAssistant || !previousUser) return false;
    const clarificationAsked = /(?:اكتب اسم العميل|اسم العميل أو كود العميل|حدّد العميل|حدد العميل|اكتب الاسم كما هو مسجل|رقم هاتفه)/.test(String(lastAssistant.text || ''));
    if (!clarificationAsked || !needsShowroomContext(previousUser.text || '')) return false;
    const words = normalizedArabicWords(question);
    if (words.length < 2 || words.length > 5) return false;
    return words.every(word => /^[\u0600-\u06FF]+$/.test(word))
      && !words.some(word => /^(?:العميل|عميل|بيانات|بياناته|حسابه|عقده|عاوز|عايز|محتاج)$/.test(word));
  }

  const LOCAL_PAGE_GUIDE = Object.freeze({
    dashboard: 'لوحة التحكم: ملخص حركة المعرض ومؤشرات المبيعات والتحصيل والمخزون.',
    customers: 'إدارة العملاء: البحث عن العملاء وبيانات الاتصال والعقود وسجل التعاملات.',
    guarantors: 'إدارة الضامنين: بيانات الضامنين المرتبطين بعقود العملاء ومراجعة وسائل التواصل.',
    suppliers: 'إدارة الموردين: بيانات الموردين وفواتير الشراء والمديونيات والمدفوعات.',
    purchases: 'إدارة المشتريات: تسجيل فواتير الشراء وربط الموردين بالوحدات الداخلة للمخزون.',
    products: 'المخزون والمنتجات: تعريف الموديلات والأنواع ومتابعة الوحدات وأرقام الشاسيه والموتور.',
    sales: 'المبيعات: تسجيل البيع النقدي أو بالتقسيط ومراجعة الفواتير والعقود.',
    installments: 'الأقساط والتحصيل: متابعة جداول الاستحقاق والتحصيل والمتأخرات ووعود السداد.',
    accounting: 'الحسابات والخزينة: مراجعة سندات القبض والصرف وأرصدة النقدية والبنك ومستحقات الموردين.',
    reports: 'التقارير: استخراج ملخصات وتقارير المبيعات والعملاء والموردين والأقساط والخزينة.',
    'six-month-audit': 'جرد تجاوز 6 شهور: حصر العملاء والعقود التي لديها أقساط غير مسددة تأخر أولها ستة أشهر تقويمية أو أكثر.',
    'fully-paid-customers': 'العملاء المنتهية أقساطهم: العملاء الذين أتموا سداد عقد تقسيط واحد على الأقل.',
    'inventory-audit': 'الجرد الشامل: مراجعة الوحدات والموديلات والفروع وحالة المخزون.',
    'outgoing-register': 'رقم الصادر: متابعة سجلات الصادر وبيانات المركبات والتجار.',
    cases: 'القضايا: ربط ملفات القضايا بالعملاء والضامنين ومتابعة مستنداتها.',
    'customer-credit': 'الملف الائتماني: عرض تاريخ العميل والتزاماته وعقوده.',
    'unclassified-customers': 'العملاء غير المصنفين: مراجعة العملاء الذين لم يتم استكمال تصنيفهم وإدراجهم ضمن شرائح المتابعة المناسبة.',
    'guarantor-risk': 'مخاطر الضامنين: مراجعة العقود والمخاطر المرتبطة بالضمانات.',
    traffic: 'المرور: متابعة جوابات وإخطارات المرور المسجلة.',
    calculator: 'حاسبة التقسيط: حساب المقدم والزيادة وقيمة الأقساط ومدد السداد.',
    defaults: 'تقرير التعثر: مراجعة حالات التعثر والمتأخرات.',
    settings: 'الإعدادات: ضبط إعدادات التشغيل والنسخ الاحتياطي والربط المتاح.',
    audit: 'سجل العمليات: مراجعة العمليات الإدارية المسجلة حسب صلاحية المستخدم.'
  });
  function localInstallmentCalculation(question) {
    const raw = String(question || '');
    const normalized = normalizeIntentText(raw)
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
    const number = value => Number(String(value || '').replace(/,/g, ''));
    const moneyText = value => Number(value).toLocaleString('ar-EG', {maximumFractionDigits:2});
    const countFirst = normalized.match(/(\d+(?:\.\d+)?)\s*(?:قسط|اقساط|شهر|شهور).*?(?:كل قسط|القسط الواحد|قيمة القسط)\s*([\d,.]+)/);
    const amountFirst = normalized.match(/(?:كل قسط|القسط الواحد|قيمة القسط|القسط)\s*([\d,.]+).*?(?:عددهم|عدد|لمدة|على)\s*(\d+(?:\.\d+)?)\s*(?:قسط|اقساط|شهر|شهور)/);
    const divideMatch = normalized.match(/(?:اقسم|قسم|وزع|توزيع|المبلغ|مبلغ)\s*([\d,.]+).*?(?:على|علي)\s*(\d+(?:\.\d+)?)\s*(?:قسط|اقساط|شهر|شهور)/);
    if (/(?:قسط|اقساط|شهر|شهور)/.test(normalized)) {
      if (countFirst) {
        const count = number(countFirst[1]), each = number(countFirst[2]);
        if (count > 0 && each >= 0) return 'إجمالي قيمة ' + count + ' قسط × ' + moneyText(each) + ' ج.م = ' + moneyText(count * each) + ' ج.م.';
      }
      if (amountFirst) {
        const each = number(amountFirst[1]), count = number(amountFirst[2]);
        if (count > 0 && each >= 0) return 'إجمالي قيمة ' + count + ' قسط × ' + moneyText(each) + ' ج.م = ' + moneyText(count * each) + ' ج.م.';
      }
      if (divideMatch) {
        const total = number(divideMatch[1]), count = number(divideMatch[2]);
        if (count > 0 && total >= 0) return 'قيمة القسط الواحد = ' + moneyText(total / count) + ' ج.م (' + moneyText(total) + ' ج.م ÷ ' + count + ').';
      }
    }
    if (/(?:احسب|حساب|عملية حسابية|يساوي|ناتج)/.test(normalized)) {
      const match = raw
        .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
        .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
        .match(/[\d][\d\s,.]*\s*[+\-*/×÷]\s*[\d\s,.()+\-*/×÷]*/);
      if (match) {
        const tokens = match[0].replace(/,/g, '').replace(/[×]/g, '*').replace(/[÷]/g, '/')
          .match(/\d+(?:\.\d+)?|[()+\-*/]/g) || [];
        let cursor = 0;
        const factor = () => {
          const token = tokens[cursor++];
          if (token === '(') {
            const value = expression();
            if (tokens[cursor++] !== ')') throw new Error('parenthesis');
            return value;
          }
          if (token === '-') return -factor();
          if (token === '+') return factor();
          const value = Number(token);
          if (!Number.isFinite(value)) throw new Error('number');
          return value;
        };
        const term = () => {
          let value = factor();
          while (tokens[cursor] === '*' || tokens[cursor] === '/') {
            const operator = tokens[cursor++], next = factor();
            if (operator === '/' && next === 0) throw new Error('division');
            value = operator === '*' ? value * next : value / next;
          }
          return value;
        };
        const expression = () => {
          let value = term();
          while (tokens[cursor] === '+' || tokens[cursor] === '-') {
            const operator = tokens[cursor++], next = term();
            value = operator === '+' ? value + next : value - next;
          }
          return value;
        };
        try {
          const result = expression();
          if (cursor === tokens.length && Number.isFinite(result)) return 'الناتج الحسابي: ' + moneyText(result) + '.';
        } catch (_) { /* Invalid or incomplete expressions are not evaluated. */ }
      }
    }
    return null;
  }

  function localProgramHelpAnswer(question) {
    const q = normalizeIntentText(question);
    if (!/(?:اشرح|وضح|وظيفه|وظيفة|بتعمل ايه|بيعمل ايه|استخدم|ازاي|كيف|ما هي|ايه هي|معلومات عن)/.test(q)) return null;
    const page = visibleNavigationItems().sort((a,b) => b.label.length - a.label.length).find(item => {
      const label = item.label.replace(/^اداره /, '').trim();
      return label && (q.includes(item.label) || q.includes(label));
    });
    if (page && LOCAL_PAGE_GUIDE[page.route]) return LOCAL_PAGE_GUIDE[page.route];
    const guide = Object.entries(LOCAL_PAGE_GUIDE).find(([route]) => q.includes(normalizeIntentText(route.replace(/-/g,' '))));
    return guide ? guide[1] : null;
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
      if (!desktopAvailable()) node.textContent = 'المساعدة الأساسية تعمل محليًا؛ المحادثة التوليدية المدمجة متاحة في نسخة Windows EXE.';
      else if (engineStatus?.runtimeWarning) node.textContent = engineStatus.runtimeWarning;
      else if (engineStatus?.ready && engineStatus?.selectedModelTier === 'arabic-rag-small') node.textContent = 'نموذج Nawah العربي ومحرك الاستدلال المحلي مدمجان داخل البرنامج ويعملان دون إنترنت.';
      else if (engineStatus?.ready) node.textContent = 'المحرك والنموذج المحليان جاهزان. المساعد يعمل دون إنترنت.';
      else if (engineStatus?.runnerAvailable && !engineStatus?.modelAvailable) node.textContent = 'تم العثور على المحرك المدمج، لكن النموذج غير متاح داخل موارد هذا التثبيت.';
      else if (engineStatus?.device?.recommendedTier === 'rules-only') node.textContent = 'ذاكرة الجهاز المتاحة لا تكفي للمحادثة التوليدية؛ ستظل المساعدة الأساسية وبيانات SQLite متاحة.';
      else node.textContent = 'جارٍ التحقق من مكونات Bakry AI المدمجة في البرنامج.';
    }
    if (chatStatus) chatStatus.textContent = engineStatus?.ready
      ? 'المحادثة المحلية جاهزة دون إنترنت'
      : (engineStatus?.runnerAvailable ? 'محرك المساعد المدمج تم اكتشافه' : 'المساعدة المحلية الأساسية متاحة');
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
      panel.innerHTML = `<header class="bakry-ai-header"><div><span class="bakry-ai-header-icon"><i class="fa-solid fa-robot"></i></span><div><strong>Bakry AI</strong><small>مساعدك الشخصي · يعمل محليًا</small></div></div><button type="button" id="bakry-ai-close" aria-label="إغلاق">×</button></header><div id="bakry-ai-messages" class="bakry-ai-messages" aria-live="polite"></div><div id="bakry-ai-status" class="bakry-ai-status">المساعد المحلي جاهز</div><form id="bakry-ai-form" class="bakry-ai-form"><textarea id="bakry-ai-input" rows="2" maxlength="4000" placeholder="قولّي اللي في بالك…" required></textarea><button id="bakry-ai-cancel" class="bakry-ai-cancel" type="button" hidden aria-label="إيقاف الرد">إيقاف</button><button id="bakry-ai-send" type="submit" aria-label="إرسال"><i class="fa-solid fa-paper-plane"></i></button></form><footer class="bakry-ai-footer">محادثة محلية · لا يتم تعديل بيانات المعرض تلقائيًا</footer>`;
      document.body.appendChild(panel);
      $('bakry-ai-close').addEventListener('click', () => setOpen(false));
      $('bakry-ai-cancel').addEventListener('click', requestCancel);
      const form = $('bakry-ai-form');
      const input = $('bakry-ai-input');
      form.addEventListener('submit', sendMessage);
      input.addEventListener('keydown', event => {
        if (event.key === 'Escape' && busy && desktopAvailable()) {
          event.preventDefault();
          requestCancel();
          return;
        }
        handleComposerKeydown(event, form, sendMessage);
      });
    }
    button.hidden = !settings.enabled;
    button.setAttribute('aria-hidden', settings.enabled ? 'false' : 'true');
    if (!settings.enabled) setOpen(false);
    renderMessages();
    updateEngineStatus();
  }
  function normalizeIntentText(value) {
    return String(value || '').normalize('NFKC').toLocaleLowerCase('ar-EG')
      .replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي')
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[؟?!،,.:;ـ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const NAVIGATION_INTENTS = Object.freeze([
    {route:'dashboard', re:/^(?:افتح|روح|اذهب) (?:لوحه التحكم|الرئيسيه|الرئيسيه)$/},
    {route:'customers', re:/^(?:افتح|روح|اذهب|هات) (?:صفحه )?(?:العملاء|العميل|اداره العملاء)$/},
    {route:'guarantors', re:/^(?:افتح|روح|اذهب) (?:صفحه )?(?:الضامنين|اداره الضامنين)$/},
    {route:'suppliers', re:/^(?:افتح|روح|اذهب) (?:صفحه )?(?:الموردين|اداره الموردين)$/},
    {route:'purchases', re:/^(?:افتح|روح|اذهب) (?:صفحه )?(?:المشتريات|الشراء|اداره المشتريات)$/},
    {route:'customer-credit', re:/^(?:افتح|روح|اذهب) (?:الملف الائتماني|الملف الائتماني للعملاء|الائتمان)$/},
    {route:'unclassified-customers', re:/^(?:افتح|روح|اذهب) (?:العملاء غير المصنفين|العملاء بدون تصنيف)$/},
    {route:'guarantor-risk', re:/^(?:افتح|روح|اذهب) (?:مخاطر الضامنين|مخاطر الضامن)$/},
    {route:'products', re:/^(?:افتح|روح|اذهب) (?:المخزون|المنتجات|المخزون والقطع)$/},
    {route:'sales', re:/^(?:افتح|روح|اذهب) (?:صفحه )?(?:المبيعات|البيع|اداره المبيعات)$/},
    {route:'installments', re:/^(?:افتح|روح|اذهب) (?:صفحه )?(?:الاقساط|التحصيل|الاقساط والتحصيل)$/},
    {route:'traffic', re:/^(?:افتح|روح|اذهب) (?:المرور|جوابات المرور|اخطارات المرور)$/},
    {route:'calculator', re:/^(?:افتح|روح|اذهب) (?:حاسبه التقسيط|الحاسبه)$/},
    {route:'defaults', re:/^(?:افتح|روح|اذهب) (?:تقرير التعثر|المتعثرين|التعثر)$/},
    {route:'accounting', re:/^(?:افتح|روح|اذهب) (?:الخزينه|الخزنه|الخزانه|الحسابات|المحاسبه)$/},
    {route:'reports', re:/^(?:افتح|روح|اذهب) (?:صفحه )?(?:التقارير|التقرير|التقارير الذكيه)$/},
    {route:'inventory-audit', re:/^(?:افتح|روح|اذهب) (?:الجرد|الجرد الشامل)$/},
    {route:'outgoing-register', re:/^(?:افتح|روح|اذهب) (?:رقم الصادر|الصادر)$/},
    {route:'cases', re:/^(?:افتح|روح|اذهب) (?:القضايا|ملف القضايا)$/},
    {route:'six-month-audit', re:/^(?:افتح|روح|اذهب) (?:جرد تجاوز 6 شهور|جرد الست شهور)$/},
    {route:'fully-paid-customers', re:/^(?:افتح|روح|اذهب) (?:العملاء المنتهيه اقساطهم|العملاء اللي خلصوا اقساطهم)$/},
    {route:'settings', re:/^(?:افتح|روح|اذهب) (?:الاعدادات|الربط السحابي والاعدادات)$/},
    {route:'audit', re:/^(?:افتح|روح|اذهب) (?:سجل العمليات|سجل الحركات|المراجعه)$/}
  ]);
  function visibleNavigationItems() {
    return [...document.querySelectorAll('.menu-item[data-tab]')].map(item => ({
      route: String(item.getAttribute('data-tab') || '').trim(),
      label: normalizeIntentText(item.textContent || ''),
      visible: item.hidden !== true && item.style.display !== 'none' &&
        (!window.getComputedStyle || window.getComputedStyle(item).display !== 'none')
    })).filter(item => item.route);
  }
  function resolveNavigationIntent(question) {
    const normalized = normalizeIntentText(question);
    const explicit = NAVIGATION_INTENTS.find(item => item.re.test(normalized));
    if (explicit) return explicit;
    const match = normalized.match(/^(?:افتح|روح|اذهب|انتقل) (?:صفحه )?(.+)$/);
    if (!match) return null;
    const requested = normalizeIntentText(match[1]).replace(/^(?:صفحه )/, '').trim();
    if (!requested) return null;
    const items = visibleNavigationItems();
    const found = items.find(item => item.label === requested ||
      item.label.replace(/^اداره /, '') === requested ||
      requested.replace(/^اداره /, '') === item.label);
    if (found) return {route:found.route, dynamic:true};
    // A matching but hidden sidebar item is an explicit permission denial,
    // not a reason to ask the language model to guess or bypass navigation.
    const hidden = [...document.querySelectorAll('.menu-item[data-tab]')].find(item => {
      const label = normalizeIntentText(item.textContent || '');
      return label === requested || label.replace(/^اداره /, '') === requested ||
        requested.replace(/^اداره /, '') === label;
    });
    return hidden ? {route:String(hidden.getAttribute('data-tab') || ''), denied:true, dynamic:true} : null;
  }
  async function executeNavigationIntent(intent) {
    if (intent.denied) return 'الصفحة دي مش متاحة للصلاحيات الحالية.';
    const page = document.getElementById(intent.route + '-page');
    if (!page || typeof App?.switchTab !== 'function')
      return 'مش قادر أوصل للصفحة دي في النسخة المفتوحة حاليًا.';
    const menuItem = [...document.querySelectorAll('.menu-item[data-tab]')]
      .find(item => String(item.getAttribute('data-tab') || '') === intent.route);
    if (menuItem && (menuItem.hidden === true || menuItem.style.display === 'none' ||
        (window.getComputedStyle && window.getComputedStyle(menuItem).display === 'none'))) {
      return 'الصفحة دي مش متاحة للصلاحيات الحالية.';
    }
    await App.switchTab(intent.route);
    return page.classList.contains('active')
      ? 'اتفضل، فتحتلك الصفحة.'
      : 'الصفحة دي مش متاحة للصلاحيات الحالية.';
  }
  async function requestCancel() {
    if (!busy || cancelRequested || !activeInference || !desktopAvailable()) return;
    cancelRequested = true;
    const status = $('bakry-ai-status');
    const cancelButton = $('bakry-ai-cancel');
    if (status) status.textContent = 'جارٍ إيقاف الرد المحلي…';
    if (cancelButton) cancelButton.disabled = true;
    try { await desktopRequest('cancel', {}, {timeoutMs:5000}); } catch (_) {}
  }
  async function sendMessage(event) {
    event?.preventDefault?.();
    const input = $('bakry-ai-input');
    const question = String(input?.value || '').trim();
    if (!question || busy) return false;
    busy = true; cancelRequested = false; input.value = ''; 
    const navigationIntent = resolveNavigationIntent(question);
    const customerNameFollowUp = isCustomerNameFollowUp(question);
    const followUp = isFollowUpQuestion(question) || customerNameFollowUp;
    const history = followUp ? messages.slice(-2).map(item => ({role:item.role,content:item.text})) : [];
    const priorDataQuestion = customerNameFollowUp || (followUp && history.some(item => item.role === 'user' && needsShowroomContext(item.content)));
    const calculationAnswer = localInstallmentCalculation(question);
    const needsData = !navigationIntent && !calculationAnswer && !explicitlyGeneralQuestion(question) && (needsShowroomContext(question) || priorDataQuestion);
    // Route verified showroom answers through the local language model as evidence.
    // Previously every data question bypassed inference entirely, so Bakry AI could
    // only return a canned/deterministic string and never explain or connect facts.
    activeInference = desktopAvailable() && Boolean(engineStatus?.ready);
    messages.push({role:'user',text:question,at:new Date().toISOString()}); renderMessages();
    const send = $('bakry-ai-send'); if (send) send.disabled = true;
    const cancelButton = $('bakry-ai-cancel');
    if (cancelButton) { cancelButton.hidden = !activeInference; cancelButton.disabled = false; }
    const status = $('bakry-ai-status'); if (status) status.textContent = 'بفكر في سؤالك…';
    const waitHintTimer = setTimeout(() => {
      if (busy && activeInference && !cancelRequested && status) status.textContent = 'لسه بجهّز الرد المحلي. تقدر توقفه من زر «إيقاف»؛ وبيانات المعرض آمنة.';
    }, 12000);
    try {
      if (navigationIntent) {
        const navigationAnswer = await executeNavigationIntent(navigationIntent);
        messages.push({role:'assistant',text:navigationAnswer,at:new Date().toISOString()});
        messages = messages.slice(-100);
        await writePref(MEMORY,messages);
        return false;
      }
      const pageHelpAnswer = !needsData ? localProgramHelpAnswer(question) : null;
      const detailedCustomerAnswer = needsData ? await queryLocalProgramAnswer(question) : null;
      const customerFollowUpAnswer = needsData && customerNameFollowUp
        ? await queryLocalCustomerAnswer(question, true) : null;
      const selectedDetailedCustomerAnswer = customerFollowUpAnswer || detailedCustomerAnswer;
      const formattedDetailedCustomerAnswer = selectedDetailedCustomerAnswer
        ? formatLocalAnswerForQuestion(question, selectedDetailedCustomerAnswer) : null;
      const summary = needsData && !detailedCustomerAnswer
        ? (customerFollowUpAnswer ? {} : await loadDataSummary()) : {};
      const verifiedAnswer = needsData ? (formattedDetailedCustomerAnswer || localAnswer(question, summary)) : '';
      let answer = needsData
        ? verifiedAnswer
        : (calculationAnswer || pageHelpAnswer || (engineStatus?.ready
          ? 'جارٍ استخدام المساعد المحلي للإجابة عن سؤالك.'
          : 'المساعدة المحلية الأساسية جاهزة لبيانات المعرض وشرح صفحات البرنامج والحسابات البسيطة دون نموذج. المحادثة العامة المفتوحة تحتاج نموذجًا لغويًا محليًا جاهزًا على الجهاز.'));
      if (desktopAvailable() && engineStatus?.ready) {
        try {
          const result = await desktopRequest('chat',{
            prompt:question,
            // Operational facts are fetched first from permission-aware local
            // SQLite readers, then supplied to the model as read-only evidence.
            // If inference is unavailable or unsafe, verifiedAnswer remains intact.
            dataContext:needsData
              ? {verifiedLocalAnswer:verifiedAnswer, readOnly:true, evidenceKind:'verified-local-records'}
              : {},
            history
          }, {timeoutMs:160000});
          if (result.cancelled || cancelRequested) {
            answer = 'تم إلغاء الرد بناءً على طلبك.';
          } else if (result.available && result.answer) {
            answer = result.answer;
          } else if (status) {
            status.textContent = needsData
              ? 'تمت الإجابة من بيانات SQLite المحلية مع احترام صلاحيات الحساب.'
              : 'المساعدة المحلية الأساسية متاحة على هذا الجهاز.';
          }
        } catch (_) {
          // Keep the verified SQLite answer instead of replacing it with a
          // generic error or losing the data result when the model fails.
          if (status) status.textContent = needsData
            ? 'تمت الإجابة من بيانات SQLite المحلية؛ تعذر تحسين صياغة الرد بالنموذج.'
            : 'حصلت مشكلة مؤقتة؛ جرّب سؤالًا أقصر.';
        }
      } else if (needsData && status) {
        status.textContent = 'تمت الإجابة من بيانات SQLite المحلية مع احترام صلاحيات الحساب.';
      }
      answer = sanitizeChatText(answer);
      if (answer) messages.push({role:'assistant',text:answer,at:new Date().toISOString()});
      messages = messages.slice(-100);
      await writePref(MEMORY,messages);
      if (desktopAvailable()) {
        try { await desktopRequest('memory/index',{messages:messages.slice(-20)}); } catch (_) { /* local preference remains the primary memory */ }
      }
    } catch (error) {
      if (error?.name === 'TimeoutError' && desktopAvailable()) {
        try { await desktopRequest('cancel', {}, {timeoutMs:5000}); } catch (_) {}
        messages.push({role:'assistant',text:'الرد استغرق وقتًا أطول من الحد الآمن، فأوقفت التشغيل تلقائيًا للحفاظ على سرعة البرنامج. جرّب سؤالًا أقصر؛ بيانات المعرض لم يتم تعديلها.',at:new Date().toISOString()});
      } else if (cancelRequested) {
        messages.push({role:'assistant',text:'تم إيقاف الرد بناءً على طلبك. بيانات المعرض لم يتم تعديلها.',at:new Date().toISOString()});
      } else {
        messages.push({role:'assistant',text:'حصلت مشكلة مؤقتة أثناء تجهيز الرد. جرّب مرة تانية، وبيانات المعرض لم يتم تعديلها.',at:new Date().toISOString()});
      }
    } finally {
      clearTimeout(waitHintTimer);
      busy = false; cancelRequested = false; activeInference = false; if (send) send.disabled = false;
      if (cancelButton) { cancelButton.hidden = true; cancelButton.disabled = false; }
      renderMessages();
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
    if (runner) runner.value = engineStatus?.runtimePath || '';
    if (model) model.value = engineStatus?.modelPath || '';
    const manualPaths = document.querySelector('#bakry-ai-settings-card .bakry-ai-path-settings');
    if (manualPaths) manualPaths.hidden = true;
    const autoButton = $('bakry-ai-auto-select');
    if (autoButton) autoButton.textContent = 'فحص المساعد المدمج';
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
    card.innerHTML = `<div class="card-header"><h3><i class="fa-solid fa-robot"></i> مساعد Bakry AI المحلي</h3></div><div class="card-body"><label class="bakry-ai-setting-toggle"><input id="bakry-ai-enabled" type="checkbox"><span><strong>تشغيل المساعد الذكي</strong><small>يظهر زر المساعد يسار الشاشة عند التفعيل ويختفي عند الإيقاف.</small></span></label><p class="bakry-ai-settings-note">المحرك المحلي ونموذج DigitalAhmed مدمجان داخل حزمة Windows، ويختار البرنامج الإعداد المناسب تلقائيًا حسب الذاكرة ومعمارية الجهاز. لا يحتاج اتصالًا بالإنترنت ولا يغيّر بيانات المعرض تلقائيًا.</p><div class="bakry-ai-auto-model"><div><strong>المحرك والنموذج المدمجان</strong><small id="bakry-ai-model-status">جارٍ فحص إمكانيات الجهاز…</small></div><button type="button" class="btn btn-secondary" id="bakry-ai-auto-select">فحص حالة المساعد</button></div><div class="bakry-ai-path-settings" hidden aria-hidden="true"><label>ملف محرك التشغيل<input id="bakry-ai-runner-path" type="text" readonly placeholder="اختر ملف llama-cli.exe"></label><button type="button" class="btn btn-secondary" id="bakry-ai-pick-runner">اختيار المحرك</button><label>النموذج المدمج<input id="bakry-ai-model-path" type="text" readonly placeholder="يتم اكتشافه تلقائيًا"></label><button type="button" class="btn btn-secondary" id="bakry-ai-pick-model">اختيار النموذج</button><small>تُخفى إعدادات المسارات اليدوية في النسخة المدمجة؛ يجري اكتشاف المحرك والنموذج تلقائيًا.</small><button type="button" class="btn btn-outline-secondary btn-sm" id="bakry-ai-save-paths">حفظ المسارات المحددة</button></div><div class="bakry-ai-memory-search"><label>البحث في محادثاتك<input id="bakry-ai-memory-query" type="search" placeholder="ابحث في المحادثات السابقة"></label><button type="button" class="btn btn-secondary btn-sm" id="bakry-ai-memory-search-btn">بحث</button><div id="bakry-ai-memory-results"></div></div><div class="bakry-ai-settings-actions"><button type="button" class="btn btn-primary" id="bakry-ai-save-settings">حفظ الإعدادات</button><button type="button" class="btn btn-secondary" id="bakry-ai-clear-memory">مسح ذاكرة المحادثات</button></div><p id="bakry-ai-settings-status" role="status" aria-live="polite"></p></div>`;
    host.appendChild(card);
    $('bakry-ai-save-settings').addEventListener('click',saveSettings);
    $('bakry-ai-pick-runner').addEventListener('click',()=>chooseAiPath('runner'));
    $('bakry-ai-pick-model').addEventListener('click',()=>chooseAiPath('model'));
    $('bakry-ai-save-paths').addEventListener('click',async()=>{try{await persistAiPaths();$('bakry-ai-settings-status').textContent='تم حفظ مسارات المساعد محليًا.';}catch(error){$('bakry-ai-settings-status').textContent=error.message||'تعذر حفظ المسارات.';}});
    $('bakry-ai-memory-search-btn').addEventListener('click',()=>searchMemory($('bakry-ai-memory-query').value));
    $('bakry-ai-clear-memory').addEventListener('click',async()=>{messages=[];await MotoDB.deleteLocalPreference(MEMORY);if(desktopAvailable()){try{await desktopRequest('memory/clear',{});}catch(_){}}renderMessages();$('bakry-ai-settings-status').textContent='تم مسح ذاكرة المحادثات المحلية.';});
    $('bakry-ai-auto-select').addEventListener('click',async()=>{
      const info=$('bakry-ai-model-status'); info.textContent='جارٍ فحص الجهاز والملفات المحلية…';
      try { const result=await desktopRequest('auto-configure',{}); engineStatus=result; updateEngineStatus(); updateAiPathFields(); if(info)info.textContent=result.ready?'تم تجهيز المحرك والنموذج تلقائيًا.':(result.runnerAvailable?'تم اكتشاف المحرك وحفظه. أضف النموذج اللغوي عند توفره.':'لم يتم العثور على محرك مدمج متوافق مع هذا الجهاز.'); }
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
  window.BakryAI = Object.freeze({open:()=>setOpen(true),close:()=>setOpen(false),isEnabled:()=>Boolean(settings.enabled),refresh:renderAssistant,refreshEngineStatus,resolveEntityMatches});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})();

