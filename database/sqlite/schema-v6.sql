-- Schema v6: lossless JSON merge import without discarding natural-key duplicates.
-- Imported records keep their original business identifiers; ordinary records
-- retain the existing uniqueness guarantees through partial unique indexes.
ALTER TABLE customers ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE guarantors ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE suppliers ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE products ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE units ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE sales ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE installments ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE transactions ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE supplier_dues ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE audit_logs ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE branches ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE defaults ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE traffic ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE notifications ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE collection_notes ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE outgoing_records ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE purchases ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));
ALTER TABLE purchase_items ADD COLUMN imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1));

-- sale_guarantors had an inline UNIQUE(sale_id,slot_number) constraint. Rebuild it
-- as a partial uniqueness rule so a source backup with historical duplicate slot
-- labels can be preserved without weakening ordinary data entry.
CREATE TABLE sale_guarantors_v6 (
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
  imported_from_json INTEGER NOT NULL DEFAULT 0 CHECK(imported_from_json IN (0,1))
);
INSERT INTO sale_guarantors_v6(
  id,cloud_uuid,cloud_revision,payload_json,sale_id,customer_id,guarantor_id,
  slot_number,display_name,phone_cipher,national_id_cipher,address,relation_label,created_at,imported_from_json
)
SELECT id,cloud_uuid,cloud_revision,payload_json,sale_id,customer_id,guarantor_id,
       slot_number,display_name,phone_cipher,national_id_cipher,address,relation_label,created_at,0
FROM sale_guarantors;
DROP TABLE sale_guarantors;
ALTER TABLE sale_guarantors_v6 RENAME TO sale_guarantors;

DROP INDEX uq_sales_invoice_no;
CREATE UNIQUE INDEX uq_sales_invoice_no ON sales(trim(invoice_no))
  WHERE imported_from_json=0 AND invoice_no IS NOT NULL AND trim(invoice_no)<>'';
DROP INDEX uq_branches_branch_uuid;
CREATE UNIQUE INDEX uq_branches_branch_uuid ON branches(branch_uuid)
  WHERE imported_from_json=0 AND branch_uuid IS NOT NULL AND trim(branch_uuid)<>'';
DROP INDEX uq_installments_sale_number;
CREATE UNIQUE INDEX uq_installments_sale_number ON installments(sale_id,installment_number)
  WHERE imported_from_json=0 AND sale_id IS NOT NULL AND installment_number IS NOT NULL;
DROP INDEX uq_outgoing_number;
CREATE UNIQUE INDEX uq_outgoing_number ON outgoing_records(lower(trim(outgoing_number)))
  WHERE imported_from_json=0 AND outgoing_number IS NOT NULL AND trim(outgoing_number)<>'';
DROP INDEX uq_purchase_number;
CREATE UNIQUE INDEX uq_purchase_number ON purchases(trim(purchase_number))
  WHERE imported_from_json=0 AND purchase_number IS NOT NULL AND trim(purchase_number)<>'';
DROP INDEX uq_purchase_item_line;
CREATE UNIQUE INDEX uq_purchase_item_line ON purchase_items(purchase_id,line_number)
  WHERE imported_from_json=0 AND purchase_id IS NOT NULL AND line_number IS NOT NULL;
CREATE UNIQUE INDEX uq_sale_guarantors_sale_slot ON sale_guarantors(sale_id,slot_number)
  WHERE imported_from_json=0;
CREATE INDEX idx_sale_guarantors_sale_id ON sale_guarantors(sale_id);
CREATE INDEX idx_sale_guarantors_customer_id ON sale_guarantors(customer_id);
CREATE INDEX idx_sale_guarantors_guarantor_id ON sale_guarantors(guarantor_id);

-- Import history is an idempotency guard and audit summary only; it never stores
-- source record bodies and is not used as an archive in place of live import.
CREATE TABLE bakry_json_import_history (
  import_id TEXT PRIMARY KEY NOT NULL,
  source_sha256 TEXT NOT NULL UNIQUE CHECK(length(source_sha256)=64),
  source_file_name TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  source_record_count INTEGER NOT NULL CHECK(source_record_count>=0),
  imported_record_count INTEGER NOT NULL CHECK(imported_record_count>=0),
  table_counts_json TEXT NOT NULL CHECK(json_valid(table_counts_json)),
  remapped_ids_json TEXT NOT NULL CHECK(json_valid(remapped_ids_json)),
  unresolved_relationships_json TEXT NOT NULL CHECK(json_valid(unresolved_relationships_json))
);
