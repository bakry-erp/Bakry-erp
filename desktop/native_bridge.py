"""Safe native Windows integration exposed to the embedded desktop shell only."""
from __future__ import annotations

import base64
import hashlib
import logging
import os
import platform
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

log = logging.getLogger("bakry.desktop.native-bridge")
GITHUB_RELEASES_API = "https://api.github.com/repos/bakry-erp/Bakry-erp/releases/latest"
MAX_SAVE_BYTES = 120 * 1024 * 1024
MAX_CASE_IMAGE_BYTES = 35 * 1024 * 1024
_ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
_ALLOWED_DOWNLOAD_HOSTS = {"github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"}


def _safe_basename(value: Any, fallback: str = "BakryERP-export") -> str:
    name = Path(str(value or fallback)).name
    name = re.sub(r"[<>:\"/\\|?*\x00-\x1f]", "_", name).strip(" .")
    return (name or fallback)[:180]


def _safe_image_stem(value: Any, fallback: str) -> str:
    text = re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "_", str(value or "").strip())
    text = re.sub(r"\s+", "_", text)
    text = re.sub(r"[^\w\-\u0600-\u06ff.]", "_", text, flags=re.UNICODE)
    text = text.strip(" ._-")
    return (text or fallback)[:72]


class DesktopNativeBridge:
    """Native Windows capabilities invoked through authenticated loopback RPC."""

    def __init__(self, data_dir: Path):
        self.data_dir = Path(data_dir).resolve()
        self.case_dir = self.data_dir / "صورة القضايا"
        self.case_dir.mkdir(parents=True, exist_ok=True)
        self.preferences_path = self.data_dir / "desktop-preferences.json"
        self.window = None
        self._lock = threading.RLock()
        self._download_state = {"active": False, "percent": 0, "received": 0, "total": 0, "message": "", "error": None, "path": None}
        self._last_download = None
        self._latest_installer = None

    def attach_window(self, window) -> None:
        self.window = window

    def get_native_status(self) -> dict:
        """Return an explicit native-service readiness report for diagnostics."""
        return {
            "ready": self.window is not None,
            "windowAttached": self.window is not None,
            "platform": platform.platform(),
            "python": platform.python_version(),
            "transport": "authenticated-loopback-fastapi",
            "service": "Bakry ERP Windows Native Bridge",
        }

    def invoke_native(self, method: str, args: list | tuple | None = None) -> Any:
        """Invoke one deliberately allow-listed desktop method via the local API.

        This avoids relying on pywebview's injected JS API in an iframe/WebView2
        host, while retaining the same Python native implementation.
        """
        allowed = {
            "save_file", "toggle_fullscreen", "close_app",
            "get_latest_installer_info", "download_latest_installer",
            "get_download_progress", "launch_downloaded_installer",
            "import_case_image", "scan_case_image", "read_case_image",
            "get_app_data_location", "get_native_status",
            "choose_backup_directory", "get_backup_directory_status",
            "clear_backup_directory", "mirror_backup_file", "save_backup_file",
        }
        name = str(method or "")
        if name not in allowed:
            raise PermissionError("طلب خدمة Windows غير مسموح به.")
        if args is None:
            args = []
        if not isinstance(args, (list, tuple)) or len(args) > 4:
            raise ValueError("معاملات طلب خدمة Windows غير صالحة.")
        if name != "get_native_status" and self.window is None:
            raise RuntimeError("خدمة Windows لم تكتمل تهيئتها؛ أعد تشغيل Bakry ERP.")
        handler = getattr(self, name, None)
        if not callable(handler):
            raise RuntimeError("وظيفة Windows المطلوبة غير موجودة في هذه النسخة.")
        return handler(*args)

    def _dialog_path(self, dialog_type: int, **kwargs):
        if self.window is None:
            raise RuntimeError("نافذة الحفظ الأصلية غير جاهزة.")
        selected = self.window.create_file_dialog(dialog_type, **kwargs)
        if not selected:
            return None
        if isinstance(selected, (list, tuple)):
            return str(selected[0]) if selected else None
        return str(selected)

    def save_file(self, filename: str, content_base64: str, mime_type: str = "application/octet-stream") -> dict:
        """Open the native Save As dialog, then atomically write the exported bytes."""
        safe_name = _safe_basename(filename)
        try:
            raw = base64.b64decode(str(content_base64 or ""), validate=True)
        except Exception as exc:
            raise ValueError("بيانات الملف المراد حفظه غير صالحة.") from exc
        if not raw or len(raw) > MAX_SAVE_BYTES:
            raise ValueError("حجم الملف فارغ أو يتجاوز 120 ميجابايت.")
        import webview
        chosen = self._dialog_path(
            webview.SAVE_DIALOG,
            directory=str(Path.home() / "Documents"),
            save_filename=safe_name,
            file_types=("All files (*.*)",),
        )
        if not chosen:
            return {"saved": False, "cancelled": True}
        target = Path(chosen).expanduser().resolve()
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(target.name + ".bakry-tmp-" + uuid.uuid4().hex[:8])
        try:
            with open(temp, "wb") as stream:
                stream.write(raw)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(str(temp), str(target))
        finally:
            try:
                if temp.exists(): temp.unlink()
            except OSError:
                pass
        return {"saved": True, "path": str(target), "filename": target.name, "bytes": len(raw), "mimeType": str(mime_type or "application/octet-stream")[:120]}

    def _read_desktop_preferences(self) -> dict:
        try:
            raw = self.preferences_path.read_text(encoding="utf-8")
            value = __import__("json").loads(raw)
            return value if isinstance(value, dict) else {}
        except (OSError, ValueError, TypeError):
            return {}

    def _write_desktop_preferences(self, value: dict) -> None:
        import json
        self.data_dir.mkdir(parents=True, exist_ok=True)
        temp = self.preferences_path.with_name(self.preferences_path.name + ".tmp-" + uuid.uuid4().hex[:8])
        try:
            with open(temp, "w", encoding="utf-8") as stream:
                json.dump(value, stream, ensure_ascii=False, indent=2)
                stream.flush(); os.fsync(stream.fileno())
            os.replace(str(temp), str(self.preferences_path))
        finally:
            try:
                if temp.exists(): temp.unlink()
            except OSError:
                pass

    def get_backup_directory_status(self) -> dict:
        preferences = self._read_desktop_preferences()
        stored = str(preferences.get("backupDirectory") or "").strip()
        if not stored:
            return {"supported": True, "local": True, "selected": False, "saved": False, "available": False, "permission": "missing", "path": None}
        path = Path(stored).expanduser()
        try:
            resolved = path.resolve()
            available = resolved.is_dir() and os.access(str(resolved), os.W_OK)
        except OSError:
            resolved = path
            available = False
        return {"supported": True, "local": True, "selected": bool(available), "saved": True,
                "available": bool(available), "permission": "granted" if available else "unavailable",
                "path": str(resolved), "name": resolved.name, "message": "مجلد النسخ متاح." if available else "المجلد محفوظ لكنه غير متاح حاليًا؛ لم يتم حذف المسار."}

    def choose_backup_directory(self) -> dict:
        import webview
        selected = self._dialog_path(webview.FOLDER_DIALOG, directory=str(Path.home() / "Documents"))
        if not selected:
            return {"selected": False, "cancelled": True}
        target = Path(selected).expanduser().resolve()
        target.mkdir(parents=True, exist_ok=True)
        probe = target / (".bakry-write-test-" + uuid.uuid4().hex[:8])
        try:
            with open(probe, "wb") as stream:
                stream.write(b"Bakry ERP backup directory check")
                stream.flush(); os.fsync(stream.fileno())
        finally:
            try:
                if probe.exists(): probe.unlink()
            except OSError:
                pass
        preferences = self._read_desktop_preferences()
        preferences["backupDirectory"] = str(target)
        preferences["backupDirectorySelectedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        self._write_desktop_preferences(preferences)
        return self.get_backup_directory_status()

    def clear_backup_directory(self) -> dict:
        preferences = self._read_desktop_preferences()
        preferences.pop("backupDirectory", None)
        preferences.pop("backupDirectorySelectedAt", None)
        self._write_desktop_preferences(preferences)
        return {"cleared": True, "filesDeleted": False}

    def save_backup_file(self, filename: str, content_base64: str, mime_type: str = "application/octet-stream") -> dict:
        safe_name = _safe_basename(filename, "Bakry_ERP_Backup")
        if not (safe_name.startswith("Bakry_ERP_") and safe_name.lower().endswith((".json", ".sqlite"))):
            raise ValueError("اسم ملف النسخ الاحتياطي غير معتمد.")
        try:
            raw = base64.b64decode(str(content_base64 or ""), validate=True)
        except Exception as exc:
            raise ValueError("بيانات النسخة الاحتياطية غير صالحة.") from exc
        if not raw or len(raw) > MAX_SAVE_BYTES:
            raise ValueError("حجم النسخة فارغ أو يتجاوز 120 ميجابايت.")
        status = self.get_backup_directory_status()
        if not status.get("selected"):
            raise RuntimeError(status.get("message") or "لم يتم تحديد مجلد نسخ احتياطي متاح.")
        target = Path(status["path"]) / safe_name
        return self._write_verified_external_backup(target, raw, mime_type)

    def mirror_backup_file(self, source_path: str, filename: str) -> dict:
        safe_name = _safe_basename(filename, "")
        if safe_name != str(filename) or not safe_name.startswith("Bakry_ERP_SQLite_") or not safe_name.lower().endswith(".sqlite"):
            raise ValueError("اسم نسخة SQLite غير صالح.")
        source = Path(source_path).resolve()
        internal = (self.data_dir / "backups").resolve()
        if source.parent != internal or not source.is_file():
            raise ValueError("مصدر النسخة ليس داخل مجلد النسخ الداخلي الموثوق.")
        raw = source.read_bytes()
        if len(raw) < 100 or raw[:16] != b"SQLite format 3\x00":
            raise ValueError("ملف SQLite الداخلي غير صالح؛ لم يتم نسخه خارجيًا.")
        status = self.get_backup_directory_status()
        if not status.get("selected"):
            return {"saved": False, "reason": "directory-unavailable", "savedPath": status.get("path"), "message": status.get("message")}
        result = self._write_verified_external_backup(Path(status["path"]) / safe_name, raw, "application/vnd.sqlite3")
        result["format"] = "sqlite"
        # Retain five verified automatic snapshots only; never prune manual or JSON exports.
        if safe_name.startswith("Bakry_ERP_SQLite_Auto_"):
            try:
                candidates = sorted(Path(status["path"]).glob("Bakry_ERP_SQLite_Auto_*.sqlite"), key=lambda item: item.name, reverse=True)
                for stale in candidates[5:]:
                    try: stale.unlink()
                    except OSError: pass
            except OSError: pass
        return result

    def _write_verified_external_backup(self, target: Path, raw: bytes, mime_type: str) -> dict:
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name("." + target.name + ".tmp-" + uuid.uuid4().hex[:8])
        digest = hashlib.sha256(raw).hexdigest()
        try:
            with open(temp, "wb") as stream:
                stream.write(raw); stream.flush(); os.fsync(stream.fileno())
            check = temp.read_bytes()
            if len(check) != len(raw) or hashlib.sha256(check).hexdigest() != digest:
                raise RuntimeError("فشل التحقق من النسخة بعد كتابتها في المجلد الخارجي.")
            os.replace(str(temp), str(target))
        finally:
            try:
                if temp.exists(): temp.unlink()
            except OSError: pass
        return {"saved": True, "verified": True, "path": str(target), "filename": target.name,
                "bytes": len(raw), "sha256": digest, "mimeType": str(mime_type or "application/octet-stream")[:120]}

    def choose_case_image(self) -> dict:
        import webview
        selected = self._dialog_path(
            webview.OPEN_DIALOG,
            directory=str(Path.home() / "Pictures"),
            allow_multiple=False,
            file_types=("Images (*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.tif;*.tiff)", "All files (*.*)"),
        )
        return {"selected": bool(selected), "path": selected}

    def _store_case_image_path(self, source_path: str, person_name: str, case_number: str) -> dict:
        src = Path(source_path).expanduser().resolve()
        if not src.is_file():
            raise FileNotFoundError("ملف صورة المحضر غير موجود.")
        ext = src.suffix.lower()
        if ext not in _ALLOWED_IMAGE_EXTENSIONS:
            raise ValueError("صيغة صورة المحضر غير مدعومة. استخدم JPG أو PNG أو WEBP أو TIFF.")
        size = src.stat().st_size
        if size <= 0 or size > MAX_CASE_IMAGE_BYTES:
            raise ValueError("حجم صورة المحضر يجب ألا يتجاوز 35 ميجابايت.")
        customer = _safe_image_stem(person_name, "شخص")
        case_id = _safe_image_stem(case_number, "قضية")
        filename = f"{customer}_{case_id}_{uuid.uuid4().hex[:10]}{ext}"
        target = self.case_dir / filename
        temp = target.with_suffix(target.suffix + ".tmp")
        # Check a small signature to avoid saving renamed non-image files.
        with open(src, "rb") as stream:
            header = stream.read(16)
        valid = (
            header.startswith(b"\xff\xd8\xff") or header.startswith(b"\x89PNG\r\n\x1a\n")
            or header.startswith(b"RIFF") and header[8:12] == b"WEBP"
            or header.startswith(b"BM") or header.startswith((b"II*\x00", b"MM\x00*"))
        )
        if not valid:
            raise ValueError("محتوى الملف لا يبدو صورة صالحة.")
        try:
            with open(src, "rb") as inp, open(temp, "wb") as out:
                shutil.copyfileobj(inp, out, length=1024 * 1024)
                out.flush(); os.fsync(out.fileno())
            os.replace(str(temp), str(target))
        finally:
            try:
                if temp.exists(): temp.unlink()
            except OSError:
                pass
        return {"stored": True, "filename": filename, "size": size, "relativeFolder": "صورة القضايا"}

    def import_case_image(self, person_name: str, case_number: str) -> dict:
        selected = self.choose_case_image()
        if not selected.get("selected"):
            return {"stored": False, "cancelled": True}
        return self._store_case_image_path(selected["path"], person_name, case_number)

    def scan_case_image(self, person_name: str, case_number: str) -> dict:
        """Acquire through Windows Image Acquisition (WIA), with an explicit picker fallback."""
        temp_path = None
        com_initialized = False
        try:
            import pythoncom
            import win32com.client
            pythoncom.CoInitialize()
            com_initialized = True
            save_name = f"scan-{uuid.uuid4().hex}.jpg"
            temp_path = self.case_dir / (".scan-" + save_name)
            dialog = win32com.client.Dispatch("WIA.CommonDialog")
            image = dialog.ShowAcquireImage(1, 0, 0, "{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}", True, True, False)
            if image is None:
                return {"stored": False, "cancelled": True}
            image.SaveFile(str(temp_path))
            return self._store_case_image_path(str(temp_path), person_name, case_number)
        except Exception as exc:
            # A scanner can still be used through its Windows software: offer a file picker fallback.
            log.info("WIA scan unavailable; falling back to image picker: %s", exc)
            fallback = self.import_case_image(person_name, case_number)
            if fallback.get("stored"):
                fallback["scannerFallback"] = True
            return fallback
        finally:
            if temp_path is not None:
                try: temp_path.unlink()
                except OSError: pass
            if com_initialized:
                try: pythoncom.CoUninitialize()
                except Exception: pass

    def read_case_image(self, filename: str) -> dict:
        safe = _safe_basename(filename, "")
        if not safe or safe != str(filename) or Path(safe).suffix.lower() not in _ALLOWED_IMAGE_EXTENSIONS:
            raise ValueError("اسم صورة القضية غير صالح.")
        path = (self.case_dir / safe).resolve()
        if path.parent != self.case_dir.resolve() or not path.is_file():
            raise FileNotFoundError("صورة المحضر غير موجودة في مجلد صور القضايا.")
        if path.stat().st_size > MAX_CASE_IMAGE_BYTES:
            raise ValueError("حجم الصورة يتجاوز الحد الآمن للمعاينة.")
        mime = {".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".png":"image/png", ".webp":"image/webp", ".bmp":"image/bmp", ".tif":"image/tiff", ".tiff":"image/tiff"}[path.suffix.lower()]
        return {"filename": safe, "mimeType": mime, "contentBase64": base64.b64encode(path.read_bytes()).decode("ascii")}

    @staticmethod
    def _windows_target_key() -> str:
        if os.name != "nt":
            return "windows10_x64"
        version = platform.version()
        release = platform.release()
        win7 = release == "7" or version.startswith("6.1.")
        # PROCESSOR_ARCHITEW6432 reports the native OS architecture when a
        # 32-bit Python process runs under WOW64. Prefer it over process bitness.
        native_arch = (
            os.environ.get("PROCESSOR_ARCHITEW6432")
            or os.environ.get("PROCESSOR_ARCHITECTURE")
            or platform.machine()
        ).strip().lower()
        is_x86 = native_arch in {"x86", "i386", "i486", "i586", "i686"}
        if win7:
            return "windows7_x86" if is_x86 else "windows7_x64"
        if is_x86:
            raise RuntimeError("نسخة Windows الحديثة 32-bit غير مدعومة بهذا المثبت؛ لم يتم تنزيل أي ملف.")
        return "windows10_x64"

    @staticmethod
    def _trusted_download_url(value: Any) -> str:
        url = str(value or "").strip()
        parsed = urlparse(url)
        if parsed.scheme != "https" or parsed.hostname not in _ALLOWED_DOWNLOAD_HOSTS or parsed.username or parsed.password:
            raise RuntimeError("رابط ملف التحديث غير معتمد.")
        return url

    @staticmethod
    def _sha256_file(path: Path) -> str:
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()

    def get_latest_installer_info(self) -> dict:
        """Return the latest published compatible Windows installer and trusted SHA-256."""
        headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "BakryERP-Desktop-Updater"}
        with httpx.Client(timeout=25, follow_redirects=True, headers=headers) as client:
            response = client.get(GITHUB_RELEASES_API)
            response.raise_for_status()
            release = response.json()
            assets = release.get("assets") or []
            target_key = self._windows_target_key()
            # Use explicit assetName when supplied by the release manifest; the latest release is authoritative.
            prefix = {"windows10_x64":"BakryERP-Setup-x64-", "windows7_x64":"BakryERP-Setup-Windows7-x64-", "windows7_x86":"BakryERP-Setup-Windows7-x86-"}[target_key]
            installer = next((a for a in assets if str(a.get("name", "")).startswith(prefix) and str(a.get("name", "")).lower().endswith(".exe")), None)
            if not installer:
                raise RuntimeError("آخر إصدار منشور لا يحتوي مثبت Windows متوافقًا مع هذا الجهاز. لم يتم تنزيل أي ملف.")
            name = str(installer.get("name") or "")
            digest = str(installer.get("digest") or "")
            digest = digest.split(":", 1)[-1].lower() if digest.startswith("sha256:") else digest.lower()
            checksum_asset = next((a for a in assets if str(a.get("name", "")) == name + ".sha256"), None)
            if not re.fullmatch(r"[a-f0-9]{64}", digest):
                if not checksum_asset:
                    raise RuntimeError("ملف التحديث لا يحتوي بصمة SHA-256 منشورة؛ تم رفض التنزيل لحماية النسخة الحالية.")
                checksum_url = self._trusted_download_url(checksum_asset.get("browser_download_url"))
                check_response = client.get(checksum_url)
                check_response.raise_for_status()
                if urlparse(str(check_response.url)).hostname not in _ALLOWED_DOWNLOAD_HOSTS:
                    raise RuntimeError("تحوّل رابط بصمة الملف إلى مضيف غير معتمد.")
                match = re.search(r"\b([a-fA-F0-9]{64})\b", check_response.text)
                if not match:
                    raise RuntimeError("تعذر قراءة بصمة SHA-256 للملف المنشور.")
                digest = match.group(1).lower()
            browser_url = self._trusted_download_url(installer.get("browser_download_url"))
            version_match = re.search(r"V(\d+\.\d+\.\d+)-R(\d+\.\d+)", name)
            result = {
                "available": True,
                "releaseTag": str(release.get("tag_name") or ""),
                "releaseName": str(release.get("name") or release.get("tag_name") or ""),
                "publishedAt": str(release.get("published_at") or ""),
                "assetName": name,
                "downloadUrl": browser_url,
                "sha256": digest,
                "size": int(installer.get("size") or 0),
                "version": version_match.group(1) if version_match else "",
                "build": "R" + version_match.group(2) if version_match else "",
                "target": target_key,
            }
            self._latest_installer = result
            return result

    def download_latest_installer(self) -> dict:
        info = self._latest_installer or self.get_latest_installer_info()
        self._trusted_download_url(info.get("downloadUrl"))
        import webview
        chosen = self._dialog_path(
            webview.SAVE_DIALOG,
            directory=str(Path.home() / "Downloads"),
            save_filename=_safe_basename(info["assetName"]),
            file_types=("Windows installer (*.exe)", "All files (*.*)"),
        )
        if not chosen:
            return {"downloaded": False, "cancelled": True}
        target = Path(chosen).expanduser().resolve()
        if target.suffix.lower() != ".exe":
            target = target.with_suffix(".exe")
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(target.name + ".download-" + uuid.uuid4().hex[:8])
        digest = hashlib.sha256()
        received = 0
        total = max(0, int(info.get("size") or 0))
        with self._lock:
            self._download_state = {"active": True, "percent": 0, "received": 0, "total": total, "message": "بدء تنزيل مثبت Windows…", "error": None, "path": None}
        try:
            with httpx.stream("GET", info["downloadUrl"], timeout=60, follow_redirects=True, headers={"User-Agent":"BakryERP-Desktop-Updater"}) as response:
                response.raise_for_status()
                final_host = urlparse(str(response.url)).hostname
                if final_host not in _ALLOWED_DOWNLOAD_HOSTS:
                    raise RuntimeError("تحوّل رابط التنزيل إلى مضيف غير معتمد؛ تم إلغاء العملية.")
                if total <= 0:
                    total = int(response.headers.get("content-length") or 0)
                with open(temp, "wb") as stream:
                    for chunk in response.iter_bytes(1024 * 1024):
                        if not chunk: continue
                        received += len(chunk)
                        if received > MAX_SAVE_BYTES * 4:
                            raise RuntimeError("حجم مثبت Windows تجاوز الحد الآمن.")
                        digest.update(chunk); stream.write(chunk)
                        with self._lock:
                            percent = min(99, int(received * 100 / total)) if total else 0
                            self._download_state.update({"percent": percent, "received": received, "total": total, "message": "جارٍ تنزيل مثبت Windows والتحقق منه…"})
                    stream.flush(); os.fsync(stream.fileno())
            actual = digest.hexdigest()
            if received < 1_000_000 or actual.lower() != str(info["sha256"]).lower():
                raise RuntimeError("فشل التحقق من حجم الملف أو بصمة SHA-256. لم يتم تشغيل المثبت.")
            os.replace(str(temp), str(target))
            self._last_download = {"path": str(target), "sha256": actual, "name": target.name, "size": received}
            with self._lock:
                self._download_state.update({"active": False, "percent": 100, "received": received, "total": total or received, "message": "اكتمل التنزيل والتحقق من SHA-256.", "path": str(target), "error": None})
            return {"downloaded": True, **self._last_download, "verified": True}
        except Exception as exc:
            try:
                if temp.exists(): temp.unlink()
            except OSError: pass
            with self._lock:
                self._download_state.update({"active": False, "error": str(exc), "message": "فشل التنزيل؛ الإصدار المثبت لم يتغير."})
            raise

    def get_download_progress(self) -> dict:
        with self._lock:
            return dict(self._download_state)

    def launch_downloaded_installer(self) -> dict:
        record = self._last_download
        if not record:
            raise RuntimeError("لا يوجد مثبت تم تنزيله والتحقق منه في هذه الجلسة.")
        path = Path(record["path"]).resolve()
        if not path.is_file() or path.stat().st_size != int(record["size"]):
            raise RuntimeError("ملف التثبيت تغير أو لم يعد موجودًا. أعد تنزيله قبل التثبيت.")
        digest = self._sha256_file(path)
        if digest.lower() != record["sha256"].lower():
            raise RuntimeError("فشل التحقق النهائي من المثبت؛ لن يتم تشغيله.")
        subprocess.Popen([str(path)], cwd=str(path.parent), shell=False, close_fds=True)
        if self.window is not None:
            threading.Timer(1.0, self.window.destroy).start()
        return {"started": True, "path": str(path)}

    def toggle_fullscreen(self) -> dict:
        if self.window is None: return {"ok": False}
        self.window.toggle_fullscreen()
        return {"ok": True}

    def close_app(self) -> dict:
        if self.window is not None:
            self.window.destroy()
        return {"closed": True}

    def get_app_data_location(self) -> dict:
        return {"root": str(self.data_dir), "caseImages": str(self.case_dir)}
