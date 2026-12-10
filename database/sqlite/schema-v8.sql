-- Schema v8: independent legal case records linked to existing customer/sale data.
-- Additive only: no existing customer, guarantor, sale or financial record is rewritten.
CREATE TABLE cases_records (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
  cloud_uuid TEXT,
  cloud_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE INDEX cases_records_by_person_name
  ON cases_records(json_type(payload_json, '$.personName'), lower(json_extract(payload_json, '$.personName')));
CREATE INDEX cases_records_by_national_id
  ON cases_records(json_type(payload_json, '$.nationalId'), json_extract(payload_json, '$.nationalId'));
CREATE INDEX cases_records_by_case_number
  ON cases_records(json_type(payload_json, '$.caseNumber'), json_extract(payload_json, '$.caseNumber'));
INSERT INTO bakry_sqlite_store_registry(store_name,store_kind,owner_module,schema_version,payload_column)
VALUES ('cases_records','record','cases',8,'payload_json');
INSERT INTO bakry_sqlite_module_registry(module_id,title,module_kind,schema_version,status,definition_json)
VALUES ('cases','القضايا','entity',8,'schema-ready','{"stores":["cases_records"],"desktopOnly":true}');
INSERT INTO bakry_sqlite_relationship_registry
VALUES ('cases_records.customer_id','cases','cases_records','linkedCustomerId','customers','customers','id','many-to-one','application','N/A',1,'ربط القضية بسجل عميل موجود دون تكرار بيانات العميل.'),
       ('cases_records.guarantor_sale_id','cases','cases_records','linkedSaleId','sales','sales','id','many-to-one','application','N/A',1,'ربط قضية الضامن بفاتورة البيع التي تحتوي بيانات الضامن؛ guarantorSlot يحدد الضامن.' );
INSERT INTO bakry_sqlite_index_registry VALUES
 ('cases_records','byPersonName','json','personName',NULL,'cases_records_by_person_name'),
 ('cases_records','byNationalId','json','nationalId',NULL,'cases_records_by_national_id'),
 ('cases_records','byCaseNumber','json','caseNumber',NULL,'cases_records_by_case_number');
INSERT INTO bakry_sqlite_delete_policy(store_name,policy_mode,reason)
VALUES ('cases_records','allow','يسمح بحذف سجل القضية منفردًا؛ لا يحذف العميل أو الضامن أو ملف الصورة تلقائيًا.');
