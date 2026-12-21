# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path
from PyInstaller.utils.hooks import collect_all, collect_submodules

# SPECPATH can be exposed as a directory or as the spec-file location.
# Resolve the repository root by checking project markers, not by assuming
# a fixed number of parent directories.
_spec_locations = []
for _raw in (globals().get("SPECPATH"), globals().get("__file__")):
    if _raw:
        _p = Path(_raw).resolve()
        _spec_locations.extend([_p, *_p.parents])

ROOT = next(
    (
        _candidate for _candidate in _spec_locations
        if (_candidate / "desktop" / "main.py").is_file()
        and (_candidate / "database" / "sqlite" / "schema-migrations.json").is_file()
    ),
    None,
)
if ROOT is None:
    searched = "\n".join(dict.fromkeys(str(p) for p in _spec_locations))
    raise SystemExit(
        "Bakry ERP repository root not found. Expected desktop/main.py and "
        "database/sqlite/schema-migrations.json. Searched:\n" + searched
    )

MAIN_SCRIPT = (ROOT / "desktop" / "main.py").resolve()
if not MAIN_SCRIPT.is_file():
    raise SystemExit(f"Bakry ERP launcher script is missing: {MAIN_SCRIPT}")

# Preserve the existing web app and SQLite schema inside the onedir package.
# Analysis.datas requires ordinary (source, destination) pairs.
# The frontend is bundled in one ZIP resource. Do not copy the repository tree
# into a visible app/ directory; only the runtime SQLite schema is kept separately.
bundle_file = ROOT / "frontend_bundle.zip"
if not bundle_file.is_file():
    raise SystemExit("Frontend bundle is missing. Run tools/build_frontend_bundle.py first.")
sqlite_root = ROOT / "database" / "sqlite"
ai_resources = ROOT / "desktop" / "resources" / "ai"
datas = [(str(bundle_file), "resources")]
# Optional offline AI resources are frozen beside the application assets when present.
# This does not alter the EXE entry point, toolchain, architecture, or OS requirements.
if ai_resources.is_dir():
    for ai_file in ai_resources.rglob("*"):
        if ai_file.is_file() and ai_file.suffix.lower() not in {".pyc", ".pyo"}:
            datas.append((str(ai_file), (Path("resources/ai") / ai_file.relative_to(ai_resources)).as_posix()))
for source_file in sqlite_root.rglob("*"):
    if source_file.is_file() and source_file.suffix.lower() not in {".pyc", ".pyo"}:
        relative_parent = source_file.relative_to(sqlite_root).parent
        datas.append((str(source_file), (Path("database/sqlite") / relative_parent).as_posix()))

hiddenimports = []
for package in ("fastapi", "starlette", "uvicorn", "httpx", "cryptography"):
    hiddenimports += collect_submodules(package)

# pywebview uses runtime imports to select the embedded Windows WebView2 backend.
# Collect its resources and pythonnet bridge so the frozen app does not depend on
# a separately installed Python environment.
for package in ("webview", "clr_loader"):
    try:
        package_datas, package_binaries, package_hiddenimports = collect_all(package)
        datas += package_datas
        binaries = locals().get("binaries", []) + package_binaries
        hiddenimports += package_hiddenimports
    except Exception:
        # A missing optional loader should fail at build-time only for the backend
        # that requires it; webview itself is pinned in requirements for all builds.
        pass

hiddenimports += ["clr", "clr_loader", "webview.platforms.winforms", "pythoncom", "pywintypes", "win32com", "win32com.client", "win32timezone"]

analysis = Analysis(
    [str(MAIN_SCRIPT)],
    pathex=[str(ROOT / "desktop"), str(ROOT)],
    binaries=locals().get("binaries", []), datas=datas, hiddenimports=hiddenimports,
    hookspath=[], hooksconfig={}, runtime_hooks=[],
    excludes=["tkinter", "matplotlib", "numpy", "pandas"],
    noarchive=False, optimize=1,
)
pyz = PYZ(analysis.pure)
exe = EXE(
    pyz, analysis.scripts, [], exclude_binaries=True,
    name="BakryERP", icon=str(ROOT / "icons" / "bakry-erp.ico"),
    debug=False, bootloader_ignore_signals=False,
    strip=False, upx=True, upx_exclude=[], runtime_tmpdir=None,
    console=False, disable_windowed_traceback=False,
    argv_emulation=False, target_arch=None, codesign_identity=None, entitlements_file=None,
)
coll = COLLECT(
    exe, analysis.binaries, analysis.datas, strip=False, upx=True,
    upx_exclude=[], name="BakryERP",
)
