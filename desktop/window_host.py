"""Native Windows window host for Bakry ERP.

The application UI remains the existing HTML/CSS/JavaScript application.  This
module displays it inside an embedded WebView2 window; it never starts Chrome,
Edge as a browser process, or the default system browser.
"""
from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any

log = logging.getLogger("bakry.desktop.window")


def _select_engine() -> str:
    """Return the supported embedded renderer without browser fallbacks."""
    requested = os.environ.get("BAKRY_WEBVIEW_ENGINE", "edgechromium").strip().lower()
    if requested != "edgechromium":
        raise RuntimeError(
            "محرك العرض المطلوب غير مدعوم في هذه الحزمة. "
            "يجب استخدام Microsoft Edge WebView2 المضمّن داخل نافذة البرنامج."
        )
    return requested


def _windows_prerequisites_missing() -> list[str]:
    """Check mandatory embedded-renderer prerequisites before pywebview can fall back."""
    if os.name != "nt":
        return []
    import winreg

    missing: list[str] = []
    release = 0
    net_path = r"SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full"
    for view in (getattr(winreg, "KEY_WOW64_64KEY", 0), getattr(winreg, "KEY_WOW64_32KEY", 0)):
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, net_path, 0, winreg.KEY_READ | view) as key:
                value, _ = winreg.QueryValueEx(key, "Release")
                release = max(release, int(value))
        except (OSError, ValueError, TypeError):
            pass
    if release < 394802:  # .NET Framework 4.6.2
        missing.append(".NET Framework 4.6.2 أو أحدث")

    runtime_path = r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    installed = False
    hives = (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER)
    views = (getattr(winreg, "KEY_WOW64_64KEY", 0), getattr(winreg, "KEY_WOW64_32KEY", 0))
    for hive in hives:
        for view in views:
            try:
                with winreg.OpenKey(hive, runtime_path, 0, winreg.KEY_READ | view) as key:
                    value, _ = winreg.QueryValueEx(key, "pv")
                    if value and str(value) != "0.0.0.0":
                        installed = True
                        break
            except (OSError, ValueError, TypeError):
                pass
        if installed:
            break
    if not installed:
        missing.append("Microsoft Edge WebView2 Runtime")
    return missing


def run_native_window(
    url: str,
    *,
    title: str = "Bakry ERP",
    storage_path: Path | None = None,
    data_dir: Path | None = None,
    native_api=None,
) -> None:
    """Open the current ERP UI in a native desktop window and block until closed."""
    if not isinstance(url, str) or not url.startswith("http://127.0.0.1:"):
        raise ValueError("رفض فتح نافذة Bakry ERP على عنوان غير محلي.")

    engine = _select_engine()
    missing = _windows_prerequisites_missing()
    if missing:
        raise RuntimeError(
            "مكونات تشغيل نافذة Bakry ERP غير مكتملة: " + "، ".join(missing) +
            ". شغّل Setup.exe المرفق لتثبيتها دون اتصال بالإنترنت."
        )
    try:
        import webview
    except ImportError as exc:
        raise RuntimeError(
            "مكوّن نافذة البرنامج غير موجود داخل الحزمة. أعد تثبيت Bakry ERP."
        ) from exc

    if native_api is None:
        from native_bridge import DesktopNativeBridge
        native_api = DesktopNativeBridge(data_dir or (Path(storage_path).parent if storage_path else Path.home() / "BakryERP"))
    try:
        window: Any = webview.create_window(
            title,
            url,
            width=1360,
            height=900,
            min_size=(980, 680),
            resizable=True,
            text_select=True,
            confirm_close=True,
            background_color="#f5f7fb",
        )
        native_api.attach_window(window)
        log.info("Opening embedded desktop window with %s; native RPC transport=%s", engine, "authenticated-loopback-fastapi")
        # `edgechromium` is explicitly selected. pywebview must not fall back to
        # MSHTML/Internet Explorer because that engine cannot parse the current UI.
        profile = Path(storage_path).resolve() if storage_path else None
        if profile:
            profile.mkdir(parents=True, exist_ok=True)
        webview.start(
            gui=engine,
            debug=False,
            http_server=False,
            private_mode=False,
            storage_path=str(profile) if profile else None,
        )
    except Exception as exc:
        log.exception("Embedded WebView2 window could not be started")
        raise RuntimeError(
            "تعذر تشغيل نافذة Bakry ERP المستقلة. تأكد من وجود Microsoft Edge "
            "WebView2 Runtime و .NET Framework 4.6.2 أو أحدث، ثم أعد تشغيل البرنامج. "
            "لم يتم فتح Chrome أو Edge كمتصفح بديل."
        ) from exc
