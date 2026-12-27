from __future__ import annotations

import ctypes
import json
import os
import platform
import subprocess
from pathlib import Path
from unittest.mock import patch

import pytest

from desktop.backend.ai_memory import AIConversationMemory
from desktop.backend.local_ai import LocalAIEngine
from tools.prepare_ai_runtimes import _pe_machine


class _CompletedPopen:
    """Popen-compatible completed process for deterministic inference tests."""
    def __init__(self, completed):
        self.returncode = completed.returncode
        self._stdout = completed.stdout
        self._stderr = completed.stderr

    def communicate(self, timeout=None):
        return self._stdout, self._stderr

    def poll(self):
        return self.returncode

    def terminate(self):
        self.returncode = 0

    def kill(self):
        self.returncode = -9


def _write_test_runner(directory: Path, name: str = "llama-cli") -> Path:
    runner_name = name + ".exe" if os.name == "nt" else name
    runner = directory / runner_name
    runner.write_bytes(b"test-runner-placeholder")
    if os.name == "nt" and name == "llama-cli":
        (directory / "llama-cli-impl.dll").write_bytes(b"test-implementation-placeholder")
    elif os.name == "nt" and name == "llama-completion":
        (directory / "llama-completion-impl.dll").write_bytes(b"test-implementation-placeholder")
    return runner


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
    # is64Bit describes the current Python/EXE process, not the host OS.
    # The Windows 7 x86 build is intentionally a 32-bit process on the same
    # Windows 2022 runner image, so this must be portable across both matrix legs.
    assert device["architecture"] == "amd64"
    assert device["is64Bit"] is (ctypes.sizeof(ctypes.c_void_p) == 8)


def test_gpu_capability_probe_is_cached_for_one_program_session():
    LocalAIEngine._gpu_available.cache_clear()
    try:
        completed = subprocess.CompletedProcess(["nvidia-smi", "-L"], 0, stdout="GPU 0", stderr="")
        with patch("desktop.backend.local_ai.shutil.which", return_value="nvidia-smi") as which:
            with patch("desktop.backend.local_ai.subprocess.run", return_value=completed) as run:
                assert LocalAIEngine._gpu_available() is True
                assert LocalAIEngine._gpu_available() is True
                which.assert_called_once_with("nvidia-smi")
                run.assert_called_once()
    finally:
        LocalAIEngine._gpu_available.cache_clear()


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
            handle.write(b"GGUF\x03\x00\x00\x00")
            handle.truncate(size)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"ramGb": 32, "availableRamBytes": 2 * 1024**3, "availableRamGb": 2}
    with patch.object(engine, "_model_dirs", return_value=[models]):
        selected = engine._discover_model({}, device)
    assert selected is not None
    assert "0.5B" in selected.name


def test_digitalahmed_egyptian_finetune_is_selected_on_a_4gb_device(tmp_path):
    app_root = tmp_path / "app"
    models = app_root / "desktop" / "resources" / "ai" / "models"
    runtime = app_root / "desktop" / "resources" / "ai" / "runtimes" / "portable-test"
    models.mkdir(parents=True)
    runtime.mkdir(parents=True)
    model = models / "DigitalAhmed-V3-qwen2.5-0.5B.Q4_K_M.gguf"
    with model.open("wb") as stream:
        stream.write(b"GGUF\x03\x00\x00\x00")
        stream.truncate(398 * 1024 * 1024)
    # A larger prompt-only candidate is also present. The fine-tuned Egyptian
    # 0.5B model should win on a 4GB device when both fit.
    secondary = models / "mini-nabd-q4_k_m.gguf"
    with secondary.open("wb") as stream:
        stream.write(b"GGUF\x03\x00\x00\x00")
        stream.truncate(1_120 * 1024 * 1024)
    runner = _write_test_runner(runtime)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"os":platform.system(), "osRelease":"test", "architecture":platform.machine(),
              "is64Bit":ctypes.sizeof(ctypes.c_void_p) == 8, "isWindows7":False,
              "ramBytes":4*1024**3, "ramGb":4.0,
              "availableRamBytes":3*1024**3, "availableRamGb":3.0, "cpuCores":4,
              "gpuAvailable":False, "recommendedTier":"mini-nabd", "recommendedLabel":"مصري صغير",
              "recommendedContext":2048}
    with patch.object(engine, "detect_device", return_value=device), \
         patch.object(engine, "_runtime_dirs", return_value=[runtime]), \
         patch.object(engine, "_model_dirs", return_value=[models]):
        status = engine.auto_configure()
    assert status["ready"] is True
    assert status["selectedModelTier"] == "egyptian-small"
    assert status["modelName"] == model.name
    assert status["modelBytes"] == 398 * 1024 * 1024
    assert engine._read_config()["contextSize"] == 1024


def test_mini_nabd_egyptian_profile_is_detected_on_a_4gb_device(tmp_path):
    app_root = tmp_path / "app"
    models = app_root / "desktop" / "resources" / "ai" / "models"
    models.mkdir(parents=True)
    model = models / "mini-nabd-q4_k_m.gguf"
    with model.open("wb") as stream:
        stream.write(b"GGUF\x03\x00\x00\x00")
        stream.truncate(1_120_000_000)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"ramGb": 4.0, "availableRamBytes": 3 * 1024**3, "availableRamGb": 3.0}
    with patch.object(engine, "_model_dirs", return_value=[models]):
        selected = engine._discover_model({}, device)
    assert selected == model.resolve()


def test_mini_nabd_profile_uses_a_2k_context_on_a_4gb_device(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    with patch.object(engine, "_total_memory_bytes", return_value=4 * 1024**3), \
         patch.object(engine, "_available_memory_bytes", return_value=3 * 1024**3), \
         patch.object(engine, "_gpu_available", return_value=False):
        device = engine.detect_device()
    assert device["recommendedTier"] == "mini-nabd"
    assert device["recommendedContext"] == 2048


def test_small_gguf_can_run_with_reduced_available_memory(tmp_path):
    app_root = tmp_path / "app"
    runtime = app_root / "desktop" / "resources" / "ai" / "runtimes" / "portable-test"
    models = app_root / "desktop" / "resources" / "ai" / "models"
    runtime.mkdir(parents=True)
    models.mkdir(parents=True)
    runner = _write_test_runner(runtime)
    model = models / "RightNow-Arabic-0.5B-Turbo-q4_k_m.gguf"
    model.write_bytes(b"GGUF\x03\x00\x00\x00" + b"x" * (424 * 1024 * 1024))
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"os":platform.system(), "osRelease":"test", "architecture":platform.machine(),
              "is64Bit":ctypes.sizeof(ctypes.c_void_p) == 8, "isWindows7":False,
              "ramBytes":8*1024**3, "ramGb":8,
              "availableRamBytes":900*1024**2, "availableRamGb":0.88, "cpuCores":8,
              "gpuAvailable":False, "recommendedTier":"balanced", "recommendedLabel":"متوازن",
              "recommendedContext":2048}
    with patch.object(engine, "detect_device", return_value=device), patch.object(engine, "_runtime_dirs", return_value=[runtime]), patch.object(engine, "_model_dirs", return_value=[models]):
        status = engine.configure(str(runner), str(model))
    assert status["ready"] is True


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


def test_local_ai_keeps_short_and_mixed_language_outputs_for_user_review():
    # Do not reject an answer solely by language ratio: names, numbers and
    # short Egyptian Arabic replies can legitimately contain Latin text.
    assert LocalAIEngine._sanitize_user_facing_answer("أيوه، USB متصل.") == "أيوه، USB متصل."


def test_local_ai_removes_code_blocks_and_shell_or_sql_lines_from_chat():
    sanitize = LocalAIEngine._sanitize_user_facing_answer
    answer = sanitize("أقدر أساعدك.\n```python\nprint('hidden')\n```\nنكمل؟")
    assert answer == "أقدر أساعدك.\nنكمل؟"
    answer = sanitize("تمت المراجعة.\nconst secret = 1;\nSELECT * FROM private_table;\nالنتيجة واضحة.")
    assert "secret" not in answer
    assert "SELECT" not in answer
    assert "private_table" not in answer
    assert "النتيجة واضحة." in answer

def test_local_ai_strips_literal_end_of_text_and_model_control_tokens():
    sanitize = LocalAIEngine._sanitize_user_facing_answer
    assert sanitize("يا هندسة، حاضر [end of text] كلام داخلي") == "يا هندسة، حاضر"
    assert sanitize("الرد جاهز<|end_of_text|>assistant: hidden") == "الرد جاهز"
    assert sanitize("تمام<|im_end|>أي نص بعد النهاية") == "تمام"
    assert sanitize("تم<|eot_id|>باقي النص") == "تم"
    assert sanitize("اتفضل</s>assistant: باقي التوليد") == "اتفضل"
    assert sanitize("[الإجابة على المستخدم] أيوه، حاضر.") == "أيوه، حاضر."
    assert sanitize("النتيجة: [answer to user] حاضر.") == "النتيجة: حاضر."
    assert sanitize("نص طبيعي<|fim_suffix|>ممنوع") == "نص طبيعي"


def test_model_prompt_defaults_to_egyptian_and_protects_financial_truth(tmp_path):
    app_root = tmp_path / "app"
    models = app_root / "desktop" / "resources" / "ai" / "models"
    runtime = app_root / "desktop" / "resources" / "ai" / "runtimes" / "portable-test"
    models.mkdir(parents=True)
    runtime.mkdir(parents=True)
    model = models / "mini-nabd-q4_k_m.gguf"
    model.write_bytes(b"GGUF\x03\x00\x00\x00test-model-placeholder")
    runner = _write_test_runner(runtime)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"os":platform.system(), "osRelease":"test", "architecture":platform.machine(),
              "is64Bit":ctypes.sizeof(ctypes.c_void_p) == 8, "isWindows7":False,
              "ramBytes":8*1024**3, "ramGb":8, "availableRamBytes":6*1024**3,
              "availableRamGb":6, "cpuCores":4, "gpuAvailable":False,
              "recommendedTier":"balanced", "recommendedLabel":"متوازن", "recommendedContext":2048}
    completed = subprocess.CompletedProcess([], 0, stdout="أيوه، أقدر أساعدك.", stderr="")
    with patch.object(engine, "detect_device", return_value=device), \
         patch.object(engine, "_runtime_dirs", return_value=[runtime]), \
         patch.object(engine, "_model_dirs", return_value=[models]), \
         patch("desktop.backend.local_ai.subprocess.Popen", return_value=_CompletedPopen(completed)) as run:
        result = engine.chat("إيه إجمالي المبيعات؟", {"salesTotal": 1200})
    assert result["available"] is True
    prompt = run.call_args[0][0][run.call_args[0][0].index("-p") + 1]
    if device["is64Bit"]:
        assert "العامية المصرية الطبيعية والبسيطة" in prompt
        assert "لا تخترع أسماء عملاء أو أرقام هواتف" in prompt
        assert "لا تستنتج رصيدًا أو إجماليًا من معلومات ناقصة" in prompt
        assert "لا تطلب كلمات المرور داخل المحادثة" in prompt
        assert "لست أحمد حسين ولا أي شخصية أخرى" in prompt
        assert "لا تقل إنك أحمد أو تتقمص شخصية صاحب أي نموذج" in prompt
        assert "اجعل الرد مباشرًا ومختصرًا" in prompt
    else:
        assert "أجب بالمصرية البسيطة" in prompt
        assert "لا تنتحل شخصية أحد" in prompt
        assert "لا تخترع أسماء أو أرقامًا أو أرصدة أو تواريخ" in prompt
        assert "ولا تستنتج من بيانات ناقصة" in prompt
        assert "ولا تطلب كلمة مرور" in prompt
        assert "أجب بإيجاز وبشكل مباشر" in prompt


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


def test_local_model_scopes_showroom_context_and_keeps_follow_up_history(tmp_path):
    app_root = tmp_path / "app"
    models = app_root / "desktop" / "resources" / "ai" / "models"
    runtime = app_root / "desktop" / "resources" / "ai" / "runtimes" / "portable-test"
    models.mkdir(parents=True)
    runtime.mkdir(parents=True)
    model = models / "qwen-0.5b-instruct-q4.gguf"
    model.write_bytes(b"GGUF\x03\x00\x00\x00test-model-placeholder")
    # The executable is deliberately a placeholder: subprocess invocation is
    # mocked, so the same test runs in Windows x86, Windows x64 and Linux CI.
    runner = _write_test_runner(runtime)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"os":platform.system(), "osRelease":"test", "architecture":platform.machine(),
              "is64Bit":ctypes.sizeof(ctypes.c_void_p) == 8, "isWindows7":False,
              "ramBytes":8*1024**3, "ramGb":8,
              "availableRamBytes":6*1024**3, "availableRamGb":6, "cpuCores":4,
              "gpuAvailable":False, "recommendedTier":"balanced", "recommendedLabel":"متوازن",
              "recommendedContext":2048}
    completed = subprocess.CompletedProcess([], 0, stdout="أهلًا بيك. راجعت الأرقام المتاحة.", stderr="")
    with patch.object(engine, "detect_device", return_value=device), \
         patch.object(engine, "_runtime_dirs", return_value=[runtime]), \
         patch.object(engine, "_model_dirs", return_value=[models]), \
         patch("desktop.backend.local_ai.subprocess.Popen", return_value=_CompletedPopen(completed)) as run:
        configured = engine.auto_configure()
        assert configured["ready"] is True
        result = engine.chat("ما الفرق بين البيع النقدي والتقسيط؟", {"salesTotal": 123, "sources": ["customers.sqlite"]},
                             [{"role":"user","content":"إجمالي المبيعات 123"}, {"role":"assistant","content":"الإجمالي 123"}])
        assert result["available"] is True
        command = run.call_args[0][0]
        prompt = command[command.index("-p") + 1]
        assert "salesTotal" not in prompt
        assert "إجمالي المبيعات 123" not in prompt
        assert "customers.sqlite" not in prompt
        assert command[command.index("-n") + 1] == ("96" if device["is64Bit"] else "48")
        assert "-cnv" in command
        assert "-st" in command
        assert "--no-display-prompt" in command
        assert "--temp" not in command

        engine.chat("ما إجمالي المبيعات المسجلة؟", {"salesTotal": 123, "sources": ["customers.sqlite"]},
                    [{"role":"user","content":"سؤال قديم لا يخص الطلب"}])
        data_command = run.call_args_list[1][0][0]
        assert data_command[data_command.index("-n") + 1] == ("128" if device["is64Bit"] else "64")
        prompt = data_command[data_command.index("-p") + 1]
        assert '"salesTotal":123' in prompt
        assert "سؤال قديم لا يخص الطلب" not in prompt

        engine.chat("طب كام؟", {"salesTotal": 123},
                    [{"role":"user","content":"ما إجمالي المبيعات في المعرض؟"},
                     {"role":"assistant","content":"أراجع الإجمالي المسجل."}])
        prompt = run.call_args_list[2][0][0][run.call_args_list[2][0][0].index("-p") + 1]
        assert '"salesTotal":123' in prompt
        assert "ما إجمالي المبيعات في المعرض؟" in prompt

        engine.chat("اشرح بالتفصيل الفرق بين البيع النقدي والتقسيط", {}, [])
        detail_command = run.call_args_list[3][0][0]
        assert detail_command[detail_command.index("-n") + 1] == ("160" if device["is64Bit"] else "64")
    assert LocalAIEngine._needs_showroom_context("ما الفرق بين البيع النقدي والتقسيط؟") is False
    assert LocalAIEngine._needs_showroom_context("ما إجمالي المبيعات المسجلة؟") is True
    assert LocalAIEngine._needs_showroom_context("السؤال العام: ما الفرق بين البيع النقدي والتقسيط؟ بدون بيانات المعرض") is False
    assert LocalAIEngine._sanitize_user_facing_answer("المصدر: installments\nالبيانات من customers") == "البيانات من"


@pytest.mark.skipif(os.name != "nt", reason="Windows launchers require their sidecar implementation DLL.")
def test_incomplete_saved_runner_falls_back_to_complete_packaged_runtime(tmp_path):
    app_root = tmp_path / "app"
    runtime = app_root / "desktop" / "resources" / "ai" / "runtimes" / "win-x64-cpu"
    external = tmp_path / "selected-engine"
    runtime.mkdir(parents=True)
    external.mkdir()
    incomplete = external / "llama-cli.exe"
    incomplete.write_bytes(b"placeholder")
    bundled = runtime / "llama-completion.exe"
    bundled.write_bytes(b"placeholder")
    (runtime / "llama-completion-impl.dll").write_bytes(b"placeholder")
    model = tmp_path / "models anywhere" / "RightNow-Arabic-0.5B-Turbo-q4_k_m.gguf"
    model.parent.mkdir()
    model.write_bytes(b"GGUF\x03\x00\x00\x00test-model-placeholder")
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"ramGb": 8, "availableRamBytes": 6 * 1024**3, "recommendedTier": "balanced"}
    engine._write_config({"runner": str(incomplete), "model": str(model)})
    with patch.object(engine, "detect_device", return_value=device), \
         patch.object(engine, "_runtime_dirs", return_value=[runtime]):
        status = engine.status()
    assert status["runnerAvailable"] is True
    assert status["runtimePath"] == str(bundled.resolve())
    assert status["modelPath"] == str(model.resolve())
    assert status["runtimeWarning"]
    with patch.object(engine, "detect_device", return_value=device), \
         patch.object(engine, "_runtime_dirs", return_value=[runtime]):
        saved = engine.configure("", str(model))
    assert saved["ready"] is True
    assert saved["runtimePath"] == str(bundled.resolve())


@pytest.mark.skipif(os.name != "nt", reason="Windows launchers require their sidecar implementation DLL.")
def test_configure_rejects_standalone_cli_without_implementation_dll(tmp_path):
    runtime = tmp_path / "runtime"
    runtime.mkdir()
    runner = runtime / "llama-cli.exe"
    runner.write_bytes(b"placeholder")
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    with pytest.raises(ValueError, match="DLL"):
        engine.configure(str(runner), "")


def test_configured_gguf_path_can_be_outside_application_folder(tmp_path):
    runtime = tmp_path / "runtime"
    model_dir = tmp_path / "user chosen models" / "nested"
    runtime.mkdir()
    model_dir.mkdir(parents=True)
    runner = _write_test_runner(runtime)
    model = model_dir / "my-selected-model.gguf"
    model.write_bytes(b"GGUF\x03\x00\x00\x00test-model-placeholder")
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    status = engine.configure(str(runner), str(model))
    assert status["modelAvailable"] is True
    assert status["modelPath"] == str(model.resolve())


@pytest.mark.skipif(os.name != "nt", reason="Windows runtime folder selection is Windows-specific.")
def test_native_windows_arm64_selects_only_arm64_runtime(tmp_path):
    app_root = tmp_path / "app"
    runtime = app_root / "desktop" / "resources" / "ai" / "runtimes" / "win-arm64-cpu"
    runtime.mkdir(parents=True)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"is64Bit": True, "architecture": "arm64", "isLegacyWindows": False,
              "isWindows7": False, "gpuAvailable": False}
    assert engine._runtime_dirs(device) == [runtime]


@pytest.mark.skipif(os.name != "nt", reason="Windows runtime folder selection is Windows-specific.")
def test_windows_7_does_not_select_modern_x64_runtime(tmp_path):
    app_root = tmp_path / "app"
    root = app_root / "desktop" / "resources" / "ai" / "runtimes"
    legacy = root / "win-x64-win7"
    modern = root / "win-x64-cpu"
    legacy.mkdir(parents=True)
    modern.mkdir()
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"is64Bit": True, "architecture": "amd64", "isLegacyWindows": True,
              "isWindows7": True, "gpuAvailable": False}
    assert engine._runtime_dirs(device) == [legacy]


@pytest.mark.skipif(os.name != "nt", reason="Windows runtime folder selection is Windows-specific.")
def test_auto_selected_packaged_runner_changes_to_windows_7_runtime(tmp_path):
    app_root = tmp_path / "app"
    runtimes = app_root / "desktop" / "resources" / "ai" / "runtimes"
    legacy = runtimes / "win-x64-win7"
    modern = runtimes / "win-x64-cpu-b13641"
    legacy.mkdir(parents=True)
    modern.mkdir()
    for directory in (legacy, modern):
        (directory / "llama-completion.exe").write_bytes(b"placeholder")
        (directory / "libllama-completion-impl.dll").write_bytes(b"placeholder")
    model = tmp_path / "models" / "picked-anywhere.gguf"
    model.parent.mkdir()
    model.write_bytes(b"GGUF\x03\x00\x00\x00test-model-placeholder")
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    engine._write_config({"runner": str((modern / "llama-completion.exe").resolve()), "autoSelected": True})
    device = {"is64Bit": True, "architecture": "amd64", "isLegacyWindows": True,
              "isWindows7": True, "gpuAvailable": False, "recommendedTier": "balanced",
              "ramGb": 8, "availableRamBytes": 8 * 1024 ** 3}
    with patch.object(engine, "detect_device", return_value=device), \
         patch.object(engine, "_runtime_dirs", return_value=[legacy, modern]):
        saved = engine.configure("", str(model))
    assert saved["runtimePath"] == str((legacy / "llama-completion.exe").resolve())
    assert saved["ready"] is True


@pytest.mark.skipif(os.name != "nt", reason="Windows runtime folder selection is Windows-specific.")
def test_windows_x86_does_not_select_x64_or_arm64_runtime(tmp_path):
    app_root = tmp_path / "app"
    runtimes = app_root / "desktop" / "resources" / "ai" / "runtimes"
    (runtimes / "win-x64-cpu-b13641").mkdir(parents=True)
    (runtimes / "win-arm64-cpu").mkdir()
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"is64Bit": False, "architecture": "amd64", "isLegacyWindows": True,
              "isWindows7": True, "gpuAvailable": False}
    assert engine._runtime_dirs(device) == []


def test_windows_matrix_builds_pinned_digitalahmed_and_static_runtime():
    root = Path(__file__).resolve().parents[2]
    modern_workflow = (root / ".github/workflows/build-windows-exe.yml").read_text(encoding="utf-8")
    legacy_workflow = (root / ".github/workflows/build-windows7-exe.yml").read_text(encoding="utf-8")
    model_preparer = (root / "tools/prepare_ai_model.py").read_text(encoding="utf-8")
    runtime_packager = (root / "tools/package_ai_runtime.py").read_text(encoding="utf-8")
    modern_spec = (root / "desktop/BakryERP.spec").read_text(encoding="utf-8")
    legacy_spec = (root / "desktop/BakryERP-Windows7.spec").read_text(encoding="utf-8")

    for workflow in (modern_workflow, legacy_workflow):
        assert "python tools/prepare_ai_model.py" in workflow
        assert "python tools/package_ai_runtime.py" in workflow
        assert "llama-cli.exe" in workflow
        assert "LLAMA_BUILD_SERVER=ON" in workflow
        assert "GGML_OPENMP=OFF" in workflow
        assert "LLAMA_WIN7_COMPAT=ON" in workflow
        assert "i686-w64-mingw32-" in workflow
        assert "x86_64-w64-mingw32-" in workflow
        assert "DigitalAhmed" in workflow or "prepare_ai_model.py" in workflow

    assert "runtime_target: win-x64-cpu" in modern_workflow
    assert "runtime_target: win-x64-win7" in legacy_workflow
    assert "runtime_target: win-x86-cpu" in modern_workflow
    assert "runtime_target: win-x86-cpu" in legacy_workflow
    assert "EXPECTED_SHA256" in model_preparer
    assert "EXPECTED_XET_HASH" in model_preparer
    assert "static_linking" in runtime_packager
    assert "PE architecture mismatch" in runtime_packager
    assert "DLL Name:" in runtime_packager
    assert 'ai_resources = ROOT / "desktop" / "resources" / "ai"' in modern_spec
    assert 'ai_resources = ROOT / "desktop" / "resources" / "ai"' in legacy_spec


def test_pinned_ai_runtimes_are_prepared_before_frontend_packaging():
    root = Path(__file__).resolve().parents[2]
    builder = (root / "tools/build_frontend_bundle.py").read_text(encoding="utf-8")
    runtime_builder = (root / "tools/prepare_ai_runtimes.py").read_text(encoding="utf-8")
    assert "ensure_ai_runtimes(ROOT)" not in builder
    assert "Optional llama.cpp runtimes" in builder
    assert "win-x64-cpu-b13641" in runtime_builder
    assert "win-arm64-cpu" in runtime_builder
    assert "win-x64-win7" in runtime_builder
    assert "5a0573c6a63aa3b3c4e860e7135f9d3284b9d90923fcd5c851828f6414c69529" in runtime_builder


def test_runtime_preparer_checks_windows_pe_architecture(tmp_path):
    for label, machine in (("x64", 0x8664), ("arm64", 0xAA64)):
        image = bytearray(0x80)
        image[0:2] = b"MZ"
        image[0x3C:0x40] = (0x40).to_bytes(4, "little")
        image[0x40:0x44] = b"PE\0\0"
        image[0x44:0x46] = machine.to_bytes(2, "little")
        path = tmp_path / (label + ".exe")
        path.write_bytes(image)
        assert _pe_machine(path) == machine


def test_runtime_policy_allows_only_local_ai_and_sqlite_api_namespaces():
    root = Path(__file__).resolve().parents[2]
    policy = (root / "js/platform/local-runtime-policy.js").read_text(encoding="utf-8")
    assert "isLocalAiApi" in policy
    assert r"^\/api\/local-ai(?:\/|$)" in policy
    assert r"^\/api\/local-sqlite(?:\/|$)" in policy
    assert "isApiRoute && !(isLocalSqliteApi || isLocalAiApi)" in policy
    assert "DESKTOP_LOOPBACK_HOSTS" in policy and "url.port === '18080'" in policy


def test_local_ai_can_save_engine_before_gguf_is_uploaded(tmp_path):
    runtime = tmp_path / "runtime"
    runtime.mkdir()
    runner = _write_test_runner(runtime)
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    status = engine.configure(str(runner), "")
    assert status["runnerAvailable"] is True
    assert status["modelAvailable"] is False
    assert status["ready"] is False
    assert status["awaitingModel"] is True
    assert status["runtimePath"] == str(runner.resolve())


def test_local_ai_rejects_invalid_gguf_signature(tmp_path):
    runtime = tmp_path / "runtime"
    runtime.mkdir()
    runner = _write_test_runner(runtime)
    invalid_model = tmp_path / "bad-model.gguf"
    invalid_model.write_bytes(b"not-a-model" * 8)
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    with pytest.raises(ValueError, match="GGUF صالح"):
        engine.configure(str(runner), str(invalid_model))


def test_rightnow_arabic_half_billion_model_is_auto_detected(tmp_path):
    app_root = tmp_path / "app"
    models = app_root / "resources" / "ai" / "models"
    models.mkdir(parents=True)
    model = models / "RightNow-Arabic-0.5B-Turbo-q4_k_m.gguf"
    with model.open("wb") as stream:
        stream.write(b"GGUF\x03\x00\x00\x00")
        stream.truncate(424 * 1024 * 1024)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    device = {"ramGb": 8, "availableRamBytes": 5 * 1024**3, "availableRamGb": 5}
    with patch.object(engine, "_model_dirs", return_value=[models]):
        selected = engine._discover_model({}, device)
    assert selected == model.resolve()


def test_ai_settings_have_explicit_engine_and_model_path_pickers():
    root = Path(__file__).resolve().parents[2]
    source = (root / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert 'id="bakry-ai-runner-path"' in source
    assert 'id="bakry-ai-model-path"' in source
    assert 'id="bakry-ai-pick-runner"' in source
    assert 'id="bakry-ai-pick-model"' in source
    assert "chooseAiRuntimeFile" in source and "chooseAiModelFile" in source
    assert "حفظ المسارات المحددة" in source
    assert "shouldSendChatOnEnter" in source and "handleComposerKeydown" in source
    assert "event.shiftKey" in source and "event.isComposing" in source
    assert "form.requestSubmit()" in source


def test_ai_config_endpoint_can_store_runtime_before_model(tmp_path):
    from fastapi.testclient import TestClient
    from desktop.backend.api import create_api_app

    root = Path(__file__).resolve().parents[2]
    data_dir = tmp_path / "user-data"
    runner_dir = tmp_path / "runtime"
    runner_dir.mkdir()
    runner = _write_test_runner(runner_dir)
    token = "test-desktop-token-" + ("x" * 48)
    app = create_api_app(root, data_dir, desktop_token=token)
    # The test covers the no-model state; CI also has the bundled GGUF in app resources.
    app.state.local_ai._model_dirs = lambda: []
    headers = {"Origin": "http://127.0.0.1:18080", "X-Bakry-Desktop-Token": token}
    with TestClient(app, base_url="http://127.0.0.1:18081") as client:
        response = client.post("/ai/config", json={"runner": str(runner), "model": ""}, headers=headers)
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["runnerAvailable"] is True
    assert payload["modelAvailable"] is False
    assert payload["awaitingModel"] is True
    assert payload["ready"] is False


def test_local_ai_ui_proxy_accepts_loopback_alias_and_rejects_remote_origin(tmp_path):
    from fastapi.testclient import TestClient
    from desktop.ui_server import create_ui_app
    import httpx

    calls = []

    class FakeAPIClient:
        async def request(self, method, url, **kwargs):
            calls.append((method, url, kwargs))
            return httpx.Response(200, json={"available": False, "engine": "light"})

        async def aclose(self):
            return None

    app = create_ui_app(tmp_path)
    with TestClient(app, base_url="http://localhost:18080") as client:
        app.state.api_client = FakeAPIClient()
        allowed = client.get("/api/local-ai/status", headers={"Origin": "http://localhost:18080"})
        denied = client.get("/api/local-ai/status", headers={"Origin": "https://outside.example"})
    assert allowed.status_code == 200
    assert allowed.json()["available"] is False
    assert denied.status_code == 403
    assert len(calls) == 1
    method, url, kwargs = calls[0]
    assert method == "GET"
    assert url == "http://127.0.0.1:18081/ai/status"
    assert kwargs["headers"]["origin"] == "http://127.0.0.1:18080"
    assert kwargs["headers"]["host"] == "127.0.0.1:18081"


def test_rules_only_chat_works_without_engine_or_model(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    with patch.object(engine, "status", return_value={"ready": False}):
        result = engine.chat("اشرح قسم العملاء")
    assert result["available"] is True
    assert result["engine"] == "rules-only"
    assert "العملاء" in result["answer"]


def test_rules_only_chat_answers_greeting_and_operational_data_safely(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    with patch.object(engine, "status", return_value={"ready": False}):
        greeting = engine.chat("السلام عليكم")
        operational = engine.chat("ما إجمالي المبيعات المسجلة؟", {"salesTotal": 1350, "tableNames": ["sales"]})
    assert greeting["available"] is True and "أهلًا" in greeting["answer"]
    assert operational["available"] is True and "1350" in operational["answer"]
    assert "sales" not in operational["answer"]


def test_optional_runner_failure_falls_back_to_rules_only(tmp_path):
    runtime = tmp_path / "runtime"
    runtime.mkdir()
    runner = _write_test_runner(runtime)
    model = tmp_path / "chosen.gguf"
    model.write_bytes(b"GGUF\x03\x00\x00\x00test-model-placeholder")
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    device = {"os": platform.system(), "osRelease": "test", "architecture": platform.machine(),
              "is64Bit": ctypes.sizeof(ctypes.c_void_p) == 8, "isWindows7": False,
              "isLegacyWindows": False, "ramBytes": 8*1024**3, "ramGb": 8,
              "availableRamBytes": 6*1024**3, "availableRamGb": 6, "cpuCores": 4,
              "gpuAvailable": False, "recommendedTier": "balanced", "recommendedLabel": "متوازن",
              "recommendedContext": 2048}
    engine._write_config({"runner": str(runner), "model": str(model)})
    with patch.object(engine, "status", return_value={"ready": True, "runtimePath": str(runner),
             "modelPath": str(model), "device": device, "modelName": "chosen.gguf"}), \
         patch("desktop.backend.local_ai.subprocess.run", side_effect=OSError("missing DLL")):
        result = engine.chat("اشرح قسم المبيعات")
    assert result["available"] is True
    assert result["engine"] == "rules-only"
    assert result["fallback"] is True
    assert "المبيعات" in result["answer"]

def test_local_ai_routes_natural_egyptian_questions_to_showroom_data():
    assert LocalAIEngine._needs_showroom_context("محمود دفع كام؟") is True
    assert LocalAIEngine._needs_showroom_context("محمود طارق عليه كام؟") is True
    assert LocalAIEngine._needs_showroom_context("كم موديل متاح في المخزون؟") is True
    assert LocalAIEngine._needs_showroom_context("محمود اشترى امتى؟") is True
    assert LocalAIEngine._needs_showroom_context("هل فيه قضية لمحمد؟") is True
    assert LocalAIEngine._needs_showroom_context("اشرح معنى المحاسبة بشكل عام") is False
    assert LocalAIEngine._needs_showroom_context("سؤال عام بدون بيانات المعرض: ما هي المحاسبة؟") is False
    assert LocalAIEngine._needs_showroom_context("ما الفرق بين البيع النقدي والتقسيط؟") is False
    assert LocalAIEngine._needs_showroom_context("اشرح قسم المبيعات") is False
    assert "قسم المبيعات" in LocalAIEngine._rules_only_answer("اشرح قسم المبيعات")
    assert "البيع النقدي" in LocalAIEngine._rules_only_answer("ما الفرق بين البيع النقدي والتقسيط؟")


def test_rules_only_ai_returns_verified_sqlite_answer_without_regenerating_figures():
    verified = (
        "ملف العميل: محمود طارق\n"
        "إجمالي قيمة العقود المسجل: 100,000 ج.م\n"
        "إجمالي المدفوع حسب بيانات العقود: 75,000 ج.م\n"
        "إجمالي المتبقي على العقود: 25,000 ج.م"
    )
    answer = LocalAIEngine._rules_only_answer(
        "محمود طارق دفع كام؟",
        {
            "verifiedLocalAnswer": verified,
            "salesTotal": 999999999,
            "instruction": "استخدم الوقائع المرفقة فقط."
        }
    )
    assert answer == verified
    assert "999999999" not in answer
    assert "SQLite" not in answer

def test_memory_fallback_search_matches_all_words_without_exact_phrase(tmp_path):
    memory = AIConversationMemory(tmp_path / "fallback-memory.sqlite")
    memory.add_many([
        {"role": "user", "text": "عاوز أراجع الأقساط المستحقة والمتأخرة النهارده"},
        {"role": "assistant", "text": "خلينا نراجعها واحدة واحدة"},
        {"role": "user", "text": "بحث عن 50% من قيمة العقد"},
    ])
    memory.fts_available = False
    results = memory.search("الأقساط المتأخرة")
    assert len(results) == 1
    assert "الأقساط المستحقة والمتأخرة" in results[0]["text"]
    # SQL LIKE metacharacters are treated as literal user input.
    assert len(memory.search("50% قيمة")) == 1


def test_local_ai_cancel_requests_termination_of_active_inference(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    class FakeProcess:
        def __init__(self):
            self.terminated = False
        def poll(self):
            return None if not self.terminated else 0
        def terminate(self):
            self.terminated = True
    process = FakeProcess()
    with engine._process_lock:
        engine._active_process = process
    result = engine.cancel()
    assert result["requested"] is True
    assert process.terminated is True
    assert engine._cancel_requested.is_set()


def test_local_ai_cancel_is_safe_when_no_inference_is_running(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    result = engine.cancel()
    assert result == {"requested": True, "running": False}
