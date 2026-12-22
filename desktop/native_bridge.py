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
MAX_CASE_PDF_BYTES = 250 * 1024 * 1024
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
        self.default_case_dir = self.data_dir / "صورة القضايا"
        self.default_case_dir.mkdir(parents=True, exist_ok=True)
        self.case_dir = self.default_case_dir  # Compatibility for older callers.
        self.preferences_path = self.data_dir / "desktop-preferences.json"
        self.window = None
        self._lock = threading.RLock()
        self._download_state = {"active": False, "percent": 0, "received": 0, "total": 0, "message": "", "error": None, "path": None}
        self._last_download = None
        self._latest_installer = None
        self._save_sessions = {}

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
            "save_file", "begin_save_file", "write_save_file_chunk", "finalize_save_file", "cancel_save_file", "toggle_fullscreen", "close_app",
            "get_latest_installer_info", "download_latest_installer",
            "get_download_progress", "launch_downloaded_installer",
            "import_case_image", "scan_case_image", "read_case_image",
            "get_case_scanner_sources", "stage_scan_case_image", "stage_import_case_images",
            "read_pending_case_image", "finalize_pending_case_images", "discard_pending_case_images",
            "rollback_case_images",
            "choose_case_image_folder", "get_case_image_folder_status",
            "get_app_data_location", "get_native_status",
            "choose_backup_directory", "get_backup_directory_status",
            "choose_ai_runtime_file", "choose_ai_model_file",
            "clear_backup_directory", "mirror_backup_file", "save_backup_file", "save_change_journal_file",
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

    def begin_save_file(self, filename: str, mime_type: str = "application/octet-stream", expected_bytes: int = 0) -> dict:
        """Choose a destination and open a bounded-memory streaming save session."""
        safe_name = _safe_basename(filename)
        try:
            expected = int(expected_bytes)
        except (TypeError, ValueError) as exc:
            raise ValueError("حجم ملف التصدير غير صالح.") from exc
        if expected <= 0 or expected > 2**53:
            raise ValueError("حجم ملف التصدير غير صالح أو غير مدعوم.")
        import webview
        chosen = self._dialog_path(webview.SAVE_DIALOG, directory=str(Path.home() / "Documents"), save_filename=safe_name, file_types=("All files (*.*)",))
        if not chosen:
            return {"saved": False, "cancelled": True}
        target = Path(chosen).expanduser().resolve()
        target.parent.mkdir(parents=True, exist_ok=True)
        free_bytes = shutil.disk_usage(str(target.parent)).free
        if free_bytes < expected:
            raise OSError(f"المساحة الحرة غير كافية لحفظ الملف. المطلوب {expected:,} بايت والمتاح {free_bytes:,} بايت.")
        session_id = uuid.uuid4().hex
        temp = target.with_name(target.name + ".bakry-stream-" + session_id[:12])
        with self._lock:
            # Clean abandoned exports from an earlier crashed UI session.
            for old_key, old in list(self._save_sessions.items()):
                if time.time() - float(old.get("created_at", time.time())) > 3600:
                    try: old["stream"].close()
                    except Exception: pass
                    try: old["temp"].unlink()
                    except OSError: pass
                    self._save_sessions.pop(old_key, None)
            stream = open(temp, "xb")
            self._save_sessions[session_id] = {
                "target": target, "temp": temp, "stream": stream,
                "expected": expected, "received": 0, "next_index": 0,
                "mime_type": str(mime_type or "application/octet-stream")[:120],
                "created_at": time.time(), "filename": target.name,
            }
        return {"sessionId": session_id, "filename": target.name, "expectedBytes": expected}

    def write_save_file_chunk(self, session_id: str, index: int, content_base64: str) -> dict:
        """Append one sequential base64 chunk; each RPC request remains small."""
        key = str(session_id or "")
        try:
            chunk_index = int(index)
            raw = base64.b64decode(str(content_base64 or ""), validate=True)
        except Exception as exc:
            raise ValueError("بيانات جزء ملف التصدير غير صالحة.") from exc
        if not raw or len(raw) > 4 * 1024 * 1024:
            raise ValueError("حجم جزء ملف التصدير غير صالح.")
        with self._lock:
            session = self._save_sessions.get(key)
            if not session:
                raise ValueError("جلسة حفظ الملف غير موجودة أو انتهت.")
            if chunk_index != session["next_index"]:
                raise ValueError("ترتيب أجزاء الملف غير صحيح؛ أوقفنا الحفظ لمنع تلف الملف.")
            if session["received"] + len(raw) > session["expected"]:
                raise ValueError("حجم البيانات المرسلة تجاوز الحجم المتوقع؛ أوقفنا الحفظ.")
            session["stream"].write(raw)
            session["stream"].flush()
            session["received"] += len(raw)
            session["next_index"] += 1
            return {"receivedBytes": session["received"], "expectedBytes": session["expected"], "percent": min(100, int(session["received"] * 100 / session["expected"]))}

    def finalize_save_file(self, session_id: str) -> dict:
        """Verify the exact byte count, fsync, and atomically publish the saved file."""
        key = str(session_id or "")
        with self._lock:
            session = self._save_sessions.get(key)
            if not session:
                raise ValueError("جلسة حفظ الملف غير موجودة أو انتهت.")
            if session["received"] != session["expected"]:
                raise ValueError("الملف المستلم غير مكتمل؛ لم يتم نشر الملف النهائي.")
            try:
                session["stream"].flush()
                os.fsync(session["stream"].fileno())
                session["stream"].close()
                os.replace(str(session["temp"]), str(session["target"]))
            except Exception:
                try: session["stream"].close()
                except Exception: pass
                try: session["temp"].unlink()
                except OSError: pass
                self._save_sessions.pop(key, None)
                raise
            self._save_sessions.pop(key, None)
            return {"saved": True, "path": str(session["target"]), "filename": session["filename"], "bytes": session["received"], "mimeType": session["mime_type"]}

    def cancel_save_file(self, session_id: str) -> dict:
        key = str(session_id or "")
        with self._lock:
            session = self._save_sessions.pop(key, None)
            if not session:
                return {"cancelled": True, "alreadyClosed": True}
            try: session["stream"].close()
            except Exception: pass
            try: session["temp"].unlink()
            except OSError: pass
        return {"cancelled": True}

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


    def choose_ai_runtime_file(self) -> dict:
        """Open a native picker for the local llama.cpp CLI executable."""
        import webview
        selected = self._dialog_path(
            webview.OPEN_DIALOG, directory=str(Path.home() / "Downloads"),
            allow_multiple=False,
            file_types=("llama.cpp runtime (llama-completion.exe, llama-cli.exe)", "Windows executables (*.exe)", "All files (*.*)"),
        )
        if not selected:
            return {"selected": False, "cancelled": True, "path": ""}
        target = Path(selected).expanduser().resolve()
        if not target.is_file() or target.name.lower() not in {"llama-completion.exe", "llama-cli.exe", "llama.exe"}:
            raise ValueError("اختر llama-completion.exe أو llama-cli.exe أو llama.exe من مجلد المحرك.")
        return {"selected": True, "path": str(target), "filename": target.name}

    def choose_ai_model_file(self) -> dict:
        """Open a native picker for one valid GGUF language model."""
        import webview
        selected = self._dialog_path(
            webview.OPEN_DIALOG, directory=str(Path.home() / "Downloads"),
            allow_multiple=False,
            file_types=("GGUF language models (*.gguf)", "All files (*.*)"),
        )
        if not selected:
            return {"selected": False, "cancelled": True, "path": ""}
        target = Path(selected).expanduser().resolve()
        if not target.is_file() or target.suffix.lower() != ".gguf" or target.stat().st_size < 16:
            raise ValueError("اختر ملف نموذج GGUF صالحًا.")
        with target.open("rb") as stream:
            if stream.read(4) != b"GGUF":
                raise ValueError("الملف المحدد ليس نموذج GGUF صالحًا.")
        return {"selected": True, "path": str(target), "filename": target.name, "bytes": target.stat().st_size}

    def clear_backup_directory(self) -> dict:
        preferences = self._read_desktop_preferences()
        preferences.pop("backupDirectory", None)
        preferences.pop("backupDirectorySelectedAt", None)
        self._write_desktop_preferences(preferences)
        return {"cleared": True, "filesDeleted": False}

    def save_backup_file(self, filename: str, content_base64: str, mime_type: str = "application/octet-stream") -> dict:
        """Write a verified local primary copy, then mirror to the chosen removable folder if available."""
        safe_name = _safe_basename(filename, "Bakry_ERP_Backup")
        if not (safe_name.startswith("Bakry_ERP_") and safe_name.lower().endswith((".json", ".sqlite"))):
            raise ValueError("اسم ملف النسخ الاحتياطي غير معتمد.")
        try:
            raw = base64.b64decode(str(content_base64 or ""), validate=True)
        except Exception as exc:
            raise ValueError("بيانات النسخة الاحتياطية غير صالحة.") from exc
        if not raw or len(raw) > MAX_SAVE_BYTES:
            raise ValueError("حجم النسخة فارغ أو يتجاوز 120 ميجابايت.")
        folder = self.data_dir / "backups" / ("json" if safe_name.lower().endswith(".json") else "sqlite")
        primary = self._write_verified_external_backup(folder / safe_name, raw, mime_type)
        primary["primary"] = "local-app-data"
        status = self.get_backup_directory_status()
        if status.get("selected"):
            try:
                mirror = self._write_verified_external_backup(Path(status["path"]) / safe_name, raw, mime_type)
                primary["externalMirror"] = mirror
            except Exception as exc:
                primary["externalMirror"] = {"saved": False, "error": str(exc)[:300]}
        # Keep the newest 20 automatic JSON checkpoints; manual exports are never pruned.
        if safe_name.startswith("Bakry_ERP_Auto_") and safe_name.lower().endswith(".json"):
            try:
                files = sorted(folder.glob("Bakry_ERP_Auto_*.json"), key=lambda item: item.name, reverse=True)
                for stale in files[20:]:
                    try: stale.unlink()
                    except OSError: pass
            except OSError: pass
        return primary

    def save_change_journal_file(self, records: list) -> dict:
        """Persist already-committed SQLite changes as verified, deduplicated JSONL."""
        import json
        if not isinstance(records, list) or len(records) > 1000:
            raise ValueError("دفعة سجل التغييرات غير صالحة.")
        normalized = []
        for row in records:
            if not isinstance(row, dict) or int(row.get("sequence") or 0) <= 0:
                raise ValueError("أحد عناصر سجل التغييرات غير صالح.")
            normalized.append(row)
        if not normalized:
            return {"saved": True, "empty": True, "lastSequence": 0}
        folder = self.data_dir / "backups" / "json-journal"
        folder.mkdir(parents=True, exist_ok=True)
        day = time.strftime("%Y-%m-%d")
        target = folder / f"Bakry_ERP_Changes_{day}.jsonl"
        with self._lock:
            existing = target.read_bytes() if target.exists() else b""
            valid_lines = []
            last_sequence = 0
            for raw_line in existing.splitlines():
                try:
                    parsed = json.loads(raw_line.decode("utf-8"))
                    seq = int(parsed.get("sequence") or 0)
                    if seq > 0:
                        valid_lines.append(raw_line)
                        last_sequence = max(last_sequence, seq)
                except Exception:
                    # Ignore a torn final line from an interrupted previous append.
                    continue
            additions = []
            for row in sorted(normalized, key=lambda item: int(item["sequence"])):
                sequence = int(row["sequence"])
                if sequence <= last_sequence:
                    continue
                clean = json.loads(json.dumps(row, ensure_ascii=False, allow_nan=False))
                additions.append(json.dumps(clean, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8"))
                last_sequence = sequence
            if not additions:
                return {"saved": True, "deduplicated": True, "lastSequence": last_sequence, "path": str(target)}
            content = b"\n".join([*valid_lines, *additions]) + b"\n"
            temp = target.with_name("." + target.name + ".tmp-" + uuid.uuid4().hex[:8])
            try:
                with open(temp, "wb") as stream:
                    stream.write(content); stream.flush(); os.fsync(stream.fileno())
                check = temp.read_bytes()
                parsed = [json.loads(line.decode("utf-8")) for line in check.splitlines()]
                if len(parsed) != len(valid_lines) + len(additions) or int(parsed[-1]["sequence"]) != last_sequence:
                    raise RuntimeError("فشل التحقق من سجل JSONL بعد الحفظ.")
                os.replace(str(temp), str(target))
            finally:
                try:
                    if temp.exists(): temp.unlink()
                except OSError:
                    pass
            return {"saved": True, "verified": True, "lastSequence": last_sequence, "added": len(additions), "path": str(target), "bytes": len(content)}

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

    def _active_case_image_dir(self) -> Path:
        preferences = self._read_desktop_preferences()
        stored = str(preferences.get("caseImageDirectory") or "").strip()
        target = Path(stored).expanduser().resolve() if stored else self.default_case_dir.resolve()
        target.mkdir(parents=True, exist_ok=True)
        self.case_dir = target
        return target

    def get_case_image_folder_status(self) -> dict:
        folder = self._active_case_image_dir()
        preferences = self._read_desktop_preferences()
        return {"selected": bool(preferences.get("caseImageDirectory")), "path": str(folder),
                "defaultPath": str(self.default_case_dir), "available": folder.is_dir() and os.access(str(folder), os.W_OK)}

    def choose_case_image_folder(self) -> dict:
        import webview
        current = self._active_case_image_dir()
        selected = self._dialog_path(webview.FOLDER_DIALOG, directory=str(current))
        if not selected:
            return {"selected": False, "cancelled": True, "path": str(current)}
        target = Path(selected).expanduser().resolve()
        target.mkdir(parents=True, exist_ok=True)
        probe = target / (".bakry-case-image-test-" + uuid.uuid4().hex[:8])
        try:
            with open(probe, "wb") as stream:
                stream.write(b"Bakry ERP case image folder check"); stream.flush(); os.fsync(stream.fileno())
        finally:
            try:
                if probe.exists(): probe.unlink()
            except OSError:
                pass
        preferences = self._read_desktop_preferences()
        allowed = list(preferences.get("caseImageDirectories") or [])
        previous = str(preferences.get("caseImageDirectory") or "").strip()
        if previous and previous not in allowed: allowed.append(previous)
        if str(target) not in allowed: allowed.append(str(target))
        preferences["caseImageDirectories"] = allowed[-20:]
        preferences["caseImageDirectory"] = str(target)
        preferences["caseImageDirectorySelectedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        self._write_desktop_preferences(preferences)
        self.case_dir = target
        return self.get_case_image_folder_status()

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
        case_dir = self._active_case_image_dir()
        target = case_dir / filename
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
        return {"stored": True, "filename": filename, "size": size, "relativeFolder": "صورة القضايا", "folderPath": str(case_dir)}


    @property
    def pending_case_image_dir(self) -> Path:
        """Private staging area; never changes the user's configured image folder."""
        folder = self.data_dir / ".pending-case-images"
        folder.mkdir(parents=True, exist_ok=True)
        return folder

    @staticmethod
    def _pending_id(value: Any) -> str:
        candidate = str(value or "").strip().lower()
        if not re.fullmatch(r"[a-f0-9]{32}", candidate):
            raise ValueError("معرّف الصورة المؤقتة غير صالح.")
        return candidate

    def _stage_case_image_path(self, source_path: str) -> dict:
        src = Path(source_path).expanduser().resolve()
        if not src.is_file():
            raise FileNotFoundError("ملف الصورة المراد إرفاقه غير موجود.")
        ext = src.suffix.lower()
        if ext not in _ALLOWED_IMAGE_EXTENSIONS:
            raise ValueError("صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WEBP أو BMP أو TIFF.")
        size = src.stat().st_size
        if size <= 0 or size > MAX_CASE_IMAGE_BYTES:
            raise ValueError("حجم الصورة فارغ أو يتجاوز الحد الآمن البالغ 35 ميجابايت.")
        with open(src, "rb") as stream:
            header = stream.read(16)
        valid = (
            header.startswith(b"\xff\xd8\xff") or header.startswith(b"\x89PNG\r\n\x1a\n")
            or header.startswith(b"RIFF") and header[8:12] == b"WEBP"
            or header.startswith(b"BM") or header.startswith((b"II*\x00", b"MM\x00*"))
        )
        if not valid:
            raise ValueError("محتوى الملف لا يبدو صورة صالحة.")
        pending_id = uuid.uuid4().hex
        target = self.pending_case_image_dir / (pending_id + ext)
        temp = target.with_suffix(target.suffix + ".tmp")
        try:
            with open(src, "rb") as inp, open(temp, "wb") as out:
                shutil.copyfileobj(inp, out, length=1024 * 1024)
                out.flush()
                os.fsync(out.fileno())
            os.replace(str(temp), str(target))
        finally:
            try:
                if temp.exists():
                    temp.unlink()
            except OSError:
                pass
        return {
            "staged": True, "pendingId": pending_id, "filename": target.name,
            "size": size, "mimeType": self._image_mime_for_suffix(ext)
        }

    @staticmethod
    def _image_mime_for_suffix(ext: str) -> str:
        return {
            ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
            ".webp": "image/webp", ".bmp": "image/bmp",
            ".tif": "image/tiff", ".tiff": "image/tiff",
        }.get(str(ext).lower(), "application/octet-stream")

    def _pending_path(self, pending_id: Any) -> Path:
        safe_id = self._pending_id(pending_id)
        folder = self.pending_case_image_dir.resolve()
        matches = list(folder.glob(safe_id + ".*"))
        for candidate in matches:
            resolved = candidate.resolve()
            if resolved.parent == folder and resolved.is_file() and resolved.suffix.lower() in _ALLOWED_IMAGE_EXTENSIONS:
                return resolved
        raise FileNotFoundError("الصورة المؤقتة غير موجودة؛ أعد مسحها أو إضافتها.")

    def stage_import_case_images(self) -> dict:
        """Stage selected images without touching the configured final case-image folder."""
        import webview
        selected = self._dialog_path(
            webview.OPEN_DIALOG,
            directory=str(Path.home() / "Pictures"),
            allow_multiple=True,
            file_types=("Images (*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.tif;*.tiff)", "All files (*.*)"),
        )
        if not selected:
            return {"staged": False, "cancelled": True, "items": []}
        paths = list(selected) if isinstance(selected, (list, tuple)) else [selected]
        items = []
        try:
            for path in paths[:100]:
                items.append(self._stage_case_image_path(str(path)))
        except Exception:
            self.discard_pending_case_images([item["pendingId"] for item in items])
            raise
        return {"staged": bool(items), "items": items}

    def get_case_scanner_sources(self) -> dict:
        """Enumerate WIA scanners and their advertised feeder/duplex capabilities."""
        com_initialized = False
        try:
            import pythoncom
            import win32com.client
            pythoncom.CoInitialize()
            com_initialized = True
            manager = win32com.client.Dispatch("WIA.DeviceManager")
            infos = manager.DeviceInfos
            sources = []
            for index in range(1, int(infos.Count) + 1):
                info = infos.Item(index)
                if int(getattr(info, "Type", 1)) != 1:  # WIA_DEVICE_TYPE_SCANNER
                    continue
                properties = info.Properties
                def read_property(name, default=""):
                    try:
                        return properties.Item(name).Value
                    except Exception:
                        return default
                capabilities = 0
                try:
                    device = info.Connect()
                    capabilities = int(device.Properties.Item(3086).Value)
                except Exception:
                    pass
                sources.append({
                    "id": str(getattr(info, "DeviceID", "") or ""),
                    "name": str(read_property("Name", "جهاز سكانر")),
                    "supportsADF": bool(capabilities & 1),
                    "supportsDuplex": bool(capabilities & 4),
                })
            return {"available": True, "sources": sources}
        except Exception as exc:
            log.info("WIA scanner discovery unavailable: %s", exc)
            return {"available": False, "sources": [], "message": "تعذر اكتشاف أجهزة السكانر عبر WIA."}
        finally:
            if com_initialized:
                try:
                    pythoncom.CoUninitialize()
                except Exception:
                    pass

    def stage_scan_case_image(self, scanner_id: str = "", options: dict | None = None) -> dict:
        """Acquire one or many pages through WIA into private staging."""
        options = options if isinstance(options, dict) else {}
        temp_paths: list[Path] = []
        staged_items: list[dict] = []
        com_initialized = False
        try:
            import pythoncom
            import win32com.client
            pythoncom.CoInitialize()
            com_initialized = True
            manager = win32com.client.Dispatch("WIA.DeviceManager")
            infos = manager.DeviceInfos
            info_match = None
            for index in range(1, int(infos.Count) + 1):
                info = infos.Item(index)
                if str(getattr(info, "DeviceID", "") or "") == str(scanner_id or ""):
                    info_match = info
                    break
            if info_match is None:
                raise RuntimeError("اختر جهاز سكانر متصلًا من القائمة.")
            device = info_match.Connect()
            capabilities = 0
            try:
                capabilities = int(device.Properties.Item(3086).Value)
            except Exception:
                pass
            use_adf = bool(options.get("adf")) and bool(capabilities & 1)
            use_duplex = bool(options.get("duplex")) and bool(capabilities & 4) and use_adf
            # WIA document handling flags: FEEDER=1, FLATBED=2, DUPLEX=4.
            handling = 1 if use_adf else (2 if capabilities & 2 else 1)
            if use_duplex:
                handling |= 4
            try:
                device.Properties.Item(3088).Value = handling
            except Exception:
                if use_adf or use_duplex:
                    log.info("Scanner driver did not accept requested feeder/duplex settings.")
            try:
                # WIA_IPS_PAGES=0 means all pages loaded in the feeder; flatbed remains one page.
                device.Properties.Item(3096).Value = 0 if use_adf else 1
            except Exception:
                pass
            items = device.Items
            if int(items.Count) < 1:
                raise RuntimeError("جهاز السكانر لا يعرض وحدة مسح متاحة.")
            item = items.Item(1)
            try:
                resolution = int(options.get("resolution") or 200)
                if resolution not in (100, 150, 200, 300, 400, 600):
                    resolution = 200
                item.Properties.Item(6147).Value = resolution
                item.Properties.Item(6148).Value = resolution
            except Exception:
                pass
            try:
                # WIA_IPS_CUR_INTENT: color=1, grayscale=2, text/black-white=4.
                pixel_intent = {"color": 1, "gray": 2, "bw": 4}.get(str(options.get("pixelType") or "color"), 1)
                item.Properties.Item(6146).Value = pixel_intent
            except Exception:
                pass
            # WIA JPEG format GUID; native driver handles the actual device format.
            limit = 100 if use_adf else 1
            for _ in range(limit):
                temp_path = self.pending_case_image_dir / (uuid.uuid4().hex + ".jpg")
                try:
                    image = item.Transfer("{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}")
                    image.SaveFile(str(temp_path))
                    staged_items.append(self._stage_case_image_path(str(temp_path)))
                    temp_paths.append(temp_path)
                except Exception:
                    try:
                        if temp_path.exists():
                            temp_path.unlink()
                    except OSError:
                        pass
                    if staged_items:
                        break  # End of the loaded ADF batch.
                    raise
                if not use_adf:
                    break
            if not staged_items:
                raise RuntimeError("لم يسترجع جهاز السكانر أي صفحة.")
            return {
                "staged": True, "items": staged_items,
                "scannerName": str(getattr(info_match.Properties.Item("Name"), "Value", "السكانر")),
                "batch": bool(use_adf), "duplex": bool(use_duplex),
            }
        except Exception as exc:
            # Preserve the familiar WIA common acquisition dialog when a driver
            # exposes scanning only through its own Windows UI.
            log.info("Direct WIA acquisition failed; trying common dialog: %s", exc)
            if staged_items:
                return {"staged": True, "items": staged_items, "batch": False, "scannerFallback": False}
            try:
                import pythoncom
                import win32com.client
                if not com_initialized:
                    pythoncom.CoInitialize()
                    com_initialized = True
                dialog = win32com.client.Dispatch("WIA.CommonDialog")
                image = dialog.ShowAcquireImage(
                    1, 0, 0, "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}", True, True, False
                )
                if image is None:
                    return {"staged": False, "cancelled": True}
                temp_path = self.pending_case_image_dir / (uuid.uuid4().hex + ".jpg")
                temp_paths.append(temp_path)
                image.SaveFile(str(temp_path))
                staged = self._stage_case_image_path(str(temp_path))
                return {"staged": True, "items": [staged], "scannerFallback": True}
            except Exception as fallback_error:
                log.exception("WIA scan failed")
                raise RuntimeError("تعذر تشغيل السكانر. تأكد من تعريف WIA الخاص بالجهاز.") from fallback_error
        finally:
            for temp_path in temp_paths:
                try:
                    if temp_path.exists():
                        temp_path.unlink()
                except OSError:
                    pass
            if com_initialized:
                try:
                    pythoncom.CoUninitialize()
                except Exception:
                    pass

    def read_pending_case_image(self, pending_id: str) -> dict:
        path = self._pending_path(pending_id)
        size = path.stat().st_size
        if size <= 0 or size > MAX_CASE_IMAGE_BYTES:
            raise ValueError("حجم الصورة المؤقتة غير صالح.")
        return {
            "pendingId": str(pending_id), "filename": path.name,
            "mimeType": self._image_mime_for_suffix(path.suffix),
            "contentBase64": base64.b64encode(path.read_bytes()).decode("ascii"),
            "size": size,
        }

    @staticmethod
    def _jpeg_dimensions(data: bytes) -> tuple[int, int, int]:
        if not data.startswith(b"\xff\xd8"):
            raise ValueError("صيغة PDF المجمعة تتطلب صور JPEG.")
        offset = 2
        while offset + 4 < len(data):
            if data[offset] != 0xFF:
                offset += 1
                continue
            while offset < len(data) and data[offset] == 0xFF:
                offset += 1
            if offset >= len(data):
                break
            marker = data[offset]
            offset += 1
            if marker in (0xD8, 0xD9) or 0xD0 <= marker <= 0xD7 or marker == 0x01:
                continue
            if offset + 2 > len(data):
                break
            length = int.from_bytes(data[offset:offset + 2], "big")
            if length < 2 or offset + length > len(data):
                break
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                if length < 8:
                    break
                height = int.from_bytes(data[offset + 3:offset + 5], "big")
                width = int.from_bytes(data[offset + 5:offset + 7], "big")
                components = data[offset + 7]
                if width <= 0 or height <= 0:
                    break
                return width, height, components
            offset += length
        raise ValueError("تعذر قراءة أبعاد صورة JPEG لإنشاء PDF.")

    @classmethod
    def _build_case_pdf(cls, jpeg_paths: list[Path]) -> bytes:
        """Build a multi-page A4 PDF using the JPEG streams without external packages."""
        if not jpeg_paths:
            raise ValueError("لا توجد صفحات لإضافتها إلى ملف PDF.")
        aggregate_size = sum(path.stat().st_size for path in jpeg_paths)
        if aggregate_size > MAX_CASE_PDF_BYTES:
            raise ValueError("حجم المستند أكبر من الحد الآمن لملف PDF متعدد الصفحات (250 ميجابايت).")
        objects: list[bytes] = []
        page_refs = []
        # Fixed objects: Catalog and Pages. Page triples follow.
        objects.extend([b"", b""])
        for index, path in enumerate(jpeg_paths):
            image_data = path.read_bytes()
            width, height, components = cls._jpeg_dimensions(image_data)
            color_space = b"/DeviceGray" if components == 1 else (b"/DeviceCMYK" if components == 4 else b"/DeviceRGB")
            image_obj_id = len(objects) + 1
            page_obj_id = image_obj_id + 1
            content_obj_id = image_obj_id + 2
            objects.append(
                b"<< /Type /XObject /Subtype /Image /Width " + str(width).encode()
                + b" /Height " + str(height).encode()
                + b" /ColorSpace " + color_space + b" /BitsPerComponent 8 /Filter /DCTDecode /Length "
                + str(len(image_data)).encode() + b" >>\nstream\n" + image_data + b"\nendstream"
            )
            page_w, page_h = 595.28, 841.89
            scale = min(page_w / width, page_h / height)
            draw_w, draw_h = width * scale, height * scale
            x, y = (page_w - draw_w) / 2, (page_h - draw_h) / 2
            content = (
                f"q {draw_w:.4f} 0 0 {draw_h:.4f} {x:.4f} {y:.4f} cm /Im0 Do Q".encode("ascii")
            )
            objects.append(
                b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] "
                b"/Resources << /XObject << /Im0 " + str(image_obj_id).encode() + b" 0 R >> >> "
                b"/Contents " + str(content_obj_id).encode() + b" 0 R >>"
            )
            objects.append(
                b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream"
            )
            page_refs.append(f"{page_obj_id} 0 R".encode())
        kids = b" ".join(page_refs)
        objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
        objects[1] = b"<< /Type /Pages /Count " + str(len(page_refs)).encode() + b" /Kids [" + kids + b"] >>"
        output = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = [0]
        for number, obj in enumerate(objects, start=1):
            offsets.append(len(output))
            output.extend(str(number).encode() + b" 0 obj\n" + obj + b"\nendobj\n")
        xref_offset = len(output)
        output.extend(b"xref\n0 " + str(len(offsets)).encode() + b"\n")
        output.extend(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            output.extend(f"{off:010d} 00000 n \n".encode("ascii"))
        output.extend(
            b"trailer\n<< /Size " + str(len(offsets)).encode()
            + b" /Root 1 0 R >>\nstartxref\n" + str(xref_offset).encode() + b"\n%%EOF"
        )
        return bytes(output)

    def _convert_pending_to_jpeg(self, source: Path) -> Path:
        if source.suffix.lower() in (".jpg", ".jpeg"):
            return source
        # WIA's built-in Convert filter keeps the Windows 7-compatible native stack.
        pythoncom = None
        com_initialized = False
        try:
            import pythoncom as _pythoncom
            import win32com.client
            pythoncom = _pythoncom
            pythoncom.CoInitialize()
            com_initialized = True
            image = win32com.client.Dispatch("WIA.ImageFile")
            image.LoadFile(str(source))
            process = win32com.client.Dispatch("WIA.ImageProcess")
            filter_id = process.FilterInfos.Item("Convert").FilterID
            process.Filters.Add(filter_id)
            process.Filters.Item(1).Properties.Item("FormatID").Value = "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}"
            converted = process.Apply(image)
            target = self.pending_case_image_dir / (uuid.uuid4().hex + ".jpg")
            converted.SaveFile(str(target))
            return target
        except Exception as exc:
            raise ValueError("لا يمكن تحويل هذه الصورة إلى JPEG لإنشاء PDF. جرّب صورة JPG أو امسحها مباشرة من السكانر.") from exc
        finally:
            if com_initialized:
                try:
                    pythoncom.CoUninitialize()
                except Exception:
                    pass

    def finalize_pending_case_images(
        self, pending_ids: list, person_name: str, case_number: str, output_format: str = "image"
    ) -> dict:
        """Commit staged pages into the already-selected case image directory."""
        if not isinstance(pending_ids, list) or not pending_ids or len(pending_ids) > 100:
            raise ValueError("قائمة صفحات القضية غير صالحة.")
        format_key = str(output_format or "image").strip().lower()
        if format_key not in ("image", "pdf"):
            raise ValueError("صيغة حفظ المسح الضوئي غير معروفة.")
        sources = [self._pending_path(item) for item in pending_ids]
        case_dir = self._active_case_image_dir()  # Preserve the existing user-selected destination.
        safe_person = _safe_image_stem(person_name, "شخص")
        safe_case = _safe_image_stem(case_number, "قضية")
        created = []
        converted_paths: list[Path] = []
        committed = False
        try:
            if format_key == "pdf":
                jpeg_paths = []
                for source in sources:
                    converted = self._convert_pending_to_jpeg(source)
                    jpeg_paths.append(converted)
                    if converted != source:
                        converted_paths.append(converted)
                pdf_data = self._build_case_pdf(jpeg_paths)
                filename = f"{safe_person}_{safe_case}_{uuid.uuid4().hex[:10]}.pdf"
                target = case_dir / filename
                temp = target.with_suffix(".pdf.tmp")
                try:
                    with open(temp, "wb") as stream:
                        stream.write(pdf_data)
                        stream.flush()
                        os.fsync(stream.fileno())
                    os.replace(str(temp), str(target))
                finally:
                    try:
                        if temp.exists():
                            temp.unlink()
                    except OSError:
                        pass
                created.append(filename)
                committed = True
                return {"stored": True, "format": "pdf", "files": created, "folderPath": str(case_dir), "bytes": len(pdf_data)}
            for source in sources:
                filename = f"{safe_person}_{safe_case}_{uuid.uuid4().hex[:10]}{source.suffix.lower()}"
                target = case_dir / filename
                temp = target.with_suffix(target.suffix + ".tmp")
                try:
                    with open(source, "rb") as inp, open(temp, "wb") as out:
                        shutil.copyfileobj(inp, out, length=1024 * 1024)
                        out.flush()
                        os.fsync(out.fileno())
                    os.replace(str(temp), str(target))
                finally:
                    try:
                        if temp.exists():
                            temp.unlink()
                    except OSError:
                        pass
                created.append(filename)
            committed = True
            return {"stored": True, "format": "image", "files": created, "folderPath": str(case_dir)}
        except Exception:
            for filename in created:
                try:
                    (case_dir / filename).unlink()
                except OSError:
                    pass
            raise
        finally:
            # Converted temporary JPEGs are only PDF assembly intermediates.
            # Always remove them, while preserving the original staged pages on failure.
            for converted in converted_paths:
                try:
                    if converted.exists():
                        converted.unlink()
                except OSError:
                    pass
            # Keep staged copies after failure so the user can retry; delete only after commit.
            if committed:
                for source in sources:
                    try:
                        source.unlink()
                    except OSError:
                        pass

    def discard_pending_case_images(self, pending_ids: list) -> dict:
        removed = 0
        if not isinstance(pending_ids, list):
            pending_ids = [pending_ids] if pending_ids else []
        for pending_id in pending_ids[:100]:
            try:
                self._pending_path(pending_id).unlink()
                removed += 1
            except FileNotFoundError:
                continue
        return {"discarded": removed}

    def rollback_case_images(self, filenames: list, folder_path: str = "") -> dict:
        """Remove only newly generated unique files from a trusted case-image folder."""
        if not isinstance(filenames, list) or len(filenames) > 100:
            raise ValueError("قائمة الملفات المراد التراجع عنها غير صالحة.")
        allowed = {self._active_case_image_dir().resolve(), self.default_case_dir.resolve()}
        preferences = self._read_desktop_preferences()
        for path in preferences.get("caseImageDirectories") or []:
            try:
                allowed.add(Path(str(path)).expanduser().resolve())
            except OSError:
                pass
        target_dir = Path(str(folder_path or self._active_case_image_dir())).expanduser().resolve()
        if target_dir not in allowed:
            raise PermissionError("لا يمكن التراجع عن ملف خارج مجلد صور القضايا المحدد.")
        removed = 0
        for filename in filenames:
            safe = _safe_basename(filename, "")
            if not safe or safe != str(filename):
                continue
            target = (target_dir / safe).resolve()
            if target.parent == target_dir and target.is_file():
                try:
                    target.unlink()
                    removed += 1
                except OSError:
                    pass
        return {"removed": removed}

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
            save_name = f"scan-{uuid.uuid4().hex}.bmp"
            temp_path = self._active_case_image_dir() / (".scan-" + save_name)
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

    def read_case_image(self, filename: str, folder_path: str | None = None) -> dict:
        safe = _safe_basename(filename, "")
        if not safe or safe != str(filename) or (Path(safe).suffix.lower() not in _ALLOWED_IMAGE_EXTENSIONS and Path(safe).suffix.lower() != ".pdf"):
            raise ValueError("اسم صورة القضية غير صالح.")
        allowed_dirs = {self._active_case_image_dir().resolve(), self.default_case_dir.resolve()}
        preferences = self._read_desktop_preferences()
        for trusted in preferences.get("caseImageDirectories") or []:
            try: allowed_dirs.add(Path(str(trusted)).expanduser().resolve())
            except OSError: pass
        if folder_path:
            requested = Path(str(folder_path)).expanduser().resolve()
            selected = preferences.get("caseImageDirectory")
            if selected and requested == Path(selected).expanduser().resolve():
                allowed_dirs.add(requested)
        path = None
        for folder in allowed_dirs:
            candidate = (folder / safe).resolve()
            if candidate.parent == folder and candidate.is_file():
                path = candidate
                break
        if path is None:
            raise FileNotFoundError("صورة المحضر غير موجودة في مجلد صور القضايا المحفوظ.")
        maximum_size = MAX_CASE_PDF_BYTES if path.suffix.lower() == ".pdf" else MAX_CASE_IMAGE_BYTES
        if path.stat().st_size > maximum_size:
            raise ValueError("حجم المستند يتجاوز الحد الآمن للمعاينة.")
        mime = "application/pdf" if path.suffix.lower() == ".pdf" else self._image_mime_for_suffix(path.suffix)
        return {"filename": safe, "mimeType": mime, "folderPath": str(path.parent), "contentBase64": base64.b64encode(path.read_bytes()).decode("ascii")}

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
        return {"root": str(self.data_dir), "caseImages": str(self._active_case_image_dir())}
