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
asset_dirs = [
    "css", "database", "fonts", "icons", "js", "owner-app", "vendor", "webfonts"
]
datas = []
for name in asset_dirs:
    source_root = ROOT / name
    if not source_root.is_dir():
        continue
    for source_file in source_root.rglob("*"):
        if not source_file.is_file():
            continue
        if "__pycache__" in source_file.parts or source_file.suffix.lower() in {".pyc", ".pyo"}:
            continue
        relative_parent = source_file.relative_to(source_root).parent
        destination = Path("app") / name / relative_parent
        datas.append((str(source_file), destination.as_posix()))

for name in (
    "index.html", "desktop-tabs.html", "owner.html", "sqlite-test.html", "manifest.webmanifest",
    "owner.manifest.webmanifest", "release.json", "sw.js"
):
    source_file = ROOT / name
    if source_file.is_file():
        datas.append((str(source_file), "app"))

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
