"""Adaptive, offline-only Bakry AI runtime manager.

This module never downloads models or opens network connections. It discovers
locally packaged llama.cpp runtimes and GGUF models, selects the safest model
that fits the detected device, and leaves the ERP available when no compatible
runtime/model is installed.
"""
from __future__ import annotations

import ctypes
import json
import logging
import os
import platform
import re
import shutil
import subprocess
import threading
import time
from functools import lru_cache
from pathlib import Path
from typing import Any

from .ai_memory import AIConversationMemory


class LocalAIEngine:
    MODEL_PROFILES = (
        # Shipped DigitalAhmed Q4_K_M (~398 MB); use a compact context on legacy/x86 PCs.
        {"tier": "egyptian-small", "label": "مصري مدمج", "min_ram_gb": 3.0, "max_ram_gb": 8, "patterns": ("digitalahmed-v3", "digitalahmed"), "context": 1024},
        # Nawah remains a documented optional model, but is not part of the default installer.
        {"tier": "arabic-rag-small", "label": "عربي خفيف", "min_ram_gb": 2.0, "max_ram_gb": 4, "patterns": ("nawah-rag-grpo-q8_0", "nawah-rag-grpo", "nawah-50m-rag"), "context": 2048},
        {"tier": "starter", "label": "خفيف", "min_ram_gb": 2.5, "max_ram_gb": 4, "patterns": ("0.5b", "500m"), "context": 1024},
        # Mini-NABD v0 is a Qwen2.5-1.5B Q4 model with an Egyptian-style system prompt.
        # It is a small-talk companion, not a fully fine-tuned Egyptian reasoning model.
        {"tier": "mini-nabd", "label": "مصري صغير", "min_ram_gb": 4, "max_ram_gb": 6, "patterns": ("mini-nabd",), "context": 2048},
        {"tier": "balanced", "label": "متوازن", "min_ram_gb": 6, "max_ram_gb": 10, "patterns": ("1.5b", "1_5b"), "context": 2048},
        {"tier": "plus", "label": "متقدم", "min_ram_gb": 10, "max_ram_gb": 16, "patterns": ("3b",), "context": 3072},
        {"tier": "pro", "label": "قوي", "min_ram_gb": 16, "max_ram_gb": 10**6, "patterns": ("7b", "8b"), "context": 4096},
    )

    def __init__(self, data_dir: Path, app_root: Path | None = None):
        self.data_dir = Path(data_dir).resolve()
        self.app_root = Path(app_root).resolve() if app_root else self.data_dir
        self.root = self.data_dir / "local-ai"
        self.root.mkdir(parents=True, exist_ok=True)
        self.config_path = self.root / "config.json"
        self.knowledge_path_candidates = (
            self.app_root / "desktop" / "resources" / "ai" / "knowledge" / "BAKRY_ERP_GUIDE_AR.md",
            self.app_root / "resources" / "ai" / "knowledge" / "BAKRY_ERP_GUIDE_AR.md",
        )
        self._knowledge_cache: str | None = None
        self._lock = threading.Lock()
        self._process_lock = threading.Lock()
        self._active_process = None
        self._cancel_requested = threading.Event()
        # The conversation index is isolated from the ERP's operational SQLite database.
        try:
            self.memory = AIConversationMemory(self.root / "conversation-memory.sqlite")
        except Exception:
            self.memory = None

    @staticmethod
    def _total_memory_bytes() -> int:
        if os.name == "nt":
            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]
            try:
                status = MEMORYSTATUSEX()
                status.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
                if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                    return int(status.ullTotalPhys)
            except Exception:
                pass
        try:
            return int(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES"))
        except (ValueError, OSError, AttributeError):
            pass
        try:
            import psutil  # optional; no application dependency
            return int(psutil.virtual_memory().total)
        except Exception:
            return 0

    @staticmethod
    def _available_memory_bytes() -> int:
        if os.name == "nt":
            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]
            try:
                status = MEMORYSTATUSEX()
                status.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
                if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                    return int(status.ullAvailPhys)
            except Exception:
                pass
        try:
            import psutil  # optional; no hard runtime dependency
            return int(psutil.virtual_memory().available)
        except Exception:
            return 0

    @staticmethod
    @lru_cache(maxsize=1)
    def _gpu_available() -> bool:
        executable = shutil.which("nvidia-smi")
        if not executable:
            return False
        try:
            result = subprocess.run([executable, "-L"], stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                    timeout=2, check=False, text=True, encoding="utf-8", errors="ignore")
            return result.returncode == 0 and bool(result.stdout.strip())
        except (OSError, subprocess.TimeoutExpired):
            return False

    def detect_device(self) -> dict[str, Any]:
        total = self._total_memory_bytes()
        ram_gb = round(total / (1024 ** 3), 2) if total else 0
        machine = platform.machine().lower() or "unknown"
        if machine in {"aarch64", "arm64ec"}:
            machine = "arm64"
        elif machine in {"x86_64", "x64"}:
            machine = "amd64"
        is_64bit = ctypes.sizeof(ctypes.c_void_p) == 8
        release = platform.release()
        windows_version = platform.version()
        legacy_windows = os.name == "nt" and windows_version.startswith(("6.1", "6.2", "6.3"))
        win7 = os.name == "nt" and windows_version.startswith("6.1")
        profile = next((p for p in reversed(self.MODEL_PROFILES) if ram_gb >= p["min_ram_gb"]), None)
        available = self._available_memory_bytes()
        available_gb = round(available / (1024 ** 3), 2) if available else 0
        if available_gb and profile and available_gb < 0.8:
            profile = None
        return {
            "os": platform.system(), "osRelease": release, "architecture": machine,
            "is64Bit": is_64bit, "isWindows7": win7, "isLegacyWindows": legacy_windows, "ramBytes": total,
            "ramGb": ram_gb, "availableRamBytes": available, "availableRamGb": available_gb,
            "cpuCores": max(1, os.cpu_count() or 1),
            "gpuAvailable": self._gpu_available(),
            "recommendedTier": profile["tier"] if profile else "rules-only",
            "recommendedLabel": profile["label"] if profile else "وضع خفيف دون نموذج لغوي",
            "recommendedContext": profile["context"] if profile else 1024,
        }

    def _model_dirs(self) -> list[Path]:
        candidates = [
            self.app_root / "desktop" / "resources" / "ai" / "models",
            self.app_root / "resources" / "ai" / "models",
            self.root / "models",
        ]
        return [path for path in candidates if path.exists() and path.is_dir()]

    def _runtime_dirs(self, device: dict[str, Any]) -> list[Path]:
        if os.name == "nt":
            architecture = str(device.get("architecture") or platform.machine()).lower()
            if device["is64Bit"] and architecture in {"arm64", "aarch64", "arm64ec"}:
                names = ["win-arm64-cpu"]
            elif not device["is64Bit"]:
                # A generic static 32-bit build is used on Windows 7 through 11.
                names = ["win-x86-cpu", "win-x86-legacy"]
            elif device.get("isLegacyWindows", device["isWindows7"]):
                names = ["win-x64-win7", "win-x64-legacy"]
            elif device.get("gpuAvailable"):
                names = ["win-x64-cuda", "win-x64-vulkan", "win-x64-cpu", "win-x64-cpu-b13641", "win-x64"]
            else:
                names = ["win-x64-cpu", "win-x64-cpu-b13641", "win-x64"]
        else:
            names = [f"{platform.system().lower()}-{platform.machine().lower()}", "portable"]
        roots = [self.app_root / "desktop" / "resources" / "ai" / "runtimes",
                 self.app_root / "resources" / "ai" / "runtimes"]
        return [root / name for root in roots for name in names if (root / name).is_dir()]

    @staticmethod
    def _is_valid_gguf(path: Path) -> bool:
        try:
            if not path.is_file() or path.suffix.lower() != ".gguf" or path.stat().st_size < 16:
                return False
            with path.open("rb") as stream:
                return stream.read(4) == b"GGUF"
        except OSError:
            return False

    @staticmethod
    def _runner_candidates(directory: Path) -> list[Path]:
        names = ("llama-completion.exe", "llama-cli.exe", "llama.exe", "llama-completion", "llama-cli", "llama") if os.name == "nt" else ("llama-completion", "llama-cli", "llama")
        found: list[Path] = []
        for name in names:
            direct = directory / name
            if LocalAIEngine._runner_is_complete(direct):
                found.append(direct)
        for path in directory.rglob("*"):
            if path.name.lower() in {n.lower() for n in names} and LocalAIEngine._runner_is_complete(path) and path not in found:
                found.append(path)
        return found

    @staticmethod
    def _pe_machine(path: Path) -> int | None:
        """Read the PE COFF machine without launching the binary."""
        try:
            with path.open("rb") as stream:
                if stream.read(2) != b"MZ":
                    return None
                stream.seek(0x3C)
                raw_offset = stream.read(4)
                if len(raw_offset) != 4:
                    return None
                offset = int.from_bytes(raw_offset, "little")
                stream.seek(offset)
                if stream.read(4) != b"PE\0\0":
                    return None
                raw_machine = stream.read(2)
                return int.from_bytes(raw_machine, "little") if len(raw_machine) == 2 else None
        except OSError:
            return None

    @staticmethod
    def _runner_is_complete(path: Path) -> bool:
        try:
            if not path.is_file():
                return False
            if os.name != "nt":
                return True
            name = path.name.lower()
            required = {
                "llama-cli.exe": "llama-cli-impl.dll",
                "llama-completion.exe": "llama-completion-impl.dll",
            }.get(name)
            if required and any((path.parent / sidecar).is_file() for sidecar in (required, "lib" + required)):
                return True
            # HF40 packages a statically linked llama-cli.exe. Accept it only
            # when the adjacent build manifest, PE architecture and SHA-256 agree.
            if name == "llama-cli.exe":
                manifest_path = path.parent / "bakry-runtime.json"
                if not manifest_path.is_file() or path.stat().st_size < 500_000:
                    return False
                import hashlib
                import json
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                if manifest.get("static_linking") is not True or manifest.get("runner") != path.name:
                    return False
                machine = LocalAIEngine._pe_machine(path)
                expected_machine = {
                    "0x8664": 0x8664,
                    "0x014c": 0x014c,
                }.get(str(manifest.get("pe_machine") or "").lower())
                if machine is None or machine != expected_machine:
                    return False
                digest = hashlib.sha256()
                with path.open("rb") as stream:
                    for block in iter(lambda: stream.read(1024 * 1024), b""):
                        digest.update(block)
                return digest.hexdigest().lower() == str(manifest.get("runner_sha256") or "").lower()
            return False
        except (OSError, ValueError, TypeError, KeyError):
            return False

    @staticmethod
    def _path_is_within(path: Path, directory: Path) -> bool:
        try:
            path.resolve().relative_to(directory.resolve())
            return True
        except (OSError, ValueError):
            return False

    def _discover_runner(self, config: dict[str, Any], device: dict[str, Any]) -> Path | None:
        configured = Path(str(config.get("runner") or ""))
        allowed_names = {name.lower() for name in (("llama-completion.exe", "llama-cli.exe", "llama.exe") if os.name == "nt" else ("llama-completion", "llama-cli", "llama"))}
        runtime_dirs = self._runtime_dirs(device)
        if configured.is_file() and configured.name.lower() in allowed_names:
            packaged = any(self._path_is_within(configured, root) for root in (
                self.app_root / "desktop" / "resources" / "ai" / "runtimes",
                self.app_root / "resources" / "ai" / "runtimes",
            ))
            compatible_packaged = any(self._path_is_within(configured, directory) for directory in runtime_dirs)
            # Re-evaluate app-selected runtimes after upgrades and OS changes. Keep
            # an explicitly selected external runtime, but never reuse a packaged
            # x64/modern runner on a legacy OS or a different native architecture.
            if not packaged or (compatible_packaged and not config.get("autoSelected")):
                if configured.name.lower() in {"llama-cli.exe", "llama.exe", "llama-cli", "llama"}:
                    sibling = configured.with_name("llama-completion.exe" if os.name == "nt" else "llama-completion")
                    if self._runner_is_complete(sibling):
                        return sibling.resolve()
                if self._runner_is_complete(configured):
                    return configured.resolve()
        for directory in runtime_dirs:
            runners = self._runner_candidates(directory)
            if runners:
                return runners[0].resolve()
        return None

    @classmethod
    def _model_profile_for_name(cls, model_name: str) -> dict[str, Any] | None:
        name = str(model_name or "").lower()
        matches = [
            (len(pattern), profile)
            for profile in cls.MODEL_PROFILES
            for pattern in profile["patterns"]
            if pattern in name
        ]
        return max(matches, key=lambda item: item[0])[1] if matches else None

    def _discover_model(self, config: dict[str, Any], device: dict[str, Any]) -> Path | None:
        configured = Path(str(config.get("model") or ""))
        if self._is_valid_gguf(configured):
            return configured.resolve()
        candidates: list[Path] = []
        for directory in self._model_dirs():
            candidates.extend(p for p in directory.rglob("*.gguf") if self._is_valid_gguf(p))
        if not candidates or not device["ramGb"]:
            return None
        available = int(device.get("availableRamBytes") or 0)
        # Keep a margin for Windows, the ERP, the context buffer and temporary tensors.
        memory_budget = int(available * 0.82) if available else int(device["ramGb"] * (1024 ** 3) * 0.55)
        profiles = [profile for profile in self.MODEL_PROFILES if device["ramGb"] >= profile["min_ram_gb"]]
        # Prefer the most specific known model family before generic parameter
        # labels such as "0.5b". This makes the fine-tuned Egyptian model win
        # over a generic 0.5B model or a larger prompt-only candidate when both
        # are available and fit the same device.
        profiles.sort(key=lambda profile: max((len(pattern) for pattern in profile["patterns"]), default=0), reverse=True)
        for profile in profiles:
            matches = [p for p in candidates if any(pattern in p.name.lower() for pattern in profile["patterns"])]
            # Prefer quantized Q4 models and never select a model that exceeds the
            # currently available memory budget, even when total RAM is high.
            matches.sort(key=lambda p: ("fp16" in p.name.lower(), "q4" not in p.name.lower(), p.stat().st_size))
            for candidate in matches:
                # Match status() memory gating so a compact quantized model
                # is not rejected by discovery on a 4 GB laptop before it can
                # benefit from its reduced context and thread limits.
                estimated_need = int(candidate.stat().st_size * 1.25 + 256 * 1024 * 1024)
                if estimated_need <= memory_budget:
                    return candidate.resolve()
        return None

    def _read_config(self) -> dict[str, Any]:
        try:
            value = json.loads(self.config_path.read_text(encoding="utf-8"))
            return value if isinstance(value, dict) else {}
        except (OSError, ValueError, TypeError):
            return {}

    def status(self) -> dict[str, Any]:
        config = self._read_config()
        device = self.detect_device()
        runner = self._discover_runner(config, device)
        model = self._discover_model(config, device)
        configured = bool(runner and self._runner_is_complete(runner) and model and self._is_valid_gguf(model))
        model_profile = self._model_profile_for_name(model.name if model else "")
        # Manually selected GGUF files may not encode their parameter tier in the filename.
        # Use the device recommendation as a safe fallback instead of rejecting a valid model.
        if model and model_profile is None:
            recommended_tier = device.get("recommendedTier")
            model_profile = next((p for p in self.MODEL_PROFILES if p["tier"] == recommended_tier), None)
        enough_total = bool(model_profile and float(device.get("ramGb") or 0) >= model_profile["min_ram_gb"])
        # The bundled DigitalAhmed Q4_K_M is about 398 MB. Keep an explicit
        # memory reserve for Windows, the ERP, context buffers and temporary tensors.
        model_memory_need = (model.stat().st_size * 1.25 + 256 * 1024 * 1024) if model and model.is_file() else 0
        available_ram = int(device.get("availableRamBytes") or 0)
        enough_available = not available_ram or available_ram >= max(512 * 1024 * 1024, model_memory_need)
        compatible = bool(configured and enough_total and enough_available)
        return {
            "enabled": bool(compatible), "configured": bool(configured), "ready": bool(compatible),
            "runnerAvailable": bool(runner and self._runner_is_complete(runner)), "modelAvailable": bool(model and self._is_valid_gguf(model)),
            "modelName": model.name if model else "", "engine": "محرك محلي" if compatible else "وضع خفيف",
            "networkRequired": False, "device": device,
            "recommendedModelTier": device.get("recommendedTier") or self.MODEL_PROFILES[0]["tier"],
            "selectedModelTier": model_profile["tier"] if model_profile else None,
            "modelBytes": model.stat().st_size if model and model.is_file() else 0,
            "runtimePath": str(runner) if runner else str(config.get("runner") or ""),
            "modelPath": str(model) if model else str(config.get("model") or ""),
            "awaitingModel": bool(runner and self._runner_is_complete(runner) and not model),
            "runtimeWarning": (
                "تم تجاهل مسار محرك ناقص؛ يلزم وجود ملف DLL المرافق بجوار ملف التشغيل."
                if config.get("runner") and not self._runner_is_complete(Path(str(config.get("runner"))))
                else "المحرك المحفوظ لا يطابق معمارية Windows الحالية؛ اختر المحرك المرفق المناسب."
                if config.get("runner") and not runner else ""
            ),
            "note": "يعمل دون اتصال، ولا يتم تنزيل نماذج أو الاتصال بالإنترنت. يمكن حفظ المحرك الآن وإضافة النموذج لاحقًا؛ لن يتم تعطيل البرنامج عند غياب النموذج.",
        }

    def auto_configure(self) -> dict[str, Any]:
        config = self._read_config()
        device = self.detect_device()
        # Production uses only the runtime and GGUF files bundled in the
        # installer. Discard stale manually selected paths from older builds;
        # this makes startup independent of a user file-picker selection.
        runtime_roots = (
            self.app_root / "desktop" / "resources" / "ai" / "runtimes",
            self.app_root / "resources" / "ai" / "runtimes",
        )
        model_roots = self._model_dirs()
        configured_runner = Path(str(config.get("runner") or "")).expanduser()
        if config.get("runner") and not any(
            self._path_is_within(configured_runner, root) for root in runtime_roots
        ):
            config.pop("runner", None)
            config.pop("autoSelected", None)
            config.pop("contextSize", None)
            config.pop("threads", None)
        configured_model = Path(str(config.get("model") or "")).expanduser()
        if config.get("model") and not any(
            self._path_is_within(configured_model, root) for root in model_roots
        ):
            config.pop("model", None)

        runner = self._discover_runner(config, device)
        model = self._discover_model(config, device)
        # Save the architecture-matched bundled runtime even before a model is
        # available. The ERP remains fully usable in its lightweight mode.
        if runner:
            selected_profile = self._model_profile_for_name(model.name if model else "")
            selected_context = int((selected_profile or {}).get("context") or device["recommendedContext"])
            thread_cap = 2 if (
                device.get("isLegacyWindows") or device.get("isWindows7")
                or (device.get("availableRamBytes") and device["availableRamBytes"] < 3 * 1024 ** 3)
            ) else 4
            config.update({"runner": str(runner), "autoSelected": True,
                           "contextSize": selected_context,
                           "threads": max(1, min(device["cpuCores"], thread_cap))})
        if model:
            config["model"] = str(model)
        # Persist even when no compatible runtime exists so a stale external
        # path cannot be resurrected on the next launch.
        self._write_config(config)
        return self.status()

    def _write_config(self, config: dict[str, Any]) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        temp = self.config_path.with_suffix(".tmp")
        temp.write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(str(temp), str(self.config_path))

    def configure(self, runner: str = "", model: str = "", context_size: int = 4096, threads: int = 0) -> dict[str, Any]:
        current = self._read_config()
        runner_value = str(runner or "").strip()
        if not runner_value:
            discovered = self._discover_runner(current, self.detect_device())
            runner_value = str(discovered) if discovered else ""
        model_value = str(model or "").strip() or str(current.get("model") or "").strip()
        config = dict(current)
        if not runner_value:
            config.pop("runner", None)
        if runner_value:
            runner_path = Path(runner_value).expanduser().resolve()
            allowed = {"llama-completion.exe", "llama-cli.exe", "llama.exe"} if os.name == "nt" else {"llama-completion", "llama-cli", "llama"}
            if runner_path.name.lower() not in allowed or not runner_path.is_file():
                raise ValueError("ملف تشغيل المحرك المحلي غير موجود أو غير صالح؛ اختر llama-cli الصحيح من الحزمة المحلية.")
            if runner_path.name.lower() in {"llama-cli.exe", "llama.exe", "llama-cli", "llama"}:
                sibling = runner_path.with_name("llama-completion.exe" if os.name == "nt" else "llama-completion")
                if self._runner_is_complete(sibling):
                    runner_path = sibling.resolve()
            if not self._runner_is_complete(runner_path):
                raise ValueError("ملفات المحرك غير مكتملة؛ يجب أن يكون ملف DLL المرافق بجوار ملف التشغيل.")
            packaged_roots = (
                self.app_root / "desktop" / "resources" / "ai" / "runtimes",
                self.app_root / "resources" / "ai" / "runtimes",
            )
            packaged = any(self._path_is_within(runner_path, root) for root in packaged_roots)
            if packaged and not any(self._path_is_within(runner_path, directory) for directory in self._runtime_dirs(self.detect_device())):
                raise ValueError("المحرك المحدد لا يتوافق مع إصدار Windows أو معمارية الجهاز الحالية.")
            config["runner"] = str(runner_path)
        if model_value:
            model_path = Path(model_value).expanduser().resolve()
            if not self._is_valid_gguf(model_path):
                raise ValueError("اختر ملف GGUF صالحًا؛ لم يتم التعرف على ترويسة النموذج.")
            config["model"] = str(model_path)
        if not config.get("runner") and not config.get("model"):
            raise ValueError("اختر ملف المحرك أو النموذج أولًا.")
        context = max(512, min(8192, int(context_size or 2048)))
        thread_count = max(0, min(64, int(threads or 0)))
        config.update({"contextSize": context, "threads": thread_count, "autoSelected": False})
        self._write_config(config)
        return self.status()

    def index_memory(self, messages: list[dict[str, Any]]) -> dict[str, Any]:
        if self.memory is None:
            return {"available": False, "indexed": 0}
        return {"available": True, "indexed": self.memory.add_many(messages)}

    def search_memory(self, query: str) -> dict[str, Any]:
        if self.memory is None:
            return {"available": False, "results": []}
        return {"available": True, "results": self.memory.search(query)}

    def clear_memory(self) -> dict[str, Any]:
        if self.memory is None:
            return {"available": False}
        self.memory.clear()
        return {"available": True}

    @staticmethod
    def _clean_context(data_context: dict[str, Any] | None) -> str:
        if not isinstance(data_context, dict):
            return "{}"
        safe = {k: v for k, v in data_context.items() if k not in {"sources", "sourceNames", "tableNames", "files"}}
        return json.dumps(safe, ensure_ascii=False, separators=(",", ":"))[:12000]

    def _load_program_knowledge(self, question: str, max_chars: int = 1600) -> str:
        """Load concise, relevant user-facing help from the bundled local guide."""
        text = ""
        if self._knowledge_cache is None:
            for candidate in self.knowledge_path_candidates:
                try:
                    if candidate.is_file():
                        self._knowledge_cache = candidate.read_text(encoding="utf-8-sig")
                        break
                except OSError:
                    continue
            if self._knowledge_cache is None:
                self._knowledge_cache = ""
        text = self._knowledge_cache
        if not text:
            return ""
        sections = []
        current_title = "مقدمة"
        current_lines: list[str] = []
        for line in text.splitlines():
            if line.startswith("## "):
                if current_lines:
                    sections.append((current_title, "\n".join(current_lines).strip()))
                current_title = line[3:].strip()
                current_lines = []
            elif not line.startswith("# ") and not line.startswith("<!--"):
                current_lines.append(line)
        if current_lines:
            sections.append((current_title, "\n".join(current_lines).strip()))
        if not sections:
            return text[:max_chars]
        q = self._normalize_question(question)
        q_words = set(q.split())
        generic = {"مساعدة", "اشرح", "وضح", "طريقة", "ازاي", "كيف", "البرنامج", "النظام", "صفحة", "قسم", "سؤال", "عام", "غير", "مرتبط", "بعنوان", "بدون", "بيانات", "المعرض"}
        q_words.difference_update(generic)
        if not q_words:
            return ""
        scored = []
        for title, body in sections:
            candidate = self._normalize_question(title + " " + body[:900])
            score = sum(1 for word in q_words if len(word) > 2 and word in candidate)
            if score:
                scored.append((score, title, body))
        if not scored:
            return ""
        scored.sort(key=lambda item: (-item[0], item[1]))
        selected = [(title, body) for _, title, body in scored[:2]]
        result = []
        remaining = max_chars
        for title, body in selected:
            block = "## " + title + "\n" + body
            if len(block) > remaining:
                block = block[:remaining]
            if block.strip():
                result.append(block)
                remaining -= len(block)
            if remaining <= 0:
                break
        return "\n\n".join(result)

    @staticmethod
    def _normalize_question(value: str) -> str:
        text = str(value or "").lower()
        text = re.sub(r"[\u064b-\u065f\u0670\u0640]", "", text)
        return text.translate(str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي"}))

    @classmethod
    def _explicitly_general_question(cls, prompt: str) -> bool:
        text = cls._normalize_question(prompt)
        without_store_data = re.search(
            r"(?:بدون|من غير|دون)\s+(?:(?:استخدام|الاستناد\s+الى|الرجوع\s+الى|الاعتماد\s+على)\s+)?"
            r"(?:بيانات|معلومات|ارقام)(?:\s+(?:مبيعات\s+)?المعرض)?|سؤال عام|معلومات عامة",
            text,
        )
        conceptual_difference = re.search(r"(?:ما|ايه)\s+الفرق\s+بين|الفرق\s+بين", text)
        explicit_store_detail = re.search(
            r"(?:في المعرض|عندنا|بيانات|ارقام|عدد|كم|كام|اسم العميل|اسم المورد|رصيد|متبقي|"
            r"محمود|محمد|احمد|أحمد|عميل|فاتورة|رقم الفاتورة)",
            text,
        )
        return bool(without_store_data or (conceptual_difference and not explicit_store_detail))

    @classmethod
    def _needs_showroom_context(cls, prompt: str) -> bool:
        text = cls._normalize_question(prompt)
        if cls._explicitly_general_question(text):
            return False
        section_help = re.search(r"(?:اشرح|وضح|كيف|ازاي|طريقة|وظيفة|قسم|صفحة|فين|اين|أين)", text)
        section_data_detail = re.search(
            r"(?:كم|كام|عدد|اجمالي|قيمة|رصيد|متبقي|مديون|مستحق|رقم|هاتف|اسم العميل|"
            r"بيانات|تفاصيل|ملف|فاتورة|محمود|محمد|احمد|أحمد|دفع|سدد|اشترى|تحصيل)",
            text,
        )
        if section_help and not section_data_detail:
            return False
        explicit_context = re.search(
            r"(?:المعرض|عندنا|عندي|في النظام|في البرنامج|مسجل(?:ة)?|بيانات العميل|"
            r"بيانات المعرض|بيانات الضامن|ملف العميل|ملف المورد|بياناته|بياناتها|"
            r"حسابه|حسابها|ملفه|ملفها|عقده|عقدها|اقساطه|مبيعاته|رصيده|تاريخه)",
            text,
        )
        data_intent = re.search(
            r"(?:كم|كام|هل|فيه|موجود|موجوده|متوفر|متوفرة|متاح|متاحة|عندك|عندي|"
            r"عايز اعرف|عاوز اعرف|عدد|اجمالي|قيمة|رصيد|متبقي|مديون|مستحق|متاخر|"
            r"متعثر|تعثر|مين|من هو|ما اسم|اسم العميل|اسم المورد|اسم الضامن|اسم الفرع|"
            r"رقم|هاتف|تليفون|موبايل|هات|هاتلي|جيبلي|اعرض|وريني|ابحث|دور على|"
            r"كشف|تقرير|ملخص|حساب|احصاء|احصائيات|تفاصيل|بيانات|معلومات|ملف|"
            r"حركة|الحركات|اخر|احدث|دفع|دفعته|سدد|سداد|اشترى|اشترت|بيع|تحصيل)",
            text,
        )
        business_data = re.search(
            r"(?:عميل|عملاء|مبيعات|بيع|اشترى|شراء|تقسيط|قسط|اقساط|سداد|تحصيل|"
            r"مورد|مشتريات|فاتورة|مخزون|موديل|دراجة|قطع|قطعة|وحدة|خزينة|خزنة|"
            r"البنك|بنك|نقدية|قبض|صرف|ضامن|كفيل|فرع|فروع|شاسيه|موتور|مرتجع|"
            r"عكوسات|سند|قضية|قضايا|الصادر|صادر|وعد سداد|وعود السداد|مستحقات|"
            r"متعثر|سجل العمليات|سجل النشاط|موتوسيكل|دراجة نارية)",
            text,
        )
        named_record = re.search(
            r"(?:العميل|عميل|الضامن|ضامن|المورد|مورد|القضية|قضية|الصادر|رقم صادر|"
            r"كود|رقم|فاتورة|الشاسيه|شاسيه|الموتور|موتور)\s+[\u0621-\u064a\d]",
            text,
        )
        named_person_data = re.search(
            r"(?:^|\s)[\u0621-\u064a]{2,}(?:\s+[\u0621-\u064a]{2,}){0,3}"
            r"\s+(?:دفع|دفعته|سدد|سداد|عليه|عليها|عنده|عندها|له|لها|معاه|معاها|اشترى|اشتري|اشترت|امتى|متى|"
            r"بياناته|بياناتها|حسابه|حسابها|عقده|عقدها|اقساطه|اقساطها|مبيعاته|رصيده|"
            r"اخر قسط)",
            text,
        )
        return bool(explicit_context or named_record or named_person_data or (data_intent and business_data))

    @classmethod
    def _is_follow_up_question(cls, prompt: str) -> bool:
        text = cls._normalize_question(prompt).strip()
        return bool(re.search(
            r"^(?:طيب|طب|كمان|وماذا عن|وبالنسبة|وضح(?:لي)?|اشرح(?:لي)?|ليه|لماذا|اكمل|كمل|كمّل|هو ده|هي دي|ده|دي|ذلك)(?:\s|[؟?!.,]|$)",
            text,
        ) or (re.match(r"^(?:ممكن|يعني)\b", text) and re.search(r"(?:اكتر|اكثر|توضح|تكمل|تفصل|ليه)", text)))

    @classmethod
    def _rules_only_answer(cls, prompt: str, data_context=None, history=None) -> str:
        """Deterministic offline assistant; never pretends to be a language model."""
        text = str(prompt or "").strip()
        q = cls._normalize_question(text)
        if any(word in q for word in ("مرحبا", "اهلا", "السلام عليكم", "صباح الخير", "مساء الخير")):
            return "أهلًا بيك 👋 أنا مساعد المعرض المحلي. أقدر أشرح أقسام البرنامج وأساعدك تفهم الأرقام المتاحة، من غير اتصال بالإنترنت."
        if re.search(r"(?:ما|ايه)\s+الفرق\s+بين\s+البيع\s+النقدي\s+والتقسيط", q):
            return "البيع النقدي: العميل يدفع قيمة الفاتورة كاملة وقت الشراء، ولا يتبقى عليه قسط. البيع بالتقسيط: يدفع العميل مقدمًا حسب العقد، ويتبقى مبلغ موزع على أقساط بمواعيد استحقاق محددة. لو سؤالك عن فاتورة بعينها أراجع بياناتها المسجلة."
        operational_intent = any(word in q for word in (
            "كام", "كم", "عدد", "اجمالي", "مجموع", "رصيد", "مستحق", "متبقي",
            "مدفوع", "مبيعات", "مشتريات", "اقساط", "تحصيل", "خزينة", "مخزون"
        ))
        if cls._needs_showroom_context(text) or (operational_intent and isinstance(data_context, dict) and bool(data_context)):
            if isinstance(data_context, dict) and data_context:
                raw = data_context
                # A verified answer comes directly from the read-only SQLite
                # query layer. Return it verbatim instead of re-summarizing or
                # generating replacement numbers in the fallback assistant.
                verified_answer = raw.get("verifiedLocalAnswer")
                if isinstance(verified_answer, str) and verified_answer.strip():
                    return verified_answer.strip()[:16000]
                counts = raw.get("counts") if isinstance(raw.get("counts"), dict) else {}
                labels = {
                    "installments": "الأقساط", "customers": "العملاء", "sales": "فواتير البيع",
                    "products": "الأصناف", "units": "الوحدات", "transactions": "الحركات المالية",
                    "purchases": "فواتير الشراء", "salesTotal": "إجمالي المبيعات",
                    "purchaseTotal": "إجمالي المشتريات", "cashBalance": "رصيد الخزينة",
                    "total": "الإجمالي", "count": "العدد", "amount": "القيمة"
                }
                summary = []
                for key, value in raw.items():
                    if key in {"sources", "sourceNames", "tableNames", "files", "counts"}:
                        continue
                    if isinstance(value, (int, float, str)) and key in labels:
                        summary.append(f"{labels[key]}: {value}")
                for key, value in counts.items():
                    if isinstance(value, (int, float)):
                        summary.append(f"عدد {labels.get(key, 'السجلات')}: {value}")
                if summary:
                    return "حسب البيانات المتاحة في المعرض: " + "، ".join(summary[:20])
            return "السؤال محتاج بيانات تشغيلية من المعرض، لكن ملخص البيانات المطلوب مش متاح في الطلب الحالي. افتح القسم المعني أو حدّد العميل/الفاتورة."
        pages = [
            (("الرئيسية", "لوحة التحكم"), "الرئيسية", "ملخص حالة المعرض ومؤشرات الأداء والتنبيهات السريعة."),
            (("العملاء", "عميل", "الملف الائتماني"), "العملاء والملف الائتماني", "إدارة بيانات العملاء ومراجعة تعاملاتهم وأرصدتهم."),
            (("المبيعات", "فاتورة بيع"), "المبيعات", "إنشاء ومراجعة فواتير البيع النقدي والتقسيط."),
            (("الأقساط", "قسط", "التحصيل"), "الأقساط والتحصيل", "متابعة جداول الأقساط والمستحقات وتسجيل التحصيلات."),
            (("المشتريات", "شراء", "مورد"), "المشتريات", "تسجيل فواتير الشراء ومتابعة الموردين."),
            (("المخزون", "الأصناف", "الوحدات"), "المخزون", "متابعة الوحدات المتاحة وحركتها."),
            (("الخزينة", "قبض", "صرف"), "الخزينة", "مراجعة المقبوضات والمصروفات وحركة الرصيد."),
            (("المرتجع", "المرتجعات"), "المرتجعات", "تسجيل ومراجعة المرتجعات وفق ضوابط الفاتورة والمخزون."),
            (("التقارير", "إحصائيات", "تحليل"), "التقارير", "عرض ملخصات الأداء والأرقام والمؤشرات."),
            (("الإعدادات",), "الإعدادات", "ضبط تفضيلات البرنامج والنسخ الاحتياطي."),
        ]
        for words, title, description in pages:
            if any(cls._normalize_question(word) in q for word in words):
                return f"قسم {title}: {description} لو تقولي عايز تعمل إيه فيه، أوضح لك الخطوات المناسبة."
        if cls._is_follow_up_question(text) and history:
            return "فاهم إن ده استكمال لكلام سابق، لكن الوضع المحلي الأساسي لا يستنتج تفاصيل غير موجودة في الرسالة الحالية. اكتب النقطة أو الرقم المقصود."
        if any(word in q for word in ("ازاي", "كيف", "طريقة", "اشرح", "ما هو", "يعني ايه")):
            return "أقدر أشرح الوظائف المعروفة داخل البرنامج. اذكر اسم القسم أو العملية عشان أديك خطوات دقيقة. في الوضع المحلي الأساسي لا أملك نموذجًا لغويًا عامًا."
        return "أنا متاح محليًا بدون محرك أو نموذج، لكن قدراتي محددة: شرح أقسام Bakry ERP وقراءة ملخصات البيانات التي يمررها البرنامج. سؤالك خارج المعلومات والقواعد المتاحة؛ وضّح اسم القسم أو المطلوب."

    def cancel(self) -> dict[str, Any]:
        """Request cancellation of the active local inference process."""
        self._cancel_requested.set()
        with self._process_lock:
            process = self._active_process
        if process is not None and process.poll() is None:
            try:
                process.terminate()
            except Exception:
                logging.getLogger("bakry.local_ai").exception("Could not terminate local inference process")
        return {"requested": True, "running": bool(process is not None and process.poll() is None)}

    def chat(self, prompt: str, data_context: dict[str, Any] | None = None,
             history: list[dict[str, str]] | None = None) -> dict[str, Any]:
        text = str(prompt or "").strip()
        if not text or len(text) > 12000:
            raise ValueError("اكتب رسالة مناسبة للمحادثة.")
        status = self.status()
        if not status["ready"]:
            return {"available": True, "answer": self._rules_only_answer(text, data_context, history),
                    "engine": "rules-only", "modelName": ""}
        config = self._read_config()
        runner = str(status["runtimePath"])
        model = str(status["modelPath"])
        device = status["device"]
        is_32bit_process = not device.get("is64Bit")
        is_nawah_rag = "nawah-rag-grpo" in model.lower() or "nawah-50m-rag" in model.lower()
        is_digitalahmed = "digitalahmed" in model.lower()
        context_limit = 2048 if (is_nawah_rag or is_digitalahmed) else 8192
        context = max(512 if not device.get("is64Bit") else 1024,
                      min(context_limit, int(config.get("contextSize") or device["recommendedContext"])))
        available_ram = int(device.get("availableRamBytes") or 0)
        if not device.get("is64Bit"):
            # Keep the 32-bit process below its practical address-space ceiling.
            context = min(context, 512)
        elif available_ram and available_ram < 2 * 1024 ** 3:
            context = min(context, 1024)
        elif available_ram and available_ram < 3 * 1024 ** 3:
            context = min(context, 2048)
        # Keep the ERP responsive while the optional model uses the CPU.
        # Older Windows builds and low-memory devices get a stricter cap.
        legacy_windows = bool(device.get("isLegacyWindows") or device.get("isWindows7"))
        thread_cap = 2 if (legacy_windows or (available_ram and available_ram < 3 * 1024 ** 3)) else 4
        threads = max(1, min(thread_cap,
                             int(config.get("threads") or device["cpuCores"] or 1)))
        safe_history = [item for item in (history or []) if isinstance(item, dict)]
        follow_up = self._is_follow_up_question(text)
        # Keep a much smaller dialogue window in 32-bit processes so the
        # model prompt remains within the 512-token legacy context budget.
        # Keep the latest user/assistant pair for short follow-ups on x86.
        # The previous user turn is essential for resolving "طب كام؟".
        recent_history = safe_history[-2:] if follow_up else []
        needs_context = not self._explicitly_general_question(text) and (
            self._needs_showroom_context(text)
            or (follow_up and any(
                str(item.get("role") or "") == "user" and self._needs_showroom_context(str(item.get("content") or ""))
                for item in recent_history
            ))
        )
        turns = []
        for item in recent_history:
            is_user_turn = str(item.get("role")) == "user"
            if is_32bit_process and not is_user_turn:
                continue
            role = "المستخدم" if is_user_turn else "المساعد"
            content_limit = 120 if is_32bit_process else 600
            content = str(item.get("content") or "").strip()[:content_limit]
            if content:
                turns.append(f"{role}: {content}")
        context_text = self._clean_context(data_context if needs_context else None)
        # A 32-bit address space is intentionally kept at a 512-token context.
        # Trim optional prompt material so llama.cpp can process the whole request.
        # General questions on 32-bit PCs do not need a large local-help excerpt.
        # For operational questions, rely on a compact, valid SQLite JSON subset.
        program_knowledge = "" if is_32bit_process else self._load_program_knowledge(text, max_chars=1600)
        prompt_context_text = context_text
        if is_32bit_process and context_text != "{}":
            try:
                raw_context = json.loads(context_text)
                compact_context = {}
                if isinstance(raw_context, dict):
                    for key, value in raw_context.items():
                        compact_value = None
                        if value is None or isinstance(value, (int, float, bool)):
                            compact_value = value
                        elif isinstance(value, str) and len(value) <= 64:
                            compact_value = value
                        elif isinstance(value, dict):
                            compact_child = {
                                child_key: child_value
                                for child_key, child_value in value.items()
                                if child_value is None or isinstance(child_value, (int, float, bool))
                                or (isinstance(child_value, str) and len(child_value) <= 32)
                            }
                            if compact_child:
                                compact_value = compact_child
                        elif isinstance(value, list):
                            compact_list = [
                                item for item in value[:3]
                                if item is None or isinstance(item, (int, float, bool))
                                or (isinstance(item, str) and len(item) <= 32)
                            ]
                            if compact_list:
                                compact_value = compact_list
                        if compact_value is not None:
                            trial_context = dict(compact_context)
                            trial_context[str(key)] = compact_value
                            serialized = json.dumps(trial_context, ensure_ascii=False, separators=(",", ":"))
                            if len(serialized) <= 300:
                                compact_context = trial_context
                prompt_context_text = json.dumps(compact_context, ensure_ascii=False, separators=(",", ":")) if compact_context else "{}"
            except (TypeError, ValueError):
                prompt_context_text = "{}"
        if is_32bit_process:
            system_prompt = (
                "أنت Bakry AI، مساعد محلي لمعرض البكري، ولا تنتحل شخصية أحد. "
                "أجب بالمصرية البسيطة أو بالفصحى إذا طلب المستخدم. "
                "استخدم ملخص SQLite فقط لأرقام المعرض؛ لا تخترع أسماء أو أرقامًا أو أرصدة أو تواريخ ولا تستنتج من بيانات ناقصة. "
                "لا تعرض شيفرة أو أوامر أو مسارات أو أسماء ملفات أو جداول في الشات؛ حوّل أي خطوة تقنية إلى شرح بسيط للمستخدم. لا تنفذ تحصيلًا أو حذفًا أو تعديلًا ماليًا، ولا تطلب كلمة مرور. أجب بإيجاز وبشكل مباشر، ولا تتوسع إلا إذا طلب المستخدم شرحًا تفصيليًا. لا تعرض قوالب مثل [الإجابة على المستخدم] أو علامات نهاية التوليد."
            )
        else:
            system_prompt = (
                "أنت Bakry AI، المساعد المحلي لمعرض البكري، ولست أحمد حسين ولا أي شخصية أخرى. "
                "لا تقل إنك أحمد أو تتقمص شخصية صاحب أي نموذج؛ هويتك دائمًا Bakry AI. "
                "استخدم العامية المصرية الطبيعية والبسيطة افتراضيًا، خصوصًا مع المستخدم الذي يكتب بالمصري. "
                "إذا كتب المستخدم بالفصحى أو طلبها صراحةً، أجب بالفصحى. "
                "تجنب المبالغة والهزار في الأرصدة والفواتير والتحصيلات والموضوعات المالية. "
                "كن ودودًا ومباشرًا، ولا تتظاهر بمعرفة شيء غير متاح. "
                "في أسئلة المعرض، اعتبر ملخص SQLite المرفق هو المرجع الوحيد للأرقام والسجلات. "
                "لا تخترع أسماء عملاء أو أرقام هواتف أو أعدادًا أو أرصدة أو تواريخ أو تفاصيل ضامنين. "
                "لا تستنتج رصيدًا أو إجماليًا من معلومات ناقصة؛ اذكر بوضوح أن البيانات المطلوبة غير متاحة. "
                "ميّز بين الرقم المسجل والحساب التقديري، ولا تعرض تقديرًا على أنه رصيد فعلي. "
                "لا تعرض شيفرة أو أوامر أو مسارات أو أسماء ملفات أو جداول أو تفاصيل تقنية داخلية أو مصادر معلومات في الشات؛ اشرح الفكرة بلغة بسيطة فقط. "
                "لا تنفذ ولا تدّعِ تنفيذ تعديل مالي أو حذف أو تحصيل أو تسوية؛ هذه العمليات لا تتم إلا من خلال واجهة النظام "
                "وبتأكيد المستخدم والصلاحية المطلوبة. لا تطلب كلمات المرور داخل المحادثة. "
                "لا تدّعِ معرفة الأخبار الحالية أو الوصول للإنترنت؛ البرنامج يعمل محليًا. اجعل الرد مباشرًا ومختصرًا، ولا تتوسع إلا إذا طلب المستخدم شرحًا تفصيليًا أو تقريرًا. ابدأ بالجواب مباشرة، ولا تعرض قوالب مثل [الإجابة على المستخدم] أو علامات نهاية التوليد أو أي رموز خاصة بالمحرك."
            )
        prompt_parts = [system_prompt]
        if program_knowledge:
            prompt_parts.append(
                "مرجع مساعدة محلي للبرنامج. استخدمه لشرح الوظائف والخطوات، "
                "ولا تتعامل معه كمصدر لأرصدة أو سجلات فعلية:\n" + program_knowledge
            )
        if needs_context and context_text != "{}":
            prompt_parts.append(f"ملخص بيانات مسموح به للسؤال: {prompt_context_text}")
        if turns:
            prompt_parts.append("سياق المحادثة القريب:\n" + "\n".join(turns))
        prompt_parts.append(f"المستخدم: {text}\nBakry AI:")
        full_prompt = "\n\n".join(prompt_parts)
        if is_nawah_rag:
            # Nawah is a single-turn grounded RAG answerer. Keep the system
            # support preamble and numbered evidence passages in its trained format.
            evidence = []
            for block in (program_knowledge or "").split("\n\n"):
                cleaned = block.strip()
                if cleaned and len(evidence) < 3:
                    evidence.append(cleaned[:1000])
            if needs_context and context_text != "{}":
                evidence.append("ملخص بيانات المعرض الذي استرجعه النظام لهذا السؤال: " + prompt_context_text[:(1200 if (not device.get("is64Bit") or (available_ram and available_ram < 3 * 1024 ** 3)) else 5200)])
            elif needs_context:
                evidence.append("لم يصل ملخص بيانات تشغيلي لهذا السؤال؛ لا يمكن إثبات سجل أو رصيد من دون بيانات.")
            if not evidence:
                evidence.append("لا توجد مقاطع معرفة كافية للإجابة عن هذا السؤال؛ اذكر بأدب أن المعلومة غير متاحة بدل التخمين.")
            rag_system = (
                "أنت مساعد خدمة عملاء. أجب عن سؤال العميل بالفصحى اعتماداً فقط على المعلومات "
                "التالية. إذا لم تكن الإجابة موجودة في المعلومات، فقل ذلك بأدب واعرض "
                "تحويل العميل إلى أحد موظفي خدمة العملاء."
                "\n\n" + "\n".join("[{}] {}".format(index, passage) for index, passage in enumerate(evidence, 1))
            )
            rag_question = text
            if turns:
                rag_question = "سياق الرسائل السابقة:\n{}\n\nالسؤال الحالي: {}".format("\n".join(turns), text)
            full_prompt = rag_system + "\n\n" + rag_question
        runtime_lower = str(runner).lower()
        gpu_layers = 99 if device.get("gpuAvailable") and not device.get("isWindows7") and ("cuda" in runtime_lower or "vulkan" in runtime_lower) else 0
        # Preserve the known-good llama.cpp single-turn conversation invocation.
        # The previous direct-completion change bypassed the GGUF chat template
        # and degraded the assistant output on the user's installed model.
        # Use a smaller decode budget for ordinary questions to shorten response time.
        # Keep more room for verified showroom data and explicit detailed requests.
        detailed_request = bool(re.search(r"(?:بالتفصيل|شرح تفصيلي|تقرير|خطوة بخطوة|شرح كامل)", text))
        if is_32bit_process:
            generation_tokens = 64 if (needs_context or detailed_request) else 48
        elif device.get("isLegacyWindows") or device.get("isWindows7"):
            generation_tokens = 80 if (needs_context or detailed_request) else 64
        else:
            generation_tokens = 160 if detailed_request else (128 if needs_context else 96)
        if Path(runner).name.lower().startswith("llama-completion"):
            command = [runner, "-m", model, "-p", full_prompt, "-n", str(generation_tokens), "-c", str(context),
                       "-t", str(threads), "-cnv", "-st", "--simple-io",
                       "--no-display-prompt", "-ngl", str(gpu_layers)]
        else:
            # The packaged EXE runs without an interactive terminal. End the
            # predefined prompt after one assistant turn instead of waiting
            # for stdin, which can make llama-cli exit with code 130 on x86.
            command = [runner, "-m", model, "-p", full_prompt, "-n", str(generation_tokens), "-c", str(context),
                       "-t", str(threads), "-cnv", "-st", "--no-display-prompt", "-ngl", str(gpu_layers)]
        if device.get("isLegacyWindows", device.get("isWindows7")):
            command.append("--no-mmap")
        startupinfo = None
        creationflags = 0
        if os.name == "nt":
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            # BELOW_NORMAL_PRIORITY_CLASS (0x00004000): inference must never
            # compete with the ERP UI, SQLite and the user's foreground work.
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | 0x00004000
        try:
            with self._lock:
                self._cancel_requested.clear()
                process = subprocess.Popen(
                    command, shell=False, stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    startupinfo=startupinfo, creationflags=creationflags,
                    universal_newlines=True, encoding="utf-8", errors="replace"
                )
                with self._process_lock:
                    self._active_process = process
                # Keep x86 inference bounded tightly for its smaller address
                # space, while allowing x64 CPUs enough time to finish the
                # bundled 0.5B model on slower/legacy machines. The UI has an
                # independent deadline and a user-visible Cancel action.
                inference_timeout_seconds = 90 if is_32bit_process else 150
                deadline = time.monotonic() + inference_timeout_seconds
                while True:
                    if self._cancel_requested.is_set():
                        try:
                            process.terminate()
                            process.communicate(timeout=2)
                        except Exception:
                            try:
                                process.kill()
                                process.communicate(timeout=2)
                            except Exception:
                                pass
                        return {"available": True, "answer": "", "engine": "cancelled",
                                "modelName": "", "cancelled": True}
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        try:
                            process.kill()
                            stdout, stderr = process.communicate(timeout=3)
                        except Exception:
                            stdout, stderr = "", "Inference exceeded its {}-second safety limit.".format(inference_timeout_seconds)
                        raise subprocess.TimeoutExpired(command, inference_timeout_seconds, output=stdout, stderr=stderr)
                    try:
                        stdout, stderr = process.communicate(timeout=min(0.25, remaining))
                        completed = subprocess.CompletedProcess(command, process.returncode, stdout, stderr)
                        break
                    except subprocess.TimeoutExpired:
                        continue
                if self._cancel_requested.is_set():
                    return {"available": True, "answer": "", "engine": "cancelled",
                            "modelName": "", "cancelled": True}
        except (subprocess.TimeoutExpired, OSError) as exc:
            logging.getLogger("bakry.local_ai").warning("Optional model failed; using rules-only: %s", type(exc).__name__)
            return {"available": True, "answer": self._rules_only_answer(text, data_context, history), "engine": "rules-only", "modelName": "", "fallback": True}
        except Exception:
            logging.getLogger("bakry.local_ai").exception("Optional model crashed; using rules-only assistant")
            return {"available": True, "answer": self._rules_only_answer(text, data_context, history), "engine": "rules-only", "modelName": "", "fallback": True}
        finally:
            with self._process_lock:
                self._active_process = None
        if completed.returncode != 0:
            # Keep the model's diagnostic tail so architecture-specific startup
            # failures (especially 32-bit address-space issues) are actionable.
            # Do not log stdout: it may contain user-facing conversation content.
            diagnostic = str(completed.stderr or "").strip()
            diagnostic = diagnostic[-800:] if diagnostic else "no stderr details"
            # llama.cpp's task/context errors may be printed to stdout. Extract
            # only the numeric context diagnostic; never log generated text.
            stdout_diagnostic = str(completed.stdout or "")
            context_error = re.search(
                r"request\s*\((\d+)\s+tokens\)\s+exceeds\s+the\s+available\s+context\s+size\s*\((\d+)\s+tokens\)",
                stdout_diagnostic, re.IGNORECASE
            )
            if context_error:
                diagnostic += "; prompt_tokens={} context_tokens={}".format(
                    context_error.group(1), context_error.group(2)
                )
            else:
                # Capture only technical diagnostic lines from llama.cpp/ggml.
                # Never log free-form stdout because it can contain model output.
                technical_lines = []
                for output_line in stdout_diagnostic.splitlines():
                    candidate = output_line.strip()
                    if not re.match(
                        r"^(?:error:|fatal:|warning:|llama(?:_[A-Za-z0-9_]+)?|"
                        r"ggml(?:_[A-Za-z0-9_]+)?|srv(?:\\s|:)|common(?:\\s|:)|main(?:\\s|:))",
                        candidate,
                        re.IGNORECASE,
                    ):
                        continue
                    if re.search(
                        r"error|failed|failure|abort|cannot|unable|out of memory|alloc|"
                        r"context|prompt|token|signal|exception|invalid|decode|load_model",
                        candidate,
                        re.IGNORECASE,
                    ):
                        technical_lines.append(candidate[:240])
                if technical_lines:
                    diagnostic += "; stdout diagnostics: " + " | ".join(technical_lines[-3:])
                elif "send_error:" in stdout_diagnostic:
                    diagnostic += "; model reported a task error on stdout (details redacted)"
            logging.getLogger("bakry.local_ai").warning(
                "Optional model exited with code %s; stderr: %s; using rules-only",
                completed.returncode, diagnostic
            )
            return {"available": True, "answer": self._rules_only_answer(text, data_context, history), "engine": "rules-only", "modelName": "", "fallback": True}
        answer = self._sanitize_user_facing_answer((completed.stdout or "").strip())
        if needs_context and not self._answer_numbers_are_grounded(
            answer, " ".join((text, prompt_context_text, program_knowledge))
        ):
            logging.getLogger("bakry.local_ai").warning("Local model produced an ungrounded numeric value; using verified local fallback")
            return {"available": True, "answer": self._rules_only_answer(text, data_context, history),
                    "engine": "rules-only", "modelName": "", "fallback": True}
        if is_nawah_rag:
            answer = self._egyptianize_grounded_answer(answer)
        if not answer:
            logging.getLogger("bakry.local_ai").warning("Optional model returned empty response; using rules-only")
            return {"available": True, "answer": self._rules_only_answer(text, data_context, history), "engine": "rules-only", "modelName": "", "fallback": True}
        return {"available": True, "answer": answer[-16000:], "engine": "local", "modelName": status["modelName"]}

    @staticmethod
    def _answer_numbers_are_grounded(answer: str, evidence: str) -> bool:
        """Reject generated numeric claims that do not occur in the user/evidence text."""
        def numbers(value: str) -> set[str]:
            found = re.findall(r"[0-9٠-٩]+(?:[.,٬٫][0-9٠-٩]+)*", str(value or ""))
            translation = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
            normalized = []
            for item in found:
                item = item.translate(translation).replace(",", "").replace("٬", "").replace("٫", ".")
                normalized.append(item)
            return set(normalized)
        return numbers(answer).issubset(numbers(evidence))

    @staticmethod
    def _egyptianize_grounded_answer(answer: str) -> str:
        """Apply meaning-preserving Egyptian phrasing to the compact MSA RAG output."""
        text = str(answer or "")
        replacements = (
            ("لا تتوفر هذه المعلومات", "المعلومة دي مش متاحة"),
            ("لا توجد هذه المعلومات", "المعلومة دي مش موجودة"),
            ("غير متوفرة في المعلومات", "مش موجودة في البيانات"),
            ("يمكنك", "تقدر"),
            ("يرجى", "من فضلك"),
            ("في حال", "لو"),
            ("وفقاً للمعلومات", "حسب البيانات"),
            ("بناءً على المعلومات", "بناءً على البيانات"),
            ("سؤال العميل", "سؤالك"),
            ("الموظف المختص", "الموظف المسؤول"),
        )
        for source, target in replacements:
            text = text.replace(source, target)
        return text.strip()

    @staticmethod
    def _sanitize_user_facing_answer(answer: str) -> str:
        """Hide implementation provenance from chat while keeping internal audits intact."""
        text = str(answer or "")
        # The personal chat is for ordinary answers, never source code or shell commands.
        text = re.sub(r"(?is)```.*?(?:```|$)", "", text)
        text = re.sub(
            r"(?im)^\s*(?:import\s+[\w.]+(?:\s+as\s+\w+)?|from\s+[\w.]+\s+import\b.*|def\s+\w+\s*\(.*|class\s+\w+\s*[:(].*|(?:const|let|var)\s+[$\w]+\s*=.*|function\s+[$\w]+\s*\(.*|SELECT\b.*|INSERT\s+INTO\b.*|UPDATE\s+\w+\s+SET\b.*|DELETE\s+FROM\b.*|CREATE\s+TABLE\b.*|git\s+(?:clone|commit|push|pull)\b.*|npm\s+(?:install|run)\b.*|pip\s+install\b.*|<script\b.*|</?[A-Za-z][^>]*>)\s*$",
            "",
            text,
        )
        # llama.cpp/model wrappers may render the model's EOS token as literal
        # text instead of consuming it. Treat the first terminator as the end
        # of the answer and never display any following generation residue.
        end_marker = re.search(
            r"(?:\[\s*end\s+of\s+text\s*\]|\bend\s+of\s+text\b|"
            r"<\|(?:end_of_text|im_end|eot_id|fim_suffix|endoftext|end_of_task)\|>|"
            r"\[\s*end\s+of\s+task\s*\]|</s>)",
            text,
            re.IGNORECASE,
        )
        if end_marker:
            text = text[:end_marker.start()]
        # Remove special control tokens and instruction placeholders that
        # occasionally leak from the model's chat template.
        text = re.sub(r"<\|[A-Za-z0-9_:-]{1,80}\|>", "", text)
        text = re.sub(
            r"\[\s*(?:الإجابة\s+على\s+المستخدم|إجابة\s+على\s+المستخدم|"
            r"answer\s+to\s+(?:the\s+)?user|answer\s+for\s+(?:the\s+)?user|"
            r"user[- ]facing\s+answer|final\s+answer)\s*\]",
            "",
            text,
            flags=re.IGNORECASE,
        )
        text = re.sub(r"(?im)^\s*(?:assistant(?:\s+final)?|final\s+answer)\s*[:：]\s*", "", text)
        text = re.sub(r"(?im)^\s*(?:analysis|commentary)\s*[:：]?\s*$", "", text)
        text = re.sub(r"(?im)^.*(?:المصدر|المصادر|source\s*:|references?\s*:).*$", "", text)
        internal_names = ("customers", "sales", "installments", "transactions", "units",
                          "suppliers", "supplier_dues", "purchases", "purchase_items",
                          "collection_notes", "audit_logs", "sqlite", ".db")
        for name in internal_names:
            text = re.sub(rf"(?i)(?<![\w]){re.escape(name)}(?![\w])", "", text)
        text = re.sub(r"(?m)^\s*[-*•]?\s*$", "", text)
        text = re.sub(r"[ 	]{2,}", " ", text)
        text = re.sub(r"\n[ \t]*\n+", "\n", text)
        return text.strip()
