from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_bakry_ai_is_a_local_read_only_showroom_data_assistant():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert "async function readLocalStore(name)" in source
    assert "App.PageData?.get?.(name)" in source
    assert "MotoDB.getAll(name)" in source
    assert "async function queryLocalProgramAnswer" in source
    assert "await writePref(MEMORY,messages)" in source
    assert "async function searchMemory(query)" in source
    assert "function refreshLocalStatus()" in source
    for forbidden in ("desktopRequest", "desktopAvailable", "engineStatus", "requestCancel",
                      "/api/local-ai/", "llama-cli", ".gguf", "modelPath", "runnerPath",
                      "auto-configure", "chooseAiRuntimeFile", "chooseAiModelFile"):
        assert forbidden.lower() not in source.lower()


def test_backend_has_no_local_inference_api_or_model_manager():
    api = (ROOT / "desktop/backend/api.py").read_text(encoding="utf-8")
    ui = (ROOT / "desktop/ui_server.py").read_text(encoding="utf-8")
    assert "LocalAIEngine" not in api
    assert "local_ai" not in api
    assert '"/ai/' not in api
    assert "/api/local-ai/" not in ui
    assert not (ROOT / "desktop/backend/local_ai.py").exists()
    assert not (ROOT / "desktop/backend/ai_memory.py").exists()


def test_model_and_runtime_assets_and_preparation_tools_are_removed():
    assert not (ROOT / "desktop/resources/ai").exists()
    assert not (ROOT / "tools/prepare_ai_model.py").exists()
    assert not (ROOT / "tools/prepare_ai_runtimes.py").exists()
    assert not (ROOT / "tools/package_ai_runtime.py").exists()


def test_windows_build_workflows_do_not_download_or_compile_models():
    modern = (ROOT / ".github/workflows/build-windows-exe.yml").read_text(encoding="utf-8")
    legacy = (ROOT / ".github/workflows/build-windows7-exe.yml").read_text(encoding="utf-8")
    for source in (modern, legacy):
        for forbidden in ("llama.cpp", "DigitalAhmed", "prepare_ai_model.py",
                          "prepare_ai_runtimes.py", "package_ai_runtime.py",
                          "runtime_target", "BAKRY_HF40_AI_SMOKE"):
            assert forbidden not in source
        assert "arch: x64" in source and "arch: x86" in source
    assert 'python-version: "3.12"' in modern
    assert 'python-version: "3.8.10"' in legacy
    assert "PyInstaller" in modern and "PyInstaller 5.13.2" in legacy


def test_pyinstaller_specs_package_sqlite_but_no_model_or_runtime_resources():
    for name in ("BakryERP.spec", "BakryERP-Windows7.spec"):
        spec = (ROOT / "desktop" / name).read_text(encoding="utf-8")
        assert "for source_file in sqlite_root.rglob" in spec
        assert "resources/ai" not in spec
        assert "ai_resources" not in spec


def test_native_bridge_has_no_model_or_runtime_file_picker():
    python_source = (ROOT / "desktop/native_bridge.py").read_text(encoding="utf-8")
    js_source = (ROOT / "js/platform/desktop-native-bridge.js").read_text(encoding="utf-8")
    for forbidden in ("choose_ai_runtime_file", "choose_ai_model_file", "llama-cli", ".gguf"):
        assert forbidden.lower() not in python_source.lower()
        assert forbidden.lower() not in js_source.lower()
    for forbidden in ("chooseAiRuntimeFile", "chooseAiModelFile"):
        assert forbidden not in js_source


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
    assert "'defaults'" in data[data.index("preloadBusinessPageData: function()"):data.index("loadSalesPageData: async function()")]
    assert "await this.preloadBusinessPageData?.()" in navigation
    assert "async function getSnapshot(names, options = {})" in data
    assert "const before = new Map(selected.map(name => [name, revisions.get(name) || 0]))" in data
    assert "const invalidatedDuringRead = selected.some" in data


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
    assert 'const onScreenMovementSummary=`<div class="hf9-statement-summary no-print">' in statement
    assert 'const onScreenMovementNote=`<div class="hf9-statement-note no-print">' in statement
    assert 'const onScreenMovementLedger=`<section class="hf9-statement-section no-print">' in statement
    assert '${onScreenMovementSummary}' in statement
    assert '${onScreenMovementNote}' in statement
    assert '${onScreenMovementLedger}' in statement
    print_css = (ROOT / "css/hf66-unified-print.css").read_text(encoding="utf-8")
    assert ".no-print" in print_css
    assert "display:none!important" in print_css
