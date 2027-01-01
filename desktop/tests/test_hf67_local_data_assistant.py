from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_bakry_ai_is_local_data_only_and_keeps_sqlite_conversation_memory():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert "async function readLocalStore(name)" in source
    assert "App.PageData?.get?.(name)" in source
    assert "MotoDB.getAll(name)" in source
    assert "async function queryLocalProgramAnswer" in source
    assert "await writePref(MEMORY,messages)" in source
    assert "function refreshLocalStatus()" in source
    assert "desktopRequest" not in source
    assert "desktopAvailable" not in source
    assert "/api/local-ai/" not in source
    assert "chooseAiPath" not in source
    assert ".gguf" not in source.lower()
    assert "llama-cli" not in source.lower()


def test_desktop_backend_and_ui_have_no_inference_service():
    api = (ROOT / "desktop/backend/api.py").read_text(encoding="utf-8")
    ui = (ROOT / "desktop/ui_server.py").read_text(encoding="utf-8")
    assert "LocalAIEngine" not in api
    assert "local_ai" not in api
    assert '"/ai/' not in api
    assert "/api/local-ai/" not in ui
    assert not (ROOT / "desktop/backend/local_ai.py").exists()
    assert not (ROOT / "desktop/backend/ai_memory.py").exists()
    assert not (ROOT / "desktop/resources/ai/knowledge/BAKRY_ERP_GUIDE_AR.md").exists()
    assert not (ROOT / "desktop/resources/ai").exists()


def test_model_and_runtime_resources_are_removed_from_source_and_exe_specs():
    assert not (ROOT / "desktop/resources/ai/models").exists()
    assert not (ROOT / "desktop/resources/ai/runtimes").exists()
    assert not (ROOT / "tools/prepare_ai_model.py").exists()
    assert not (ROOT / "tools/prepare_ai_runtimes.py").exists()
    assert not (ROOT / "tools/package_ai_runtime.py").exists()
    for name in ("BakryERP.spec", "BakryERP-Windows7.spec"):
        spec = (ROOT / "desktop" / name).read_text(encoding="utf-8")
        assert "resources/ai" not in spec
        assert "ai_resources" not in spec


def test_windows_build_workflows_do_not_fetch_or_compile_models():
    for name in ("build-windows-exe.yml", "build-windows7-exe.yml"):
        source = (ROOT / ".github/workflows" / name).read_text(encoding="utf-8")
        for forbidden in ("llama.cpp", "DigitalAhmed", "prepare_ai_model.py",
                          "prepare_ai_runtimes.py", "package_ai_runtime.py",
                          "runtime_target", "BAKRY_HF40_AI_SMOKE"):
            assert forbidden not in source


def test_native_bridge_no_longer_exposes_model_or_engine_file_pickers():
    source = (ROOT / "desktop/native_bridge.py").read_text(encoding="utf-8")
    assert "choose_ai_runtime_file" not in source
    assert "choose_ai_model_file" not in source
    assert "llama-cli" not in source
    assert ".gguf" not in source.lower()


def test_assistant_navigation_uses_visible_sidebar_pages_and_checks_permissions():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert "function visibleNavigationItems()" in source
    assert "document.querySelectorAll('.menu-item[data-tab]')" in source
    assert "async function executeNavigationIntent" in source
    execute = source[source.index("async function executeNavigationIntent"):source.index("function localGeneralAnswer")]
    assert "if (intent.denied)" in execute
    assert "menuItem.style.display === 'none'" in execute
    assert "window.getComputedStyle(menuItem).display === 'none'" in execute
    assert execute.index("menuItem.style.display === 'none'") < execute.index("await App.switchTab(intent.route)")


def test_customer_credit_profile_is_prefetched_and_reused_on_selection():
    source = (ROOT / "js/modules/hf9-features.js").read_text(encoding="utf-8")
    assert "let creditPageData = null, creditDetailDataPromise = null" in source
    assert "creditDetailDataPromise=getCreditPageData()" in source
    assert "data=await (creditDetailDataPromise||getCreditPageData())" in source
    assert "App.PageData?.get?.(name)" in source


def test_requested_pages_share_a_revision_aware_startup_warmup():
    data = (ROOT / "js/core/app-data.js").read_text(encoding="utf-8")
    navigation = (ROOT / "js/core/app-navigation.js").read_text(encoding="utf-8")
    assert "preloadBusinessPageData: function()" in data
    assert "this.PageData?.has?.(name)" in data
    assert "this.preloadBusinessPageData().catch" in data
    assert "await this.preloadBusinessPageData?.()" in navigation
    assert "async function getSnapshot(names, options = {})" in data


def test_completed_installment_and_delinquency_pages_reuse_shared_snapshots():
    completed = (ROOT / "js/modules/fully-paid-customers.js").read_text(encoding="utf-8")
    delinquency = (ROOT / "js/modules/defaults.js").read_text(encoding="utf-8")
    guarantors = (ROOT / "js/modules/guarantors.js").read_text(encoding="utf-8")
    assert "App.PageData?.getSnapshot?.(['sales','installments','customers','units','products','transactions'])" in completed
    assert "App.PageData?.get?.('collection_notes')" in delinquency
    assert "App.PageData?.get?.('sales')" in guarantors


def test_customer_statement_print_has_summary_first_tables_then_final_signatures_only():
    source = (ROOT / "js/modules/hf9-features.js").read_text(encoding="utf-8")
    start = source.index("function renderCustomerStatement")
    end = source.index("async function getCreditPageData", start)
    statement = source[start:end]
    assert "hf9-statement-summary-page" in statement
    assert "hf9-statement-contracts-page" in statement
    assert "hf9-statement-signatures" in statement
    assert "const contractMarkup=statement.contracts.map" in statement
    assert "${contractMarkup}" in statement
    for forbidden in ("سندات القبض", "المرتجعات", "الحركات المرتبطة", "hf9-statement-note"):
        assert forbidden not in statement
