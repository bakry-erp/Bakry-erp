-- Bakry ERP SQLite domain schema v2 — additive relational architecture.
-- Applied only after schema-v1. No IndexedDB access, import, or record-copy operation occurs here.
-- JSON payloads remain the compatibility envelope; relation columns are canonical join/FK fields for new repositories.

-- Explicit purchase document model (the existing UI's stock intake is not yet wired to it).
CREATE TABLE purchases (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE RESTRICT,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  purchase_number TEXT,
  supplier_invoice_no TEXT,
  purchase_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  subtotal REAL NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_amount REAL NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_amount REAL NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount REAL NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE purchase_items (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE RESTRICT,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  line_number INTEGER CHECK (line_number IS NULL OR line_number > 0),
  quantity REAL NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_cost REAL NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  line_total REAL NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  notes TEXT
);


-- ---------------------------
-- Extracted relationship columns
-- ---------------------------
ALTER TABLE customers ADD COLUMN display_name TEXT;
ALTER TABLE suppliers ADD COLUMN display_name TEXT;
ALTER TABLE branches ADD COLUMN branch_uuid TEXT;
ALTER TABLE branches ADD COLUMN branch_name TEXT;
ALTER TABLE branches ADD COLUMN branch_kind TEXT;
ALTER TABLE branches ADD COLUMN active INTEGER CHECK (active IS NULL OR active IN (0,1));
ALTER TABLE products ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL;
ALTER TABLE products ADD COLUMN product_name TEXT;
ALTER TABLE units ADD COLUMN product_id INTEGER REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE units ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL;
ALTER TABLE units ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE units ADD COLUMN chassis_key TEXT;
ALTER TABLE units ADD COLUMN motor_key TEXT;
ALTER TABLE sales ADD COLUMN customer_id INTEGER REFERENCES customers(id) ON DELETE RESTRICT;
ALTER TABLE sales ADD COLUMN unit_id INTEGER REFERENCES units(id) ON DELETE RESTRICT;
ALTER TABLE sales ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE sales ADD COLUMN invoice_no TEXT;
ALTER TABLE sales ADD COLUMN sale_kind TEXT;
ALTER TABLE sales ADD COLUMN sale_date TEXT;
ALTER TABLE installments ADD COLUMN sale_id INTEGER REFERENCES sales(id) ON DELETE CASCADE;
ALTER TABLE installments ADD COLUMN customer_id INTEGER REFERENCES customers(id) ON DELETE RESTRICT;
ALTER TABLE installments ADD COLUMN installment_number INTEGER CHECK (installment_number IS NULL OR installment_number > 0);
ALTER TABLE installments ADD COLUMN due_date TEXT;
ALTER TABLE installments ADD COLUMN amount REAL CHECK (amount IS NULL OR amount >= 0);
ALTER TABLE installments ADD COLUMN paid_amount REAL CHECK (paid_amount IS NULL OR paid_amount >= 0);
ALTER TABLE installments ADD COLUMN paid_date TEXT;
ALTER TABLE installments ADD COLUMN payment_status TEXT;
ALTER TABLE collection_notes ADD COLUMN sale_id INTEGER REFERENCES sales(id) ON DELETE CASCADE;
ALTER TABLE collection_notes ADD COLUMN installment_id INTEGER REFERENCES installments(id) ON DELETE SET NULL;
ALTER TABLE collection_notes ADD COLUMN customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE collection_notes ADD COLUMN noted_at TEXT;
ALTER TABLE supplier_dues ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id) ON DELETE RESTRICT;
ALTER TABLE supplier_dues ADD COLUMN purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL;
ALTER TABLE supplier_dues ADD COLUMN invoice_no TEXT;
ALTER TABLE supplier_dues ADD COLUMN total_amount REAL CHECK (total_amount IS NULL OR total_amount >= 0);
ALTER TABLE supplier_dues ADD COLUMN paid_amount REAL CHECK (paid_amount IS NULL OR paid_amount >= 0);
ALTER TABLE supplier_dues ADD COLUMN due_date TEXT;
ALTER TABLE supplier_dues ADD COLUMN due_status TEXT;
ALTER TABLE transactions ADD COLUMN sale_id INTEGER REFERENCES sales(id) ON DELETE RESTRICT;
ALTER TABLE transactions ADD COLUMN installment_id INTEGER REFERENCES installments(id) ON DELETE RESTRICT;
ALTER TABLE transactions ADD COLUMN supplier_due_id INTEGER REFERENCES supplier_dues(id) ON DELETE RESTRICT;
ALTER TABLE transactions ADD COLUMN unit_id INTEGER REFERENCES units(id) ON DELETE RESTRICT;
ALTER TABLE transactions ADD COLUMN purchase_id INTEGER REFERENCES purchases(id) ON DELETE RESTRICT;
ALTER TABLE transactions ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN occurred_at TEXT;
ALTER TABLE transactions ADD COLUMN transaction_type TEXT;
ALTER TABLE transactions ADD COLUMN category TEXT;
ALTER TABLE transactions ADD COLUMN amount REAL CHECK (amount IS NULL OR amount >= 0);
ALTER TABLE transactions ADD COLUMN source_kind TEXT;
ALTER TABLE transactions ADD COLUMN source_id TEXT;
ALTER TABLE traffic ADD COLUMN sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL;
ALTER TABLE traffic ADD COLUMN unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL;
ALTER TABLE traffic ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE traffic ADD COLUMN traffic_status TEXT;
ALTER TABLE traffic ADD COLUMN issued_at TEXT;
ALTER TABLE notifications ADD COLUMN module_id TEXT;
ALTER TABLE notifications ADD COLUMN entity_kind TEXT;
ALTER TABLE notifications ADD COLUMN entity_id TEXT;
ALTER TABLE notifications ADD COLUMN created_at TEXT;
ALTER TABLE notifications ADD COLUMN read_at TEXT;
ALTER TABLE audit_logs ADD COLUMN module_id TEXT;
ALTER TABLE audit_logs ADD COLUMN entity_kind TEXT;
ALTER TABLE audit_logs ADD COLUMN entity_id TEXT;
ALTER TABLE audit_logs ADD COLUMN action TEXT;
ALTER TABLE audit_logs ADD COLUMN actor TEXT;
ALTER TABLE audit_logs ADD COLUMN occurred_at TEXT;
ALTER TABLE outgoing_records ADD COLUMN record_name TEXT;
ALTER TABLE outgoing_records ADD COLUMN national_id TEXT;
ALTER TABLE outgoing_records ADD COLUMN trader_name TEXT;
ALTER TABLE outgoing_records ADD COLUMN license_number TEXT;
ALTER TABLE outgoing_records ADD COLUMN chassis_key TEXT;
ALTER TABLE outgoing_records ADD COLUMN motor_key TEXT;
ALTER TABLE outgoing_records ADD COLUMN outgoing_number TEXT;
ALTER TABLE outgoing_records ADD COLUMN issuing_authority TEXT;
ALTER TABLE outgoing_records ADD COLUMN issued_at TEXT;

-- Guarantor data is modeled as a sale child with a three-slot business limit.
-- Snapshot fields preserve the guarantor details applicable to the specific sale.
CREATE TABLE sale_guarantors (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  customer_id INTEGER REFERENCES customers(id) ON DELETE RESTRICT,
  guarantor_id INTEGER REFERENCES guarantors(id) ON DELETE SET NULL,
  slot_number INTEGER NOT NULL CHECK (slot_number BETWEEN 1 AND 3),
  display_name TEXT NOT NULL,
  phone_cipher TEXT,
  national_id_cipher TEXT,
  address TEXT,
  relation_label TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (sale_id, slot_number)
);


-- Remaining extracted financial columns and purchase links.
ALTER TABLE supplier_dues ADD COLUMN remaining_amount REAL CHECK (remaining_amount IS NULL OR remaining_amount >= 0);

-- ---------------------------
-- Relationship, module and index registries
-- ---------------------------
CREATE TABLE bakry_sqlite_store_registry (
  store_name TEXT PRIMARY KEY NOT NULL,
  store_kind TEXT NOT NULL CHECK (store_kind IN ('record','system')),
  owner_module TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 2 CHECK (schema_version > 0),
  key_column TEXT NOT NULL DEFAULT 'id',
  payload_column TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','planned','retired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE bakry_sqlite_module_registry (
  module_id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  module_kind TEXT NOT NULL CHECK (module_kind IN ('entity','aggregate','derived')),
  schema_version INTEGER NOT NULL DEFAULT 2 CHECK (schema_version > 0),
  migration_key TEXT,
  status TEXT NOT NULL DEFAULT 'schema-ready' CHECK (status IN ('schema-ready','planned','retired')),
  definition_json TEXT NOT NULL CHECK (json_valid(definition_json))
);
CREATE TABLE bakry_sqlite_relationship_registry (
  relationship_id TEXT PRIMARY KEY NOT NULL,
  source_module TEXT NOT NULL,
  source_store TEXT NOT NULL,
  source_column TEXT NOT NULL,
  target_module TEXT NOT NULL,
  target_store TEXT NOT NULL,
  target_column TEXT NOT NULL DEFAULT 'id',
  cardinality TEXT NOT NULL CHECK (cardinality IN ('one-to-one','one-to-many','many-to-one','many-to-many','polymorphic')),
  enforcement TEXT NOT NULL CHECK (enforcement IN ('foreign-key','application','derived')),
  on_delete TEXT NOT NULL CHECK (on_delete IN ('RESTRICT','CASCADE','SET NULL','N/A')),
  nullable INTEGER NOT NULL DEFAULT 0 CHECK (nullable IN (0,1)),
  description TEXT NOT NULL DEFAULT ''
);
CREATE TABLE bakry_sqlite_index_registry (
  store_name TEXT NOT NULL,
  index_name TEXT NOT NULL,
  index_kind TEXT NOT NULL CHECK (index_kind IN ('json','column')),
  field_path TEXT,
  sql_column TEXT,
  sql_index_name TEXT NOT NULL,
  PRIMARY KEY (store_name, index_name),
  FOREIGN KEY (store_name) REFERENCES bakry_sqlite_store_registry(store_name) ON DELETE CASCADE,
  CHECK ((index_kind='json' AND field_path IS NOT NULL AND sql_column IS NULL)
      OR (index_kind='column' AND sql_column IS NOT NULL AND field_path IS NULL))
);

-- Operational record stores use the common {id, cloud_uuid, cloud_revision, payload_json} envelope.
INSERT INTO bakry_sqlite_store_registry(store_name,store_kind,owner_module,schema_version,payload_column) VALUES
 ('customers','record','customers',2,'payload_json'),
 ('guarantors','record','guarantors',2,'payload_json'),
 ('suppliers','record','suppliers',2,'payload_json'),
 ('products','record','products',2,'payload_json'),
 ('units','record','units',2,'payload_json'),
 ('sales','record','sales',2,'payload_json'),
 ('installments','record','installments',2,'payload_json'),
 ('transactions','record','treasury',2,'payload_json'),
 ('supplier_dues','record','supplier-dues',2,'payload_json'),
 ('audit_logs','record','audit-logs',2,'payload_json'),
 ('branches','record','branches',2,'payload_json'),
 ('defaults','record','defaults',2,'payload_json'),
 ('traffic','record','traffic',2,'payload_json'),
 ('notifications','record','notifications',2,'payload_json'),
 ('collection_notes','record','collections',2,'payload_json'),
 ('outgoing_records','record','outgoing-register',2,'payload_json'),
 ('purchases','record','purchases',2,'payload_json'),
 ('purchase_items','record','purchases',2,'payload_json'),
 ('sale_guarantors','record','sales',2,'payload_json');
INSERT INTO bakry_sqlite_store_registry(store_name,store_kind,owner_module,schema_version,key_column,payload_column) VALUES
 ('cloud_meta','system','platform',2,'key','value_json'),
 ('cloud_outbox','system','platform',2,'operation_uuid','payload_json'),
 ('backup_snapshots','system','backup',2,'id','payload_json'),
 ('file_handles','system','platform',2,'key',NULL);

INSERT INTO bakry_sqlite_module_registry(module_id,title,module_kind,schema_version,status,definition_json) VALUES
 ('customers','العملاء','entity',2,'schema-ready','{"stores":["customers"]}'),
 ('guarantors','الضامنين','derived',2,'schema-ready','{"stores":["sale_guarantors","sales","installments","units"],"dependencies":["sales","installments"]}'),
 ('sale-guarantors','ضمانات الفواتير','aggregate',2,'schema-ready','{"stores":["sale_guarantors"],"dependencies":["sales"]}'),
 ('branches','الفروع','entity',2,'schema-ready','{"stores":["branches"]}'),
 ('products','المنتجات','entity',2,'schema-ready','{"stores":["products"]}'),
 ('units','الوحدات','entity',2,'schema-ready','{"stores":["units"]}'),
 ('suppliers','الموردون','entity',2,'schema-ready','{"stores":["suppliers"]}'),
 ('supplier-dues','مستحقات الموردين','entity',2,'schema-ready','{"stores":["supplier_dues"]}'),
 ('sales','المبيعات والفواتير','entity',2,'schema-ready','{"stores":["sales","sale_guarantors"],"invoiceStorage":"sales"}'),
 ('invoices','الفواتير','aggregate',2,'schema-ready','{"aliasOf":"sales","storage":"sales"}'),
 ('installments','الأقساط','entity',2,'schema-ready','{"stores":["installments"]}'),
 ('collections','التحصيل وملاحظاته','aggregate',2,'schema-ready','{"stores":["installments","collection_notes"]}'),
 ('treasury','الخزينة والمعاملات','entity',2,'schema-ready','{"stores":["transactions"]}'),
 ('purchases','المشتريات','entity',2,'schema-ready','{"stores":["purchases","purchase_items"]}'),
 ('outgoing-register','رقم الصادر','entity',2,'schema-ready','{"stores":["outgoing_records"],"independent":true}'),
 ('defaults','الإعدادات الافتراضية','entity',2,'schema-ready','{"stores":["defaults"]}'),
 ('traffic','حركة المرور','entity',2,'schema-ready','{"stores":["traffic"]}'),
 ('notifications','الإشعارات','entity',2,'schema-ready','{"stores":["notifications"]}'),
 ('audit-logs','سجلات التدقيق','entity',2,'schema-ready','{"stores":["audit_logs"]}'),
 ('comprehensive-inventory','الجرد الشامل','derived',2,'schema-ready','{"dependencies":["customers","guarantors","products","units","sales","installments","collections","suppliers","supplier-dues","treasury","outgoing-register","traffic"]}'),
 ('six-month-overdue','جرد تجاوز 6 شهور','derived',2,'schema-ready','{"dependencies":["customers","guarantors","products","units","sales","installments","collections"]}'),
 ('reports-search','التقارير والبحث','derived',2,'schema-ready','{"dependencies":["customers","guarantors","suppliers","products","units","sales","installments","collections","treasury","supplier-dues","branches","outgoing-register","notifications","audit-logs","traffic"]}');

-- Enforced foreign-key relationships for direct operational references.
INSERT INTO bakry_sqlite_relationship_registry VALUES
 ('products.supplier_id','products','products','supplier_id','suppliers','suppliers','id','many-to-one','foreign-key','SET NULL',1,'المورد الافتراضي للمنتج.'),
 ('units.product_id','units','units','product_id','products','products','id','many-to-one','foreign-key','RESTRICT',0,'كل وحدة مخزون ترتبط بمنتج.'),
 ('units.supplier_id','units','units','supplier_id','suppliers','suppliers','id','many-to-one','foreign-key','SET NULL',1,'المورد الذي ورد الوحدة.'),
 ('units.branch_id','units','units','branch_id','branches','branches','id','many-to-one','foreign-key','SET NULL',1,'الفرع الحالي للوحدة، مع الاحتفاظ باسم الفرع كلقطة في البيانات.'),
 ('sales.customer_id','sales','sales','customer_id','customers','customers','id','many-to-one','foreign-key','RESTRICT',0,'العميل صاحب الفاتورة.'),
 ('sales.unit_id','sales','sales','unit_id','units','units','id','many-to-one','foreign-key','RESTRICT',0,'الوحدة المباعة.'),
 ('sales.branch_id','sales','sales','branch_id','branches','branches','id','many-to-one','foreign-key','SET NULL',1,'فرع عملية البيع.'),
 ('installments.sale_id','installments','installments','sale_id','sales','sales','id','many-to-one','foreign-key','CASCADE',0,'أقساط الفاتورة.'),
 ('installments.customer_id','installments','installments','customer_id','customers','customers','id','many-to-one','foreign-key','RESTRICT',0,'العميل المدين بالقسط.'),
 ('sale_guarantors.sale_id','sales','sale_guarantors','sale_id','sales','sales','id','one-to-many','foreign-key','CASCADE',0,'ضمانات الفاتورة؛ حد أقصى ثلاثة عبر slot_number.'),
 ('sale_guarantors.customer_id','sales','sale_guarantors','customer_id','customers','customers','id','many-to-one','foreign-key','RESTRICT',1,'العميل صاحب الفاتورة.'),
 ('sale_guarantors.guarantor_id','sales','sale_guarantors','guarantor_id','guarantors','guarantors','id','many-to-one','foreign-key','SET NULL',1,'رابط اختياري لسجل ضامن مشترك.'),
 ('collection_notes.sale_id','collections','collection_notes','sale_id','sales','sales','id','many-to-one','foreign-key','CASCADE',0,'ملاحظات التحصيل الخاصة بالفاتورة.'),
 ('collection_notes.installment_id','collections','collection_notes','installment_id','installments','installments','id','many-to-one','foreign-key','SET NULL',1,'القسط محل المتابعة إن وجد.'),
 ('collection_notes.customer_id','collections','collection_notes','customer_id','customers','customers','id','many-to-one','foreign-key','SET NULL',1,'العميل المرتبط بملاحظة التحصيل.'),
 ('supplier_dues.supplier_id','supplier-dues','supplier_dues','supplier_id','suppliers','suppliers','id','many-to-one','foreign-key','RESTRICT',0,'المورد صاحب المستحق.'),
 ('supplier_dues.purchase_id','supplier-dues','supplier_dues','purchase_id','purchases','purchases','id','many-to-one','foreign-key','SET NULL',1,'مستند الشراء المصدر للمستحق.'),
 ('purchases.supplier_id','purchases','purchases','supplier_id','suppliers','suppliers','id','many-to-one','foreign-key','RESTRICT',0,'المورد صاحب مستند الشراء.'),
 ('purchases.branch_id','purchases','purchases','branch_id','branches','branches','id','many-to-one','foreign-key','SET NULL',1,'الفرع الذي استلم مستند الشراء.'),
 ('purchase_items.purchase_id','purchases','purchase_items','purchase_id','purchases','purchases','id','one-to-many','foreign-key','CASCADE',0,'بنود مستند الشراء.'),
 ('purchase_items.product_id','purchases','purchase_items','product_id','products','products','id','many-to-one','foreign-key','RESTRICT',0,'منتج بند الشراء.'),
 ('purchase_items.unit_id','purchases','purchase_items','unit_id','units','units','id','many-to-one','foreign-key','SET NULL',1,'وحدة مخزون ناتجة من بند الشراء عند تتبع الشاسيه.'),
 ('transactions.sale_id','treasury','transactions','sale_id','sales','sales','id','many-to-one','foreign-key','RESTRICT',1,'قيد مرتبط بفاتورة بيع.'),
 ('transactions.installment_id','treasury','transactions','installment_id','installments','installments','id','many-to-one','foreign-key','RESTRICT',1,'قيد تحصيل مرتبط بقسط.'),
 ('transactions.supplier_due_id','treasury','transactions','supplier_due_id','supplier-dues','supplier_dues','id','many-to-one','foreign-key','RESTRICT',1,'قيد سداد مستحق مورد.'),
 ('transactions.unit_id','treasury','transactions','unit_id','units','units','id','many-to-one','foreign-key','RESTRICT',1,'قيد تكلفة مرتبط بوحدة مخزون.'),
 ('transactions.purchase_id','treasury','transactions','purchase_id','purchases','purchases','id','many-to-one','foreign-key','RESTRICT',1,'قيد مصروف مرتبط بمستند شراء.'),
 ('transactions.branch_id','treasury','transactions','branch_id','branches','branches','id','many-to-one','foreign-key','SET NULL',1,'فرع القيد المالي.'),
 ('traffic.sale_id','traffic','traffic','sale_id','sales','sales','id','many-to-one','foreign-key','SET NULL',1,'مستند المرور المرتبط بالبيع.'),
 ('traffic.unit_id','traffic','traffic','unit_id','units','units','id','many-to-one','foreign-key','SET NULL',1,'مستند المرور المرتبط بالوحدة.'),
 ('traffic.branch_id','traffic','traffic','branch_id','branches','branches','id','many-to-one','foreign-key','SET NULL',1,'فرع متابعة إجراء المرور.') ;

-- JSON-path indexes retained for the B1 read-only contracts.
INSERT INTO bakry_sqlite_index_registry VALUES
 ('installments','bySaleId','json','saleId',NULL,'installments_by_sale_id'),
 ('installments','byStatus','json','status',NULL,'installments_by_status'),
 ('collection_notes','bySaleId','json','saleId',NULL,'collection_notes_by_sale_id');

-- Relational indexes used by the new B2 repository model.
CREATE INDEX idx_products_supplier_id ON products(supplier_id);
CREATE INDEX idx_units_product_id ON units(product_id);
CREATE INDEX idx_units_supplier_id ON units(supplier_id);
CREATE INDEX idx_units_branch_id ON units(branch_id);
CREATE INDEX idx_units_chassis_key ON units(lower(trim(chassis_key))) WHERE chassis_key IS NOT NULL AND trim(chassis_key)<>'';
CREATE INDEX idx_units_motor_key ON units(lower(trim(motor_key))) WHERE motor_key IS NOT NULL AND trim(motor_key)<>'';
CREATE INDEX idx_sales_customer_id ON sales(customer_id);
CREATE INDEX idx_sales_unit_id ON sales(unit_id);
CREATE INDEX idx_sales_branch_id ON sales(branch_id);
CREATE UNIQUE INDEX uq_sales_invoice_no ON sales(trim(invoice_no)) WHERE invoice_no IS NOT NULL AND trim(invoice_no)<>'';
CREATE INDEX idx_sales_sale_date ON sales(sale_date);
CREATE UNIQUE INDEX uq_branches_branch_uuid ON branches(branch_uuid) WHERE branch_uuid IS NOT NULL AND trim(branch_uuid)<>'';
CREATE INDEX idx_installments_customer_id ON installments(customer_id);
CREATE INDEX idx_installments_due_date ON installments(due_date);
CREATE UNIQUE INDEX uq_installments_sale_number ON installments(sale_id,installment_number) WHERE sale_id IS NOT NULL AND installment_number IS NOT NULL;
CREATE INDEX idx_collection_notes_installment_id ON collection_notes(installment_id);
CREATE INDEX idx_collection_notes_customer_id ON collection_notes(customer_id);
CREATE INDEX idx_supplier_dues_supplier_id ON supplier_dues(supplier_id);
CREATE INDEX idx_supplier_dues_purchase_id ON supplier_dues(purchase_id);
CREATE INDEX idx_transactions_sale_id ON transactions(sale_id);
CREATE INDEX idx_transactions_installment_id ON transactions(installment_id);
CREATE INDEX idx_transactions_supplier_due_id ON transactions(supplier_due_id);
CREATE INDEX idx_transactions_unit_id ON transactions(unit_id);
CREATE INDEX idx_transactions_purchase_id ON transactions(purchase_id);
CREATE INDEX idx_transactions_branch_id ON transactions(branch_id);
CREATE INDEX idx_traffic_sale_id ON traffic(sale_id);
CREATE INDEX idx_traffic_unit_id ON traffic(unit_id);
CREATE INDEX idx_traffic_branch_id ON traffic(branch_id);
CREATE INDEX idx_notifications_module_entity ON notifications(module_id,entity_kind,entity_id);
CREATE INDEX idx_audit_logs_entity_time ON audit_logs(entity_kind,entity_id,occurred_at DESC);
CREATE UNIQUE INDEX uq_outgoing_number ON outgoing_records(lower(trim(outgoing_number))) WHERE outgoing_number IS NOT NULL AND trim(outgoing_number)<>'';
CREATE INDEX idx_outgoing_chassis ON outgoing_records(lower(trim(chassis_key))) WHERE chassis_key IS NOT NULL AND trim(chassis_key)<>'';
CREATE INDEX idx_outgoing_motor ON outgoing_records(lower(trim(motor_key))) WHERE motor_key IS NOT NULL AND trim(motor_key)<>'';
CREATE INDEX idx_outgoing_national_id ON outgoing_records(national_id);
CREATE UNIQUE INDEX uq_purchase_number ON purchases(trim(purchase_number)) WHERE purchase_number IS NOT NULL AND trim(purchase_number)<>'';
CREATE INDEX idx_purchases_supplier_date ON purchases(supplier_id,purchase_date);
CREATE INDEX idx_purchases_date ON purchases(purchase_date);
CREATE INDEX idx_purchases_branch_id ON purchases(branch_id);
CREATE UNIQUE INDEX uq_purchase_item_line ON purchase_items(purchase_id,line_number) WHERE purchase_id IS NOT NULL AND line_number IS NOT NULL;
CREATE INDEX idx_purchase_items_product_id ON purchase_items(product_id);
CREATE INDEX idx_purchase_items_unit_id ON purchase_items(unit_id);
CREATE INDEX idx_sale_guarantors_sale_id ON sale_guarantors(sale_id);
CREATE INDEX idx_sale_guarantors_customer_id ON sale_guarantors(customer_id);
CREATE INDEX idx_sale_guarantors_guarantor_id ON sale_guarantors(guarantor_id);

INSERT INTO bakry_sqlite_index_registry VALUES
 ('products','bySupplierId','column',NULL,'supplier_id','idx_products_supplier_id'),
 ('units','byProductId','column',NULL,'product_id','idx_units_product_id'),
 ('units','bySupplierId','column',NULL,'supplier_id','idx_units_supplier_id'),
 ('units','byBranchId','column',NULL,'branch_id','idx_units_branch_id'),
 ('units','byChassis','column',NULL,'chassis_key','idx_units_chassis_key'),
 ('units','byMotor','column',NULL,'motor_key','idx_units_motor_key'),
 ('sales','byCustomerId','column',NULL,'customer_id','idx_sales_customer_id'),
 ('sales','byUnitId','column',NULL,'unit_id','idx_sales_unit_id'),
 ('sales','byBranchId','column',NULL,'branch_id','idx_sales_branch_id'),
 ('sales','byInvoiceNo','column',NULL,'invoice_no','uq_sales_invoice_no'),
 ('sales','bySaleDate','column',NULL,'sale_date','idx_sales_sale_date'),
 ('installments','byCustomerId','column',NULL,'customer_id','idx_installments_customer_id'),
 ('installments','byDueDate','column',NULL,'due_date','idx_installments_due_date'),
 ('collection_notes','byInstallmentId','column',NULL,'installment_id','idx_collection_notes_installment_id'),
 ('collection_notes','byCustomerId','column',NULL,'customer_id','idx_collection_notes_customer_id'),
 ('supplier_dues','bySupplierId','column',NULL,'supplier_id','idx_supplier_dues_supplier_id'),
 ('supplier_dues','byPurchaseId','column',NULL,'purchase_id','idx_supplier_dues_purchase_id'),
 ('transactions','bySaleId','column',NULL,'sale_id','idx_transactions_sale_id'),
 ('transactions','byInstallmentId','column',NULL,'installment_id','idx_transactions_installment_id'),
 ('transactions','bySupplierDueId','column',NULL,'supplier_due_id','idx_transactions_supplier_due_id'),
 ('transactions','byUnitId','column',NULL,'unit_id','idx_transactions_unit_id'),
 ('transactions','byPurchaseId','column',NULL,'purchase_id','idx_transactions_purchase_id'),
 ('transactions','byBranchId','column',NULL,'branch_id','idx_transactions_branch_id'),
 ('traffic','bySaleId','column',NULL,'sale_id','idx_traffic_sale_id'),
 ('traffic','byUnitId','column',NULL,'unit_id','idx_traffic_unit_id'),
 ('traffic','byBranchId','column',NULL,'branch_id','idx_traffic_branch_id'),
 ('outgoing_records','byNationalId','column',NULL,'national_id','idx_outgoing_national_id'),
 ('outgoing_records','byOutgoingNumber','column',NULL,'outgoing_number','uq_outgoing_number'),
 ('outgoing_records','byChassis','column',NULL,'chassis_key','idx_outgoing_chassis'),
 ('outgoing_records','byMotor','column',NULL,'motor_key','idx_outgoing_motor'),
 ('purchases','bySupplierId','column',NULL,'supplier_id','idx_purchases_supplier_date'),
 ('purchases','byPurchaseDate','column',NULL,'purchase_date','idx_purchases_date'),
 ('purchases','byBranchId','column',NULL,'branch_id','idx_purchases_branch_id'),
 ('purchase_items','byPurchaseId','column',NULL,'purchase_id','uq_purchase_item_line'),
 ('purchase_items','byProductId','column',NULL,'product_id','idx_purchase_items_product_id'),
 ('purchase_items','byUnitId','column',NULL,'unit_id','idx_purchase_items_unit_id'),
 ('sale_guarantors','bySaleId','column',NULL,'sale_id','idx_sale_guarantors_sale_id'),
 ('sale_guarantors','byCustomerId','column',NULL,'customer_id','idx_sale_guarantors_customer_id'),
 ('sale_guarantors','byGuarantorId','column',NULL,'guarantor_id','idx_sale_guarantors_guarantor_id');

-- Important unique lookups used by the independent outgoing register and invoices.
-- The module page remains independent; no FK to sales or inventory is introduced for outgoing_records.

