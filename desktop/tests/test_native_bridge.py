from pathlib import Path
import hashlib

import pytest

from desktop.native_bridge import DesktopNativeBridge


def test_case_image_storage_uses_safe_unique_names_and_can_be_previewed(tmp_path: Path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    source = tmp_path / "report.png"
    source.write_bytes(b"\x89PNG\r\n\x1a\n" + b"sample image bytes")

    first = bridge._store_case_image_path(str(source), "أحمد / محمد", "123/2026")
    second = bridge._store_case_image_path(str(source), "أحمد / محمد", "123/2026")
    assert first["stored"] and second["stored"]
    assert first["filename"] != second["filename"]
    assert (bridge.case_dir / first["filename"]).is_file()
    preview = bridge.read_case_image(first["filename"])
    assert preview["mimeType"] == "image/png"
    assert preview["contentBase64"]


def test_case_image_storage_rejects_non_image_and_unsupported_extensions(tmp_path: Path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    source = tmp_path / "not-image.txt"
    source.write_text("not an image", encoding="utf-8")
    with pytest.raises(ValueError):
        bridge._store_case_image_path(str(source), "عميل", "55")


def test_download_host_validation_and_streaming_sha256(tmp_path: Path):
    assert DesktopNativeBridge._trusted_download_url("https://github.com/owner/repo/releases/download/tag/app.exe").startswith("https://")
    with pytest.raises(RuntimeError):
        DesktopNativeBridge._trusted_download_url("http://github.com/app.exe")
    with pytest.raises(RuntimeError):
        DesktopNativeBridge._trusted_download_url("https://evil.example/app.exe")
    target = tmp_path / "installer.exe"
    payload = b"installer-test-content"
    target.write_bytes(payload)
    assert DesktopNativeBridge._sha256_file(target) == hashlib.sha256(payload).hexdigest()


def test_windows_installer_architecture_uses_native_os_architecture(monkeypatch):
    import desktop.native_bridge as bridge_module

    with monkeypatch.context() as patch:
        patch.setattr(bridge_module.os, "name", "nt")
        patch.setattr(bridge_module.platform, "release", lambda: "7")
        patch.setattr(bridge_module.platform, "version", lambda: "6.1.7601")
        patch.setattr(bridge_module.platform, "machine", lambda: "x86")
        patch.setenv("PROCESSOR_ARCHITECTURE", "x86")
        patch.setenv("PROCESSOR_ARCHITEW6432", "AMD64")
        assert DesktopNativeBridge._windows_target_key() == "windows7_x64"
    with monkeypatch.context() as patch:
        patch.setattr(bridge_module.os, "name", "nt")
        patch.setattr(bridge_module.platform, "release", lambda: "7")
        patch.setattr(bridge_module.platform, "version", lambda: "6.1.7601")
        patch.setattr(bridge_module.platform, "machine", lambda: "x86")
        patch.delenv("PROCESSOR_ARCHITEW6432", raising=False)
        patch.setenv("PROCESSOR_ARCHITECTURE", "x86")
        assert DesktopNativeBridge._windows_target_key() == "windows7_x86"


def test_backup_directory_is_persisted_across_bridge_restarts_and_never_forgotten_when_unavailable(tmp_path, monkeypatch):
    import sys
    from types import SimpleNamespace

    chosen = tmp_path / "external-backups"
    chosen.mkdir()
    fake_webview = SimpleNamespace(FOLDER_DIALOG=3)
    monkeypatch.setitem(sys.modules, "webview", fake_webview)

    class Window:
        def create_file_dialog(self, dialog_type, **kwargs):
            assert dialog_type == fake_webview.FOLDER_DIALOG
            return str(chosen)

    data_dir = tmp_path / "user-data"
    first = DesktopNativeBridge(data_dir)
    first.attach_window(Window())
    selected = first.choose_backup_directory()
    assert selected["selected"] is True
    assert Path(selected["path"]) == chosen.resolve()

    restarted = DesktopNativeBridge(data_dir)
    assert restarted.get_backup_directory_status()["path"] == str(chosen.resolve())
    assert restarted.get_backup_directory_status()["selected"] is True

    moved = tmp_path / "disconnected-drive"
    chosen.rename(moved)
    unavailable = restarted.get_backup_directory_status()
    assert unavailable["saved"] is True
    assert unavailable["selected"] is False
    assert unavailable["path"] == str(chosen.resolve())


def test_native_backup_json_save_is_atomic_and_verified_in_selected_folder(tmp_path, monkeypatch):
    import sys
    import base64
    from types import SimpleNamespace

    target_dir = tmp_path / "external"
    target_dir.mkdir()
    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(FOLDER_DIALOG=3))

    class Window:
        def create_file_dialog(self, dialog_type, **kwargs):
            return str(target_dir)

    bridge = DesktopNativeBridge(tmp_path / "user-data")
    bridge.attach_window(Window())
    bridge.choose_backup_directory()
    payload = b'{"backup":"verified"}'
    result = bridge.save_backup_file("Bakry_ERP_Manual_test.json", base64.b64encode(payload).decode("ascii"), "application/json")
    saved = target_dir / "Bakry_ERP_Manual_test.json"
    assert result["saved"] is True and result["verified"] is True
    assert saved.read_bytes() == payload
    assert result["sha256"] == hashlib.sha256(payload).hexdigest()


def test_native_sqlite_backup_mirror_accepts_only_trusted_internal_source(tmp_path):
    import sqlite3

    data_dir = tmp_path / "user-data"
    external = tmp_path / "external"
    external.mkdir()
    bridge = DesktopNativeBridge(data_dir)
    bridge._write_desktop_preferences({"backupDirectory": str(external)})
    source_dir = data_dir / "backups"
    source_dir.mkdir(parents=True)
    source = source_dir / "Bakry_ERP_SQLite_Auto_test.sqlite"
    db = sqlite3.connect(source)
    db.execute("CREATE TABLE sample(value TEXT)")
    db.execute("INSERT INTO sample(value) VALUES('ok')")
    db.commit(); db.close()

    result = bridge.mirror_backup_file(str(source), source.name)
    copied = external / source.name
    assert result["saved"] is True and result["verified"] is True
    assert copied.read_bytes() == source.read_bytes()
    with pytest.raises(ValueError):
        bridge.mirror_backup_file(str(tmp_path / "untrusted.sqlite"), "Bakry_ERP_SQLite_Auto_test.sqlite")


def test_native_bridge_rpc_dispatch_is_allowlisted_and_reports_host_readiness(tmp_path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    assert bridge.invoke_native("get_native_status", []) == {
        "ready": False,
        "windowAttached": False,
        "platform": bridge.get_native_status()["platform"],
        "python": bridge.get_native_status()["python"],
        "transport": "authenticated-loopback-fastapi",
        "service": "Bakry ERP Windows Native Bridge",
    }

    class Window:
        def toggle_fullscreen(self):
            self.toggled = True

    window = Window()
    bridge.attach_window(window)
    assert bridge.invoke_native("toggle_fullscreen", []) == {"ok": True}
    assert window.toggled is True

    with pytest.raises(PermissionError):
        bridge.invoke_native("arbitrary_python_method", [])
    with pytest.raises(ValueError):
        bridge.invoke_native("get_app_data_location", [1, 2, 3, 4, 5])


def test_native_json_backup_keeps_verified_primary_copy_and_external_mirror(tmp_path, monkeypatch):
    import sys
    import base64
    from types import SimpleNamespace

    external = tmp_path / "backup-target"
    external.mkdir()
    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(FOLDER_DIALOG=3))

    class Window:
        def create_file_dialog(self, dialog_type, **kwargs):
            return str(external)

    bridge = DesktopNativeBridge(tmp_path / "user-data")
    bridge.attach_window(Window())
    bridge.choose_backup_directory()
    raw = b'{"kind":"full-json-checkpoint","version":1}'
    saved = bridge.save_backup_file("Bakry_ERP_Auto_test.json", base64.b64encode(raw).decode("ascii"), "application/json")
    primary = tmp_path / "user-data" / "backups" / "json" / "Bakry_ERP_Auto_test.json"
    assert saved["saved"] is True and saved["verified"] is True
    assert primary.read_bytes() == raw
    assert (external / primary.name).read_bytes() == raw
    assert saved["externalMirror"]["verified"] is True


def test_native_change_journal_file_is_verified_and_deduplicated(tmp_path):
    import json

    bridge = DesktopNativeBridge(tmp_path / "user-data")
    first = [
        {"sequence": 1, "store": "customers", "operation": "add", "recordId": "1", "before": None, "after": {"id": 1}},
        {"sequence": 2, "store": "sales", "operation": "add", "recordId": "2", "before": None, "after": {"id": 2}},
    ]
    saved = bridge.save_change_journal_file(first)
    assert saved["saved"] and saved["verified"] and saved["added"] == 2
    duplicate = bridge.save_change_journal_file(first)
    assert duplicate["saved"] and duplicate["deduplicated"]
    third = bridge.save_change_journal_file([
        {"sequence": 3, "store": "customers", "operation": "put", "recordId": "1", "before": {"id": 1}, "after": {"id": 1, "name": "updated"}}
    ])
    assert third["verified"] and third["lastSequence"] == 3
    records = [json.loads(line) for line in Path(saved["path"]).read_text(encoding="utf-8").splitlines()]
    assert [row["sequence"] for row in records] == [1, 2, 3]


def test_case_image_folder_choice_persists_and_previous_folder_remains_readable(tmp_path, monkeypatch):
    import sys
    from types import SimpleNamespace

    first_dir = tmp_path / "case-images-first"
    second_dir = tmp_path / "case-images-second"
    selected = {"path": str(first_dir)}
    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(FOLDER_DIALOG=3))

    class Window:
        def create_file_dialog(self, dialog_type, **kwargs):
            return selected["path"]

    data_dir = tmp_path / "user-data"
    bridge = DesktopNativeBridge(data_dir)
    bridge.attach_window(Window())
    assert bridge.choose_case_image_folder()["path"] == str(first_dir.resolve())
    status = DesktopNativeBridge(data_dir).get_case_image_folder_status()
    assert status["selected"] is True and status["path"] == str(first_dir.resolve())

    source = tmp_path / "case.png"
    source.write_bytes(b"\x89PNG\r\n\x1a\n" + b"image-data")
    stored = bridge._store_case_image_path(str(source), "عميل", "12")
    selected["path"] = str(second_dir)
    bridge.choose_case_image_folder()
    preview = bridge.read_case_image(stored["filename"], stored["folderPath"])
    assert preview["mimeType"] == "image/png"
    assert preview["contentBase64"]



def test_large_export_streams_in_order_and_publishes_only_after_verification(tmp_path, monkeypatch):
    import sys
    import base64
    from types import SimpleNamespace

    target = tmp_path / "large-report.pdf"
    fake_webview = SimpleNamespace(SAVE_DIALOG=2)
    monkeypatch.setitem(sys.modules, "webview", fake_webview)

    class Window:
        def create_file_dialog(self, dialog_type, **kwargs):
            assert dialog_type == fake_webview.SAVE_DIALOG
            return str(target)

    bridge = DesktopNativeBridge(tmp_path / "user-data")
    bridge.attach_window(Window())
    payload = (b"Bakry-large-pdf-" * 10000) + b"END"
    started = bridge.begin_save_file("large-report.pdf", "application/pdf", len(payload))
    assert started["sessionId"]
    session_id = started["sessionId"]
    with pytest.raises(ValueError):
        bridge.write_save_file_chunk(session_id, 1, base64.b64encode(b"wrong-order").decode("ascii"))
    # A failed out-of-order chunk does not advance the session.
    split = len(payload) // 2
    first = payload[:split]
    second = payload[split:]
    bridge.write_save_file_chunk(session_id, 0, base64.b64encode(first).decode("ascii"))
    bridge.write_save_file_chunk(session_id, 1, base64.b64encode(second).decode("ascii"))
    result = bridge.finalize_save_file(session_id)
    assert result["saved"] is True
    assert result["bytes"] == len(payload)
    assert target.read_bytes() == payload


def test_large_export_incomplete_session_cannot_publish_and_can_be_cancelled(tmp_path, monkeypatch):
    import sys
    import base64
    from types import SimpleNamespace

    target = tmp_path / "incomplete.pdf"
    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(SAVE_DIALOG=2))

    class Window:
        def create_file_dialog(self, dialog_type, **kwargs):
            return str(target)

    bridge = DesktopNativeBridge(tmp_path / "user-data")
    bridge.attach_window(Window())
    started = bridge.begin_save_file("incomplete.pdf", "application/pdf", 10)
    session_id = started["sessionId"]
    bridge.write_save_file_chunk(session_id, 0, base64.b64encode(b"short").decode("ascii"))
    with pytest.raises(ValueError):
        bridge.finalize_save_file(session_id)
    assert not target.exists()
    assert bridge.cancel_save_file(session_id)["cancelled"] is True
    assert not list(tmp_path.glob("*.bakry-stream-*"))


def test_ai_file_pickers_validate_runtime_and_gguf_files(tmp_path, monkeypatch):
    import sys
    from types import SimpleNamespace

    runtime = tmp_path / "llama-cli.exe"
    runtime.write_bytes(b"MZ\x00\x00test-runtime")
    model = tmp_path / "arabic-model.gguf"
    model.write_bytes(b"GGUF\x03\x00\x00\x00test-model")
    selected = {"path": str(runtime)}
    fake_webview = SimpleNamespace(OPEN_DIALOG=2)

    class Window:
        def create_file_dialog(self, dialog_type, **kwargs):
            assert dialog_type == fake_webview.OPEN_DIALOG
            return selected["path"]

    monkeypatch.setitem(sys.modules, "webview", fake_webview)
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    bridge.attach_window(Window())
    assert bridge.choose_ai_runtime_file()["filename"] == "llama-cli.exe"
    selected["path"] = str(model)
    assert bridge.choose_ai_model_file()["bytes"] == model.stat().st_size
    with pytest.raises(ValueError, match="GGUF"):
        invalid = tmp_path / "wrong.gguf"
        invalid.write_bytes(b"not-gguf" * 4)
        selected["path"] = str(invalid)
        bridge.choose_ai_model_file()


def test_ai_file_picker_methods_are_native_allowlisted(tmp_path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    # These are explicitly allowlisted; without a running WebView window the
    # bridge rejects execution as unavailable rather than as an unknown method.
    with pytest.raises(RuntimeError, match="لم تكتمل تهيئتها"):
        bridge.invoke_native("choose_ai_runtime_file", [])
    with pytest.raises(RuntimeError, match="لم تكتمل تهيئتها"):
        bridge.invoke_native("choose_ai_model_file", [])
    with pytest.raises(PermissionError):
        bridge.invoke_native("arbitrary_file_picker", [])
