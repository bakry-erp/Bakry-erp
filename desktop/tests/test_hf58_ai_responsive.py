from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]


def test_ai_runtime_is_capped_and_has_a_finite_inference_deadline():
    source = (ROOT / "desktop/backend/local_ai.py").read_text(encoding="utf-8")
    assert "thread_cap = 2 if (legacy_windows" in source
    assert "0x00004000" in source  # BELOW_NORMAL_PRIORITY_CLASS on Windows
    assert "deadline = time.monotonic() + 90" in source
    assert "TimeoutExpired(command, 90" in source


def test_desktop_startup_discovers_the_bundled_engine_automatically():
    source = (ROOT / "desktop/backend/api.py").read_text(encoding="utf-8")
    assert "await run_in_threadpool(local_ai.auto_configure)" in source
    assert "Could not auto-configure the bundled offline AI runtime" in source


def test_customer_lookup_loads_only_the_selected_customer_contracts():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert "MotoDB.getSnapshot(['customers'])" in source
    assert "MotoDB.getAllByIndex('installments','bySaleId',Number(sale.id))" in source
    assert "MotoDB.getAllByIndex('sale_guarantors','bySaleId',Number(sale.id))" in source
    assert "getSnapshot(['customers','sales','installments','transactions','units','products','guarantors','sale_guarantors'])" not in source


def test_chat_request_has_a_timeout_and_visible_cancel_control():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert "new AbortController()" in source
    assert "timeoutMs:100000" in source
    assert "id=\"bakry-ai-cancel\"" in source
    assert "async function requestCancel()" in source
    assert "desktopRequest('cancel', {}, {timeoutMs:5000})" in source
    assert "class=\"bakry-ai-path-settings\" hidden" in source
