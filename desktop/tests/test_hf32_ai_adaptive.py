from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from desktop.backend.ai_memory import AIConversationMemory
from desktop.backend.local_ai import LocalAIEngine


def test_device_selector_chooses_highest_fitting_tier(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    with patch.object(engine, "_total_memory_bytes", return_value=32 * 1024**3), \
         patch.object(engine, "_available_memory_bytes", return_value=24 * 1024**3), \
         patch.object(engine, "_gpu_available", return_value=True), \
         patch("desktop.backend.local_ai.platform.machine", return_value="AMD64"), \
         patch("desktop.backend.local_ai.platform.system", return_value="Windows"), \
         patch("desktop.backend.local_ai.platform.release", return_value="10"):
        device = engine.detect_device()
    assert device["recommendedTier"] == "pro"
    assert device["gpuAvailable"] is True
    assert device["is64Bit"] is True


def test_low_memory_device_falls_back_without_breaking_erp(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    with patch.object(engine, "_total_memory_bytes", return_value=2 * 1024**3), \
         patch.object(engine, "_available_memory_bytes", return_value=450 * 1024**2), \
         patch.object(engine, "_gpu_available", return_value=False):
        device = engine.detect_device()
    assert device["recommendedTier"] == "rules-only"
    status = engine.status()
    assert status["ready"] is False
    assert status["networkRequired"] is False


def test_model_selector_uses_available_memory_not_only_total_ram(tmp_path):
    app_root = tmp_path / "app"
    models = app_root / "desktop" / "resources" / "ai" / "models"
    models.mkdir(parents=True)
    for name, size in (("Qwen2.5-0.5B-Q4.gguf", 450_000_000),
                       ("Qwen2.5-1.5B-Q4.gguf", 1_200_000_000),
                       ("Qwen2.5-7B-Q4.gguf", 4_500_000_000)):
        model_path = models / name
        with model_path.open("wb") as handle:
            handle.truncate(size)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"ramGb": 32, "availableRamBytes": 2 * 1024**3, "availableRamGb": 2}
    with patch.object(engine, "_model_dirs", return_value=[models]):
        selected = engine._discover_model({}, device)
    assert selected is not None
    assert "0.5B" in selected.name


def test_memory_sidecar_indexes_and_searches_without_main_db_migration(tmp_path):
    path = tmp_path / "ai" / "conversation-memory.sqlite"
    memory = AIConversationMemory(path)
    inserted = memory.add_many([
        {"role": "user", "text": "عاوز أراجع الأقساط المتأخرة", "at": "2026-12-21T10:00:00"},
        {"role": "assistant", "text": "نراجعها مع بعض خطوة خطوة", "at": "2026-12-21T10:00:02"},
    ])
    assert inserted == 2
    results = memory.search("الأقساط المتأخرة")
    assert results
    assert any("الأقساط" in item["text"] for item in results)
    # Replacing the snapshot must not duplicate the same conversation.
    memory.add_many([{ "role": "user", "text": "عاوز أراجع الأقساط المتأخرة" }])
    assert len(memory.search("الأقساط")) == 1
    memory.clear()
    assert memory.search("الأقساط") == []
    assert path.exists()


def test_context_sanitization_never_exposes_provenance(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    safe = json.loads(engine._clean_context({
        "salesTotal": 1200,
        "sources": ["sales"],
        "tableNames": ["installments"],
        "files": ["customers.sqlite"],
        "counts": {"customers": 3},
    }))
    assert safe == {"salesTotal": 1200, "counts": {"customers": 3}}


def test_purchases_is_registered_as_core_sqlite_page_not_hf9_extra():
    root = Path(__file__).resolve().parents[2]
    bindings = (root / "js/data/sqlite-page-repository-bindings.js").read_text(encoding="utf-8")
    hf9 = (root / "js/modules/hf9-features.js").read_text(encoding="utf-8")
    assert "key: 'purchases'" in bindings
    assert "'purchase-items'" not in bindings
    pages_block = hf9[hf9.find("const pages = ["):hf9.find("for (const page of pages)")]
    assert "key:'purchases'" not in pages_block


def test_local_model_execution_uses_history_and_scrubs_internal_sources(tmp_path):
    import os
    import stat

    app_root = tmp_path / "app"
    models = app_root / "desktop" / "resources" / "ai" / "models"
    runtime = app_root / "desktop" / "resources" / "ai" / "runtimes" / "linux-x86_64"
    models.mkdir(parents=True)
    runtime.mkdir(parents=True)
    model = models / "qwen-0.5b-instruct-q4.gguf"
    model.write_bytes(b"test-model-placeholder")
    runner = runtime / "llama-cli"
    runner.write_text("#!/bin/sh\nprintf 'أهلًا بيك. راجعت الأرقام المتاحة.'\n", encoding="utf-8")
    runner.chmod(runner.stat().st_mode | stat.S_IXUSR)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"os":"Linux", "osRelease":"test", "architecture":"x86_64", "is64Bit":True,
              "isWindows7":False, "ramBytes":8*1024**3, "ramGb":8,
              "availableRamBytes":6*1024**3, "availableRamGb":6, "cpuCores":4,
              "gpuAvailable":False, "recommendedTier":"balanced", "recommendedLabel":"متوازن",
              "recommendedContext":2048}
    with patch.object(engine, "detect_device", return_value=device):
        configured = engine.auto_configure()
        assert configured["ready"] is True
        result = engine.chat("عامل إيه؟", {"salesTotal": 123}, [{"role":"user","content":"أهلاً"}])
    assert result["available"] is True
    assert "أهلًا بيك" in result["answer"]
    assert LocalAIEngine._sanitize_user_facing_answer("المصدر: installments\nالبيانات من customers") == "البيانات من"
