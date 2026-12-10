from __future__ import annotations

import base64
import hashlib
import json
import shutil
from pathlib import Path

from fastapi.testclient import TestClient

from desktop.backend.native_sqlite import NativeSQLiteEngine, CLEAN_DATABASE_NAME, SCHEMA_VERSION
from desktop.backend.api import create_api_app, EXPECTED_ORIGIN

ROOT = Path(__file__).resolve().parents[2]


def test_native_database_migrates_to_existing_schema_v7(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    opened = engine.dispatch("open-clean-database", {})
    assert opened["opened"] is True
    assert opened["schemaVersion"] == SCHEMA_VERSION == 7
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
    assert opened["schemaVersion"] == SCHEMA_VERSION == 7
    assert engine.dispatch("database-startup-check", {"databaseName": CLEAN_DATABASE_NAME})["passed"] is True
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
