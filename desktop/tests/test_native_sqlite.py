from __future__ import annotations

import base64
import hashlib
import json
import shutil

import pytest
from pathlib import Path

from fastapi.testclient import TestClient

from desktop.backend.native_sqlite import NativeSQLiteEngine, CLEAN_DATABASE_NAME, SCHEMA_VERSION
from desktop.backend.api import create_api_app, EXPECTED_ORIGIN

ROOT = Path(__file__).resolve().parents[2]


def test_native_database_migrates_to_existing_schema_v7(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    opened = engine.dispatch("open-clean-database", {})
    assert opened["opened"] is True
    assert opened["schemaVersion"] == SCHEMA_VERSION == 8
    startup = engine.dispatch("database-startup-check", {"databaseName": CLEAN_DATABASE_NAME})
    assert startup["passed"] is True
    assert startup["quickCheck"] == "ok"
    assert opened["indexedDbTouched"] is False
    engine.dispatch("close-clean-database", {})


def test_schema_migration_checksums_accept_windows_crlf_checkout(tmp_path: Path):
    # Simulate Windows Git checkout converting tracked SQL files from LF to CRLF.
    copied_root = tmp_path / "project"
    schema_source = ROOT / "database" / "sqlite"
    schema_target = copied_root / "database" / "sqlite"
    shutil.copytree(schema_source, schema_target)

    manifest = json.loads((schema_target / "schema-migrations.json").read_text(encoding="utf-8"))
    for migration in manifest.get("migrations", []):
        sql_path = schema_target / migration["file"]
        original = sql_path.read_bytes()
        normalized = original.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
        sql_path.write_bytes(normalized.replace(b"\n", b"\r\n"))

    engine = NativeSQLiteEngine(copied_root, tmp_path / "data")
    opened = engine.dispatch("open-clean-database", {})
    assert opened["opened"] is True
    assert opened["schemaVersion"] == SCHEMA_VERSION == 8
    assert engine.dispatch("database-startup-check", {"databaseName": CLEAN_DATABASE_NAME})["passed"] is True
    engine.dispatch("close-clean-database", {})


def test_native_sale_invoice_financial_cascade_is_scoped_atomic_and_journaled(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [
            {"store": "sales", "method": "put", "value": {"id": 63001, "invoiceNo": "INV-NATIVE-63001"}},
            {"store": "installments", "method": "put", "value": {"id": 63002, "saleId": 63001, "installmentNumber": 1, "amount": 1000}},
            {"store": "collection_notes", "method": "put", "value": {"id": 63003, "saleId": 63001, "installmentId": 63002, "note": "native test"}},
            {"store": "collection_notes", "method": "put", "value": {"id": 63009, "installmentId": 63002, "note": "legacy installment-only note"}},
            {"store": "transactions", "method": "put", "value": {"id": 63004, "saleId": 63001, "category": "مقدم قسط", "refId": 63001, "amount": 1000}},
            {"store": "transactions", "method": "put", "value": {"id": 63005, "installmentId": 63002, "category": "قسط شهري", "refId": 63002, "amount": 100}},
            {"store": "transactions", "method": "put", "value": {"id": 63006, "category": "مبيعات كاش", "refId": 63001, "amount": 500}},
            {"store": "sale_guarantors", "method": "put", "value": {"id": 63007, "saleId": 63001, "slotNumber": 1, "displayName": "ضامن اختبار"}},
            {"store": "traffic", "method": "put", "value": {"id": 63008, "saleId": 63001, "trafficStatus": "قيد المتابعة"}},
        ],
        "options": {"mode": "readwrite"},
    })

    for store, record_id in [("transactions", 63004), ("installments", 63002), ("collection_notes", 63003), ("sale_guarantors", 63007)]:
        with pytest.raises(RuntimeError):
            engine.dispatch("database-execute", {
                "databaseName": database,
                "operations": [{"store": store, "method": "delete", "key": record_id}],
                "options": {"mode": "readwrite"},
            })

    result = engine.dispatch("database-commit-batch", {
        "databaseName": database,
        "payload": {
            "financialCascade": {
                "type": "sale-invoice-delete-v1", "saleId": 63001,
                "installmentIds": [63002], "transactionIds": [63004, 63005, 63006],
                "collectionNoteIds": [63003, 63009], "saleGuarantorIds": [63007], "deleteUnit": False, "unitId": None,
            },
            "writes": [
                {"store": "traffic", "method": "put", "value": {"id": 63008, "saleId": None, "trafficStatus": "قيد المتابعة", "linkNote": "تم فك الربط"}},
                {"store": "sales", "method": "delete", "key": 63001},
            ],
        },
    })
    assert result["financialCascade"] == {
        "saleId": 63001, "deletedTransactions": 3,
        "deletedCollectionNotes": 2, "deletedInstallments": 1, "deletedSaleGuarantors": 1,
    }
    for store, record_id in [
        ("sales", 63001), ("installments", 63002), ("collection_notes", 63003), ("collection_notes", 63009),
        ("transactions", 63004), ("transactions", 63005), ("transactions", 63006), ("sale_guarantors", 63007),
    ]:
        rows = engine.dispatch("database-execute", {
            "databaseName": database,
            "operations": [{"store": store, "method": "get", "key": record_id}],
            "options": {"mode": "readonly"},
        })
        assert rows == [None]

    traffic_record = engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "traffic", "method": "get", "key": 63008}], "options": {"mode": "readonly"}})[0]
    assert traffic_record["saleId"] is None

    journal = engine.dispatch("database-change-journal-pending", {"databaseName": database})
    financial_deletes = {(row["store"], row["recordId"]) for row in journal["records"] if row["operation"] == "delete"}
    assert {("transactions", "63004"), ("transactions", "63005"), ("transactions", "63006"),
            ("collection_notes", "63003"), ("installments", "63002" )}.issubset(financial_deletes)
    engine.dispatch("close-clean-database", {})


def test_native_sale_invoice_cascade_rejects_foreign_rows_and_rolls_back_late_failure(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [
            {"store": "customers", "method": "put", "value": {"id": 64000, "displayName": "Existing"}},
            {"store": "sales", "method": "put", "value": {"id": 64001, "invoiceNo": "INV-NATIVE-64001"}},
            {"store": "installments", "method": "put", "value": {"id": 64002, "saleId": 64001, "installmentNumber": 1, "amount": 1000}},
            {"store": "transactions", "method": "put", "value": {"id": 64003, "saleId": 64001, "category": "قبض", "amount": 100}},
            {"store": "transactions", "method": "put", "value": {"id": 64004, "category": "مصروف مستقل", "refId": 99999, "amount": 30}},
        ],
        "options": {"mode": "readwrite"},
    })
    invalid_plan = {
        "type": "sale-invoice-delete-v1", "saleId": 64001,
        "installmentIds": [64002], "transactionIds": [64003, 64004],
        "collectionNoteIds": [], "saleGuarantorIds": [], "deleteUnit": False, "unitId": None,
    }
    with pytest.raises(RuntimeError, match="حركات الخزنة الفعلية لا تطابق"):
        engine.dispatch("database-commit-batch", {
            "databaseName": database,
            "payload": {"financialCascade": invalid_plan, "writes": [{"store": "sales", "method": "delete", "key": 64001}]},
        })
    assert engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "sales", "method": "get", "key": 64001}], "options": {"mode": "readonly"}})[0]

    valid_plan = {**invalid_plan, "transactionIds": [64003]}
    with pytest.raises(Exception):
        engine.dispatch("database-commit-batch", {
            "databaseName": database,
            "payload": {
                "financialCascade": valid_plan,
                "writes": [
                    {"store": "sales", "method": "delete", "key": 64001},
                    {"store": "customers", "method": "add", "value": {"id": 64000, "displayName": "Duplicate"}},
                ],
            },
        })
    for store, record_id in [("sales", 64001), ("installments", 64002), ("transactions", 64003), ("transactions", 64004)]:
        rows = engine.dispatch("database-execute", {
            "databaseName": database, "operations": [{"store": store, "method": "get", "key": record_id}],
            "options": {"mode": "readonly"},
        })
        assert rows[0] is not None
    engine.dispatch("close-clean-database", {})


def test_native_sqlite_crud_and_atomic_rollback(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    inserted = engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "add", "value": {"id": 910001, "displayName": "اختبار Windows"}}],
        "options": {"mode": "readwrite"},
    })
    assert inserted == [910001]
    read = engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "get", "key": 910001}],
        "options": {"mode": "readonly"},
    })
    assert read[0]["displayName"] == "اختبار Windows"

    try:
        engine.dispatch("database-execute", {
            "databaseName": CLEAN_DATABASE_NAME,
            "operations": [
                {"store": "customers", "method": "add", "value": {"id": 910002, "displayName": "يجب التراجع"}},
                {"store": "not_registered_store", "method": "count"},
            ],
            "options": {"mode": "readwrite"},
        })
    except ValueError:
        pass
    else:
        raise AssertionError("expected unregistered store to reject transaction")

    rolled_back = engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "get", "key": 910002}],
        "options": {"mode": "readonly"},
    })
    assert rolled_back[0] is None
    engine.dispatch("close-clean-database", {})


def test_native_backup_is_verified_and_persisted_outside_app(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    saved = engine.dispatch("desktop-save-backup", {"databaseName": CLEAN_DATABASE_NAME, "automatic": True})
    assert saved["saved"] is True and saved["verified"] is True
    path = Path(saved["location"]) / saved["filename"]
    raw = path.read_bytes()
    assert raw.startswith(b"SQLite format 3\x00")
    assert hashlib.sha256(raw).hexdigest() == saved["sha256"]
    assert "Auto" in path.name
    engine.dispatch("close-clean-database", {})


def test_loopback_api_requires_expected_origin_and_token(tmp_path: Path):
    app = create_api_app(ROOT, tmp_path, desktop_token="test-desktop-token-1234567890-0123456789")
    with TestClient(app) as client:
        rejected = client.get("/bootstrap", headers={"host": "127.0.0.1:18081", "origin": "https://evil.example"})
        assert rejected.status_code == 403
        boot = client.get("/bootstrap", headers={"host": "127.0.0.1:18081", "origin": EXPECTED_ORIGIN})
        assert boot.status_code == 200
        assert boot.json()["token"] == "test-desktop-token-1234567890-0123456789"
        no_token = client.post("/rpc", headers={"host": "127.0.0.1:18081", "origin": EXPECTED_ORIGIN}, json={"action": "hello", "payload": {}})
        assert no_token.status_code == 403
        hello = client.post("/rpc", headers={"host": "127.0.0.1:18081", "origin": EXPECTED_ORIGIN,
                                                "X-Bakry-Desktop-Token": "test-desktop-token-1234567890-0123456789"},
                            json={"action": "hello", "payload": {}})
        assert hello.status_code == 200
        assert hello.json()["workerType"] == "LocalFastAPI"
        assert hello.json()["sourceEngine"] == "SQLite Native/Python"


def test_native_json_import_preserves_archive_and_reports_progress(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    reports = []
    result = engine.dispatch("database-import-json-batch", {
        "databaseName": CLEAN_DATABASE_NAME,
        "importId": "desktop-test-import-1",
        "sourceFileName": "test.json",
        "sourceFormat": "JSON",
        "sourceSha256": "a" * 64,
        "totalRecords": 1,
        "tables": {"customers": [{"id": 920001, "displayName": "عميل اختبار"}]},
        "sourceEntries": [{"sourceName": "customers", "targetStore": "customers", "records": [{"id": 920001, "displayName": "عميل اختبار"}]}],
    }, reports.append)
    assert result["importedRecordCount"] == 1
    assert result["preservedRawRecords"] == 1
    assert result["importedOperationalRecords"] == 1
    assert result["skippedRecords"] == 0
    assert result["integrityCheck"] == "ok"
    assert reports[-1]["phase"] == "complete"
    assert reports[-1]["percent"] == 100
    read = engine.dispatch("database-execute", {"databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "get", "key": 920001}], "options": {"mode": "readonly"}})
    assert read[0]["displayName"] == "عميل اختبار"
    engine.dispatch("close-clean-database", {})


def test_desktop_ui_host_serves_the_existing_app_and_health_route():
    from desktop.ui_server import create_ui_app

    with TestClient(create_ui_app(ROOT)) as client:
        health = client.get('/health')
        assert health.status_code == 200
        assert health.json()['service'] == 'bakry-local-ui'
        home = client.get('/')
        assert home.status_code == 200
        assert 'Bakry' in home.text
        bridge = client.get('/js/data/sqlite-desktop-runtime-bridge.js')
        assert bridge.status_code == 200
        assert 'SQLite Native/Python' in bridge.text


def test_native_sqlite_json1_compatibility_functions(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    conn = engine._connect(tmp_path / "json-compatibility.sqlite")
    try:
        valid, invalid, extracted, value_type, root_type = conn.execute(
            "SELECT json_valid(?), json_valid(?), json_extract(?, '$.saleId'), "
            "json_type(?, '$.saleId'), json_type(?)",
            ('{"saleId": 42, "active": true}', '{broken', '{"saleId": 42, "active": true}',
             '{"saleId": 42, "active": true}', '[1, 2]')
        ).fetchone()
        assert valid == 1
        assert invalid == 0
        assert extracted == 42
        assert value_type == "integer"
        assert root_type == "array"
    finally:
        conn.close()


def test_native_sqlite_json1_fallback_includes_json_and_json_quote(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    conn = engine._connect(tmp_path / "json-functions.sqlite")
    try:
        canonical, quoted, valid = conn.execute(
            "SELECT json(?), json_quote(?), json_valid(?)",
            (' { "saleId" : 42 } ', "Bakry ERP", '{"ok":true}')
        ).fetchone()
        assert canonical == '{"saleId":42}'
        assert quoted == '"Bakry ERP"'
        assert valid == 1
    finally:
        conn.close()


def test_native_database_export_snapshot_is_valid_and_uses_compatibility_functions(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    result = engine.dispatch("database-export-snapshot", {"databaseName": CLEAN_DATABASE_NAME})
    raw = base64.b64decode(result["bytesBase64"])
    assert raw.startswith(b"SQLite format 3\x00")
    assert hashlib.sha256(raw).hexdigest() == result["sha256"]
    assert result["size"] == len(raw)
    engine.dispatch("close-clean-database", {})


def test_desktop_browser_to_ui_proxy_to_native_windows_bridge_round_trip(tmp_path: Path):
    """Exercise the Windows native bridge via the same authenticated UI proxy as SQLite."""
    from desktop.ui_server import create_ui_app

    token = "desktop-native-token-0123456789-abcdefghijklmnopqrstuvwxyz"

    class FakeNativeBridge:
        def __init__(self):
            self.calls = []

        def invoke_native(self, method, args):
            self.calls.append((method, args))
            if method == "get_native_status":
                return {"ready": True, "transport": "authenticated-loopback-fastapi"}
            if method == "get_app_data_location":
                return {"root": str(tmp_path), "caseImages": str(tmp_path / "صورة القضايا")}
            raise PermissionError("unlisted")

    fake_native = FakeNativeBridge()
    api_app = create_api_app(ROOT, tmp_path / "user-data", desktop_token=token, native_bridge=fake_native)
    ui_app = create_ui_app(ROOT)

    class ForwardingAsyncClient:
        def __init__(self, target): self.target = target; self.timeouts = []
        async def request(self, method, url, *, params=None, content=None, headers=None, timeout=None):
            self.timeouts.append(timeout)
            return self.target.request(method, url, params=params, content=content, headers=headers)
        async def aclose(self): return None

    with TestClient(api_app, base_url="http://127.0.0.1:18081") as api_client:
        with TestClient(ui_app, base_url="http://127.0.0.1:18080") as ui_client:
            ui_app.state.api_client = ForwardingAsyncClient(api_client)
            common = {"Origin": EXPECTED_ORIGIN}
            boot = ui_client.get("/api/local-sqlite/bootstrap", headers=common)
            assert boot.status_code == 200 and boot.json()["token"] == token
            auth = {**common, "X-Bakry-Desktop-Token": token}

            health = ui_client.get("/api/local-sqlite/native/health", headers=auth)
            assert health.status_code == 200
            assert health.json()["ready"] is True

            location = ui_client.post("/api/local-sqlite/native/rpc", headers=auth,
                json={"method": "get_app_data_location", "args": []})
            assert location.status_code == 200
            assert location.json()["root"] == str(tmp_path)
            assert fake_native.calls == [("get_native_status", []), ("get_app_data_location", [])]
            assert ui_app.state.api_client.timeouts == [190, 900, 900]

            denied = ui_client.post("/api/local-sqlite/native/rpc", headers={**auth, "Origin": "https://evil.example"},
                json={"method": "get_app_data_location", "args": []})
            assert denied.status_code == 403


def test_native_windows_rpc_requires_token_and_rejects_unavailable_bridge(tmp_path: Path):
    app = create_api_app(ROOT, tmp_path, desktop_token="native-rpc-auth-token-0123456789", native_bridge=None)
    with TestClient(app, base_url="http://127.0.0.1:18081") as client:
        headers = {"host": "127.0.0.1:18081", "origin": EXPECTED_ORIGIN}
        no_token = client.post("/native/rpc", headers=headers, json={"method": "get_native_status", "args": []})
        assert no_token.status_code == 403
        unavailable = client.post("/native/rpc", headers={**headers, "X-Bakry-Desktop-Token": "native-rpc-auth-token-0123456789"},
            json={"method": "get_native_status", "args": []})
        assert unavailable.status_code == 503


def test_desktop_browser_to_ui_proxy_to_native_sqlite_round_trip(tmp_path: Path):
    """Exercise the exact WebView fetch path through UI proxy, token bootstrap and SQLite RPC."""
    from desktop.ui_server import create_ui_app

    token = "desktop-e2e-token-0123456789-abcdefghijklmnopqrstuvwxyz"
    api_app = create_api_app(ROOT, tmp_path / "user-data", desktop_token=token)
    ui_app = create_ui_app(ROOT)

    class ForwardingAsyncClient:
        def __init__(self, target):
            self.target = target

        async def request(self, method, url, *, params=None, content=None, headers=None):
            return self.target.request(method, url, params=params, content=content, headers=headers)

        async def aclose(self):
            return None

    with TestClient(api_app, base_url="http://127.0.0.1:18081") as api_client:
        with TestClient(ui_app, base_url="http://127.0.0.1:18080") as ui_client:
            ui_app.state.api_client = ForwardingAsyncClient(api_client)
            common_headers = {"Origin": EXPECTED_ORIGIN}

            bootstrap = ui_client.get("/api/local-sqlite/bootstrap", headers=common_headers)
            assert bootstrap.status_code == 200
            assert bootstrap.json()["token"] == token

            rpc_headers = {**common_headers, "X-Bakry-Desktop-Token": token}
            hello = ui_client.post("/api/local-sqlite/rpc", headers=rpc_headers,
                json={"action": "hello", "payload": {}})
            assert hello.status_code == 200
            assert hello.json()["workerType"] == "LocalFastAPI"
            assert hello.json()["bridgeProtocol"] == 13
            assert hello.json()["sourceEngine"] == "SQLite Native/Python"

            opened = ui_client.post("/api/local-sqlite/rpc", headers=rpc_headers,
                json={"action": "open-clean-database", "payload": {}})
            assert opened.status_code == 200
            assert opened.json()["opened"] is True
            assert opened.json()["databaseName"] == CLEAN_DATABASE_NAME

            startup = ui_client.post("/api/local-sqlite/rpc", headers=rpc_headers,
                json={"action": "database-startup-check", "payload": {"databaseName": CLEAN_DATABASE_NAME}})
            assert startup.status_code == 200
            assert startup.json()["passed"] is True
            assert startup.json()["quickCheck"] == "ok"

            write = ui_client.post("/api/local-sqlite/rpc", headers=rpc_headers,
                json={"action": "database-execute", "payload": {
                    "databaseName": CLEAN_DATABASE_NAME,
                    "operations": [{"store": "customers", "method": "add", "value": {"id": 930001, "displayName": "Desktop E2E"}}],
                    "options": {"mode": "readwrite"}}})
            assert write.status_code == 200
            assert write.json() == [930001]

            read = ui_client.post("/api/local-sqlite/rpc", headers=rpc_headers,
                json={"action": "database-execute", "payload": {
                    "databaseName": CLEAN_DATABASE_NAME,
                    "operations": [{"store": "customers", "method": "get", "key": 930001}],
                    "options": {"mode": "readonly"}}})
            assert read.status_code == 200
            assert read.json()[0]["displayName"] == "Desktop E2E"


def test_desktop_notification_summary_computes_on_native_sqlite_and_returns_only_samples(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [
            {"store": "customers", "method": "add", "value": {"id": 950001, "name": "عميل التنبيهات"}},
            {"store": "installments", "method": "add", "value": {"id": 950011, "customerId": 950001, "installmentNumber": 1, "dueDate": "2026-12-01", "amount": 500, "status": "pending"}},
            {"store": "installments", "method": "add", "value": {"id": 950012, "customerId": 950001, "installmentNumber": 2, "dueDate": "2026-12-12", "amount": 600, "status": "pending"}},
            {"store": "installments", "method": "add", "value": {"id": 950013, "customerId": 950001, "installmentNumber": 3, "dueDate": "2026-12-12", "amount": 700, "status": "paid"}},
        ],
        "options": {"mode": "readwrite"},
    })
    summary = engine.dispatch("desktop-notification-summary", {"today": "2026-12-10", "until": "2026-12-17"})
    assert summary["overdueCount"] == 1
    assert summary["soonCount"] == 1
    assert summary["overdue"][0]["customerName"] == "عميل التنبيهات"
    assert summary["overdue"][0]["installmentNumber"] == 1
    assert len(summary["overdue"]) <= 4 and len(summary["soon"]) <= 3
    engine.dispatch("close-clean-database", {})




def test_desktop_notification_digest_returns_promises_installment_balances_and_contacts(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [
            {"store": "customers", "method": "add", "value": {"id": 951001, "name": "عميل وعد السداد", "phone": "01012345678"}},
            {"store": "sales", "method": "add", "value": {"id": 951002, "customerId": 951001, "invoiceNo": "INV-HF27-951002", "g1_name": "ضامن أول", "g1_phone": "01112345678"}},
            {"store": "installments", "method": "add", "value": {"id": 951003, "customerId": 951001, "saleId": 951002, "installmentNumber": 2, "dueDate": "2026-12-20", "amount": 1000, "paidAmount": 250, "status": "partial"}},
            {"store": "collection_notes", "method": "add", "value": {"id": 951004, "noteType": "payment-promise", "customerId": 951001, "saleId": 951002, "amount": 500, "promisedDate": "2026-12-20", "promisedTime": "15:30", "status": "pending"}},
        ],
        "options": {"mode": "readwrite"},
    })
    digest = engine.dispatch("desktop-notification-digest", {"today": "2026-12-20", "until": "2026-12-23"})
    installment = next(row for row in digest["installments"] if row["id"] == 951003)
    promise = next(row for row in digest["promises"] if row["id"] == 951004)
    assert installment["paidAmount"] == 250
    assert installment["customerPhone"] == "01012345678"
    assert installment["invoiceNo"] == "INV-HF27-951002"
    assert promise["promisedTime"] == "15:30"
    assert promise["g1Name"] == "ضامن أول"
    assert promise["g1Phone"] == "01112345678"
    engine.dispatch("close-clean-database", {})


def test_schema_v7_to_v8_migration_preserves_existing_customer_data(tmp_path: Path, monkeypatch):
    project_root = tmp_path / "project"
    schema_target = project_root / "database" / "sqlite"
    shutil.copytree(ROOT / "database" / "sqlite", schema_target)
    manifest_path = schema_target / "schema-migrations.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["latestVersion"] = 7
    manifest["migrations"] = [item for item in manifest["migrations"] if item["version"] <= 7]
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    data_dir = tmp_path / "user-data"
    import desktop.backend.native_sqlite as native_sqlite_module
    monkeypatch.setattr(native_sqlite_module, "SCHEMA_VERSION", 7)
    version7 = NativeSQLiteEngine(project_root, data_dir)
    opened7 = version7.dispatch("open-clean-database", {})
    assert opened7["schemaVersion"] == 7
    version7.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "add", "value": {"id": 950101, "name": "عميل سابق قبل v8"}}],
        "options": {"mode": "readwrite"},
    })
    version7.dispatch("close-clean-database", {})

    monkeypatch.setattr(native_sqlite_module, "SCHEMA_VERSION", 8)
    manifest["latestVersion"] = 8
    manifest["migrations"].append({
        "version": 8,
        "name": "desktop-case-records-v8",
        "file": "schema-v8.sql",
        "sha256": hashlib.sha256(
            (schema_target / "schema-v8.sql").read_bytes()
            .replace(b"\r\n", b"\n")
            .replace(b"\r", b"\n")
        ).hexdigest(),
    })
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    version8 = NativeSQLiteEngine(project_root, data_dir)
    opened8 = version8.dispatch("open-clean-database", {})
    assert opened8["schemaVersion"] == 8
    customer = version8.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "get", "key": 950101}],
        "options": {"mode": "readonly"},
    })[0]
    assert customer["name"] == "عميل سابق قبل v8"
    assert version8.dispatch("database-has-store", {"databaseName": CLEAN_DATABASE_NAME, "storeName": "cases_records"})["supported"] is True
    version8.dispatch("close-clean-database", {})


def test_audit_logs_can_be_cleared_without_touching_operational_records(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [
            {"store": "customers", "method": "add", "value": {"id": 920001, "name": "عميل يجب أن يبقى"}},
            {"store": "audit_logs", "method": "add", "value": {"id": 920002, "action": "اختبار", "timestamp": "2026-12-10T12:00:00"}}
        ],
        "options": {"mode": "readwrite"}
    })
    with pytest.raises(PermissionError):
        engine.dispatch("database-clear-audit-logs", {"databaseName": CLEAN_DATABASE_NAME, "payload": {"adminConfirmed": False}})
    result = engine.dispatch("database-clear-audit-logs", {"databaseName": CLEAN_DATABASE_NAME, "payload": {"adminConfirmed": True}})
    assert result["cleared"] is True and result["deletedCount"] >= 1
    rows = engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [
            {"store": "audit_logs", "method": "getAll"},
            {"store": "customers", "method": "get", "key": 920001}
        ],
        "options": {"mode": "readonly"}
    })
    assert rows[0] == []
    assert rows[1]["name"] == "عميل يجب أن يبقى"
    engine.dispatch("close-clean-database", {})


def test_native_change_journal_tracks_committed_writes_and_ignores_rolled_back_writes(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "add", "value": {"id": 961001, "name": "عميل سجل التغيير"}}],
        "options": {"mode": "readwrite"},
    })
    pending = engine.dispatch("database-change-journal-pending", {"databaseName": CLEAN_DATABASE_NAME})
    assert len(pending["records"]) == 1
    assert pending["records"][0]["operation"] == "add"
    assert pending["records"][0]["after"]["name"] == "عميل سجل التغيير"
    first_sequence = pending["throughSequence"]
    engine.dispatch("database-change-journal-ack", {"databaseName": CLEAN_DATABASE_NAME, "throughSequence": first_sequence})

    with pytest.raises(ValueError):
        engine.dispatch("database-execute", {
            "databaseName": CLEAN_DATABASE_NAME,
            "operations": [
                {"store": "customers", "method": "add", "value": {"id": 961002, "name": "لا يجب تسجيله"}},
                {"store": "not_registered_store", "method": "count"},
            ],
            "options": {"mode": "readwrite"},
        })
    pending_after_rollback = engine.dispatch("database-change-journal-pending", {"databaseName": CLEAN_DATABASE_NAME})
    assert pending_after_rollback["records"] == []

    engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "put", "value": {"id": 961001, "name": "اسم محدث"}}],
        "options": {"mode": "readwrite"},
    })
    pending_update = engine.dispatch("database-change-journal-pending", {"databaseName": CLEAN_DATABASE_NAME})
    assert len(pending_update["records"]) == 1
    assert pending_update["records"][0]["before"]["name"] == "عميل سجل التغيير"
    assert pending_update["records"][0]["after"]["name"] == "اسم محدث"
    engine.dispatch("close-clean-database", {})


def test_native_json_import_is_included_in_change_journal(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    engine.dispatch("database-import-json-batch", {
        "databaseName": CLEAN_DATABASE_NAME,
        "importId": "desktop-journal-import-1",
        "sourceFileName": "journal-import.json",
        "sourceSha256": "b" * 64,
        "totalRecords": 1,
        "tables": {"customers": [{"id": 961101, "name": "عميل مستورد"}]},
        "sourceEntries": [{"sourceName": "customers", "targetStore": "customers", "records": [{"id": 961101, "name": "عميل مستورد"}]}],
    })
    pending = engine.dispatch("database-change-journal-pending", {"databaseName": CLEAN_DATABASE_NAME})
    assert len(pending["records"]) == 1
    assert pending["records"][0]["operation"] == "import"
    assert pending["records"][0]["after"]["name"] == "عميل مستورد"
    engine.dispatch("close-clean-database", {})


def test_native_unpaid_installment_schedule_rebuild_is_scoped_atomic_and_journaled(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    sale_id, old_installment_id, new_installment_id = 64801, 64802, 64803
    old_sale = {"id": sale_id, "invoiceNo": f"INV-{sale_id}", "salePrice": 1200, "_cloudRevision": 0}
    old_installment = {
        "id": old_installment_id, "saleId": sale_id, "installmentNumber": 1,
        "amount": 500, "status": "pending", "paidAmount": 0, "_cloudRevision": 0,
    }
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [
            {"store": "sales", "method": "put", "value": old_sale},
            {"store": "installments", "method": "put", "value": old_installment},
            {"store": "transactions", "method": "put", "value": {"id": 64804, "refId": sale_id, "category": "مقدم قسط", "type": "قبض", "amount": 300, "code": "TX-64804"}},
        ],
        "options": {"mode": "readwrite"},
    })

    # Generic repository deletion remains prohibited.
    with pytest.raises(RuntimeError, match="لا يسمح بالحذف المباشر"):
        engine.dispatch("database-execute", {
            "databaseName": database,
            "operations": [{"store": "installments", "method": "delete", "key": old_installment_id}],
            "options": {"mode": "readwrite"},
        })

    new_sale = {**old_sale, "salePrice": 1400}
    new_installment = {
        "id": new_installment_id, "saleId": sale_id, "installmentNumber": 1,
        "amount": 700, "status": "pending", "paidAmount": 0, "_cloudRevision": 0,
    }
    result = engine.dispatch("database-commit-batch", {
        "databaseName": database,
        "payload": {
            "installmentReschedule": {
                "type": "unpaid-installment-schedule-replacement-v1",
                "saleId": sale_id,
                "invoiceNo": old_sale["invoiceNo"],
                "expectedSaleRevision": 0,
                "expectedInstallmentIds": [old_installment_id],
                "expectedInstallmentRows": [{"id": old_installment_id, "_cloudRevision": 0}],
                "deleteInstallmentIds": [old_installment_id],
            },
            "writes": [
                {"store": "sales", "method": "put", "value": new_sale},
                {"store": "installments", "method": "delete", "key": old_installment_id},
                {"store": "installments", "method": "add", "value": new_installment},
                {"store": "transactions", "method": "add", "value": {"id": 64805, "refId": sale_id, "saleId": sale_id, "category": "مقدم قسط", "type": "قبض", "amount": 50, "code": "TX-64805"}},
            ],
        },
    })
    assert result["installmentReschedule"]["deletedIds"] == [old_installment_id]
    assert engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [{"store": "installments", "method": "get", "key": old_installment_id}],
        "options": {"mode": "readonly"},
    }) == [None]
    saved_new = engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [{"store": "installments", "method": "get", "key": new_installment_id}],
        "options": {"mode": "readonly"},
    })[0]
    assert saved_new["amount"] == 700
    old_receipt = engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "transactions", "method": "get", "key": 64804}], "options": {"mode": "readonly"}})[0]
    new_settlement = engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "transactions", "method": "get", "key": 64805}], "options": {"mode": "readonly"}})[0]
    assert old_receipt["amount"] == 300
    assert new_settlement["amount"] == 50 and new_settlement["type"] == "قبض"
    assert engine.dispatch("database-startup-check", {"databaseName": database})["passed"] is True
    journal = engine.dispatch("database-change-journal-pending", {"databaseName": database})
    assert any(row["store"] == "installments" and row["recordId"] == str(old_installment_id) and row["operation"] == "delete" for row in journal["records"])
    engine.dispatch("close-clean-database", {})


def test_native_unpaid_installment_schedule_rebuild_refuses_partial_or_treasury_linked_rows(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    for offset, status, paid_amount, add_receipt in [(0, "partial", 50, False), (10, "pending", 0, True)]:
        sale_id = 64901 + offset
        installment_id = sale_id + 1
        sale = {"id": sale_id, "invoiceNo": f"INV-{sale_id}", "salePrice": 1200, "_cloudRevision": 0}
        installment = {
            "id": installment_id, "saleId": sale_id, "installmentNumber": 1,
            "amount": 500, "status": status, "paidAmount": paid_amount, "_cloudRevision": 0,
        }
        operations = [
            {"store": "sales", "method": "put", "value": sale},
            {"store": "installments", "method": "put", "value": installment},
        ]
        if add_receipt:
            operations.append({"store": "transactions", "method": "put", "value": {
                "id": sale_id + 2, "category": "قسط شهري", "installmentId": installment_id, "amount": 0,
            }})
        engine.dispatch("database-execute", {"databaseName": database, "operations": operations, "options": {"mode": "readwrite"}})
        with pytest.raises(RuntimeError):
            engine.dispatch("database-commit-batch", {
                "databaseName": database,
                "payload": {
                    "installmentReschedule": {
                        "type": "unpaid-installment-schedule-replacement-v1",
                        "saleId": sale_id,
                        "invoiceNo": sale["invoiceNo"],
                        "expectedSaleRevision": 0,
                        "expectedInstallmentIds": [installment_id],
                        "expectedInstallmentRows": [{"id": installment_id, "_cloudRevision": 0}],
                        "deleteInstallmentIds": [installment_id],
                    },
                    "writes": [
                        {"store": "sales", "method": "put", "value": {**sale, "salePrice": 1800}},
                        {"store": "installments", "method": "delete", "key": installment_id},
                    ],
                },
            })
        saved_sale = engine.dispatch("database-execute", {
            "databaseName": database,
            "operations": [{"store": "sales", "method": "get", "key": sale_id}],
            "options": {"mode": "readonly"},
        })[0]
        assert saved_sale["salePrice"] == 1200
        assert engine.dispatch("database-execute", {
            "databaseName": database,
            "operations": [{"store": "installments", "method": "get", "key": installment_id}],
            "options": {"mode": "readonly"},
        })[0] is not None
    engine.dispatch("close-clean-database", {})



def test_native_schedule_adjustment_adds_new_treasury_transaction_without_rewriting_old_receipt(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    sale_id, old_installment_id, new_installment_id = 65001, 65002, 65003
    old_sale = {"id": sale_id, "invoiceNo": f"INV-{sale_id}", "salePrice": 1500, "downpayment": 300, "_cloudRevision": 0}
    old_installment = {"id": old_installment_id, "saleId": sale_id, "installmentNumber": 1, "amount": 1200, "status": "pending", "paidAmount": 0, "_cloudRevision": 0}
    old_receipt = {"id": 65004, "refId": sale_id, "saleId": sale_id, "category": "مقدم قسط", "type": "قبض", "amount": 300, "code": "TX-65004"}
    engine.dispatch("database-execute", {"databaseName": database, "operations": [
        {"store": "sales", "method": "put", "value": old_sale},
        {"store": "installments", "method": "put", "value": old_installment},
        {"store": "transactions", "method": "put", "value": old_receipt},
    ], "options": {"mode": "readwrite"}})
    engine.dispatch("database-commit-batch", {"databaseName": database, "payload": {
        "installmentReschedule": {
            "type": "unpaid-installment-schedule-replacement-v1", "saleId": sale_id,
            "invoiceNo": old_sale["invoiceNo"], "expectedSaleRevision": 0,
            "expectedInstallmentIds": [old_installment_id],
            "expectedInstallmentRows": [{"id": old_installment_id, "_cloudRevision": 0}],
            "deleteInstallmentIds": [old_installment_id],
        },
        "writes": [
            {"store": "sales", "method": "put", "value": {**old_sale, "downpayment": 350}},
            {"store": "installments", "method": "delete", "key": old_installment_id},
            {"store": "installments", "method": "add", "value": {"id": new_installment_id, "saleId": sale_id, "installmentNumber": 1, "amount": 1150, "status": "pending", "paidAmount": 0}},
            {"store": "transactions", "method": "add", "value": {"id": 65005, "refId": sale_id, "saleId": sale_id, "category": "مقدم قسط", "type": "قبض", "amount": 50, "code": "TX-65005"}},
        ],
    }})
    saved_old = engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "transactions", "method": "get", "key": 65004}], "options": {"mode": "readonly"}})[0]
    saved_new = engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "transactions", "method": "get", "key": 65005}], "options": {"mode": "readonly"}})[0]
    assert all(saved_old.get(key) == value for key, value in old_receipt.items())
    assert saved_new["amount"] == 50 and saved_new["type"] == "قبض"
    engine.dispatch("close-clean-database", {})


def test_native_sqlite_restore_is_batched_verified_and_preserves_safety_backup(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [{"store": "customers", "method": "put", "value": {"id": 881001, "code": "HF9-BASE", "name": "عميل قبل النسخة"}}],
        "options": {"mode": "readwrite"},
    })
    snapshot = engine.dispatch("database-export-snapshot", {"databaseName": database})
    raw = base64.b64decode(snapshot["bytesBase64"])
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [{"store": "customers", "method": "put", "value": {"id": 881002, "code": "HF9-LATER", "name": "سجل بعد النسخة"}}],
        "options": {"mode": "readwrite"},
    })
    progress = []
    restored = engine.dispatch("database-restore-sqlite-batched", {
        "databaseName": database,
        "sourceFileName": "hf9-test.sqlite",
        "bytesBase64": base64.b64encode(raw).decode("ascii"),
        "sha256": hashlib.sha256(raw).hexdigest(),
    }, progress.append)
    assert restored["restored"] is True
    assert restored["integrityCheck"] == "ok"
    assert restored["foreignKeyViolations"] == 0
    assert restored["batchPages"] == 128
    assert restored["safetyBackup"]["verified"] is True
    assert Path(restored["safetyBackup"]["path"]).is_file()
    assert engine.db.execute("SELECT 1 FROM customers WHERE id=881001").fetchone() is not None
    assert engine.db.execute("SELECT 1 FROM customers WHERE id=881002").fetchone() is None
    assert any(item.get("phase") == "restoring-pages" for item in progress)
    assert progress[-1]["phase"] == "complete"
    engine.dispatch("close-clean-database", {})


def test_native_sqlite_restore_rejects_bad_hash_before_touching_live_database(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "customers", "method": "put", "value": {"id": 882001, "code": "HF9-SAFE", "name": "سجل يجب أن يبقى"}}],
        "options": {"mode": "readwrite"},
    })
    snapshot = engine.dispatch("database-export-snapshot", {"databaseName": CLEAN_DATABASE_NAME})
    with pytest.raises(ValueError, match="مطابقة بصمة"):
        engine.dispatch("database-restore-sqlite-batched", {
            "databaseName": CLEAN_DATABASE_NAME,
            "bytesBase64": snapshot["bytesBase64"],
            "sha256": "0" * 64,
        })
    assert engine.db.execute("SELECT 1 FROM customers WHERE id=882001").fetchone() is not None
    assert not (tmp_path / "backups").exists()
    engine.dispatch("close-clean-database", {})


def test_native_sale_invoice_return_archives_receipts_and_commits_refund_atomically(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [
            {"store": "customers", "method": "put", "value": {"id": 65001, "name": "عميل اختبار مرتجع"}},
            {"store": "units", "method": "put", "value": {"id": 65002, "chassis": "CH-65002", "motor": "MO-65002", "status": "مباع"}},
            {"store": "sales", "method": "put", "value": {"id": 65003, "invoiceNo": "INV-NATIVE-65003", "customerId": 65001, "unitId": 65002, "type": "installment", "salePrice": 56000}},
            {"store": "transactions", "method": "put", "value": {"id": 65004, "code": "TX-65004", "type": "قبض", "transactionType": "قبض", "category": "مقدم قسط", "amount": 15000, "description": "فاتورة بيع قسط رقم (INV-NATIVE-65003) للعميل (عميل اختبار مرتجع)"}},
            {"store": "transactions", "method": "put", "value": {"id": 65005, "code": "TX-65005", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 2000, "description": "تحصيل قسط شهري رقم (1) للعميل (عميل اختبار مرتجع) - فاتورة (INV-NATIVE-65003)"}},
            {"store": "transactions", "method": "put", "value": {"id": 65006, "code": "TX-65006", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 2000, "description": "تحصيل قسط شهري رقم (2) للعميل (عميل اختبار مرتجع) - فاتورة (INV-NATIVE-65003)"}},
        ],
        "options": {"mode": "readwrite"},
    })
    plan = {
        "type": "sale-invoice-return-v1", "saleId": 65003, "invoiceNo": "INV-NATIVE-65003",
        "customerId": 65001, "unitId": 65002, "installmentIds": [],
        "transactionIds": [65004, 65005, 65006], "legacyTransactionIds": [65004, 65005, 65006],
        "collectionNoteIds": [], "saleGuarantorIds": [], "refundAmount": 19000,
        "refundTransactionId": 65007, "returnToken": "test-return-65003", "returnedAt": "2026-12-19T00:00:00Z",
    }
    result = engine.dispatch("database-commit-batch", {
        "databaseName": database,
        "payload": {
            "financialCascade": plan,
            "writes": [
                {"store": "transactions", "method": "add", "value": {"id": 65007, "code": "TX-65007", "type": "صرف", "transactionType": "صرف", "category": "مرتجع فاتورة", "amount": 19000, "returnToken": "test-return-65003", "returnSaleId": 65003}},
                {"store": "units", "method": "put", "value": {"id": 65002, "chassis": "CH-65002", "motor": "MO-65002", "status": "متاح", "soldPrice": 0, "soldDate": ""}},
                {"store": "sales", "method": "delete", "key": 65003},
            ],
        },
    })
    assert result["financialCascade"]["refundAmount"] == 19000
    assert result["financialCascade"]["preservedTransactions"] == 3
    assert result["financialCascade"]["deletedInstallments"] == 0
    read = engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [
            {"store": "sales", "method": "get", "key": 65003},
            {"store": "transactions", "method": "get", "key": 65004},
            {"store": "transactions", "method": "get", "key": 65005},
            {"store": "transactions", "method": "get", "key": 65006},
            {"store": "transactions", "method": "get", "key": 65007},
            {"store": "units", "method": "get", "key": 65002},
        ],
        "options": {"mode": "readonly"},
    })
    assert read[0] is None
    for archived in read[1:4]:
        assert archived["sourceKind"] == "invoice_return_history"
        assert archived["saleId"] is None
        assert archived["returnToken"] == "test-return-65003"
    assert read[4]["category"] == "مرتجع فاتورة"
    assert read[4]["amount"] == 19000
    assert read[5]["status"] == "متاح"
    engine.dispatch("close-clean-database", {})


def test_native_treasury_reconciliation_cleanup_archives_and_removes_exact_orphan_groups(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    fixtures = [
        {"id": 2687, "code": "TX-3673", "type": "قبض", "transactionType": "قبض", "category": "مقدم قسط", "amount": 47000, "description": "فاتورة بيع قسط رقم (INV-2487) للعميل (احمد خليل ابراهيم حافظ) - فرع (فرع الحفرية) - شاسيه: 44867 / 6511545", "_cloudUuid": "tx-2687", "_cloudRevision": 0},
        {"id": 620, "code": "TX-1616", "type": "قبض", "transactionType": "قبض", "category": "مقدم قسط", "amount": 10500, "description": "فاتورة بيع قسط رقم (INV-1431) للعميل (زين الدين جب زين الدين عبدالعزيز) - فرع (فرع الحفرية) - شاسيه: 1002926", "_cloudUuid": "tx-620", "_cloudRevision": 0},
        {"id": 1855, "code": "TX-2851", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 1500, "description": "تحصيل قسط شهري رقم (6) للعميل (زين الدين جب زين الدين عبدالعزيز) - فاتورة (INV-1431)", "_cloudUuid": "tx-1855", "_cloudRevision": 0},
        {"id": 1863, "code": "TX-2859", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 1500, "description": "تحصيل قسط شهري رقم (1) للعميل (زين الدين جب زين الدين عبدالعزيز) - فاتورة (INV-1431)", "_cloudUuid": "tx-1863", "_cloudRevision": 0},
        {"id": 1864, "code": "TX-2860", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 1500, "description": "تحصيل قسط شهري رقم (1) للعميل (زين الدين جب زين الدين عبدالعزيز) - فاتورة (INV-1431)", "_cloudUuid": "tx-1864", "_cloudRevision": 0},
        {"id": 2373, "code": "TX-3369", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 1500, "description": "تحصيل قسط شهري رقم (2) للعميل (زين الدين جب زين الدين عبدالعزيز) - فاتورة (INV-1431)", "_cloudUuid": "tx-2373", "_cloudRevision": 0},
        {"id": 1154, "code": "TX-2150", "type": "قبض", "transactionType": "قبض", "category": "مقدم قسط", "amount": 15000, "description": "فاتورة بيع قسط رقم (INV-1961) للعميل (رمضان عدوى رمضان عبدالكريم) - فرع (فرع الحفرية) - شاسيه: 11188.", "_cloudUuid": "tx-1154", "_cloudRevision": 0},
        {"id": 1829, "code": "TX-2825", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 2500, "description": "تحصيل قسط شهري رقم (4) للعميل (رمضان عدوى رمضان عبدالكريم) - فاتورة (INV-1961)", "_cloudUuid": "tx-1829", "_cloudRevision": 0},
        {"id": 1830, "code": "TX-2826", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 2500, "description": "تحصيل قسط شهري رقم (4) للعميل (رمضان عدوى رمضان عبدالكريم) - فاتورة (INV-1961)", "_cloudUuid": "tx-1830", "_cloudRevision": 0},
        {"id": 1849, "code": "TX-2845", "type": "قبض", "transactionType": "قبض", "category": "قسط شهري", "amount": 2500, "description": "تحصيل قسط شهري رقم (1) للعميل (رمضان عدوى رمضان عبدالكريم) - فاتورة (INV-1961)", "_cloudUuid": "tx-1849", "_cloudRevision": 0},
        {"id": 9001, "code": "TX-LIVE", "type": "قبض", "transactionType": "قبض", "category": "مقدم قسط", "amount": 250, "description": "فاتورة بيع قسط رقم (INV-LIVE-1) للعميل (عميل نشط)", "_cloudUuid": "tx-9001", "_cloudRevision": 0},
    ]
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [{"store": "transactions", "method": "put", "value": row} for row in fixtures],
        "options": {"mode": "readwrite"},
    })
    groups = [
        ("INV-2487", "احمد خليل ابراهيم حافظ", [2687]),
        ("INV-1431", "زين الدين جب زين الدين عبدالعزيز", [620, 1855, 1863, 1864, 2373]),
        ("INV-1961", "رمضان عدوى رمضان عبدالكريم", [1154, 1829, 1830, 1849]),
    ]
    for index, (invoice, customer, ids) in enumerate(groups):
        read = engine.dispatch("database-execute", {
            "databaseName": database,
            "operations": [{"store": "transactions", "method": "get", "key": record_id} for record_id in ids],
            "options": {"mode": "readonly"},
        })
        snapshots = read
        audit_id = 9900 + index
        audit = {
            "id": audit_id, "moduleId": "transactions", "method": "delete", "action": "تنظيف حركات خزينة يتيمة",
            "_cloudUuid": f"audit-{invoice}", "_cloudRevision": 0,
            "treasuryReconciliationCleanupSnapshot": {
                "invoiceNo": invoice, "customerName": customer, "transactions": snapshots,
                "customerPreserved": True, "salePreserved": True, "guarantorsPreserved": True,
            },
        }
        result = engine.dispatch("database-commit-batch", {
            "databaseName": database,
            "payload": {
                "writes": [{"store": "audit_logs", "method": "add", "value": audit}],
                "financialCascade": {
                    "type": "treasury-reconciliation-cleanup-v1", "issueKind": "orphan",
                    "invoiceNo": invoice, "customerName": customer,
                    "transactionIds": ids, "transactionSnapshots": snapshots,
                },
            },
        })
        assert result["financialCascade"]["deletedTransactions"] == len(ids)
        check = engine.dispatch("database-execute", {
            "databaseName": database,
            "operations": [{"store": "transactions", "method": "get", "key": record_id} for record_id in ids]
                + [{"store": "audit_logs", "method": "get", "key": audit_id}],
            "options": {"mode": "readonly"},
        })
        assert all(row is None for row in check[:len(ids)])
        assert len(check[-1]["treasuryReconciliationCleanupSnapshot"]["transactions"]) == len(ids)

    remaining = engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [{"store": "transactions", "method": "getAll"}],
        "options": {"mode": "readonly"},
    })[0]
    assert [row["code"] for row in remaining] == ["TX-LIVE"]
    journaled = engine.db.execute(
        "SELECT COUNT(*) FROM bakry_local_change_journal WHERE store_name='transactions' AND operation='delete'"
    ).fetchone()[0]
    assert journaled == 10
    assert engine.db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    engine.dispatch("close-clean-database", {})


def test_native_treasury_cleanup_rechecks_downpayment_and_installment_net_inside_transaction(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    database = CLEAN_DATABASE_NAME
    customer = {"id": 7, "name": "أحمد علي", "_cloudUuid": "customer-7", "_cloudRevision": 0}
    sale = {"id": 1, "invoiceNo": "INV-1", "customerId": 7, "type": "installment", "salePrice": 500, "downpayment": 100, "remainingAmount": 60, "_cloudUuid": "sale-1", "_cloudRevision": 0}
    installment = {"id": 21, "saleId": 1, "customerId": 7, "installmentNumber": 1, "amount": 200, "paidAmount": 140, "status": "partial", "paymentStatus": "partial", "_cloudUuid": "inst-21", "_cloudRevision": 0}
    down_selected = {"id": 11, "code": "TX-DP-11", "type": "قبض", "category": "مقدم قسط", "amount": 50, "saleId": 1, "description": "فاتورة بيع قسط رقم (INV-1) للعميل (أحمد علي)", "_cloudUuid": "tx-dp-11", "_cloudRevision": 0}
    down_retained = {"id": 12, "code": "TX-DP-12", "type": "قبض", "category": "مقدم قسط", "amount": 100, "saleId": 1, "description": "فاتورة بيع قسط رقم (INV-1) للعميل (أحمد علي)", "_cloudUuid": "tx-dp-12", "_cloudRevision": 0}
    inst_retained = {"id": 31, "code": "TX-31", "type": "قبض", "category": "قسط شهري", "amount": 140, "refId": 21, "installmentId": 21, "saleId": 1, "description": "تحصيل قسط شهري رقم (1) للعميل (أحمد علي) - فاتورة (INV-1)", "_cloudUuid": "tx-31", "_cloudRevision": 0}
    inst_selected = {"id": 32, "code": "TX-32", "type": "قبض", "category": "قسط شهري", "amount": 10, "refId": 21, "installmentId": 21, "saleId": 1, "description": "تحصيل قسط شهري رقم (1) للعميل (أحمد علي) - فاتورة (INV-1)", "_cloudUuid": "tx-32", "_cloudRevision": 0}
    inst_reversal = {"id": 33, "code": "TX-33", "type": "صرف", "category": "عكس تحصيل قسط", "amount": 20, "refId": 21, "installmentId": 21, "saleId": 1, "description": "عكس تحصيل قسط رقم (1) للعميل (أحمد علي) - فاتورة (INV-1)", "_cloudUuid": "tx-33", "_cloudRevision": 0}
    inst_extra = {"id": 34, "code": "TX-34", "type": "قبض", "category": "قسط شهري", "amount": 20, "refId": 21, "installmentId": 21, "saleId": 1, "description": "تحصيل قسط شهري رقم (1) للعميل (أحمد علي) - فاتورة (INV-1)", "_cloudUuid": "tx-34", "_cloudRevision": 0}
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [
            {"store": "customers", "method": "put", "value": customer},
            {"store": "sales", "method": "put", "value": sale},
            {"store": "installments", "method": "put", "value": installment},
            *[{"store": "transactions", "method": "put", "value": row} for row in [down_selected, down_retained, inst_retained, inst_selected, inst_reversal, inst_extra]],
        ],
        "options": {"mode": "readwrite"},
    })

    for audit_id, issue_kind, selected, extra in [
        (9911, "downpayment", down_selected, {"expectedNetAmount": 150}),
        (9932, "installment", inst_selected, {
            "installmentId": 21, "expectedNetAmount": 150,
            "expectedInstallment": {"id": 21, "saleId": 1, "installmentNumber": 1, "customerId": 7, "amount": 200, "paidAmount": 140, "status": "partial", "paymentStatus": "partial", "_cloudRevision": 0},
        }),
    ]:
        snapshot = engine.dispatch("database-execute", {
            "databaseName": database,
            "operations": [{"store": "transactions", "method": "get", "key": selected["id"]}],
            "options": {"mode": "readonly"},
        })[0]
        audit = {"id": audit_id, "moduleId": "transactions", "method": "delete", "action": "تنظيف خزينة", "_cloudUuid": f"audit-{audit_id}", "_cloudRevision": 0,
                 "treasuryReconciliationCleanupSnapshot": {"invoiceNo": "INV-1", "customerName": "أحمد علي", "transactions": [snapshot]}}
        result = engine.dispatch("database-commit-batch", {
            "databaseName": database,
            "payload": {
                "writes": [{"store": "audit_logs", "method": "add", "value": audit}],
                "financialCascade": {
                    "type": "treasury-reconciliation-cleanup-v1", "issueKind": issue_kind,
                    "invoiceNo": "INV-1", "customerName": "أحمد علي", "saleId": 1,
                    "transactionIds": [selected["id"]], "transactionSnapshots": [snapshot], **extra,
                },
            },
        })
        assert result["financialCascade"]["deletedTransactions"] == 1
        assert engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "transactions", "method": "get", "key": selected["id"]}], "options": {"mode": "readonly"}})[0] is None

    # A stale reviewed net is refused atomically; the selected voucher and audit count remain unchanged.
    stale_selected = {**inst_selected, "id": 32, "amount": 40}
    engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "transactions", "method": "put", "value": stale_selected}], "options": {"mode": "readwrite"}})
    before_audits = engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "audit_logs", "method": "count"}], "options": {"mode": "readonly"}})[0]
    snapshot = engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "transactions", "method": "get", "key": 32}], "options": {"mode": "readonly"}})[0]
    with pytest.raises(RuntimeError, match="صافي تحصيل القسط تغير"):
        engine.dispatch("database-commit-batch", {
            "databaseName": database,
            "payload": {
                "writes": [{"store": "audit_logs", "method": "add", "value": {"id": 9933, "moduleId": "transactions", "method": "delete", "_cloudUuid": "audit-stale", "_cloudRevision": 0}}],
                "financialCascade": {"type": "treasury-reconciliation-cleanup-v1", "issueKind": "installment", "invoiceNo": "INV-1", "customerName": "أحمد علي", "saleId": 1,
                    "installmentId": 21, "expectedNetAmount": 150,
                    "expectedInstallment": {"id": 21, "saleId": 1, "installmentNumber": 1, "customerId": 7, "amount": 200, "paidAmount": 140, "status": "partial", "paymentStatus": "partial", "_cloudRevision": 0},
                    "transactionIds": [32], "transactionSnapshots": [snapshot]},
            },
        })
    assert engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "audit_logs", "method": "count"}], "options": {"mode": "readonly"}})[0] == before_audits
    assert engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": "transactions", "method": "get", "key": 32}], "options": {"mode": "readonly"}})[0] is not None
    assert engine.db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    engine.dispatch("close-clean-database", {})



def _seed_native_full_cancel_fixture(engine: NativeSQLiteEngine, database: str = CLEAN_DATABASE_NAME):
    """Seed a representative invoice with paid/unpaid installments and direct/legacy treasury rows."""
    sale_id, customer_id, unit_id = 971004, 971001, 971003
    base_rows = [
        ("customers", {"id": customer_id, "name": "عميل اختبار الإلغاء الشامل"}),
        ("guarantors", {"id": 971002, "name": "ضامن أساسي يجب الاحتفاظ به", "customerId": customer_id}),
        ("products", {"id": 9701, "name": "منتج اختبار الإلغاء"}),
        ("units", {"id": unit_id, "status": "مباع", "chassis": "CH-HF30-971", "chassisNumber": "CH-HF30-971", "motor": "MT-HF30-971", "motorNumber": "MT-HF30-971", "productId": 9701, "soldPrice": 25000, "saleId": sale_id, "soldSaleId": sale_id, "soldInvoiceNo": "INV-HF30-971"}),
        ("sales", {"id": sale_id, "invoiceNo": "INV-HF30-971", "customerId": customer_id, "unitId": unit_id, "type": "installment", "total": 25000}),
        ("installments", {"id": 971005, "saleId": sale_id, "customerId": customer_id, "installmentNumber": 1, "amount": 1000, "paidAmount": 1000, "status": "paid"}),
        ("installments", {"id": 971006, "saleId": sale_id, "customerId": customer_id, "installmentNumber": 2, "amount": 1000, "paidAmount": 0, "status": "pending"}),
        ("transactions", {"id": 971007, "saleId": sale_id, "customerId": customer_id, "category": "مقدم قسط", "type": "قبض", "amount": 5000, "refId": sale_id, "description": "مقدم الفاتورة"}),
        ("transactions", {"id": 971008, "saleId": sale_id, "installmentId": 971005, "customerId": customer_id, "category": "قسط شهري", "type": "قبض", "amount": 1000, "refId": 971005, "description": "تحصيل قسط مرتبط مباشرة"}),
        ("transactions", {"id": 971009, "customerId": customer_id, "category": "قسط شهري", "type": "قبض", "amount": 250, "description": "تحصيل القسط رقم 2 (INV-HF30-971) للعميل (عميل اختبار الإلغاء الشامل)"}),
        ("transactions", {"id": 971010, "saleId": sale_id, "installmentId": 971005, "customerId": customer_id, "category": "عكس تحصيل قسط", "type": "صرف", "amount": 100, "refId": 971005, "description": "عكس تحصيل"}),
        ("collection_notes", {"id": 971011, "saleId": sale_id, "installmentId": 971005, "customerId": customer_id, "note": "وعد سداد قديم"}),
        ("collection_notes", {"id": 971012, "installmentId": 971006, "customerId": customer_id, "note": "ملاحظة مرتبطة بالقسط"}),
        ("sale_guarantors", {"id": 971013, "saleId": sale_id, "customerId": customer_id, "guarantorId": 971002, "slotNumber": 1, "displayName": "ضامن مرتبط بالفاتورة"}),
        ("cases_records", {"id": 971014, "linkedSaleId": sale_id, "partyType": "guarantor", "caseNo": "CASE-HF30-971", "title": "قضية محفوظة"}),
        ("traffic", {"id": 971015, "saleId": sale_id, "trafficStatus": "قيد المتابعة", "chassisNumber": "CH-HF30-971"}),
    ]
    engine.dispatch("database-execute", {
        "databaseName": database,
        "operations": [{"store": store, "method": "put", "value": value} for store, value in base_rows],
        "options": {"mode": "readwrite"},
    })
    # Use the exact persisted before-images for the immutable audit snapshot.
    def get(store, record_id):
        return engine.dispatch("database-execute", {"databaseName": database, "operations": [{"store": store, "method": "get", "key": record_id}], "options": {"mode": "readonly"}})[0]
    sale = get("sales", sale_id)
    installments = [get("installments", 971005), get("installments", 971006)]
    transactions = [get("transactions", rid) for rid in (971007, 971008, 971009, 971010)]
    notes = [get("collection_notes", 971011), get("collection_notes", 971012)]
    sale_guarantors = [get("sale_guarantors", 971013)]
    unit_before = get("units", unit_id)
    unit_after = {**unit_before, "status": "متاح", "soldPrice": None, "soldDate": None, "saleId": None, "soldSaleId": None, "soldInvoiceNo": None}
    detached_cases = [{**get("cases_records", 971014), "linkedSaleId": None, "guarantorSlot": None, "linkedLabel": "تم فك ارتباط الفاتورة الملغاة"}]
    detached_traffic = [{**get("traffic", 971015), "saleId": None, "linkNote": "تم فك ارتباط الفاتورة الملغاة"}]
    cancel_token = "FC-971004-native-test"
    audit = {
        "id": 971016, "moduleId": "sales", "entityKind": "sale", "entityId": str(sale_id),
        "action": "delete", "actor": "native-test", "occurredAt": "2026-12-21T00:00:00.000Z",
        "invoiceNo": "INV-HF30-971",
        "invoiceFullCancelSnapshot": {
            "cancelToken": cancel_token, "invoiceNo": "INV-HF30-971", "sale": sale,
            "installments": installments, "originalTransactions": transactions,
            "collectionNotes": notes, "saleGuarantors": sale_guarantors,
            "detachedCases": detached_cases, "detachedTraffic": detached_traffic,
            "unitBefore": unit_before, "unitAfter": unit_after,
            "cancelledAt": "2026-12-21T00:00:00.000Z",
        },
    }
    writes = [
        *[{"store": "transactions", "method": "delete", "key": row["id"]} for row in transactions],
        *[{"store": "collection_notes", "method": "delete", "key": row["id"]} for row in notes],
        *[{"store": "installments", "method": "delete", "key": row["id"]} for row in installments],
        *[{"store": "sale_guarantors", "method": "delete", "key": row["id"]} for row in sale_guarantors],
        *[{"store": "cases_records", "method": "put", "value": row} for row in detached_cases],
        *[{"store": "traffic", "method": "put", "value": row} for row in detached_traffic],
        {"store": "units", "method": "put", "value": unit_after},
        {"store": "sales", "method": "delete", "key": sale_id},
        {"store": "audit_logs", "method": "add", "value": audit},
    ]
    plan = {
        "type": "sale-invoice-full-cancel-v1", "saleId": sale_id, "invoiceNo": "INV-HF30-971",
        "customerId": customer_id, "unitId": unit_id,
        "installmentIds": [row["id"] for row in installments],
        "transactionIds": [row["id"] for row in transactions], "legacyTransactionIds": [971009],
        "collectionNoteIds": [row["id"] for row in notes], "saleGuarantorIds": [row["id"] for row in sale_guarantors],
        "detachedCaseCount": len(detached_cases), "detachedTrafficCount": len(detached_traffic),
        "auditLogId": audit["id"], "cancelToken": cancel_token, "cancelledAt": "2026-12-21T00:00:00.000Z",
    }
    return {"plan": plan, "writes": writes, "saleId": sale_id, "customerId": customer_id,
            "unitId": unit_id, "auditId": audit["id"], "cancelToken": cancel_token}


def test_native_sale_invoice_full_cancel_executes_atomically_and_keeps_number_reserved(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    fixture = _seed_native_full_cancel_fixture(engine)
    result = engine.dispatch("database-commit-batch", {
        "databaseName": CLEAN_DATABASE_NAME,
        "payload": {"financialCascade": fixture["plan"], "writes": fixture["writes"]},
    })
    cascade = result["financialCascade"]
    assert cascade["invoiceNo"] == "INV-HF30-971"
    assert cascade["deletedTransactions"] == 4
    assert cascade["deletedLegacyTransactions"] == 1
    assert cascade["deletedInstallments"] == 2
    assert cascade["deletedCollectionNotes"] == 2
    assert cascade["deletedSaleGuarantors"] == 1
    assert cascade["detachedCases"] == 1 and cascade["detachedTraffic"] == 1

    def read(store, record_id):
        return engine.dispatch("database-execute", {"databaseName": CLEAN_DATABASE_NAME,
            "operations": [{"store": store, "method": "get", "key": record_id}], "options": {"mode": "readonly"}})[0]
    assert read("sales", fixture["saleId"]) is None
    for store, record_id in [("transactions", 971007), ("transactions", 971008), ("transactions", 971009), ("transactions", 971010),
                             ("installments", 971005), ("installments", 971006), ("collection_notes", 971011), ("collection_notes", 971012),
                             ("sale_guarantors", 971013)]:
        assert read(store, record_id) is None
    assert read("customers", fixture["customerId"])["name"] == "عميل اختبار الإلغاء الشامل"
    assert read("guarantors", 971002)["name"] == "ضامن أساسي يجب الاحتفاظ به"
    restored = read("units", fixture["unitId"])
    assert restored["status"] == "متاح"
    assert restored["chassisNumber"] == "CH-HF30-971" and restored["motorNumber"] == "MT-HF30-971"
    assert restored["saleId"] is None and restored["soldSaleId"] is None
    assert read("cases_records", 971014)["linkedSaleId"] is None
    assert read("traffic", 971015)["saleId"] is None
    audit = read("audit_logs", fixture["auditId"])
    assert audit["invoiceFullCancelSnapshot"]["invoiceNo"] == "INV-HF30-971"
    assert audit["invoiceFullCancelSnapshot"]["sale"]["id"] == fixture["saleId"]
    # Invoice number reservation is derived from the durable audit snapshot.
    assert audit["invoiceFullCancelSnapshot"]["cancelToken"] == fixture["cancelToken"]

    journal = engine.dispatch("database-change-journal-pending", {"databaseName": CLEAN_DATABASE_NAME})
    deletes = {(row["store"], row["recordId"]) for row in journal["records"] if row["operation"] == "delete"}
    assert {("transactions", "971007"), ("transactions", "971009"), ("installments", "971005"),
            ("collection_notes", "971011"), ("sale_guarantors", "971013")}.issubset(deletes)
    engine.dispatch("close-clean-database", {})


def test_native_sale_invoice_full_cancel_rolls_back_all_effects_on_late_write_failure(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    fixture = _seed_native_full_cancel_fixture(engine)
    failing_writes = [*fixture["writes"],
        {"store": "customers", "method": "add", "value": {"id": fixture["customerId"], "name": "duplicate must rollback"}}]
    with pytest.raises(Exception):
        engine.dispatch("database-commit-batch", {
            "databaseName": CLEAN_DATABASE_NAME,
            "payload": {"financialCascade": fixture["plan"], "writes": failing_writes},
        })
    def read(store, record_id):
        return engine.dispatch("database-execute", {"databaseName": CLEAN_DATABASE_NAME,
            "operations": [{"store": store, "method": "get", "key": record_id}], "options": {"mode": "readonly"}})[0]
    assert read("sales", fixture["saleId"]) is not None
    assert read("transactions", 971007) is not None and read("transactions", 971009) is not None
    assert read("installments", 971005) is not None and read("collection_notes", 971011) is not None
    assert read("sale_guarantors", 971013) is not None
    assert read("units", fixture["unitId"])["status"] == "مباع"
    assert read("cases_records", 971014)["linkedSaleId"] == fixture["saleId"]
    assert read("traffic", 971015)["saleId"] == fixture["saleId"]
    assert read("audit_logs", fixture["auditId"]) is None
    engine.dispatch("close-clean-database", {})


def test_native_sale_invoice_full_cancel_rejects_unverified_legacy_and_preserves_data(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    fixture = _seed_native_full_cancel_fixture(engine)
    fixture["plan"]["legacyTransactionIds"] = []
    with pytest.raises(RuntimeError, match="الحركات التاريخية المثبتة داخل SQLite لا تطابق"):
        engine.dispatch("database-commit-batch", {
            "databaseName": CLEAN_DATABASE_NAME,
            "payload": {"financialCascade": fixture["plan"], "writes": fixture["writes"]},
        })
    sale = engine.dispatch("database-execute", {"databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "sales", "method": "get", "key": fixture["saleId"]}], "options": {"mode": "readonly"}})[0]
    assert sale is not None
    engine.dispatch("close-clean-database", {})



def test_desktop_ui_proxy_executes_full_cancel_on_native_sqlite_engine(tmp_path: Path):
    """Exercise the same UI-proxy/API/Python-SQLite route used by the Windows EXE."""
    from desktop.ui_server import create_ui_app

    token = "desktop-full-cancel-e2e-token-0123456789-abcdefghijklmnopqrstuvwxyz"
    api_app = create_api_app(ROOT, tmp_path / "user-data", desktop_token=token)
    ui_app = create_ui_app(ROOT)
    api_engine = api_app.state.engine
    api_engine.dispatch("open-clean-database", {})
    fixture = _seed_native_full_cancel_fixture(api_engine)

    class ForwardingAsyncClient:
        def __init__(self, target):
            self.target = target
        async def request(self, method, url, *, params=None, content=None, headers=None):
            return self.target.request(method, url, params=params, content=content, headers=headers)
        async def aclose(self):
            return None

    with TestClient(api_app, base_url="http://127.0.0.1:18081") as api_client:
        with TestClient(ui_app, base_url="http://127.0.0.1:18080") as ui_client:
            ui_app.state.api_client = ForwardingAsyncClient(api_client)
            common = {"Origin": EXPECTED_ORIGIN}
            bootstrap = ui_client.get("/api/local-sqlite/bootstrap", headers=common)
            assert bootstrap.status_code == 200 and bootstrap.json()["token"] == token
            auth = {**common, "X-Bakry-Desktop-Token": token}
            response = ui_client.post("/api/local-sqlite/rpc", headers=auth, json={
                "action": "database-commit-batch",
                "payload": {"databaseName": CLEAN_DATABASE_NAME,
                            "payload": {"financialCascade": fixture["plan"], "writes": fixture["writes"]}},
            })
            assert response.status_code == 200, response.text
            assert response.json()["financialCascade"]["deletedTransactions"] == 4
            assert response.json()["financialCascade"]["deletedInstallments"] == 2
            assert response.json()["financialCascade"]["invoiceNo"] == "INV-HF30-971"
            assert api_engine.dispatch("database-execute", {
                "databaseName": CLEAN_DATABASE_NAME,
                "operations": [{"store": "sales", "method": "get", "key": fixture["saleId"]}],
                "options": {"mode": "readonly"},
            })[0] is None
