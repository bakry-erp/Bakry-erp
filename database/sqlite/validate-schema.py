#!/usr/bin/env python3
"""Run the SQLite schema using Python's SQLite engine and verify its core invariants."""
from __future__ import annotations
import json
import sqlite3
from pathlib import Path

HERE = Path(__file__).resolve().parent
SQL = (HERE / "schema-v1.sql").read_text(encoding="utf-8")
STORE_MAP = json.loads((HERE / "store-map-v1.json").read_text(encoding="utf-8"))


def main() -> None:
    connection = sqlite3.connect(":memory:")
    connection.execute("PRAGMA foreign_keys=ON")
    connection.executescript(SQL)

    expected = STORE_MAP["operationalStores"]
    existing = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert set(expected).issubset(existing), "One or more operational tables are missing"

    sample = {"id": 1001, "saleId": 77, "status": "pending", "amount": 2500.0, "extra": {"note": "test"}}
    connection.execute(
        "INSERT INTO installments(id, cloud_uuid, cloud_revision, payload_json) VALUES(?,?,?,?)",
        (sample["id"], "test-uuid", 0, json.dumps(sample, ensure_ascii=False)),
    )
    count = connection.execute("SELECT COUNT(*) FROM installments").fetchone()[0]
    connection.commit()
    assert count == 1
    by_sale = connection.execute(
        "SELECT json_extract(payload_json, '$.amount') FROM installments "
        "WHERE json_type(payload_json, '$.saleId')='integer' "
        "AND json_extract(payload_json, '$.saleId')=?", (77,)
    ).fetchone()[0]
    assert by_sale == 2500.0
    by_status = connection.execute(
        "SELECT COUNT(*) FROM installments WHERE json_extract(payload_json, '$.status')=?", ("pending",)
    ).fetchone()[0]
    assert by_status == 1

    # Verify outbox + record can be committed/rolled back as one transaction.
    connection.execute("BEGIN")
    connection.execute(
        "INSERT INTO bakry_cloud_outbox(operation_uuid, store_name, record_uuid, action, payload_json) VALUES(?,?,?,?,?)",
        ("op-1", "installments", "test-uuid", "put", json.dumps({"operation_uuid": "op-1"})),
    )
    connection.rollback()
    assert connection.execute("SELECT COUNT(*) FROM bakry_cloud_outbox").fetchone()[0] == 0

    # Required SQLite indexes must exist.
    indexes = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='index'")}
    assert {"installments_by_sale_id", "installments_by_status", "collection_notes_by_sale_id"}.issubset(indexes)
    integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
    assert integrity == "ok", integrity
    print(f"PASS: {len(expected)} operational tables; indexed lookup; outbox rollback; integrity_check={integrity}")
    connection.close()


if __name__ == "__main__":
    main()
