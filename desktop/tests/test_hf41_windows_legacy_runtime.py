from __future__ import annotations

from contextlib import ExitStack
from unittest.mock import patch

from desktop.backend.local_ai import LocalAIEngine


def _device_for_windows(version: str, architecture: str = "AMD64", is_64bit: bool = True):
    return {
        "os": "Windows",
        "osRelease": version,
        "architecture": architecture,
        "is64Bit": is_64bit,
        "isWindows7": version.startswith("6.1"),
        "isLegacyWindows": version.startswith(("6.1", "6.2", "6.3")),
        "ramBytes": 8 * 1024**3,
        "ramGb": 8.0,
        "availableRamBytes": 6 * 1024**3,
        "availableRamGb": 6.0,
        "cpuCores": 4,
        "gpuAvailable": False,
        "recommendedTier": "balanced",
        "recommendedLabel": "متوازن",
        "recommendedContext": 2048,
    }


def test_windows_7_8_and_81_x64_route_to_legacy_runtime(tmp_path):
    app_root = tmp_path / "app"
    runtime_root = app_root / "desktop" / "resources" / "ai" / "runtimes"
    for folder in ("win-x64-win7", "win-x64-cpu"):
        (runtime_root / folder).mkdir(parents=True)

    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    for version in ("6.1.7601", "6.2.9200", "6.3.9600"):
        with patch("desktop.backend.local_ai.os.name", "nt"):
            selected = engine._runtime_dirs(_device_for_windows(version))
        assert selected == [runtime_root / "win-x64-win7"]


def test_windows_10_and_11_x64_route_to_modern_cpu_runtime(tmp_path):
    app_root = tmp_path / "app"
    runtime_root = app_root / "desktop" / "resources" / "ai" / "runtimes"
    (runtime_root / "win-x64-win7").mkdir(parents=True)
    (runtime_root / "win-x64-cpu").mkdir(parents=True)

    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    for version in ("10.0.19045", "10.0.26100"):
        with patch("desktop.backend.local_ai.os.name", "nt"):
            selected = engine._runtime_dirs(_device_for_windows(version, "AMD64", True))
        assert selected == [runtime_root / "win-x64-cpu"]


def test_all_supported_windows_generations_use_x86_runtime_for_32bit_process(tmp_path):
    app_root = tmp_path / "app"
    runtime_root = app_root / "desktop" / "resources" / "ai" / "runtimes"
    (runtime_root / "win-x86-cpu").mkdir(parents=True)

    engine = LocalAIEngine(tmp_path / "data", app_root=app_root)
    for version in ("6.1.7601", "6.2.9200", "6.3.9600", "10.0.19045", "10.0.26100"):
        device = _device_for_windows(version, "x86", False)
        with patch("desktop.backend.local_ai.os.name", "nt"):
            selected = engine._runtime_dirs(device)
        assert selected == [runtime_root / "win-x86-cpu"]


def test_windows_legacy_detection_distinguishes_7_8_and_81_from_10_11(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    cases = (
        ("6.1.7601", True, True),
        ("6.2.9200", False, True),
        ("6.3.9600", False, True),
        ("10.0.19045", False, False),
        ("10.0.26100", False, False),
    )
    for version, is_windows_7, is_legacy in cases:
        with ExitStack() as stack:
            stack.enter_context(patch("desktop.backend.local_ai.os.name", "nt"))
            stack.enter_context(patch("desktop.backend.local_ai.platform.system", return_value="Windows"))
            stack.enter_context(patch("desktop.backend.local_ai.platform.machine", return_value="AMD64"))
            stack.enter_context(patch("desktop.backend.local_ai.platform.release", return_value=version))
            stack.enter_context(patch("desktop.backend.local_ai.platform.version", return_value=version))
            stack.enter_context(patch("desktop.backend.local_ai.ctypes.sizeof", return_value=8))
            stack.enter_context(patch.object(engine, "_total_memory_bytes", return_value=8 * 1024**3))
            stack.enter_context(patch.object(engine, "_available_memory_bytes", return_value=6 * 1024**3))
            stack.enter_context(patch.object(engine, "_gpu_available", return_value=False))
            detected = engine.detect_device()
        assert detected["isWindows7"] is is_windows_7
        assert detected["isLegacyWindows"] is is_legacy
