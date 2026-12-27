from pathlib import Path
from unittest.mock import patch

from desktop.backend.local_ai import LocalAIEngine


ROOT = Path(__file__).resolve().parents[2]


def test_ai_runtime_is_capped_and_has_a_finite_inference_deadline():
    source = (ROOT / "desktop/backend/local_ai.py").read_text(encoding="utf-8")
    assert "thread_cap = 2 if (legacy_windows" in source
    assert "0x00004000" in source  # BELOW_NORMAL_PRIORITY_CLASS on Windows
    assert "inference_timeout_seconds = 90 if is_32bit_process else 150" in source
    assert "deadline = time.monotonic() + inference_timeout_seconds" in source
    assert "TimeoutExpired(command, inference_timeout_seconds" in source


def test_desktop_startup_discovers_the_bundled_engine_automatically():
    source = (ROOT / "desktop/backend/api.py").read_text(encoding="utf-8")
    assert "await run_in_threadpool(local_ai.auto_configure)" in source
    assert "Could not auto-configure the bundled offline AI runtime" in source


def test_customer_lookup_loads_only_the_selected_customer_contracts():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert "MotoDB.getSnapshot(['customers'])" in source
    assert "MotoDB.getAllByIndex('installments','bySaleId',Number(sale.id))" in source
    assert "MotoDB.getAll('sale_guarantors')" in source
    assert "getSnapshot(['customers','sales','installments','transactions','units','products','guarantors','sale_guarantors'])" not in source


def test_chat_request_has_a_timeout_and_visible_cancel_control():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert "new AbortController()" in source
    assert "timeoutMs:160000" in source
    assert "id=\"bakry-ai-cancel\"" in source
    assert "async function requestCancel()" in source
    assert "desktopRequest('cancel', {}, {timeoutMs:5000})" in source
    assert "class=\"bakry-ai-path-settings\" hidden" in source

def test_auto_configure_discards_old_external_engine_and_model_paths(tmp_path):
    engine = LocalAIEngine(tmp_path / "data", app_root=tmp_path / "app")
    engine._write_config({
        "runner": str(tmp_path / "manual" / "llama-cli.exe"),
        "model": str(tmp_path / "manual" / "model.gguf"),
        "contextSize": 4096,
        "threads": 8,
        "autoSelected": False,
    })
    device = {
        "cpuCores": 4,
        "recommendedContext": 1024,
        "availableRamBytes": 4 * 1024 * 1024 * 1024,
        "isLegacyWindows": True,
        "isWindows7": True,
    }
    with patch.object(engine, "detect_device", return_value=device), \
         patch.object(engine, "_discover_runner", return_value=None), \
         patch.object(engine, "_discover_model", return_value=None), \
         patch.object(engine, "status", return_value={"ready": False}):
        engine.auto_configure()
    saved = engine._read_config()
    assert "runner" not in saved
    assert "model" not in saved
    assert "threads" not in saved
    assert "contextSize" not in saved


