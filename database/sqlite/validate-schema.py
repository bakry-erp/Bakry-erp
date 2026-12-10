#!/usr/bin/env python3
"""Validate clean SQLite v1 plus additive v2 domain and v3 typed-repository migrations."""
from __future__ import annotations
import hashlib
import json
import sqlite3
from pathlib import Path

HERE = Path(__file__).resolve().parent
SQL_V1 = (HERE / "schema-v1.sql").read_text(encoding="utf-8")
SQL_V2 = (HERE / "schema-v2.sql").read_text(encoding="utf-8")
SQL_V3 = (HERE / "schema-v3.sql").read_text(encoding="utf-8")
STORE_MAP = json.loads((HERE / "store-map-v1.json").read_text(encoding="utf-8"))
MIGRATION_MANIFEST = json.loads((HERE / "schema-migrations.json").read_text(encoding="utf-8"))


def scalar(connection: sqlite3.Connection, sql: str, params: tuple = ()) -> int:
    return int(connection.execute(sql, params).fetchone()[0])


def main() -> None:
    assert MIGRATION_MANIFEST["formatVersion"] == 1
    assert MIGRATION_MANIFEST["latestVersion"] == 3
    assert [item["version"] for item in MIGRATION_MANIFEST["migrations"]] == [2, 3]
    for item in MIGRATION_MANIFEST["migrations"]:
        migration_bytes = (HERE / item["file"]).read_bytes()
        assert hashlib.sha256(migration_bytes).hexdigest() == item["sha256"], item["file"]

    connection = sqlite3.connect(":memory:")
    connection.execute("PRAGMA foreign_keys=ON")
    connection.executescript(SQL_V1)
    baseline_expected = STORE_MAP["operationalStores"]
    baseline_existing = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert set(baseline_expected).issubset(baseline_existing), "A v1 operational table is missing"

    # Keep the original JSON contract and its indexes usable after the v2 migration.
    sample = {"id": 1001, "saleId": 77, "status": "pending", "amount": 2500.0, "extra": {"note": "test"}}
    connection.execute(
        "INSERT INTO installments(id, cloud_uuid, cloud_revision, payload_json) VALUES(?,?,?,?)",
        (sample["id"], "test-uuid", 0, json.dumps(sample, ensure_ascii=False)),
    )
    assert scalar(connection, "SELECT COUNT(*) FROM installments") == 1
    by_sale = connection.execute(
        "SELECT json_extract(payload_json, '$.amount') FROM installments "
        "WHERE json_type(payload_json, '$.saleId')='integer' "
        "AND json_extract(payload_json, '$.saleId')=?", (77,)
    ).fetchone()[0]
    assert by_sale == 2500.0

    connection.executescript(SQL_V2)
    connection.executescript(SQL_V3)
    stores = scalar(connection, "SELECT COUNT(*) FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active'")
    modules = scalar(connection, "SELECT COUNT(*) FROM bakry_sqlite_module_registry")
    relationships = scalar(connection, "SELECT COUNT(*) FROM bakry_sqlite_relationship_registry")
    registered_indexes = scalar(connection, "SELECT COUNT(*) FROM bakry_sqlite_index_registry")
    assert stores == 19, stores
    assert modules == 22, modules
    assert relationships == 31, relationships
    assert registered_indexes == 42, registered_indexes
    typed_fields = scalar(connection, "SELECT COUNT(*) FROM bakry_sqlite_field_registry")
    delete_policies = scalar(connection, "SELECT COUNT(*) FROM bakry_sqlite_delete_policy")
    assert typed_fields == 104, typed_fields
    assert delete_policies == 19, delete_policies
    required_guarantor_fields = {row[0] for row in connection.execute("SELECT field_name FROM bakry_sqlite_field_registry WHERE store_name='sale_guarantors' AND required=1")}
    assert required_guarantor_fields == {"saleId", "slotNumber", "displayName"}, required_guarantor_fields

    # Representative domain chain: supplier -> purchase -> item -> resulting unit -> sale -> installment.
    def insert_record(table: str, record_id: int, body: dict) -> None:
        connection.execute(
            f"INSERT INTO {table}(id,cloud_uuid,cloud_revision,payload_json) VALUES(?,?,?,?)",
            (record_id, None, 0, json.dumps(body, ensure_ascii=False)),
        )

    insert_record("customers", 10, {"id": 10, "name": "عميل تجريبي"})
    insert_record("suppliers", 20, {"id": 20, "name": "مورد تجريبي"})
    insert_record("branches", 30, {"id": 30, "name": "فرع تجريبي"})
    insert_record("products", 40, {"id": 40, "name": "منتج تجريبي"})
    connection.execute("UPDATE customers SET display_name=? WHERE id=?", ("عميل تجريبي", 10))
    connection.execute("UPDATE suppliers SET display_name=? WHERE id=?", ("مورد تجريبي", 20))
    connection.execute("UPDATE branches SET branch_name=?, branch_uuid=? WHERE id=?", ("فرع تجريبي", "branch-30", 30))
    connection.execute("UPDATE products SET product_name=?, supplier_id=? WHERE id=?", ("منتج تجريبي", 20, 40))
    connection.execute(
        "INSERT INTO purchases(id,cloud_revision,payload_json,supplier_id,branch_id,purchase_number,purchase_date,status,total_amount) "
        "VALUES(?,?,?,?,?,?,?,?,?)",
        (50, 0, json.dumps({"id": 50, "purchaseNumber": "PUR-50"}), 20, 30, "PUR-50", "2026-12-06", "posted", 80000),
    )
    connection.execute(
        "INSERT INTO units(id,cloud_revision,payload_json,product_id,supplier_id,branch_id,chassis_key,motor_key) "
        "VALUES(?,?,?,?,?,?,?,?)",
        (60, 0, json.dumps({"id": 60, "chassis": "CH-60"}), 40, 20, 30, "ch-60", "mt-60"),
    )
    connection.execute(
        "INSERT INTO purchase_items(id,cloud_revision,payload_json,purchase_id,product_id,unit_id,line_number,quantity,unit_cost,line_total) "
        "VALUES(?,?,?,?,?,?,?,?,?,?)",
        (70, 0, json.dumps({"id": 70}), 50, 40, 60, 1, 1, 80000, 80000),
    )
    connection.execute(
        "INSERT INTO sales(id,cloud_revision,payload_json,customer_id,unit_id,branch_id,invoice_no,sale_date) "
        "VALUES(?,?,?,?,?,?,?,?)",
        (80, 0, json.dumps({"id": 80, "invoiceNo": "INV-80"}), 10, 60, 30, "INV-80", "2026-12-06"),
    )
    connection.execute(
        "INSERT INTO installments(id,cloud_revision,payload_json,sale_id,customer_id,installment_number,due_date,amount,paid_amount,payment_status) "
        "VALUES(?,?,?,?,?,?,?,?,?,?)",
        (90, 0, json.dumps({"id": 90, "saleId": 80, "amount": 5000}), 80, 10, 1, "2027-01-06", 5000, 0, "due"),
    )
    connection.execute(
        "INSERT INTO sale_guarantors(id,cloud_revision,payload_json,sale_id,customer_id,slot_number,display_name) "
        "VALUES(?,?,?,?,?,?,?)",
        (91, 0, json.dumps({"id": 91}), 80, 10, 1, "ضامن تجريبي"),
    )
    connection.execute(
        "INSERT INTO collection_notes(id,cloud_revision,payload_json,sale_id,installment_id,customer_id) "
        "VALUES(?,?,?,?,?,?)",
        (92, 0, json.dumps({"id": 92}), 80, 90, 10),
    )
    connection.execute(
        "INSERT INTO outgoing_records(id,cloud_revision,payload_json,outgoing_number,chassis_key,motor_key) "
        "VALUES(?,?,?,?,?,?)",
        (100, 0, json.dumps({"id": 100}), "OUT-100", "out-ch-100", "out-mt-100"),
    )
    # Chassis and motor are searchable identifiers, not global natural keys.
    connection.execute(
        "INSERT INTO units(id,cloud_revision,payload_json,chassis_key,motor_key) VALUES(?,?,?,?,?)",
        (61, 0, json.dumps({"id": 61}), "ch-60", "mt-60"),
    )
    connection.execute(
        "INSERT INTO outgoing_records(id,cloud_revision,payload_json,outgoing_number,chassis_key,motor_key) "
        "VALUES(?,?,?,?,?,?)",
        (102, 0, json.dumps({"id": 102}), "OUT-102", "out-ch-100", "out-mt-100"),
    )

    assert scalar(connection, "SELECT COUNT(*) FROM sales WHERE customer_id=?", (10,)) == 1
    assert scalar(connection, "SELECT COUNT(*) FROM installments WHERE sale_id=?", (80,)) == 1
    assert scalar(connection, "SELECT COUNT(*) FROM sale_guarantors WHERE sale_id=?", (80,)) == 1
    assert scalar(connection, "SELECT COUNT(*) FROM collection_notes WHERE installment_id=?", (90,)) == 1
    assert scalar(connection, "SELECT COUNT(*) FROM purchases WHERE supplier_id=? AND branch_id=?", (20, 30)) == 1
    connection.commit()

    # Direct foreign keys reject orphan links. Outgoing register uniqueness is independent of sales.
    try:
        connection.execute("UPDATE sales SET customer_id=? WHERE id=?", (9999, 80))
        raise AssertionError("Foreign key accepted an unknown customer")
    except sqlite3.IntegrityError as error:
        assert "FOREIGN KEY" in str(error).upper()
    connection.rollback()
    try:
        connection.execute(
            "INSERT INTO outgoing_records(id,cloud_revision,payload_json,outgoing_number) VALUES(?,?,?,?)",
            (101, 0, json.dumps({"id": 101}), "out-100"),
        )
        raise AssertionError("Outgoing number uniqueness was not enforced")
    except sqlite3.IntegrityError as error:
        assert "UNIQUE" in str(error).upper()
    connection.rollback()

    # V2 still keeps JSON payload lookup and transactional rollback support.
    assert scalar(connection, "SELECT COUNT(*) FROM installments WHERE json_extract(payload_json,'$.saleId')=?", (77,)) == 1
    connection.execute("BEGIN")
    connection.execute(
        "INSERT INTO bakry_cloud_outbox(operation_uuid,store_name,record_uuid,action,payload_json) VALUES(?,?,?,?,?)",
        ("op-1", "installments", "test-uuid", "put", json.dumps({"operation_uuid": "op-1"})),
    )
    connection.rollback()
    assert scalar(connection, "SELECT COUNT(*) FROM bakry_cloud_outbox") == 0

    fk_errors = connection.execute("PRAGMA foreign_key_check").fetchall()
    assert not fk_errors, fk_errors
    integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
    assert integrity == "ok", integrity
    print(
        f"PASS: schema v3; {stores} record stores; {modules} modules; {relationships} relationships; "
        f"{registered_indexes} indexes; {typed_fields} typed fields; {delete_policies} delete policies; "
        f"domain FK chain; outgoing-number uniqueness; repeated chassis/motor allowed; rollback; integrity_check={integrity}"
    )
    connection.close()


if __name__ == "__main__":
    main()
