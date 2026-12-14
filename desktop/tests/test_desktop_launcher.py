from __future__ import annotations

import copy
import io
import inspect
import logging
import logging.config
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main as desktop_main


def test_launcher_servers_use_formatter_free_uvicorn_logging_config():
    api_server = desktop_main.create_server(object(), "127.0.0.1", 18081)
    ui_server = desktop_main.create_server(object(), "127.0.0.1", 18080)
    for server in (api_server, ui_server):
        config = server.config.log_config
        assert config == desktop_main.SAFE_UVICORN_LOG_CONFIG
        assert "formatters" not in config
        assert config["loggers"]["uvicorn"]["handlers"] == []
        assert config["loggers"]["uvicorn"]["propagate"] is True
        assert server.config.access_log is False


def test_safe_uvicorn_logging_config_applies_without_default_formatter():
    # Exercise stdlib dictConfig itself, not only the Config constructor. This
    # catches regressions that reintroduce Uvicorn's dynamic DefaultFormatter.
    logging.config.dictConfig(copy.deepcopy(desktop_main.SAFE_UVICORN_LOG_CONFIG))
    logger = logging.getLogger("uvicorn.error")
    assert logger.level == logging.WARNING
    assert logger.propagate is True
    assert logger.handlers == []


def test_uvicorn_import_time_default_is_replaced_in_place():
    default_config = desktop_main.uvicorn.config.LOGGING_CONFIG
    captured_default = inspect.signature(desktop_main.uvicorn.Config).parameters["log_config"].default
    assert default_config == desktop_main.SAFE_UVICORN_LOG_CONFIG
    assert captured_default is default_config
    assert "formatters" not in default_config


def test_launcher_logging_is_resilient_and_writes_local_log(monkeypatch, tmp_path: Path):
    stream = io.StringIO()
    monkeypatch.setattr(desktop_main, "log_root", lambda: tmp_path)
    monkeypatch.setattr(desktop_main.sys, "stderr", stream)
    root = logging.getLogger()
    original_handlers = list(root.handlers)
    try:
        desktop_main.configure_logging()
        logger = logging.getLogger("bakry.test.launcher")
        logger.info("launcher-test-marker")
        assert "launcher-test-marker" in stream.getvalue()
        assert "launcher-test-marker" in (tmp_path / "bakry-desktop.log").read_text(encoding="utf-8")
    finally:
        for handler in list(root.handlers):
            root.removeHandler(handler)
            handler.close()
        for handler in original_handlers:
            root.addHandler(handler)


def test_launcher_uses_embedded_webview_and_never_opens_external_browser(monkeypatch, tmp_path: Path):
    import types
    import window_host

    calls = []
    fake = types.SimpleNamespace(
        create_window=lambda *args, **kwargs: calls.append(("create", args, kwargs)),
        start=lambda **kwargs: calls.append(("start", kwargs)),
    )
    monkeypatch.setitem(sys.modules, "webview", fake)
    monkeypatch.delenv("BAKRY_WEBVIEW_ENGINE", raising=False)

    window_host.run_native_window("http://127.0.0.1:18080/", storage_path=tmp_path)

    assert calls[0][0] == "create"
    assert calls[0][1][0] == "Bakry ERP"
    assert calls[0][1][1] == "http://127.0.0.1:18080/"
    assert calls[0][2]["min_size"] == (980, 680)
    assert calls[1][0] == "start"
    assert calls[1][1]["gui"] == "edgechromium"
    assert calls[1][1]["debug"] is False
    assert calls[1][1]["http_server"] is False
    assert calls[1][1]["private_mode"] is False
    assert calls[1][1]["storage_path"] == str(tmp_path.resolve())


def test_launcher_rejects_non_local_window_urls():
    import pytest
    import window_host

    with pytest.raises(ValueError, match="عنوان غير محلي"):
        window_host.run_native_window("https://example.com")


def test_launcher_does_not_fallback_to_external_browser_when_engine_is_wrong(monkeypatch):
    import pytest
    import window_host

    monkeypatch.setenv("BAKRY_WEBVIEW_ENGINE", "mshtml")
    with pytest.raises(RuntimeError, match="غير مدعوم"):
        window_host.run_native_window("http://127.0.0.1:18080/")


def test_launcher_attaches_native_bridge_before_webview_start_without_js_api(monkeypatch, tmp_path: Path):
    import types
    import window_host

    calls = []
    class FakeWindow:
        def toggle_fullscreen(self):
            calls.append(("fullscreen",))
        def destroy(self):
            calls.append(("destroy",))

    fake_window = FakeWindow()
    fake_webview = types.SimpleNamespace(
        create_window=lambda *args, **kwargs: (calls.append(("create", args, kwargs)) or fake_window),
        start=lambda **kwargs: calls.append(("start", kwargs)),
    )
    class FakeNativeBridge:
        window = None
        def attach_window(self, window):
            calls.append(("attach", window))
            self.window = window

    native = FakeNativeBridge()
    monkeypatch.setitem(sys.modules, "webview", fake_webview)
    monkeypatch.delenv("BAKRY_WEBVIEW_ENGINE", raising=False)
    window_host.run_native_window(
        "http://127.0.0.1:18080/", storage_path=tmp_path, native_api=native
    )

    create_call = next(call for call in calls if call[0] == "create")
    assert "js_api" not in create_call[2]
    assert native.window is fake_window
    assert [call[0] for call in calls].count("attach") == 1
    assert calls[-1][0] == "start"
