from pathlib import Path
import json
import re
import sys

import httpx
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def test_windows_hosts_the_same_application_root_as_the_repository():
    source = read("desktop/app_paths.py")
    assert "Path(__file__).resolve().parents[1]" in source
    assert "Path(getattr(sys, \"_MEIPASS\")).resolve()" in source
    assert (ROOT / "index.html").is_file()


def test_desktop_ui_and_sqlite_api_are_loopback_only_and_expected_ports():
    main = read("desktop/main.py")
    ui = read("desktop/ui_server.py")
    assert 'UI_HOST, UI_PORT = "127.0.0.1", 18080' in main
    assert 'API_HOST, API_PORT = "127.0.0.1", 18081' in main
    assert 'API_BASE = "http://127.0.0.1:18081"' in ui
    assert '@app.api_route("/api/local-sqlite/{path:path}", methods=["GET", "POST"])' in ui
    assert '@app.get("/health")' in ui


def test_native_desktop_disables_service_worker_and_uses_native_sqlite_bridge():
    sw = read("js/platform/service-worker-registration.js")
    bridge = read("js/data/sqlite-runtime-bridge.js")
    policy = read("js/platform/local-runtime-policy.js")
    assert "disabled-native-desktop" in sw
    assert "window.BakryDesktopRuntime?.isDesktop === true" in bridge
    assert "window.BakryDesktopRuntime.createBridge()" in bridge
    assert "MODE = 'local-only'" in policy


def test_pwa_keeps_installed_surface_detection_and_mobile_layout_engine():
    pwa = read("js/platform/pwa-engine.js")
    responsive = read("js/platform/responsive-engine.js")
    assert "display-mode: ${mode}" in pwa
    assert "navigator.standalone" in pwa
    assert "bakry-pwa-mobile-surface" in responsive
    assert "applyViewport(safeSurface, safeLayout, deviceIsMobile)" in responsive


def test_desktop_proxy_rejects_untrusted_origins_and_does_not_expose_api_port():
    ui = read("desktop/ui_server.py")
    assert 'UI_ALLOWED_ORIGINS' in ui
    assert 'http://localhost:18080' in ui
    assert 'headers["host"] = "127.0.0.1:18081"' in ui
    assert "httpx.AsyncClient" in ui
    assert "request_method = client.request" in ui
    assert "supports_timeout" in ui


def test_user_data_is_outside_replaceable_program_directory():
    paths = read("desktop/app_paths.py")
    assert 'base / "BakryERP"' in paths
    for folder in ("backups", "logs", "exports", "imports", "migration-safety"):
        assert f'"{folder}"' in paths


def test_sqlite_proxy_route_registers_get_and_post(tmp_path):
    sys.path.insert(0, str(ROOT / "desktop"))
    from ui_server import create_ui_app

    app = create_ui_app(tmp_path)
    route = next(
        route for route in app.routes
        if getattr(route, "path", None) == "/api/local-sqlite/{path:path}"
    )
    assert {"GET", "POST"}.issubset(route.methods)


def test_sqlite_proxy_forwards_post_rpc_payload_to_loopback_api(tmp_path):
    sys.path.insert(0, str(ROOT / "desktop"))
    from ui_server import create_ui_app

    calls = []

    class FakeAPIClient:
        async def request(self, method, url, **kwargs):
            calls.append((method, url, kwargs))
            return httpx.Response(200, json={"ok": True, "forwardedMethod": method})

    app = create_ui_app(tmp_path)
    app.state.api_client = FakeAPIClient()
    client = TestClient(app)
    response = client.post(
        "/api/local-sqlite/rpc",
        json={"action": "hello"},
        headers={"Origin": "http://127.0.0.1:18080"},
    )

    assert response.status_code == 200
    assert response.json() == {"ok": True, "forwardedMethod": "POST"}
    assert len(calls) == 1
    method, url, kwargs = calls[0]
    assert method == "POST"
    assert url == "http://127.0.0.1:18081/rpc"
    assert json.loads(kwargs["content"].decode("utf-8")) == {"action": "hello"}
    assert kwargs["headers"]["host"] == "127.0.0.1:18081"


def test_native_exe_has_internal_tabs_and_no_browser_external_launcher():
    shell = read("desktop-tabs.html")
    tabs = read("js/platform/desktop-tabs-shell.js")
    child = read("js/platform/desktop-tab-bridge.js")
    main = read("desktop/main.py")
    assert 'id="desktop-tab-list"' in shell
    assert "BAKRY_DESKTOP_NEW_TAB" in tabs and "iframe" in tabs
    assert "BAKRY_DESKTOP_CLOSE_TAB" in child
    assert "location.reload()" in child and "toggleFullscreen" in child
    assert "webbrowser.open" not in main


def test_desktop_license_number_keeps_exact_user_text():
    source = read("js/modules/outgoing-register.js")
    assert "key === 'licenseNumber' && window.BakryDesktopRuntime?.isDesktop === true" in source
    assert "String(element?.value ?? '')" in source
    assert "record.licenseNumber && !/^[\\p{L}\\p{N}\\/]+$/u" in source


def test_cases_page_is_an_additive_sqlite_module_with_local_image_bridge():
    cases = read("js/modules/cases.js")
    schema = read("database/sqlite/schema-v8.sql")
    bridge = read("desktop/native_bridge.py")
    assert "const CASE_STORE = 'cases_records'" in cases
    assert "linkedCustomerId" in cases and "linkedSaleId" in cases and "guarantorSlot" in cases
    assert "readCaseImage" in cases and "stageScanCaseImage" in cases and "stageImportCaseImages" in cases
    assert "cases_records" in schema and "CREATE TABLE cases_records" in schema
    assert 'self.data_dir / "صورة القضايا"' in bridge


def test_wia_scanner_dependency_is_bundled_for_both_windows_targets():
    for path in ("desktop/requirements.txt", "desktop/requirements-windows7.txt"):
        assert "pywin32==306" in read(path)
    for path in ("desktop/BakryERP.spec", "desktop/BakryERP-Windows7.spec"):
        spec = read(path)
        assert '"win32com.client"' in spec and '"pythoncom"' in spec
