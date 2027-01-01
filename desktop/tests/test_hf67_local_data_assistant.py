from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_bakry_ai_keeps_its_bundled_offline_language_engine_and_sqlite_read_layer():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    backend = (ROOT / "desktop/backend/api.py").read_text(encoding="utf-8")
    engine = (ROOT / "desktop/backend/local_ai.py").read_text(encoding="utf-8")

    assert "async function readLocalStore(name)" in source
    assert "App.PageData?.get?.(name)" in source
    assert "MotoDB.getAll(name)" in source
    assert "async function queryLocalProgramAnswer" in source
    assert "await writePref(MEMORY,messages)" in source
    assert "desktopRequest('chat'" in source
    assert "desktopAvailable()" in source

    assert "LocalAIEngine" in backend
    assert "local_ai.auto_configure" in backend
    assert '@app.post("/ai/chat")' in backend
    assert "check_origin(request) or not check_token(request)" in backend
    assert "networkRequired" in engine
    assert "auto_configure" in engine


def test_local_assistant_runtime_and_knowledge_are_packaged_without_external_runtime_downloads():
    assert (ROOT / "desktop/backend/local_ai.py").is_file()
    assert (ROOT / "desktop/backend/ai_memory.py").is_file()
    assert (ROOT / "desktop/resources/ai/knowledge/BAKRY_ERP_GUIDE_AR.md").is_file()
    assert (ROOT / "desktop/resources/ai/BUNDLE_MANIFEST.json").is_file()
    assert (ROOT / "tools/prepare_ai_model.py").is_file()
    assert (ROOT / "tools/prepare_ai_runtimes.py").is_file()
    assert (ROOT / "tools/package_ai_runtime.py").is_file()

    for name in ("BakryERP.spec", "BakryERP-Windows7.spec"):
        spec = (ROOT / "desktop" / name).read_text(encoding="utf-8")
        assert "resources/ai" in spec
        assert "ai_resources" in spec


def test_windows_workflows_keep_the_offline_model_and_architecture_specific_builds():
    modern = (ROOT / ".github/workflows/build-windows-exe.yml").read_text(encoding="utf-8")
    legacy = (ROOT / ".github/workflows/build-windows7-exe.yml").read_text(encoding="utf-8")
    for source in (modern, legacy):
        assert "tools/prepare_ai_model.py" in source
        assert "tools/package_ai_runtime.py" in source
        assert "BAKRY_HF40_AI_SMOKE" in source
        assert "runtime_target" in source
    assert "Python 3.12" in modern or 'python-version: "3.12"' in modern
    assert "Python 3.8.10" in legacy or 'python-version: "3.8.10"' in legacy
    assert "V9.4.23-R6.7" in modern
    assert "V9.4.23-R6.7" in legacy


def test_native_bridge_retains_only_validated_local_model_pickers():
    source = (ROOT / "desktop/native_bridge.py").read_text(encoding="utf-8")
    assert "choose_ai_runtime_file" in source
    assert "choose_ai_model_file" in source
    assert "GGUF" in source
    assert "llama-cli.exe" in source


def test_assistant_navigation_uses_visible_sidebar_pages_and_checks_permissions():
    source = (ROOT / "js/modules/bakry-ai.js").read_text(encoding="utf-8")
    assert "function visibleNavigationItems()" in source
    assert "document.querySelectorAll('.menu-item[data-tab]')" in source
    assert "async function executeNavigationIntent" in source
    execute = source[source.index("async function executeNavigationIntent"):source.index("async function sendMessage")]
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
