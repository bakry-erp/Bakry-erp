from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from unittest.mock import patch

from desktop.backend.local_ai import LocalAIEngine


def _write_pe(path: Path, machine: int) -> Path:
    payload = bytearray(600_000)
    payload[0:2] = b"MZ"
    payload[0x3C:0x40] = (0x40).to_bytes(4, "little")
    payload[0x40:0x44] = b"PE\0\0"
    payload[0x44:0x46] = machine.to_bytes(2, "little")
    path.write_bytes(payload)
    return path


def _write_static_manifest(directory: Path, machine: int = 0x8664) -> Path:
    runner = _write_pe(directory / "llama-cli.exe", machine)
    digest = hashlib.sha256(runner.read_bytes()).hexdigest()
    manifest = {
        "static_linking": True,
        "runner": "llama-cli.exe",
        "runner_sha256": digest,
        "pe_machine": "0x{:04x}".format(machine),
    }
    (directory / "bakry-runtime.json").write_text(json.dumps(manifest), encoding="utf-8")
    return runner


def test_hf40_accepts_only_hash_verified_static_llama_cli(tmp_path):
    runner = _write_static_manifest(tmp_path)
    with patch("desktop.backend.local_ai.os.name", "nt"):
        assert LocalAIEngine._runner_is_complete(runner) is True
        (tmp_path / "bakry-runtime.json").write_text(
            json.dumps({
                "static_linking": True,
                "runner": "llama-cli.exe",
                "runner_sha256": "0" * 64,
                "pe_machine": "0x8664",
            }),
            encoding="utf-8",
        )
        assert LocalAIEngine._runner_is_complete(runner) is False


def test_hf40_rejects_missing_static_manifest_and_architecture_mismatch(tmp_path):
    runner = _write_pe(tmp_path / "llama-cli.exe", 0x014C)
    with patch("desktop.backend.local_ai.os.name", "nt"):
        assert LocalAIEngine._runner_is_complete(runner) is False
        _write_static_manifest(tmp_path, 0x014C)
        assert LocalAIEngine._runner_is_complete(runner) is True
        manifest = json.loads((tmp_path / "bakry-runtime.json").read_text(encoding="utf-8"))
        manifest["pe_machine"] = "0x8664"
        (tmp_path / "bakry-runtime.json").write_text(json.dumps(manifest), encoding="utf-8")
        assert LocalAIEngine._runner_is_complete(runner) is False


def test_hf40_runtime_discovery_maps_windows7_and_modern_x86_x64(tmp_path):
    app_root = tmp_path / "app"
    runtime_root = app_root / "resources" / "ai" / "runtimes"
    for name in ("win-x64-win7", "win-x64-cpu", "win-x86-cpu"):
        (runtime_root / name).mkdir(parents=True)
    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    with patch("desktop.backend.local_ai.os.name", "nt"):
        assert [p.name for p in engine._runtime_dirs({
            "is64Bit": True, "architecture": "amd64", "isLegacyWindows": True,
            "isWindows7": True, "gpuAvailable": False
        })] == ["win-x64-win7"]
        assert [p.name for p in engine._runtime_dirs({
            "is64Bit": True, "architecture": "amd64", "isLegacyWindows": False,
            "isWindows7": False, "gpuAvailable": False
        })] == ["win-x64-cpu"]
        assert [p.name for p in engine._runtime_dirs({
            "is64Bit": False, "architecture": "amd64", "isLegacyWindows": True,
            "isWindows7": True, "gpuAvailable": False
        })] == ["win-x86-cpu"]


def test_hf40_model_profile_selects_bundled_egyptian_digitalahmed(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    profile = engine._model_profile_for_name("DigitalAhmed-V3-qwen2.5-0.5B.Q4_K_M.gguf")
    assert profile is not None
    assert profile["tier"] == "egyptian-small"
    assert profile["context"] == 1024
    assert profile["min_ram_gb"] == 3.0


def test_hf40_bundled_digitalahmed_runs_an_offline_inference_smoke(tmp_path):
    if os.environ.get("BAKRY_HF40_AI_SMOKE") != "1":
        import pytest
        pytest.skip("set BAKRY_HF40_AI_SMOKE=1 in the packaged Windows CI matrix")
    root = Path(__file__).resolve().parents[2]
    target = os.environ.get("BAKRY_HF40_AI_RUNTIME_TARGET", "").strip()
    assert target in {"win-x64-win7", "win-x64-cpu", "win-x86-cpu"}
    runtime_dir = root / "desktop" / "resources" / "ai" / "runtimes" / target
    model_file = root / "desktop" / "resources" / "ai" / "models" / "DigitalAhmed-V3-qwen2.5-0.5B.Q4_K_M.gguf"
    assert runtime_dir.is_dir(), "the target-specific local llama.cpp runtime must be packaged"
    assert model_file.is_file(), "DigitalAhmed Q4_K_M must be included before the EXE is built"
    assert model_file.stat().st_size <= 400_000_000, "the shipped DigitalAhmed model must not exceed 400 MB"
    runtime_manifest = json.loads((runtime_dir / "bakry-runtime.json").read_text(encoding="utf-8"))
    assert runtime_manifest["under_100mb"] is True
    assert runtime_manifest["runner_size_bytes"] < 100_000_000
    engine = LocalAIEngine(tmp_path / "bakry-ai-smoke", app_root=root)
    engine._runtime_dirs = lambda _device: [runtime_dir]
    original_detect = engine.detect_device

    def detect_target_device():
        device = original_detect()
        if target == "win-x64-win7":
            device["isLegacyWindows"] = True
            device["isWindows7"] = True
        return device

    engine.detect_device = detect_target_device
    status = engine.auto_configure()
    assert status["ready"] is True, status
    assert status["selectedModelTier"] == "egyptian-small"
    smoke_prompt = "ما الفرق بين البيع النقدي والبيع بالتقسيط؟"
    assert engine._needs_showroom_context(smoke_prompt) is False
    answer = engine.chat(smoke_prompt, {}, [])
    assert answer["available"] is True
    assert answer["engine"] == "local", answer
    assert answer["answer"].strip(), answer


def test_hf40_pefile_import_inspection_accepts_system_dlls_without_objdump(tmp_path, monkeypatch):
    from types import SimpleNamespace
    import sys
    from tools.package_ai_runtime import inspect_imports

    class FakePE:
        DIRECTORY_ENTRY_IMPORT = [SimpleNamespace(dll=b"KERNEL32.dll"), SimpleNamespace(dll=b"WS2_32.dll")]

        def __init__(self, _path, fast_load=False):
            self.fast_load = fast_load

        def parse_data_directories(self, directories):
            assert directories == [1]

    fake_pefile = SimpleNamespace(
        PE=FakePE,
        DIRECTORY_ENTRY={"IMAGE_DIRECTORY_ENTRY_IMPORT": 1},
    )
    monkeypatch.setitem(sys.modules, "pefile", fake_pefile)
    runner = tmp_path / "llama-cli.exe"
    runner.write_bytes(b"test")
    assert inspect_imports(runner) == ["kernel32.dll", "ws2_32.dll"]


def test_hf40_pefile_import_inspection_rejects_non_system_runtime_dependencies(tmp_path, monkeypatch):
    from types import SimpleNamespace
    import sys
    from tools.package_ai_runtime import inspect_imports

    class FakePE:
        DIRECTORY_ENTRY_IMPORT = [SimpleNamespace(dll=b"KERNEL32.dll"), SimpleNamespace(dll=b"libstdc++-6.dll")]

        def __init__(self, _path, fast_load=False):
            pass

        def parse_data_directories(self, directories):
            assert directories == [1]

    fake_pefile = SimpleNamespace(
        PE=FakePE,
        DIRECTORY_ENTRY={"IMAGE_DIRECTORY_ENTRY_IMPORT": 1},
    )
    monkeypatch.setitem(sys.modules, "pefile", fake_pefile)
    runner = tmp_path / "llama-cli.exe"
    runner.write_bytes(b"test")
    import pytest
    with pytest.raises(RuntimeError, match="non-system runtime DLL"):
        inspect_imports(runner)


def test_hf40_local_model_numeric_claims_must_be_present_in_evidence():
    assert LocalAIEngine._answer_numbers_are_grounded(
        "تم تسجيل مبلغ ١٢٥٠ جنيه على القسط رقم ٣", "القسط رقم 3 والمبلغ 1250 جنيه"
    )
    assert not LocalAIEngine._answer_numbers_are_grounded(
        "الرصيد المتبقي ١٢٥٠ جنيه", "بيانات العميل لا تتضمن رصيدًا"
    )


def test_hf40_optional_nawah_output_uses_safe_egyptian_wording():
    answer = LocalAIEngine._egyptianize_grounded_answer(
        "يمكنك مراجعة البيانات. لا تتوفر هذه المعلومات في السجل."
    )
    assert "تقدر" in answer
    assert "المعلومة دي مش متاحة" in answer


def test_hf40_package_runtime_rejects_runner_at_or_above_100mb(tmp_path, monkeypatch):
    from tools import package_ai_runtime
    runner = _write_pe(tmp_path / "llama-cli.exe", 0x8664)
    monkeypatch.setattr(package_ai_runtime, "MAX_RUNTIME_SIZE_BYTES", 500_000)
    import pytest
    with pytest.raises(RuntimeError, match="below 100 MB"):
        package_ai_runtime.package_runtime(
            runner, "win-x64-cpu", root=tmp_path, objdump=None
        )
