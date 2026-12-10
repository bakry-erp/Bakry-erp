"""Bakry ERP Desktop launcher: Python + FastAPI/Uvicorn + native SQLite."""
from __future__ import annotations

import copy
import logging
import os
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

import uvicorn

# Uvicorn's stock LOGGING_CONFIG uses dynamically imported formatter classes
# (uvicorn.logging.DefaultFormatter / AccessFormatter). Those classes can be
# unavailable or fail to resolve in some frozen PyInstaller + legacy Windows
# runtimes. Replace the shared default dict in-place because Uvicorn captures it
# as Config's default argument at import time. No formatter classes are used.
SAFE_UVICORN_LOG_CONFIG = {
    "version": 1,
    "disable_existing_loggers": False,
    "loggers": {
        "uvicorn": {"handlers": [], "level": "WARNING", "propagate": True},
        "uvicorn.error": {"handlers": [], "level": "WARNING", "propagate": True},
        "uvicorn.access": {"handlers": [], "level": "WARNING", "propagate": True},
    },
}


def install_uvicorn_logging_safety() -> None:
    default_config = getattr(uvicorn.config, "LOGGING_CONFIG", None)
    if isinstance(default_config, dict):
        default_config.clear()
        default_config.update(copy.deepcopy(SAFE_UVICORN_LOG_CONFIG))


install_uvicorn_logging_safety()

from app_paths import app_root, data_root, log_root
from backend.api import create_api_app
from ui_server import create_ui_app

UI_HOST, UI_PORT = "127.0.0.1", 18080
API_HOST, API_PORT = "127.0.0.1", 18081


def configure_logging() -> None:
    """Configure one predictable logger without Uvicorn dictConfig side effects."""
    formatter = logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
    root_logger = logging.getLogger()
    root_logger.setLevel(logging.INFO)

    # Remove inherited handlers so a frozen launcher cannot keep a stale handler
    # installed by a bootloader or an imported dependency.
    for old_handler in list(root_logger.handlers):
        root_logger.removeHandler(old_handler)
        try:
            old_handler.close()
        except Exception:
            pass

    try:
        logfile = log_root() / "bakry-desktop.log"
        file_handler = logging.FileHandler(str(logfile), encoding="utf-8")
        file_handler.setFormatter(formatter)
        root_logger.addHandler(file_handler)
    except (OSError, PermissionError):
        # Logging must never prevent the ERP from opening when the user profile
        # is read-only or disk space is exhausted.
        pass

    stream = sys.stderr if sys.stderr is not None else sys.stdout
    if stream is not None:
        try:
            stream_handler = logging.StreamHandler(stream)
            stream_handler.setFormatter(formatter)
            root_logger.addHandler(stream_handler)
        except Exception:
            pass



def create_server(app, host: str, port: int) -> uvicorn.Server:
    """Build a server without invoking Uvicorn's default dictConfig formatter."""
    config = uvicorn.Config(
        app, host=host, port=port, log_level="warning", access_log=False,
        lifespan="on", log_config=copy.deepcopy(SAFE_UVICORN_LOG_CONFIG),
    )
    return uvicorn.Server(config)

def acquire_single_instance():
    if os.name != "nt": return None
    import ctypes
    kernel32 = ctypes.windll.kernel32
    mutex = kernel32.CreateMutexW(None, False, "Local\\BakryERPDesktopV948")
    if not mutex: raise RuntimeError("تعذر إنشاء قفل التشغيل المفرد.")
    ERROR_ALREADY_EXISTS = 183
    if kernel32.GetLastError() == ERROR_ALREADY_EXISTS:
        kernel32.CloseHandle(mutex)
        raise RuntimeError("برنامج Bakry ERP يعمل بالفعل. استخدم النافذة المفتوحة.")
    return mutex


def assert_port_available(host: str, port: int) -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try: sock.bind((host, port))
        except OSError as exc: raise RuntimeError(f"المنفذ {port} مستخدم بالفعل. أغلق البرنامج أو الخدمة التي تستخدمه ثم أعد التشغيل.") from exc


def wait_http(url: str, timeout: float = 20) -> bool:
    import urllib.request
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as response:
                if response.status == 200: return True
        except Exception: time.sleep(0.15)
    return False


def launch_client(url: str, data_dir: Path) -> subprocess.Popen | None:
    # CI starts the real frozen EXE and probes both local health endpoints. Do not
    # open a visible browser during that smoke test; the workflow terminates host.
    if os.environ.get("BAKRY_DESKTOP_SMOKE_TEST") == "1":
        return None
    if os.name == "nt":
        roots = [Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")),
                 Path(os.environ.get("PROGRAMFILES", r"C:\Program Files"))]
        candidates = [root / "Microsoft" / "Edge" / "Application" / "msedge.exe" for root in roots]
        candidates += [root / "Google" / "Chrome" / "Application" / "chrome.exe" for root in roots]
        browser = next((item for item in candidates if item.is_file()), None)
        if browser:
            # An isolated profile keeps the ERP app process independent from a user's
            # everyday browser window so closing the ERP window reliably ends the host.
            profile = data_dir / "browser-profile"
            profile.mkdir(parents=True, exist_ok=True)
            args = [str(browser), f"--app={url}", f"--user-data-dir={profile}", "--no-first-run",
                    "--disable-extensions", "--disable-sync", "--disable-background-networking",
                    "--disable-background-mode", "--disable-component-update"]
            return subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    webbrowser.open(url, new=1, autoraise=True)
    return None


def main() -> int:
    configure_logging()
    log = logging.getLogger("bakry.desktop")
    mutex = None
    servers: list[uvicorn.Server] = []
    threads: list[threading.Thread] = []
    try:
        mutex = acquire_single_instance()
        root = app_root()
        data = data_root()
        for host, port in ((API_HOST, API_PORT), (UI_HOST, UI_PORT)):
            assert_port_available(host, port)
        # Logging is configured once by this launcher. Disable Uvicorn's default
        # dictConfig pass: its "default" formatter can fail to initialize on legacy
        # Windows 7/Python 3.8/PyInstaller builds ("Unable to reconfigure formatter").
        api_server = create_server(create_api_app(root, data), API_HOST, API_PORT)
        ui_server = create_server(create_ui_app(root), UI_HOST, UI_PORT)
        servers.extend([api_server, ui_server])
        for server, label in ((api_server, "sqlite-api"), (ui_server, "ui")):
            thread = threading.Thread(target=server.run, name=f"bakry-{label}", daemon=True)
            thread.start(); threads.append(thread)
        api_ready = wait_http(f"http://{API_HOST}:{API_PORT}/health")
        ui_ready = wait_http(f"http://{UI_HOST}:{UI_PORT}/health")
        if not api_ready or not ui_ready:
            failed = []
            for thread, label in zip(threads, ("SQLite API", "واجهة البرنامج")):
                if not thread.is_alive():
                    failed.append(label)
            detail = "؛ توقف: " + "، ".join(failed) if failed else ""
            raise RuntimeError("لم يبدأ خادم Bakry ERP المحلي خلال المهلة المحددة." + detail + " راجع سجل التشغيل داخل AppData\\Local\\BakryERP\\logs.")
        url = f"http://{UI_HOST}:{UI_PORT}/"
        log.info("Bakry ERP Desktop started at %s; data: %s", url, data)
        browser_process = launch_client(url, data)
        if browser_process is not None:
            while browser_process.poll() is None:
                time.sleep(0.5)
            log.info("Bakry ERP application window closed; stopping local services.")
            for server in servers: server.should_exit = True
        else:
            # On systems without a Chromium app window, keep the local host alive while
            # this launcher process remains open; Windows builds normally use Edge/Chrome above.
            while any(thread.is_alive() for thread in threads): time.sleep(0.5)
        return 0
    except KeyboardInterrupt:
        log.info("Shutdown requested")
        return 0
    except Exception as exc:
        log.exception("Bakry ERP Desktop startup failed")
        try:
            if os.name == "nt":
                import ctypes
                ctypes.windll.user32.MessageBoxW(None, str(exc), "Bakry ERP - خطأ تشغيل", 0x10)
        except Exception: pass
        return 1
    finally:
        for server in servers: server.should_exit = True
        for thread in threads: thread.join(timeout=4)
        if mutex:
            try:
                import ctypes
                ctypes.windll.kernel32.CloseHandle(mutex)
            except Exception: pass


if __name__ == "__main__":
    raise SystemExit(main())
