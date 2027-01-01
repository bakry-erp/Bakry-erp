#!/usr/bin/env python
"""Build the offline frontend archive used by Bakry ERP desktop bundles."""
from __future__ import print_function
import argparse
import os
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]
import sys
if str(ROOT) not in sys.path: sys.path.insert(0, str(ROOT))

ROOT_FILES = (
    "index.html", "desktop-tabs.html", "owner.html", "sqlite-test.html",
    "manifest.webmanifest", "owner.manifest.webmanifest", "release.json", "sw.js",
    "docs/releases/V9.4.17_R6.1/HOTFIX_HISTORY_INDEX_AR.md",
)
ASSET_DIRS = ("assets", "css", "fonts", "icons", "js", "owner-app", "vendor", "webfonts")
EXCLUDED_DIRS = {"__pycache__", ".git", "node_modules", "tests", "test", "fixtures", "coverage"}
EXCLUDED_SUFFIXES = {".pyc", ".pyo", ".map", ".md", ".txt", ".log"}


def build(output=None):
    # Optional llama.cpp runtimes and GGUF models are external user-selected files.
    # Never download or bundle executable AI runtimes during packaging.
    destination = Path(output) if output else ROOT / "frontend_bundle.zip"
    if not destination.is_absolute(): destination = ROOT / destination
    destination.parent.mkdir(parents=True, exist_ok=True)
    files = []
    for name in ROOT_FILES:
        path = ROOT / name
        if path.is_file(): files.append((path, name))
    for directory in ASSET_DIRS:
        base = ROOT / directory
        if not base.is_dir(): continue
        for path in sorted(base.rglob("*")):
            if not path.is_file(): continue
            relative = path.relative_to(base)
            if any(part.lower() in EXCLUDED_DIRS for part in relative.parts): continue
            if path.suffix.lower() in EXCLUDED_SUFFIXES: continue
            if path.name.endswith("~") or path.name.startswith("."): continue
            files.append((path, (Path(directory) / relative).as_posix()))
    files.sort(key=lambda item: item[1])
    temp = destination.with_name(destination.name + ".tmp")
    with zipfile.ZipFile(str(temp), "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for source, arcname in files:
            archive.write(str(source), arcname)
    os.replace(str(temp), str(destination))
    with zipfile.ZipFile(str(destination), "r") as archive:
        bad = archive.testzip()
        names = set(archive.namelist())
        if bad: raise RuntimeError("Corrupt bundled resource: " + bad)
        if "index.html" not in names: raise RuntimeError("index.html missing from frontend bundle")
        if "js/modules/fully-paid-customers.js" not in names: raise RuntimeError("new page module missing from frontend bundle")
        if "css/hf21-finance-layout.css" not in names: raise RuntimeError("HF21 accounting layout styles missing from frontend bundle")
        if "js/modules/treasury-reconciliation.js" not in names: raise RuntimeError("HF19 treasury reconciliation module missing from frontend bundle")
        if "css/treasury-reconciliation.css" not in names: raise RuntimeError("HF19 treasury reconciliation styles missing from frontend bundle")
        for required in ("js/modules/sales.js", "js/modules/accounting.js", "js/data/moto-db-records.js", "js/data/sqlite-storage-engine.js"):
            if required not in names: raise RuntimeError("HF21 invoice return dependency missing from frontend bundle: " + required)
        bundled_sales = archive.read("js/modules/sales.js").decode("utf-8")
        bundled_accounting = archive.read("js/modules/accounting.js").decode("utf-8")
        if "returnSaleInvoice" not in bundled_sales or "invoiceReturnSnapshot" not in archive.read("js/data/moto-db-records.js").decode("utf-8") or "legacyOrphanInvoiceReturnSnapshot" not in archive.read("js/data/moto-db-records.js").decode("utf-8"):
            raise RuntimeError("HF21 invoice return/audit code missing from frontend bundle")
        if "showExpenseBreakdown" not in bundled_accounting or "operatingOutflow" not in bundled_accounting or "acc-total-reversals" not in archive.read("index.html").decode("utf-8"):
            raise RuntimeError("HF21/HF26 treasury expense and reversal metrics missing from frontend bundle")
        if "js/modules/live-metrics.js" not in names or "css/hf26-live-finance-dashboard.css" not in names:
            raise RuntimeError("HF26 live dashboard/finance assets missing from frontend bundle")
        bundled_live_metrics = archive.read("js/modules/live-metrics.js").decode("utf-8")
        if "bakry:sqlite-change" not in bundled_live_metrics or "calculateInstallments" not in bundled_live_metrics or "calculateCustomerStats" not in bundled_live_metrics:
            raise RuntimeError("HF26 SQLite-driven live KPI update path missing from frontend bundle")
        bundled_records = archive.read("js/data/moto-db-records.js").decode("utf-8")
        bundled_reconciliation = archive.read("js/modules/treasury-reconciliation.js").decode("utf-8")
        if "cleanupTreasuryReconciliationIssue" not in bundled_records or "treasuryReconciliationCleanupSnapshot" not in bundled_records:
            raise RuntimeError("HF24 treasury cleanup storage path missing from frontend bundle")
        if "async cleanIssue(issueKey)" not in bundled_reconciliation or "createLocalBackupSnapshot(true" not in bundled_reconciliation:
            raise RuntimeError("HF24 verified manual treasury cleanup path missing from frontend bundle")
        if "installmentWithoutReceipts" not in bundled_reconciliation:
            raise RuntimeError("HF24 missing-receipt safety guard missing from frontend bundle")
        bundled_sales = archive.read("js/modules/sales.js").decode("utf-8")
        return_start = bundled_sales.find("deleteInvoice: async function(saleId, options = {}) {")
        return_end = bundled_sales.find("// Detailed Printable Invoice View", return_start)
        if return_start < 0 or return_end <= return_start or "App.switchTab('sales')" in bundled_sales[return_start:return_end]:
            raise RuntimeError("HF24 return page-stay behavior missing from frontend bundle")
        bundled_worker = archive.read("js/data/sqlite-db.dedicated-worker.js").decode("utf-8")
        bundled_bridge = archive.read("js/data/sqlite-runtime-bridge.js").decode("utf-8")
        bundled_engine = archive.read("js/data/sqlite-storage-engine.js").decode("utf-8")
        if "executeTreasuryReconciliationCleanup" not in bundled_engine or "treasury-reconciliation-cleanup-v1" not in bundled_engine:
            raise RuntimeError("HF24.1 authorized treasury cleanup cascade missing from frontend bundle")
        if "للقسط" not in bundled_reconciliation or "!saleInstallments.length" not in bundled_reconciliation:
            raise RuntimeError("HF22 legacy receipt matching fixes missing from frontend bundle")
        if "9.4.23-r67-hf67" not in bundled_worker or "9.4.23-r67" not in bundled_bridge or "-hf67" not in bundled_bridge:
            raise RuntimeError("HF30 SQLite worker/bridge cache-busting references missing from frontend bundle")
        bundled_sales_full = archive.read("js/modules/sales.js").decode("utf-8")
        bundled_full_cancel_storage = archive.read("js/data/sqlite-storage-engine.js").decode("utf-8")
        bundled_full_cancel_records = archive.read("js/data/moto-db-records.js").decode("utf-8")
        bundled_installments = archive.read("js/modules/installments.js").decode("utf-8")
        bundled_promises = archive.read("js/modules/hf9-features.js").decode("utf-8")
        bundled_index = archive.read("index.html").decode("utf-8")
        if "cancelInvoiceCompletely" not in bundled_sales_full or "sale-invoice-full-cancel-v1" not in bundled_full_cancel_storage or "invoiceFullCancelSnapshot" not in bundled_full_cancel_records:
            raise RuntimeError("HF30 independent full invoice cancellation path is missing from frontend bundle")
        if 'data-subtab="promises"' not in bundled_index or 'id="payment-promises-page"' in bundled_index or "promiseStoresVersion" not in bundled_promises:
            raise RuntimeError("HF30 payment promises fourth-tab integration or cache invalidation is missing")
        if "plansPageSize: 10" not in bundled_installments or "PAGE_SIZE = 10" not in bundled_promises:
            raise RuntimeError("HF30 ten-row pagination defaults are missing from frontend bundle")
        for required in ("js/platform/document-export.js", "css/document-export.css", "css/hf9-customer-statement.css", "css/hf65-print-refinement.css", "css/hf66-unified-print.css"):
            if required not in names:
                raise RuntimeError("HF66 white-theme print stylesheet missing from frontend bundle: " + required)
        bundled_statement = archive.read("js/modules/hf9-features.js").decode("utf-8")
        bundled_document_export = archive.read("js/platform/document-export.js").decode("utf-8")
        if "getCustomerStatementData" not in bundled_statement or "كشف الحساب الشامل للعميل" not in bundled_statement or "printCustomerStatement" not in bundled_statement:
            raise RuntimeError("HF66 comprehensive customer statement or in-tab print action missing from frontend bundle")
        if "BakryPrintManager" not in bundled_document_export or "downloadWord" not in bundled_document_export:
            raise RuntimeError("HF66 shared A4 print/Word export runtime missing from frontend bundle")
        if "getCustomerStatementData" not in archive.read("js/modules/hf9-features.js").decode("utf-8"):
            raise RuntimeError("HF62 customer statement calculation module missing from frontend bundle")
        if "js/platform/desktop-notification-center.js" not in names or "css/desktop-notification-center.css" not in names:
            raise RuntimeError("HF27 local desktop notification center assets missing from frontend bundle")
        for required in ("js/modules/financial-ledger-tools.js", "js/modules/purchase-returns.js", "css/financial-ledger-tools.css"):
            if required not in names:
                raise RuntimeError("HF28 financial register/returns asset missing from frontend bundle: " + required)
        for sound_name in ("gentle.wav", "bell.wav", "reminder.wav", "urgent.wav", "success.wav", "cash.wav"):
            if f"assets/notification-sounds/{sound_name}" not in names:
                raise RuntimeError("HF27 bundled offline notification sound missing: " + sound_name)
        bundled_notifications = archive.read("js/platform/desktop-notification-center.js").decode("utf-8")
        if "desktop-notification-digest" not in bundled_notifications or "saveLocalPreference" not in bundled_notifications or "desktop-notification-settings-card" not in bundled_notifications:
            raise RuntimeError("HF27 local SQLite notification settings/reminder scheduler missing from frontend bundle")
        for sound_name in ("soft-chime.wav", "mellow-pair.wav", "clear-ding.wav", "warm-rise.wav", "gentle-success.wav", "soft-attention.wav"):
            if f"assets/notification-sounds/{sound_name}" not in names:
                raise RuntimeError("HF28 new offline notification tone missing: " + sound_name)
        if "activePlayer" not in bundled_notifications or "dataset.testSound" not in bundled_notifications:
            raise RuntimeError("HF28 notification sound overlap guard or per-category preview missing")
        if "html[data-theme=\"dark\"] .bakry-desktop-toast" not in archive.read("css/desktop-notification-center.css").decode("utf-8") or "html[data-theme=\"bluegold\"] .bakry-desktop-toast" not in archive.read("css/desktop-notification-center.css").decode("utf-8"):
            raise RuntimeError("HF28 notification contrast fixes for dark/blue themes missing")
        if "App.PurchaseReturns.open" not in archive.read("js/modules/hf9-features.js").decode("utf-8"):
            raise RuntimeError("HF28 purchase return integration missing from purchase history")
        if "expense-ledger-body" not in archive.read("index.html").decode("utf-8") or "reverseExpense" not in archive.read("js/modules/financial-ledger-tools.js").decode("utf-8"):
            raise RuntimeError("HF28 expense register and safe reversal module missing")
        if "payload_json LIKE ?" not in bundled_engine:
            raise RuntimeError("HF28 orphan cleanup candidate query optimization missing")
        for required in ("js/modules/hf31-supplier-sales.js", "js/modules/bakry-ai.js", "css/hf31-credit-ai.css"):
            if required not in names:
                raise RuntimeError("HF32 additive module missing from frontend bundle: " + required)
        if "bakry-ai-fab" not in archive.read("js/modules/bakry-ai.js").decode("utf-8") or "supplier-sale" not in archive.read("js/modules/hf31-supplier-sales.js").decode("utf-8"):
            raise RuntimeError("HF32 supplier-sale or Bakry AI UI feature missing from frontend bundle")
        page_bindings = archive.read("js/data/sqlite-page-repository-bindings.js").decode("utf-8")
        hf9_features = archive.read("js/modules/hf9-features.js").decode("utf-8")
        if "key: 'purchases'" not in page_bindings or "'purchase-items'" in page_bindings:
            raise RuntimeError("HF32 purchases page must use registered core SQLite modules")
        hf9_pages_start = hf9_features.find("const pages = [")
        hf9_pages_end = hf9_features.find("for (const page of pages)", hf9_pages_start)
        if hf9_pages_start >= 0 and "key:'purchases'" in hf9_features[hf9_pages_start:hf9_pages_end]:
            raise RuntimeError("HF32 purchases page is still registered as an additive HF9 page")
        ai_ui = archive.read("js/modules/bakry-ai.js").decode("utf-8")
        if "await writePref(MEMORY,messages)" not in ai_ui or "async function searchMemory(query)" not in ai_ui:
            raise RuntimeError("HF67 local SQLite conversation memory/search integration missing")
        forbidden_ai = ("desktopRequest", "desktopAvailable", "/api/local-ai/", "llama-cli", ".gguf", "modelPath", "runnerPath", "auto-configure")
        if any(token.lower() in ai_ui.lower() for token in forbidden_ai):
            raise RuntimeError("HF67 data-only assistant still references an inference runtime or model service")
    print("Frontend bundle:", destination, "files:", len(files), "bytes:", destination.stat().st_size)
    return destination


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=None)
    args = parser.parse_args()
    build(args.output)
