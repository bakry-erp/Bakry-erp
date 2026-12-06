/* Bakry ERP business module catalogue — Stage B2. No page is switched to SQLite in this stage. */
(() => {
  'use strict';
  const registry = window.BakrySQLiteModuleRegistry;
  if (!registry) throw new Error('SQLite Module Registry must load before the business catalogue.');

  const definitions = [
    { id: 'customers', title: 'العملاء', kind: 'entity', stores: ['customers'], primaryStore: 'customers' },
    { id: 'guarantors', title: 'الضامنين', kind: 'derived', stores: ['sale_guarantors', 'sales', 'installments', 'units'], dependencies: ['sales', 'installments'], description: 'صفحة مشتقة من ضمانات الفواتير؛ يتم تطبيعها في sale_guarantors دون إنشاء سجل عميل مستقل بالضرورة.' },
    { id: 'branches', title: 'الفروع', kind: 'entity', stores: ['branches'], primaryStore: 'branches' },
    { id: 'products', title: 'المنتجات', kind: 'entity', stores: ['products'], primaryStore: 'products' },
    { id: 'units', title: 'الوحدات', kind: 'entity', stores: ['units'], primaryStore: 'units' },
    { id: 'suppliers', title: 'الموردون', kind: 'entity', stores: ['suppliers'], primaryStore: 'suppliers' },
    { id: 'supplier-dues', title: 'مستحقات الموردين', kind: 'entity', stores: ['supplier_dues'], primaryStore: 'supplier_dues' },
    { id: 'sales', title: 'المبيعات', kind: 'entity', stores: ['sales'], primaryStore: 'sales' },
    { id: 'invoices', title: 'الفواتير', kind: 'aggregate', stores: ['sales'], primaryStore: 'sales', aliasOf: 'sales', dependencies: ['sales'], description: 'الفاتورة جزء من سجل البيع في المخطط الحالي؛ لا ننشئ جدولًا مكررًا قبل اعتماد نموذجها النهائي.' },
    { id: 'installments', title: 'الأقساط', kind: 'entity', stores: ['installments'], primaryStore: 'installments', indexes: { installments: ['bySaleId', 'byStatus', 'byCustomerId', 'byDueDate'] } },
    { id: 'sale-guarantors', title: 'ضمانات الفواتير', kind: 'aggregate', stores: ['sale_guarantors'], primaryStore: 'sale_guarantors', dependencies: ['sales'], indexes: { sale_guarantors: ['bySaleId', 'byCustomerId', 'byGuarantorId'] } },
    { id: 'collections', title: 'التحصيل وملاحظاته', kind: 'aggregate', stores: ['installments', 'collection_notes'], primaryStore: 'installments', dependencies: ['installments'], indexes: { installments: ['bySaleId', 'byStatus', 'byCustomerId', 'byDueDate'], collection_notes: ['bySaleId', 'byInstallmentId', 'byCustomerId'] } },
    { id: 'treasury', title: 'الخزينة والمعاملات', kind: 'entity', stores: ['transactions'], primaryStore: 'transactions' },
    { id: 'purchases', title: 'المشتريات', kind: 'entity', stores: ['purchases', 'purchase_items'], primaryStore: 'purchases', dependencies: ['suppliers', 'products'], indexes: { purchases: ['bySupplierId', 'byPurchaseDate', 'byBranchId'], purchase_items: ['byPurchaseId', 'byProductId', 'byUnitId'] }, status: 'schema-ready-not-ui-wired', description: 'مستند شراء مستقل وبنوده؛ لم يتم ربط واجهات إدخال المخزون أو الموردين به بعد.' },
    { id: 'outgoing-register', title: 'رقم الصادر', kind: 'entity', stores: ['outgoing_records'], primaryStore: 'outgoing_records', description: 'نظام مستقل له مخزنه الخاص ولا يعتمد على صفحة الجرد.' },
    { id: 'defaults', title: 'الإعدادات الافتراضية', kind: 'entity', stores: ['defaults'], primaryStore: 'defaults' },
    { id: 'traffic', title: 'حركة المرور', kind: 'entity', stores: ['traffic'], primaryStore: 'traffic', indexes: { traffic: ['bySaleId', 'byUnitId', 'byBranchId'] } },
    { id: 'notifications', title: 'الإشعارات', kind: 'entity', stores: ['notifications'], primaryStore: 'notifications' },
    { id: 'audit-logs', title: 'سجلات التدقيق', kind: 'entity', stores: ['audit_logs'], primaryStore: 'audit_logs' },
    { id: 'comprehensive-inventory', title: 'الجرد الشامل', kind: 'derived', stores: ['customers', 'guarantors', 'products', 'units', 'sales', 'installments', 'collection_notes', 'suppliers', 'supplier_dues', 'transactions', 'outgoing_records', 'traffic'], dependencies: ['customers', 'guarantors', 'products', 'units', 'sales', 'installments', 'collections', 'suppliers', 'supplier-dues', 'treasury', 'outgoing-register', 'traffic'], description: 'صفحة مشتقة تقرأ من الأنظمة الأصلية ولا تنشئ نسخة تشغيلية مستقلة.' },
    { id: 'six-month-overdue', title: 'جرد تجاوز 6 شهور', kind: 'derived', stores: ['customers', 'guarantors', 'products', 'units', 'sales', 'installments', 'collection_notes'], dependencies: ['customers', 'guarantors', 'products', 'units', 'sales', 'installments', 'collections'], description: 'قائمة مشتقة من المبيعات والأقساط والتحصيل وبيانات الأطراف والوحدات.' },
    { id: 'reports-search', title: 'التقارير والبحث', kind: 'derived', stores: ['customers', 'guarantors', 'suppliers', 'products', 'units', 'sales', 'installments', 'transactions', 'supplier_dues', 'audit_logs', 'branches', 'defaults', 'traffic', 'notifications', 'collection_notes', 'outgoing_records'], dependencies: ['customers', 'guarantors', 'suppliers', 'products', 'units', 'sales', 'installments', 'collections', 'treasury', 'supplier-dues', 'branches', 'outgoing-register', 'notifications', 'audit-logs', 'traffic'], description: 'واجهات قراءة مشتقة قابلة للتوسع فوق مستودعات الأنظمة الأصلية.' }
  ];

  for (const definition of definitions) {
    registry.register({ ...definition, schemaVersion: definition.schemaVersion ?? registry.schemaCatalog.currentSchemaVersion });
  }
  const validation = registry.finalize();
  window.BakrySQLiteBusinessModules = Object.freeze({
    version: '2.0.0',
    validation,
    list: () => registry.list(),
    get: id => registry.get(id)
  });
})();
