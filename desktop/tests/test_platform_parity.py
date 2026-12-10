from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def test_windows_hosts_the_same_application_root_as_the_repository():
    source = read("desktop/app_paths.py")
    assert "Path(__file__).resolve().parents[1]" in source
    assert "Path(getattr(sys, \"_MEIPASS\")) / \"app\"" in source
    assert (ROOT / "index.html").is_file()


def test_desktop_ui_and_sqlite_api_are_loopback_only_and_expected_ports():
    main = read("desktop/main.py")
    ui = read("desktop/ui_server.py")
    assert 'UI_HOST, UI_PORT = "127.0.0.1", 18080' in main
    assert 'API_HOST, API_PORT = "127.0.0.1", 18081' in main
    assert 'API_BASE = "http://127.0.0.1:18081"' in ui
    assert '@app.get("/api/local-sqlite/{path:path}")' in ui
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
    assert 'origin not in (None, "http://127.0.0.1:18080")' in ui
    assert 'headers["host"] = "127.0.0.1:18081"' in ui
    assert "httpx.AsyncClient" in ui
    assert "request.app.state.api_client.request(" in ui


def test_user_data_is_outside_replaceable_program_directory():
    paths = read("desktop/app_paths.py")
    assert 'base / "BakryERP"' in paths
    for folder in ("backups", "logs", "exports", "imports", "migration-safety"):
        assert f'"{folder}"' in paths
