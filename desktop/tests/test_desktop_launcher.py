from __future__ import annotations

import io
import logging
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main as desktop_main


def test_launcher_servers_disable_uvicorn_default_dict_config():
    api_server = desktop_main.create_server(object(), "127.0.0.1", 18081)
    ui_server = desktop_main.create_server(object(), "127.0.0.1", 18080)
    assert api_server.config.log_config is None
    assert ui_server.config.log_config is None
    assert api_server.config.access_log is False
    assert ui_server.config.access_log is False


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
