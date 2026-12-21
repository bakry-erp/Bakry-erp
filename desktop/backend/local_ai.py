"""Optional, fully local Bakry AI runner. No downloads, network calls, or API keys.

The ERP remains usable when the optional llama.cpp executable or a GGUF model is
not installed. The configured runner is invoked as a local subprocess without a
shell; its executable and model must both be selected by the local administrator.
"""
from __future__ import annotations

import json
import os
import subprocess
import threading
from pathlib import Path
from typing import Any


class LocalAIEngine:
    def __init__(self, data_dir: Path):
        self.root = Path(data_dir) / "local-ai"
        self.root.mkdir(parents=True, exist_ok=True)
        self.config_path = self.root / "config.json"
        self._lock = threading.Lock()

    def _read_config(self) -> dict[str, Any]:
        try:
            value = json.loads(self.config_path.read_text(encoding="utf-8"))
            return value if isinstance(value, dict) else {}
        except (OSError, ValueError, TypeError):
            return {}

    def status(self) -> dict[str, Any]:
        config = self._read_config()
        runner = Path(str(config.get("runner") or ""))
        model = Path(str(config.get("model") or ""))
        configured = bool(runner.is_file() and model.is_file() and model.suffix.lower() == ".gguf")
        return {
            "enabled": bool(configured),
            "configured": configured,
            "runnerAvailable": runner.is_file(),
            "modelAvailable": model.is_file() and model.suffix.lower() == ".gguf",
            "modelName": model.name if configured else "",
            "engine": "llama.cpp (local subprocess)" if configured else "local-rules-fallback",
            "networkRequired": False,
            "note": "لا يتم تنزيل نماذج أو الاتصال بخدمات خارجية. يعمل البرنامج دون محرك النموذج عند عدم ضبطه.",
        }

    def configure(self, runner: str, model: str, context_size: int = 4096, threads: int = 0) -> dict[str, Any]:
        runner_path = Path(str(runner or "").strip()).expanduser().resolve()
        model_path = Path(str(model or "").strip()).expanduser().resolve()
        if not runner_path.is_file():
            raise ValueError("ملف تشغيل llama.cpp غير موجود في المسار المحدد.")
        if model_path.suffix.lower() != ".gguf" or not model_path.is_file():
            raise ValueError("اختر ملف نموذج محلي بامتداد GGUF موجود بالفعل.")
        context = max(1024, min(8192, int(context_size or 4096)))
        thread_count = max(0, min(64, int(threads or 0)))
        config = {"runner": str(runner_path), "model": str(model_path), "contextSize": context, "threads": thread_count}
        self.root.mkdir(parents=True, exist_ok=True)
        temp = self.config_path.with_suffix(".tmp")
        temp.write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(str(temp), str(self.config_path))
        return self.status()

    def chat(self, prompt: str, data_context: dict[str, Any] | None = None) -> dict[str, Any]:
        text = str(prompt or "").strip()
        if not text or len(text) > 12000:
            raise ValueError("نص المحادثة فارغ أو يتجاوز الحد المحلي المسموح.")
        status = self.status()
        if not status["configured"]:
            return {"available": False, "answer": "محرك النموذج المحلي غير مُعد بعد. يمكن استخدام التحليلات المحلية المدمجة، أو تحديد llama.cpp وملف GGUF من إعدادات Bakry AI.", "engine": status["engine"]}
        config = self._read_config()
        runner = str(config["runner"])
        model = str(config["model"])
        context = max(1024, min(8192, int(config.get("contextSize") or 4096)))
        threads = max(0, min(64, int(config.get("threads") or 0)))
        source_context = json.dumps(data_context or {}, ensure_ascii=False, separators=(",", ":"))[:24000]
        full_prompt = (
            "أنت مساعد معرض البكري المحلي. أجب بالعربية المصرية الواضحة. "
            "استخدم سياق البيانات المرفق فقط للأرقام والحقائق، واذكر مصادر البيانات. "
            "لا تخمن أرقامًا ولا تنفذ أو تقترح تنفيذ تعديل أو حذف مالي تلقائيًا. "
            "أي إجراء مالي يحتاج موافقة صريحة من المستخدم داخل نظام ERP.\n"
            f"سياق بيانات SQLite: {source_context}\nسؤال المستخدم: {text}\nالإجابة:"
        )
        command = [runner, "-m", model, "-p", full_prompt, "-n", "512", "-c", str(context), "--no-display-prompt"]
        if threads:
            command.extend(["-t", str(threads)])
        startupinfo = None
        creationflags = 0
        if os.name == "nt":
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            with self._lock:
                completed = subprocess.run(
                    command, shell=False, stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    timeout=120, check=False, startupinfo=startupinfo,
                    creationflags=creationflags,
                    universal_newlines=True, encoding="utf-8", errors="replace",
                )
        except subprocess.TimeoutExpired:
            raise RuntimeError("استغرق تشغيل النموذج المحلي وقتًا أطول من الحد الآمن. جرّب نموذجًا أصغر أو عدد طبقات أقل.")
        except OSError as exc:
            raise RuntimeError("تعذر تشغيل llama.cpp المحلي. تحقق من توافق ملف التشغيل مع إصدار Windows.") from exc
        if completed.returncode != 0:
            detail = (completed.stderr or completed.stdout or "").strip()[-700:]
            raise RuntimeError("فشل النموذج المحلي: " + (detail or f"exit {completed.returncode}"))
        answer = (completed.stdout or "").strip()
        if not answer:
            raise RuntimeError("لم يُرجع النموذج المحلي إجابة. تحقق من ملفات النموذج والذاكرة المتاحة.")
        return {"available": True, "answer": answer[-16000:], "engine": "llama.cpp local", "modelName": Path(model).name}
